//! Unpacks what the tar of a device sends into a new folder of this computer. The other side of pack.rs.
//!
//! On the Mac its own tar does that. On Linux and Windows the app does it by itself.

use crate::ssh::SshError;
use crate::system::COMPUTER;
use crate::upload::Job;
use std::io::Write;
use std::path::Path;

/// Takes the packed bytes. Drop `to` after the last one.
pub struct Unpacking {
    pub to: Box<dyn Write + Send>,
    end: End,
}

pub struct Unpacked {
    /// What this computer can't keep, such as "a" next to "A".
    pub left_out: Vec<String>,
    pub trouble: Option<Trouble>,
}

pub struct Trouble {
    pub error: SshError,
    /// It began here, so whatever the device says is only what follows from it.
    pub here: bool,
}

fn no_space() -> Trouble {
    Trouble { error: SshError::other(format!("There is not enough space on this {COMPUTER}")), here: true }
}

fn could_not(why: &str) -> SshError {
    SshError::other(format!("Could not save it on this {COMPUTER}. {}", why.chars().take(300).collect::<String>()))
}

#[cfg(target_os = "macos")]
use mac::End;
#[cfg(target_os = "macos")]
mod mac {
    use super::*;
    use crate::system::program;
    use crate::upload::read_all;
    use std::collections::HashMap;
    use std::fs;
    use std::os::unix::fs::MetadataExt;
    use std::path::PathBuf;
    use std::process::Stdio;
    use std::thread::JoinHandle;

    pub struct End {
        child: usize,
        says: JoinHandle<String>,
        landing: PathBuf,
    }

    impl Unpacking {
        pub fn start(job: &Job, landing: &Path) -> std::io::Result<Self> {
            let mut unpack = program("tar");
            // -k: of two names that the Mac can't tell apart, the first one stays. -v: says which came.
            unpack.args(["-x", "-v", "-k", "--ignore-zeros", "-f", "-", "-C"]).arg(landing).env("LC_ALL", "en_US.UTF-8");
            let mut child = unpack.stdin(Stdio::piped()).stdout(Stdio::null()).stderr(Stdio::piped()).spawn()?;
            let to = Box::new(child.stdin.take().unwrap());
            let mut errors = child.stderr.take().unwrap();
            let says = std::thread::spawn(move || read_all(&mut errors));
            Ok(Unpacking { to, end: End { child: job.add(child), says, landing: landing.into() } })
        }

        pub fn end(self, job: &Job) -> Result<Unpacked, SshError> {
            drop(self.to);
            let unpacked = job.wait(self.end.child)?;
            let says = self.end.says.join().unwrap_or_default();
            let trouble = says.lines().filter(|l| !l.starts_with("x ")).collect::<Vec<_>>().join(" ");
            let trouble = (!unpacked.success() && !trouble.is_empty()).then(|| match trouble {
                t if t.contains("No space left") => no_space(),
                t if t.contains("Illegal byte sequence") => Trouble { error: SshError::other("Some of the names are not valid text, so this Mac can't keep them"), here: false },
                t => Trouble { error: could_not(&t), here: false },
            });
            Ok(Unpacked { left_out: clashes(&says, &self.end.landing), trouble })
        }
    }

    /// Of the paths that tar unpacked, those that landed on another one because only their upper and lower case differ.
    fn clashes(said: &str, landing: &Path) -> Vec<String> {
        let mut seen: HashMap<String, &str> = HashMap::new();
        let mut lost = Vec::new();
        for path in said.lines().filter_map(|l| l.strip_prefix("x ./")).map(|p| p.trim_end_matches('/')) {
            let Some(first) = seen.get(&path.to_lowercase()) else {
                seen.insert(path.to_lowercase(), path);
                continue;
            };
            let place = |p: &str| fs::symlink_metadata(landing.join(p)).ok().map(|m| (m.ino(), m.is_dir()));
            // Two folders only flow together. What clashes inside them shows up by itself.
            if *first != path && place(first) == place(path) && place(path).is_none_or(|p| !p.1) {
                lost.push(path.to_string());
            }
        }
        lost
    }
}

