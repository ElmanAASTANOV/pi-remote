//! File actions against the stand-in Pis. Everything happens in a new folder under /tmp on the device.

mod common;

use common::{on_pi, setup};
use pi_remote::copying::CopyRequest;
use pi_remote::files::Kind;
use pi_remote::ssh::ErrorKind;
use pi_remote::upload::Job;

#[test]
fn creates_lists_and_renames_with_awkward_names() {
    let (b, d, dir) = setup("names");
    let names = ["plain.txt", "with space", "it's $(touch hacked) `x` \"q\"", "-rf", "emoji 🍓 ü", "two\nlines", "back\\slash", "*"];
    for name in names {
        b.ssh.new_file(&d, &dir, name).unwrap();
        assert_eq!(b.ssh.new_file(&d, &dir, name).unwrap_err().kind, ErrorKind::Exists, "{name}");
        assert_eq!(b.ssh.new_folder(&d, &dir, name).unwrap_err().kind, ErrorKind::Exists, "{name}");
    }
    b.ssh.new_folder(&d, &dir, "-folder").unwrap();
    let list = b.ssh.list_folder(&d, &dir).unwrap();
    assert_eq!(list.path, dir);
    assert!(list.writable && !list.more);
    let mut found: Vec<_> = list.entries.iter().filter(|e| e.kind == Kind::File).map(|e| e.name.as_str()).collect();
    found.sort();
    let mut wanted = names.to_vec();
    wanted.sort();
    assert_eq!(found, wanted);

    for name in names {
        b.ssh.rename(&d, &dir, name, &format!("{name} 2")).unwrap();
    }
    b.ssh.rename(&d, &dir, "-folder", "folder").unwrap();
    // Neither a file nor a folder may be replaced by a rename.
    assert_eq!(b.ssh.rename(&d, &dir, "* 2", "-rf 2").unwrap_err().kind, ErrorKind::Exists);
    assert_eq!(b.ssh.rename(&d, &dir, "* 2", "folder").unwrap_err().kind, ErrorKind::Exists);
    assert_eq!(b.ssh.rename(&d, &dir, "gone", "new").unwrap_err().kind, ErrorKind::Missing);
    assert_eq!(b.ssh.list_folder(&d, &dir).unwrap().entries.len(), names.len() + 1);
    for bad in ["", " ", ".", "..", "a/b"] {
        assert!(b.ssh.new_file(&d, &dir, bad).is_err(), "{bad:?}");
        assert!(b.ssh.rename(&d, &dir, "folder", bad).is_err(), "{bad:?}");
    }
}

#[test]
fn lists_links_owners_and_home() {
    let (b, d, dir) = setup("links");
    on_pi(&b, "\ncd \"$1\" && ln -s /etc to-folder && ln -s nowhere broken && ln -s /etc/hostname to-file && echo hello > size", &[&dir]);
    let list = b.ssh.list_folder(&d, &dir).unwrap();
    let get = |n: &str| list.entries.iter().find(|e| e.name == n).unwrap();
    assert_eq!((&get("to-folder").kind, &get("to-folder").target_kind), (&Kind::Link, &Some(Kind::Folder)));
    assert_eq!(get("to-folder").target.as_deref(), Some("/etc"));
    assert_eq!(get("to-file").target_kind, Some(Kind::File));
    assert_eq!(get("broken").target_kind, None);
    let size = get("size");
    assert_eq!((size.size, size.owner.as_str(), size.group.as_str()), (6, "pi", "pi"));
    assert!(size.modified.abs_diff(pi_remote::ssh::now_ms()) < 60_000);

    assert_eq!(b.ssh.list_folder(&d, "").unwrap().path, "/home/pi");
    let root = b.ssh.list_folder(&d, "/").unwrap();
    assert!(root.path == "/" && !root.writable);
    assert_eq!(b.ssh.list_folder(&d, "/root").unwrap_err().kind, ErrorKind::Denied);
    assert_eq!(b.ssh.list_folder(&d, "/nope").unwrap_err().kind, ErrorKind::Missing);
}

