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
        assert!(e.contains("said.serverDidNotTake") && !e.contains("wrong"), "{e}");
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

/// Cloudflare and its program are made up, see test/fake-pi/cloudflared. The rest is true: systemd, the websites and SSH.
#[test]
fn a_tunnel_makes_apps_public_and_takes_it_back() {
    both("tunnel", |pi| {
        let root = |name: &str, args: &[&str]| pi.tool(&pi.root, name, args, "").unwrap();
        let fails = |name: &str, args: &[&str]| pi.fails(name, args, "");
        let facts = || root("tunnel-facts", &[]);
        let sign_in = || {
            assert_eq!(root("tunnel-signin", &["ask"]), "https://dash.cloudflare.com/argotunnel?aud=&callback=https%3A%2F%2Flogin.cloudflareaccess.org%2Fdemo%3D\n");
            pi.sh("touch /opt/cf/signed-in; n=0; until [ -s /run/pi-remote-tunnel/.cloudflared/cert.pem ]; do sleep .2; n=$((n + 1)); [ $n -lt 50 ]; done; rm /opt/cf/signed-in");
        };
        pi.sh("mkdir -p /opt/cf; echo '[{\"id\":\"cccccccccccccccccccccccccccccccc\",\"name\":\"www.example.com\",\"content\":\"192.0.2.1\"}]' > /opt/cf/dns.json");
        for to in ["/opt/cf/program", "/usr/local/bin/curl"] {
            docker(&["cp", "-q", concat!(env!("CARGO_MANIFEST_DIR"), "/../test/fake-pi/cloudflared"), &format!("{}:{to}", pi.spare.0)]);
        }
        pi.sh("mkdir -p /srv/open /srv/login; echo '<title>My music</title>' > /srv/open/index.html; echo '<input type=\"password\">' > /srv/login/index.html
            systemd-run -q --unit open python3 -m http.server -d /srv/open 4533; systemd-run -q --unit login python3 -m http.server -d /srv/login 8096
            systemd-run -q --unit mute python3 -c 'import socket, time; s = socket.create_server((\"127.0.0.1\", 5432)); time.sleep(9999)'
            n=0; until [ $(ss -Hltn | grep -cE ':(4533|8096|5432) ') = 3 ]; do sleep .2; n=$((n + 1)); [ $n -lt 50 ]; done");

        assert!(!facts().contains("@program") && !facts().contains("@domain"));
        assert_eq!(pi.tool(&pi.me, "tunnel-install", &[], "").unwrap_err().kind, ErrorKind::Denied);
        for (how, says) in [("offline", "said.tunnelNoDownload"), ("damaged", "said.tunnelDamaged"), ("broken", "said.tunnelNotForBoard")] {
            pi.sh(&format!("touch /opt/cf/{how}"));
            assert!(fails("tunnel-install", &[]).contains(says), "{how}");
            pi.sh(&format!("rm /opt/cf/{how}; [ -z \"$(ls /usr/local/lib/pi-remote | grep cloudflared)\" ]"));
        }
        assert!(fails("tunnel-signin", &["ask"]).contains("said.tunnelNoProgram"));
        root("tunnel-install", &[]);
        assert!(facts().contains("@program 2026.12.2") && pi.sh("systemctl is-active pi-remote-tunnel-update.timer") == "active");

        // Only websites, and never SSH, whatever its port.
        assert_eq!(root("tunnel-look", &["4533"]), "scheme http\nlogin no\ntitle My music\n");
        assert!(root("tunnel-look", &["8096"]).contains("login yes"));
        assert!(fails("tunnel-look", &["22"]).contains("said.tunnelNeverSsh") && fails("tunnel-look", &["5432"]).contains("said.tunnelNoWebsite"));

        assert!(fails("tunnel-add", &["music.example.com", "4533", "http", "no"]).contains("said.tunnelSignInFirst"));
        sign_in();
        assert!(facts().contains("@signed example.com"), "{}", facts());
        assert!(fails("tunnel-add", &["ssh.example.com", "22", "http", "no"]).contains("said.tunnelNeverSsh"));
        assert_eq!(root("tunnel-add", &["music.example.com", "4533", "http", "no"]), "");
        let now = facts();
        assert!(now.contains("@state active enabled") && now.contains("@lines 4") && now.contains("music.example.com http 4533 on") && now.contains("@domain example.com"), "{now}");
        assert_eq!(root("tunnel-check", &["music.example.com"]), "yes 200\n");
        assert!(fails("tunnel-add", &["music.example.com", "8096", "http", "no"]).contains("said.tunnelHasName"));

        // Nothing secret gets out, and the program runs as nobody in particular.
        let all = format!("{now}{}", pi.facts(&pi.root));
        assert!(!all.contains("SECRET") && !pi.sh("cat /etc/pi-remote/tunnel/config.yml; ps -eo args; journalctl --no-pager").contains("SECRET"));
        assert_eq!(pi.sh("stat -c '%a %U %G' /etc/pi-remote/tunnel/tunnel.json /run/pi-remote-tunnel; ps -o user:20= -p $(systemctl show -p MainPID --value pi-remote-tunnel)"), "640 root pi-remote-tunnel\n700 root root\npi-remote-tunnel");

        // A name that leads elsewhere stays, unless somebody says otherwise. One of another domain leaves nothing behind.
        assert!(root("tunnel-add", &["www.example.com", "8096", "http", "no"]) == "taken\n" && pi.sh("cat /opt/cf/dns.json").contains("192.0.2.1"));
        assert!(fails("tunnel-add", &["a.other.net", "8096", "http", "no"]).contains("said.tunnelOtherDomain"));
        assert!(!pi.sh("cat /opt/cf/dns.json").contains("other.net") && !facts().contains("other.net"));
        root("tunnel-add", &["www.example.com", "8096", "http", "yes"]);

        root("tunnel", &["pause", "music.example.com"]);
        assert!(facts().contains("music.example.com http 4533 off"));
        assert_eq!(root("tunnel-check", &["music.example.com"]) + &root("tunnel-check", &["www.example.com"]), "yes 503\nyes 200\n");
        root("tunnel", &["resume", "music.example.com"]);
        pi.sh("systemctl stop open");
        assert_eq!(root("tunnel-check", &["music.example.com"]), "no app\n");
        assert!(root("tunnel-speed", &["music.example.com"]).starts_with("answer -\n"));

        // What the tunnel brings is counted for each app. Somebody at home who opens the same app is not.
        pi.sh("systemctl reset-failed open 2>/dev/null; systemd-run -q --unit open python3 -m http.server -d /srv/open 4533; n=0; until ss -Hltn | grep -q ':4533 '; do sleep .2; n=$((n + 1)); [ $n -lt 50 ]; done");
        let visit = |who: &str, times: u32| pi.sh(&format!("id=$(id -u {who}); for i in $(seq {times}); do setpriv --reuid $id --clear-groups /usr/bin/curl -s -o /dev/null http://localhost:4533/; done"));
        let traffic = |letter: &str| {
            let out = root("tunnel-traffic", &["1440"]);
            let sum = |n: usize| out.lines().filter(|l| l.starts_with(letter) && l.contains(" music.example.com ")).map(|l| l.split(' ').nth(n).unwrap().parse::<u64>().unwrap()).sum::<u64>();
            (sum(3), sum(4), sum(5))
        };
        visit("pi", 3);
        // To measure how fast the app is doesn't count as a visit either.
        let speed = root("tunnel-speed", &["music.example.com"]);
        let value = |k: &str| speed.lines().find_map(|l| l.strip_prefix(k)).unwrap_or_else(|| panic!("no {k}in {speed}")).split(' ').next().unwrap().parse::<f64>().unwrap();
        assert!(speed.lines().filter(|l| l.starts_with("answer ")).count() == 5 && value("answer ") < 2.0 && value("cpu ") < 100.0, "{speed}");
        assert!(value("memory ") > 3e6 && value("memory ") < value("total ") && speed.ends_with("way 18.5\nerrors 3 1204\n"), "{speed}");
        assert!(pi.tool(&pi.me, "tunnel-speed", &["music.example.com"], "").unwrap().contains("way 18.5"));
        assert_eq!(traffic("d"), (0, 0, 0));
        visit("pi-remote-tunnel", 7);
        let (asks, from, to) = traffic("d");
        assert!(asks == 7 && from > 700 && to > 700 && traffic("h") == (asks, from, to), "{asks} {from} {to}");
        // It stays over a pause, a new start and an emptied nftables, and is on the card then.
        root("tunnel", &["pause", "music.example.com"]);
        root("tunnel", &["resume", "music.example.com"]);
        visit("pi-remote-tunnel", 2);
        pi.sh("systemctl start pi-remote-tunnel-count; nft flush ruleset; systemctl start pi-remote-tunnel-count");
        visit("pi-remote-tunnel", 1);
        assert_eq!(traffic("d").0, 10);
        assert!(pi.sh("stat -c %a /var/lib/pi-remote/tunnel-traffic; systemctl is-active pi-remote-tunnel-count.timer") == "600\nactive");
        // What is older than a month goes.
        pi.sh("f=/var/lib/pi-remote/tunnel-traffic; { echo \"$(($(date +%s) / 3600 * 3600 - 86400 * 40)) music.example.com 5 5 5\"; cat $f; } > $f.x; mv $f.x $f");
        pi.sh("systemctl start pi-remote-tunnel-count");
        assert_eq!(traffic("d").0, 10);
        // A tunnel from before could not count yet.
        pi.sh("systemctl disable -q --now pi-remote-tunnel-count.timer; rm -r /usr/local/lib/pi-remote/tunnel-count /etc/systemd/system/pi-remote-tunnel.service.d; systemctl daemon-reload; nft flush ruleset");
        assert_eq!(root("tunnel-traffic", &["1440"]), "off\n");
        root("tunnel-count", &[]);
        visit("pi-remote-tunnel", 1);
        assert_eq!(traffic("d").0, 11);
        pi.sh("systemctl stop open");

        // Without internet systemd still says "active".
        pi.sh("touch /opt/cf/offline");
        assert!(facts().contains("@state active enabled\n@lines 0"));
        pi.sh("rm /opt/cf/offline");
        root("tunnel", &["off", ""]);
        assert!(facts().contains("@state inactive disabled"));
        root("tunnel", &["on", ""]);

        // A newer version comes by itself. One that does not run never takes the place of one that does.
        pi.sh("touch /opt/cf/newer; systemctl start pi-remote-tunnel-update");
        assert!(facts().contains("@program 2026.12.3") && facts().contains("@lines 4"));
        pi.sh("rm /opt/cf/newer; touch /opt/cf/broken; systemctl start pi-remote-tunnel-update || true; rm /opt/cf/broken");
        assert!(facts().contains("@program 2026.12.3") && facts().contains("@lines 4"));

        assert_eq!(root("tunnel", &["remove", "music.example.com"]), "");
        assert!(!pi.sh("cat /opt/cf/dns.json").contains("music"));
        // Without the right to delete the entry, or without a sign-in, the app remembers what is left.
        pi.sh("touch /opt/cf/no-dns");
        assert_eq!(root("tunnel", &["remove", "www.example.com"]), "left www.example.com\n");
        let now = facts();
        assert!(now.contains("@left\nwww.example.com") && now.contains("@state inactive disabled"), "{now}");
        pi.sh("rm /opt/cf/no-dns");
        assert_eq!(root("tunnel", &["remove", "www.example.com"]), "");
        root("tunnel-add", &["music.example.com", "8096", "http", "no"]);
        root("tunnel-signin", &["forget"]);
        assert!(!facts().contains("@signed") && pi.sh("ls /run") .lines().all(|l| l != "pi-remote-tunnel"));
        sign_in();

        // Somebody else's tunnel is only there to see.
        pi.sh("mkdir -p /etc/cloudflared; printf 'ingress:\\n  - hostname: old.example.org\\n    service: http://localhost:1\\n' > /etc/cloudflared/config.yml
            printf '[Service]\\nExecStart=/bin/sleep 9999\\n' > /etc/systemd/system/cloudflared.service; systemctl daemon-reload; systemctl start cloudflared");
        assert!(facts().contains("@other cloudflared.service active\nold.example.org\n"));

        assert_eq!(root("tunnel-remove", &[]), "");
        assert_eq!(pi.sh("cat /opt/cf/dns.json /opt/cf/tunnels.json"), "[]{}");
        assert_eq!(pi.sh("ls -d /etc/pi-remote/tunnel /run/pi-remote-tunnel /usr/local/lib/pi-remote/* /etc/systemd/system/pi-remote-tunnel* /var/lib/pi-remote/tunnel-traffic /run/pi-remote-tunnel-ports* 2>/dev/null; nft list tables | grep tunnel; id pi-remote-tunnel 2>/dev/null; systemctl is-active cloudflared"), "active");
    });
}
