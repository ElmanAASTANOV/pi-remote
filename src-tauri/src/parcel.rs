//! Looks at files on this computer that shall become a service, before anything is sent: what can start it, and what of it
//! will not run on the device.

use crate::ssh::SshError;
use serde::Serialize;
use serde_json::Value;
use std::fs::{self, File};
use std::io::Read;
use std::path::{Path, PathBuf};

/// More files to start from than this help nobody.
const MOST_ENTRIES: usize = 200;

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Runner {
    Node,
    Program,
}

/// A file that could start the service.
#[derive(Debug, Serialize)]
pub struct Entry {
    /// Seen from the folder of the service.
    pub path: String,
    pub runner: Runner,
    /// Why the device can't run it.
    pub problem: Option<String>,
}

#[derive(Debug, Default, Serialize)]
pub struct Parcel {
    /// What to upload. Of a single folder, the things inside it.
    pub paths: Vec<PathBuf>,
    /// A name for the service, from package.json, the folder or the program.
    pub name: String,
    pub files: u64,
    pub size: u64,
    /// The best one first.
    pub entries: Vec<Entry>,
    pub warnings: Vec<String>,
}

#[derive(Debug, PartialEq)]
enum Kind {
    /// 32 or 64 bit, the processor, and for ARM the oldest generation it runs on, if it says.
    Linux { bits: u8, machine: u16, arm: Option<u8> },
    Mac,
    Windows,
    Script,
    Other,
}

const ARM: u16 = 40;
const ARM64: u16 = 183;
/// Intel and AMD, 32-bit and 64-bit. A 64-bit system there runs both.
const X86: u16 = 3;
const X86_64: u16 = 62;

fn kind(bytes: &[u8]) -> Kind {
    match bytes {
        [0x7f, b'E', b'L', b'F', class, 1, ..] if bytes.len() >= 20 => {
            let machine = u16::from_le_bytes([bytes[18], bytes[19]]);
            Kind::Linux { bits: if *class == 2 { 64 } else { 32 }, machine, arm: None }
        }
        // One processor, or several in one file. Java classes start like the latter, but then comes a high version number.
        [0xcf | 0xce, 0xfa, 0xed, 0xfe, ..] => Kind::Mac,
        [0xca, 0xfe, 0xba, 0xbe, 0, 0, 0, n, ..] if *n < 20 => Kind::Mac,
        [b'M', b'Z', ..] => Kind::Windows,
        [b'#', b'!', ..] => Kind::Script,
        _ => Kind::Other,
    }
}

/// The ARM generation a 32-bit program was built for, from the notes its linker left. None if there are none.
fn arm_generation(bytes: &[u8]) -> Option<u8> {
    let word = |at: usize| Some(u32::from_le_bytes(bytes.get(at..at + 4)?.try_into().ok()?) as usize);
    let half = |at: usize| Some(u16::from_le_bytes(bytes.get(at..at + 2)?.try_into().ok()?) as usize);
    let (table, size, count) = (word(32)?, half(46)?, half(48)?);
    let header = (0..count).map(|i| table + i * size).find(|at| word(at + 4) == Some(0x7000_0003))?;
    let start = word(header + 16)?;
    let notes = bytes.get(start..start.checked_add(word(header + 20)?)?)?;
    // 'A', length, "aeabi", 0, the tag for the whole file, length, and then pairs of tag and value.
    let mut at = notes.strip_prefix(b"A")?.get(4..)?.strip_prefix(b"aeabi\0\x01")?.get(4..)?.iter();
    let number = |at: &mut std::slice::Iter<u8>| {
        let (mut value, mut shift) = (0u32, 0);
        loop {
            let byte = *at.next()?;
            value |= u32::from(byte & 0x7f).checked_shl(shift)?;
            shift += 7;
            if byte < 0x80 {
                return Some(value);
            }
        }
    };
    let skip_text = |at: &mut std::slice::Iter<u8>| at.find(|b| **b == 0).map(drop);
    loop {
        match number(&mut at)? {
            6 => {
                return Some(match number(&mut at)? {
                    0..=5 => 5,
                    6 | 7 | 8 | 9 | 11 | 12 => 6,
                    10 | 13 => 7,
                    _ => 8,
                })
            }
            32 => {
                number(&mut at)?;
                skip_text(&mut at)?;
            }
            tag if tag == 4 || tag == 5 || (tag > 32 && tag % 2 == 1) => skip_text(&mut at)?,
            _ => drop(number(&mut at)?),
        }
    }
}