#[test]
fn changes_permissions_and_keeps_out_of_other_peoples_files() {
    let (b, d, dir) = setup("modes");
    b.ssh.new_file(&d, &dir, "-run me").unwrap();
    b.ssh.new_folder(&d, &dir, "shared").unwrap();
    let mode = |n: &str| b.ssh.list_folder(&d, &dir).unwrap().entries.into_iter().find(|e| e.name == n).unwrap().mode;
    for m in ["755", "600", "000", "4755", "644"] {
        b.ssh.set_mode(&d, &format!("{dir}/-run me"), m).unwrap();
        assert_eq!(mode("-run me"), m);
    }
    // Special bits on a folder must go away when asked, not only get added.
    b.ssh.set_mode(&d, &format!("{dir}/shared"), "2775").unwrap();
    assert_eq!(mode("shared"), "2775");
    b.ssh.set_mode(&d, &format!("{dir}/shared"), "755").unwrap();
    assert_eq!(mode("shared"), "755");

    for bad in ["9", "888", "u+x", "77777", ""] {
        assert!(b.ssh.set_mode(&d, &format!("{dir}/shared"), bad).is_err(), "{bad}");
    }
    assert_eq!(b.ssh.set_mode(&d, "/etc/hostname", "666").unwrap_err().kind, ErrorKind::Denied);
    assert_eq!(b.ssh.new_file(&d, "/etc", "x").unwrap_err().kind, ErrorKind::Denied);
    assert_eq!(b.ssh.rename(&d, "/etc", "hostname", "x").unwrap_err().kind, ErrorKind::Denied);
}

#[test]
fn edits_text_and_notices_other_peoples_changes() {
    let (b, d, dir) = setup("edit");
    let file = format!("{dir}/it's a note.txt");
    b.ssh.new_file(&d, &dir, "it's a note.txt").unwrap();
    b.ssh.set_mode(&d, &file, "640").unwrap();
    let empty = b.ssh.read_text(&d, &file).unwrap();
    assert!(empty.text.is_empty() && empty.writable);

    // No newline at the end, Windows line ends, quotes: all must come back exactly.
    let text = "first ü 🍓\r\n$HOME `x` 'q' \\ %s\n\n\tlast without newline";
    let version = b.ssh.write_text(&d, &file, text, &empty.version, false).unwrap().version;
    let read = b.ssh.read_text(&d, &file).unwrap();
    assert_eq!((read.text.as_str(), &read.version), (text, &version));

    on_pi(&b, "\necho 'from someone else' > \"$1\"", &[&file]);
    assert_eq!(b.ssh.write_text(&d, &file, "mine", &version, false).unwrap_err().kind, ErrorKind::Changed);
    assert_eq!(b.ssh.read_text(&d, &file).unwrap().text, "from someone else\n");
    b.ssh.write_text(&d, &file, "mine", &version, true).unwrap();
    assert_eq!(b.ssh.read_text(&d, &file).unwrap().text, "mine");

    let list = b.ssh.list_folder(&d, &dir).unwrap();
    assert_eq!(list.entries.len(), 1, "a temporary file was left behind");
    assert_eq!(list.entries[0].mode, "640");

    let long = "0123456789abcde\n".repeat(120_000); // 1.9 MB
    let version = b.ssh.read_text(&d, &file).unwrap().version;
    b.ssh.write_text(&d, &file, &long, &version, false).unwrap();
    assert!(b.ssh.read_text(&d, &file).unwrap().text == long);
}

#[test]
fn saving_keeps_links_owner_and_permissions() {
    let (b, d, dir) = setup("keep");
    on_pi(&b, "\ncd \"$1\" && echo a > real && ln -s real soft && echo b > one && chmod 640 one && ln one two && echo c > theirs && sudo -n chown root:pi theirs && sudo -n chmod 664 theirs", &[&dir]);
    let save = |name: &str| {
        let path = format!("{dir}/{name}");
        let version = b.ssh.read_text(&d, &path).unwrap().version;
        b.ssh.write_text(&d, &path, "new", &version, false).unwrap();
    };
    save("soft");
    save("one");
    save("theirs");
    let seen = on_pi(&b, "\ncd \"$1\" && cat real two theirs && stat -c '%F %h %U:%G %a' soft one theirs && ls -A | wc -l", &[&dir]);
    assert_eq!(seen, "newnewnewsymbolic link 1 pi:pi 777\nregular file 2 pi:pi 640\nregular file 1 root:pi 664\n5");
}

