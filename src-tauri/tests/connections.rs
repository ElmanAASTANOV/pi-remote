//! How many connections and sessions the app has on a device, whatever is open. See src/seats.rs for the limits. Each test
//! starts a stand-in Pi of its own, because others would count too.

mod common;

use common::{docker, Bench, Programs, Spare};
use pi_remote::devices::{Device, RunAs};
use pi_remote::process::Child;
use pi_remote::ssh::{ErrorKind, How, SshError, Use};
use pi_remote::terminal::Terminals;
use pi_remote::upload::Job;
use std::fs;
use std::io::{BufRead, BufReader};
use std::path::Path;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{mpsc, Barrier};
use std::time::{Duration, Instant};

/// One small app, as long as it is open.
const APP: &str = "echo open; exec cat";

/// Asks the device itself, and not over ssh. The second number is that of sessions with a program that runs. Each session
/// starts as a copy of the process for its connection and looks like one for a moment, so this looks at the parent too.
fn count(spare: &Spare) -> (usize, usize) {
    let script = "ps -eo pid=,ppid=,args= | awk '$3 == \"sshd-session:\" { if ($4 == \"pi\") first[$1]; else if ($4 ~ /^pi@/) of[$1] = $2 } END { for (p in of) if (of[p] in first) print p }' | { n=0; s=0; while read -r p; do n=$((n + 1)); s=$((s + $(ps -o pid= --ppid \"$p\" | wc -l))); done; echo $n $s; }";
    let out = docker(&["exec", &spare.0, "sh", "-c", script]);
    let (connections, sessions) = out.split_once(' ').unwrap();
    (connections.parse().unwrap(), sessions.parse().unwrap())
}

/// The most connections there ever were while `work` runs.
fn most_during<T>(spare: &Spare, work: impl FnOnce() -> T) -> (usize, T) {
    let (done, most) = (AtomicBool::new(false), AtomicUsize::new(0));
    let result = std::thread::scope(|scope| {
        scope.spawn(|| {
            while !done.load(Ordering::Relaxed) {
                most.fetch_max(count(spare).0, Ordering::Relaxed);
            }
        });
        let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(work));
        done.store(true, Ordering::Relaxed);
        result.unwrap()
    });
    (most.into_inner().max(count(spare).0), result)
}

fn until(what: &str, is_so: impl Fn() -> bool) {
    let started = Instant::now();
    while !is_so() {
        assert!(started.elapsed() < Duration::from_secs(20), "{what}");
        std::thread::sleep(Duration::from_millis(100));
    }
}

fn open_app(b: &Bench, pi: &Device) -> Result<Child, SshError> {
    let (mut child, start) = b.ssh.start(pi, APP, Use::Stay)?;
    std::io::Write::write_all(child.stdin.as_mut().unwrap(), &start).unwrap();
    let mut line = String::new();
    let mut from = BufReader::new(child.stdout.take().unwrap());
    from.read_line(&mut line).unwrap();
    if line != "open\n" {
        let output = child.wait_with_output().unwrap();
        panic!("the app did not open: {line:?} {}", String::from_utf8_lossy(&output.stderr));
    }
    Ok(child)
}

fn close(app: Child) {
    let mut app = app;
    let _ = app.kill();
    app.wait().unwrap();
}

/// Without a shared connection there is nothing to count: each session has its own.
fn shares(b: &Bench) -> bool {
    b.ssh.how != How::Apart
}