/// Why a device with this processor, as `uname -m` names it, can't run such a file.
fn misfit(kind: &Kind, device: &str) -> Option<String> {
    let target = match device {
        "aarch64" => "64-bit ARM Linux (aarch64)",
        "x86_64" => "64-bit Intel and AMD Linux (x86_64)",
        "armv6l" => "ARMv6 Linux (arm-unknown-linux-gnueabihf or -musleabihf)",
        _ => "32-bit ARM Linux (armv7)",
    };
    let what = match kind {
        Kind::Mac => said!("said.programForMac").to_string(),
        Kind::Windows => said!("said.programForWindows").into(),
        Kind::Linux { machine: ARM64, .. } if device == "aarch64" => return None,
        Kind::Linux { machine: X86 | X86_64, .. } if device == "x86_64" => return None,
        Kind::Linux { .. } if device == "x86_64" => said!("said.linuxProgramForAnother").into(),
        Kind::Linux { machine: ARM64, .. } => said!("said.programFor64Bit").into(),
        Kind::Linux { machine: ARM, arm: Some(built), .. } => {
            let has = if device == "armv6l" { 6 } else { 8 };
            if *built <= has {
                return None;
            }
            said!("said.programForArmvAnd", built = built)
        }
        Kind::Linux { machine: ARM, .. } => return None,
        Kind::Linux { .. } => said!("said.linuxProgramForAnother").into(),
        Kind::Script | Kind::Other => return None,
    };
    Some(said!("said.buildItFor", what = what, target = target))
}

fn read_kind(path: &Path) -> Kind {
    let mut start = Vec::new();
    let read = File::open(path).and_then(|f| f.take(64).read_to_end(&mut start));
    match (read, kind(&start)) {
        (Ok(_), Kind::Linux { bits: 32, machine: ARM, .. }) => {
            Kind::Linux { bits: 32, machine: ARM, arm: fs::read(path).ok().and_then(|all| arm_generation(&all)) }
        }
        (Ok(_), kind) => kind,
        (Err(_), _) => Kind::Other,
    }
}

struct Walk<'a> {
    device: &'a str,
    parcel: Parcel,
    /// Packages with parts that were compiled for another system.
    foreign: Vec<String>,
}

impl Walk<'_> {
    /// `name` is the path inside the service's folder.
    fn look(&mut self, path: &Path, name: &str, top: bool) -> Result<(), SshError> {
        let cannot = |e: std::io::Error| SshError::other(said!("said.cantReadOn", path = path.display(), why = e));
        let about = if top { fs::metadata(path) } else { fs::symlink_metadata(path) }.map_err(cannot)?;
        if about.is_dir() {
            for entry in fs::read_dir(path).map_err(cannot)? {
                let entry = entry.map_err(cannot)?;
                self.look(&entry.path(), &format!("{name}/{}", entry.file_name().to_string_lossy()), false)?;
            }
            return Ok(());
        }
        self.parcel.files += 1;
        self.parcel.size += about.len();
        if !about.is_file() {
            return Ok(());
        }
        if let Some((_, inside)) = name.rsplit_once("node_modules/") {
            if name.ends_with(".node") && misfit(&read_kind(path), self.device).is_some() {
                let parts: Vec<&str> = inside.split('/').take(if inside.starts_with('@') { 2 } else { 1 }).collect();
                let package = parts.join("/");
                if !self.foreign.contains(&package) {
                    self.foreign.push(package);
                }
            }
            return Ok(());
        }
        if self.parcel.entries.len() >= MOST_ENTRIES || name.split('/').any(|part| part.starts_with('.')) {
            return Ok(());
        }
        let runner = match Path::new(name).extension().and_then(|e| e.to_str()) {
            Some("js" | "mjs" | "cjs") => Runner::Node,
            // Libraries and pieces of a build look like programs too.
            Some("so" | "dylib" | "o" | "a" | "node" | "rlib" | "rmeta" | "dll") => return Ok(()),
            _ => Runner::Program,
        };
        let kind = if runner == Runner::Node { Kind::Script } else { read_kind(path) };
        if kind != Kind::Other {
            self.parcel.entries.push(Entry { path: name.into(), runner, problem: misfit(&kind, self.device) });
        }
        Ok(())
    }
}

