//! What only the phone does: the key it makes itself, and leaving a connection that hangs. Everything else is in the tests
//! of the desktop app, which run here too.

#[path = "../../src-tauri/tests/common/mod.rs"]
mod common;

use common::{docker, Bench, Spare};
use pi_remote::devices::{Device, RunAs};
use pi_remote::ssh::{ErrorKind, Ssh};
use pi_remote::upload::Job;
use std::net::{TcpListener, TcpStream};
use std::thread;
use std::time::{Duration, Instant};

const PASSWORD: &str = "raspberry";

fn old_pi() -> Device {
    Device::saved("", "127.0.0.1", Some("pi"), Some(2223)).unwrap()
}

#[test]
fn a_password_counts_until_it_is_forgotten() {
    let b = Bench::new("phone-login");
    let ssh = Ssh::new(None, b.dir.join("phone")).unwrap();
    let pi = old_pi();
    assert_eq!(ssh.probe(&pi).unwrap_err().kind, ErrorKind::HostKeyUnknown);
    ssh.scan_host_key(&pi).unwrap().trust().unwrap();
    let refused = ssh.probe(&pi).unwrap_err();
    assert_eq!(refused.kind, ErrorKind::NeedsLogin);
    assert!(refused.message.starts_with("pi@127.0.0.1: Permission denied"), "{}", refused.message); // the page reads the user from it
    ssh.sign_in_with(&pi, PASSWORD).unwrap();
    assert!(ssh.probe(&pi).is_ok());
    ssh.disconnect(&pi);
    assert!(ssh.list_folder(&pi, "").is_ok());
    ssh.disconnect(&pi);
    ssh.forget(&pi.id);
    assert_eq!(ssh.probe(&pi).unwrap_err().kind, ErrorKind::NeedsLogin);
}

#[test]
fn makes_a_key_that_opens_the_device() {
    let b = Bench::new("phone-key");
    let ssh = Ssh::new(None, b.dir.join("phone")).unwrap();
    let pi = Device::saved("", "127.0.0.1", Some("pi"), Some(2222)).unwrap();
    ssh.scan_host_key(&pi).unwrap().trust().unwrap();
    assert!(ssh.mac_keys(&pi).unwrap().keys.is_empty());
    ssh.make_key(&pi).unwrap();
    assert!(ssh.make_key(&pi).is_err(), "never writes over a key");
    let ours = ssh.mac_keys(&pi).unwrap();
    assert!(!ours.works && ours.keys[0].line.starts_with("ssh-ed25519 "));
    assert!(ours.keys[0].print.starts_with("SHA256:"));

    // Hand it in with the key that the device knows already.
    let known = b.trusted("fake-pi");
    let line = ours.keys[0].line.as_str();
    b.ssh.script(&known, "\nprintf '%s\\n' \"$1\" >> ~/.ssh/authorized_keys", &[line], b"").unwrap();
    let works = ssh.key_works(&pi);
    let read = ssh.probe(&pi).is_ok();
    b.ssh.script(&known, "\ngrep -vxF -- \"$1\" ~/.ssh/authorized_keys > /tmp/keys.$$ && cat /tmp/keys.$$ > ~/.ssh/authorized_keys; rm -f /tmp/keys.$$", &[line], b"").unwrap();
    assert!(works && read);
    assert!(!ssh.key_works(&pi));
}

/// A phone loses its network all the time. Then nothing comes back, but no error either.
#[test]
fn leaves_a_connection_that_hangs() {
    let b = Bench::new("phone-hang");
    let mut pi = b.trusted("fake-pi");
    let door = TcpListener::bind("127.0.0.1:0").unwrap();
    pi.port = Some(door.local_addr().unwrap().port());
    pi.id = "hangs".into();
    let (cut, is_cut) = std::sync::mpsc::channel::<()>();
    thread::spawn(move || {
        let is_cut = std::sync::Arc::new(std::sync::Mutex::new(is_cut));
        for guest in door.incoming().flatten() {
            let to = TcpStream::connect("127.0.0.1:2222").unwrap();
            let (from, back) = (guest.try_clone().unwrap(), to.try_clone().unwrap());
            for (mut a, mut b, cut) in [(from, to, None), (back, guest, Some(is_cut.clone()))] {
                thread::spawn(move || {
                    use std::io::{Read, Write};
                    let mut buffer = [0u8; 16 * 1024];
                    while let Ok(n @ 1..) = a.read(&mut buffer) {
                        if cut.as_ref().is_some_and(|c| c.lock().unwrap().try_recv().is_ok()) {
                            thread::sleep(Duration::from_secs(60)); // swallows the answers and stays silent
                        }
                        let _ = b.write_all(&buffer[..n]);
                    }
                });
            }
        }
    });
    b.ssh.scan_host_key(&pi).unwrap().trust().unwrap();
    b.ssh.list_folder(&pi, "/").unwrap();
    thread::sleep(Duration::from_millis(300));
    cut.send(()).unwrap();
    let start = Instant::now();
    thread::scope(|s| {
        let waits = s.spawn(|| b.ssh.list_folder(&pi, "/"));
        thread::sleep(Duration::from_millis(500));
        assert!(!waits.is_finished());
        b.ssh.disconnect(&pi);
        assert!(waits.join().unwrap().is_err());
    });
    assert!(start.elapsed() < Duration::from_secs(3), "took {:?}", start.elapsed());
    assert!(b.ssh.list_folder(&pi, "/").is_ok(), "the next one opens a new connection");

    // Left alone it gives up by itself, and does not blame the device for closing the connection.
    thread::sleep(Duration::from_millis(300));
    cut.send(()).unwrap();
    let gone = b.ssh.list_folder(&pi, "/").err().unwrap();
    assert_eq!(gone.kind, ErrorKind::Unreachable, "{}", gone.message);
}