#[test]
fn refuses_what_it_cannot_edit() {
    let (b, d, dir) = setup("refuse");
    on_pi(&b, "\ncd \"$1\" && printf 'a\\0b' > zero && printf '\\377\\376' > bytes && head -c 2097153 /dev/zero > big && mkfifo pipe && echo x > locked && chmod 400 locked", &[&dir]);
    let kind = |n: &str| b.ssh.read_text(&d, &format!("{dir}/{n}")).unwrap_err().kind;
    assert_eq!(kind("zero"), ErrorKind::NotText);
    assert_eq!(kind("bytes"), ErrorKind::NotText);
    assert_eq!(kind("big"), ErrorKind::TooLarge);
    assert_eq!(kind("pipe"), ErrorKind::Other); // reading a pipe would wait forever
    assert_eq!(kind("gone"), ErrorKind::Missing);
    assert_eq!(b.ssh.read_text(&d, "/etc/shadow").unwrap_err().kind, ErrorKind::Denied);
    let locked = b.ssh.read_text(&d, &format!("{dir}/locked")).unwrap();
    assert!(!locked.writable);
    let refused = b.ssh.write_text(&d, &format!("{dir}/locked"), "y", &locked.version, true).unwrap_err();
    assert_eq!(refused.kind, ErrorKind::Denied);
}

#[test]
fn a_full_disk_leaves_the_old_text_in_place() {
    let (b, d, dir) = setup("full");
    on_pi(&b, "\nsudo -n mount -t tmpfs -o size=64k none \"$1\" && sudo -n chown pi \"$1\" && echo precious > \"$1/f\"", &[&dir]);
    let file = format!("{dir}/f");
    let version = b.ssh.read_text(&d, &file).unwrap().version;
    let result = b.ssh.write_text(&d, &file, &"x".repeat(200_000), &version, false);
    let after = b.ssh.read_text(&d, &file).unwrap().text;
    let left = b.ssh.list_folder(&d, &dir).unwrap().entries.len();
    on_pi(&b, "\nsudo -n umount \"$1\"", &[&dir]);
    assert!(result.unwrap_err().message.contains("said.deviceHasNoSpace"));
    assert_eq!((after.as_str(), left), ("precious\n", 1));
}

