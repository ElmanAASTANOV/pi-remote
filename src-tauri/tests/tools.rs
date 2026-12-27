//! Services, jobs, scripts at startup and logs on a stand-in Pi of its own.

mod common;

use common::{docker, Bench, Spare};
use pi_remote::devices::{Device, RunAs};
use pi_remote::ssh::{ErrorKind, SshError};
use pi_remote::upload::Job;
use std::time::{Duration, Instant};

struct Pi {
    b: Bench,
    me: Device,
    root: Device,
    spare: Spare,
}

impl Pi {
    fn start(name: &str, image: &str, password: Option<&str>) -> Self {
        Self::start_with(name, image, password, &[])
    }
    fn start_with(name: &str, image: &str, password: Option<&str>, more: &[&str]) -> Self {
        let b = Bench::new(name);
        let spare = Spare::start_with(&b, image, more);
        let me = b.trusted("spare");
        let root = Device { run_as: Some(RunAs { user: "root".into(), password: password.map(Into::into) }), ..me.clone() };
        Pi { b, me, root, spare }
    }
    fn tool(&self, d: &Device, name: &str, args: &[&str], input: &str) -> Result<String, SshError> {
        self.b.ssh.tool(d, name, &args.iter().map(|a| a.to_string()).collect::<Vec<_>>(), input)
    }
    fn sh(&self, script: &str) -> String {
        docker(&["exec", &self.spare.0, "sh", "-c", script])
    }
    fn until(&self, script: &str) {
        let since = Instant::now();
        while self.sh(&format!("{script} && echo yes || true")) != "yes" {
            assert!(since.elapsed() < Duration::from_secs(20), "waited too long for: {script}");
            std::thread::sleep(Duration::from_millis(200));
        }
    }
}

fn both(test: impl Fn(Pi) + Sync, name: &str) {
    std::thread::scope(|s| {
        s.spawn(|| test(Pi::start(&format!("{name}-new"), "pi-remote-fake-pi", None)));
        s.spawn(|| test(Pi::start(&format!("{name}-old"), "pi-remote-fake-pi-old", Some("raspberry"))));
    });
}