#[test]
fn eighteen_apps_at_once_use_two_connections() {
    let b = Bench::new("many-apps");
    if !shares(&b) {
        return;
    }
    let spare = Spare::start(&b);
    let pi = b.trusted("spare");
    // Nothing is open yet, so all of them also want the first connection at the same time.
    let start = Barrier::new(18);
    let (most, apps) = most_during(&spare, || {
        std::thread::scope(|scope| {
            let opening: Vec<_> = (0..18).map(|_| scope.spawn(|| { start.wait(); open_app(&b, &pi).unwrap() })).collect();
            opening.into_iter().map(|app| app.join().unwrap()).collect::<Vec<_>>()
        })
    });
    assert_eq!(most, 2);

    // One more would need a third connection. The app says so, for terminals too, and opens none.
    let (most, ()) = most_during(&spare, || {
        assert_eq!(open_app(&b, &pi).err().unwrap().kind, ErrorKind::Full);
        assert_eq!(b.ssh.shell(&pi, None).err().unwrap().kind, ErrorKind::Full);
        // Clicks still work.
        std::thread::scope(|scope| {
            for _ in 0..12 {
                scope.spawn(|| assert!(b.ssh.script(&pi, "\nsleep .1", &[], b"").unwrap().status.success()));
            }
        });
    });
    assert_eq!(most, 2);

    // Closed ones make room.
    let mut apps = apps;
    close(apps.pop().unwrap());
    apps.push(open_app(&b, &pi).unwrap());
    apps.into_iter().for_each(close);
    until("sessions of closed apps are still there", || count(&spare).1 <= 2);
    close(open_app(&b, &pi).unwrap());
    b.ssh.disconnect(&pi);
    until("connections are still there", || count(&spare).0 == 0);
}

#[test]
fn large_files_share_one_more_connection() {
    let b = Bench::new("many-files");
    if !shares(&b) {
        return;
    }
    let spare = Spare::start(&b);
    let pi = b.trusted("spare");
    let files: Vec<_> = (0..6).map(|n| b.dir.join(format!("large-{n}"))).collect();
    files.iter().for_each(|file| fs::write(file, vec![7; 8 << 20]).unwrap());
    let (most, ()) = most_during(&spare, || {
        std::thread::scope(|scope| {
            for file in &files {
                let (b, pi) = (&b, &pi);
                scope.spawn(move || b.ssh.upload(pi, &Job::default(), std::slice::from_ref(file), "/tmp", false, false, |_, _| {}).unwrap());
            }
        });
    });
    assert_eq!(most, 2, "one for commands and one for files");
    let sizes = String::from_utf8(b.ssh.script(&pi, "\nstat -c %s /tmp/large-*", &[], b"").unwrap().stdout).unwrap();
    assert_eq!(sizes.lines().collect::<Vec<_>>(), ["8388608"; 6]);
}

#[test]
fn the_monitor_stoker_flue_and_a_terminal_use_one_connection() {
    let b = Bench::new("three-apps");
    if !shares(&b) {
        return;
    }
    let spare = Spare::start(&b);
    let pi = b.trusted("spare");
    let root = Device { run_as: Some(RunAs { user: "root".into(), password: None }), ..pi.clone() };
    b.ssh.stoker_install(&root).unwrap();
    b.ssh.flue_install(&root, 80, 443, &[]).unwrap();
    b.ssh.disconnect(&pi); // files went over a connection of their own
    until("connections are still there", || count(&spare).0 == 0);

    let jobs: [Job; 3] = Default::default();
    let terminals = Terminals::default();
    let (tell, told) = mpsc::channel();
    std::thread::scope(|scope| {
        let (b, pi, root, jobs) = (&b, &pi, &root, &jobs);
        let (monitor, stoker, flue) = (tell.clone(), tell.clone(), tell);
        scope.spawn(move || b.ssh.watch(pi, &jobs[0], 1, "p", |_| monitor.send(0).unwrap_or(())));
        scope.spawn(move || b.ssh.stoker_watch(pi, &jobs[1], 1, |_| stoker.send(1).unwrap_or(())));
        scope.spawn(move || b.ssh.flue_watch(root, &jobs[2], 1, |_| flue.send(2).unwrap_or(())));
        let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            terminals.open(b.ssh.shell(pi, None).unwrap(), 80, 24, |_| {}).unwrap();
            let mut seen = [false; 3];
            while seen != [true; 3] {
                seen[told.recv_timeout(Duration::from_secs(20)).unwrap() as usize] = true;
            }
            assert_eq!(count(&spare).0, 1);
            assert!(count(&spare).1 >= 4);
        }));
        jobs.iter().for_each(Job::stop);
        terminals.close_all();
        result.unwrap();
    });
    // What nobody looks at costs nothing. Two sessions stay to make the next click quick.
    until("they still run", || count(&spare).1 <= 2);
}

