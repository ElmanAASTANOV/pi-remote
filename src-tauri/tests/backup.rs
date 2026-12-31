//! Backups to this Mac and back, against `fake-pi`.

mod common;

use common::{on_pi, setup};
use pi_remote::backup::{Plan, Vault};
use pi_remote::devices::{Device, RunAs};
use pi_remote::upload::Job;
use std::fs;
use std::os::unix::fs::{MetadataExt, PermissionsExt};

fn plan(folder: &str) -> Plan {
    Plan { folders: vec![folder.into()], ..Plan::default() }
}

const FILL: &str = r#"
cd "$1" && mkdir -p docs/deep empty .cache locked && printf one > docs/a.txt && printf two > docs/A.txt && ln -s a.txt docs/link
printf 'odd' > "$(printf 'docs/new\nline *[x]')" && printf same > docs/s1 && printf same > docs/deep/s2 && ln docs/s1 docs/hard && : > docs/none
head -c 700000 /dev/urandom > docs/big && printf junk > .cache/x && printf no > locked/secret && chmod 000 locked && chmod 640 docs/a.txt && touch -d '2020-02-03 04:05:06' docs/a.txt
long=$(printf 'n%.0s' $(seq 1 180)); printf long > "docs/$long""#;

#[test]
fn saves_all_once_and_gives_it_back() {
    let (b, d, dir) = setup("backup");
    on_pi(&b, FILL, &[&dir]);
    let vault = Vault(b.dir.join("vault"));
    let run = |d: &Device| b.ssh.back_up(d, &Job::default(), &vault, &plan(&dir), |_, _| {}).unwrap();
    let first = run(&d);
    assert_eq!((first.files, first.fresh, first.whole), (9, 8, false), "a second name for a file costs nothing: {first:?}");
    assert_eq!(first.missing, [format!("{dir}/locked")]);
    assert_eq!(vault.0.metadata().unwrap().permissions().mode() & 0o777, 0o700);

    // Nothing changed, so nothing comes again.
    let second = run(&d);
    assert_eq!((second.files, second.bytes, second.fresh), (9, first.bytes, 0));
    // Same size and same date, but a new content.
    on_pi(&b, "\ncd \"$1/docs\" && printf ONE > a.txt && touch -d '2020-02-03 04:05:06' a.txt && rm none", &[&dir]);
    let third = run(&d);
    assert_eq!((third.files, third.fresh, third.fresh_bytes), (8, 1, 3));

    let top = vault.folder(first.at, &dir).unwrap();
    let names: Vec<_> = top.iter().map(|s| (s.name.as_str(), s.kind)).collect();
    assert_eq!(names, [("docs", 'd'), ("empty", 'd')]);
    assert_eq!((top[0].size, top[0].owner.as_str()), (first.bytes, "pi"));
    assert_eq!(vault.folder(first.at, "/").unwrap()[0].name, "tmp");

    // Onto this computer. A Mac can't hold both "a.txt" and "A.txt".
    let here = b.dir.join("here");
    fs::create_dir(&here).unwrap();
    let saved = vault.save_here(first.at, &[format!("{dir}/docs")], &here).unwrap();
    assert_eq!((saved.paths.as_slice(), saved.left_out.len()), ([here.join("docs")].as_slice(), usize::from(cfg!(target_os = "macos"))));
    assert_eq!(fs::read_to_string(here.join("docs/deep/s2")).unwrap(), "same");
    assert_eq!(fs::read_link(here.join("docs/link")).unwrap().to_str(), Some("a.txt"));
    assert_eq!(fs::metadata(here.join("docs/big")).unwrap().size(), 700_000);
    assert_eq!(vault.save_here(third.at, &[format!("{dir}/docs/a.txt")], &here).unwrap().paths, [here.join("a.txt")]);
    assert_eq!(vault.save_here(first.at, &[format!("{dir}/docs/a.txt")], &here).unwrap().paths, [here.join("a 2.txt")]);
    assert_eq!((fs::read_to_string(here.join("a.txt")).unwrap(), fs::read_to_string(here.join("a 2.txt")).unwrap()), ("ONE".into(), "one".into()));
    assert_eq!(fs::metadata(here.join("a 2.txt")).unwrap().mtime(), 1_580_702_706);

    // Back onto the device, all as it was. The folder of now goes to the Trash.
    let sums = "\ncd \"$1\" && find docs -type f -exec sha256sum {} + | sort && stat -c '%a %Y %U' docs/a.txt && readlink docs/link";
    on_pi(&b, "\nprintf later > \"$1/docs/later\"", &[&dir]);
    let aside = b.ssh.put_back_from(&d, &Job::default(), &vault, first.at, &format!("{dir}/docs"), |_, _| {}).unwrap();
    assert_eq!(aside.as_deref(), Some("docs (before)"), "/tmp is not on the disk of the Trash");
    assert_eq!(on_pi(&b, "\ncat \"$1/docs (before)/later\"", &[&dir]), "later");
    let now = on_pi(&b, sums, &[&dir]);
    assert!(now.contains("640 1580702706 pi") && now.ends_with("a.txt") && !now.contains("later"), "{now}");
    assert_eq!(now.lines().filter(|l| l.contains("docs/")).count(), 9, "{now}");
    // Also a folder that is gone altogether.
    on_pi(&b, "\nrm -rf \"$1/docs\"", &[&dir]);
    b.ssh.put_back_from(&d, &Job::default(), &vault, first.at, &format!("{dir}/docs/deep/s2"), |_, _| {}).unwrap();
    assert_eq!(on_pi(&b, "\ncat \"$1/docs/deep/s2\"", &[&dir]), "same");

    // Damage is noticed and never leaves the Mac.
    vault.delete(second.at).unwrap();
    assert_eq!(vault.runs().unwrap().iter().map(|r| r.at).collect::<Vec<_>>(), [third.at, first.at]);
    let count = |v: &Vault| fs::read_dir(v.0.join("files")).unwrap().flatten().filter(|e| e.path().is_dir()).flat_map(|e| fs::read_dir(e.path()).unwrap()).count();
    let before = count(&vault);
    vault.delete(first.at).unwrap();
    assert_eq!(count(&vault), before - 2, "only what the last one doesn't need: the old a.txt and the empty file");
    for dir in fs::read_dir(vault.0.join("files")).unwrap().flatten().filter(|e| e.path().is_dir()) {
        for file in fs::read_dir(dir.path()).unwrap().flatten() {
            fs::write(file.path(), "x").unwrap();
        }
    }
    let error = b.ssh.put_back_from(&d, &Job::default(), &vault, third.at, &format!("{dir}/docs/deep/s2"), |_, _| {}).unwrap_err();
    assert!(error.message.contains("said.backupDamaged"), "{error:?}");
    assert_eq!(on_pi(&b, "\ncat \"$1/docs/deep/s2\"; ls -A \"$1/docs/deep\"", &[&dir]), "sames2");
    on_pi(&b, "\nchmod 755 \"$1/locked\"", &[&dir]);
}

