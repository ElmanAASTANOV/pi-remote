//! Packs files and folders of this computer into one stream, for the tar of the device.
//!
//! On the Mac its own tar does that, since it knows what only a Mac has. The tars of Linux and Windows each want other
//! options, so there the app packs by itself.

use crate::ssh::SshError;
use crate::system::COMPUTER;
use crate::upload::Job;
use std::io::Read;
use std::path::PathBuf;

/// The packed bytes. Dropping `from` stops the packing.
pub struct Packing {
    pub from: Box<dyn Read + Send>,
    end: End,
}

fn incomplete(why: impl std::fmt::Display) -> SshError {
    SshError::other(format!("Not everything could be read on this {COMPUTER}. {why}"))
}

#[cfg(target_os = "macos")]
use mac::End;
#[cfg(target_os = "macos")]
mod mac {
    use super::*;
    use crate::system::program;
    use crate::upload::read_all;
    use std::path::Path;
    use std::process::Stdio;
    use std::thread::JoinHandle;

    pub struct End {
        child: usize,
        says: JoinHandle<String>,
    }

    impl Packing {
        pub fn start(job: &Job, sources: &[PathBuf], names: &[String]) -> std::io::Result<Self> {
            let mut pack = program("tar");
            // Leave out what only a Mac understands.
            pack.args(["-c", "-H", "--no-mac-metadata", "--no-xattrs", "--no-acls", "--no-fflags", "--exclude", ".DS_Store", "-f", "-"]);
            for (source, name) in sources.iter().zip(names) {
                // "./" keeps names such as "-x" or "@x" from being read as options.
                pack.arg("-C").arg(source.parent().unwrap_or(Path::new("/"))).arg(format!("./{name}"));
            }
            let mut child = pack.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn()?;
            let from = Box::new(child.stdout.take().unwrap());
            let mut errors = child.stderr.take().unwrap();
            let says = std::thread::spawn(move || read_all(&mut errors));
            Ok(Packing { from, end: End { child: job.add(child), says } })
        }

        /// Says if everything went in. Only after the last byte was read.
        pub fn end(self, job: &Job) -> Result<(), SshError> {
            drop(self.from);
            let packed = job.wait(self.end.child)?;
            let says = self.end.says.join().unwrap_or_default();
            if packed.success() { Ok(()) } else { Err(incomplete(says)) }
        }
    }
}

#[cfg(not(target_os = "macos"))]
use other::End;
#[cfg(not(target_os = "macos"))]
mod other {
    use super::*;
    use std::fs::{self, File, Metadata};
    use std::io::{self, BufWriter, Seek, Write};
    use std::path::Path;
    use std::thread::JoinHandle;
    use tar::{Builder, EntryType, Header};

    pub type End = JoinHandle<io::Result<()>>;

    impl Packing {
        pub fn start(_: &Job, sources: &[PathBuf], names: &[String]) -> io::Result<Self> {
            let (from, to) = io::pipe()?;
            let items: Vec<(PathBuf, String)> = sources.iter().cloned().zip(names.iter().cloned()).collect();
            let end = std::thread::spawn(move || {
                let mut archive = Builder::new(BufWriter::with_capacity(128 * 1024, to));
                for (path, name) in &items {
                    add(&mut archive, path, Path::new(name), true)?;
                }
                archive.into_inner()?.flush()
            });
            Ok(Packing { from: Box::new(from), end })
        }

        /// Says if everything went in. Only after the last byte was read.
        pub fn end(self, _: &Job) -> Result<(), SshError> {
            drop(self.from);
            match self.end.join() {
                Ok(Ok(())) => Ok(()),
                Ok(Err(e)) => Err(incomplete(e)),
                Err(_) => Err(incomplete("")),
            }
        }
    }

    /// Links stay links, except for the chosen items themselves.
    fn add(to: &mut Builder<impl Write>, path: &Path, name: &Path, top: bool) -> io::Result<()> {
        let cannot = |e: io::Error| io::Error::new(e.kind(), format!("{}: {e}", path.display()));
        let about = if top { fs::metadata(path) } else { fs::symlink_metadata(path) }.map_err(cannot)?;
        let mut header = Header::new_gnu();
        header.set_metadata(&about);
        if about.is_dir() {
            header.set_size(0);
            #[cfg(windows)]
            header.set_mode(0o755);
            to.append_data(&mut header, name, io::empty())?;
            for entry in fs::read_dir(path).map_err(cannot)? {
                let entry = entry.map_err(cannot)?;
                if entry.file_name() != ".DS_Store" {
                    add(to, &entry.path(), &name.join(entry.file_name()), false)?;
                }
            }
        } else if about.is_symlink() {
            header.set_entry_type(EntryType::Symlink);
            header.set_size(0);
            to.append_link(&mut header, name, fs::read_link(path).map_err(cannot)?)?;
        } else if about.is_file() {
            let mut file = File::open(path).map_err(cannot)?;
            header.set_mode(mode(&about, &mut file).map_err(cannot)?);
            let size = about.len();
            header.set_size(size);
            // The header has named the size already. So a file that changes meanwhile must not send more or less.
            to.append_data(&mut header, name, (&mut file).take(size).chain(io::repeat(0)).take(size))?;
            if file.stream_position()? < size {
                return Err(cannot(io::Error::other("it became shorter during the upload")));
            }
        }
        Ok(()) // sockets and the like mean nothing on another device
    }

