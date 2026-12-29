//! Files on the device. Each action is one short script over the shared connection.
//! Names are always passed as separate, quoted arguments, never pasted into a script.

use crate::devices::{is_safe_word, Device};
use crate::ssh::{ErrorKind, Ssh, SshError};
use serde::Serialize;

/// Opening larger files would be slow on both sides, and a plain text box can't handle them well.
const MAX_TEXT: usize = 2 * 1024 * 1024;
const MAX_ENTRIES: usize = 5000;

// Exit codes our scripts use to say what went wrong.
const MISSING: i32 = 12;
const DENIED: i32 = 13;
const EXISTS: i32 = 17;
const CHANGED: i32 = 18;
const NOT_A_FILE: i32 = 21;
const TOO_LARGE: i32 = 24;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Kind {
    Folder,
    File,
    Link,
    Other,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    pub name: String,
    pub kind: Kind,
    /// Where a link points, and what is there. None for a broken link.
    pub target: Option<String>,
    pub target_kind: Option<Kind>,
    /// Permissions as chmod takes them, such as "644".
    pub mode: String,
    pub size: u64,
    /// Milliseconds since 1970.
    pub modified: u64,
    pub owner: String,
    pub group: String,
    /// False when the name is not valid text, so we can show it but not address it.
    pub usable: bool,
    /// A folder with something in it. False if this user may not look inside.
    pub filled: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Folder {
    pub path: String,
    pub writable: bool,
    /// Who may write here, if this user may not.
    pub helper: Option<String>,
    pub entries: Vec<Entry>,
    /// True when the folder holds more than we list.
    pub more: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TextFile {
    pub text: String,
    /// A fingerprint of the content, to notice changes made by someone else.
    pub version: String,
    pub writable: bool,
    /// Who may change it, if this user may not.
    pub helper: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Saved {
    pub version: String,
    /// Where the old version went, when saving as root.
    pub backup: Option<String>,
}

/// `deny <path>` ends a script and says who may do it instead: the owner of the nearest folder on the way there that
/// shows one, or root if that is the user already. So the app can offer it without asking the device again.
pub(crate) const DENY: &str = r#"
helper() {
  p=$1; until o=$(stat -c %U -- "${p:-/}" 2>/dev/null); do p=${p%/*}; done
  [ "$o" = "$(id -un)" ] && o=root
  printf '%s' "$o"
}
deny() { printf '\nhelper=%s\n' "$(helper "$1")" >&2; exit 13; }
"#;

// A folder with something in it gets a + in front. To find that out, find only opens it and looks for one name.
const LIST: &str = r#"
d=$1; [ -n "$d" ] || d=$HOME
[ -d "$d" ] || { [ -e "$d" ] && exit 21; exit 12; }
[ -r "$d" ] && cd -- "$d" 2>/dev/null || deny "$d"
printf '%s\0' "$PWD"
if [ -w . ]; then printf 'yes\0'; else printf 'no %s\0' "$(helper "$PWD")"; fi
find . -mindepth 1 -maxdepth 1 \( -type d -readable -executable ! -empty -printf '+' \) , -printf '%y/%Y/%m/%s/%T@/%u/%g/%f/%l\0' 2>/dev/null | head -z -n "$2"
"#;

/// Sizes in KB of all folders of 1 MB and more, three levels deep, on this one disk. It gives way to all other programs.
const SPACE: &str = r#"
[ -d "$1" ] || exit 12
low=; command -v ionice >/dev/null && low='ionice -c 3'
nice -n 19 $low du -xk -d 3 -- "$1" 2>/dev/null | awk '$1 >= 1024'
exit 0
"#;

const NEW_FILE: &str = r#"
[ -d "$1" ] || exit 12
[ -e "$1/$2" ] || [ -L "$1/$2" ] && exit 17
[ -w "$1" ] || exit 13
set -C; : > "$1/$2"
"#;

const NEW_FOLDER: &str = r#"
[ -d "$1" ] || exit 12
[ -e "$1/$2" ] || [ -L "$1/$2" ] && exit 17
[ -w "$1" ] || exit 13
mkdir -- "$1/$2"
"#;

const RENAME: &str = r#"
[ -e "$1/$2" ] || [ -L "$1/$2" ] || exit 12
[ -e "$1/$3" ] || [ -L "$1/$3" ] && exit 17
[ -w "$1" ] || exit 13
mv -nT -- "$1/$2" "$1/$3" || exit
if [ -e "$1/$2" ] || [ -L "$1/$2" ]; then exit 17; fi
"#;

const CHMOD: &str = r#"
[ -L "$1" ] && exit 21
[ -e "$1" ] || exit 12
[ "$(stat -c %u -- "$1")" = "$(id -u)" ] || [ "$(id -u)" = 0 ] || exit 13
chmod -- "$2" "$1"
"#;

// The fingerprint comes first. If the file changes in between, saving later notices it.
const READ: &str = r#"
[ -e "$1" ] || exit 12
[ -f "$1" ] || exit 21
[ -r "$1" ] || deny "$1"
[ "$(stat -Lc %s -- "$1")" -le "$2" ] || exit 24
sum=$(sha256sum < "$1") || exit
[ -w "$1" ] && w=yes || w="no $(helper "$1")"
printf '%s %s\n' "${sum%% *}" "$w"
head -c "$(($2 + 1))" < "$1"
"#;

// $2 bytes at most. With "whole", a longer file is refused.
const PEEK: &str = r#"
[ -e "$1" ] || exit 12
[ -f "$1" ] || exit 21
[ -r "$1" ] || deny "$1"
[ "$3" = part ] || [ "$(stat -Lc %s -- "$1")" -le "$2" ] || exit 24
head -c "$2" < "$1"
"#;

// The new text first arrives whole in a temporary file beside the old one, then takes its place in one step.
// Where that would change the owner, permissions or a hard link, the text is copied into the old file instead.
const WRITE: &str = r#"
umask 077
f=$(readlink -f -- "$1"; echo x); f=${f%??}
[ -e "$f" ] || exit 12
[ -f "$f" ] || exit 21
[ -w "$f" ] || exit 13
d=${f%/*}
beside=yes
tmp=$(mktemp "$d/.pi-remote-XXXXXXXX" 2>/dev/null) || { beside=no; tmp=$(mktemp) || exit; }
trap 'rm -f -- "$tmp"' EXIT
trap 'exit 1' HUP INT TERM
cat > "$tmp" || exit
[ "$(wc -c < "$tmp")" -eq "$2" ] || { echo 'the text did not arrive in full' >&2; exit 1; }
sum=$(sha256sum < "$f") || exit
old=
[ "$4" = force ] || [ "${sum%% *}" = "$3" ] || exit 18
sync -- "$tmp" || exit
# Changing files as root can stop the system from working, so keep the old version. Notes can't, and Tasks saves often.
case $f in *.md) notes=yes ;; *) notes= ;; esac
if [ "$(id -u)" = 0 ] && [ -z "$notes" ]; then
  old="/var/backups/pi-remote/${f##*/}.$(date +%Y%m%d-%H%M%S)"
  mkdir -p -- /var/backups/pi-remote && cp -p -- "$f" "$old" || exit
fi
about() { stat -c '%u:%g:%a' -- "$1"; }
if [ $beside = yes ] && [ "$(stat -c %h -- "$f")" = 1 ] \
  && cp --attributes-only --preserve=mode,ownership,xattr -- "$f" "$tmp" 2>/dev/null \
  && [ "$(about "$f")" = "$(about "$tmp")" ]; then
  mv -fT -- "$tmp" "$f" || exit
else
  cat "$tmp" > "$f" || { trap - EXIT; echo "saving stopped half way, your text is safe on the device in $tmp" >&2; exit 1; }
fi
sum=$(sha256sum < "$f") || exit
printf '%s\0%s' "${sum%% *}" "$old"
"#;

/// What a script's exit code, or a well known message, means. None if neither says.
pub(crate) fn error_for(code: i32, stderr: &str) -> Option<SshError> {
    Some(match code {
        MISSING => error(ErrorKind::Missing, "It is no longer there"),
        DENIED => SshError {
            helper: stderr.lines().find_map(|l| l.strip_prefix("helper=")).map(user_or_root),
            ..error(ErrorKind::Denied, "Your user on the device is not allowed to do this")
        },
        EXISTS => error(ErrorKind::Exists, "Something with this name is already there"),
        CHANGED => error(ErrorKind::Changed, "The file changed on the device since you opened it"),
        NOT_A_FILE => error(ErrorKind::Other, "This only works on a plain file or folder"),
        32 => SshError::other("This is a mounted disk, or it holds your home folder. Open it and choose what you need."),
        TOO_LARGE => error(ErrorKind::TooLarge, "This file is larger than 2 MB, too large to edit here"),
        _ if stderr.contains("No space left") => SshError::other("The device has no space left. Nothing was changed."),
        _ if stderr.contains("Read-only file system") => SshError::other("This part of the device is read only"),
        _ => return None,
    })
}

fn error(kind: ErrorKind, message: impl Into<String>) -> SshError {
    SshError::new(kind, message)
}

/// sudo takes a name. A user without one shows as a number, and then root has to help.
fn user_or_root(name: &str) -> String {
    if is_safe_word(name) && !name.bytes().all(|b| b.is_ascii_digit()) && name != "UNKNOWN" { name.into() } else { "root".into() }
}

/// Reads "yes", or "no" and who may instead.
fn access(text: &str) -> (bool, Option<String>) {
    (text == "yes", text.strip_prefix("no ").map(user_or_root))
}

pub(crate) fn check_path(path: &str) -> Result<(), SshError> {
    if path.starts_with('/') && !path.contains('\0') {
        Ok(())
    } else {
        Err(SshError::other("That is not a full path"))
    }
}

pub(crate) fn check_name(name: &str) -> Result<(), SshError> {
    let problem = if name.trim().is_empty() {
        "Enter a name"
    } else if name == "." || name == ".." {
        "Linux keeps this name for itself"
    } else if name.contains(['/', '\0']) {
        "A name can't contain /"
    } else if name.len() > 255 {
        "This name is too long"
    } else {
        return Ok(());
    };
    Err(SshError::other(problem))
}

impl Ssh {
    /// Runs one of the scripts above and turns its exit code into an error that says what to do.
    pub(crate) fn file_script(&self, device: &Device, script: &str, args: &[&str], input: &[u8]) -> Result<Vec<u8>, SshError> {
        let output = self.script(device, script, args, input)?;
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        let code = output.status.code().unwrap_or(1);
        if code == 0 {
            return Ok(output.stdout);
        }
        Err(error_for(code, &stderr).unwrap_or_else(|| {
            SshError::other(if stderr.is_empty() { "The device could not do this and gave no reason".into() } else { stderr })
        }))
    }

    /// Lists a folder. An empty path means the user's home folder.
    pub fn list_folder(&self, device: &Device, path: &str) -> Result<Folder, SshError> {
        if !path.is_empty() {
            check_path(path)?;
        }
        let limit = (MAX_ENTRIES + 1).to_string();
        parse_folder(&self.file_script(device, &format!("{DENY}{LIST}"), &[path, &limit], b"")?)
    }

    /// One line per folder: KB, a tab and the path.
    pub fn space(&self, device: &Device, path: &str) -> Result<String, SshError> {
        check_path(path)?;
        Ok(String::from_utf8_lossy(&self.file_script(device, SPACE, &[path], b"")?).into_owned())
    }

    pub fn new_file(&self, device: &Device, folder: &str, name: &str) -> Result<(), SshError> {
        check_path(folder)?;
        check_name(name)?;
        self.file_script(device, NEW_FILE, &[folder, name], b"").map(drop)
    }

    pub fn new_folder(&self, device: &Device, folder: &str, name: &str) -> Result<(), SshError> {
        check_path(folder)?;
        check_name(name)?;
        self.file_script(device, NEW_FOLDER, &[folder, name], b"").map(drop)
    }

    pub fn rename(&self, device: &Device, folder: &str, from: &str, to: &str) -> Result<(), SshError> {
        check_path(folder)?;
        check_name(to)?;
        self.file_script(device, RENAME, &[folder, from, to], b"").map(drop)
    }

    pub fn set_mode(&self, device: &Device, path: &str, mode: &str) -> Result<(), SshError> {
        check_path(path)?;
        if !(3..=4).contains(&mode.len()) || !mode.bytes().all(|b| (b'0'..=b'7').contains(&b)) {
            return Err(SshError::other("Permissions must be three or four digits from 0 to 7"));
        }
        // On a folder, chmod keeps the special bits unless they are written out, so always send five digits.
        self.file_script(device, CHMOD, &[path, &format!("{mode:0>5}")], b"").map(drop)
    }

    pub fn read_text(&self, device: &Device, path: &str) -> Result<TextFile, SshError> {
        check_path(path)?;
        let output = self.file_script(device, &format!("{DENY}{READ}"), &[path, &MAX_TEXT.to_string()], b"")?;
        let split = output.iter().position(|b| *b == b'\n').ok_or_else(|| SshError::other("The file could not be read"))?;
        let head = String::from_utf8_lossy(&output[..split]).into_owned();
        let body = &output[split + 1..];
        if body.len() > MAX_TEXT {
            return Err(error(ErrorKind::TooLarge, "This file is larger than 2 MB, too large to edit here"));
        }
        let text = std::str::from_utf8(body)
            .ok()
            .filter(|t| !t.contains('\0'))
            .ok_or_else(|| error(ErrorKind::NotText, "This is not a text file, so it can't be edited here"))?;
        let (version, may) = head.split_once(' ').unwrap_or((&head, "no"));
        let (writable, helper) = access(may);
        Ok(TextFile { text: text.to_string(), version: version.to_string(), writable, helper })
    }

    /// The first bytes of a file, for a preview.
    pub fn peek(&self, device: &Device, path: &str, most: u32, whole: bool) -> Result<Vec<u8>, SshError> {
        check_path(path)?;
        self.file_script(device, &format!("{DENY}{PEEK}"), &[path, &most.to_string(), if whole { "whole" } else { "part" }], b"")
            .map_err(|e| if e.kind == ErrorKind::TooLarge { SshError { message: "This file is too large to show here".into(), ..e } } else { e })
    }

    /// Saves and returns the new version. Refuses if the file is no longer at `version`, unless forced.
    pub fn write_text(&self, device: &Device, path: &str, text: &str, version: &str, force: bool) -> Result<Saved, SshError> {
        check_path(path)?;
        let length = text.len().to_string();
        let args = [path, &length, version, if force { "force" } else { "check" }];
        let output = self.file_script(device, WRITE, &args, text.as_bytes())?;
        let output = String::from_utf8_lossy(&output).into_owned();
        let (version, backup) = output.split_once('\0').unwrap_or((&output, ""));
        Ok(Saved { version: version.into(), backup: (!backup.is_empty()).then(|| backup.into()) })
    }
}

fn parse_folder(output: &[u8]) -> Result<Folder, SshError> {
    let mut records = output.split(|b| *b == 0);
    let path = records.next().and_then(|p| String::from_utf8(p.to_vec()).ok());
    let path = path.ok_or_else(|| SshError::other("This folder's path is not valid text"))?;
    let (writable, helper) = access(&String::from_utf8_lossy(records.next().unwrap_or_default()));
    let mut entries: Vec<Entry> = records.filter(|r| !r.is_empty()).filter_map(parse_entry).collect();
    let more = entries.len() > MAX_ENTRIES;
    entries.truncate(MAX_ENTRIES);
    Ok(Folder { path, writable, helper, entries, more })
}

fn parse_entry(record: &[u8]) -> Option<Entry> {
    let (filled, record) = record.strip_prefix(b"+").map_or((false, record), |rest| (true, rest));
    let fields: Vec<&[u8]> = record.splitn(9, |b| *b == b'/').collect();
    let [kind, target_kind, mode, size, modified, owner, group, name, target] = fields[..] else { return None };
    let text = |b: &[u8]| String::from_utf8_lossy(b).into_owned();
    let kind_of = |b: &[u8]| match b {
        b"d" => Some(Kind::Folder),
        b"f" => Some(Kind::File),
        b"l" => Some(Kind::Link),
        b"N" | b"L" | b"?" => None,
        _ => Some(Kind::Other),
    };
    let kind = kind_of(kind)?;
    let is_link = kind == Kind::Link;
    Some(Entry {
        name: text(name),
        usable: std::str::from_utf8(name).is_ok(),
        target: is_link.then(|| text(target)),
        target_kind: if is_link { kind_of(target_kind) } else { None },
        kind,
        mode: format!("{:0>3}", text(mode)),
        size: text(size).parse().unwrap_or(0),
        modified: text(modified).parse::<f64>().map_or(0, |s| (s.max(0.0) * 1000.0) as u64),
        owner: text(owner),
        group: text(group),
        filled,
    })
}
