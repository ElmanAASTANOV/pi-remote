//! VPNs on a stand-in Pi of its own. NetworkManager, Tailscale and ZeroTier are made up, OpenVPN is the real one.

mod common;

use common::{docker, Bench, Spare};
use pi_remote::devices::{Device, RunAs};
use pi_remote::ssh::{ErrorKind, SshError};
use std::time::{Duration, Instant};

struct Pi {
    b: Bench,
    me: Device,
    root: Device,
    spare: Spare,
}

impl Pi {
    fn start(name: &str, image: &str, password: Option<&str>) -> Self {
        let b = Bench::new(name);
        let spare = Spare::start_as(&b, image);
        let me = b.trusted("spare");
        let root = Device { run_as: Some(RunAs { user: "root".into(), password: password.map(Into::into) }), ..me.clone() };
        Pi { b, me, root, spare }
    }
    #[track_caller]
    fn tool(&self, d: &Device, name: &str, args: &[&str], input: &str) -> Result<String, SshError> {
        self.b.ssh.tool(d, name, &args.iter().map(|a| a.to_string()).collect::<Vec<_>>(), input)
    }
    #[track_caller]
    fn fails(&self, name: &str, args: &[&str], input: &str) -> String {
        self.tool(&self.root, name, args, input).unwrap_err().message
    }
    #[track_caller]
    fn facts(&self, d: &Device) -> String {
        self.tool(d, "vpn-facts", &[], "").unwrap()
    }
    fn sh(&self, script: &str) -> String {
        docker(&["exec", &self.spare.0, "sh", "-c", script])
    }
    fn trials(&self) -> String {
        self.sh("systemctl list-units --no-legend 'pi-remote-trial-*' | wc -l")
    }
    fn mock(&self, program: &str) {
        docker(&["cp", "-q", &format!("{}/../test/fake-pi/{program}", env!("CARGO_MANIFEST_DIR")), &format!("{}:/usr/local/bin/{program}", self.spare.0)]);
    }
}

fn both(name: &str, test: impl Fn(Pi) + Sync) {
    std::thread::scope(|s| {
        s.spawn(|| test(Pi::start(&format!("{name}-new"), "pi-remote-fake-pi", None)));
        s.spawn(|| test(Pi::start(&format!("{name}-old"), "pi-remote-fake-pi-old", Some("raspberry"))));
    });
}

fn wireguard(name: &str, server: &str) -> String {
    format!("[connection]\nid={name}\nuuid=\ntype=wireguard\ninterface-name={name}\nautoconnect=false\n\n[wireguard]\nprivate-key=SECRET\n\n[wireguard-peer.KEY]\nendpoint={server}:51820\n\n[ipv4]\nmethod=manual\naddress1=10.7.0.2/32\n")
}

/// The radio is in the same trial as a VPN: whoever comes in over it has to get back in.
#[test]
fn wifi_goes_off_only_if_we_still_get_in() {
    both("wifi-off", |pi| {
        pi.mock("nmcli");
        let radio = || pi.sh("nmcli -t -f WIFI general");
        assert_eq!(pi.tool(&pi.me, "wifi-off", &[], "").unwrap_err().kind, ErrorKind::Denied);
        assert_eq!(radio(), "enabled");
        // The stand-in has a cable, so it stays off.
        pi.tool(&pi.root, "wifi-off", &[], "").unwrap();
        assert_eq!((radio().as_str(), pi.trials().as_str()), ("disabled", "0"));
        pi.b.ssh.change_wifi(&pi.root, "on", "").unwrap();
        assert_eq!(radio(), "enabled");

        // Without the cable nobody gets in any more, and it comes back by itself.
        pi.sh("touch /run/fake-nmcli/only-wifi");
        let since = Instant::now();
        let refused = pi.tool(&pi.root, "wifi-off", &[], "").unwrap_err();
        assert_eq!(refused.kind, ErrorKind::Unreachable, "{}", refused.message);
        while radio() != "enabled" {
            assert!(since.elapsed() < Duration::from_secs(90), "it stays off");
            std::thread::sleep(Duration::from_secs(1));
        }
        assert!(since.elapsed() > Duration::from_secs(20));
        std::thread::sleep(Duration::from_secs(3));
        pi.facts(&pi.me); // and we get in
        assert_eq!(pi.trials(), "0");
    });
}

