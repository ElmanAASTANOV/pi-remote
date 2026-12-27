//! Backups of a device on this computer. The device only lists its files and sends those that are new. The app compares,
//! and keeps each content once, under a name made from the content itself, next to one list of files for each backup.
//! So every backup is a whole one, yet costs only what changed. Names of the device never become names on the
//! disk here, since the Mac can't tell "A" from "a", and Windows can't have some at all.

use crate::devices::Device;
use crate::download::{numbered, on_this_computer, rename_new, Downloaded, Landing};
use crate::files::{check_name, check_path, error_for, DENY};
use crate::ssh::{now_ms, sudo_error, ErrorKind, Ssh, SshError};
use crate::system::{can_keep, private_file, set_mode};
use crate::trash::full_path;
use crate::upload::{read_all, Goal, Job};
use flate2::{read::GzDecoder, write::GzEncoder, Compression};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs::{self, File};
use std::io::{BufReader, BufWriter, Read, Write};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime};

/// Lets all other programs go first.
const GENTLY: &str = "\nrenice -n 15 -p $$ >/dev/null 2>&1; ionice -c 3 -p $$ 2>/dev/null\n";

/// Takes the arguments of find. Files that go away meanwhile are no error.
const LIST: &str = r#"find "$@" 2>/dev/null; [ $? -lt 128 ]"#;

/// Packs the files whose names come in, each with a zero at its end.
const SEND: &str = r#"cd / || exit 12
tar -c --format=gnu --null --no-recursion --ignore-failed-read -T - -f -; [ $? -le 2 ]"#;

const PROGRAMS: &str = "\ncommand -v apt-mark >/dev/null || exit 0; apt-mark showmanual 2>/dev/null; exit 0";

/// Caches, the Trash and unfinished work of this app. Nobody misses them.
const NEVER: [&str; 8] = [
    "*/.cache", "*/.local/share/Trash", "*/.Trash-[0-9]*", "*/.npm/_cacache", "*/__pycache__", "*/.pi-remote-upload-*", "*/.pi-remote-copy-*", "/etc/.pwd.lock",
];

/// Up to this many bytes go over the shared connection. Opening another one would take longer.
const SMALL: u64 = 256 * 1024;

/// What you chose for a device.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Plan {
    /// A folder on this computer. Without one, the app's own.
    pub to: Option<PathBuf>,
    pub folders: Vec<String>,
    pub leave_out: Vec<String>,
    pub daily: bool,
    pub days: u32,
    pub weeks: u32,
}

impl Default for Plan {
    fn default() -> Self {
        let folders = ["/home", "/root", "/etc", "/opt", "/srv", "/usr/local", "/var/lib/stoker", "/var/spool/cron"].map(String::from).into();
        Plan { to: None, folders, leave_out: vec![], daily: true, days: 7, weeks: 4 }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Item {
    pub path: String,
    /// f, d or l, as find says it.
    pub kind: char,
    pub mode: u32,
    pub owner: String,
    pub group: String,
    pub size: u64,
    /// Both in nanoseconds since 1970. Also a change of the owner changes the second one.
    pub modified: i64,
    pub changed: i64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub link: Option<String>,
    /// Names the content.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hash: Option<String>,
}

/// One backup, without its list of files.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Run {
    /// When it began, in milliseconds. Also its name.
    pub at: u64,
    pub took: u64,
    /// True if root read it, so nothing was closed to it.
    pub whole: bool,
    pub files: u64,
    pub bytes: u64,
    /// How many files had to be fetched, and their size.
    pub fresh: u64,
    pub fresh_bytes: u64,
    /// What could not be read. Only the first ones, but `missed` counts all.
    pub missing: Vec<String>,
    pub missed: u64,
    /// Programs that somebody installed, not those that came along.
    pub programs: Vec<String>,
}

/// Something in a folder of a backup.
#[derive(Debug, PartialEq, Serialize)]
pub struct Shown {
    pub name: String,
    pub kind: char,
    /// All that is in it.
    pub size: u64,
    pub modified: i64,
    /// The owner of all of it. "root" if they are several.
    pub owner: String,
}

/// The folder with the backups of one device.
pub struct Vault(pub PathBuf);

/// The vaults at work. Each takes one backup or clean-up at a time, or a clean-up could take away what a backup counts on.
static BUSY: Mutex<Vec<PathBuf>> = Mutex::new(Vec::new());

struct Busy(PathBuf);

impl Drop for Busy {
    fn drop(&mut self) {
        BUSY.lock().unwrap().retain(|p| *p != self.0);
    }
}
type Items = Arc<Vec<Item>>;
/// The list you looked at last.
static OPEN: Mutex<Option<(PathBuf, Items)>> = Mutex::new(None);

fn damaged(what: &str) -> SshError {
    SshError::other(format!("This backup is damaged: {what}"))
}

impl Vault {
    /// `id` is the app's own name for the device.
    pub fn new(plan: &Plan, own: &Path, id: &str) -> Self {
        let id: String = id.chars().map(|c| if c.is_ascii_alphanumeric() || "-_.".contains(c) { c } else { '_' }).collect();
        Vault(match &plan.to {
            Some(to) => to.join("Pi Remote Backups").join(id.trim_start_matches('.')),
            None => own.join("backups").join(id.trim_start_matches('.')),
        })
    }

