//! Signing in with a password, on `fake-pi-old`. Its user pi has the password "raspberry".

mod common;

use common::Bench;
use pi_remote::devices::Device;
use pi_remote::ssh::{ErrorKind, How};
use pi_remote::terminal::{Event, Terminals};
use pi_remote::upload::Job;
use std::fs;
use std::net::ToSocketAddrs;
use std::process::Command;
use std::sync::mpsc;
use std::time::Duration;

const PASSWORD: &str = "raspberry";

/// A trusted device that does not know our key.
fn without_key(bench: &Bench) -> Device {
    let config = bench.dir.join("config");
    let text = fs::read_to_string(&config).unwrap();
    let text: String = text.lines().map(|l| if l.contains("IdentityFile") { "  IdentityFile none\n".into() } else { format!("{l}\n") }).collect();
    fs::write(config, text).unwrap();
    bench.trusted("fake-pi-old")
}

#[test]
fn signs_in_with_a_password_for_every_connection() {
    let b = Bench::new("login");
    let pi = without_key(&b);
    assert_eq!(b.ssh.probe(&pi).unwrap_err().kind, ErrorKind::NeedsLogin);
    b.ssh.sign_in_with(&pi, "wrong").unwrap();
    assert_eq!(b.ssh.probe(&pi).unwrap_err().kind, ErrorKind::NeedsLogin);
    for bad in ["", "a\nb"] {
        assert!(b.ssh.sign_in_with(&pi, bad).is_err());
    }
    b.ssh.sign_in_with(&pi, PASSWORD).unwrap();
    assert!(b.ssh.probe(&pi).is_ok());

    // As after sleep: the shared connection is gone and the next click opens it again.
    b.ssh.disconnect(&pi);
    let home = b.ssh.list_folder(&pi, "").unwrap().path;

    // A large upload has a connection of its own.
    let name = format!("pi-remote-login-{}", std::process::id());
    let file = b.dir.join(&name);
    fs::write(&file, vec![b'x'; 3_000_000]).unwrap();
    b.ssh.upload(&pi, &Job::default(), &[file], &home, false, false, |_, _| {}).unwrap();
    let sent = b.ssh.list_folder(&pi, &home).unwrap().entries.into_iter().find(|e| e.name == name);
    b.ssh.delete_forever(&pi, &home, &[name]).unwrap();
    assert_eq!(sent.unwrap().size, 3_000_000);

    // So does a shell, once a few are open. The first five share the first one.
    let terminals = Terminals::default();
    for _ in 0..5 {
        terminals.open(b.ssh.shell(&pi, None).unwrap(), 80, 24, |_| {}).unwrap();
    }
    let (send, receive) = mpsc::channel();
    let id = terminals.open(b.ssh.shell(&pi, None).unwrap(), 80, 24, move |e| drop(send.send(e))).unwrap();
    terminals.write(id, b"echo $((6*7))-ok; exit\n").unwrap();
    let mut seen = String::new();
    while let Event::Data(bytes) = receive.recv_timeout(Duration::from_secs(15)).expect("the shell did not end") {
        seen += &String::from_utf8_lossy(&bytes);
    }
    assert!(seen.contains("42-ok"), "{seen}");
    terminals.close_all();

    // Other programs can read command lines and environments. Don't print them here, they hold other people's secrets.
    let all = Command::new("/bin/ps").args(if cfg!(target_os = "macos") { ["-axEww", "-o", "command="] } else { ["axeww", "-o", "args="] }).output().unwrap();
    let all = String::from_utf8_lossy(&all.stdout).into_owned();
    let place = b.dir.display().to_string();
    let ours: Vec<&str> = all.lines().filter(|l| l.contains("ssh") && l.contains(&place)).collect();
    assert!((!ours.is_empty() || b.ssh.how == How::Own) && !ours.iter().any(|l| l.contains(PASSWORD)), "the password shows in the process list");

    b.ssh.disconnect(&pi);
    assert!(b.ssh.logins.forget(&pi.id));
    assert_eq!(b.ssh.probe(&pi).unwrap_err().kind, ErrorKind::NeedsLogin);
}

