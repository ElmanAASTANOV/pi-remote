//! The firewall of a stand-in Pi: visitors from home, Tailscale and the internet, a lock-out on purpose, and a new start.
//! Docker's kernel can't tell the traffic of one app from the rest. So the ways out need a machine with a kernel of its
//! own, such as Debian in QEMU or a spare Pi with the key of the stand-ins. Everything on it may get lost:
//! PI_REMOTE_VM=2250 cargo test --test firewall -- --ignored    (its port of SSH on 127.0.0.1)

mod common;

use common::{docker, Bench, Spare};
use pi_remote::devices::{Device, RunAs};
use pi_remote::firewall::{Fresh, Kind, Out, Place, Port, Rule, Rules};
use pi_remote::ssh::ErrorKind;
use pi_remote::upload::Job;
use serde_json::json;
use std::time::{Duration, Instant};
use Place::{Home, Internet, Tailscale};

/// Three visitors, each in a network namespace of its own, with a cable to the Pi.
const NEIGHBOURS: &str = r#"
set -e
link() { # name, name of the cable on the Pi, address of the Pi, address of the visitor
  ip netns add $1; ip link add $2 type veth peer name eth0 netns $1
  ip addr add $3/24 dev $2; ip link set $2 up
  ip -n $1 addr add $4/24 dev eth0; ip -n $1 link set eth0 up; ip -n $1 link set lo up; ip -n $1 route add default via $3
}
link home lan0 192.168.77.1 192.168.77.20
link tail tailscale0 100.101.1.1 100.101.1.2
link far wan0 203.0.113.1 203.0.113.9
ip -n home addr add 192.168.77.254/24 dev eth0
cat > /usr/local/bin/web.py <<'P'
import socket, sys, threading
def tcp(port, host='0.0.0.0'):
    s = socket.create_server((host, port)); 
    while True:
        c, _ = s.accept(); c.sendall(b'hello'); c.close()
def udp(port):
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM); s.bind(('0.0.0.0', port))
    while True:
        _, a = s.recvfrom(100); s.sendto(b'hello', a)
for p in (3000, 3030, 5005): threading.Thread(target=tcp, args=(p,)).start()
threading.Thread(target=tcp, args=(631, '127.0.0.1')).start()
threading.Thread(target=udp, args=(5353 + 1,)).start()
P
cat > /usr/local/bin/knock.py <<'P'
import socket, sys
kind, host, port = sys.argv[1], sys.argv[2], int(sys.argv[3])
source = (sys.argv[4], 0) if len(sys.argv) > 4 else None
try:
    if kind == 'udp':
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM); s.settimeout(1.5); s.connect((host, port)); s.send(b'x'); print(s.recv(9).decode())
    else:
        s = socket.create_connection((host, port), 1.5, source); print(s.recv(5).decode()[:5])
except ConnectionRefusedError: print('refused')
except TimeoutError: print('silence')
except OSError as e: print('error', e)
P
printf '[Service]\nExecStart=/usr/bin/python3 /usr/local/bin/web.py\n' > /etc/systemd/system/web.service
systemctl daemon-reload; systemctl start web
n=0; until ss -Hltn | grep -q :5005; do n=$((n + 1)); [ $n -lt 50 ]; sleep .1; done
"#;

fn rules(ports: &[(u16, &[Place])]) -> Rules {
    Rules { on: true, ports: ports.iter().map(|(port, open)| Port { port: *port, open: open.to_vec() }).collect(), ..Rules::default() }
}

struct Pi {
    b: Bench,
    spare: Spare,
    d: Device,
    root: Device,
}

impl Pi {
    fn start(name: &str) -> Self {
        Self::start_as(name, "pi-remote-fake-pi")
    }

    fn start_as(name: &str, image: &str) -> Self {
        let b = Bench::new(name);
        let spare = Spare::start_as(&b, image);
        let d = b.trusted("spare");
        let pi = Pi { root: Device { run_as: Some(RunAs { user: "root".into(), password: None }), ..d.clone() }, b, spare, d };
        pi.on(NEIGHBOURS);
        pi
    }