    fn busy(&self) -> Result<Busy, SshError> {
        let mut all = BUSY.lock().unwrap();
        if all.contains(&self.0) {
            return Err(SshError::other("A backup of this device is still running"));
        }
        all.push(self.0.clone());
        Ok(Busy(self.0.clone()))
    }

    fn make(&self) -> std::io::Result<()> {
        for dir in [&self.0, &self.0.join("runs"), &self.0.join("files")] {
            fs::create_dir_all(dir)?;
            // Keys and passwords of the device are in here.
            set_mode(dir, 0o700);
        }
        Ok(())
    }

    fn run_file(&self, at: u64, end: &str) -> PathBuf {
        self.0.join("runs").join(format!("{at}.{end}"))
    }

    fn content(&self, hash: &str) -> PathBuf {
        let (a, b) = hash.split_at(2.min(hash.len()));
        self.0.join("files").join(a).join(b)
    }

    /// All backups, the newest first.
    pub fn runs(&self) -> Result<Vec<Run>, SshError> {
        let dir = match fs::read_dir(self.0.join("runs")) {
            Ok(dir) => dir,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(vec![]),
            Err(e) => return Err(on_this_computer(e)),
        };
        let mut all = Vec::new();
        for path in dir.flatten().map(|e| e.path()).filter(|p| p.extension().is_some_and(|e| e == "json")) {
            // One that can't be read must not hide the others.
            all.extend(fs::read(&path).ok().and_then(|text| serde_json::from_slice::<Run>(&text).ok()));
        }
        all.sort_by_key(|r| std::cmp::Reverse(r.at));
        Ok(all)
    }

    fn read_items(&self, at: u64) -> Result<Vec<Item>, SshError> {
        let file = File::open(self.run_file(at, "files")).map_err(|_| damaged("its list of files is gone"))?;
        serde_json::from_reader(BufReader::new(GzDecoder::new(BufReader::new(file)))).map_err(|_| damaged("its list of files can't be read"))
    }

    fn items(&self, at: u64) -> Result<Items, SshError> {
        let file = self.run_file(at, "files");
        if let Some((_, items)) = OPEN.lock().unwrap().as_ref().filter(|(f, _)| *f == file) {
            return Ok(Arc::clone(items));
        }
        let items = Arc::new(self.read_items(at)?);
        *OPEN.lock().unwrap() = Some((file, Arc::clone(&items)));
        Ok(items)
    }

    /// The list goes first. Only with the short file next to it does the backup count.
    fn write_run(&self, run: &Run, items: &[Item]) -> std::io::Result<()> {
        let write = |end: &str, work: &dyn Fn(&mut dyn Write) -> std::io::Result<()>| {
            let part = self.run_file(run.at, "part");
            let mut file = private(&part)?;
            work(&mut file)?;
            file.sync_all()?;
            fs::rename(&part, self.run_file(run.at, end))
        };
        write("files", &|to| {
            let mut to = BufWriter::new(GzEncoder::new(to, Compression::fast()));
            serde_json::to_writer(&mut to, items)?;
            to.into_inner().map_err(|e| e.into_error())?.finish()?;
            Ok(())
        })?;
        write("json", &|to| Ok(serde_json::to_writer(to, run)?))
    }

