//! Trash and uploads against the stand-in Pis.

#![cfg(unix)] // it makes links to upload

mod common;

use common::{on_pi, setup, Bench};
use pi_remote::devices::Device;
use pi_remote::ssh::{ErrorKind, Ssh};
use pi_remote::trash::Trashed;
use pi_remote::upload::Job;
use std::cell::RefCell;
use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::Duration;

/// The trash is one per user, so tests that look at it take turns.
static TRASH: Mutex<()> = Mutex::new(());

fn names(list: &[&str]) -> Vec<String> {
    list.iter().map(|s| s.to_string()).collect()
}

fn listed(b: &Bench, d: &Device, dir: &str) -> Vec<String> {
    let mut all: Vec<_> = b.ssh.list_folder(d, dir).unwrap().entries.into_iter().map(|e| e.name).collect();
    all.sort();
    all
}

fn back(trash_name: &str, from: &str) -> Trashed {
    Trashed { trash_name: trash_name.into(), from: from.into() }
}

/// A test folder inside the home folder, on the same disk as the trash.
fn home_setup(name: &str) -> (Bench, Device, String) {
    let (b, d, tmp) = setup(name);
    on_pi(&b, "\nrmdir -- \"$1\"", &[&tmp]);
    let dir = on_pi(&b, "\nmktemp -d /home/pi/pi-remote-test-XXXXXX", &[]);
    b.litter.lock().unwrap().push(dir.clone());
    (b, d, dir)
}

#[test]
fn moves_to_the_trash_and_back() {
    let _turn = TRASH.lock().unwrap_or_else(|e| e.into_inner());
    let (b, d, dir) = home_setup("trash");
    b.ssh.empty_trash(&d, None).unwrap();
    let long = "ü".repeat(127); // 254 bytes, the most Linux allows for this letter
    let all = ["a.txt", "-rf", "it's 100% \"ü\" 🍓", "two\nlines", "*", ".hidden", &long];
    for n in all {
        b.ssh.new_file(&d, &dir, n).unwrap();
    }
    on_pi(&b, "\ncd \"$1\" && mkdir -p full/sub && echo x > full/sub/f && ln -s /home/pi link", &[&dir]);
    let mut everything = names(&all);
    everything.extend(names(&["full", "link"]));
    let result = b.ssh.trash(&d, &dir, &everything).unwrap();
    assert!(result.failed.is_empty(), "{:?}", result.failed);
    assert!(listed(&b, &d, &dir).is_empty());

    // The same name again must not replace the first one in the trash.
    b.ssh.new_file(&d, &dir, "a.txt").unwrap();
    let again = b.ssh.trash(&d, &dir, &names(&["a.txt"])).unwrap();
    assert_eq!(again.moved[0].trash_name, "a.txt 2");
    let items = b.ssh.list_trash(&d).unwrap();
    assert_eq!(items.len(), everything.len() + 1);
    assert!(items.iter().find(|i| i.from.ends_with("/full")).unwrap().is_folder);
    assert_eq!(on_pi(&b, "\nstat -c %a /home/pi/.local/share/Trash/files", &[]), "700");

    for item in &result.moved {
        assert!(b.ssh.put_back(&d, &[back(&item.trash_name, &item.from)]).unwrap().is_empty());
    }
    let mut wanted = everything.clone();
    wanted.sort();
    assert_eq!(listed(&b, &d, &dir), wanted);
    assert_eq!(on_pi(&b, "\ncat \"$1/full/sub/f\"", &[&dir]), "x");

    // Its place is taken: refuse. Its folder is gone: make it again.
    assert_eq!(b.ssh.put_back(&d, &[back("a.txt 2", &format!("{dir}/a.txt"))]).unwrap()[0].kind, ErrorKind::Exists);
    assert!(b.ssh.put_back(&d, &[back("a.txt 2", &format!("{dir}/gone/deep/a.txt"))]).unwrap().is_empty());
    assert_eq!(listed(&b, &d, &format!("{dir}/gone/deep")), ["a.txt"]);
    assert!(b.ssh.list_trash(&d).unwrap().is_empty());
}