    fn on(&self, script: &str) -> String {
        docker(&["exec", &self.spare.0, "sh", "-c", script])
    }

    /// What visitors from home, Tailscale and the internet get at a port.
    fn all(&self, port: u16) -> [String; 3] {
        let one = |who: &str, at: &str| self.on(&format!("ip netns exec {who} python3 /usr/local/bin/knock.py tcp {at} {port}"));
        std::thread::scope(|s| [("home", "192.168.77.1"), ("tail", "100.101.1.1"), ("far", "203.0.113.1")].map(|(who, at)| s.spawn(move || one(who, at))).map(|t| t.join().unwrap()))
    }
}

#[test]
fn lets_in_whom_it_should() {
    let pi = Pi::start("firewall");
    let (b, d, root) = (&pi.b, &pi.d, &pi.root);
    let on = |script: &str| pi.on(script);
    let all = |port| pi.all(port);

    // Off: everybody gets in, and the app says so
    let f = b.ssh.firewall(d, true).unwrap();
    assert!(!f.on && !f.broken && f.other.is_none() && f.tailscale, "{f:?}");
    let web = f.apps.iter().find(|a| a.title == "web").unwrap();
    assert_eq!(web.doors.iter().map(|d| (d.port, d.open.clone())).collect::<Vec<_>>(), [(3000, vec![Home, Tailscale]), (3030, vec![Home, Tailscale]), (5005, vec![Home, Tailscale]), (5354, vec![Home, Tailscale])]);
    let ssh = f.apps.iter().find(|a| a.title == "SSH").unwrap();
    assert_eq!((ssh.doors[0].port, ssh.doors[0].fixed.clone()), (22, vec![Home]));
    assert!(f.inside.iter().any(|i| i.port == 631));
    assert_eq!(all(3000), ["hello"; 3]);

    // Only root may
    assert_eq!(b.ssh.set_firewall(d, rules(&[])).unwrap_err().message, "Only an administrator may change the firewall");
    assert_eq!(on("nft list tables; ls /etc/pi-remote 2>/dev/null || true"), "");

    // On: each port has its own guests, others get no answer from the internet and a clear no from home
    let since = Instant::now();
    b.ssh.set_firewall(root, rules(&[(3000, &[]), (3030, &[Home, Internet]), (5005, &[Tailscale])])).unwrap();
    assert!(since.elapsed() < Duration::from_secs(8), "{:?}", since.elapsed());
    assert_eq!(all(3000), ["refused", "refused", "silence"]);
    assert_eq!(all(3030), ["hello", "refused", "hello"]);
    assert_eq!(all(5005), ["refused", "hello", "silence"]);
    // The app never names SSH here, and it stays open for this Mac's way all the same
    assert_eq!(all(22), ["SSH-2", "SSH-2", "silence"]);
    // The router passes strangers on under its own name, but may still get in at SSH
    on("ip route replace default via 192.168.77.254 dev lan0; /usr/local/lib/pi-remote/firewall near");
    let router = |port: u16| on(&format!("ip netns exec home python3 /usr/local/bin/knock.py tcp 192.168.77.1 {port} 192.168.77.254"));
    assert_eq!([router(3030), router(5005), router(22)], ["hello", "silence", "SSH-2"]);
    // UDP goes by the same rules, and answers to our own questions come back
    let udp = |who: &str, at: &str| on(&format!("ip netns exec {who} python3 /usr/local/bin/knock.py udp {at} 5354"));
    assert_eq!([udp("home", "192.168.77.1"), udp("far", "203.0.113.1")], ["hello", "silence"]);
    on("ip netns exec far python3 /usr/local/bin/web.py >/dev/null 2>&1 & sleep 1");
    assert_eq!(on("python3 /usr/local/bin/knock.py tcp 203.0.113.9 3000"), "hello");
    assert_eq!(on("python3 /usr/local/bin/knock.py tcp 127.0.0.1 3000"), "hello");

    let f = b.ssh.firewall(d, true).unwrap();
    assert!(f.on && f.sent_away.unwrap() >= 5, "{f:?}");
    assert_eq!(b.ssh.firewall(d, false).unwrap().sent_away, None);
    let doors: Vec<_> = f.apps.iter().find(|a| a.title == "web").unwrap().doors.iter().map(|d| (d.port, d.open.clone())).collect();
    assert_eq!(doors, [(3000, vec![]), (3030, vec![Home, Internet]), (5005, vec![Tailscale]), (5354, vec![Home, Tailscale])]);

    // A rule made by hand, and new ports closed to all. What the change does not name stays as it was.
    let mut hand = rules(&[]);
    hand.fresh = Fresh { ins: vec![], out: vec![Home, Tailscale, Internet] };
    hand.own = vec![Rule { id: "1".into(), title: "It's \"mine\" 🎮\\n $(x)".into(), from: 5000, to: 5010, kind: Kind::Tcp, ins: vec![Home], out: vec![Home, Tailscale] }];
    b.ssh.set_firewall(root, hand.clone()).unwrap();
    assert_eq!([all(5005), all(3030)], [["hello", "refused", "silence"].map(String::from), ["hello", "refused", "hello"].map(String::from)]);
    assert_eq!(udp("home", "192.168.77.1"), "refused");
    assert!(on("python3 /usr/local/bin/knock.py tcp 203.0.113.9 5005").starts_with("error"), "the rule keeps the Pi from calling this port out there");
    let f = b.ssh.firewall(d, true).unwrap();
    assert_eq!((f.own.clone(), f.fresh.ins.len()), (hand.own.clone(), 0));
    assert!(f.sent_away.unwrap() >= 8, "the count goes on: {:?}", f.sent_away);

    // Off: no trace in the system, but the choices stay for the next time
    b.ssh.set_firewall(root, Rules { on: false, ..hand }).unwrap();
    assert_eq!(all(3000), ["hello"; 3]);
    assert_eq!(on("nft list tables; ls /etc/systemd/system | grep pi-remote || true"), "");
    let f = b.ssh.firewall(d, true).unwrap();
    assert!(!f.on && !f.broken && f.own.len() == 1);

    // Another firewall is in charge
    on("mkdir -p /etc/ufw; echo ENABLED=yes > /etc/ufw/ufw.conf");
    assert_eq!(b.ssh.firewall(d, false).unwrap().other.as_deref(), Some("ufw"));
    assert!(b.ssh.set_firewall(root, rules(&[])).unwrap_err().message.starts_with("ufw looks after"));

    // A Pi without Tailscale: the app does not hear of it
    on("ip link delete tailscale0; rm /etc/ufw/ufw.conf");
    let f = b.ssh.firewall(d, false).unwrap();
    assert!(!f.tailscale && f.apps.iter().flat_map(|a| &a.doors).all(|d| !d.open.contains(&Tailscale)), "{f:?}");
    let mut plain = rules(&[(3030, &[Home])]);
    plain.fresh.ins = vec![Home];
    b.ssh.set_firewall(root, plain).unwrap();
    assert_eq!([all(3030)[0].as_str(), all(3030)[2].as_str(), all(22)[0].as_str()], ["hello", "silence", "SSH-2"]);
}