/// Some networks lose what sshd marks as background traffic. The app notices, and can tell the device to stop marking.
#[test]
fn gets_through_a_network_that_loses_marked_packets() {
    let try_with = |name: &str, image: &str, password: Option<&str>| {
        let b = Bench::new(name);
        let spare = Spare::start_as(&b, image);
        let sh = |script: &str| docker(&["exec", &spare.0, "sh", "-c", script]);
        let pi = b.trusted("spare");
        let root = |password: Option<&str>| Device { run_as: Some(RunAs { user: "root".into(), password: password.map(Into::into) }), ..pi.clone() };
        assert!(b.ssh.probe(&pi).is_ok());
        b.ssh.disconnect(&pi);
        // 8 is what the newer sshd says for the background, and 2 the older one.
        sh("nft 'add table ip lossy; add chain ip lossy out { type filter hook output priority 0; }; add rule ip lossy out tcp sport 22 ip dscp { 2, 8 } drop'");
        let start = Instant::now();
        let lost = b.ssh.probe(&pi).unwrap_err();
        assert!(lost.kind == ErrorKind::Unreachable && lost.message.contains("said.networkLosesAnswers"), "{lost:?}");
        assert!(start.elapsed() < Duration::from_secs(20), "took {:?}", start.elapsed());
        if password.is_some() {
            assert_eq!(b.ssh.stop_marks(&root(None)).unwrap_err().kind, ErrorKind::NeedsPassword);
            let check = |password| b.ssh.script(&root(Some(password)), "\ntrue", &[], b"");
            assert_eq!(check("wrong").unwrap_err().kind, ErrorKind::WrongPassword);
            assert!(check(password.unwrap()).unwrap().status.success());
        }
        // Something in the way: the reason comes through, and nothing has changed.
        sh("mv /etc/ssh/sshd_config.d /etc/ssh/aside");
        assert!(b.ssh.stop_marks(&root(password)).unwrap_err().message.contains("said.systemKeepsItsSsh"));
        sh("mv /etc/ssh/aside /etc/ssh/sshd_config.d");
        b.ssh.stop_marks(&root(password)).unwrap();
        assert_eq!(sh("sshd -T | grep ^ipqos"), "ipqos cs0 cs0");
        assert!(b.ssh.probe(&pi).is_ok() && b.ssh.list_folder(&pi, "/").is_ok());
        assert_eq!(sh("systemctl list-units --no-legend 'pi-remote-trial-*' | wc -l"), "0");
    };
    thread::scope(|s| {
        s.spawn(|| try_with("phone-lossy-new", "pi-remote-fake-pi", None));
        s.spawn(|| try_with("phone-lossy-old", "pi-remote-fake-pi-old", Some("raspberry")));
    });
}

/// The numbers of the first page come in line by line, and end when the page is left.
#[test]
fn reads_the_numbers_of_the_first_page() {
    let b = Bench::new("phone-glance");
    for name in ["fake-pi", "fake-pi-old"] {
        let pi = b.trusted(name);
        let job = Job::default();
        let (say, said) = std::sync::mpsc::channel();
        thread::scope(|s| {
            let running = s.spawn(|| b.ssh.glance(&pi, &job, 1, move |line| drop(say.send(line))));
            let lines: Vec<String> = (0..3).map(|_| said.recv_timeout(Duration::from_secs(10)).unwrap()).collect();
            job.stop();
            assert_eq!(running.join().unwrap().unwrap_err().kind, ErrorKind::Stopped);
            let works = |line: &str| line.split('|').next().unwrap().split_whitespace().skip(1).map(|n| n.parse::<u64>().unwrap()).sum::<u64>();
            assert!(works(&lines[0]) < works(&lines[1]) && works(&lines[1]) < works(&lines[2]), "{lines:?}");
            for line in &lines {
                let parts: Vec<&str> = line.split('|').collect();
                assert!(parts.len() == 6 && line.starts_with("cpu "), "{line}");
                let [total, available] = [1, 2].map(|i| parts[i].parse::<u64>().unwrap());
                assert!(available > 0 && available < total, "{line}");
                assert!(parts[4].split(' ').all(|n| n.parse::<u64>().unwrap() > 0), "{line}");
                assert!(parts[5].starts_with("throttled=0x") || name == "fake-pi-old", "only one of them has the tools of a Pi: {line}");
            }
        });
    }
}