#[test]
fn empties_the_trash_and_nothing_else() {
    let _turn = TRASH.lock().unwrap_or_else(|e| e.into_inner());
    let (b, d, dir) = home_setup("empty");
    b.ssh.empty_trash(&d, None).unwrap();
    on_pi(&b, "\ncd \"$1\" && mkdir keep locked && touch keep/f one two locked/f && ln -s \"$1/keep\" link && chmod 500 locked", &[&dir]);
    let result = b.ssh.trash(&d, &dir, &names(&["one", "two", "link", "locked"])).unwrap();
    // Moving a folder needs the right to write in it, so a read-only one stays, with a reason.
    assert_eq!(result.failed.iter().map(|f| f.name.as_str()).collect::<Vec<_>>(), ["locked"]);
    b.ssh.empty_trash(&d, Some(&names(&["one"]))).unwrap();
    assert_eq!(b.ssh.list_trash(&d).unwrap().len(), 2);
    b.ssh.empty_trash(&d, None).unwrap();
    assert!(b.ssh.list_trash(&d).unwrap().is_empty());
    assert_eq!(listed(&b, &d, &format!("{dir}/keep")), ["f"], "emptying followed a link");
    for bad in ["../x", "", ".."] {
        assert!(b.ssh.empty_trash(&d, Some(&names(&[bad]))).is_err());
    }
}

#[test]
fn refuses_to_delete_what_must_stay() {
    let (b, d, dir) = setup("guard");
    let why = |folder: &str, name: &str| {
        let r = b.ssh.trash(&d, folder, &names(&[name])).unwrap();
        assert!(r.moved.is_empty() && r.failed.len() == 1, "{folder}/{name}");
        r.failed[0].kind.clone()
    };
    assert_eq!(why("/etc", "hostname"), ErrorKind::Denied);
    assert_eq!(why(&dir, "gone"), ErrorKind::Missing);
    assert_eq!(b.ssh.delete_forever(&d, "/", &names(&["gone"])).unwrap_err().kind, ErrorKind::Denied);
    // An admin would not be stopped by permissions, so ask the guard itself. This only asks, it deletes nothing.
    let guard = |folder: &str, name: &str| {
        let ask = "\nsudo -n env HOME=/home/pi sh -c \"$3\n\"'real \"$1\"; guard \"$r\" \"$2\"; echo $?' sh \"$1\" \"$2\"";
        on_pi(&b, ask, &[folder, name, pi_remote::trash::TO_TRASH])
    };
    assert_eq!(guard("/", "home"), "28");
    assert_eq!(guard("/home", "pi"), "28");
    assert_eq!(guard("/", "proc"), "27");
    assert_eq!(guard("/etc", "passwd"), "0");

    on_pi(&b, "\nmkdir \"$1/disk\" && sudo -n mount -t tmpfs none \"$1/disk\" && sudo -n chown pi \"$1/disk\" && touch \"$1/disk/f\"", &[&dir]);
    let disk = why(&dir, "disk");
    let inside = format!("{dir}/disk");
    let other_disk = b.ssh.trash(&d, &inside, &names(&["f"])).unwrap();
    let forever = b.ssh.delete_forever(&d, &inside, &names(&["f"])).unwrap();
    let left = listed(&b, &d, &inside);
    on_pi(&b, "\nsudo -n umount \"$1/disk\"", &[&dir]);
    assert_eq!(disk, ErrorKind::Other);
    assert_eq!(other_disk.failed[0].kind, ErrorKind::NoTrash);
    assert!(forever.is_empty() && left.is_empty());
}

/// Files on the Mac side to upload.
struct Mac(PathBuf);

