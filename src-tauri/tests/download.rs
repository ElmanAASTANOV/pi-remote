//! Bringing files to this Mac, from the stand-in Pis. `pnpm fake-pi` starts them.
mod common;

use common::{on_pi, setup, Bench};
use pi_remote::devices::{Device, RunAs};
use pi_remote::download::{DownloadRequest, Downloaded};
use pi_remote::ssh::{ErrorKind, SshError};
use pi_remote::upload::Job;
use std::fs;
use std::os::unix::fs::PermissionsExt;
use std::path::PathBuf;

/// A folder on this Mac that goes away again.
struct Here(PathBuf);
impl Here {
    fn new(name: &str) -> Self {
        let dir = std::env::temp_dir().join(format!("pi-remote-download-test-{}-{name}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        Here(dir)
    }
    fn names(&self) -> Vec<String> {
        let mut all: Vec<_> = fs::read_dir(&self.0).unwrap().map(|e| e.unwrap().file_name().into_string().unwrap()).collect();
        all.sort();
        all
    }
    fn read(&self, path: &str) -> String {
        fs::read_to_string(self.0.join(path)).unwrap_or_else(|e| panic!("{path}: {e}"))
    }
}
impl Drop for Here {
    fn drop(&mut self) {
        let _ = std::process::Command::new("/bin/chmod").args(["-R", "u+rwX"]).arg(&self.0).status();
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn request(folder: &str, names: &[&str], to: &Here) -> DownloadRequest {
    DownloadRequest { download: 1, folder: folder.into(), names: names.iter().map(|n| n.to_string()).collect(), to: to.0.clone(), exact: false, size: None }
}
fn get(b: &Bench, d: &Device, r: &DownloadRequest) -> Result<Downloaded, SshError> {
    b.ssh.download(d, &Job::default(), r, |_, _| {})
}
/// What is left of the download that stops.
fn leftovers() -> usize {
    fs::read_dir(std::env::temp_dir()).unwrap().flatten().filter(|e| e.file_name().to_string_lossy().starts_with(".pi-remote-download-99-")).count()
}

#[test]
fn brings_everything_and_replaces_nothing() {
    let (b, d, dir) = setup("bring");
    let here = Here::new("bring");
    on_pi(&b, "\ncd \"$1\" && mkdir -p in/deep 'it'\"'\"'s $(id) ü' shut empty; echo a > -a; echo x > in/deep/x; touch -d 2020-05-01 in/deep/x; chmod 750 in/deep/x; ln -s x in/deep/link; echo '#' > .hidden; echo s > shut/s; chmod 500 shut; echo n > 'new\nline'; ln -s in to-folder; ln -s -- -a to-file; ln -s nowhere broken; ln -s /etc/hostname outside", &[&dir]);
    let names = ["in", "it's $(id) ü", "-a", ".hidden", "shut", "empty", "new\nline", "to-folder", "to-file", "broken", "outside"];
    let seen = std::cell::RefCell::new(Vec::new());
    let done = b.ssh.download(&d, &Job::default(), &request(&dir, &names, &here), |n, all| seen.borrow_mut().push((n, all))).unwrap();
    assert!(done.left_out.is_empty(), "{:?}", done.left_out);
    assert_eq!(done.paths.len(), names.len());
    let mut sorted: Vec<_> = names.iter().map(|n| n.to_string()).collect();
    sorted.sort();
    assert_eq!(here.names(), sorted);
    assert_eq!([here.read("in/deep/x"), here.read("-a"), here.read("shut/s"), here.read("to-folder/deep/x"), here.read("to-file")].concat(), "x\na\ns\nx\na\n");
    // What you chose arrives as what it is. Links inside stay links.
    assert!(!fs::symlink_metadata(here.0.join("to-file")).unwrap().is_symlink() && !fs::symlink_metadata(here.0.join("to-folder")).unwrap().is_symlink());
    assert_eq!(fs::read_link(here.0.join("in/deep/link")).unwrap().to_str(), Some("x"));
    assert!(fs::symlink_metadata(here.0.join("broken")).unwrap().is_symlink() && here.read("outside").contains("fake-pi"));
    let about = fs::metadata(here.0.join("in/deep/x")).unwrap();
    assert_eq!(about.permissions().mode() & 0o777, 0o750);
    assert_eq!(about.modified().unwrap().duration_since(std::time::UNIX_EPOCH).unwrap().as_secs() / 86400, 18383);
    assert_eq!(fs::metadata(here.0.join("shut")).unwrap().permissions().mode() & 0o777, 0o500);
    let last = *seen.borrow().last().unwrap();
    assert!(last.0 == last.1 && last.1 > 0, "{last:?}");

    // Once more: new names, and the first ones stay as they are.
    fs::write(here.0.join("-a"), "mine").unwrap();
    let again = get(&b, &d, &request(&dir, &["-a", "in"], &here)).unwrap();
    assert_eq!(again.paths, [here.0.join("-a 2"), here.0.join("in 2")]);
    assert_eq!([here.read("-a"), here.read("-a 2")], ["mine", "a\n"]);
    // At the very place that the Finder names.
    let to = here.0.join("named.txt");
    let exact = DownloadRequest { to: to.clone(), exact: true, size: Some(2), ..request(&dir, &["-a"], &here) };
    assert_eq!(get(&b, &d, &exact).unwrap().paths, std::slice::from_ref(&to));
    assert!(get(&b, &d, &exact).unwrap_err().message.contains("exists"), "it never replaces");
    on_pi(&b, "\nchmod 700 \"$1/shut\"", &[&dir]);
}

#[test]
fn tells_what_a_mac_can_not_keep_or_the_user_may_not_read() {
    let (b, d, dir) = setup("cannot");
    let here = Here::new("cannot");
    on_pi(&b, "\ncd \"$1\" && mkdir -p mix/Sub mix/sub secret && echo 1 > mix/Name && echo 2 > mix/name && echo 3 > mix/Sub/one && echo 4 > mix/sub/two && echo 5 > secret/s && chmod 000 secret/s && echo 6 > A && echo 7 > a", &[&dir]);
    let done = get(&b, &d, &request(&dir, &["mix"], &here)).unwrap();
    let both = get(&b, &d, &request(&dir, &["A", "a"], &here)).unwrap();
    assert_eq!(here.read("A"), "6\n");
    assert_eq!(here.read("mix/Sub/one"), "3\n");
    if cfg!(target_os = "macos") {
        assert_eq!(done.left_out.len(), 1, "{:?}", done.left_out);
        assert!(done.left_out[0].eq_ignore_ascii_case("mix/name"));
        assert_eq!(here.read("mix/Sub/two"), "4\n");
        assert_eq!(both.left_out, ["a"]);
    } else {
        // Linux can keep them all.
        assert!(done.left_out.is_empty() && both.left_out.is_empty());
        assert_eq!([here.read("mix/Name"), here.read("mix/name"), here.read("mix/sub/two"), here.read("a")], ["1\n", "2\n", "4\n", "7\n"]);
    }

    let before = here.names();
    let secret = get(&b, &d, &request(&dir, &["secret", "A"], &here)).unwrap_err();
    assert_eq!((secret.kind, secret.helper.as_deref()), (ErrorKind::Denied, Some("root")));
    assert_eq!(get(&b, &d, &request(&dir, &["none"], &here)).unwrap_err().kind, ErrorKind::Missing);
    assert_eq!(get(&b, &d, &request("/root", &["x"], &here)).unwrap_err().kind, ErrorKind::Denied);
    assert!(get(&b, &d, &request("/", &["proc"], &here)).unwrap_err().message.contains("said.systemMakesUpAsYou"));
    assert!(get(&b, &d, &request(&dir, &["../x"], &here)).is_err());
    let gone = DownloadRequest { to: here.0.join("gone"), ..request(&dir, &["A"], &here) };
    assert!(get(&b, &d, &gone).unwrap_err().message.contains("said.folderOnNoLonger"));
    assert_eq!(here.names(), before, "nothing half done is left");

    // Root may read it, also where sudo wants a password.
    let root = Device { run_as: Some(RunAs { user: "root".into(), password: None }), ..d.clone() };
    get(&b, &root, &request(&dir, &["secret"], &here)).unwrap();
    let old = Device { run_as: Some(RunAs { user: "root".into(), password: Some("raspberry".into()) }), ..b.trusted("fake-pi-old") };
    get(&b, &old, &request("/etc", &["shadow"], &here)).unwrap();
    assert!(here.read("shadow").starts_with("root:"), "the password is not part of the file");
    let small = DownloadRequest { size: Some(10), ..request("/etc", &["shadow"], &here) };
    get(&b, &old, &small).unwrap();
    assert!(here.read("shadow 2").starts_with("root:"));
    on_pi(&b, "\nchmod 600 \"$1/secret/s\"", &[&dir]);
}

#[test]
fn a_stopped_download_leaves_nothing() {
    let (b, d, dir) = setup("downstop");
    let here = Here::new("downstop");
    on_pi(&b, "\nhead -c 60M /dev/urandom > \"$1/large\"", &[&dir]);
    let whole = get(&b, &d, &request(&dir, &["large"], &here)).unwrap();
    assert_eq!(fs::metadata(&whole.paths[0]).unwrap().len(), 60 << 20);
    let job = Job::default();
    let stopped = DownloadRequest { download: 99, ..request(&dir, &["large"], &here) };
    let error = b.ssh.download(&d, &job, &stopped, |n, _| if n > 1 << 20 { job.stop() }).unwrap_err();
    assert_eq!(error.kind, ErrorKind::Stopped);
    assert_eq!((here.names(), leftovers()), (vec!["large".to_string()], 0));
    let left = on_pi(&b, "\nsleep 0.5; ps -eo args | grep -c \"[t]ar -c .*large\"; exit 0", &[]);
    assert_eq!(left, "0", "the device stops too");
}