#[test]
fn moves_into_folders_without_loss() {
    let (b, d, dir) = setup("moves");
    let sh = |script: &str| on_pi(&b, &format!("\ncd \"$1\" || exit\n{script}"), &[&dir]);
    let mv = |from: &str, to: &str, items: &[(&str, &str)]| {
        let items: Vec<_> = items.iter().map(|(a, b)| (a.to_string(), b.to_string())).collect();
        b.ssh.move_items(&d, &format!("{dir}{from}"), &if to.starts_with("//") { to[1..].to_string() } else { format!("{dir}{to}") }, &items)
    };
    sh("mkdir -p in/deep '* odd' same; echo a > -a; echo b > 'b\"$(id)'; echo new > c; echo old > in/c; ln -s in link; ln -s nowhere broken; echo x > in/deep/x");

    // Awkward names, a link to a folder as the target, and a link that points nowhere.
    assert!(mv("", "/link", &[("-a", "-a"), ("b\"$(id)", "b\"$(id)"), ("broken", "broken")]).unwrap().is_empty());
    assert_eq!(sh("cat in/-a 'in/b\"$(id)'; readlink in/broken; ls -A | wc -l"), "a\nb\nnowhere\n5");

    // What is there stays. A new name makes room.
    let failed = mv("", "/in", &[("c", "c"), ("* odd", "* odd"), ("gone", "gone")]).unwrap();
    assert_eq!(failed.iter().map(|f| (f.name.as_str(), f.kind.clone())).collect::<Vec<_>>(), [("c", ErrorKind::Exists), ("gone", ErrorKind::Missing)]);
    assert_eq!(sh("cat c in/c; ls -d 'in/* odd'"), "new\nold\nin/* odd");
    assert!(mv("", "/in", &[("c", "c 2")]).unwrap().is_empty());
    assert_eq!(sh("cat 'in/c 2'"), "new");

    // Not into itself, also by way of a link, and not the home folder.
    for to in ["/in", "/in/deep", "/link"] {
        assert!(mv("", to, &[("in", "in")]).unwrap()[0].message.contains("said.folderCantMoveInto"), "{to}");
    }
    assert_eq!(sh("cat in/deep/x"), "x");
    let home = b.ssh.move_items(&d, "/home", &dir, &[("pi".into(), "pi".into())]);
    assert_eq!(home.unwrap_err().kind, ErrorKind::Denied);

    // To another disk and back.
    let other = on_pi(&b, "\nmktemp -d /dev/shm/pi-remote-test-XXXXXX", &[]);
    b.litter.lock().unwrap().push(other.clone());
    assert!(mv("", &format!("/{other}"), &[("in", "in")]).unwrap().is_empty());
    assert_eq!(on_pi(&b, "\ncat \"$1/in/deep/x\"", &[&other]), "x");
    assert_eq!(sh("ls -d in 2>/dev/null || echo gone"), "gone");

    // A folder of somebody else names who may help.
    let denied = b.ssh.move_items(&d, &dir, "/etc", &[("same".into(), "same".into())]).unwrap_err();
    assert_eq!((denied.kind, denied.helper.as_deref()), (ErrorKind::Denied, Some("root")));
    assert_eq!(b.ssh.move_items(&d, &dir, &format!("{dir}/none"), &[("same".into(), "same".into())]).unwrap_err().kind, ErrorKind::Missing);
}

fn copy(folder: &str, to: &str, items: &[(&str, &str)], moves: bool) -> CopyRequest {
    let items = items.iter().map(|(a, b)| (a.to_string(), b.to_string())).collect();
    CopyRequest { copy: 1, folder: folder.into(), to: to.into(), items, moves, create: false }
}

#[test]
fn says_which_folders_hold_something() {
    let (b, d, dir) = setup("filled");
    on_pi(&b, "\ncd \"$1\" && mkdir empty full hidden closed '+' && touch full/x hidden/.x closed/x '+file' && ln -s full link && chmod 000 closed", &[&dir]);
    let list = b.ssh.list_folder(&d, &dir).unwrap().entries;
    let mut filled: Vec<_> = list.iter().filter(|e| e.filled).map(|e| e.name.as_str()).collect();
    filled.sort();
    assert_eq!(filled, ["full", "hidden"]);
    assert_eq!(list.len(), 7, "every item is there once");
    assert!(list.iter().any(|e| e.name == "+" && e.kind == Kind::Folder) && list.iter().any(|e| e.name == "+file" && e.kind == Kind::File));
    on_pi(&b, "\nchmod 700 \"$1/closed\"", &[&dir]);
}