impl Mac {
    fn new(name: &str) -> Self {
        let dir = std::env::temp_dir().join(format!("pi-remote-up-{}-{name}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        Mac(dir)
    }
    fn file(&self, name: &str, content: &[u8]) -> PathBuf {
        let path = self.0.join(name);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(&path, content).unwrap();
        path
    }
}

impl Drop for Mac {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

#[test]
fn uploads_files_and_folders_exactly() {
    let (b, d, dir) = setup("up");
    let mac = Mac::new("up");
    let noise: Vec<u8> = (0..3_000_000u32).map(|i| (i.wrapping_mul(2_654_435_761) >> 24) as u8).collect();
    let sources = [
        mac.file("-photo ü 🍓.jpg", &noise),
        mac.file("@list 'x' $(id).txt", b"hello"),
        mac.file("empty", b""),
    ];
    mac.file("Folder/sub/deep.txt", b"deep");
    mac.file("Folder/.hidden", b"h");
    mac.file("Folder/.DS_Store", b"mac only");
    fs::create_dir(mac.0.join("Folder/nothing")).unwrap();
    std::os::unix::fs::symlink("sub/deep.txt", mac.0.join("Folder/link")).unwrap();
    let mut all = sources.to_vec();
    all.push(mac.0.join("Folder"));

    let seen = RefCell::new(Vec::new());
    let got = b.ssh.upload(&d, &Job::default(), &all, &dir, false, false, |s, t| seen.borrow_mut().push((s, t))).unwrap();
    assert_eq!(got, ["-photo ü 🍓.jpg", "@list 'x' $(id).txt", "empty", "Folder"]);
    let mut wanted = got.clone();
    wanted.sort();
    assert_eq!(listed(&b, &d, &dir), wanted, "nothing extra, and no hidden leftovers");
    assert_eq!(listed(&b, &d, &format!("{dir}/Folder")), [".hidden", "link", "nothing", "sub"]);
    assert_eq!(b.ssh.read_text(&d, &format!("{dir}/Folder/link")).unwrap().text, "deep");

    // Compare the big one byte for byte, through its checksum.
    let here = std::process::Command::new("/usr/bin/shasum").args(["-a", "256", "--"]).arg(&sources[0]).output().unwrap();
    let here = String::from_utf8_lossy(&here.stdout).trim_start_matches('\\')[..64].to_string();
    assert_eq!(on_pi(&b, "\nsha256sum < \"$1\"", &[&format!("{dir}/-photo ü 🍓.jpg")])[..64], here);
    let seen = seen.into_inner();
    assert!(seen.windows(2).all(|w| w[0].0 <= w[1].0) && seen.last().unwrap().0 == seen.last().unwrap().1);
}

#[test]
fn an_upload_never_overwrites() {
    let _turn = TRASH.lock().unwrap_or_else(|e| e.into_inner());
    let (b, d, dir) = home_setup("clash");
    b.ssh.empty_trash(&d, None).unwrap();
    let mac = Mac::new("clash");
    let up = |text: &str, replace: bool| {
        let all = [mac.file("a.tar.gz", text.as_bytes()), mac.file("v1.2/f", text.as_bytes()).parent().unwrap().to_path_buf()];
        b.ssh.upload(&d, &Job::default(), &all, &dir, false, replace, |_, _| {}).unwrap()
    };
    let read = |n: &str| b.ssh.read_text(&d, &format!("{dir}/{n}")).unwrap().text;
    assert_eq!(up("first", false), ["a.tar.gz", "v1.2"]);
    assert_eq!(up("second", false), ["a.tar 2.gz", "v1.2 2"]);
    assert_eq!(up("third", false), ["a.tar 3.gz", "v1.2 3"]);
    assert_eq!((read("a.tar.gz"), read("v1.2/f"), read("a.tar 2.gz")), ("first".into(), "first".into(), "second".into()));

    assert_eq!(up("new", true), ["a.tar.gz", "v1.2"]);
    assert_eq!((read("a.tar.gz"), read("v1.2/f")), ("new".into(), "new".into()));
    assert_eq!(b.ssh.list_trash(&d).unwrap().len(), 2, "the old ones are in the trash");
    assert!(b.ssh.put_back(&d, &[back("a.tar.gz", &format!("{dir}/old"))]).unwrap().is_empty());
    assert_eq!(read("old"), "first");
    b.ssh.empty_trash(&d, None).unwrap();

    // Where there is no trash, replacing keeps both instead of losing the old one.
    let tmp = on_pi(&b, "\nmktemp -d /dev/shm/pi-remote-test-XXXXXX", &[]);
    b.litter.lock().unwrap().push(tmp.clone());
    let file = [mac.file("x.txt", b"1")];
    b.ssh.upload(&d, &Job::default(), &file, &tmp, false, true, |_, _| {}).unwrap();
    assert_eq!(b.ssh.upload(&d, &Job::default(), &file, &tmp, false, true, |_, _| {}).unwrap(), ["x 2.txt"]);
}

#[test]
fn a_stopped_or_failed_upload_leaves_nothing() {
    let (b, d, dir) = setup("stop");
    let mac = Mac::new("stop");
    let big = mac.file("big", &vec![7u8; 150_000_000]);
    let job = Job::default();
    // Stop once data is really moving, not after a guessed time.
    let stopped = b.ssh.upload(&d, &job, &[big.clone()], &dir, false, false, |sent, _| if sent > 0 { job.stop() });
    assert_eq!(stopped.unwrap_err().kind, ErrorKind::Stopped);
    // The device hears of it a moment later. It may only then make its folder, and removes it at once.
    let start = std::time::Instant::now();
    loop {
        let left = listed(&b, &d, &dir);
        if left.is_empty() {
            break;
        }
        assert!(start.elapsed() < Duration::from_secs(10), "still there: {left:?}");
        std::thread::sleep(Duration::from_millis(20));
    }
    let before = Job::default();
    before.stop();
    assert_eq!(b.ssh.upload(&d, &before, &[big.clone()], &dir, false, false, |_, _| {}).unwrap_err().kind, ErrorKind::Stopped);

    let up = |from: PathBuf, to: &str| b.ssh.upload(&d, &Job::default(), &[from], to, false, false, |_, _| {}).unwrap_err();
    let small = mac.file("small", b"x");
    assert_eq!(up(small.clone(), "/etc").kind, ErrorKind::Denied);
    assert_eq!(up(small.clone(), &format!("{dir}/gone")).kind, ErrorKind::Missing);
    assert!(up(mac.0.join("not here"), &dir).message.contains("said.cantReadOn"));

    on_pi(&b, "\nmkdir \"$1/disk\" && sudo -n mount -t tmpfs -o size=1m none \"$1/disk\" && sudo -n chown pi \"$1/disk\"", &[&dir]);
    let full = up(big, &format!("{dir}/disk"));
    let left = listed(&b, &d, &format!("{dir}/disk"));
    std::thread::sleep(Duration::from_millis(50));
    on_pi(&b, "\nsudo -n umount \"$1/disk\"", &[&dir]);
    assert!(full.message.contains("said.thereNotEnoughSpaceOnDevice"), "{}", full.message);
    assert!(left.is_empty());

    // The Desktop folder does not exist on a system without a screen, so it is made on the first drop.
    let new = format!("{dir}/Desktop");
    assert_eq!(b.ssh.upload(&d, &Job::default(), &[small], &new, true, false, |_, _| {}).unwrap(), ["small"]);
    assert_eq!(listed(&b, &d, &new), ["small"]);
    assert_eq!(listed(&b, &d, &dir), ["Desktop", "disk"], "nothing of the stopped one came back");
}

#[test]
fn a_missing_key_is_named_and_a_new_start_checks_it() {
    let (b, d, dir) = setup("key");
    let mac = Mac::new("key");
    // Too large for the shared connection, so it opens its own and checks the key again.
    let file = mac.file("a.txt", &vec![7; 300 * 1024]);
    b.ssh.probe(&d).unwrap();
    fs::remove_file(b.dir.join("known_hosts")).unwrap();
    let send = || b.ssh.upload(&d, &Job::default(), &[file.clone()], &dir, false, false, |_, _| {});
    assert_eq!(send().unwrap_err().kind, ErrorKind::HostKeyUnknown);

    // The app starts again while that connection still lives. It must not slip in through it.
    let again = Ssh::new(Some(b.dir.join("config")), b.dir.join("s")).unwrap();
    assert_eq!(again.probe(&d).unwrap_err().kind, ErrorKind::HostKeyUnknown);

    b.ssh.scan_host_key(&d).unwrap().trust().unwrap();
    assert_eq!(send().unwrap(), ["a.txt"]);
}
