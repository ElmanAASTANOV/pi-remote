//! Runs against the stand-in Pis. Start them first: `pnpm fake-pi`.

mod common;

use common::{on_pi, setup, Bench};
use pi_remote::devices::{Device, RunAs};
use pi_remote::ssh::ErrorKind;
use pi_remote::terminal::{Event, Terminals};
use std::fs;
use std::net::{Shutdown, TcpListener, TcpStream};
use std::sync::atomic::{AtomicUsize, Ordering::SeqCst};
use std::sync::{mpsc, Arc};
use std::time::{Duration, Instant};

#[test]
fn unknown_host_is_refused_until_trusted() {
    let bench = Bench::new("trust");
    let device = bench.device("fake-pi");
    assert_eq!(bench.ssh.probe(&device).unwrap_err().kind, ErrorKind::HostKeyUnknown);

    let key = bench.ssh.scan_host_key(&device).unwrap();
    assert!(key.fingerprints.iter().any(|f| f.starts_with("ED25519 SHA256:")), "{:?}", key.fingerprints);
    assert!(!bench.dir.join("known_hosts").exists(), "looking at a key must not save it");

    key.trust().unwrap();
    assert!(bench.ssh.probe(&device).is_ok());
}

#[test]
fn changed_host_key_is_refused() {
    let bench = Bench::new("changed");
    let device = bench.trusted("fake-pi");
    let other = bench.ssh.scan_host_key(&bench.device("fake-pi-old")).unwrap();
    other.trust().unwrap();
    let file = bench.dir.join("known_hosts");
    // Keep only the other device's keys, filed under this device's address.
    let swapped: String = fs::read_to_string(&file).unwrap().lines()
        .filter(|l| l.starts_with("[127.0.0.1]:2223"))
        .map(|l| l.replace(":2223", ":2222") + "\n")
        .collect();
    fs::write(&file, swapped).unwrap();
    assert_eq!(bench.ssh.probe(&device).unwrap_err().kind, ErrorKind::HostKeyChanged);
}

#[test]
fn wrong_user_and_closed_port_give_clear_errors() {
    let bench = Bench::new("errors");
    let mut device = bench.trusted("fake-pi");
    device.id = "nobody".into();
    device.user = Some("nobody".into());
    assert_eq!(bench.ssh.probe(&device).unwrap_err().kind, ErrorKind::NeedsLogin);
    let closed = Device::saved("", "127.0.0.1", None, Some(1)).unwrap();
    assert_eq!(bench.ssh.probe(&closed).unwrap_err().kind, ErrorKind::Unreachable);
}

#[test]
fn reads_everything_on_both_systems_and_reuses_the_connection() {
    let bench = Bench::new("probe");
    for name in ["fake-pi", "fake-pi-old"] {
        let device = bench.trusted(name);
        let first = bench.ssh.probe(&device).unwrap();
        let second = bench.ssh.probe(&device).unwrap();
        println!("{name}: first {} ms, on the open connection {} ms, {} bytes", first.elapsed_ms, second.elapsed_ms, first.text.len());
        for part in ["os", "addr", "df", "cron-user", "timers", "end"] {
            assert!(first.text.contains(&format!("== {part}\n")), "{name} has no {part}");
        }
        if std::env::var_os("SAVE_FIXTURES").is_some() {
            let file = format!("{}/../src/probe/fixtures/{name}.txt", env!("CARGO_MANIFEST_DIR"));
            fs::write(file, &first.text).unwrap();
        }
    }
}

#[test]
fn terminal_runs_a_shell_and_reports_its_end() {
    let bench = Bench::new("shell");
    let device = bench.trusted("fake-pi");
    bench.ssh.probe(&device).unwrap();
    let terminals = Terminals::default();
    let (send, receive) = mpsc::channel();
    let id = terminals.open(bench.ssh.shell_args(&device, None, true), vec![], 91, 27, move |e| drop(send.send(e))).unwrap();
    terminals.write(id, b"stty size; echo $((6*7))-ok; exit 3\n").unwrap();

    let (mut seen, mut code) = (String::new(), None);
    let deadline = Instant::now() + Duration::from_secs(15);
    while code.is_none() {
        match receive.recv_timeout(deadline.saturating_duration_since(Instant::now())) {
            Ok(Event::Data(bytes)) => seen += &String::from_utf8_lossy(&bytes),
            Ok(Event::Closed(c)) => code = Some(c),
            Err(_) => panic!("the shell did not end. Seen: {seen}"),
        }
    }
    assert!(seen.contains("27 91") && seen.contains("42-ok"), "{seen}");
    assert_eq!(code, Some(3));
    assert!(terminals.write(id, b"x").is_err());
}

/// A connection takes 10 sessions, so many shells must not take the room that files and values need.
#[test]
fn eight_shells_run_at_once_and_files_stay_quick() {
    let (bench, device, folder) = setup("shells");
    bench.ssh.probe(&device).unwrap();
    let terminals = Terminals::default();
    let (send, receive) = mpsc::channel();
    let ids: Vec<u32> = (0..8)
        .map(|i| {
            let send = send.clone();
            // As `terminal_open` does it.
            let args = bench.ssh.shell_args(&device, None, terminals.count() < 3);
            let id = terminals.open(args, vec![], 80, 24, move |e| drop(send.send((i, e)))).unwrap();
            terminals.write(id, format!("echo shell-$(({i}+100))\n").as_bytes()).unwrap();
            id
        })
        .collect();
    let mut seen = vec![String::new(); 8];
    let deadline = Instant::now() + Duration::from_secs(20);
    while (0..8).any(|i| !seen[i].contains(&format!("shell-{}", i + 100))) {
        match receive.recv_timeout(deadline.saturating_duration_since(Instant::now())) {
            Ok((i, Event::Data(bytes))) => seen[i] += &String::from_utf8_lossy(&bytes),
            other => panic!("not all shells answered: {:?} {seen:?}", other.map(|(i, _)| i)),
        }
    }
    let start = Instant::now();
    bench.ssh.new_file(&device, &folder, "while busy.txt").unwrap();
    assert!(bench.ssh.list_folder(&device, &folder).unwrap().entries.iter().any(|e| e.name == "while busy.txt"));
    assert!(start.elapsed() < Duration::from_secs(2), "files took {:?}", start.elapsed());
    ids.iter().for_each(|&id| terminals.close(id));
    assert_eq!(terminals.count(), 0);
}