    /// Keeps a content and returns its name.
    fn keep(&self, from: &mut impl Read) -> std::io::Result<(String, u64)> {
        let part = self.0.join("files/part");
        let mut hash = Sha256::new();
        let mut buffer = vec![0u8; 128 * 1024];
        let mut size = 0u64;
        let mut file = GzEncoder::new(BufWriter::new(private(&part)?), Compression::fast());
        loop {
            let n = from.read(&mut buffer)?;
            if n == 0 {
                break;
            }
            hash.update(&buffer[..n]);
            file.write_all(&buffer[..n])?;
            size += n as u64;
        }
        file.finish()?.flush()?;
        let name: String = hash.finalize().iter().map(|b| format!("{b:02x}")).collect();
        let place = self.content(&name);
        if place.exists() {
            fs::remove_file(&part)?;
        } else {
            fs::create_dir_all(place.parent().unwrap())?;
            fs::rename(&part, &place)?;
        }
        Ok((name, size))
    }

    /// Writes a content out again and makes sure that it is still the same.
    fn give(&self, item: &Item, to: &mut dyn Write) -> Result<(), SshError> {
        let name = item.hash.as_deref().ok_or_else(|| damaged(&format!("{} is not in it", item.path)))?;
        let file = File::open(self.content(name)).map_err(|_| damaged(&format!("the content of {} is gone", item.path)))?;
        let mut from = GzDecoder::new(BufReader::new(file));
        let mut hash = Sha256::new();
        let mut buffer = vec![0u8; 128 * 1024];
        loop {
            let n = from.read(&mut buffer).map_err(|_| damaged(&format!("the content of {} can't be read", item.path)))?;
            if n == 0 {
                break;
            }
            hash.update(&buffer[..n]);
            to.write_all(&buffer[..n]).map_err(on_this_computer)?;
        }
        if hash.finalize().iter().map(|b| format!("{b:02x}")).collect::<String>() != name {
            return Err(damaged(&format!("the content of {} has changed", item.path)));
        }
        Ok(())
    }

    /// What lies in a folder of a backup. "/" also shows the folders on the way to what was saved.
    pub fn folder(&self, at: u64, path: &str) -> Result<Vec<Shown>, SshError> {
        let start = if path == "/" { "/".to_string() } else { format!("{path}/") };
        let mut all: BTreeMap<&str, Shown> = BTreeMap::new();
        let items = self.items(at)?;
        for item in items.iter() {
            let Some((name, deeper)) = item.path.strip_prefix(&start).filter(|p| !p.is_empty()).map(|p| p.split_once('/').map_or((p, false), |(n, _)| (n, true))) else { continue };
            let one = all.entry(name).or_insert_with(|| Shown { name: name.into(), kind: 'd', size: 0, modified: 0, owner: item.owner.clone() });
            if !deeper {
                (one.kind, one.modified) = (item.kind, item.modified);
            }
            if one.owner != item.owner {
                one.owner = "root".into();
            }
            one.size += if item.kind == 'f' { item.size } else { 0 };
        }
        Ok(all.into_values().collect())
    }