#[test]
fn takes_bad_rules_back() {
    let pi = Pi::start("trial");
    let (b, d, root) = (&pi.b, &pi.d, &pi.root);
    let on = |script: &str| pi.on(script);
    let all = |port| pi.all(port);
    b.ssh.set_firewall(root, rules(&[(3030, &[Home, Internet])])).unwrap();
    assert_eq!(all(3030), ["hello", "refused", "hello"]);

    // Rules that lock this Mac out: the device takes them back
    let before = on("cat /etc/pi-remote/firewall/rules.nft; nft list table inet pi_remote | grep -v packets");
    on("cp /usr/sbin/nft /usr/sbin/nft.real; printf '#!/bin/sh\\n[ \"$1\" != -f ] || [ -e /tmp/honest ] || { /usr/sbin/nft.real \"$@\" && exec /usr/sbin/nft.real insert rule inet pi_remote input tcp dport 22 ct state new drop; exit; }\\nexec /usr/sbin/nft.real \"$@\"\\n' > /usr/sbin/nft");
    let since = Instant::now();
    let error = b.ssh.set_firewall(root, rules(&[(3030, &[])])).unwrap_err();
    assert!(error.message.contains("took the old ones back"), "{error:?}");
    assert!(since.elapsed() < Duration::from_secs(40), "{:?}", since.elapsed());
    on("mv /usr/sbin/nft.real /usr/sbin/nft; /usr/local/lib/pi-remote/firewall load");
    assert_eq!(on("cat /etc/pi-remote/firewall/rules.nft; nft list table inet pi_remote | grep -v packets"), before);
    assert_eq!(all(3030), ["hello", "refused", "hello"]);

    // Nobody says that a trial may stay: then it does not
    on("cd /run/pi-remote-firewall/new && sed -i 's/accept/drop/g' rules.nft && systemd-run --quiet --collect /usr/local/lib/pi-remote/firewall try lost");
    // A busy computer needs a while to load them
    let since = Instant::now();
    while all(3030)[0] != "silence" { assert!(since.elapsed() < Duration::from_secs(20), "the new rules never counted") }
    std::thread::sleep(Duration::from_secs(31));
    assert_eq!(all(3030), ["hello", "refused", "hello"]);

    // A new start of the system
    assert_eq!(on("systemctl is-enabled pi-remote-firewall"), "enabled");
    on("nft delete table inet pi_remote; rm -r /run/pi-remote-firewall");
    assert!(b.ssh.firewall(d, false).unwrap().broken);
    on("systemctl start pi-remote-firewall");
    assert_eq!(all(3030), ["hello", "refused", "hello"]);
}

