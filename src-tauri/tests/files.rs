//! File actions against the stand-in Pis. Everything happens in a new folder under /tmp on the device.

mod common;

use common::{on_pi, setup};
use pi_remote::files::Kind;
use pi_remote::ssh::ErrorKind;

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
    assert!(result.unwrap_err().message.contains("no space left"));
    assert_eq!((after.as_str(), left), ("precious\n", 1));
}
