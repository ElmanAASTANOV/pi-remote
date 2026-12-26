//! Installing Stoker and talking to it. This wipes Stoker with all its services, so each test starts a stand-in Pi of its
//! own. Never run it on the shared ones: somebody may keep services there.

mod common;

use common::{Bench, Spare};
use pi_remote::devices::{Device, RunAs};
use pi_remote::ssh::ErrorKind;
use pi_remote::upload::Job;
use serde_json::{json, Value};
use std::fs;
use std::sync::mpsc;
use std::time::Duration;

fn root(device: &Device, password: Option<&str>) -> Device {
    Device { run_as: Some(RunAs { user: "root".into(), password: password.map(String::from) }), ..device.clone() }
}

const APP: &str = "#!/bin/sh\necho \"hello $1 from $(whoami) on $PORT\"\nwhile :; do sleep 1; echo tick; done\n";

const BUSY: &str = "#!/bin/bash
dd if=/dev/zero of=big bs=64k count=32 conv=fsync 2>/dev/null
for i in 1 2 3 4 5; do exec 3<>/dev/tcp/127.0.0.1/22; read -r line <&3; echo hello >&3; exec 3>&-; done
exec sleep 100
";

/// The whole way a user goes, from a device without Stoker and back to it.
fn whole_way(b: &Bench, pi: &Device, root: &Device) {
    let before = b.ssh.stoker_state(pi).unwrap();
    assert!(before.version.is_none() && !before.running && before.problem.is_none(), "{before:?}");
    assert_eq!(b.ssh.stoker_call(pi, &json!({"do": "list"})).unwrap_err().kind, ErrorKind::Missing);

    let after = b.ssh.stoker_install(root).unwrap();
    assert!(after.running && !after.old && after.version.is_some(), "{after:?}");
    let list = b.ssh.stoker_call(pi, &json!({"do": "list"})).unwrap();
    assert_eq!(list["services"], json!([]));

    // A new service as the signed-in user, with a file from this Mac.
    let config = json!({"name": "hello", "runner": "program", "entry": "hello.sh", "args": ["you there"], "ports": [4567]});
    // The form asks for its ports first. SSH holds 22 on both.
    let taken = b.ssh.stoker_call(pi, &json!({"do": "ports", "ports": [22, 48123], "name": ""})).unwrap();
    assert!(taken.as_array().unwrap().len() == 1 && taken[0]["by"] == "sshd" && taken[0]["free"].is_u64(), "{taken}");
    let saved = b.ssh.stoker_call(pi, &json!({"do": "save", "config": config, "new": true})).unwrap();
    assert_eq!(saved["user"], "pi");
    let again = b.ssh.stoker_call(pi, &json!({"do": "save", "config": config, "new": true})).unwrap_err();
    assert_eq!(again.kind, ErrorKind::Exists);
    let file = b.dir.join("hello.sh");
    fs::write(&file, APP).unwrap();
    b.ssh.upload(pi, &Job::default(), &[file], "/var/lib/stoker/apps/hello", false, false, |_, _| ()).unwrap();
    b.ssh.set_mode(pi, "/var/lib/stoker/apps/hello/hello.sh", "755").unwrap();
    let running = b.ssh.stoker_call(pi, &json!({"do": "start", "name": "hello"})).unwrap();
    assert_eq!((&running["phase"], &running["mine"]), (&json!("running"), &json!(true)), "{running}");

    // Its state and its log, as they come.
    let (lists, logs) = (Job::default(), Job::default());
    let (tell_list, list) = mpsc::channel::<Value>();
    let (tell_text, text) = mpsc::channel::<String>();
    std::thread::scope(|scope| {
        let watching = scope.spawn(|| b.ssh.stoker_watch(pi, &lists, 1, move |l| drop(tell_list.send(l))));
        let reading = scope.spawn(|| b.ssh.stoker_logs(pi, &logs, "hello", move |t| drop(tell_text.send(t))));
        for _ in 0..2 {
            let now = list.recv_timeout(Duration::from_secs(8)).unwrap();
            assert!(now["services"][0]["name"] == "hello" && now["services"][0]["memory"].as_u64().unwrap() > 0, "{now}");
        }
        let mut seen = String::new();
        while !(seen.contains("hello you there from pi on 4567") && seen.matches("tick").count() > 2) {
            seen += &text.recv_timeout(Duration::from_secs(8)).unwrap_or_else(|_| panic!("only this came: {seen}"));
        }
        lists.stop();
        logs.stop();
        assert_eq!(watching.join().unwrap().unwrap_err().kind, ErrorKind::Stopped);
        assert_eq!(reading.join().unwrap().unwrap_err().kind, ErrorKind::Stopped);
    });

    // A quiet log ends on the device too when nobody reads it any more. Each would hold one of 10 sessions.
    let quiet = json!({"name": "quiet", "runner": "program", "entry": "x"});
    b.ssh.stoker_call(pi, &json!({"do": "save", "config": quiet, "new": true})).unwrap();
    let logs = || -> usize {
        let count = "\ncat /proc/[0-9]*/cmdline 2>/dev/null | tr '\\0' ' ' | grep -o 'stoker logs [q]uiet' | wc -l";
        String::from_utf8_lossy(&b.ssh.script(pi, count, &[], b"").unwrap().stdout).trim().parse().unwrap()
    };
    let many: Vec<Job> = (0..12).map(|_| Job::default()).collect();
    std::thread::scope(|scope| {
        for (i, job) in many.iter().enumerate() {
            scope.spawn(move || b.ssh.stoker_logs(if i % 2 == 0 { pi } else { root }, job, "quiet", |_| ()));
        }
        // More than one connection takes. All else goes on.
        std::thread::sleep(Duration::from_secs(4));
        for _ in 0..6 {
            assert!(b.ssh.stoker_call(pi, &json!({"do": "list"})).is_ok());
        }
        assert!(logs() >= 12, "only {} run", logs());
        many.iter().for_each(Job::stop);
    });
    std::thread::sleep(Duration::from_millis(1500));
    assert_eq!(logs(), 0, "logs are left on the device");
    b.ssh.stoker_call(pi, &json!({"do": "remove", "name": "quiet", "files": true})).unwrap();

    // What it uses. curl comes with no Pi, so the shell of the stand-in talks to its own SSH port.
    let busy = json!({"name": "busy", "runner": "program", "entry": "busy.sh"});
    b.ssh.stoker_call(pi, &json!({"do": "save", "config": busy, "new": true})).unwrap();
    let file = b.dir.join("busy.sh");
    fs::write(&file, BUSY).unwrap();
    b.ssh.upload(pi, &Job::default(), &[file], "/var/lib/stoker/apps/busy", false, false, |_, _| ()).unwrap();
    b.ssh.set_mode(pi, "/var/lib/stoker/apps/busy/busy.sh", "755").unwrap();
    b.ssh.stoker_call(pi, &json!({"do": "start", "name": "busy"})).unwrap();
    std::thread::sleep(Duration::from_millis(1500));
    let list = b.ssh.stoker_call(pi, &json!({"do": "list"})).unwrap();
    let (used, quiet) = (&list["services"][0], &list["services"][1]);
    let n = |of: &Value, what: &str| of[what].as_u64().unwrap_or_else(|| panic!("no {what} in {of}"));
    assert!(n(used, "net_in") > 300 && n(used, "net_out") > 300, "{used}");
    assert!(n(used, "cpu_ms") > 0 && n(used, "disk_write") > 1_000_000, "{used}");
    assert_eq!((n(quiet, "net_in"), n(quiet, "net_out")), (0, 0), "each service has its own count: {quiet}");
    assert!(b.ssh.folder_size(pi, "/var/lib/stoker/apps/busy").unwrap() > 1_000_000);
    b.ssh.stoker_call(pi, &json!({"do": "remove", "name": "busy", "files": true})).unwrap();

    // Low ports and other people's services are for root.
    let mut low = saved.clone();
    low["forward"] = json!([{"from": 80, "to": 4567}]);
    assert_eq!(b.ssh.stoker_call(pi, &json!({"do": "save", "config": low})).unwrap_err().kind, ErrorKind::Denied);
    b.ssh.stoker_call(root, &json!({"do": "save", "config": low})).unwrap();

    // An update leaves the services as they are: what ran runs again, what was stopped stays so.
    low["autostart"] = json!(false);
    b.ssh.stoker_call(root, &json!({"do": "save", "config": low})).unwrap();
    let rests = json!({"name": "rests", "title": "Rests now", "runner": "program", "entry": "x", "autostart": true});
    b.ssh.stoker_call(pi, &json!({"do": "save", "config": rests, "new": true})).unwrap();
    assert!(b.ssh.stoker_install(root).unwrap().running);
    let list = b.ssh.stoker_call(pi, &json!({"do": "list"})).unwrap();
    let (hello, rests) = (&list["services"][0], &list["services"][1]);
    assert_eq!((&hello["phase"], &hello["forward"][0]["from"]), (&json!("running"), &json!(80)));
    assert_eq!((&rests["phase"], &rests["title"]), (&json!("stopped"), &json!("Rests now")));

    // A new one that does not start gives way to the old one.
    let place = "/usr/local/bin/stoker";
    let sum = || b.ssh.script(pi, &format!("\ncksum < {place}"), &[], b"").unwrap().stdout;
    let good = sum();
    let broken = b"#!/bin/sh\n[ \"$1\" = install ] || exit 1\ncp \"$0\" /usr/local/bin/stoker.new && mv /usr/local/bin/stoker.new /usr/local/bin/stoker; systemctl restart stoker\n";
    let refused = b.ssh.stoker_put(root, broken).unwrap_err();
    assert!(refused.message.contains("the old one is back"), "{}", refused.message);
    assert_eq!(sum(), good);
    let list = b.ssh.stoker_call(pi, &json!({"do": "list"})).unwrap();
    assert_eq!(list["services"].as_array().unwrap().len(), 2);

    b.ssh.stoker_call(pi, &json!({"do": "start", "name": "hello"})).unwrap();
    assert_eq!(b.ssh.stoker_call(pi, &json!({"do": "stop", "name": "hello"})).unwrap()["phase"], "stopped");
    b.ssh.stoker_uninstall(root, true).unwrap();
    assert!(b.ssh.stoker_state(pi).unwrap().version.is_none());
    let left = b.ssh.script(pi, "\nls -d /etc/stoker /var/lib/stoker /var/log/stoker /usr/local/bin/.stoker* 2>/dev/null", &[], b"").unwrap();
    assert!(left.stdout.is_empty(), "{}", String::from_utf8_lossy(&left.stdout));
}

#[test]
fn runs_services_on_a_pi_with_free_sudo() {
    let b = Bench::new("stoker");
    let _spare = Spare::start(&b);
    let pi = b.trusted("spare");
    whole_way(&b, &pi, &root(&pi, None));
}

#[test]
fn runs_services_on_a_pi_whose_sudo_wants_a_password() {
    let b = Bench::new("stoker-old");
    let _spare = Spare::start_as(&b, "pi-remote-fake-pi-old");
    let pi = b.trusted("spare");
    assert_eq!(b.ssh.stoker_install(&root(&pi, None)).unwrap_err().kind, ErrorKind::NeedsPassword);
    whole_way(&b, &pi, &root(&pi, Some("raspberry")));
}