#[test]
fn works_with_a_password_and_an_older_system() {
    let pi = Pi::start_as("firewall-old", "pi-remote-fake-pi-old");
    let with = |password: Option<&str>| Device { run_as: Some(RunAs { user: "root".into(), password: password.map(Into::into) }), ..pi.d.clone() };
    let set = |password, rules| pi.b.ssh.set_firewall(&with(password), rules);
    assert_eq!(set(None, rules(&[])).unwrap_err().kind, ErrorKind::NeedsPassword);
    assert_eq!(set(Some("wrong"), rules(&[])).unwrap_err().kind, ErrorKind::WrongPassword);
    assert!(!pi.b.ssh.firewall(&pi.d, true).unwrap().on);

    let mut r = rules(&[(3000, &[]), (3030, &[Home, Tailscale, Internet])]);
    r.own = vec![Rule { id: "a".into(), title: "Game".into(), from: 5354, to: 5354, kind: Kind::Both, ins: vec![Internet], out: vec![] }];
    set(Some("raspberry"), r).unwrap();
    assert_eq!([pi.all(3000), pi.all(3030), pi.all(22)], [["refused", "refused", "silence"], ["hello"; 3], ["SSH-2", "SSH-2", "silence"]].map(|x| x.map(String::from)));
    let f = pi.b.ssh.firewall(&pi.d, true).unwrap();
    assert!(f.on && f.sent_away.is_none(), "the count would take the password: {f:?}");
    // Its sudo may stop asking at any time
    pi.on("echo 'pi ALL=(ALL) NOPASSWD: ALL' > /etc/sudoers.d/010_pi; chmod 440 /etc/sudoers.d/010_pi");
    set(Some("raspberry"), rules(&[(3000, &[Home])])).unwrap();
    assert_eq!(pi.all(3000), ["hello", "refused", "silence"]);
    set(None, Rules { on: false, ..rules(&[]) }).unwrap();
    assert_eq!(pi.all(3000), ["hello"; 3]);
}