/// A door in front of `fake-pi` that turns the next ones away, as sshd does by chance with some of those that come at once
/// (MaxStartups). Returns its port.
fn door(turns_away: Arc<AtomicUsize>) -> u16 {
    let door = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = door.local_addr().unwrap().port();
    std::thread::spawn(move || {
        for guest in door.incoming().flatten() {
            if turns_away.load(SeqCst) > 0 {
                turns_away.fetch_sub(1, SeqCst);
                continue;
            }
            let pi = TcpStream::connect("127.0.0.1:2222").unwrap();
            for (mut from, mut to) in [(guest.try_clone().unwrap(), pi.try_clone().unwrap()), (pi, guest)] {
                std::thread::spawn(move || {
                    let _ = std::io::copy(&mut from, &mut to);
                    let _ = to.shutdown(Shutdown::Write);
                });
            }
        }
    });
    port
}

#[test]
fn a_shell_that_is_turned_away_knocks_again() {
    let mut bench = Bench::new("knock");
    bench.ssh.shares = false; // only a new connection can be turned away
    let mut device = bench.trusted("fake-pi");
    let folder = on_pi(&bench, "\nmktemp -d /tmp/pi-remote-test-XXXXXX", &[]);
    bench.litter.lock().unwrap().push(folder.clone());
    let turns_away = Arc::new(AtomicUsize::new(0));
    device.port = Some(door(Arc::clone(&turns_away)));
    bench.ssh.scan_host_key(&device).unwrap().trust().unwrap();
    let terminals = Terminals::default();
    let run = |away: usize, typed: &str| {
        turns_away.store(away, SeqCst);
        let (send, receive) = mpsc::channel();
        let id = terminals.open(bench.ssh.shell_args(&device, None, true), vec![], 80, 24, move |e| drop(send.send(e))).unwrap();
        terminals.write(id, typed.as_bytes()).unwrap();
        std::thread::sleep(Duration::from_millis(100));
        terminals.resize(id, 91, 27); // before it gets in
        let mut seen = String::new();
        loop {
            match receive.recv_timeout(Duration::from_secs(20)).expect("the shell did not end") {
                Event::Data(bytes) => seen += &String::from_utf8_lossy(&bytes),
                Event::Closed(code) => break (code, seen),
            }
        }
    };
    let typed = format!("cd {folder}; echo $((6*7))-ok >> knocked; cat knocked; stty size; exit 3\n");
    let (code, seen) = run(2, &typed);
    assert_eq!((code, turns_away.load(SeqCst)), (3, 0), "{seen}");
    assert!(seen.contains("27 91") && seen.matches("42-ok").count() == 1 && !seen.contains("closed by"), "{seen}");

    // What a shell that did get in says itself must not start another one.
    let (code, seen) = run(0, &format!("cd {folder}; echo once >> runs; echo 'Connection closed by 10.0.0.9 port 22'; exit 255\n"));
    assert!(code == 255 && !seen.contains("\x1b[2J"), "{seen}");
    assert_eq!(on_pi(&bench, "\ncat \"$1/runs\"", &[&folder]), "once");

    // After a few it gives up, and says why.
    let (code, seen) = run(9, "true\n");
    assert_eq!((code, turns_away.load(SeqCst)), (255, 5), "{seen}");
    assert!(seen.contains("Connection closed by") || seen.contains("Connection reset by"), "{seen}");
    assert_eq!(terminals.count(), 0);
}

#[test]
fn reads_wifi_and_scans_again() {
    let b = Bench::new("wifi");
    let (pi, old) = (b.trusted("fake-pi"), b.trusted("fake-pi-old"));
    let known = b.ssh.wifi(&pi, false).unwrap();
    for line in [
        "tool:nmcli", "radio:enabled",
        r"net:yes:72:WPA2 WPA3:36:5180 MHz:270 Mbit/s:A4\:2B\:8C\:10\:22\:31:Home\:Net 5G",
        r"saved:11111111-aaaa:yes:1766570000:Home\:Net 5G:preconfigured", r"saved:33333333-cccc:no:0:My phone:Phone\: hotspot",
    ] {
        assert!(known.lines().any(|l| l == line), "{line} is missing in\n{known}");
    }
    assert!(!known.contains("Wired"));
    let searched = |device: &Device| {
        let text = b.ssh.wifi(device, true).unwrap();
        (text.contains("Found by scan"), text.lines().any(|l| l == "refused:scan"))
    };
    assert_eq!(searched(&pi), (true, false));
    // Sudo wants a password on the old one, so it has to say that it did not search. What an earlier run found may still be there.
    assert!(searched(&old).1);
    let root = Device { run_as: Some(RunAs { user: "root".into(), password: Some("raspberry".into()) }), ..old };
    assert_eq!(searched(&root), (true, false));
}