/// Both hosts have the same user and password here. So if the first one got the password too, this would connect.
#[test]
fn a_host_on_the_way_never_gets_the_password() {
    let b = Bench::new("jump");
    let known = b.dir.join("known_hosts");
    let add_target = |key: &str| {
        let config = b.dir.join("config");
        let old = fs::read_to_string(&config).unwrap();
        let target = format!(
            "Host behind\n  HostName localhost\n  User pi\n  IdentityFile none\n  IdentitiesOnly yes\n  UserKnownHostsFile {}\n  ProxyJump fake-pi-old\n\n",
            known.display()
        );
        fs::write(&config, if old.contains("Host behind") { old } else { target + &old }).unwrap();
        fs::write(&known, format!("{key}{}", key.replace("[127.0.0.1]:2223", "localhost"))).unwrap();
        b.device("behind")
    };
    b.trusted("fake-pi-old");
    let key = fs::read_to_string(&known).unwrap();

    // The first host knows our key, the device behind it wants the password.
    let behind = add_target(&key);
    b.ssh.sign_in_with(&behind, PASSWORD).unwrap();
    b.ssh.probe(&behind).unwrap();
    b.ssh.disconnect(&behind);

    without_key(&b);
    add_target(&key);
    // On the shared connection, ssh keeps to itself why the first host refused.
    assert_eq!(b.ssh.probe(&behind).unwrap_err().kind, if b.ssh.how == How::Shared { ErrorKind::Dropped } else { ErrorKind::Auth });
}

/// Somebody typed other settings over those of the SSH config. The key and known hosts of the config still count.
#[test]
fn reaches_a_host_of_the_config_at_another_address() {
    let b = Bench::new("moved");
    let good = b.trusted("fake-pi-old");
    let there = b.ssh.settings(&good).unwrap();
    assert_eq!((there.address.as_str(), there.user.as_str(), there.port), ("127.0.0.1", "pi", 2223));
    let config = b.dir.join("config");
    let text = fs::read_to_string(&config).unwrap();
    fs::write(&config, text.replace("127.0.0.1", "192.0.2.1").replace("2223", "9")).unwrap();
    let host = b.device("fake-pi-old");
    let old = b.ssh.settings(&host).unwrap();
    let moved = host.over_config("Shed", "127.0.0.1", "pi", 2223, &old).unwrap().unwrap();
    assert_eq!((moved.id.as_str(), moved.user.as_deref(), moved.port), (host.id.as_str(), None, Some(2223)));
    assert_eq!(b.ssh.settings(&moved).unwrap(), there);
    assert!(b.ssh.probe(&moved).is_ok());
    b.ssh.disconnect(&moved);
}

/// Announces a name on this Mac only, as a Pi does in its network.
struct Announced(Vec<std::process::Child>);

impl Announced {
    fn new(name: &str) -> Self {
        // Both kinds of address, as a Pi does. If one is missing, each lookup waits seconds for it.
        let announce = |(kind, address): (&str, &str)| {
            Command::new("/usr/bin/dns-sd")
                .args(["-lo", "-P", &format!("{name}-{kind}"), "_pi-remote-test._tcp", "local", "9", &format!("{name}.local"), address])
                .stdout(std::process::Stdio::null())
                .spawn()
                .unwrap()
        };
        let announced = Announced([("4", "127.0.0.1"), ("6", "::1")].map(announce).into());
        let address = format!("{name}.local:22");
        assert!((0..20).any(|_| address.to_socket_addrs().is_ok()), "{name}.local did not show up");
        announced
    }
}

impl Drop for Announced {
    fn drop(&mut self) {
        for child in &mut self.0 {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}

#[test]
#[cfg_attr(not(target_os = "macos"), ignore = "only the Mac has dns-sd to announce a name")]
fn finds_a_device_by_its_short_name() {
    let b = Bench::new("short");
    let name = format!("pi-remote-test-{}", std::process::id());
    let config = format!("Host *\n  IdentityFile none\n  IdentitiesOnly yes\n  UserKnownHostsFile {}/known_hosts\n", b.dir.display());
    fs::write(b.dir.join("config"), config).unwrap();
    let pi = Device::saved("", &name, Some("pi"), Some(2223)).unwrap();
    // The order of the app when somebody adds a device with a password.
    b.ssh.sign_in_with(&pi, PASSWORD).unwrap();
    assert_eq!(b.ssh.probe(&pi).unwrap_err().kind, ErrorKind::NotFound);

    let _announced = Announced::new(&name);
    assert_eq!(b.ssh.probe(&pi).unwrap_err().kind, ErrorKind::HostKeyUnknown);
    let key = b.ssh.scan_host_key(&pi).unwrap();
    assert_eq!(key.host, format!("{name}.local"));
    key.trust().unwrap();
    assert!(b.ssh.probe(&pi).is_ok());
    b.ssh.disconnect(&pi);
    assert!(b.ssh.list_folder(&pi, "").is_ok(), "a new connection finds it too");
    b.ssh.disconnect(&pi);
}