    /// An item and all in it. Folders come before what they hold.
    fn within<'a>(items: &'a [Item], path: &str) -> Vec<&'a Item> {
        let mut all: Vec<&Item> = items.iter().filter(|i| i.path.strip_prefix(path).is_some_and(|rest| rest.is_empty() || rest.starts_with('/'))).collect();
        all.sort_by(|a, b| a.path.cmp(&b.path));
        all
    }

    /// Puts items of a backup into a folder on this computer. Never replaces anything.
    pub fn save_here(&self, at: u64, paths: &[String], to: &Path) -> Result<Downloaded, SshError> {
        let items = self.items(at)?;
        let landing = Landing::new(to, at as u32).map_err(on_this_computer)?;
        let (mut left_out, mut found) = (Vec::new(), Vec::new());
        for path in paths {
            let name = path.rsplit('/').next().unwrap_or_default();
            check_name(name)?;
            if !can_keep(name) {
                left_out.push(path.clone());
                continue;
            }
            let top = landing.0.join(name);
            if fs::symlink_metadata(&top).is_ok() {
                left_out.push(name.to_string());
                continue;
            }
            let mut folders = Vec::new();
            for item in Self::within(&items, path) {
                if !can_keep(&item.path[path.len()..]) {
                    left_out.push(item.path.clone());
                    continue;
                }
                let place = PathBuf::from(format!("{}{}", top.display(), &item.path[path.len()..]));
                // Folders on the way to what was saved are not in the list themselves.
                if let Some(parent) = place.parent() {
                    fs::create_dir_all(parent).map_err(on_this_computer)?;
                }
                let there = fs::symlink_metadata(&place);
                if there.as_ref().is_ok_and(|t| !(t.is_dir() && item.kind == 'd')) {
                    left_out.push(item.path.clone()); // differs from another one only in capital letters
                    continue;
                }
                match (item.kind, &item.link) {
                    ('d', _) => {
                        fs::create_dir_all(&place).map_err(on_this_computer)?;
                        folders.push((place, item));
                        continue;
                    }
                    #[cfg(unix)]
                    ('l', Some(link)) => std::os::unix::fs::symlink(link, &place).map_err(on_this_computer)?,
                    // Windows only lets administrators make links.
                    #[cfg(not(unix))]
                    ('l', _) => left_out.push(item.path.clone()),
                    _ if item.hash.is_none() => left_out.push(item.path.clone()), // it could not be read back then
                    _ => {
                        let mut file = private(&place).map_err(on_this_computer)?;
                        self.give(item, &mut file)?;
                        let _ = file.set_modified(time(item.modified));
                        set_mode(&place, item.mode & 0o777 | 0o600);
                    }
                }
            }
            for (place, item) in folders.iter().rev() {
                set_mode(place, item.mode & 0o777 | 0o700);
                let _ = File::open(place).and_then(|f| f.set_modified(time(item.modified)));
            }
            if fs::symlink_metadata(&top).is_ok() {
                found.push(name.to_string());
            } else if left_out.is_empty() {
                return Err(SshError::missing("This is not in the backup"));
            }
        }
        let mut done = Vec::new();
        for name in found {
            let from = landing.0.join(&name);
            let is_folder = fs::symlink_metadata(&from).is_ok_and(|m| m.is_dir());
            let mut n = 1;
            done.push(loop {
                let place = to.join(numbered(&name, is_folder, n));
                match rename_new(&from, &place) {
                    Ok(()) => break place,
                    Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists && n < 10_000 => n += 1,
                    Err(e) => return Err(on_this_computer(e)),
                }
            });
        }
        Ok(Downloaded { paths: done, left_out })
    }

    /// Takes a backup away, and all content that no other one needs.
    pub fn delete(&self, at: u64) -> Result<(), SshError> {
        let _busy = self.busy()?;
        fs::remove_file(self.run_file(at, "json")).map_err(on_this_computer)?;
        let _ = fs::remove_file(self.run_file(at, "files"));
        self.clean_up()
    }

    /// Keeps all of the last day, then the last one of each day and of each week.
    fn thin_out(&self, plan: &Plan) -> Result<(), SshError> {
        let runs = self.runs()?;
        let keep = worth_keeping(&runs.iter().map(|r| r.at).collect::<Vec<_>>(), plan.days, plan.weeks);
        let old: Vec<u64> = runs.iter().map(|r| r.at).filter(|at| !keep.contains(at)).collect();
        if old.is_empty() {
            return Ok(());
        }
        for at in old {
            fs::remove_file(self.run_file(at, "json")).map_err(on_this_computer)?;
            let _ = fs::remove_file(self.run_file(at, "files"));
        }
        self.clean_up()
    }

    /// Deletes content that no backup needs. If one list can't be read, nobody knows what it needs, so all stays.
    fn clean_up(&self) -> Result<(), SshError> {
        let mut needed = HashSet::new();
        for path in fs::read_dir(self.0.join("runs")).map_err(on_this_computer)?.flatten().map(|e| e.path()) {
            if let Some(at) = path.file_stem().and_then(|s| s.to_str()).and_then(|s| s.parse().ok()).filter(|_| path.extension().is_some_and(|e| e == "json")) {
                needed.extend(self.read_items(at)?.into_iter().filter_map(|i| i.hash));
            }
        }
        for dir in fs::read_dir(self.0.join("files")).map_err(on_this_computer)?.flatten().filter(|d| d.path().is_dir()) {
            let start = dir.file_name().to_string_lossy().into_owned();
            for file in fs::read_dir(dir.path()).map_err(on_this_computer)?.flatten() {
                let name = format!("{start}{}", file.file_name().to_string_lossy());
                // Only what this app put there itself.
                if name.len() == 64 && name.bytes().all(|b| b.is_ascii_hexdigit()) && !needed.contains(&name) {
                    let _ = fs::remove_file(file.path());
                }
            }
        }
        Ok(())
    }

    /// How much space all backups take on this computer.
    pub fn size(&self) -> u64 {
        fn of(dir: &Path) -> u64 {
            fs::read_dir(dir).into_iter().flatten().flatten().map(|e| match e.metadata() {
                Ok(m) if m.is_dir() => of(&e.path()),
                Ok(m) => m.len(),
                Err(_) => 0,
            }).sum()
        }
        of(&self.0)
    }
}

