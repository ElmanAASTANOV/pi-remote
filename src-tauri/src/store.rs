//! The Store: which apps there are, getting them, and which ones a device has.
//!
//! The list comes from the repository pi-remote-apps on GitHub, signed with a key that is only for it. This computer or phone
//! downloads an app, so the device needs no internet, and sends it over SSH. What a device has is written nowhere but on the
//! device: one folder for each app. Stoker and Flue are programs of the system and are known by themselves.
//!
//! Every clean-up below spells out the fixed part of a path, so it can only ever hit a folder of the Store.

use crate::devices::Device;
use crate::files::DENY;
use crate::private_write;
use crate::ssh::{ErrorKind, Ssh, SshError, Use};
use crate::stoker::is_older;
use crate::upload::{read_all, Job};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use std::fs;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

pub const ADDRESS: &str = "https://github.com/ElmanAASTANOV/pi-remote-apps/releases/download/store/";
/// Who signs the list. The other half is a secret of that repository, see ./make-key there.
pub const KEY: &str = include_str!("store.pub");

/// More than this is no app of ours.
const MOST_BYTES: u64 = 16 * 1024 * 1024;
const MOST_PICTURE: u64 = 200_000;
/// Up to this many bytes go like a click, as in upload.rs.
const SMALL: usize = 256 * 1024;

// Anybody may ask what is there. The apps are in files that everybody on the device can read.
const THERE: &str = r#"
echo "@machine $(uname -m)"
for f in /usr/local/lib/pi-remote/apps/*/app.json; do [ -f "$f" ] && head -c 60000 -- "$f" && echo; done
p=/usr/local/bin/stoker; [ -x $p ] && echo "@stoker $($p version 2>/dev/null)"
p=/var/lib/stoker/apps/flue/flue; [ -x $p ] && echo "@flue $($p version 2>/dev/null)"
exit 0
"#;

// A connection that breaks ends the input early. Then nothing stays behind. The name comes from here, so that Stop can take
// away a file that arrived just then.
const STAGE: &str = r#"
umask 077
free=$(($(stat -f -c '%a * %S' -- /var/tmp)))
[ "$1" -lt "$free" ] || exit 26
find /var/tmp -maxdepth 1 -name '.pi-remote-app-*' -type f -user "$(id -u)" -mmin +120 -delete 2>/dev/null
n=$2; f=/var/tmp/.pi-remote-app-${n:?}
set -C; : > "$f" || exit; set +C
trap 'rm -f -- "/var/tmp/.pi-remote-app-${n:?}"' EXIT
cat > "$f" || exit
[ "$(wc -c < "$f")" -eq "$1" ] || exit 27
trap - EXIT
"#;
const UNSTAGE: &str = "\nrm -f -- \"/var/tmp/.pi-remote-app-${1:?}\"";

/// A name nobody can guess, for a file on its way.
fn mark() -> Result<String, SshError> {
    let mut some = [0u8; 12];
    getrandom::fill(&mut some).map_err(|e| SshError::other(e.to_string()))?;
    Ok(some.iter().map(|b| format!("{b:02x}")).collect())
}

/// Takes what arrived to a place that only root may change, and looks there if it is what the list names.
pub(crate) const TAKE: &str = r#"
take() {
  cat -- "/var/tmp/.pi-remote-app-${1:?}" > "$3" || return 1
  rm -f -- "/var/tmp/.pi-remote-app-${1:?}"
  [ "$(sha256sum < "$3" | cut -c1-64)" = "$2" ] || { printf '\016said.didNotArriveWhole\017\n' >&2; return 1; }
}
"#;

// What an app of the type "service" needs beside its files: a user of its own, a folder for its data, and a place in Stoker.
// It never runs as a person or as root. $3 is its id, $5 the port it would like, and $6 what to tell Stoker.
const SERVICE: &str = r#"
PATH=$PATH:/usr/sbin:/sbin
S=/usr/local/bin/stoker u=app-$3 D=/var/lib/pi-remote/$3
ask() {
  a=$(printf '%s\n' "$1" | $S call 2>&1)
  case $a in '{"ok"'*) ;; *) printf '%s\n' "$a" | sed 's/.*"message":"\([^"]*\)".*/\1/' >&2; return 1 ;; esac
}
known= user= data= saved=
# Before anything changes: is there a service with this name that is not ours, or a person with the name of the user?
look() {
  [ -x $S ] || { printf '\016said.needsStokerWhichNot\017\n' >&2; return 1; }
  a=$(printf '{"do":"get","name":"%s"}\n' "$3" | $S call 2>&1)
  case $a in
    '{"ok"'*'"dir":"/usr/local/lib/pi-remote/apps/'"$3"'"'*) known=yes ;;
    '{"ok"'*) printf '\016said.youHaveServiceCalled\037name=%s\017\n' "$3" >&2; return 1 ;;
    *'"missing"'*) ;;
    *) printf '\016said.stokerDoesNotAnswer\037says=%s\017\n' "$a" >&2; return 1 ;;
  esac
  uid=$(id -u "$u" 2>/dev/null)
  [ "${uid:-0}" -lt 1000 ] || { printf '\016said.therePersonCalledOn\037name=%s\017\n' "$u" >&2; return 1; }
}
undo() {
  [ -z "$saved" ] || ask "{\"do\":\"remove\",\"name\":\"$3\",\"files\":false}" 2>/dev/null
  [ -z "$user" ] || userdel "$u" 2>/dev/null
  [ -z "$data" ] || rm -rf -- "/var/lib/pi-remote/${3:?}"
}
settle() {
  if [ -z "$uid" ]; then useradd --system --user-group --no-create-home --home-dir "$D" --shell /usr/sbin/nologin "$u" >&2 || return 1; user=yes; fi
  [ -d "$D" ] || data=yes
  mkdir -p "$D" && chown "$u:$u" "$D" && chmod 711 "$D" || return 1
  if [ -n "$known" ]; then
    # Your own settings in the Service Manager stay. Only one that runs has to begin again.
    ask '{"do":"list"}' || return 1
    case $(printf '%s\n' "$a" | sed -n 's/.*"name":"'"$3"'"[^}]*"phase":"\([a-z]*\)".*/\1/p') in
      running | waiting) ask "{\"do\":\"restart\",\"name\":\"$3\"}" || return 1 ;;
    esac
    return 0
  fi
  ask "{\"do\":\"ports\",\"ports\":[$5],\"name\":\"$3\"}" || return 1
  port=$(printf '%s\n' "$a" | sed -n 's/.*"free":\([0-9][0-9]*\).*/\1/p')
  ask "$(printf '%s\n' "$6" | sed 's/"@PORT@"/'"${port:-$5}"'/; s/@OWNER@/'"${SUDO_UID:-0}"'/')" || return 1
  saved=yes
}
"#;