/// Tells who asks whether it could reach an address: "192.168.77.20 3000" in, "yes" or "no" out.
const BELL: &str = r#"#!/usr/bin/python3
import socket, sys
s = socket.create_server(('0.0.0.0', int(sys.argv[1])))
while True:
    c, _ = s.accept()
    host, port = c.recv(100).decode().split()
    try: socket.create_connection((host, int(port)), 1.5).close(); c.sendall(b'yes')
    except OSError: c.sendall(b'no')
    c.close()
"#;

#[test]
#[ignore = "needs a machine with a kernel of its own"]
fn limits_where_apps_go() {
    let b = Bench::new("ways-out");
    let port = std::env::var("PI_REMOTE_VM").expect("PI_REMOTE_VM is the port of its SSH");
    let config = std::fs::read_to_string(b.dir.join("config")).unwrap();
    std::fs::write(b.dir.join("config"), config.replace("Host fake-pi\n", "Host vm\n").replace("Port 2222", &format!("Port {port}"))).unwrap();
    let d = b.trusted("vm");
    let root = Device { run_as: Some(RunAs { user: "root".into(), password: None }), ..d.clone() };
    let on = |script: &str| {
        let out = b.ssh.script(&root, &format!("\n{script}"), &[], b"").unwrap();
        assert!(out.status.success(), "{script}: {}", String::from_utf8_lossy(&out.stderr));
        String::from_utf8_lossy(&out.stdout).trim().to_string()
    };
    let neighbours = || on(&format!("{NEIGHBOURS}\nfor n in home tail far; do ip netns exec $n setsid python3 /usr/local/bin/web.py </dev/null >/dev/null 2>&1 & done; sleep 1.5"));
    on("[ ! -x /usr/local/lib/pi-remote/firewall ] || /usr/local/lib/pi-remote/firewall stop; rm -rf /etc/pi-remote; ip netns list | cut -d' ' -f1 | while read -r n; do ip netns pids $n | xargs -r kill; ip netns delete $n; done; ip link delete lan0; ip link delete wan0; ip link delete tailscale0; true");
    neighbours();

    let stoker = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../stoker/target/aarch64-unknown-linux-musl/release/stoker");
    b.ssh.stoker_put(&root, &std::fs::read(stoker).unwrap()).unwrap();
    let call = |request: serde_json::Value| b.ssh.stoker_call(&root, &request);
    for (name, port) in [("bell", 7001), ("other", 7002)] {
        let _ = call(json!({"do": "stop", "name": name}));
        let _ = call(json!({"do": "remove", "name": name, "files": true}));
        std::fs::write(b.dir.join("bell.py"), BELL).unwrap();
        call(json!({"do": "save", "new": true, "config": {"name": name, "runner": "program", "entry": "bell.py", "args": [port.to_string()], "user": "pi", "ports": [port]}})).unwrap();
        b.ssh.upload(&root, &Job::default(), &[b.dir.join("bell.py")], &format!("/var/lib/stoker/apps/{name}"), false, false, |_, _| ()).unwrap();
        on(&format!("chmod 755 /var/lib/stoker/apps/{name}/bell.py"));
        call(json!({"do": "start", "name": name})).unwrap();
    }
    on("cp /var/lib/stoker/apps/bell/bell.py /usr/local/bin/bell.py; printf '[Service]\\nExecStart=/usr/local/bin/bell.py 7003\\n[Install]\\nWantedBy=multi-user.target\\n' > /etc/systemd/system/lamp.service; systemctl daemon-reload; systemctl enable -q lamp; systemctl restart lamp; sleep 1");
    // Can the app behind this port reach home, Tailscale and the internet?
    let reaches = |port: u16| {
        let ask = |to: &str| on(&format!("python3 -c 'import socket; s = socket.create_connection((\"127.0.0.1\", {port}), 4); s.sendall(b\"{to} 3000\"); print(s.recv(9).decode())'"));
        [ask("192.168.77.20"), ask("100.101.1.2"), ask("203.0.113.9")].map(|a| a == "yes")
    };
    assert_eq!([reaches(7001), reaches(7002), reaches(7003)], [[true; 3]; 3]);
    let f = b.ssh.firewall(&d, true).unwrap();
    let group = |f: &pi_remote::firewall::Firewall, title: &str| f.apps.iter().find(|a| a.title == title).unwrap().group.clone();
    assert_eq!((group(&f, "bell").as_deref(), group(&f, "lamp").as_deref()), (Some("stoker/bell"), Some("lamp.service")), "{f:?}");

    let out = |group: &str, open: &[Place]| Out { group: group.into(), open: open.to_vec() };
    let mut r = rules(&[]);
    r.out = vec![out("stoker/bell", &[Home]), out("lamp.service", &[])];
    b.ssh.set_firewall(&root, r).unwrap();
    let as_told = [[true, false, false], [true; 3], [false; 3]];
    let now = || [reaches(7001), reaches(7002), reaches(7003)];
    assert_eq!(now(), as_told);
    assert_eq!(on("python3 /usr/local/bin/knock.py tcp 203.0.113.9 3000"), "hello", "the rest of the Pi goes where it likes");

    // Each start gives an app a new control group. The limits must follow.
    call(json!({"do": "restart", "name": "bell"})).unwrap();
    on("systemctl restart lamp; sleep 1.5");
    assert_eq!(now(), as_told);
    on("kill -9 $(systemctl show -p MainPID --value lamp) $(pgrep -f '[b]ell.py 7001'); systemctl reset-failed lamp; systemctl start lamp; sleep 4");
    assert_eq!(now(), as_told);
    on("systemctl restart stoker; sleep 3");
    assert_eq!(now(), as_told);

    // New services start with what "fresh" says, those that were named keep theirs
    let mut r = rules(&[]);
    r.fresh = Fresh { ins: vec![Home, Tailscale], out: vec![Tailscale] };
    r.out = vec![out("lamp.service", &[Home, Tailscale, Internet])];
    b.ssh.set_firewall(&root, r).unwrap();
    assert_eq!(now(), [[true, false, false], [false, true, false], [true; 3]]);
    assert_eq!(on("ls -d /etc/systemd/system/*.service.d/50-pi-remote-firewall.conf 2>/dev/null; ls /etc/systemd/system/*.service.d/50-pi-remote-firewall.conf"), "/etc/systemd/system/stoker.service.d/50-pi-remote-firewall.conf\n/etc/systemd/system/stoker.service.d/50-pi-remote-firewall.conf");

    // The whole system starts anew. The rules are there before the network, and the router after it.
    let mut r = rules(&[(7002, &[]), (3030, &[Home])]);
    r.fresh.out = vec![Tailscale];
    r.out = vec![out("lamp.service", &[])];
    b.ssh.set_firewall(&root, r).unwrap();
    let before = b.ssh.power(&root, false).unwrap();
    let since = Instant::now();
    while !b.ssh.came_back(&d, &before).unwrap_or(false) {
        assert!(since.elapsed() < Duration::from_secs(200), "it does not come back");
        std::thread::sleep(Duration::from_secs(1));
    }
    neighbours();
    let f = b.ssh.firewall(&d, true).unwrap();
    assert!(f.on, "{f:?}");
    assert_eq!(now(), [[true, false, false], [false, true, false], [false; 3]]);
    assert!(on("nft list set inet pi_remote routers").contains("elements = {"), "NetworkManager told the firewall about the router");
    let late = on("systemctl show -p ActiveEnterTimestampMonotonic --value pi-remote-firewall; systemctl show -p ActiveEnterTimestampMonotonic --value network-pre.target NetworkManager | head -n 1");
    let times: Vec<u64> = late.lines().map(|l| l.parse().unwrap_or(0)).collect();
    assert!(times[0] > 0 && (times[1] == 0 || times[0] <= times[1]), "{times:?}");

    b.ssh.set_firewall(&root, Rules { on: false, ..rules(&[]) }).unwrap();
    assert_eq!(now(), [[true; 3]; 3]);
    assert_eq!(on("nft list tables | grep pi_remote; ls /etc/systemd/system /etc/NetworkManager/dispatcher.d /etc/systemd/system/*.d | grep pi-remote; true"), "");
}