fn private(path: &Path) -> std::io::Result<File> {
    private_file().write(true).create(true).truncate(true).open(path)
}

fn time(nanos: i64) -> SystemTime {
    SystemTime::UNIX_EPOCH + Duration::from_nanos(nanos.max(0) as u64)
}

const DAY: u64 = 86_400_000;

/// `all` begins with the newest. That one always stays.
fn worth_keeping(all: &[u64], days: u32, weeks: u32) -> HashSet<u64> {
    let Some(newest) = all.first() else { return HashSet::new() };
    let mut keep: HashSet<u64> = all.iter().copied().filter(|at| newest - at < DAY).collect();
    for (length, count) in [(DAY, days), (7 * DAY, weeks)] {
        let mut seen = HashSet::new();
        for at in all {
            if seen.len() < count as usize && seen.insert(at / length) {
                keep.insert(*at);
            }
        }
    }
    keep
}

/// The arguments of find: where to look, what to skip and what to print.
fn find_args(plan: &Plan) -> Result<Vec<String>, SshError> {
    let mut folders: Vec<String> = plan.folders.iter().map(|f| if f.len() > 1 { f.trim_end_matches('/').into() } else { f.clone() }).collect();
    folders.iter().chain(&plan.leave_out).try_for_each(|p| check_path(p))?;
    folders.sort();
    folders.dedup();
    if folders.is_empty() {
        return Err(SshError::other("Choose at least one folder to back up"));
    }
    let inside = |f: &String| folders.iter().any(|o| o != f && f.starts_with(&format!("{}/", o.trim_end_matches('/'))));
    let mut args: Vec<String> = folders.iter().filter(|f| !inside(f)).cloned().collect();
    args.extend(["-xdev", "("].map(String::from));
    // A star or a bracket in a name must not stand for others.
    let plain = |p: &String| p.trim_end_matches('/').chars().flat_map(|c| "\\*?[".contains(c).then_some('\\').into_iter().chain([c])).collect::<String>();
    for (n, skip) in NEVER.map(String::from).into_iter().chain(plan.leave_out.iter().map(plain)).enumerate() {
        if n > 0 {
            args.push("-o".into());
        }
        args.extend(["-path".into(), skip]);
    }
    const TELL: &str = "\\t%m\\t%u\\t%g\\t%s\\t%T@\\t%C@\\t%p\\0%l\\0";
    let closed = format!("!{TELL}");
    let open = format!("%y{TELL}");
    let rest = [
        ")", "-prune", "-o", "-type", "d", "!", "(", "-readable", "-executable", ")", "-printf", &closed, "-prune", "-o", "-type", "f", "!", "-readable", "-printf", &closed, "-o", "(",
        "-type", "f", "-o", "-type", "d", "-o", "-type", "l", ")", "-printf", &open,
    ];
    args.extend(rest.map(String::from));
    Ok(args)
}

/// "1700000000.1234567890" as find prints it, in nanoseconds.
fn nanos(text: &str) -> Option<i64> {
    let (whole, part) = text.split_once('.').unwrap_or((text, ""));
    let part: String = part.chars().chain(std::iter::repeat('0')).take(9).collect();
    whole.parse::<i64>().ok()?.checked_mul(1_000_000_000)?.checked_add(part.parse().ok()?)
}

/// The items, and the paths that were closed to this user or have names that are no text.
fn read_list(out: &[u8]) -> (Vec<Item>, Vec<String>) {
    let (mut items, mut closed) = (Vec::new(), Vec::new());
    let mut parts = out.split(|b| *b == 0);
    while let (Some(facts), Some(link)) = (parts.next(), parts.next()) {
        let (Ok(facts), Ok(link)) = (std::str::from_utf8(facts), std::str::from_utf8(link)) else {
            closed.push(String::from_utf8_lossy(facts).splitn(8, '\t').last().unwrap_or_default().to_string());
            continue;
        };
        let all: Vec<&str> = facts.splitn(8, '\t').collect();
        let [kind, mode, owner, group, size, modified, changed, path] = all[..] else { continue };
        if kind == "!" {
            closed.push(path.into());
            continue;
        }
        let kind = kind.chars().next().unwrap_or('f');
        items.push(Item {
            path: path.into(), kind, mode: u32::from_str_radix(mode, 8).unwrap_or(0o600), owner: owner.into(), group: group.into(),
            size: size.parse().unwrap_or(0), modified: nanos(modified).unwrap_or(0), changed: nanos(changed).unwrap_or(0),
            link: (kind == 'l').then(|| link.into()), hash: None,
        });
    }
    (items, closed)
}