// All of it is unpacked and looked at before it takes the place of the old one, and that comes back if the move fails.
// $4 is the type of the app.
const PUT: &str = r#"
[ "$(id -u)" = 0 ] || { printf '\016said.onlyRootMayAdd\017\n' >&2; exit 1; }
[ "$4" != service ] || look "$@" || exit 1
umask 022
mkdir -p /usr/local/lib/pi-remote/apps && cd /usr/local/lib/pi-remote/apps && t=$(mktemp -d .new-XXXXXX) || exit
n=${t#.new-}
trap 'rm -rf -- "/usr/local/lib/pi-remote/apps/.new-${n:?}"' EXIT
take "$1" "$2" "$t/all" || exit 1
mkdir "$t/app" && tar -xzf "$t/all" --no-same-owner --no-same-permissions -C "$t/app" || exit
[ -z "$(find "$t/app" ! -type f ! -type d)" ] && [ -f "$t/app/app.json" ] && [ -f "$t/app/window/index.html" ] || { printf '\016said.noApp\017\n' >&2; exit 1; }
chown -R root:root "$t/app" && chmod -R u=rwX,go=rX "$t/app" || exit
if [ "$4" != window ]; then
  [ -f "$t/app/program" ] || { printf '\016said.noApp\017\n' >&2; exit 1; }
  chmod 755 "$t/app/program" && "$t/app/program" version >/dev/null 2>&1 || { printf '\016said.itsProgramDoesNot\017\n' >&2; exit 1; }
fi
[ ! -e "$3" ] || mv -T -- "$3" "$t/old" || exit
if mv -T -- "$t/app" "$3"; then
  [ "$4" = service ] || exit 0
  settle "$@" && exit
  undo "$@"
  rm -rf -- "/usr/local/lib/pi-remote/apps/${3:?}"
fi
[ ! -e "$t/old" ] || mv -T -- "$t/old" "$3"
exit 1
"#;

// A service leaves Stoker first, and then its user and its data go. One of the user with the same name stays.
const REMOVE: &str = r#"
PATH=$PATH:/usr/sbin:/sbin
[ "$(id -u)" = 0 ] || { printf '\016said.onlyRootMayRemove\017\n' >&2; exit 1; }
S=/usr/local/bin/stoker D=/var/lib/pi-remote/${1:?}
if [ -x $S ] && [ -e "/etc/stoker/services/$1.toml" ]; then
  a=$(printf '{"do":"get","name":"%s"}\n' "$1" | $S call 2>&1)
  case $a in
    '{"ok"'*'"dir":"/usr/local/lib/pi-remote/apps/'"$1"'"'*)
      a=$(printf '{"do":"remove","name":"%s","files":false}\n' "$1" | $S call 2>&1)
      case $a in '{"ok"'*) ;; *) echo "$a" >&2; exit 1 ;; esac ;;
    '{"ok"'* | *'"missing"'*) ;;
    *) printf '\016said.stokerDoesNotAnswer\037says=%s\017\n' "$a" >&2; exit 1 ;;
  esac
fi
if [ "$(getent passwd "app-$1" | cut -d: -f6)" = "$D" ]; then
  i=0; while [ $i -lt 50 ] && [ -n "$(ps -o pid= -u "app-$1" 2>/dev/null)" ]; do sleep 0.2; i=$((i + 1)); done
  userdel "app-$1" >&2 || exit
  ! getent group "app-$1" >/dev/null || groupdel "app-$1" >&2