/// The file that package.json names as the start.
fn start_of(package: &Value) -> Option<String> {
    let clean = |path: &str| path.trim_start_matches("./").to_string();
    let script = package["scripts"]["start"].as_str().and_then(|s| {
        let mut words = s.split_whitespace();
        (words.next() == Some("node")).then(|| words.find(|w| !w.starts_with('-')))?
    });
    script.or(package["main"].as_str()).map(clean)
}

/// Small letters, digits and dashes, as Stoker wants them.
fn as_name(text: &str) -> String {
    let text = text.rsplit('/').next().unwrap_or(text).to_lowercase();
    let words: Vec<&str> = text.split(|c: char| !c.is_ascii_alphanumeric()).filter(|w| !w.is_empty()).collect();
    words.join("-").chars().take(40).collect::<String>().trim_end_matches('-').to_string()
}

const USUAL: [&str; 6] = ["index", "server", "app", "main", "start", "bundle"];

/// The smaller, the more likely it starts the service.
fn rank(entry: &Entry, start: Option<&str>, is_package: bool) -> (bool, bool, bool, usize, usize) {
    let stem = Path::new(&entry.path).file_stem().and_then(|s| s.to_str()).unwrap_or_default();
    // "main" in package.json may leave out the ending, or name a folder.
    let named = start.is_some_and(|s| [s.to_string(), format!("{s}.js"), format!("{s}/index.js")].contains(&entry.path));
    let usual = USUAL.iter().position(|u| *u == stem).unwrap_or(USUAL.len());
    (!named, entry.problem.is_some(), is_package != (entry.runner == Runner::Node), entry.path.matches('/').count(), usual)
}

/// `device` is what `uname -m` says there.
pub fn look_at(paths: &[PathBuf], device: &str) -> Result<Parcel, SshError> {
    let mut walk = Walk { device, parcel: Parcel::default(), foreign: Vec::new() };
    let folder = match paths {
        [one] if one.is_dir() => Some(one),
        _ => None,
    };
    walk.parcel.paths = match folder {
        Some(folder) => {
            let read = fs::read_dir(folder).map_err(|e| SshError::other(said!("said.cantReadOn2", folder = folder.display(), why = e)))?;
            let mut inside: Vec<PathBuf> = read.flatten().map(|e| e.path()).collect();
            // The history of the source is of no use there, and often larger than the rest.
            inside.retain(|p| !matches!(p.file_name().and_then(|n| n.to_str()), Some(".git" | ".DS_Store")));
            inside.sort();
            inside
        }
        None => paths.to_vec(),
    };
    for path in walk.parcel.paths.clone() {
        let name = path.file_name().and_then(|n| n.to_str()).ok_or_else(|| SshError::other(said!("said.cantUpload", path = path.display())))?;
        walk.look(&path, name, true)?;
    }
    let Walk { mut parcel, foreign, .. } = walk;
    if parcel.files == 0 {
        return Err(SshError::other(said!("said.thereAreNoFiles")));
    }

    let has = |name: &str| parcel.paths.iter().find(|p| p.file_name().is_some_and(|n| n == name));
    let package = has("package.json").and_then(|p| fs::read(p).ok()).and_then(|b| serde_json::from_slice::<Value>(&b).ok());
    let start = package.as_ref().and_then(start_of);
    parcel.entries.sort_by_cached_key(|e| (rank(e, start.as_deref(), package.is_some()), e.path.clone()));
    if let Some(package) = &package {
        let needs = package["dependencies"].as_object().map_or(0, |d| d.len());
        if needs > 0 && has("node_modules").is_none() {
            parcel.warnings.push(said!("said.packageNeedsModules", n = needs));
        }
    }
    if !foreign.is_empty() {
        parcel.warnings.push(said!("said.partsForAnotherSystem", n = foreign.len(), parts = foreign.join(", "), chip = if device == "x86_64" { "Intel/AMD" } else { "ARM" }));
    }
    let stem = |path: &Path| path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    parcel.name = package.as_ref().and_then(|p| p["name"].as_str()).map(as_name).filter(|n| !n.is_empty()).unwrap_or_else(|| {
        let first = parcel.entries.first().map(|e| e.path.trim_end_matches(".js").to_string());
        as_name(&folder.map(|f| stem(f)).or(first).unwrap_or_else(|| stem(&parcel.paths[0])))
    });
    Ok(parcel)
}