#[test]
fn closed_apps_make_room_at_once() {
    let b = Bench::new("closed-apps");
    if !shares(&b) {
        return;
    }
    let spare = Spare::start(&b);
    let pi = b.trusted("spare");
    // A slow one, which would sleep on for long after nobody reads any more.
    let round = |many: usize| {
        let jobs: Vec<Job> = (0..many).map(|_| Job::default()).collect();
        let (tell, told) = mpsc::channel();
        std::thread::scope(|scope| {
            for (n, job) in jobs.iter().enumerate() {
                let (b, pi, tell) = (&b, &pi, tell.clone());
                scope.spawn(move || {
                    let ended = b.ssh.watch_tool(pi, job, "pulse", &["30".into()], |_| tell.send(n).unwrap_or(())).unwrap_err();
                    assert_eq!(ended.kind, ErrorKind::Stopped, "{ended:?}");
                });
            }
            let mut open = std::collections::HashSet::new();
            let all = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| while open.len() < many {
                open.insert(told.recv_timeout(Duration::from_secs(10)).expect("an app did not open"));
            }));
            std::thread::sleep(Duration::from_millis(1500)); // so that they are past their second reading
            jobs.iter().for_each(Job::stop);
            all.unwrap();
        });
    };
    let (most, ()) = most_during(&spare, || [12, 18, 18].into_iter().for_each(round));
    assert_eq!(most, 2);
    until("closed apps still run", || count(&spare).1 <= 2);
}

/// A new app must not go its own way to the device. Everything that opens connections is in a few files, and whoever wants
/// something from a device asks `Ssh` for it.
#[test]
fn only_a_few_files_open_connections() {
    const ALLOWED: [(&str, &[&str]); 5] = [
        // The system's client, the one inside the app, and that of the phone.
        ("program(\"ssh\")", &["src-tauri/src/ssh.rs", "src-tauri/src/system.rs"]), // the last one only asks for its version
        ("path_of(\"ssh\")", &["src-tauri/src/terminal.rs"]),
        ("Connection::open(", &["src-tauri/src/own.rs"]),
        ("Connection::with_session(", &["android/src/ssh.rs", "android/src/command.rs"]),
        // Checks that prove nothing on a connection that stands.
        (
            ".own_connection(",
            &["src-tauri/src/keys.rs", "src-tauri/src/power.rs", "src-tauri/src/tools.rs", "src-tauri/src/wifi.rs", "android/src/keys.rs", "android/src/ssh.rs"],
        ),
    ];
    let project = Path::new(env!("CARGO_MANIFEST_DIR")).join("..");
    let mut wrong = Vec::new();
    for folder in ["src-tauri/src", "android/src"] {
        for file in fs::read_dir(project.join(folder)).unwrap().map(|e| e.unwrap().path()) {
            if file.extension().is_none_or(|e| e != "rs") {
                continue;
            }
            let name = format!("{folder}/{}", file.file_name().unwrap().to_string_lossy());
            let text = fs::read_to_string(&file).unwrap();
            for (n, line) in text.lines().enumerate() {
                for (call, _) in ALLOWED.iter().filter(|(call, files)| line.contains(call) && !files.contains(&name.as_str())) {
                    wrong.push(format!("{name}:{} has {call}", n + 1));
                }
            }
        }
    }
    assert!(wrong.is_empty(), "Only a few files may open connections, see src-tauri/src/seats.rs. Use `script`, `stream`, `start` or `transfer` of `Ssh`.\n{}", wrong.join("\n"));
}