#[cfg(not(target_os = "macos"))]
use other::End;
/// The tests run on the Mac too.
#[cfg(any(test, not(target_os = "macos")))]
mod other {
    use super::*;
    use crate::system::can_keep;
    use std::fs;
    use std::io::{self, BufReader, ErrorKind, Read};
    use std::time::{Duration, SystemTime};
    use tar::EntryType;

    #[cfg(not(target_os = "macos"))]
    pub type End = std::thread::JoinHandle<io::Result<Vec<String>>>;

    #[cfg(not(target_os = "macos"))]
    impl Unpacking {
        pub fn start(_: &Job, landing: &Path) -> io::Result<Self> {
            let (from, to) = io::pipe()?;
            let landing = landing.to_path_buf();
            Ok(Unpacking { to: Box::new(to), end: std::thread::spawn(move || unpack(from, &landing)) })
        }

        pub fn end(self, _: &Job) -> Result<Unpacked, SshError> {
            drop(self.to);
            let (left_out, error) = match self.end.join() {
                Ok(Ok(left_out)) => (left_out, None),
                Ok(Err(e)) => (vec![], Some(e)),
                Err(_) => (vec![], Some(ErrorKind::Other.into())),
            };
            let trouble = error.map(|e| match e.kind() {
                ErrorKind::StorageFull => no_space(),
                kind => Trouble { error: could_not(&e.to_string()), here: matches!(kind, ErrorKind::PermissionDenied | ErrorKind::ReadOnlyFilesystem) },
            });
            Ok(Unpacked { left_out, trouble })
        }
    }

    /// Never leaves `landing`, whatever the names say: tar's `unpack_in` looks after that.
    pub fn unpack(from: impl Read, landing: &Path) -> io::Result<Vec<String>> {
        let mut archive = tar::Archive::new(BufReader::with_capacity(128 * 1024, from));
        archive.set_ignore_zeros(true); // there may be several, one after the other
        archive.set_overwrite(false);
        let (mut left_out, mut folders) = (Vec::new(), Vec::new());
        for entry in archive.entries()? {
            let mut entry = entry?;
            let kind = entry.header().entry_type();
            let name = String::from_utf8_lossy(&entry.path_bytes()).trim_start_matches("./").trim_end_matches('/').to_string();
            // Sockets and the like mean nothing here.
            if !matches!(kind, EntryType::Directory | EntryType::Regular | EntryType::Continuous | EntryType::GNUSparse | EntryType::Link | EntryType::Symlink) {
                continue;
            }
            // Windows only lets administrators make links.
            if !can_keep(&name) || (cfg!(windows) && kind == EntryType::Symlink) {
                left_out.push(name);
                continue;
            }
            match entry.unpack_in(landing) {
                Ok(true) if kind == EntryType::Directory => {
                    let place = landing.join(&*entry.path()?);
                    // A folder nobody may write to could not take what is in it. So it gets its mode in the end.
                    if fs::symlink_metadata(&place)?.is_dir() {
                        open(&place)?;
                        folders.push((place, entry.header().mode()?, entry.header().mtime()?));
                    }
                }
                Ok(_) => {}
                Err(e) if e.kind() == ErrorKind::AlreadyExists => left_out.push(name), // the disk can't tell it from another one
                Err(e) if e.kind() == ErrorKind::NotFound && kind == EntryType::Link => left_out.push(name), // it leads to one of those
                Err(e) => return Err(e),
            }
        }
        for (place, mode, modified) in folders.iter().rev() {
            let time = SystemTime::UNIX_EPOCH + Duration::from_secs(*modified);
            let _ = fs::File::open(place).and_then(|f| f.set_modified(time));
            crate::system::set_mode(place, mode & 0o777);
        }
        Ok(left_out)
    }

    fn open(_folder: &Path) -> io::Result<()> {
        #[cfg(unix)]
        fs::set_permissions(_folder, std::os::unix::fs::PermissionsExt::from_mode(0o700))?;
        Ok(())
    }

