//! Deleting. Items go to the standard Linux trash folder, so other programs on the device see them too.
//! https://specifications.freedesktop.org/trash-spec/
//!
//! Every rm below uses ${name:?}, which stops the script if the name is empty, so a mistake can never widen a delete.

use crate::devices::Device;
use crate::files::{check_name, check_path, error_for};
use crate::ssh::{ErrorKind, Ssh, SshError};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Failure {
    pub name: String,
    pub kind: ErrorKind,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Trashed {
    /// The name inside the trash. It can differ from the old name when that was taken.
    pub trash_name: String,
    pub from: String,
}

#[derive(Debug, Clone, Default, Serialize)]
pub struct TrashResult {
    pub moved: Vec<Trashed>,
    pub failed: Vec<Failure>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TrashItem {
    pub trash_name: String,
    pub from: String,
    /// The device's own time, as 2026-12-24T10:30:00.
    pub deleted: String,
    pub is_folder: bool,
}

/// Shared by every script that puts something in the trash.
/// `to_trash <folder> <name> <name in trash> <encoded path>` sets $t to the name it used.
pub const TO_TRASH: &str = r#"
T=${XDG_DATA_HOME:-${HOME:?}/.local/share}/Trash
now=$(date +%Y-%m-%dT%H:%M:%S)
# The real path of a folder, without a slash at the end, so "/" becomes "".
real() { r=$(cd -- "$1" 2>/dev/null && pwd -P && echo x) || return 1; r=${r%??}; [ "$r" = / ] && r=; return 0; }
# Never touch a mounted disk, or a folder that holds the home folder or the trash.
guard() {
  [ -e "$1/$2" ] || [ -L "$1/$2" ] || return 12
  [ -w "$1/" ] || return 13
  [ -L "$1/$2" ] && return 0
  mountpoint -q -- "$1/$2" 2>/dev/null && return 27
  case "$(readlink -f -- "$HOME")/" in "$1/$2/"*) return 28 ;; esac
  case "$(readlink -f -- "$T")/" in "$1/$2/"*) return 28 ;; esac
  return 0
}
to_trash() {
  t=; guard "$1" "$2" || return
  (umask 077; mkdir -p -- "$T/files" "$T/info") 2>/dev/null || return 25
  [ "$(stat -c %d -- "$1/")" = "$(stat -c %d -- "$T/files")" ] || return 25
  n=1; t=$3
  while :; do
    if ! [ -e "$T/files/$t" ] && ! [ -L "$T/files/$t" ]; then
      (umask 077; set -C; : > "$T/info/$t.trashinfo") 2>/dev/null && break
      [ -e "$T/info/$t.trashinfo" ] || return 25
    fi
    n=$((n + 1)); t="$3 $n"
  done
  i="$T/info/$t.trashinfo"
  printf '[Trash Info]\nPath=%s\nDeletionDate=%s\n' "$4" "$now" >> "$i" 2>/dev/null && [ -s "$i" ] || { rm -f -- "${i:?}"; return 25; }
  mv -nT -- "$1/$2" "$T/files/$t" && ! [ -e "$1/$2" ] && ! [ -L "$1/$2" ] || { rm -f -- "${i:?}"; return 13; }
}
"#;