impl Ssh {
    /// Makes a new backup. `progress` gets zeros until it is clear how much there is to fetch.
    pub fn back_up(&self, device: &Device, job: &Job, vault: &Vault, plan: &Plan, progress: impl Fn(u64, u64)) -> Result<Run, SshError> {
        let _busy = vault.busy()?;
        let (at, start) = (now_ms(), Instant::now());
        progress(0, 0);
        vault.make().map_err(on_this_computer)?;
        let device = &self.settle_access(device)?;
        let args = find_args(plan)?;
        let list = self.file_script(device, &format!("{GENTLY}{LIST}"), &args.iter().map(String::as_str).collect::<Vec<_>>(), b"")?;
        job.check()?;
        let (mut items, mut missing) = read_list(&list);
        if items.is_empty() {
            return Err(SshError::other("There is nothing to back up in these folders, or you may not read it"));
        }
        let programs = self.file_script(device, PROGRAMS, &[], b"")?;
        let programs = String::from_utf8_lossy(&programs).lines().map(String::from).collect();
        job.check()?;

        // What looks the same as last time is the same. Its content is here already.
        let last = vault.runs()?.first().and_then(|r| vault.read_items(r.at).ok()).unwrap_or_default();
        let last: HashMap<&str, &Item> = last.iter().map(|i| (i.path.as_str(), i)).collect();
        for item in items.iter_mut().filter(|i| i.kind == 'f') {
            let same = last.get(item.path.as_str()).filter(|o| o.kind == 'f' && (o.size, o.modified, o.changed) == (item.size, item.modified, item.changed));
            item.hash = same.and_then(|o| o.hash.clone()).filter(|h| vault.content(h).exists());
        }
        let wanted: Vec<usize> = (0..items.len()).filter(|n| items[*n].kind == 'f' && items[*n].hash.is_none()).collect();
        let (mut fresh, mut fresh_bytes) = (0, 0);
        if !wanted.is_empty() {
            (fresh, fresh_bytes) = self.fetch(device, job, vault, &mut items, &wanted, &progress)?;
        }
        job.check()?;
        missing.extend(items.iter().filter(|i| i.kind == 'f' && i.hash.is_none()).map(|i| i.path.clone()));
        // Without its content a file is of no use in the list.
        items.retain(|i| i.kind != 'f' || i.hash.is_some());
        let files: Vec<&Item> = items.iter().filter(|i| i.kind == 'f').collect();
        let run = Run {
            at, took: start.elapsed().as_millis() as u64, whole: device.run_as.as_ref().is_some_and(|r| r.user == "root"),
            files: files.len() as u64, bytes: files.iter().map(|i| i.size).sum(), fresh, fresh_bytes,
            missed: missing.len() as u64, missing: missing.into_iter().take(200).collect(), programs,
        };
        vault.write_run(&run, &items).map_err(on_this_computer)?;
        // The backup is there. If old ones can't go now, they can next time.
        let _ = vault.thin_out(plan);
        Ok(run)
    }

