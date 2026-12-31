//! Getting apps from the Store onto a device and off it again, with the real files of the Store and without internet.

mod common;

use common::{docker, Bench, Programs, Shelf, Spare};
use pi_remote::devices::{Device, RunAs};
use pi_remote::ssh::{ErrorKind, SshError};
use pi_remote::store::{Staged, Step, Store, Web};
use pi_remote::upload::Job;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

fn root(device: &Device, password: Option<&str>) -> Device {
    Device { run_as: Some(RunAs { user: "root".into(), password: password.map(String::from) }), ..device.clone() }
}

fn shop(b: &Bench) -> Store {
    Store::new(b.dir.join("store"), "x/", &Shelf::key(), Box::new(Shelf))
}

/// All that the Store could leave behind.
fn left(b: &Bench, pi: &Device) -> String {
    let out = b.ssh.script(&root(pi, Some("raspberry")), "\nls -A /usr/local/lib/pi-remote/apps 2>/dev/null; ls -A /var/tmp | grep pi-remote-app", &[], b"").unwrap();
    String::from_utf8_lossy(&out.stdout).split_whitespace().collect::<Vec<_>>().join(" ")
}

fn whole_way(b: &Bench, pi: &Device, root: &Device) {
    let store = shop(b);
    let there = b.ssh.store_there(pi).unwrap();
    assert!(there.apps.is_empty() && !there.machine.is_empty(), "{there:?}");

    let steps = Mutex::new(Vec::new());
    store.get(&b.ssh, root, &Job::default(), "tasks", None, &|s| steps.lock().unwrap().push(s)).unwrap();
    let steps = steps.into_inner().unwrap();
    assert!(matches!(steps[0], Step::Download(_)) && steps.iter().any(|s| matches!(s, Step::Send(p) if *p == 1.0)) && matches!(steps.last(), Some(Step::Setup)), "{steps:?}");

    // Whoever asks sees it, and only root could change it.
    let apps = b.ssh.store_there(pi).unwrap().apps;
    let app = &apps[0];
    assert_eq!((apps.len(), app["id"].as_str(), app["name"].as_str()), (1, Some("tasks"), Some("Tasks")));
    assert!(app["icon"].as_str().unwrap().starts_with("<svg") && app["may"][0] == "change:~/Tasks.md");
    let who = b.ssh.script(pi, "\nfind /usr/local/lib/pi-remote -printf '%U %m\\n' | sort -u", &[], b"").unwrap();
    assert_eq!(String::from_utf8_lossy(&who.stdout), "0 644\n0 755\n");
    assert_eq!(left(b, pi), "tasks");

    // The window is here since it was installed. Another computer gets it from the device.
    let sum = app["sum"].as_str().unwrap();
    let index = store.window_file(&format!("{sum}/index.html")).unwrap();
    let other = Store::new(b.dir.join("other"), "x/", &Shelf::key(), Box::new(Shelf));
    assert!(other.window_file(&format!("{sum}/index.html")).is_none());
    other.open(&b.ssh, pi, "tasks", sum).unwrap();
    assert_eq!(other.window_file(&format!("{sum}/index.html")).unwrap(), index);
    assert!(other.window_file(&format!("{sum}/main.js")).unwrap().len() > 10_000);
    // Somebody changed it on the device. Then it does not open.
    b.ssh.script(root, "\necho x >> /usr/local/lib/pi-remote/apps/tasks/window/main.js", &[], b"").unwrap();
    let third = Store::new(b.dir.join("third"), "x/", &Shelf::key(), Box::new(Shelf));
    assert!(third.open(&b.ssh, pi, "tasks", sum).unwrap_err().message.contains("said.filesAppAreDamaged"));

    // Again puts everything right.
    store.get(&b.ssh, root, &Job::default(), "tasks", None, &|_| ()).unwrap();
    third.open(&b.ssh, pi, "tasks", sum).unwrap();
    assert_eq!(left(b, pi), "tasks");

    // Stoker and Flue are programs of the system, and Flue needs the other one.
    assert!(store.get(&b.ssh, root, &Job::default(), "flue", None, &|_| ()).unwrap_err().message.contains("said.needsWhichNotOn"));
    store.get(&b.ssh, root, &Job::default(), "stoker", None, &|_| ()).unwrap();
    let flue = |d: &Device, program: &Staged| b.ssh.flue_take(d, program, 80, 443, &[]);
    store.get(&b.ssh, root, &Job::default(), "flue", Some(&flue), &|_| ()).unwrap();
    let programs = b.ssh.store_there(pi).unwrap().programs;
    assert!(programs.contains_key("stoker") && programs.contains_key("flue"), "{programs:?}");
    assert!(b.ssh.stoker_state(pi).unwrap().running);

    b.ssh.store_remove(root, "tasks").unwrap();
    assert!(b.ssh.store_there(pi).unwrap().apps.is_empty());
    assert_eq!(left(b, pi), "");
    for bad in ["", "..", "../firewall", "a/b", "$(reboot)"] {
        assert!(b.ssh.store_remove(root, bad).is_err(), "{bad}");
    }
}

#[test]
fn gets_opens_and_removes_apps() {
    let b = Bench::new("store");
    let _spare = Spare::start(&b);
    let pi = b.trusted("spare");
    whole_way(&b, &pi, &root(&pi, None));
}