#[test]
fn copies_without_loss_also_to_another_disk() {
    let (b, d, dir) = setup("copies");
    let sh = |script: &str| on_pi(&b, &format!("\ncd \"$1\" || exit\n{script}"), &[&dir]);
    let cp = |from: &str, to: &str, items: &[(&str, &str)]| b.ssh.copy_items(&d, &Job::default(), &copy(&format!("{dir}{from}"), &format!("{dir}{to}"), items, false), |_, _| {});
    sh("mkdir -p in/deep 'it'\"'\"'s $(id)' goal shut/sub; echo a > -a; echo x > in/deep/x; touch -d 2020-05-01 in/deep/x; chmod 640 in/deep/x; ln -s x in/deep/link; ln -s nowhere broken; echo old > goal/-a; echo s > shut/sub/s; chmod 500 shut/sub shut");

    // Awkward names, links as links, times and rights, and a folder that nobody may write to.
    assert!(cp("", "/goal", &[("in", "in"), ("-a", "-a 2"), ("broken", "broken"), ("it's $(id)", "it's $(id)"), ("shut", "shut")]).unwrap().is_empty());
    assert_eq!(sh("cat goal/in/deep/x 'goal/-a 2' goal/shut/sub/s; stat -c '%a %y' goal/in/deep/x | cut -c1-14; readlink goal/in/deep/link goal/broken; stat -c %a goal/shut; ls -A goal | wc -l; cat -- -a"), "x\na\ns\n640 2020-05-01\nx\nnowhere\n500\n6\na");
    // A second one beside the first.
    assert!(cp("", "", &[("in", "in 2")]).unwrap().is_empty());
    assert_eq!(sh("cat 'in 2/deep/x'"), "x");
    // What is there stays, and the others still arrive.
    let failed = cp("", "/goal", &[("-a", "-a"), ("gone", "gone"), ("-a", "-a 3")]).unwrap();
    assert_eq!(failed.iter().map(|f| (f.name.as_str(), f.kind.clone())).collect::<Vec<_>>(), [("-a", ErrorKind::Exists), ("gone", ErrorKind::Missing)]);
    assert_eq!(sh("cat goal/-a 'goal/-a 3'"), "old\na");
    assert!(cp("", "/in/deep", &[("in", "in")]).unwrap()[0].message.contains("said.folderCantGoInto"));
    assert!(b.ssh.copy_items(&d, &Job::default(), &copy("/", &dir, &[("proc", "proc")], false), |_, _| {}).unwrap()[0].message.contains("said.systemMakesUpAs"));

    // To another disk. A move takes the old one away, but only then.
    let other = on_pi(&b, "\nmktemp -d /dev/shm/pi-remote-test-XXXXXX", &[]);
    b.litter.lock().unwrap().push(other.clone());
    let seen = std::cell::RefCell::new(Vec::new());
    let moved = b.ssh.copy_items(&d, &Job::default(), &copy(&dir, &other, &[("in", "in"), ("goal", "goal")], true), |done, total| seen.borrow_mut().push((done, total))).unwrap();
    assert!(moved.is_empty(), "{moved:?}");
    assert_eq!(on_pi(&b, "\ncd \"$1\" && cat in/deep/x goal/-a && ls -A", &[&other]), "x\nold\ngoal\nin");
    assert_eq!(sh("ls -A"), "-a\nbroken\nin 2\nit's $(id)\nshut");
    let last = *seen.borrow().last().unwrap();
    assert!(last.1 > 0 && last.0 == last.1, "it says when all is done: {last:?}");
    // Too large for it: nothing starts and the old one stays.
    sh("head -c 70M /dev/zero > large");
    let full = b.ssh.copy_items(&d, &Job::default(), &copy(&dir, &other, &[("large", "large")], true), |_, _| {}).unwrap_err();
    assert!(full.message.contains("said.thereNotEnoughSpace"), "{full:?}");
    assert_eq!(sh("stat -c %s large"), "73400320");

    // Only the goal has to allow a copy, and it says who may help.
    assert!(b.ssh.copy_items(&d, &Job::default(), &copy("/etc", &dir, &[("hostname", "hostname")], false), |_, _| {}).unwrap().is_empty());
    let denied = b.ssh.copy_items(&d, &Job::default(), &copy(&dir, "/etc", &[("-a", "-a")], false), |_, _| {}).unwrap_err();
    assert_eq!((denied.kind, denied.helper.as_deref()), (ErrorKind::Denied, Some("root")));
    let secret = b.ssh.copy_items(&d, &Job::default(), &copy("/etc", &dir, &[("shadow", "shadow")], false), |_, _| {}).unwrap();
    assert_eq!(secret[0].kind, ErrorKind::Denied);
    assert_eq!(b.ssh.copy_items(&d, &Job::default(), &copy(&dir, &format!("{dir}/none"), &[("-a", "-a")], false), |_, _| {}).unwrap_err().kind, ErrorKind::Missing);
    let made = CopyRequest { create: true, ..copy(&dir, &format!("{dir}/new/Desktop"), &[("-a", "-a")], false) };
    assert!(b.ssh.copy_items(&d, &Job::default(), &made, |_, _| {}).unwrap().is_empty());
    assert_eq!(sh("cat new/Desktop/-a"), "a");
    assert_eq!(on_pi(&b, "\nfind \"$1\" \"$2\" -name '.pi-remote-copy*' | wc -l", &[&dir, &other]), "0", "nothing hidden is left");
}