#[test]
fn wireguard_comes_goes_and_never_cuts_us_off() {
    both("vpn-wg", |pi| {
        let add = |name: &str, server: &str| pi.tool(&pi.root, "vpn-add", &["nm", name], &wireguard(name, server));
        let id = |name: &str| pi.facts(&pi.me).lines().find(|l| l.starts_with("nm:") && l.ends_with(&format!(":{name}"))).map(|l| l.splitn(3, ':').take(2).collect::<Vec<_>>().join(":")).unwrap();
        assert_eq!(pi.tool(&pi.me, "vpn-add", &["nm", "Berlin"], "").unwrap_err().kind, ErrorKind::Denied);
        add("Berlin", "vpn.example.com").unwrap();
        assert!(add("berlin", "vpn.example.com").unwrap_err().message.contains("said.deviceAlreadyHasVpn"));
        assert!(add("eth0", "vpn.example.com").unwrap_err().message.contains("said.deviceAlreadyHasNetwork"));
        assert_eq!(pi.sh("cat /etc/NetworkManager/system-connections/pi-remote-*.nmconnection | grep -c SECRET; stat -c %a /etc/NetworkManager/system-connections/pi-remote-*"), "1\n600");

        let berlin = id("Berlin");
        assert!(pi.facts(&pi.me).contains(&format!("{berlin}:wireguard:no:::Berlin")));
        assert!(pi.fails("vpn", &["auto", &berlin], "").contains("said.connectFirstSoApp"));
        pi.tool(&pi.root, "vpn", &["up", &berlin], "").unwrap();
        let facts = pi.facts(&pi.me);
        assert!(facts.contains(&format!("{berlin}:wireguard:no:Berlin:activated:Berlin")) && facts.contains("10.7.0.2") && !facts.contains("SECRET"), "{facts}");
        pi.tool(&pi.root, "vpn", &["up", &berlin], "").unwrap_or_default();
        pi.tool(&pi.root, "vpn", &["auto", &berlin], "").unwrap();
        assert!(pi.facts(&pi.me).contains(&format!("{berlin}:wireguard:yes:")));
        assert!(pi.fails("vpn-remove", &[&berlin], "").contains("said.disconnectFirst"));
        pi.tool(&pi.root, "vpn", &["down", &berlin], "").unwrap();
        pi.tool(&pi.root, "vpn-remove", &[&berlin], "").unwrap();
        assert!(pi.fails("vpn", &["up", &berlin], "").contains("said.deviceNoLongerHasVpn"));

        // A server that does not answer leaves nothing behind.
        add("Gone", "gone.example.com").unwrap();
        assert!(pi.fails("vpn", &["up", &id("Gone")], "").contains("No valid secrets"));
        assert_eq!(pi.trials(), "0");

        // This one cuts us off, so the device disconnects by itself.
        add("Cut", "cut.example.com").unwrap();
        let cut = id("Cut");
        let since = Instant::now();
        let e = pi.tool(&pi.root, "vpn", &["up", &cut], "").unwrap_err();
        assert!(e.message.contains("said.couldNoLongerReach"), "{e:?}");
        while pi.sh("systemctl is-active -q ssh && ! [ -e /sys/class/net/Cut ] && echo yes || true") != "yes" {
            assert!(since.elapsed() < Duration::from_secs(70), "the device did not come back");
            std::thread::sleep(Duration::from_secs(1));
        }
        assert!(pi.facts(&pi.me).contains(&format!("{cut}:wireguard:no:::Cut")));
    });
}