fi
rm -rf -- "/var/lib/pi-remote/${1:?}" "/usr/local/lib/pi-remote/apps/${1:?}" || exit
rmdir -- /usr/local/lib/pi-remote/apps /usr/local/lib/pi-remote /var/lib/pi-remote 2>/dev/null
exit 0
"#;

const WINDOW: &str = "\nexec tar -cf - -C \"/usr/local/lib/pi-remote/apps/${1:?}/window\" .";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppFile {
    pub name: String,
    pub size: u64,
    pub sha256: String,
}

/// How Stoker runs the program of a service.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Service {
    /// The one it would like. If somebody has it, it gets another one.
    pub port: u16,
    pub memory_limit_mb: u32,
    /// Whether it may run several times at once. An app that does not say so can't.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub copies: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Entry {
    pub id: String,
    pub name: String,
    pub about: String,
    pub version: String,
    #[serde(rename = "type")]
    pub kind: String,
    /// The oldest version of this app that can use it.
    #[serde(rename = "pi-remote")]
    pub pi_remote: String,
    pub needs: Vec<String>,
    pub may: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub window: Option<Value>,
    /// Endings of files that it opens, such as db.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub opens: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub service: Option<Service>,
    pub icon: String,
    /// Belongs to exactly the files of its window.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sum: Option<String>,
    #[serde(default)]
    pub changes: Vec<String>,
    /// For all devices, or one for each kind of processor.
    #[serde(default)]
    pub files: BTreeMap<String, AppFile>,
    /// What it is for, such as services. The page has the names, and shows one that it does not know only under all apps.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub category: Option<String>,
    /// How the Store shows it: its colour, what it is good for, and how it looks on a light and on a dark screen.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
    #[serde(default)]
    pub points: Vec<String>,
    /// The same in other languages, by their id. The page takes the one of the user.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub texts: BTreeMap<String, Translation>,
    #[serde(default)]
    pub pictures: BTreeMap<String, AppFile>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct Translation {
    pub about: String,
    pub points: Vec<String>,
    pub changes: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct List {
    format: u32,
    /// Only goes up.
    number: u64,
    pub made: String,
    pub apps: Vec<Entry>,
}

#[derive(Deserialize)]
struct Signed {
    list: String,
    signature: String,
}

/// What the page gets.
#[derive(Serialize)]
pub struct Shown {
    pub apps: Vec<Entry>,
    /// Why this is the list from the last time, if so.
    pub problem: Option<String>,
    /// GitHub sent it just now.
    pub newest: bool,
}

#[derive(Debug, Default, PartialEq, Serialize)]
pub struct There {
    /// What `uname -m` says, such as armv6l.
    pub machine: String,
    /// What each app.json says.
    pub apps: Vec<Value>,
    /// The version of each program of the system.
    pub programs: BTreeMap<String, String>,
}

/// How far it is, from 0 to 1 for each step.
#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "lowercase", tag = "step", content = "part")]
pub enum Step {
    Download(f64),
    Send(f64),
    Setup,
}

/// Something that lies on the device and waits to be taken by `TAKE`.
#[derive(Debug, Clone)]
pub struct Staged {
    /// The end of its name.
    pub mark: String,
    pub sha256: String,
}

/// The internet, which a computer and a phone reach in different ways.
pub trait Web: Send + Sync {
    fn text(&self, address: &str) -> Result<String, String>;
    /// Gets no more than `size` bytes. `got` hears how many there are.
    fn file(&self, address: &str, size: u64, to: &Path, job: &Job, got: &dyn Fn(u64)) -> Result<(), String>;
}

/// Letters, digits and dashes, as `idOk` in pi-remote-apps says. So an id is safe in a path and in a script.
pub fn is_id(id: &str) -> bool {
    let end = |b: Option<&u8>| b.is_some_and(|b| b.is_ascii_lowercase() || b.is_ascii_digit());
    let b = id.as_bytes();
    b.len() <= 40 && end(b.first()) && end(b.last()) && b.iter().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || *b == b'-')
}

/// Leaves the last few downloads.
fn tidy(folder: &Path, new: &Path, most: usize) {
    let Ok(all) = fs::read_dir(folder) else { return };
    let mut old: Vec<_> = all.flatten().filter(|e| e.path() != new).filter_map(|e| Some((e.metadata().ok()?.modified().ok()?, e.path()))).collect();
    old.sort();
    for (_, path) in old.iter().rev().skip(most - 1) {
        let _ = fs::remove_file(path);
    }
}