#[test]
fn services_start_stop_and_never_lock_us_out() {
    both(|pi| {
        pi.sh("printf '[Service]\\nExecStart=/bin/sleep 999\\n[Install]\\nWantedBy=multi-user.target\\n' > /etc/systemd/system/nap.service
               printf '[Service]\\nExecStart=/bin/sh -c \"echo no bed; exit 3\"\\n' > /etc/systemd/system/broken.service; systemctl daemon-reload");
        assert_eq!(pi.tool(&pi.me, "unit", &["start", "nap.service"], "").unwrap_err().kind, ErrorKind::Denied);
        for (what, check) in [("start", "systemctl is-active -q nap"), ("on", "systemctl is-enabled -q nap"), ("off", "! systemctl is-enabled -q nap"), ("stop", "! systemctl is-active -q nap")] {
            pi.tool(&pi.root, "unit", &[what, "nap.service"], "").unwrap();
            pi.until(check);
        }
        let all = pi.tool(&pi.me, "units", &[], "").unwrap();
        assert!(all.contains("Id=ssh.service") && all.contains("@files") && all.contains("nap.service"), "{all}");
        assert!(pi.tool(&pi.me, "unit-file", &["nap.service"], "").unwrap().contains("sleep 999"));
        assert!(pi.tool(&pi.root, "unit", &["stop", "gone.service"], "").unwrap_err().message.contains("no longer has"));

        // Nobody gets in without ssh, so the device starts it again.
        let e = pi.tool(&pi.root, "unit", &["stop", "ssh.service"], "").unwrap_err();
        assert!(e.message.contains("took the change back"), "{e:?}");
        pi.until("systemctl is-active -q ssh");
        pi.tool(&pi.root, "unit", &["restart", "ssh.service"], "").unwrap();
        assert_eq!(pi.sh("systemctl list-units --no-legend 'pi-remote-trial-*' | wc -l"), "0");
    }, "units");
}

#[test]
fn jobs_and_scripts_come_and_go() {
    both(|pi| {
        let save = |args: &[&str], text: &str| pi.tool(&pi.root, "task-save", args, text);
        save(&["job-hello", "Say 100% hello", "pi", "*-*-* 03:00:00", "no", "yes"], "id -un > /tmp/who\npwd >> /tmp/who\n").unwrap();
        assert!(save(&["job-hello", "Again", "pi", "*-*-* 03:00:00", "no", "yes"], "true").unwrap_err().message.contains("already"));
        assert!(save(&["job-odd", "Odd", "pi", "every now and then", "no", "yes"], "true").unwrap_err().message.contains("does not understand"));
        assert!(save(&["job-odd", "Odd", "nobody-here", "daily", "no", "yes"], "true").unwrap_err().message.contains("no user"));
        pi.until("systemctl is-active -q pi-remote-job-hello.timer");
        pi.tool(&pi.root, "task", &["run", "job-hello"], "").unwrap();
        pi.until("[ \"$(cat /tmp/who 2>/dev/null)\" = \"$(printf 'pi\\n/home/pi')\" ]");
        let all = pi.tool(&pi.me, "tasks", &[], "").unwrap();
        assert!(all.contains("Description=Say 100% hello") && all.contains("Id=pi-remote-job-hello.timer"), "{all}");
        assert_eq!(pi.tool(&pi.me, "task-text", &["job-hello"], "").unwrap(), "#!/bin/sh\nid -un > /tmp/who\npwd >> /tmp/who\n");

        // Paused stays paused, also when its text changes.
        pi.tool(&pi.root, "task", &["off", "job-hello"], "").unwrap();
        save(&["job-hello", "Hello", "pi", "hourly", "no", "no"], "#!/bin/sh\ntrue\n").unwrap();
        pi.until("! systemctl is-active -q pi-remote-job-hello.timer");

        save(&["startup-light", "Light", "pi", "", "yes", "yes"], "sleep 60 &\n").unwrap();
        pi.until("systemctl is-enabled -q pi-remote-startup-light.service");
        for id in ["job-hello", "startup-light"] {
            pi.tool(&pi.root, "task", &["delete", id], "").unwrap();
        }
        assert_eq!(pi.sh("ls /etc/pi-remote/tasks /etc/systemd/system | grep -c 'job-hello\\|startup-light' || true"), "0");
        assert!(pi.tool(&pi.me, "boot", &[], "").unwrap().contains("@blame"));
    }, "tasks");
}

#[test]
fn edits_one_line_of_cron() {
    both(|pi| {
        let cron = |d: &Device, args: &[&str]| pi.tool(d, "cron", &[args, &["", ""]].concat(), "");
        pi.sh("printf '# mine\\n0 1 * * *  a \\\\n b\\n0 1 * * * twice\\n0 1 * * * twice\\n' > /etc/cron.d/own");
        cron(&pi.root, &["", "/etc/cron.d/own", "0 1 * * *  a \\n b", "5 5 * * * new & \\1"]).unwrap();
        cron(&pi.root, &["", "/etc/cron.d/own", "0 1 * * * twice", ""]).unwrap();
        assert_eq!(pi.sh("cat /etc/cron.d/own"), "# mine\n5 5 * * * new & \\1\n0 1 * * * twice");
        assert!(cron(&pi.root, &["", "/etc/cron.d/own", "not there", "x"]).unwrap_err().message.contains("in the meantime"));
        assert_eq!(cron(&pi.me, &["", "/etc/cron.d/own", "# mine", ""]).unwrap_err().kind, ErrorKind::Denied);
    }, "cron");
}

#[test]
fn keeps_the_name_of_a_job_with_its_line() {
    both(|pi| {
        let cron = |old: &str, new: &str, old_name: &str, name: &str| pi.tool(&pi.me, "cron", &["", "", old, new, old_name, name], "");
        let now = || pi.sh("crontab -u pi -l");
        pi.sh("printf '# mine\\n0 1 * * * twice\\n' | crontab -u pi -");
        cron("", "0 1 * * * twice", "", r"Night & \1 100%").unwrap();
        assert_eq!(now(), "# mine\n0 1 * * * twice\n#pi-remote-name# Night & \\1 100%\n0 1 * * * twice");
        // Of two equal lines the one with this name.
        cron("0 1 * * * twice", "#pi-remote-paused# 0 1 * * * twice", r"Night & \1 100%", "Night").unwrap();
        assert_eq!(now(), "# mine\n0 1 * * * twice\n#pi-remote-name# Night\n#pi-remote-paused# 0 1 * * * twice");
        assert!(cron("0 1 * * * twice", "", "Night", "").unwrap_err().message.contains("in the meantime"));
        cron("0 1 * * * twice", "0 2 * * * once", "", "Day").unwrap();
        cron("#pi-remote-paused# 0 1 * * * twice", "", "Night", "").unwrap();
        assert_eq!(now(), "# mine\n#pi-remote-name# Day\n0 2 * * * once");
        cron("0 2 * * * once", "0 2 * * * once", "Day", "").unwrap();
        assert_eq!(now(), "# mine\n0 2 * * * once");
    }, "cron-name");
}

#[test]
fn adds_a_line_to_a_crontab_and_checks_its_files() {
    both(|pi| {
        let before = pi.sh("crontab -u pi -l");
        let line = r#"0 3 * * 1,3,5 (/home/pi/a.sh; date +\%F) >> "$HOME/cron.log" 2>&1"#;
        pi.tool(&pi.me, "cron", &["", "", "", line, "", ""], "").unwrap();
        assert_eq!(pi.sh("crontab -u pi -l"), format!("{before}\n{line}"));
        // The first line of somebody who has no crontab yet.
        pi.sh("crontab -r -u anna");
        assert_eq!(pi.tool(&pi.me, "cron", &["anna", "", "", "@reboot true", "", ""], "").unwrap_err().kind, ErrorKind::Denied);
        pi.tool(&pi.root, "cron", &["anna", "", "", "@reboot true", "", ""], "").unwrap();
        assert_eq!(pi.sh("crontab -u anna -l"), "@reboot true");
        assert!(pi.tool(&pi.me, "cron", &["", "", "", "99 * * * * true", "", ""], "").unwrap_err().message.contains("cron did not take it"));

        pi.sh("cd /home/pi; printf 'true\n' > 'my app.sh'; cp 'my app.sh' plain.sh; cp plain.sh secret.py; chmod 755 'my app.sh'; chmod 644 plain.sh; chmod 600 secret.py; mkdir -p box
               chown -R pi:pi /home/pi; chmod 755 /home/pi; printf 'true\n' > /home/anna/hers.sh; chmod 755 /home/anna/hers.sh; mkdir -p /opt/own; cp 'my app.sh' /opt/own/special; chmod 755 /opt/own/special");
        let check = |d: &Device, files: &str| pi.tool(d, "cron-check", &[], files).unwrap();
        let asked = "run\t/home/pi/my app.sh\nrun\t~/my app.sh\nrun\t./my app.sh\nrun\t/home/pi/plain.sh\nread\t$HOME/plain.sh\nrun\t/home/pi/gone.sh\nrun\t/home/pi/box\nrun\t/home/anna/hers.sh\nrun\tsh\nrun\tspecial\nrun\t$(reboot)\n";
        assert_eq!(check(&pi.me, asked).replace("/usr/bin/sh", "/bin/sh"), "ok\t/home/pi/my app.sh\nok\t/home/pi/my app.sh\nok\t./my app.sh\nnoexec\t/home/pi/plain.sh\nok\t/home/pi/plain.sh\nmissing\t\nfolder\t/home/pi/box\nclosed\t/home/anna\nok\t/bin/sh\nmissing\t\nmissing\t\n");
        // The answer is for the one who runs it.
        let anna = Device { run_as: Some(RunAs { user: "anna".into(), password: pi.root.run_as.as_ref().unwrap().password.clone() }), ..pi.me.clone() };
        assert_eq!(check(&anna, "run\t~/hers.sh\nread\t/home/pi/secret.py\n"), "ok\t/home/anna/hers.sh\nnoread\t/home/pi/secret.py\n");
        assert_eq!(check(&pi.root, "run\t/home/anna/hers.sh\nrun\t/home/pi/plain.sh\n"), "ok\t/home/anna/hers.sh\nnoexec\t/home/pi/plain.sh\n");
        pi.sh("printf 'PATH=\"/opt/own:/usr/bin\"\n' | crontab -u pi -");
        assert_eq!(check(&pi.me, "run\tspecial"), "ok\t/opt/own/special\n");
    }, "cron-add");
}

#[test]
fn reads_logs_once_and_live() {
    both(|pi| {
        pi.sh("logger -t oven 'the bread is ready'; logger -t oven -p user.err 'the bread burns'; journalctl --sync");
        let read = |p: &str, words: &str| pi.tool(&pi.root, "journal", &["50", "", p, "", "", "", "no", words, "no"], "").unwrap();
        assert!(read("", "BREAD IS").contains("the bread is ready"));
        let bad = read("3", "bread");
        assert!(bad.contains("burns") && !bad.contains("ready"), "{bad}");
        assert!(pi.tool(&pi.me, "journal-facts", &[], "").unwrap().contains("@usage"));
        for args in [["keep", ""], ["shrink", "10M"], ["forget", ""]] {
            pi.tool(&pi.root, "journal-do", &args, "").unwrap();
        }

        let job = Job::default();
        let (say, heard) = std::sync::mpsc::channel();
        let args: Vec<String> = ["0", "", "", "", "", "", "no", "", "yes"].map(String::from).into();
        std::thread::scope(|s| {
            let watching = s.spawn(|| pi.b.ssh.watch_tool(&pi.root, &job, "journal", &args, move |t| drop(say.send(t))));
            pi.until("pgrep -x journalctl > /dev/null");
            pi.sh("sleep 1; logger -t oven 'grüße live'");
            let mut all = String::new();
            while !all.contains("live") {
                all += &heard.recv_timeout(Duration::from_secs(15)).expect("no live line");
            }
            job.stop();
            assert_eq!(watching.join().unwrap().unwrap_err().kind, ErrorKind::Stopped);
        });
        pi.until("! pgrep -x journalctl > /dev/null"); // nothing stays behind
    }, "logs");
}

#[test]
fn changes_ssh_and_never_locks_us_out() {
    let other = |name: &str, image: &str, password: Option<&str>| {
        // A port that is free on this Mac leads to the same one in there.
        let port = std::net::TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port().to_string();
        let pi = Pi::start_with(name, image, password, &["-p", &format!("127.0.0.1:{port}:{port}")]);
        let facts = |d: &Device| pi.tool(d, "ssh-facts", &[], "").unwrap();
        let mine = facts(&pi.me);
        assert!(mine.contains("active=active") && mine.contains("@file /etc/ssh/sshd_config") && mine.contains("SHA256:") && !mine.contains("@effective"), "{mine}");
        assert!(facts(&pi.root).contains("\nport 22\n"));
        assert_eq!(pi.tool(&pi.me, "ssh-set", &["root", "no"], "").unwrap_err().kind, ErrorKind::Denied);

        // Keys: add, not twice, not rubbish, take away.
        let keys = pi.b.ssh.mac_keys(&pi.me).unwrap();
        assert!(keys.works && !keys.keys.is_empty());
        let key = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl a friend\n";
        let print = "SHA256:+DiY3wvvV6TuJJhbpZisF/zLDA0zPMSvHdkr4UvCOqU";
        pi.sh("printf %s \"$(cat /home/pi/.ssh/authorized_keys)\" > /home/pi/.ssh/authorized_keys"); // no line end
        pi.tool(&pi.me, "ssh-key", &["add"], key).unwrap();
        assert!(facts(&pi.me).contains(print));
        assert!(pi.tool(&pi.me, "ssh-key", &["add"], key).unwrap_err().message.contains("already"));
        assert!(pi.tool(&pi.me, "ssh-key", &["add"], "ssh-ed25519 AAAA\n").unwrap_err().message.contains("not complete"));
        assert!(pi.tool(&pi.me, "ssh-key", &["add"], "command=x\n").unwrap_err().message.contains("not a public key"));
        pi.tool(&pi.me, "ssh-key-remove", &["remove", print], "").unwrap();
        assert!(!facts(&pi.me).contains(print) && pi.b.ssh.key_works(&pi.me));
        assert_eq!(pi.sh("stat -c %a%U /home/pi/.ssh/authorized_keys"), "600pi");

        // Passwords and root.
        let now = |line: &str| pi.sh(&format!("sshd -T | grep -c '^{line}$' || true")) == "1";
        for (set, says) in [(["passwords", "no"], "passwordauthentication no"), (["passwords", "yes"], "passwordauthentication yes"), (["root", "no"], "permitrootlogin no"), (["root", "key"], "permitrootlogin without-password"), (["passwords", "no"], "passwordauthentication no")] {
            pi.tool(&pi.root, "ssh-set", &set, "").unwrap();
            assert!(now(says), "{says}");
        }
        assert!(now("permitrootlogin without-password"), "one change must keep the other");
        // The marks that some Wi-Fi loses. Another file of the user stays as it is.
        let before = pi.sh("sshd -T | grep ^ipqos");
        pi.tool(&pi.root, "ssh-marks", &["marks", "off"], "").unwrap();
        assert!(now("ipqos cs0 cs0") && now("permitrootlogin without-password") && facts(&pi.me).contains("IPQoS cs0 cs0"));
        pi.sh("echo 'IPQoS cs0 cs0' > /etc/ssh/sshd_config.d/10-own.conf");
        assert!(pi.tool(&pi.root, "ssh-marks", &["marks", "on"], "").unwrap_err().message.contains("Another file"));
        pi.sh("rm /etc/ssh/sshd_config.d/10-own.conf");
        pi.tool(&pi.root, "ssh-marks", &["marks", "on"], "").unwrap();
        assert_eq!(pi.sh("sshd -T | grep ^ipqos"), before);
        // Without a key that works, the app says no before anything changes.
        pi.tool(&pi.root, "ssh-set", &["passwords", "yes"], "").unwrap();
        pi.sh("mv /home/pi/.ssh/authorized_keys /home/pi/.ssh/aside");
        assert!(pi.tool(&pi.root, "ssh-set", &["passwords", "no"], "").unwrap_err().message.contains("lock you out"));
        assert!(now("passwordauthentication yes"));
        pi.sh("mv /home/pi/.ssh/aside /home/pi/.ssh/authorized_keys");

        // One user at a time. Anna gets a key first, put there in her own name.
        let anna = Device { user: Some("anna".into()), ..pi.me.clone() };
        let for_anna = Device { run_as: Some(RunAs { user: "anna".into(), password: password.map(Into::into) }), ..pi.me.clone() };
        pi.tool(&for_anna, "ssh-key", &["add"], &format!("{}\n", pi.sh("cat /home/pi/.ssh/authorized_keys | head -n 1"))).unwrap();
        assert_eq!(pi.sh("stat -c %a%U /home/anna/.ssh/authorized_keys"), "600anna");
        assert!(pi.b.ssh.key_works(&anna));
        let people = |d: &Device| facts(d).split("@people\n").nth(1).unwrap().split("@signins").next().unwrap().to_string();
        assert!(people(&pi.me).contains("user pi yes") && people(&pi.me).contains("user anna no") && people(&pi.me).matches("SHA256:").count() == 1, "{}", people(&pi.me));
        assert!(people(&pi.root).contains("user anna yes") && people(&pi.root).contains("user root yes") && people(&pi.root).matches("SHA256:").count() == 2, "{}", people(&pi.root));
        assert!(facts(&pi.root).contains("\nme=pi\n"));
        assert_eq!(pi.tool(&pi.me, "ssh-user", &["deny", "anna"], "").unwrap_err().kind, ErrorKind::Denied);
        pi.b.ssh.disconnect(&anna);
        for _ in 0..2 {
            pi.tool(&pi.root, "ssh-user", &["deny", "anna"], "").unwrap(); // twice does no harm
        }
        assert!(!pi.b.ssh.key_works(&anna) && facts(&pi.me).matches("DenyUsers anna").count() == 1 && facts(&pi.root).contains("\ndenyusers anna\n"));
        // Who asks can't be the one who stays out.
        assert!(pi.tool(&pi.root, "ssh-user", &["deny", "pi"], "").unwrap_err().message.contains("took the change back"));
        assert!(!facts(&pi.me).contains("DenyUsers pi") && facts(&pi.me).contains("DenyUsers anna"));
        pi.tool(&pi.root, "ssh-set", &["root", "key"], "").unwrap();
        assert!(facts(&pi.me).contains("DenyUsers anna"), "another change keeps the names");
        pi.sh("echo 'AllowUsers pi' > /etc/ssh/sshd_config.d/50-few.conf");
        assert!(pi.tool(&pi.root, "ssh-user", &["allow", "anna"], "").unwrap_err().message.contains("only some users"));
        pi.sh("rm /etc/ssh/sshd_config.d/50-few.conf");
        pi.tool(&pi.root, "ssh-user", &["allow", "anna"], "").unwrap();
        assert!(pi.b.ssh.key_works(&anna) && !facts(&pi.me).contains("DenyUsers"));
        pi.b.ssh.disconnect(&anna);

        // A port that this Mac can't reach goes back by itself, one that it can reach stays.
        let e = pi.tool(&pi.root, "ssh-port", &["port", "2299"], "").unwrap_err();
        assert!(e.message.contains("took the change back"), "{e:?}");
        assert!(now("port 22") && now("passwordauthentication yes"));
        pi.tool(&pi.root, "ssh-port", &["port", &port], "").unwrap();
        assert!(now(&format!("port {port}")) && !now("port 22"));
        let moved = Device { port: port.parse().ok(), ..pi.me.clone() };
        pi.b.ssh.disconnect(&pi.me);
        assert!(facts(&moved).contains(&format!("Port {port}")));

        // Off means off for new ones. The connection that stands can turn it on again.
        let root = Device { port: moved.port, ..pi.root.clone() };
        for off in ["pause", "off"] {
            pi.tool(&root, "ssh-power", &[off], "").unwrap();
            assert!(!pi.b.ssh.key_works(&moved));
            assert!(facts(&moved).contains("active=inactive"));
            assert_eq!(pi.sh("systemctl is-enabled ssh || true"), if off == "off" { "disabled" } else { "enabled" });
            pi.tool(&root, "ssh-power", &["on"], "").unwrap();
            pi.until("systemctl is-active -q ssh");
            assert!(pi.b.ssh.key_works(&moved));
        }
        assert_eq!(pi.sh("systemctl list-units --no-legend 'pi-remote-trial-*' | wc -l"), "0");
        pi.b.ssh.disconnect(&moved);
    };
    std::thread::scope(|s| {
        s.spawn(|| other("ssh-new", "pi-remote-fake-pi", None));
        s.spawn(|| other("ssh-old", "pi-remote-fake-pi-old", Some("raspberry")));
    });
}

#[test]
fn switches_pins_and_interfaces() {
    both(|pi| {
        assert!(pi.tool(&pi.me, "pins", &["no"], "").unwrap_err().message.contains("pinctrl"));
        docker(&["cp", "-q", concat!(env!("CARGO_MANIFEST_DIR"), "/../test/fake-pi/pins.sh"), &format!("{}:/usr/local/bin/pins.sh", pi.spare.0)]);
        pi.sh("sh /usr/local/bin/pins.sh");
        let facts = || pi.tool(&pi.me, "hw-facts", &[], "").unwrap();
        // A container shares the start line of the kernel it runs on, and some of those have a serial console.
        let console = pi.sh("grep -Eq 'console=(serial0|ttyAMA0|ttyS0)' /proc/cmdline && echo on || echo off");
        assert!(facts().contains("tool=yes") && facts().contains("i2c off off") && facts().contains(&format!("console on {console}")) && facts().contains("camera on on"), "{}", facts());
        assert_eq!(pi.tool(&pi.me, "hw-set", &["i2c", "on"], "").unwrap_err().kind, ErrorKind::Denied);
        for (name, to) in [("i2c", "on"), ("spi", "on"), ("onewire", "on"), ("camera", "off"), ("console", "off"), ("serial", "off"), ("i2c", "off"), ("onewire", "off"), ("console", "on")] {
            pi.tool(&pi.root, "hw-set", &[name, to], "").unwrap();
            assert!(facts().contains(&format!("{name} {to} ")), "{name} {to}: {}", facts());
        }
        assert!(facts().contains("camera off on")); // until the next start
        assert_eq!(pi.sh("grep -c . /boot/firmware/cmdline.txt; grep -c '^# For more' /boot/firmware/config.txt"), "1\n1");

        let pins = |n: &str| pi.sh(&format!("cat /opt/pins/{n}"));
        pi.tool(&pi.me, "pin-set", &["22", "out", "high"], "").unwrap();
        assert_eq!(pins("22"), "op pd hi");
        pi.tool(&pi.me, "pin-set", &["22", "in", "up"], "").unwrap();
        assert_eq!(pins("22"), "ip pu hi");
        assert!(pi.tool(&pi.me, "pin-set", &["14", "out", "low"], "").unwrap_err().message.contains("another job"));
        assert!(pi.tool(&pi.me, "pin-set", &["4", "out", "low"], "").unwrap_err().message.contains("uses GPIO 4"));
        assert!(pi.tool(&pi.me, "pin-set", &["28", "out", "low"], "").is_err());

        // A change shows by itself, and nothing stays behind.
        let (job, (say, heard)) = (Job::default(), std::sync::mpsc::channel());
        std::thread::scope(|s| {
            let watching = s.spawn(|| pi.b.ssh.watch_tool(&pi.me, &job, "pins", &["yes".into()], move |t| drop(say.send(t))));
            assert!(heard.recv_timeout(Duration::from_secs(10)).unwrap().contains("@used"));
            pi.sh("echo 'op pn hi' > /opt/pins/5");
            let mut all = String::new();
            while !all.contains(" 5: op dh pn | hi") {
                all += &heard.recv_timeout(Duration::from_secs(10)).expect("no change came");
            }
            job.stop();
            assert_eq!(watching.join().unwrap().unwrap_err().kind, ErrorKind::Stopped);
        });
        pi.until("! pgrep -f '[p]inctrl get' > /dev/null && ! pgrep -f '[@]pins' > /dev/null");
    }, "pins");
}

/// Needs a virtual machine with a kernel of its own and an empty USB drive of 4 GB:
/// PI_REMOTE_VM=2250 cargo test --test tools -- --ignored    (its port of SSH on 127.0.0.1)
#[test]
#[ignore]
fn divides_a_usb_drive_and_leaves_the_system_alone() {
    let port = std::env::var("PI_REMOTE_VM").expect("PI_REMOTE_VM is the port of its SSH");
    let b = Bench::new("vm-disks");
    let config = std::fs::read_to_string(b.dir.join("config")).unwrap();
    let first = config.split("\nHost ").next().unwrap().replace("Host fake-pi\n", "Host vm\n").replace("Port 2222", &format!("Port {port}"));
    std::fs::write(b.dir.join("config"), format!("{first}\n\n{config}")).unwrap();
    let me = b.trusted("vm");
    let root = Device { run_as: Some(RunAs { user: "root".into(), password: None }), ..me.clone() };
    let sh = |line: &str| {
        let out = b.ssh.script(&root, &format!("\n{line}"), &[], b"").unwrap();
        format!("{}{}", String::from_utf8_lossy(&out.stdout), String::from_utf8_lossy(&out.stderr)).trim().to_string()
    };
    let facts = || b.ssh.tool(&me, "disk-facts", &[], "").unwrap();
    let place = |name: &str| -> Vec<String> {
        let all = facts();
        let line = all.lines().find(|l| l.split(' ').count() == 5 && l.starts_with(&format!("{name} "))).unwrap_or_else(|| panic!("{name} is not in {all}"));
        line.split(' ').map(String::from).collect()
    };
    let go = |what: &str, name: &str, kind: &str, label: &str, from: &str, size: &str| {
        let id = place(name)[4].clone();
        b.ssh.tool(&root, "disk", &[what, name, &id, kind, label, "pi", from, size].map(String::from), "")
    };
    let system = facts().split("@system\n").nth(1).unwrap().lines().next().unwrap().to_string();
    assert!(system.starts_with("vd"), "{system}");

    // The disk of the system stays, whatever the screen asks for.
    for (what, name) in [("erase", system.clone()), ("format", format!("{system}1")), ("delete", format!("{system}1")), ("unmount", format!("{system}1")), ("eject", system.clone()), ("add", system.clone()), ("manual", format!("{system}1"))] {
        let e = go(what, &name, "ext4", "no", "2048", "2048").unwrap_err().message;
        assert!(e.contains("system"), "{what} {name}: {e}");
    }
    assert_eq!(b.ssh.tool(&me, "disk", &["erase", "sda", &place("sda")[4], "ext4", "x", "pi", "", ""].map(String::from), "").unwrap_err().kind, ErrorKind::Denied);
    assert!(b.ssh.tool(&root, "disk", &["erase", "sda", "12345", "ext4", "x", "pi", "", ""].map(String::from), "").unwrap_err().message.contains("changed in the meantime"));

    go("erase", "sda", "ext4", "Photos", "", "").unwrap();
    assert_eq!(sh("findmnt -no TARGET /dev/sda1; stat -c %U /mnt/Photos; blkid -o value -s LABEL /dev/sda1"), "/mnt/Photos\npi\nPhotos");
    sh("echo hello > /mnt/Photos/note");
    go("auto", "sda1", "", "", "", "").unwrap();
    assert_eq!(sh("grep -c '/mnt/Photos ext4 nofail' /etc/fstab; findmnt --verify 2>&1 | grep -c '^ *\\[E\\]'"), "1\n0");
    go("unmount", "sda1", "", "", "", "").unwrap();
    go("mount", "sda1", "", "", "", "").unwrap();
    assert_eq!(sh("cat /mnt/Photos/note"), "hello");
    go("rename", "sda1", "", "Pictures", "", "").unwrap();
    assert_eq!(sh("e2label /dev/sda1"), "Pictures");
    // In use means no.
    sh("cd /mnt/Photos && (sleep 60 > /dev/null 2>&1 &)");
    assert!(go("unmount", "sda1", "", "", "", "").unwrap_err().message.contains("in use by: sleep"));
    sh("pkill sleep");

    // Two parts instead of one: the second one grows over the place of the third.
    go("delete", "sda1", "", "", "", "").unwrap();
    assert_eq!(sh("ls /dev/sda1 2>&1 | grep -c 'No such'; grep -c Photos /etc/fstab; lsblk -no NAME /dev/sda | wc -l"), "1\n0\n1");
    go("add", "sda", "ext4", "one", "2048", "2097152").unwrap();
    go("add", "sda", "vfat", "two", "2099200", "2097152").unwrap();
    assert_eq!(sh("blkid -o value -s LABEL /dev/sda2; stat -c %U /mnt/TWO"), "TWO\npi");
    go("rename", "sda2", "", "sticks", "", "").unwrap();
    assert!(go("grow", "sda1", "", "", "", "").unwrap_err().message.contains("free space"));
    go("delete", "sda2", "", "", "", "").unwrap();
    sh("echo stays > /mnt/one/note");
    go("grow", "sda1", "", "", "", "").unwrap();
    assert!(place("sda1")[2].parse::<u64>().unwrap() > 8_000_000);
    assert_eq!(sh("cat /mnt/one/note; [ $(df --output=size -B1M /mnt/one | tail -1) -gt 3700 ] && echo large"), "stays\nlarge");
    go("format", "sda1", "exfat", "card", "", "").unwrap();
    assert_eq!(sh("blkid -o value -s TYPE /dev/sda1; ls /mnt/card | wc -l"), "exfat\n0");

    // The system itself may only grow.
    let e = go("grow", &format!("{system}1"), "", "", "", "");
    assert!(e.is_ok() || e.unwrap_err().message.contains("free space"));
    assert_eq!(sh("findmnt -no SOURCE /; systemctl --failed --no-legend | grep -c mount"), format!("/dev/{system}1\n0"));
    go("eject", "sda", "", "", "", "").unwrap();
    assert!(!facts().contains("\nsda "));
}

#[test]
fn puts_https_before_an_app() {
    both(|pi| {
        let facts = |d: &Device| pi.tool(d, "https-facts", &[], "").unwrap();
        assert!(!facts(&pi.me).contains("@serve") && !facts(&pi.me).contains("BackendState"));
        assert!(pi.tool(&pi.root, "https", &["on", "443", "3000"], "").unwrap_err().message.contains("no Tailscale"));
        docker(&["cp", "-q", concat!(env!("CARGO_MANIFEST_DIR"), "/../test/fake-pi/tailscale"), &format!("{}:/usr/local/bin/tailscale", pi.spare.0)]);
        pi.sh("command -v openssl > /dev/null || exit 0; mkdir -p -m 700 /etc/letsencrypt/live/pi.example.org; openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -days 40 -subj /CN=pi.example.org -addext subjectAltName=DNS:pi.example.org -keyout /dev/null -out /etc/letsencrypt/live/pi.example.org/fullchain.pem 2> /dev/null; chmod 700 /etc/letsencrypt/live");

        assert_eq!(pi.tool(&pi.me, "https", &["on", "443", "3000"], "").unwrap_err().kind, ErrorKind::Denied);
        pi.tool(&pi.root, "https", &["on", "443", "3000"], "").unwrap();
        pi.tool(&pi.root, "https", &["on", "443", "3000"], "").unwrap(); // again does no harm
        assert!(facts(&pi.me).contains("http://127.0.0.1:3000"), "{}", facts(&pi.me));
        assert!(pi.tool(&pi.root, "https", &["on", "443", "4000"], "").unwrap_err().message.contains("Something else"));
        assert!(pi.tool(&pi.root, "https", &["off", "443", "4000"], "").unwrap_err().message.contains("no longer leads"));
        pi.tool(&pi.root, "https", &["on", "8443", "4000"], "").unwrap();
        pi.tool(&pi.root, "https", &["off", "443", "3000"], "").unwrap();
        assert!(!facts(&pi.me).contains(":3000") && facts(&pi.me).contains(":4000"));

        // It waits for a person, but not for long.
        pi.sh("touch /opt/tailscale-no-https");
        assert!(pi.tool(&pi.root, "https", &["on", "443", "3000"], "").unwrap_err().message.contains("https://login.tailscale.com/f/serve?node=n123"));
        if pi.sh("command -v openssl || true").is_empty() {
            return;
        }
        assert!(facts(&pi.me).contains("@hidden") && !facts(&pi.me).contains("@cert "));
        let all = facts(&pi.root);
        assert!(all.contains("@cert /etc/letsencrypt/live/pi.example.org/fullchain.pem") && all.contains("notAfter=") && all.contains("DNS:pi.example.org"), "{all}");
    }, "https");
}
