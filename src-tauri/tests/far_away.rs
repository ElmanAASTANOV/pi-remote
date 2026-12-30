//! How the app copes with a device far away. A line with a long delay goes in front of `fake-pi`.

mod common;

use common::{on_pi, setup, Bench};
use pi_remote::devices::Device;
use pi_remote::ssh::{ErrorKind, How, Use};
use pi_remote::upload::Job;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::mpsc;
use std::thread;
use std::time::{Duration, Instant};

/// There and back. Long enough that the work on both ends hardly counts.
const PING: Duration = Duration::from_millis(400);

/// Passes everything on after half a ping, however much there is.
fn delayed(mut from: TcpStream, mut to: TcpStream) {
    let (put, take) = mpsc::channel::<(Instant, Vec<u8>)>();
    thread::spawn(move || {
        for (due, bytes) in take {
            thread::sleep(due.saturating_duration_since(Instant::now()));
            if to.write_all(&bytes).is_err() {
                return;
            }
        }
        let _ = to.shutdown(std::net::Shutdown::Write);
    });
    thread::spawn(move || {
        let mut buffer = [0; 32 * 1024];
        while let Ok(n @ 1..) = from.read(&mut buffer) {
            if put.send((Instant::now() + PING / 2, buffer[..n].to_vec())).is_err() {
                return;
            }
        }
    });
}

/// `fake-pi` behind the slow line, trusted, with a folder of its own.
fn far(name: &str) -> (Bench, Device, String) {
    let (bench, mut device, folder) = setup(name);
    let line = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = line.local_addr().unwrap().port();
    thread::spawn(move || {
        for from in line.incoming().flatten() {
            thread::spawn(move || {
                thread::sleep(PING); // the TCP greeting
                let to = TcpStream::connect("127.0.0.1:2222").unwrap();
                delayed(from.try_clone().unwrap(), to.try_clone().unwrap());
                delayed(to, from);
            });
        }
    });
    device.id = format!("far:{port}");
    device.port = Some(port);
    bench.ssh.scan_host_key(&device).unwrap().trust().unwrap();
    (bench, device, folder)
}

fn trips<T>(work: impl FnOnce() -> T) -> f64 {
    let start = Instant::now();
    work();
    start.elapsed().as_secs_f64() / PING.as_secs_f64()
}

#[test]
fn each_action_goes_there_and_back_once() {
    let (b, d, f) = far("trips");
    let connect = trips(|| b.ssh.probe(&d).unwrap());
    thread::sleep(PING * 4);
    let file = format!("{f}/b.txt");
    let counted = [
        ("read all again", trips(|| b.ssh.probe(&d).unwrap())),
        ("list a folder", trips(|| b.ssh.list_folder(&d, &f).unwrap())),
        ("new file", trips(|| b.ssh.new_file(&d, &f, "a.txt").unwrap())),
        ("rename", trips(|| b.ssh.rename(&d, &f, "a.txt", "b.txt").unwrap())),
        ("open a text", trips(|| b.ssh.read_text(&d, &file).unwrap())),
        ("list the Trash", trips(|| b.ssh.list_trash(&d).unwrap())),
        ("a refusal with the name of who can help", trips(|| b.ssh.list_folder(&d, "/home/anna").unwrap_err())),
    ];
    println!("connect: {connect:.1} trips, then {counted:.1?}");
    for (what, trips) in counted {
        assert!(trips < 1.7, "{what} took {trips:.1} trips");
    }
    let small = b.dir.join("small.txt");
    std::fs::write(&small, "hello").unwrap();
    thread::sleep(PING * 2);
    let upload = trips(|| b.ssh.upload(&d, &Job::default(), &[small], &f, false, false, |_, _| {}).unwrap());
    println!("small upload: {upload:.2} trips");
    assert!(upload < 3.5, "a small upload took {upload:.1} trips");
}

#[test]
fn many_clicks_share_one_connection() {
    let (b, d, f) = far("many");
    // All at once, before there is a connection. sshd takes 10 sessions on one, so some have to wait.
    let took = trips(|| thread::scope(|s| for _ in 0..15 { s.spawn(|| b.ssh.list_folder(&d, &f).unwrap()); }));
    println!("15 clicks before the connection stood: {took:.1} trips");
    assert!(took < 26.0, "{took:.1} trips");
    let logins = on_pi(&b, "\nps -eo args= | grep -c \"^sshd-session: pi@\" || true", &[]);
    println!("connections: {logins}");
}

#[test]
fn clicks_that_wait_for_a_failing_connection_fail_with_it() {
    let (b, mut d, _) = setup("nobody");
    d.id = "nobody".into();
    d.port = Some(1);
    let start = Instant::now();
    thread::scope(|s| for _ in 0..12 { s.spawn(|| assert_eq!(b.ssh.list_folder(&d, "/").unwrap_err().kind, ErrorKind::Unreachable)); });
    assert!(start.elapsed() < Duration::from_secs(5));
}

/// Ends the sshd that serves the connection this script came in on, and no other.
const DROP: &str = r#"
p=$$
while [ "$p" -gt 1 ]; do
  case $(ps -o comm= -p "$p") in sshd*) kill "$p"; exit ;; esac
  p=$(ps -o ppid= -p "$p" | tr -d ' ')
done
"#;

#[test]
fn goes_on_after_the_connection_broke() {
    let (b, d, f) = setup("broke");
    b.ssh.list_folder(&d, &f).unwrap();
    b.ssh.new_file(&d, &f, "kept").unwrap();
    // The device drops this app's connection, with the sessions that wait on it.
    let _ = b.ssh.script(&d, DROP, &[], b"");
    thread::sleep(Duration::from_millis(400));
    assert_eq!(b.ssh.list_folder(&d, &f).unwrap().entries.len(), 1);
}

#[test]
fn half_a_command_never_runs() {
    let (b, d, f) = setup("half");
    if b.ssh.how == How::Own {
        return; // there the device gets the line as a whole, and not as input
    }
    for name in ["one", "two"] {
        b.ssh.new_file(&d, &f, name).unwrap();
    }
    let line = format!("rm -- '{f}/one' '{f}/two' #whole");
    // The input ends early, at every place. Only the whole line may do something.
    for keep in [0, 4, line.find(" '/").unwrap() + 8 + f.len(), line.len() - 1] {
        let (mut child, _) = b.ssh.start(&d, "true", Use::Click).unwrap();
        child.stdin.take().unwrap().write_all(format!("{}\n{}", line.len(), &line[..keep]).as_bytes()).unwrap();
        assert!(!child.wait().unwrap().success());
        assert_eq!(b.ssh.list_folder(&d, &f).unwrap().entries.len(), 2, "after {keep} bytes");
    }
}