#[test]
fn openvpn_connects_to_a_true_server() {
    both("vpn-ovpn", |pi| {
        // A server on the same stand-in, which wants a certificate, and for the second port also a password.
        pi.sh(r#"set -e; mkdir -p /tmp/s && cd /tmp/s
            openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -days 9 -subj /CN=ca -keyout ca.key -out ca.crt 2>/dev/null
            for n in server client; do
              openssl req -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -subj /CN=$n -keyout $n.key -out $n.csr 2>/dev/null
              openssl x509 -req -in $n.csr -CA ca.crt -CAkey ca.key -CAcreateserial -days 9 -out $n.crt 2>/dev/null
            done
            printf '#!/bin/sh\n[ "$(sed -n 1p "$1")/$(sed -n 2p "$1")" = "anna/two words" ]\n' > check; chmod 755 check
            serve() { systemd-run -q --unit server$1 openvpn --cd /tmp/s --dev-type tun --dev srv$1 --server 10.$2.0.0 255.255.255.0 --port $1 --proto udp4 --ca ca.crt --cert server.crt --key server.key --dh none --ecdh-curve prime256v1 $3 $4 $5 $6 $7; }
            serve 1194 81
            serve 1195 82 --script-security 2 --auth-user-pass-verify /tmp/s/check via-file"#);
        let client = |name: &str, port: u16, login: bool| {
            let (ca, cert, key) = (pi.sh("cat /tmp/s/ca.crt"), pi.sh("cat /tmp/s/client.crt"), pi.sh("cat /tmp/s/client.key"));
            let login = if login { format!("auth-user-pass {name}.login\nauth-retry none\n") } else { String::new() };
            format!("dev {name}\ndev-type tun\nscript-security 1\n{login}client\nproto udp4\nremote 127.0.0.1\nrport {port}\n<ca>\n{ca}\n</ca>\n<cert>\n{cert}\n</cert>\n<key>\n{key}\n</key>\n")
        };
        let add = |name: &str, user: &str, port: u16| pi.tool(&pi.root, "vpn-add", &["openvpn", name], &format!("{user}\n{}", client(name, port, port == 1195))).unwrap();
        let unit = |name: &str| format!("unit:openvpn-client@{name}.service");

        add("Work", "\n", 1194);
        assert_eq!(pi.sh("ls /etc/openvpn/client; stat -c %a /etc/openvpn/client/Work.conf"), "Work.conf\n600");
        pi.tool(&pi.root, "vpn", &["up", &unit("Work")], "").unwrap();
        let facts = pi.facts(&pi.root);
        assert!(facts.contains(&format!("{}:active:disabled", unit("Work"))) && facts.contains("10.81.0.") && !facts.contains("PRIVATE KEY"), "{facts}");
        pi.tool(&pi.root, "vpn", &["auto", &unit("Work")], "").unwrap();
        assert!(pi.facts(&pi.me).contains(&format!("{}:active:enabled", unit("Work"))));
        assert!(pi.fails("vpn-remove", &[&unit("Work")], "").contains("said.disconnectFirst"));
        pi.tool(&pi.root, "vpn", &["down", &unit("Work")], "").unwrap();
        pi.tool(&pi.root, "vpn-remove", &[&unit("Work")], "").unwrap();

        add("Good", "anna\ntwo words", 1195);
        pi.tool(&pi.root, "vpn", &["up", &unit("Good")], "").unwrap();
        pi.tool(&pi.root, "vpn", &["down", &unit("Good")], "").unwrap();
        add("Bad", "anna\nwrong", 1195);
        let e = pi.fails("vpn", &["up", &unit("Bad")], "");
        assert!(e.contains("did not take the user name or the password") && !e.contains("wrong"), "{e}");
        // Nobody answers there.
        add("Nobody", "\n", 1196);
        assert!(pi.fails("vpn", &["up", &unit("Nobody")], "").contains("said.serverDidNotAnswer"));
        for name in ["Good", "Bad", "Nobody"] {
            pi.tool(&pi.root, "vpn-remove", &[&unit(name)], "").unwrap();
        }
        assert_eq!(pi.sh("ls -A /etc/openvpn/client | wc -l"), "0");
        assert_eq!(pi.trials(), "0");
    });
}

#[test]
fn tailscale_and_zerotier() {
    both("vpn-mesh", |pi| {
        assert!(pi.fails("vpn-signin", &[], "").contains("said.deviceHasNoTailscale"));
        pi.mock("tailscale");
        pi.mock("zerotier-cli");
        for service in ["tailscaled", "zerotier-one"] {
            pi.sh(&format!("printf '[Service]\\nExecStart=/bin/sleep 9999\\n' > /etc/systemd/system/{service}.service; systemctl daemon-reload; systemctl start {service}"));
        }
        let state = |s: &str| assert!(pi.facts(&pi.me).contains(&format!("\"BackendState\": \"{s}\"")), "{s}: {}", pi.facts(&pi.me));
        state("Running");
        assert!(pi.fails("vpn-remove", &["tailscale"], "").contains("said.disconnectFirst"));
        pi.tool(&pi.root, "vpn", &["down", "tailscale"], "").unwrap();
        state("Stopped");
        pi.tool(&pi.root, "vpn", &["up", "tailscale"], "").unwrap();
        state("Running");
        pi.tool(&pi.root, "vpn", &["down", "tailscale"], "").unwrap();
        pi.tool(&pi.root, "vpn-remove", &["tailscale"], "").unwrap();
        state("NeedsLogin");
        for _ in 0..2 {
            assert_eq!(pi.tool(&pi.root, "vpn-signin", &[], "").unwrap(), "https://login.tailscale.com/a/1234abcd\n");
        }
        pi.sh("touch /opt/tailscale-signed-in; sleep 2");
        state("Running");

        let earth = "zerotier:8056c2e21c000001";
        pi.tool(&pi.root, "vpn", &["up", earth], "").unwrap();
        assert!(pi.facts(&pi.root).contains("\"id\":\"8056c2e21c000001\""));
        pi.tool(&pi.root, "vpn", &["down", earth], "").unwrap();
        assert!(!pi.facts(&pi.root).contains("8056c2e21c000001"));
        assert_eq!(pi.trials(), "0");
    });
}