    #[cfg(unix)]
    fn mode(about: &Metadata, _: &mut File) -> io::Result<u32> {
        Ok(std::os::unix::fs::PermissionsExt::mode(&about.permissions()))
    }

    /// Windows does not know which files are programs, but Linux wants to. So look at how they start.
    #[cfg(windows)]
    fn mode(_: &Metadata, file: &mut File) -> io::Result<u32> {
        let mut start = Vec::new();
        file.take(4).read_to_end(&mut start)?;
        file.rewind()?;
        Ok(if start.starts_with(b"\x7fELF") || start.starts_with(b"#!") { 0o755 } else { 0o644 })
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        #[test]
        fn packs_what_was_chosen() {
            let dir = std::env::temp_dir().join(format!("pi-remote-pack-{}", std::process::id()));
            let long = format!("{}/{}", "a".repeat(120), "ü 🍓".repeat(20));
            fs::create_dir_all(dir.join("-app").join(&long)).unwrap();
            fs::write(dir.join("-app/run.sh"), "#!/bin/sh\n").unwrap();
            fs::write(dir.join("-app/.DS_Store"), "x").unwrap();
            fs::write(dir.join("one.txt"), vec![b'1'; 300_000]).unwrap();
            #[cfg(unix)]
            {
                use std::os::unix::fs::{symlink, PermissionsExt};
                fs::set_permissions(dir.join("-app/run.sh"), fs::Permissions::from_mode(0o750)).unwrap();
                symlink("nowhere", dir.join("-app/link")).unwrap();
                symlink("one.txt", dir.join("chosen")).unwrap();
            }
            let names: Vec<String> = ["-app", "one.txt", "chosen"].into_iter().filter(|n| dir.join(n).exists()).map(String::from).collect();
            let sources: Vec<PathBuf> = names.iter().map(|n| dir.join(n)).collect();
            let job = Job::default();
            let mut packing = Packing::start(&job, &sources, &names).unwrap();
            let mut bytes = Vec::new();
            packing.from.read_to_end(&mut bytes).unwrap();
            packing.end(&job).unwrap();
            fs::remove_dir_all(&dir).unwrap();

            let mut archive = tar::Archive::new(&bytes[..]);
            let mut found: Vec<(String, u64, u32, EntryType)> = archive.entries().unwrap().map(|e| {
                let e = e.unwrap();
                (e.path().unwrap().to_string_lossy().trim_end_matches('/').to_string(), e.size(), e.header().mode().unwrap() & 0o777, e.header().entry_type())
            }).collect();
            found.sort_by(|a, b| a.0.cmp(&b.0));
            let get = |name: &str| found.iter().find(|f| f.0 == name).unwrap_or_else(|| panic!("{name} is not in {found:?}"));
            assert_eq!(get("-app").3, EntryType::Directory);
            assert_eq!(get(&format!("-app/{long}")).3, EntryType::Directory);
            assert_eq!((get("one.txt").1, get("one.txt").3), (300_000, EntryType::Regular));
            assert!(!found.iter().any(|f| f.0.contains(".DS_Store")));
            assert_eq!(get("-app/run.sh").2, if cfg!(windows) { 0o755 } else { 0o750 });
            #[cfg(unix)]
            {
                assert_eq!(get("-app/link").3, EntryType::Symlink);
                assert_eq!((get("chosen").1, get("chosen").3), (300_000, EntryType::Regular));
            }
        }

        #[test]
        fn says_what_it_could_not_read() {
            let gone = std::env::temp_dir().join("pi-remote-not-there");
            let mut packing = Packing::start(&Job::default(), &[gone], &["x".into()]).unwrap();
            let _ = packing.from.read_to_end(&mut Vec::new());
            assert!(packing.end(&Job::default()).unwrap_err().message.contains("pi-remote-not-there"));
        }
    }
}