    #[cfg(test)]
    mod tests {
        use super::*;
        use tar::{Builder, Header};

        fn archive(items: &[(&str, EntryType, u32, &str)]) -> Vec<u8> {
            let mut to = Builder::new(Vec::new());
            for (name, kind, mode, text) in items {
                let mut head = Header::new_gnu();
                head.set_entry_type(*kind);
                head.set_mode(*mode);
                head.set_mtime(1_588_291_200);
                head.set_size(0);
                if kind.is_symlink() || kind.is_hard_link() {
                    to.append_link(&mut head, name, text).unwrap();
                } else {
                    head.set_size(text.len() as u64);
                    // As a bad device could send it. `append_data` would not take "..".
                    head.as_gnu_mut().unwrap().name[..name.len()].copy_from_slice(name.as_bytes());
                    head.set_cksum();
                    to.append(&head, text.as_bytes()).unwrap();
                }
            }
            to.into_inner().unwrap()
        }

        #[test]
        fn unpacks_and_stays_inside() {
            use EntryType as T;
            let base = std::env::temp_dir().join(format!("pi-remote-unpack-{}", std::process::id()));
            let dir = base.join("in");
            fs::create_dir_all(&dir).unwrap();
            // Two archives, as the device sends them for links.
            let mut bytes = archive(&[("./first", T::Regular, 0o644, "one")]);
            bytes.extend(archive(&[
                ("./shut/", T::Directory, 0o500, ""),
                ("./shut/run", T::Regular, 0o750, "two"),
                ("./shut/pipe", T::Fifo, 0o600, ""),
                ("./shut/same", T::Link, 0o750, "./shut/run"),
                ("./first", T::Regular, 0o644, "another"),
                ("../out", T::Regular, 0o644, "bad"),
                #[cfg(unix)]
                ("./away", T::Symlink, 0o777, ".."),
                #[cfg(unix)]
                ("./away/out", T::Regular, 0o644, "bad"),
            ]));
            let result = unpack(&bytes[..], &dir);
            assert!(!base.join("out").exists(), "it left the folder");
            // A link that leads out ends it all. That is no download anybody wants.
            #[cfg(unix)]
            assert!(result.is_err());
            // Windows can't have a name like "..", so the app leaves that one out and says so.
            #[cfg(windows)]
            assert_eq!(result.unwrap(), ["first", "../out"]);
            assert_eq!(fs::read_to_string(dir.join("first")).unwrap(), "one");
            assert_eq!(fs::read_to_string(dir.join("shut/same")).unwrap(), "two");
            assert!(!dir.join("shut/pipe").exists());

            let next = base.join("next");
            fs::create_dir(&next).unwrap();
            let bytes = archive(&[("./shut/", T::Directory, 0o500, ""), ("./shut/run", T::Regular, 0o750, "two")]);
            assert!(unpack(&bytes[..], &next).unwrap().is_empty());
            let about = fs::metadata(next.join("shut")).unwrap();
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                assert_eq!(about.permissions().mode() & 0o777, 0o500);
                assert_eq!(fs::metadata(next.join("shut/run")).unwrap().permissions().mode() & 0o777, 0o750);
                assert_eq!(about.modified().unwrap().duration_since(SystemTime::UNIX_EPOCH).unwrap().as_secs(), 1_588_291_200);
                fs::set_permissions(next.join("shut"), fs::Permissions::from_mode(0o700)).unwrap();
            }
            #[cfg(windows)]
            assert!(about.is_dir());
            fs::remove_dir_all(&base).unwrap();
        }

        #[test]
        fn a_stream_that_ends_early_is_an_error() {
            let dir = std::env::temp_dir().join(format!("pi-remote-unpack-early-{}", std::process::id()));
            fs::create_dir_all(&dir).unwrap();
            let bytes = archive(&[("./a", EntryType::Regular, 0o644, &"x".repeat(5000))]);
            assert!(unpack(&bytes[..2000], &dir).is_err());
            fs::remove_dir_all(&dir).unwrap();
        }
    }
}