#[test]
fn root_reads_all_and_keeps_owners() {
    let (b, d, dir) = setup("backuproot");
    let root = Device { run_as: Some(RunAs { user: "root".into(), password: None }), ..d.clone() };
    b.ssh.script(&root, "\nmkdir \"$1/both\" && cd \"$1/both\" && echo r > r && echo p > p && chown pi:pi p && chmod 4750 r && chmod 700 .", &[&dir], b"").unwrap();
    let vault = Vault(b.dir.join("vault"));
    let run = b.ssh.back_up(&root, &Job::default(), &vault, &plan(&dir), |_, _| {}).unwrap();
    assert_eq!((run.files, run.missed, run.whole), (2, 0, true));
    assert!(!run.programs.is_empty());
    assert_eq!(vault.folder(run.at, &dir).unwrap()[0].owner, "root");
    b.ssh.script(&root, "\nrm -rf \"${1:?}/both\"", &[&dir], b"").unwrap();
    b.ssh.put_back_from(&root, &Job::default(), &vault, run.at, &format!("{dir}/both"), |_, _| {}).unwrap();
    let out = b.ssh.script(&root, "\ncd \"$1\" && stat -c '%n %a %U:%G' both both/r both/p", &[&dir], b"").unwrap();
    assert_eq!(String::from_utf8_lossy(&out.stdout), "both 700 root:root\nboth/r 4750 root:root\nboth/p 644 pi:pi\n");
    assert!(b.ssh.put_back_from(&root, &Job::default(), &vault, run.at, "/tmp", |_, _| {}).is_err());
}

#[test]
fn a_stopped_backup_does_not_count() {
    let (b, d, dir) = setup("backupstop");
    on_pi(&b, "\nhead -c 40000000 /dev/urandom > \"$1/large\"", &[&dir]);
    let vault = Vault(b.dir.join("vault"));
    let job = Job::default();
    let error = b.ssh.back_up(&d, &job, &vault, &plan(&dir), |got, _| if got > 0 { job.stop() }).unwrap_err();
    assert_eq!(format!("{:?}", error.kind), "Stopped");
    assert!(vault.runs().unwrap().is_empty());
    let run = b.ssh.back_up(&d, &Job::default(), &vault, &plan(&dir), |_, _| {}).unwrap();
    assert_eq!((run.files, run.bytes), (1, 40_000_000));
}

#[test]
fn the_old_one_goes_to_the_trash() {
    let (b, d, _) = setup("backuptrash");
    let dir = on_pi(&b, "\nmktemp -d /home/pi/pi-remote-test-XXXXXX", &[]);
    b.litter.lock().unwrap().push(dir.clone());
    on_pi(&b, "\nmkdir \"$1/a\" && echo old > \"$1/a/x\"", &[&dir]);
    let vault = Vault(b.dir.join("vault"));
    let run = b.ssh.back_up(&d, &Job::default(), &vault, &plan(&dir), |_, _| {}).unwrap();
    on_pi(&b, "\necho new > \"$1/a/x\"", &[&dir]);
    let aside = b.ssh.put_back_from(&d, &Job::default(), &vault, run.at, &format!("{dir}/a"), |_, _| {}).unwrap();
    assert_eq!((aside, on_pi(&b, "\ncat \"$1/a/x\"; ls \"$1\"", &[&dir])), (None, "old\na".into()));
    let old: Vec<_> = b.ssh.list_trash(&d).unwrap().into_iter().filter(|t| t.from == format!("{dir}/a")).map(|t| t.trash_name).collect();
    assert_eq!(old.len(), 1);
    b.ssh.empty_trash(&d, Some(&old)).unwrap();
    assert!(b.ssh.put_back_from(&d, &Job::default(), &vault, run.at, "/home/pi", |_, _| {}).is_err());
}