// Prints a code and the name in the trash for each item.
const TRASH: &str = r#"
real "$1" || exit 12
d=$r; shift
while [ $# -gt 0 ]; do
  to_trash "$d" "$1" "$2" "$3"
  printf '%s\0%s\0' "$?" "$t"
  shift 3
done
"#;

// Nothing directly in "/" can be deleted this way.
const DELETE: &str = r#"
real "$1" || exit 12
[ -n "$r" ] || exit 13
d=$r; shift
for n; do
  guard "$d" "$n"; c=$?
  if [ $c = 0 ]; then rm -rf --one-file-system -- "${d:?}/${n:?}" || c=29; fi
  printf '%s\0' "$c"
done
"#;

const LIST: &str = r#"
cd -- "$T/info" 2>/dev/null || exit 0
for i in *.trashinfo .*.trashinfo; do
  [ -f "$i" ] || continue
  n=${i%.trashinfo}
  [ -e "../files/$n" ] || [ -L "../files/$n" ] || continue
  p=; w=
  while IFS= read -r l; do case "$l" in Path=*) p=${l#Path=} ;; DeletionDate=*) w=${l#DeletionDate=} ;; esac; done < "$i"
  [ -d "../files/$n" ] && ! [ -L "../files/$n" ] && k=d || k=f
  printf '%s\0%s\0%s\0%s\0' "$n" "$p" "$w" "$k"
done
"#;

// Prints a code for each item.
const PUT_BACK: &str = r#"
put_back() {
  f="$T/files/$1"
  [ -e "$f" ] || [ -L "$f" ] || return 12
  [ -e "$2" ] || [ -L "$2" ] && return 17
  d=${2%/*}; [ -d "$d/" ] || mkdir -p -- "$d" 2>/dev/null || return 13
  [ -w "$d/" ] || return 13
  mv -nT -- "$f" "$2" || return 1
  if [ -e "$f" ] || [ -L "$f" ]; then return 17; fi
  rm -f -- "${T:?}/info/${1:?}.trashinfo"
}
while [ $# -gt 0 ]; do
  put_back "$1" "$2"
  printf '%s\0' "$?"
  shift 2
done
"#;

// A folder the user made read only can't be emptied until it is writable again. In the trash that is fine to do.
const EMPTY: &str = r#"
gone() {
  rm -rf -- "${T:?}/${1:?}" 2>/dev/null && return
  chmod -R u+rwX -- "$T/$1" 2>/dev/null
  rm -rf -- "${T:?}/${1:?}"
}
if [ $# = 0 ]; then
  gone files && gone info && gone directorysizes
else
  for n; do gone "files/${n:?}" && rm -f -- "${T:?}/info/${n:?}.trashinfo" || exit; done
fi
"#;

/// Turns one of the codes above into words.
fn failure(name: &str, code: i32) -> Failure {
    let e = match code {
        25 => SshError::new(ErrorKind::NoTrash, "It can't go to the Trash, because it is on another disk or the disk is full"),
        27 => SshError::other("This is a mounted disk, so it can't be deleted here"),
        28 => SshError::other("This folder holds your home folder or the Trash, so it can't be deleted here"),
        29 => SshError::other("Not all of it could be deleted. Some of it may belong to another user."),
        _ => error_for(code, "").unwrap_or_else(|| SshError::other("The device could not move this")),
    };
    Failure { name: name.to_string(), kind: e.kind, message: e.message }
}

/// A name for the trash that leaves room for ".trashinfo" and a number within Linux's 255 bytes.
pub fn trash_name(name: &str) -> String {
    let mut end = name.len().min(200);
    while !name.is_char_boundary(end) {
        end -= 1;
    }
    name[..end].to_string()
}

pub fn full_path(folder: &str, name: &str) -> String {
    format!("{}/{name}", folder.trim_end_matches('/'))
}

pub fn encode(path: &str) -> String {
    path.bytes()
        .map(|b| match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'/' | b'-' | b'_' | b'.' | b'~' => (b as char).to_string(),
            _ => format!("%{b:02X}"),
        })
        .collect()
}

fn decode(text: &[u8]) -> Option<String> {
    let mut out = Vec::with_capacity(text.len());
    let mut i = 0;
    while i < text.len() {
        let hex = (text[i] == b'%').then(|| text.get(i + 1..i + 3)).flatten();
        let byte = hex.and_then(|h| u8::from_str_radix(std::str::from_utf8(h).ok()?, 16).ok());
        out.push(byte.unwrap_or(text[i]));
        i += if byte.is_some() { 3 } else { 1 };
    }
    String::from_utf8(out).ok()
}

/// Splits long lists, as Linux limits how long one command may be.
fn in_batches(names: &[String]) -> impl Iterator<Item = &[String]> {
    names.chunks(40)
}

impl Ssh {
    fn trash_script(&self, device: &Device, script: &str, args: &[&str]) -> Result<Vec<u8>, SshError> {
        self.file_script(device, &format!("{TO_TRASH}{script}"), args, b"")
    }

    pub fn trash(&self, device: &Device, folder: &str, names: &[String]) -> Result<TrashResult, SshError> {
        check_path(folder)?;
        names.iter().try_for_each(|n| check_name(n))?;
        let mut result = TrashResult::default();
        for batch in in_batches(names) {
            let args: Vec<String> = std::iter::once(folder.to_string())
                .chain(batch.iter().flat_map(|n| [n.clone(), trash_name(n), encode(&full_path(folder, n))]))
                .collect();
            let output = self.trash_script(device, TRASH, &args.iter().map(String::as_str).collect::<Vec<_>>())?;
            let output = String::from_utf8_lossy(&output).into_owned();
            let mut fields = output.split('\0');
            for name in batch {
                let code = fields.next().and_then(|c| c.parse().ok()).unwrap_or(1);
                let used = fields.next().unwrap_or("").to_string();
                match code {
                    0 => result.moved.push(Trashed { trash_name: used, from: full_path(folder, name) }),
                    code => result.failed.push(failure(name, code)),
                }
            }
        }
        Ok(result)
    }

    /// Deletes without the trash. For items the trash can't take, after asking the user.
    pub fn delete_forever(&self, device: &Device, folder: &str, names: &[String]) -> Result<Vec<Failure>, SshError> {
        check_path(folder)?;
        names.iter().try_for_each(|n| check_name(n))?;
        let mut failed = Vec::new();
        for batch in in_batches(names) {
            let args: Vec<&str> = std::iter::once(folder).chain(batch.iter().map(String::as_str)).collect();
            let output = self.trash_script(device, DELETE, &args)?;
            let output = String::from_utf8_lossy(&output).into_owned();
            let mut codes = output.split('\0');
            for name in batch {
                match codes.next().and_then(|c| c.parse().ok()).unwrap_or(1) {
                    0 => {}
                    code => failed.push(failure(name, code)),
                }
            }
        }
        Ok(failed)
    }

    /// Newest first.
    pub fn list_trash(&self, device: &Device) -> Result<Vec<TrashItem>, SshError> {
        let output = self.trash_script(device, LIST, &[])?;
        let fields: Vec<&[u8]> = output.split(|b| *b == 0).collect();
        let text = |b: &[u8]| std::str::from_utf8(b).ok().map(String::from);
        let mut items: Vec<TrashItem> = fields
            .chunks_exact(4)
            .filter_map(|f| {
                Some(TrashItem { trash_name: text(f[0])?, from: decode(f[1])?, deleted: text(f[2])?, is_folder: f[3] == b"d" })
            })
            .collect();
        items.sort_by(|a, b| b.deleted.cmp(&a.deleted).then_with(|| a.from.cmp(&b.from)));
        Ok(items)
    }

    /// Puts items back to `from`, and returns those that stay in the trash.
    pub fn put_back(&self, device: &Device, items: &[Trashed]) -> Result<Vec<Failure>, SshError> {
        for item in items {
            check_name(&item.trash_name)?;
            check_path(&item.from)?;
        }
        let mut failed = Vec::new();
        for batch in items.chunks(40) {
            let args: Vec<&str> = batch.iter().flat_map(|i| [i.trash_name.as_str(), i.from.as_str()]).collect();
            let output = self.trash_script(device, PUT_BACK, &args)?;
            let output = String::from_utf8_lossy(&output).into_owned();
            let mut codes = output.split('\0');
            for item in batch {
                match codes.next().and_then(|c| c.parse().ok()).unwrap_or(1) {
                    0 => {}
                    code => failed.push(failure(&item.trash_name, code)),
                }
            }
        }
        Ok(failed)
    }

    /// Deletes these items from the trash for good, or everything in it when there are no names.
    pub fn empty_trash(&self, device: &Device, names: Option<&[String]>) -> Result<(), SshError> {
        let Some(names) = names else { return self.trash_script(device, EMPTY, &[]).map(drop) };
        names.iter().try_for_each(|n| check_name(n))?;
        for batch in in_batches(names) {
            self.trash_script(device, EMPTY, &batch.iter().map(String::as_str).collect::<Vec<_>>())?;
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn paths_survive_the_trash_format() {
        for path in ["/home/pi/a b", "/x/100% ü 🍓\nnew", "/it's/\"q\"/[x]=y"] {
            let encoded = encode(path);
            assert!(encoded.is_ascii() && !encoded.contains([' ', '\n']), "{encoded}");
            assert_eq!(decode(encoded.as_bytes()).unwrap(), path);
        }
        assert_eq!(decode(b"/50%/a%2").unwrap(), "/50%/a%2");
    }

    #[test]
    fn long_names_leave_room_in_the_trash() {
        let name = trash_name(&"ü".repeat(127));
        assert!(name.len() <= 200 && name.chars().all(|c| c == 'ü'));
    }
}
