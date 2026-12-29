//! Acting as another user, with and without a password for sudo.

mod common;

use common::{on_pi, setup, Bench};
use pi_remote::copying::CopyRequest;
use pi_remote::devices::{Device, RunAs};
use pi_remote::ssh::ErrorKind;
use pi_remote::upload::Job;

fn become_user(device: &Device, user: &str, password: Option<&str>) -> Device {
    Device { run_as: Some(RunAs { user: user.into(), password: password.map(String::from) }), ..device.clone() }
}

/// Everything a user can do in somebody else's home folder.
fn works_as_anna(b: &Bench, pi: &Device, anna: &Device) {
    // The refusal names who can help, so the app need not ask again.
    for (path, helper) in [("/home/anna", "anna"), ("/root", "root")] {
        let error = b.ssh.list_folder(pi, path).unwrap_err();
        assert_eq!((error.kind, error.helper.as_deref()), (ErrorKind::Denied, Some(helper)));
    }
    let system = b.ssh.list_folder(pi, "/etc").unwrap();
    assert_eq!((system.writable, system.helper.as_deref()), (false, Some("root")));
    let hostname = b.ssh.read_text(pi, "/etc/hostname").unwrap();
    assert_eq!((hostname.writable, hostname.helper.as_deref()), (false, Some("root")));

    assert_eq!(b.ssh.list_folder(anna, "").unwrap().path, "/home/anna");
    let name = format!("it's {}", std::process::id());
    b.ssh.new_folder(anna, "/home/anna", &name).unwrap();
    let dir = format!("/home/anna/{name}");
    b.ssh.new_file(anna, &dir, "note").unwrap();
    let file = format!("{dir}/note");
    let version = b.ssh.read_text(anna, &file).unwrap().version;
    let saved = b.ssh.write_text(anna, &file, "first line\nsecond\n", &version, false).unwrap();
    assert!(saved.backup.is_none());
    // The password must never end up in what is saved.
    assert_eq!(b.ssh.read_text(anna, &file).unwrap().text, "first line\nsecond\n");

    let up = std::env::temp_dir().join(format!("pi-remote-as-{}-{}", std::process::id(), pi.name));
    std::fs::write(&up, "sent").unwrap();
    let got = b.ssh.upload(anna, &Job::default(), &[up.clone()], &dir, false, false, |_, _| {}).unwrap();
    std::fs::remove_file(&up).unwrap();
    assert_eq!(b.ssh.read_text(anna, &format!("{dir}/{}", got[0])).unwrap().text, "sent");
    // The password must not end up in the input of a copy either, whose end tells it to stop.
    let request = CopyRequest { copy: 1, folder: dir.clone(), to: dir.clone(), items: vec![("note".into(), "note 2".into())], moves: false, create: false };
    assert!(b.ssh.copy_items(anna, &Job::default(), &request, |_, _| {}).unwrap().is_empty());
    assert_eq!(b.ssh.read_text(anna, &format!("{dir}/note 2")).unwrap().text, "first line\nsecond\n");
    for entry in b.ssh.list_folder(anna, &dir).unwrap().entries {
        assert_eq!(entry.owner, "anna", "{}", entry.name);
    }
    let gone = b.ssh.trash(anna, "/home/anna", &[name]).unwrap();
    assert!(gone.failed.is_empty());
    assert!(b.ssh.list_trash(anna).unwrap().iter().any(|i| i.from == dir), "it goes to anna's own trash");
    b.ssh.empty_trash(anna, Some(&[gone.moved[0].trash_name.clone()])).unwrap();
}

#[test]
fn acts_as_another_user_without_a_password() {
    let (b, pi, _) = setup("as");
    works_as_anna(&b, &pi, &become_user(&pi, "anna", None));
    // A password that sudo does not want must be left out, not saved into files.
    works_as_anna(&b, &pi, &become_user(&pi, "anna", Some("not needed")));
    assert_eq!(b.ssh.list_folder(&become_user(&pi, "nobody-here", None), "/").unwrap_err().kind, ErrorKind::Missing);
}

#[test]
fn acts_as_another_user_with_a_password() {
    let b = Bench::new("as-pw");
    let pi = b.trusted("fake-pi-old");
    let try_with = |p: Option<&str>| b.ssh.list_folder(&become_user(&pi, "anna", p), "/home/anna").map(|f| f.path);
    assert_eq!(try_with(None).unwrap_err().kind, ErrorKind::NeedsPassword);
    assert_eq!(try_with(Some("wrong")).unwrap_err().kind, ErrorKind::WrongPassword);
    works_as_anna(&b, &pi, &become_user(&pi, "anna", Some("raspberry")));
}

#[test]
fn saving_as_root_keeps_the_old_version() {
    let (b, pi, _) = setup("as-root");
    let root = become_user(&pi, "root", None);
    let name = format!("pi-remote-test-{}.conf", std::process::id());
    let file = format!("/etc/{name}");
    b.ssh.new_file(&root, "/etc", &name).unwrap();
    let first = b.ssh.read_text(&root, &file).unwrap();
    let second = b.ssh.write_text(&root, &file, "old\n", &first.version, false).unwrap();
    let third = b.ssh.write_text(&root, &file, "new\n", &second.version, false).unwrap();
    let backup = third.backup.unwrap();
    assert!(backup.starts_with("/var/backups/pi-remote/"), "{backup}");
    assert_eq!(b.ssh.read_text(&pi, &backup).unwrap_err().kind, ErrorKind::Missing, "others may not look in there");
    let entry = b.ssh.list_folder(&pi, "/etc").unwrap().entries.into_iter().find(|e| e.name == name).unwrap();
    assert_eq!((entry.owner.as_str(), entry.mode.as_str()), ("root", "644"));
    b.ssh.trash(&root, "/etc", &[name]).unwrap();
    assert_eq!(on_pi(&b, "\nsudo -n stat -c '%U %a' /var/backups/pi-remote", &[]), "root 700");
    // Notes can't break the system, and Tasks saves after each change, so they leave no copies behind.
    let notes = format!("pi-remote-test-{}.md", std::process::id());
    b.ssh.new_file(&root, "/root", &notes).unwrap();
    let path = format!("/root/{notes}");
    let first = b.ssh.read_text(&root, &path).unwrap();
    assert_eq!(b.ssh.write_text(&root, &path, "- [ ] one\n", &first.version, false).unwrap().backup, None);
    assert_eq!(b.ssh.read_text(&root, &path).unwrap().text, "- [ ] one\n");
    b.ssh.trash(&root, "/root", &[notes]).unwrap();
}