/// A website of plain files, before anything is sent.
#[derive(Debug, Default, Serialize)]
pub struct Pages {
    /// What to upload. Of a folder, the things inside it.
    pub paths: Vec<PathBuf>,
    /// A name for its address and its folder.
    pub name: String,
    pub files: u64,
    pub size: u64,
    /// The folder inside the chosen one that holds the finished site, such as dist.
    pub inside: Option<String>,
    /// One page draws all others itself, so every address has to show it.
    pub single: bool,
}

/// Where the usual tools put a site they have built.
const BUILT: [&str; 7] = ["dist", "build", "out", "_site", "www", "public", "docs"];

/// Finds the site in what was chosen. Hidden things stay here, since Flue never shows them and they may hold secrets.
pub fn look_at_site(paths: &[PathBuf]) -> Result<Pages, SshError> {
    let cannot = |path: &Path, e: std::io::Error| SshError::other(said!("said.cantReadOn", path = path.display(), why = e));
    let last = |path: &Path| path.file_name().and_then(|n| n.to_str()).map(String::from);
    let list = |folder: &Path| -> Result<Vec<PathBuf>, SshError> {
        Ok(fs::read_dir(folder).map_err(|e| cannot(folder, e))?.flatten().map(|e| e.path()).collect())
    };
    let folder = match paths {
        [one] if one.is_dir() => Some(one),
        _ => None,
    };
    let mut found = Pages { paths: folder.map_or_else(|| Ok(paths.to_vec()), |f| list(f))?, ..Pages::default() };
    let has = |paths: &[PathBuf], name: &str| paths.iter().any(|p| p.is_file() && last(p).as_deref() == Some(name));
    let source = has(&found.paths, "package.json");
    if let Some(folder) = folder.filter(|_| source || !has(&found.paths, "index.html")) {
        found.inside = BUILT.iter().find(|b| (!source || **b != "public") && folder.join(b).join("index.html").is_file()).map(|b| b.to_string());
        if let Some(inside) = &found.inside {
            found.paths = list(&folder.join(inside))?;
        } else if source {
            return Err(SshError::other(said!("said.sourceSiteBuildOn")));
        }
    }
    if !has(&found.paths, "index.html") {
        return Err(SshError::other(said!("said.thereNoIndexHtmlIn")));
    }
    found.paths.retain(|p| last(p).is_some_and(|n| (!n.starts_with('.') || n == ".well-known") && n != "node_modules"));
    found.paths.sort();

    let (mut pages, mut scripts) = (0, 0);
    let mut open = found.paths.clone();
    while let Some(path) = open.pop() {
        let about = if found.paths.contains(&path) { fs::metadata(&path) } else { fs::symlink_metadata(&path) }.map_err(|e| cannot(&path, e))?;
        if about.is_dir() {
            open.extend(list(&path)?);
            continue;
        }
        found.files += 1;
        found.size += about.len();
        match path.extension().and_then(|e| e.to_str()) {
            Some("html" | "htm") if last(&path).as_deref() != Some("404.html") => pages += 1,
            Some("js" | "mjs") => scripts += 1,
            _ => {}
        }
    }
    let named = folder.and_then(|f| {
        let own = last(f)?;
        // "dist" says nothing about the site, but the folder around it does.
        if BUILT.contains(&own.as_str()) { f.parent().and_then(last) } else { Some(own) }
    });
    found.name = Some(as_name(&named.unwrap_or_default())).filter(|n| !n.is_empty()).unwrap_or_else(|| "website".into());
    // A page that draws all others comes from a project, whose package.json is here or next to the finished folder.
    let project = source || folder.is_some_and(|f| last(f).is_some_and(|n| BUILT.contains(&n.as_str())) && f.with_file_name("package.json").is_file());
    found.single = pages == 1 && scripts > 0 && project;
    Ok(found)
}