    fn fetch(&self, device: &Device, job: &Job, vault: &Vault, items: &mut [Item], wanted: &[usize], progress: &impl Fn(u64, u64)) -> Result<(u64, u64), SshError> {
        let total: u64 = wanted.iter().map(|n| items[*n].size).sum();
        progress(0, total);
        let names: Vec<u8> = wanted.iter().flat_map(|n| [b".", items[*n].path.as_bytes(), b"\0"].concat()).collect();
        let places: HashMap<String, usize> = wanted.iter().map(|n| (items[*n].path.trim_start_matches('/').to_string(), *n)).collect();
        let line = Self::script_line(device, &format!("{DENY}{GENTLY}{SEND}"), &[]);
        let (send, start) = if total <= SMALL {
            self.start(device, &line, true)?
        } else {
            let mut command = self.own_connection(device, &[]);
            command.arg(line).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
            (command.spawn().map_err(|e| SshError::other(format!("Can't start the backup: {e}")))?, Vec::new())
        };
        let sender = job.add(send);
        let (from, mut says, mut input) = job.with(sender, |c| (c.stdout.take().unwrap(), c.stderr.take().unwrap(), c.stdin.take().unwrap()));
        if job.check().is_err() {
            job.stop();
        }
        std::thread::scope(|scope| {
            // In a thread of its own, or both sides could wait for each other.
            scope.spawn(move || drop(input.write_all(&[start, Self::input_start(device), names].concat())));
            let says = scope.spawn(move || read_all(&mut says));
            let (mut count, mut bytes, mut told) = (0u64, 0u64, Instant::now());
            let read = || -> std::io::Result<()> {
                let mut all = tar::Archive::new(BufReader::with_capacity(128 * 1024, from));
                for entry in all.entries()? {
                    let mut entry = entry?;
                    let path = String::from_utf8_lossy(&entry.path_bytes()).trim_start_matches("./").to_string();
                    let Some(n) = places.get(&path) else { continue };
                    // Links to a file that came before have no content of their own.
                    if let (tar::EntryType::Link, Some(to)) = (entry.header().entry_type(), entry.link_name_bytes()) {
                        let to = String::from_utf8_lossy(&to).trim_start_matches("./").to_string();
                        items[*n].hash = places.get(&to).and_then(|o| items[*o].hash.clone());
                        continue;
                    }
                    let before = bytes;
                    let mut from = Told { from: &mut entry, on: |n: u64| {
                        bytes += n;
                        if told.elapsed() > Duration::from_millis(80) {
                            progress(bytes.min(total), total);
                            told = Instant::now();
                        }
                    } };
                    let (hash, size) = vault.keep(&mut from)?;
                    debug_assert_eq!(bytes - before, size);
                    (items[*n].hash, items[*n].size) = (Some(hash), size);
                    count += 1;
                }
                Ok(())
            };
            let result = read();
            if result.is_err() {
                // Nobody reads on, so the device could wait for ever.
                job.with(sender, |c| drop(c.kill()));
            }
            let sent = job.wait(sender)?;
            let says = says.join().unwrap_or_default();
            job.check()?;
            match (sent.code(), &result) {
                (_, Err(e)) if e.kind() == std::io::ErrorKind::StorageFull => return Err(on_this_computer(std::io::ErrorKind::StorageFull.into())),
                (Some(0), Ok(())) => {}
                (code, _) if device.run_as.is_some() && sudo_error(code, &says).is_some() => return Err(sudo_error(code, &says).unwrap()),
                (Some(255), _) => return Err(SshError::from_stderr(&says)),
                (_, Err(e)) => return Err(SshError::new(ErrorKind::Dropped, format!("The backup broke off: {e}"))),
                (Some(code), _) => return Err(error_for(code, &says).unwrap_or_else(|| SshError::other(says))),
                (None, _) => return Err(SshError::from_stderr(&says)),
            }
            progress(total, total);
            Ok((count, bytes))
        })
    }