fn is_sum(text: &str) -> bool {
    text.len() == 64 && text.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

fn is_version(text: &str) -> bool {
    text.split('.').count() == 3 && text.split('.').all(|n| !n.is_empty() && n.len() < 9 && n.bytes().all(|b| b.is_ascii_digit()))
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// The build for a kind of processor. 32-bit systems on newer Pis run the one for the first Pi too.
pub fn chip(machine: &str) -> Option<&'static str> {
    match machine {
        "aarch64" => Some("arm64"),
        "armv6l" | "armv7l" | "armv8l" => Some("arm"),
        "x86_64" => Some("amd64"),
        _ => None,
    }
}

impl Entry {
    fn is_sound(&self) -> bool {
        let plain = |name: &str| !name.starts_with('.') && name.bytes().all(|b| b.is_ascii_alphanumeric() || b"-_.".contains(&b));
        let sound = |f: &AppFile, most: u64| is_sum(&f.sha256) && f.size <= most && plain(&f.name);
        let files = !self.files.is_empty() && self.files.values().all(|f| sound(f, MOST_BYTES)) && self.pictures.values().all(|f| sound(f, MOST_PICTURE));
        let sum = self.sum.as_deref().is_some_and(is_sum);
        let programs = sum && self.files.contains_key("arm") && self.files.contains_key("arm64");
        let kind = match self.kind.as_str() {
            "window" => sum && self.files.contains_key("all"),
            "tool" => programs,
            // Its user is called app-<id>, and Linux takes no more than 32 letters.
            "service" => programs && self.id.len() <= 28 && self.service.as_ref().is_some_and(|s| s.port >= 1024 && (4..=256).contains(&s.memory_limit_mb)),
            "system" => matches!(self.id.as_str(), "stoker" | "flue"),
            // A kind that only a newer version of this app knows. The page says so.
            _ => true,
        };
        is_id(&self.id) && is_version(&self.version) && is_version(&self.pi_remote) && self.needs.iter().all(|n| is_id(n)) && files && kind
    }

    /// What Stoker shall know of a service. The device fills in the port and who may ask it.
    fn service_config(&self) -> String {
        let Some(service) = &self.service else { return String::new() };
        serde_json::json!({ "do": "save", "new": true, "config": {
            "name": self.id, "title": self.name, "runner": "program", "entry": "program", "user": format!("app-{}", self.id),
            "dir": format!("/usr/local/lib/pi-remote/apps/{}", self.id), "ports": ["@PORT@"], "restart": "on-failure", "autostart": false,
            "memory_limit_mb": service.memory_limit_mb, "env": { "DATA": format!("/var/lib/pi-remote/{}", self.id), "OWNER": "@OWNER@" },
        } })
        .to_string()
    }

    fn file(&self, machine: &str) -> Result<&AppFile, SshError> {
        let file = self.files.get("all").or_else(|| self.files.get(chip(machine)?));
        file.ok_or_else(|| SshError::other(said!("said.notForThisProcessor", name = self.name, machine = machine)))
    }
}

/// Reads a list, and only one that is signed with `key`.
fn open_list(text: &str, key: &str) -> Result<List, String> {
    let odd = || said!("said.githubSentSomethingNo").to_string();
    let signed: Signed = serde_json::from_str(text).map_err(|_| odd())?;
    let bytes = |text: &str| base64::Engine::decode(&base64::engine::general_purpose::STANDARD, text.trim()).map_err(|_| odd());
    let key = ring::signature::UnparsedPublicKey::new(&ring::signature::ED25519, bytes(key)?);
    key.verify(signed.list.as_bytes(), &bytes(&signed.signature)?).map_err(|_| said!("said.listAppsNotSigned").to_string())?;
    let list: List = serde_json::from_str(&signed.list).map_err(|_| odd())?;
    if list.format != 1 {
        return Err(said!("said.storeNeedsNewerVersion").into());
    }
    Ok(List { apps: list.apps.into_iter().filter(Entry::is_sound).collect(), ..list })
}

/// The same way of counting as `sumOf` in scripts/build.mjs of pi-remote-apps.
fn sum_of(files: &BTreeMap<String, Vec<u8>>) -> String {
    let mut all = Sha256::new();
    for (name, bytes) in files {
        all.update(format!("{name}\n{}\n", bytes.len()));
        all.update(bytes);
    }
    hex(&all.finalize())
}

/// The files of a window out of a tar stream. `below` is the folder they are in.
fn unpack(from: impl Read, below: &str) -> Result<BTreeMap<String, Vec<u8>>, String> {
    let broken = |e: std::io::Error| said!("said.windowAppCantBe", why = e);
    let mut files = BTreeMap::new();
    let mut size = 0;
    for item in tar::Archive::new(from).entries().map_err(broken)? {
        let mut item = item.map_err(broken)?;
        let path = String::from_utf8_lossy(&item.path_bytes()).into_owned();
        let Some(name) = path.trim_start_matches("./").strip_prefix(below) else { continue };
        if name.is_empty() || !item.header().entry_type().is_file() {
            continue;
        }
        size += item.size();
        if size > MOST_BYTES || files.len() > 200 || name.split('/').any(|p| p.is_empty() || p.starts_with('.')) {
            return Err(said!("said.notWindowAppFrom").into());
        }
        let mut bytes = Vec::new();
        item.read_to_end(&mut bytes).map_err(broken)?;
        files.insert(name.to_string(), bytes);
    }
    Ok(files)
}

pub struct Store {
    /// Lists, downloads and windows are kept here.
    folder: PathBuf,
    address: String,
    key: String,
    web: Box<dyn Web>,
    list: Mutex<Option<List>>,
}

impl Store {
    pub fn new(folder: PathBuf, address: &str, key: &str, web: Box<dyn Web>) -> Self {
        Store { folder, address: address.into(), key: key.into(), web, list: Mutex::default() }
    }

    fn kept(&self) -> Option<List> {
        // It was in the hands of this computer, so its signature counts again.
        open_list(&fs::read_to_string(self.folder.join("catalog.json")).ok()?, &self.key).ok()
    }

    /// What is known here already, without a word to GitHub if there is anything. With `fresh` it asks for a newer one, and
    /// gives the one from the last time if that fails.
    pub fn list(&self, fresh: bool) -> Result<Shown, String> {
        let known = self.list.lock().unwrap().clone();
        let kept = known.or_else(|| self.kept());
        if let Some(list) = kept.as_ref().filter(|_| !fresh) {
            *self.list.lock().unwrap() = Some(list.clone());
            return Ok(Shown { apps: list.apps.clone(), problem: None, newest: false });
        }
        let new = self.web.text(&format!("{}catalog.json", self.address)).and_then(|text| {
            let list = open_list(&text, &self.key)?;
            // Somebody could offer an old list, with an app that has a known hole.
            if kept.as_ref().is_some_and(|k| k.number > list.number) {
                return Err(said!("said.githubSentOlderList").into());
            }
            let _ = private_write(&self.folder.join("catalog.json"), text.as_bytes());
            Ok(list)
        });
        let (list, problem) = match (new, kept) {
            (Ok(list), _) => (list, None),
            (Err(problem), Some(kept)) => (kept, Some(problem)),
            (Err(problem), None) => return Err(problem),
        };
        *self.list.lock().unwrap() = Some(list.clone());
        Ok(Shown { apps: list.apps, newest: problem.is_none(), problem })
    }

    fn entry(&self, id: &str) -> Result<Entry, SshError> {
        let apps = self.list(false).map_err(SshError::other)?.apps;
        apps.into_iter().find(|a| a.id == id).ok_or_else(|| SshError::missing(said!("said.storeHasNoSuch")))
    }

    /// How an app looks, ready for the page. `look` is light or dark.
    pub fn picture(&self, id: &str, look: &str) -> Result<String, SshError> {
        let entry = self.entry(id)?;
        let file = entry.pictures.get(look).or_else(|| entry.pictures.get("light")).ok_or_else(|| SshError::missing(said!("said.thereNoPicture")))?;
        let bytes = self.fetch("pictures", file, &Job::default(), &|_| ())?;
        Ok(format!("data:image/webp;base64,{}", base64::Engine::encode(&base64::engine::general_purpose::STANDARD, bytes)))
    }

    /// The file on this computer. It stays, so a second device needs no new download.
    fn fetch(&self, kind: &str, file: &AppFile, job: &Job, part: &dyn Fn(f64)) -> Result<Vec<u8>, SshError> {
        let folder = self.folder.join(kind);
        let at = folder.join(&file.sha256);
        let fits = |bytes: &[u8]| hex(&Sha256::digest(bytes)) == file.sha256;
        if let Some(bytes) = fs::read(&at).ok().filter(|b| fits(b)) {
            part(1.0);
            return Ok(bytes);
        }
        let cannot = |e: std::io::Error| SshError::other(said!("said.cantKeepDownload", why = e));
        fs::create_dir_all(&folder).map_err(cannot)?;
        let half = at.with_extension("part");
        let got = self.web.file(&format!("{}{}", self.address, file.name), file.size, &half, job, &|n| part(n as f64 / file.size.max(1) as f64));
        let bytes = fs::read(&half);
        let _ = fs::remove_file(&half);
        job.check()?;
        got.map_err(SshError::other)?;
        let bytes = bytes.map_err(cannot)?;
        if !fits(&bytes) {
            return Err(SshError::other(said!("said.downloadNotFileStore")));
        }
        fs::write(&half, &bytes).and_then(|()| fs::rename(&half, &at)).map_err(cannot)?;
        tidy(&folder, &at, if kind == "files" { 12 } else { 60 });
        Ok(bytes)
    }

    fn window_folder(&self, sum: &str) -> PathBuf {
        self.folder.join("windows").join(sum)
    }

    /// Writes the files of a window into a folder that only they are in. `index.html` comes last, as the sign that all are there.
    fn keep_window(&self, sum: &str, files: &BTreeMap<String, Vec<u8>>) -> Result<(), SshError> {
        if !is_sum(sum) || sum_of(files) != sum {
            return Err(SshError::other(said!("said.filesAppAreDamaged")));
        }
        let folder = self.window_folder(sum);
        let write = |name: &str, bytes: &[u8]| -> std::io::Result<()> {
            let file = folder.join(name);
            fs::create_dir_all(file.parent().unwrap_or(&folder))?;
            fs::write(file, bytes)
        };
        let (last, others): (Vec<_>, Vec<_>) = files.iter().partition(|(name, _)| *name == "index.html");
        for (name, bytes) in others.into_iter().chain(last) {
            write(name, bytes).map_err(|e| SshError::other(said!("said.cantKeepWindowApp", why = e)))?;
        }
        Ok(())
    }

    /// For closed.rs: one file of a window that `open` got ready. The path begins with the sum of the window.
    pub fn window_file(&self, path: &str) -> Option<Vec<u8>> {
        let (sum, name) = path.split_once('/')?;
        is_sum(sum).then(|| fs::read(self.window_folder(sum).join(name)).ok()).flatten()
    }

    /// Gets the window of an app ready, from the device if this computer has not shown it before.
    pub fn open(&self, ssh: &Ssh, device: &Device, id: &str, sum: &str) -> Result<(), SshError> {
        if !is_id(id) || !is_sum(sum) {
            return Err(SshError::other(said!("said.thereNoSuchApp")));
        }
        if self.window_folder(sum).join("index.html").is_file() {
            return Ok(());
        }
        let output = ssh.script(device, WINDOW, &[id], b"")?;
        if !output.status.success() {
            return Err(SshError::missing(said!("said.appNotOnDevice")));
        }
        self.keep_window(sum, &unpack(&output.stdout[..], "").map_err(SshError::other)?)
    }

    /// Gets an app from the Store and puts it on the device, or brings it up to date. `device` acts as root. `finish` puts
    /// Flue in place, which needs to know more than the others.
    #[allow(clippy::too_many_arguments)]
    pub fn get(&self, ssh: &Ssh, device: &Device, job: &Job, id: &str, finish: Option<&dyn Fn(&Device, &Staged) -> Result<(), SshError>>, step: &dyn Fn(Step)) -> Result<(), SshError> {
        let entry = self.entry(id)?;
        if !cfg!(debug_assertions) && is_older(env!("CARGO_PKG_VERSION"), &entry.pi_remote) {
            return Err(SshError::other(said!("said.needsPiRemoteOr", name = entry.name, version = entry.pi_remote)));
        }
        let me = Device { run_as: None, ..device.clone() };
        let there = ssh.store_there(&me)?;
        // Before anything goes over the net, find out if this can work: the processor, what it needs, and the password.
        let file = entry.file(&there.machine)?;
        if let Some(missing) = entry.needs.iter().find(|n| !there.programs.contains_key(*n)) {
            return Err(SshError::other(said!("said.needsWhichNotOn", name = entry.name, missing = missing)));
        }
        let device = &ssh.settle_access(device)?;
        let bytes = self.fetch("files", file, job, &|part| step(Step::Download(part)))?;
        let staged = ssh.stage(&me, job, &bytes, &file.sha256, |part| step(Step::Send(part)))?;
        step(Step::Setup);
        let done = job.check().and_then(|()| match (id, finish) {
            (_, Some(finish)) => finish(device, &staged),
            ("stoker", _) => ssh.stoker_take(device, &staged),
            ("flue", _) => Err(SshError::other(said!("said.flueSetUpOn"))),
            _ if matches!(entry.kind.as_str(), "window" | "tool" | "service") => {
                let port = entry.service.as_ref().map_or(0, |s| s.port).to_string();
                ssh.store_script(device, &format!("{TAKE}{SERVICE}{PUT}"), &[&staged.mark, &staged.sha256, id, &entry.kind, &port, &entry.service_config()]).map(drop)
            }
            _ => Err(SshError::other(said!("said.needsNewerVersionPi", name = entry.name))),
        });
        if done.is_err() {
            let _ = ssh.script(&me, UNSTAGE, &[&staged.mark], b""); // not all scripts got as far as taking it
        } else if let Some(sum) = &entry.sum {
            // The window is here already, so its first opening needs no request.
            let files = unpack(flate2::read::GzDecoder::new(&bytes[..]), "window/").map_err(SshError::other)?;
            let _ = self.keep_window(sum, &files);
        }
        done
    }
}

impl Ssh {
    pub fn store_there(&self, device: &Device) -> Result<There, SshError> {
        Ok(read_there(&self.store_text(device)?))
    }

    /// The same as the device wrote it. The page reads it like the part "apps" of probe.sh.
    pub fn store_text(&self, device: &Device) -> Result<String, SshError> {
        self.store_script(device, THERE, &[])
    }

    /// Takes an app off the device, and what it keeps for itself. Files of the user stay.
    pub fn store_remove(&self, device: &Device, id: &str) -> Result<(), SshError> {
        if !is_id(id) {
            return Err(SshError::other(said!("said.thereNoSuchApp")));
        }
        self.store_script(device, REMOVE, &[id]).map(drop)
    }

    /// Sends a file to a hidden place on the device. `device` acts as whoever signed in.
    pub fn stage(&self, device: &Device, job: &Job, bytes: &[u8], sha256: &str, part: impl Fn(f64)) -> Result<Staged, SshError> {
        let mark = mark()?;
        let line = Self::script_line(device, &format!("{DENY}{STAGE}"), &[&bytes.len().to_string(), &mark]);
        job.check()?;
        let (child, start) = if bytes.len() <= SMALL { self.start(device, &line, Use::Click)? } else { self.transfer(device, job, &line)? };
        let child = job.add(child);
        let (mut to, mut says) = job.with(child, |c| (c.stdin.take().unwrap(), c.stderr.take().unwrap()));
        // stop() may have come before it was in the list.
        if job.check().is_err() {
            job.stop();
        }
        std::thread::scope(|scope| {
            let says = scope.spawn(move || read_all(&mut says));
            let _ = to.write_all(&start);
            for (n, some) in bytes.chunks(32 * 1024).enumerate() {
                if to.write_all(some).is_err() {
                    break; // the exit code says why
                }
                part((((n + 1) * 32 * 1024) as f64 / bytes.len() as f64).min(1.0));
            }
            drop(to);
            let ended = job.wait(child)?;
            let says = says.join().unwrap_or_default();
            if let Err(stopped) = job.check() {
                let _ = self.script(device, UNSTAGE, &[&mark], b"");
                return Err(stopped);
            }
            match ended.code() {
                Some(0) => Ok(Staged { mark: mark.clone(), sha256: sha256.into() }),
                Some(255) | None => Err(SshError::from_stderr(&says)),
                Some(26) => Err(SshError::other(said!("said.thereNotEnoughSpaceOnDevice"))),
                Some(27) => Err(SshError::new(ErrorKind::Unreachable, said!("said.connectionBrokeWhileApp"))),
                Some(_) => Err(SshError::other(says.trim())),
            }
        })
    }

    pub(crate) fn store_script(&self, device: &Device, script: &str, args: &[&str]) -> Result<String, SshError> {
        let output = self.script(device, script, args, b"")?;
        let says = String::from_utf8_lossy(&output.stderr);
        match output.status.code() {
            Some(0) => Ok(String::from_utf8_lossy(&output.stdout).into_owned()),
            _ if says.trim().is_empty() => Err(SshError::other(said!("said.deviceDidNotDo"))),
            _ => Err(SshError::other(says.trim())),
        }
    }
}

fn read_there(text: &str) -> There {
    let mut there = There::default();
    for line in text.lines() {
        if let Some((what, value)) = line.strip_prefix('@').and_then(|l| l.split_once(' ')) {
            match what {
                "machine" => there.machine = value.trim().into(),
                _ => drop(there.programs.insert(what.into(), value.trim().into())),
            }
        } else if let Ok(app) = serde_json::from_str::<Value>(line) {
            // Its folder has the name of its id, but only root writes there, and one that says otherwise can harm only itself.
            if app["id"].as_str().is_some_and(is_id) && app["sum"].as_str().is_some_and(is_sum) {
                there.apps.push(app);
            }
        }
    }
    there
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Arc;

    #[test]
    fn the_reading_of_the_device_tells_the_same() {
        assert!(include_str!("probe.sh").contains(THERE.trim().trim_end_matches("exit 0")));
    }

    fn signed(list: &str) -> (String, String) {
        use ring::signature::{Ed25519KeyPair, KeyPair};
        let pair = Ed25519KeyPair::from_seed_unchecked(&[7; 32]).unwrap();
        let text = |bytes: &[u8]| base64::Engine::encode(&base64::engine::general_purpose::STANDARD, bytes);
        (serde_json::json!({ "list": list, "signature": text(pair.sign(list.as_bytes()).as_ref()) }).to_string(), text(pair.public_key().as_ref()))
    }

    fn list(number: u64, id: &str) -> String {
        let sum = "a".repeat(64);
        serde_json::json!({ "format": 1, "number": number, "made": "2026-12-30T00:00:00Z", "apps": [{
            "id": id, "name": "Tasks", "about": "x", "version": "0.1.0", "type": "window", "pi-remote": "0.20.0", "needs": [], "may": [], "icon": "<svg/>", "sum": sum,
            "files": { "all": { "name": "tasks-0.1.0-aaaaaaaa.tar.gz", "size": 10, "sha256": sum } } }] }).to_string()
    }

    /// Answers with the same text each time, or not at all.
    #[derive(Default)]
    struct Fixed(Mutex<Option<String>>);
    impl Web for Arc<Fixed> {
        fn text(&self, _: &str) -> Result<String, String> {
            self.0.lock().unwrap().clone().ok_or("offline".into())
        }
        fn file(&self, _: &str, _: u64, _: &Path, _: &Job, _: &dyn Fn(u64)) -> Result<(), String> {
            Err("offline".into())
        }
    }

    #[test]
    fn takes_only_a_signed_list() {
        let (text, key) = signed(&list(1, "tasks"));
        assert_eq!(open_list(&text, &key).unwrap().apps[0].id, "tasks");
        assert!(open_list(&text.replace("0.1.0", "0.1.1"), &key).unwrap_err().contains("said.listAppsNotSigned"));
        let other = base64::Engine::encode(&base64::engine::general_purpose::STANDARD, [9; 32]);
        assert!(open_list(&text, &other).unwrap_err().contains("said.listAppsNotSigned"));
        assert!(open_list("<html>", &key).unwrap_err().contains("said.githubSentSomethingNo"));
    }

    #[test]
    fn hands_on_the_category_and_the_texts_and_ignores_what_only_a_newer_version_knows() {
        let (text, key) = signed(&list(1, "tasks").replace("\"about\"", "\"category\":\"games\",\"later\":[1],\"about\""));
        let page = serde_json::to_value(&open_list(&text, &key).unwrap().apps[0]).unwrap();
        assert_eq!((page["category"].as_str(), page.get("later")), (Some("games"), None));
        let german = serde_json::json!({ "about": "Eine Tafel", "points": ["Zieh Karten"], "changes": ["Neu"] });
        let (text, key) = signed(&list(1, "tasks").replace("\"about\"", &format!("\"texts\":{{\"de\":{german}}},\"about\"")));
        assert_eq!(serde_json::to_value(&open_list(&text, &key).unwrap().apps[0]).unwrap()["texts"]["de"], german);
        let (text, key) = signed(&list(1, "tasks"));
        assert!(serde_json::to_value(&open_list(&text, &key).unwrap().apps[0]).unwrap().get("category").is_none());
    }

    #[test]
    fn leaves_out_what_it_can_not_trust() {
        for bad in ["../x", "Tasks", "", "-a", "a b"] {
            let (text, key) = signed(&list(1, bad));
            assert!(open_list(&text, &key).unwrap().apps.is_empty(), "{bad}");
        }
        // A program has to be there for both kinds of processor, and a service has to say how it runs.
        for bad in ["tool", "service"] {
            let (text, key) = signed(&list(1, "x").replace("\"window\"", &format!("\"{bad}\"")));
            assert!(open_list(&text, &key).unwrap().apps.is_empty(), "{bad}");
        }
        // Only our own two may be programs of the system.
        let (text, key) = signed(&list(1, "evil").replace("\"window\"", "\"system\""));
        assert!(open_list(&text, &key).unwrap().apps.is_empty());
    }

    #[test]
    fn keeps_the_last_list_and_goes_back_to_no_older_one() {
        let folder = std::env::temp_dir().join(format!("pi-remote-store-{}", std::process::id()));
        let web = Arc::new(Fixed::default());
        let (_, key) = signed("");
        let store = Store::new(folder.clone(), "https://x/", &key, Box::new(web.clone()));
        assert!(store.list(true).is_err());
        *web.0.lock().unwrap() = Some(signed(&list(5, "tasks")).0);
        assert!(store.list(true).unwrap().problem.is_none());
        *web.0.lock().unwrap() = None;
        let old = store.list(true).unwrap();
        assert_eq!((old.apps.len(), old.problem.as_deref()), (1, Some("offline")));
        *web.0.lock().unwrap() = Some(signed(&list(4, "said.githubSentOlderList")).0);
        let still = store.list(true).unwrap();
        assert!(still.apps[0].id == "tasks" && still.problem.unwrap().contains("said.githubSentOlderList"));
        fs::remove_file(folder.join("catalog.json")).unwrap();
        fs::remove_dir(&folder).unwrap();
    }

    #[test]
    fn reads_what_is_there() {
        let sum = "b".repeat(64);
        let there = read_there(&format!("@machine armv6l\n{{\"id\":\"tasks\",\"sum\":\"{sum}\"}}\n\n{{\"id\":\"../x\",\"sum\":\"{sum}\"}}\nnonsense\n@stoker 0.2.2\n"));
        assert_eq!((there.machine.as_str(), there.apps.len()), ("armv6l", 1));
        assert_eq!(["armv7l", "aarch64", "x86_64", "i686"].map(chip), [Some("arm"), Some("arm64"), Some("amd64"), None]);
        assert_eq!(there.programs.get("stoker").map(String::as_str), Some("0.2.2"));
    }

    #[test]
    fn counts_files_as_the_build_does() {
        let files = BTreeMap::from([("index.html".to_string(), vec![]), ("a.js".to_string(), b"hi".to_vec())]);
        assert_eq!(sum_of(&files), hex(&Sha256::digest(b"a.js\n2\nhiindex.html\n0\n")));
    }

    #[test]
    fn unpacks_only_plain_files() {
        let pack = |name: &str, kind: tar::EntryType| {
            let mut all = tar::Builder::new(Vec::new());
            let mut head = tar::Header::new_ustar();
            head.as_mut_bytes()[..name.len()].copy_from_slice(name.as_bytes());
            head.set_size(2);
            head.set_entry_type(kind);
            head.set_cksum();
            all.append(&head, &b"hi"[..]).unwrap();
            all.into_inner().unwrap()
        };
        assert_eq!(unpack(&pack("window/index.html", tar::EntryType::Regular)[..], "window/").unwrap().len(), 1);
        assert!(unpack(&pack("window/../../x", tar::EntryType::Regular)[..], "window/").is_err());
        assert!(unpack(&pack("window/a.js", tar::EntryType::Symlink)[..], "window/").unwrap().is_empty());
        assert!(unpack(&pack("app.json", tar::EntryType::Regular)[..], "window/").unwrap().is_empty());
    }
}