/// Shows the system's window to pick files or folders. Only the Mac has one for both. Empty if the user picked none.
#[cfg(not(target_os = "macos"))]
pub fn choose(app: &tauri::AppHandle, folders: bool) -> Vec<PathBuf> {
    use tauri_plugin_dialog::DialogExt;
    let window = app.dialog().file();
    let chosen = if folders { window.blocking_pick_folders() } else { window.blocking_pick_files() };
    chosen.unwrap_or_default().into_iter().filter_map(|f| f.into_path().ok()).collect()
}

/// Shows the Mac's own window to pick files and folders. Must run on the main thread. Empty if the user picked none.
#[cfg(target_os = "macos")]
pub fn choose() -> Vec<PathBuf> {
    use objc2::MainThreadMarker;
    use objc2_app_kit::{NSModalResponseOK, NSOpenPanel};
    let Some(main) = MainThreadMarker::new() else { return Vec::new() };
    let panel = NSOpenPanel::openPanel(main);
    panel.setCanChooseFiles(true);
    panel.setCanChooseDirectories(true);
    panel.setAllowsMultipleSelection(true);
    if panel.runModal() != NSModalResponseOK {
        return Vec::new();
    }
    panel.URLs().iter().filter_map(|url| url.path()).map(|p| PathBuf::from(p.to_string())).collect()
}

/// Shows the system's window to pick one folder.
#[cfg(not(target_os = "macos"))]
pub fn choose_folder(app: &tauri::AppHandle) -> Option<PathBuf> {
    use tauri_plugin_dialog::DialogExt;
    app.dialog().file().blocking_pick_folder()?.into_path().ok()
}