#[test]
fn works_where_sudo_wants_a_password() {
    let b = Bench::new("store-sudo");
    let _spare = Spare::start_as(&b, "pi-remote-fake-pi-old");
    let pi = b.trusted("spare");
    // It asks before it downloads or sends a thing.
    struct Never;
    impl Web for Never {
        fn text(&self, a: &str) -> Result<String, String> {
            Shelf.text(a)
        }
        fn file(&self, _: &str, _: u64, _: &Path, _: &Job, _: &dyn Fn(u64)) -> Result<(), String> {
            panic!("it downloads before it knows the password")
        }
    }
    let careful = Store::new(b.dir.join("careful"), "x/", &Shelf::key(), Box::new(Never));
    assert_eq!(careful.get(&b.ssh, &root(&pi, None), &Job::default(), "tasks", None, &|_| ()).unwrap_err().kind, ErrorKind::NeedsPassword);
    whole_way(&b, &pi, &root(&pi, Some("raspberry")));
}

#[test]
fn a_broken_connection_and_a_stop_leave_nothing_behind() {
    let b = Bench::new("store-break");
    let spare = Spare::start(&b);
    let pi = b.trusted("spare");
    let me = root(&pi, None);
    let store = shop(&b);
    store.get(&b.ssh, &me, &Job::default(), "tasks", None, &|_| ()).unwrap();

    // The device loses its connections while the program is on its way.
    let cut = AtomicBool::new(false);
    let result = store.get(&b.ssh, &me, &Job::default(), "stoker", None, &|s| {
        if matches!(s, Step::Send(p) if p > 0.3) && !cut.swap(true, Ordering::SeqCst) {
            // More than once, as a connection that just begins may start a process that the first round did not see.
            docker(&["exec", &spare.0, "sh", "-c", "pkill -KILL -f '[s]shd-session' || exit; for i in 1 2 3 4; do sleep .1; pkill -KILL -f '[s]shd-session'; done; true"]);
        }
    });
    let error = result.unwrap_err();
    assert!(cut.load(Ordering::SeqCst) && matches!(error.kind, ErrorKind::Dropped | ErrorKind::Unreachable | ErrorKind::Other), "{error:?}");
    std::thread::sleep(Duration::from_millis(500));
    assert_eq!(left(&b, &pi), "tasks");
    // The next try needs no new download and gets through.
    let steps = Mutex::new(Vec::new());
    store.get(&b.ssh, &me, &Job::default(), "stoker", None, &|s| steps.lock().unwrap().push(s)).unwrap();
    assert_eq!(steps.lock().unwrap().iter().filter(|s| matches!(s, Step::Download(_))).count(), 1);

    // Somebody clicks on Stop.
    let job = Arc::new(Job::default());
    let stopped = store.get(&b.ssh, &me, &job, "tasks", None, &|s| if matches!(s, Step::Send(_)) { job.stop() });
    assert_eq!(stopped.unwrap_err().kind, ErrorKind::Stopped);
    assert_eq!(left(&b, &pi), "tasks");
    assert_eq!(b.ssh.store_there(&pi).unwrap().apps.len(), 1);
}

#[test]
fn a_file_that_is_not_the_right_one_never_gets_in() {
    let b = Bench::new("store-wrong");
    let _spare = Spare::start(&b);
    let pi = b.trusted("spare");
    let me = root(&pi, None);
    // Another file than the list names, as if somebody had changed it on GitHub.
    struct Swapped;
    impl Web for Swapped {
        fn text(&self, a: &str) -> Result<String, String> {
            Shelf.text(a)
        }
        fn file(&self, _: &str, size: u64, to: &Path, _: &Job, _: &dyn Fn(u64)) -> Result<(), String> {
            std::fs::write(to, vec![b'x'; size as usize]).map_err(|e| e.to_string())
        }
    }
    let store = Store::new(b.dir.join("swapped"), "x/", &Shelf::key(), Box::new(Swapped));
    assert!(store.get(&b.ssh, &me, &Job::default(), "tasks", None, &|_| ()).unwrap_err().message.contains("said.downloadNotFileStore"));

    // Somebody on the device swaps it after it arrived, before root takes it.
    let staged = b.ssh.stage(&pi, &Job::default(), b"good", &"0".repeat(64), |_| ()).unwrap();
    let refused: SshError = b.ssh.stoker_take(&me, &staged).unwrap_err();
    assert!(refused.message.contains("said.didNotArriveWhole"), "{refused:?}");
    assert_eq!(left(&b, &pi), "");
    assert!(b.ssh.stoker_state(&pi).unwrap().version.is_none());
    assert!(b.ssh.stoker_install(&me).unwrap().running);
}

#[test]
fn a_picture_comes_once_and_then_from_this_computer() {
    let b = Bench::new("store-picture");
    let store = shop(&b);
    let light = store.picture("tasks", "light").unwrap();
    assert!(light.starts_with("data:image/webp;base64,UklGR"), "{}", &light[..40]);
    assert_ne!(store.picture("tasks", "dark").unwrap(), light);
    // A look that nobody made is the light one, and what is here needs no internet.
    std::fs::remove_dir_all(b.dir.join("store/files")).ok();
    assert_eq!(store.picture("tasks", "sepia").unwrap(), light);
    assert_eq!(std::fs::read_dir(b.dir.join("store/pictures")).unwrap().count(), 2);
    assert!(store.picture("nobody", "light").is_err());
}