    /// Puts one item of a backup back where it was. What is there now goes to the Trash. If that is on another disk,
    /// it stays next to the new one, and its new name comes back.
    pub fn put_back_from(&self, device: &Device, job: &Job, vault: &Vault, at: u64, path: &str, progress: impl Fn(u64, u64)) -> Result<Option<String>, SshError> {
        check_path(path)?;
        let (folder, name) = path.rsplit_once('/').filter(|(_, name)| !name.is_empty()).ok_or_else(|| SshError::other("Choose a file or a folder"))?;
        check_name(name)?;
        let folder = if folder.is_empty() { "/" } else { folder };
        // The device can't do without these, not even for a moment.
        if folder == "/" || folder == "/home" {
            return Err(SshError::other(format!("{} can only come back in parts. Open it and choose what you need.", full_path(folder, name))));
        }
        let all = vault.items(at)?;
        let items: Vec<&Item> = Vault::within(&all, path);
        if items.is_empty() {
            return Err(SshError::missing("This is not in the backup"));
        }
        let total = items.iter().map(|i| 1024 + if i.kind == 'f' { i.size } else { 0 }).sum();
        progress(0, 0);
        let device = &self.settle_access(device)?;
        let goal = Goal { folder, create: true, replace: false, swap: true, owners: device.run_as.as_ref().is_some_and(|r| r.user == "root") };
        let names = self.place(device, job, &[name.to_string()], &goal, total, &progress, |to| {
            let gone = |_| SshError::new(ErrorKind::Dropped, "The device stopped taking files");
            let mut pack = tar::Builder::new(to);
            for item in &items {
                let inner = format!("./{name}{}", &item.path[path.len()..]);
                let mut head = tar::Header::new_gnu();
                head.set_mode(item.mode);
                head.set_mtime((item.modified / 1_000_000_000).max(0) as u64);
                // The device looks the names up. These numbers are for names it doesn't know.
                head.set_uid(0);
                head.set_gid(0);
                head.set_username(&item.owner).and_then(|()| head.set_groupname(&item.group)).map_err(gone)?;
                head.set_size(0);
                match (item.kind, &item.link) {
                    ('d', _) => {
                        head.set_entry_type(tar::EntryType::Directory);
                        pack.append_data(&mut head, format!("{inner}/"), std::io::empty()).map_err(gone)?;
                    }
                    ('l', Some(link)) => {
                        head.set_entry_type(tar::EntryType::Symlink);
                        pack.append_link(&mut head, inner, link).map_err(gone)?;
                    }
                    _ => {
                        // Read it once before, so that nothing damaged ever gets to the device.
                        vault.give(item, &mut std::io::sink())?;
                        head.set_entry_type(tar::EntryType::Regular);
                        head.set_size(item.size);
                        let file = File::open(vault.content(item.hash.as_deref().unwrap_or_default())).map_err(on_this_computer)?;
                        pack.append_data(&mut head, inner, GzDecoder::new(BufReader::new(file))).map_err(gone)?;
                    }
                }
            }
            pack.finish().map_err(gone)
        })?;
        Ok(names.into_iter().nth(1))
    }
}

struct Told<R, F> {
    from: R,
    on: F,
}

impl<R: Read, F: FnMut(u64)> Read for Told<R, F> {
    fn read(&mut self, to: &mut [u8]) -> std::io::Result<usize> {
        let n = self.from.read(to)?;
        (self.on)(n as u64);
        Ok(n)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_days_and_weeks() {
        // One backup every twelve hours for 60 days.
        let now = 20_000 * DAY + 3 * DAY / 4;
        let all: Vec<u64> = (0..120).map(|n| now - n * DAY / 2).collect();
        let keep = worth_keeping(&all, 7, 4);
        assert!(keep.contains(&now) && keep.contains(&(now - DAY / 2)), "all of the last day");
        assert!(keep.contains(&(now - 6 * DAY)) && !keep.contains(&(now - 6 * DAY - DAY / 2)), "one for each day");
        let oldest = now - keep.iter().min().unwrap();
        assert!((14 * DAY..28 * DAY).contains(&oldest), "the last one of four weeks");
        assert!(keep.len() <= 12);
        assert_eq!(worth_keeping(&[5], 0, 0), HashSet::from([5]), "the newest always stays");
    }

    #[test]
    fn reads_what_find_prints() {
        let out = b"f\t644\tpi\tpi\t12\t1700000000.5000000000\t1700000001.0000000000\t/home/pi/a\tb\nc\0\0l\t777\tpi\tpi\t4\t1.0\t1.0\t/home/pi/l\0a b\0!\t700\troot\troot\t0\t1.0\t1.0\t/root\0\0f\t644\tpi\tpi\t1\t1.0\t1.0\t/home/\xff\0\0";
        let (items, closed) = read_list(out);
        assert_eq!((items[0].path.as_str(), items[0].size, items[0].modified), ("/home/pi/a\tb\nc", 12, 1_700_000_000_500_000_000));
        assert_eq!(items[1].link.as_deref(), Some("a b"));
        assert_eq!((items.len(), closed.len(), closed[0].as_str()), (2, 2, "/root"));
    }

    #[test]
    fn looks_in_no_folder_twice() {
        let plan = Plan { folders: ["/home/pi", "/home", "/homes", "/etc/"].map(String::from).into(), leave_out: vec!["/home/pi/a*".into()], ..Plan::default() };
        let args = find_args(&plan).unwrap();
        assert_eq!(args[..4], ["/etc", "/home", "/homes", "-xdev"]);
        assert!(args.contains(&"/home/pi/a\\*".to_string()));
        assert!(find_args(&Plan { folders: vec!["home".into()], ..plan }).is_err());
    }
}