/// Shows the Mac's own window to pick one folder, or to make a new one. It opens where the user saved last.
#[cfg(target_os = "macos")]
pub fn choose_folder(prompt: &str) -> Option<PathBuf> {
    use objc2::MainThreadMarker;
    use objc2_app_kit::{NSModalResponseOK, NSOpenPanel};
    use objc2_foundation::NSString;
    let panel = NSOpenPanel::openPanel(MainThreadMarker::new()?);
    panel.setCanChooseFiles(false);
    panel.setCanChooseDirectories(true);
    panel.setCanCreateDirectories(true);
    panel.setPrompt(Some(&NSString::from_str(prompt)));
    if panel.runModal() != NSModalResponseOK {
        return None;
    }
    panel.URLs().iter().next().and_then(|url| url.path()).map(|p| PathBuf::from(p.to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Folder(PathBuf);
    impl Folder {
        fn new(name: &str) -> Self {
            let dir = std::env::temp_dir().join(format!("pi-remote-parcel-{}-{name}", std::process::id())).join("My App");
            fs::create_dir_all(&dir).unwrap();
            Folder(dir)
        }
        fn with(self, name: &str, bytes: impl AsRef<[u8]>) -> Self {
            let file = self.0.join(name);
            fs::create_dir_all(file.parent().unwrap()).unwrap();
            fs::write(file, bytes).unwrap();
            self
        }
        fn look(&self, device: &str) -> Parcel {
            look_at(&[self.0.clone()], device).unwrap()
        }
    }
    impl Drop for Folder {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(self.0.parent().unwrap());
        }
    }
    const MAC: &[u8] = &[0xcf, 0xfa, 0xed, 0xfe, 0x0c, 0, 0, 1];
    fn linux(class: u8, machine: u16) -> Vec<u8> {
        let mut bytes = vec![0u8; 64];
        bytes[..6].copy_from_slice(&[0x7f, b'E', b'L', b'F', class, 1]);
        bytes[18..20].copy_from_slice(&machine.to_le_bytes());
        bytes
    }

    #[test]
    fn finds_the_start_of_a_node_app() {
        let app = Folder::new("node")
            .with("package.json", r#"{"name":"@me/Water_Plants","scripts":{"start":"node --enable-source-maps ./dist/run.js"},"dependencies":{"express":"5"}}"#)
            .with("index.js", "").with("dist/run.js", "").with("node_modules/express/index.js", "").with(".git/config", "x");
        let found = app.look("armv6l");
        assert_eq!((found.name.as_str(), found.entries[0].path.as_str()), ("water-plants", "dist/run.js"));
        assert_eq!(found.entries.len(), 2, "packages are not places to start");
        assert_eq!((found.files, found.paths.len()), (4, 4), "without .git");
        assert!(found.warnings.is_empty());
    }

    #[test]
    fn finds_the_website_in_what_was_chosen() {
        let site = |f: &Folder| look_at_site(&[f.0.clone()]);
        let plain = Folder::new("plain").with("index.html", "hi").with("about/index.html", "me").with("js/a.js", "").with(".env", "SECRET=1").with(".git/config", "x");
        let found = site(&plain).unwrap();
        assert_eq!((found.name.as_str(), found.files, found.paths.len(), found.single, &found.inside), ("my-app", 3, 3, false, &None), "without hidden files");

        let source = Folder::new("source").with("package.json", "{}").with("index.html", "source").with("public/index.html", "no").with("src/app.js", "");
        assert!(site(&source).unwrap_err().message.contains("said.sourceSiteBuildOn"));
        let built = source.with("dist/index.html", "done").with("dist/assets/a.js", "");
        let found = site(&built).unwrap();
        assert_eq!((found.inside.as_deref(), found.files, found.single), (Some("dist"), 2, true));
        let found = look_at_site(&[built.0.join("dist")]).unwrap();
        assert_eq!((found.name.as_str(), found.single, found.inside), ("my-app", true, None), "the folder around it has the name");

        assert!(site(&Folder::new("nothing").with("readme.txt", "")).unwrap_err().message.contains("said.thereNoIndexHtmlIn"));
        assert_eq!(look_at_site(&[plain.0.join("index.html")]).unwrap().name, "website");
    }

    #[test]
    fn warns_about_packages_that_are_missing_or_made_for_the_mac() {
        let app = Folder::new("missing").with("package.json", r#"{"main":"lib","dependencies":{"a":"1"}}"#).with("lib/index.js", "").with("app.js", "");
        let found = app.look("aarch64");
        assert_eq!(found.entries[0].path, "lib/index.js");
        assert!(found.warnings[0].contains("said.packageNeedsModules"));
        let app = Folder::new("foreign").with("server.js", "").with("node_modules/@img/sharp/build/sharp.node", MAC).with("node_modules/ok/a.node", linux(2, ARM64));
        let found = app.look("aarch64");
        assert!(found.warnings.len() == 1 && found.warnings[0].contains("said.partsForAnotherSystem") && found.warnings[0].contains("=@img/sharp\u{1f}chip=ARM\u{f}"), "{:?}", found.warnings);
    }

    #[test]
    fn tells_programs_that_fit_from_those_that_do_not() {
        let app = Folder::new("programs").with("mac", MAC).with("pi", linux(2, ARM64)).with("pc", linux(2, 62)).with("readme.txt", "hi").with("run.sh", "#!/bin/sh\n");
        let found = app.look("aarch64");
        let problem = |name: &str| found.entries.iter().find(|e| e.path == name).unwrap().problem.clone();
        assert_eq!(found.entries[0].path, "pi");
        assert!(problem("mac").unwrap().contains("said.programForMac") && problem("pc").is_some());
        assert!(problem("pi").is_none() && problem("run.sh").is_none());
        assert_eq!((found.name.as_str(), found.entries.len()), ("my-app", 4));
        assert!(app.look("armv6l").entries.iter().find(|e| e.path == "pi").unwrap().problem.is_some());
        let found = app.look("x86_64");
        let problem = |name: &str| found.entries.iter().find(|e| e.path == name).unwrap().problem.clone();
        assert!(problem("pc").is_none() && problem("pi").unwrap().contains("said.linuxProgramForAnother") && problem("mac").unwrap().contains("x86_64"));
    }

    #[test]
    fn knows_when_a_program_is_too_new_for_the_first_pi() {
        let v7 = Kind::Linux { bits: 32, machine: ARM, arm: Some(7) };
        assert!(misfit(&v7, "armv6l").unwrap().contains("said.programForArmvAnd"));
        assert!(misfit(&v7, "armv7l").is_none() && misfit(&v7, "aarch64").is_none());
        // A real one, which does nothing: rustc --target arm-unknown-linux-musleabihf
        let program = include_bytes!(concat!(env!("CARGO_MANIFEST_DIR"), "/../src-tauri/tests/programs/armv6"));
        assert_eq!(arm_generation(program), Some(6));
        assert_eq!(arm_generation(&program[..200]), None, "a torn file is no reason to crash");
    }
}