#[test]
fn tells_how_far_a_copy_is() {
    let (b, d, _) = setup("copyfar");
    // Many small files on the disk, not in memory: slow enough to be seen, small enough for any computer.
    let dir = on_pi(&b, "\nd=$(mktemp -d /home/pi/pi-remote-test-XXXXXX) && mkdir \"$d/many\" && cd \"$d/many\" && seq 60000 | split -l 1 -a 4 && echo \"$d\"", &[]);
    b.litter.lock().unwrap().push(dir.clone());
    let seen = std::cell::RefCell::new(Vec::new());
    assert!(b.ssh.copy_items(&d, &Job::default(), &copy(&dir, &dir, &[("many", "many 2")], false), |done, total| seen.borrow_mut().push((done, total))).unwrap().is_empty());
    let seen = seen.into_inner();
    assert!(seen.iter().any(|(n, all)| *n > 0 && n < all), "{seen:?}");
    assert!(seen.is_sorted(), "{seen:?}");
}

#[test]
fn a_stopped_copy_leaves_nothing() {
    let (b, d, dir) = setup("copystop");
    on_pi(&b, "\ncd \"$1\" && mkdir many goal && cd many && seq 30000 | xargs touch", &[&dir]);
    let job = Job::default();
    let error = std::thread::scope(|scope| {
        let work = scope.spawn(|| b.ssh.copy_items(&d, &job, &copy(&dir, &format!("{dir}/goal"), &[("many", "many")], true), |_, _| {}).unwrap_err());
        // Wait until it is in the middle.
        let half = "\ni=0; until [ -n \"$(ls -A \"$1\"/goal/.pi-remote-copy-*/item 2>/dev/null | head -n 1)\" ]; do i=$((i + 1)); [ $i -lt 200 ] || exit 1; sleep 0.02; done";
        on_pi(&b, half, &[&dir]);
        job.stop();
        work.join().unwrap()
    });
    assert_eq!(error.kind, ErrorKind::Stopped);
    let left = on_pi(&b, "\ni=0; while [ -n \"$(ls -A \"$1/goal\")\" ] && [ $i -lt 60 ]; do i=$((i + 1)); sleep 0.1; done; ls -A \"$1/goal\"; ls \"$1/many\" | wc -l", &[&dir]);
    assert_eq!(left, "30000");
}

#[test]
fn peeks_into_files() {
    let (b, d, dir) = setup("peek");
    on_pi(&b, "\ncd \"$1\" && printf 'a\\000b\\377c' > raw && mkdir folder", &[&dir]);
    assert_eq!(b.ssh.peek(&d, &format!("{dir}/raw"), 100, true).unwrap(), b"a\0b\xffc");
    assert_eq!(b.ssh.peek(&d, &format!("{dir}/raw"), 3, false).unwrap(), b"a\0b");
    assert_eq!(b.ssh.peek(&d, &format!("{dir}/raw"), 3, true).unwrap_err().kind, ErrorKind::TooLarge);
    assert_eq!(b.ssh.peek(&d, &format!("{dir}/none"), 3, true).unwrap_err().kind, ErrorKind::Missing);
    assert_eq!(b.ssh.peek(&d, "/etc/shadow", 3, true).unwrap_err().helper.as_deref(), Some("root"));
    assert!(b.ssh.peek(&d, &format!("{dir}/folder"), 3, true).is_err());
}
