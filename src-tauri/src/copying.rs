//! Copies files and folders on the device, also from one disk to another. The bytes never leave the device. Everything
//! first lands in a hidden folder next to the goal and only moves into place once all of it is there, so a stopped copy
//! leaves nothing behind. Nothing is ever replaced. A move to another disk takes the old one away only at the very end.
//!
//! Every clean-up below spells out the fixed part of that folder's name, so it can only ever hit such a folder.

use crate::devices::Device;
use crate::files::{check_name, check_path, error_for, DENY};
use crate::ssh::{fnv1a, now_ms, Ssh, SshError};
use crate::trash::{Failure, TO_TRASH};
use crate::upload::Job;
use serde::Deserialize;

/// $1 from, $2 to, $3 a number for the hidden folder, $4 "copy" or "move", $5 "create" if the goal may be made, then the
/// old and the new name of each item. Prints records that end with a zero byte: t<bytes in all>, p<bytes done>, then
/// r<code> and what cp said for each item, z at the end, or x<code> and why nothing could start.
///
/// It lets all other programs go first. How far it is comes from the kernel's own count for cp, which costs next to nothing.
const COPY: &str = r#"
exec 3<&0 </dev/null
fail() { printf 'x%s\0%s\0' "$1" "$2"; exit 0; }
no() { fail 13 "helper=$(helper "$1")"; }
[ "$5" = create ] && mkdir -p -- "$2" 2>/dev/null
real "$2" || fail 12; to=$r
real "$1" || fail 12; from=$r
[ -w "$to/" ] || no "$to"
[ "$4" = copy ] || [ -w "$from/" ] || no "$from"
n=$3; how=$4; shift 5
tmp="$to/.pi-remote-copy-${n:?}"
renice -n 10 -p $$ >/dev/null 2>&1; ionice -c 2 -n 7 -p $$ 2>/dev/null
cp=; tell=; watch=; late=
clean() {
  chmod -R u+rwX -- "$tmp" 2>/dev/null
  rm -rf -- "$to/.pi-remote-copy-${n:?}"
}
stop() { trap '' HUP INT TERM; [ "$cp" ] && kill "$cp" 2>/dev/null && wait "$cp" 2>/dev/null; [ "$tell" ] && kill "$tell" 2>/dev/null; clean; exit 1; }
trap stop HUP INT TERM PIPE
# The input ends when nobody waits for us any more.
{ while read -r _; do :; done; kill -TERM $$; } <&3 >/dev/null 2>&1 &
watch=$!
exec 3<&-

# Why an item can't be copied, as an exit code.
refused() {
  [ -e "$from/$1" ] || [ -L "$from/$1" ] || return 12
  if [ "$how" = move ]; then guard "$from" "$1" || return; fi
  [ -L "$from/$1" ] && return 0
  case "$to/" in "$from/$1/"*) return 22 ;; esac
  case $(stat -f -c %T -- "$from/$1") in proc|sysfs|devpts|cgroup*|debugfs|tracefs|securityfs|configfs) return 30 ;; esac
  return 0
}
size() { s=$(du -xsb -- "$from/$1" 2>/dev/null); s=${s%%[!0-9]*}; echo "${s:-0}"; }
total=0; sizes=; i=0
for name; do
  i=$((i + 1)); [ $((i % 2)) = 1 ] || continue
  s=0; refused "$name" && s=$(size "$name")
  total=$((total + s)); sizes="$sizes$s "
done
printf 't%s\0' "$total"
[ "$total" -lt "$(($(stat -f -c '%a * %S' -- "$to/")))" ] || { kill "$watch" 2>/dev/null; fail 32; }
mkdir -- "$tmp" 2>/dev/null || { kill "$watch" 2>/dev/null; no "$to"; }

# Disks for Windows and cameras know no owners, rights or links.
plain=; case $(stat -f -c %T -- "$to/") in msdos|vfat|exfat|fuseblk|ntfs*|cifs|smb*|UNKNOWN*) plain=yes ;; esac
# Within one disk cp may leave up to 2 GB at a time to the kernel, and nobody could see how far it is. ext4 gains nothing by it.
steps=; case $(stat -f -c %T -- "$to/") in ext*) cp --reflink=never --help >/dev/null 2>&1 && steps=--reflink=never ;; esac
# Runs on its own and becomes cp, so its number is cp's: a stop ends cp itself, and the count below is cp's own.
put() {
  if [ "$plain" ]; then exec cp -PRx --preserve=timestamps -- "$1" "$2"; else exec cp -ax $steps -- "$1" "$2"; fi
}
base=0
one() {
  says=
  refused "$1" || return
  [ -e "$to/$2" ] || [ -L "$to/$2" ] && return 17
  put "$from/$1" "$tmp/item" 2> "$tmp/says" &
  cp=$!
  (
    while sleep 0.4 </dev/null >/dev/null 2>&1; do
      w=; while read -r k v; do [ "$k" != wchar: ] || w=$v; done 2>/dev/null < "/proc/$cp/io"
      [ "$w" ] || exit
      printf 'p%s\0' "$((base + w))"
    done
  ) 2>/dev/null &
  tell=$!
  wait "$cp"; c=$?
  cp=; kill "$tell" 2>/dev/null; wait "$tell" 2>/dev/null; tell=
  says=$(head -c 500 -- "$tmp/says" 2>/dev/null)
  if [ $c != 0 ]; then
    chmod -R u+rwX -- "$tmp/item" 2>/dev/null; rm -rf -- "$to/.pi-remote-copy-${n:?}/item"
    return 1
  fi
  # Only once it is safe on the other disk may the old one go. This can take long, so it comes while a stop is still easy.
  [ "$how" = copy ] || sync -f -- "$to/" 2>/dev/null || sync
  # From here on a stop waits until this item is whole at one place.
  trap 'late=yes' HUP INT TERM PIPE
  # A folder that its owner may not write to can't change its place either.
  mode=; if [ -d "$tmp/item" ] && ! [ -L "$tmp/item" ] && ! [ -w "$tmp/item" ]; then mode=$(stat -c %a -- "$tmp/item"); chmod u+w -- "$tmp/item"; fi
  mv -nT -- "$tmp/item" "$to/$2" 2>/dev/null
  if [ -e "$tmp/item" ] || [ -L "$tmp/item" ]; then return 17; fi
  [ "$mode" ] && chmod -- "$mode" "$to/$2"
  [ "$how" = move ] || return 0
  sync -f -- "$to/" 2>/dev/null || sync
  # Folders that nobody may write to would keep what they hold.
  [ -L "$from/$1" ] || [ ! -d "$from/$1" ] || find "$from/$1" -xdev -type d ! -writable -exec chmod u+w -- {} + 2>/dev/null
  says=$(rm -rf --one-file-system -- "$from/${1:?}" 2>&1) || return 31
}
while [ $# -gt 0 ]; do
  s=${sizes%% *}; sizes=${sizes#* }
  one "$1" "$2"; c=$?
  trap stop HUP INT TERM PIPE
  [ "$late" ] && stop
  base=$((base + s))
  printf 'p%s\0r%s\0%s\0' "$base" "$c" "$says"
  shift 2
done
trap '' HUP INT TERM PIPE
kill "$watch" 2>/dev/null
clean
printf 'z\0'
"#;

#[derive(Debug, Deserialize)]
pub struct CopyRequest {
    pub copy: u32,
    pub folder: String,
    pub to: String,
    /// The old and the new name of each.
    pub items: Vec<(String, String)>,
    #[serde(rename = "move")]
    pub moves: bool,
    /// Make the goal if it isn't there yet.
    pub create: bool,
}

fn error_of(code: i32, says: &str) -> SshError {
    match code {
        22 => SshError::other("A folder can't go into itself"),
        27 => SshError::other("This is a mounted disk, so it stays where it is. You can copy it."),
        28 => SshError::other("This folder holds your home folder or the Trash, so it stays where it is"),
        30 => SshError::other("The system makes this up as you look at it, so there is nothing to copy"),
        31 => SshError::other(format!("All of it is at the new place, but the old one could not be deleted. {says}").trim()),
        32 => SshError::other("There is not enough space on that disk"),
        _ if says.contains("Permission denied") || says.contains("Operation not permitted") => error_for(13, says).unwrap(),
        _ if says.contains("File too large") => SshError::other("The file system of that disk takes no file of 4 GB or more"),
        _ if says.contains("Invalid argument") => SshError::other("That disk does not take this name"),
        _ => error_for(code, says).unwrap_or_else(|| SshError::other(if says.is_empty() { "The device could not copy this" } else { says })),
    }
}

/// Takes the records as they come, in whatever pieces.
#[derive(Default)]
struct Reading {
    waiting: Vec<u8>,
    total: u64,
    /// Set by r and x: the next record says why.
    code: Option<(bool, i32)>,
    results: Vec<(i32, String)>,
    failed: Option<SshError>,
    ended: bool,
}

impl Reading {
    fn take(&mut self, bytes: &[u8], mut on_done: impl FnMut(u64, u64)) {
        self.waiting.extend_from_slice(bytes);
        while let Some(at) = self.waiting.iter().position(|b| *b == 0) {
            let rest = self.waiting.split_off(at + 1);
            let record = String::from_utf8_lossy(&self.waiting[..at]).into_owned();
            self.waiting = rest;
            if let Some((whole, code)) = self.code.take() {
                match whole {
                    true => self.failed = Some(error_of(code, record.trim())),
                    false => self.results.push((code, record.trim().to_string())),
                }
                continue;
            }
            let number = record.get(1..).and_then(|n| n.parse::<u64>().ok()).unwrap_or(0);
            match record.as_bytes().first() {
                Some(b't') => self.total = number,
                Some(b'p') => on_done(number.min(self.total), self.total),
                Some(b'r') => self.code = Some((false, number as i32)),
                Some(b'x') => self.code = Some((true, number as i32)),
                Some(b'z') => self.ended = true,
                _ => {}
            }
        }
    }
}

impl Ssh {
    /// Copies or moves each item under its new name. Returns those that did not arrive.
    pub fn copy_items(&self, device: &Device, job: &Job, request: &CopyRequest, progress: impl Fn(u64, u64)) -> Result<Vec<Failure>, SshError> {
        let CopyRequest { folder, to, items, moves, create, .. } = request;
        check_path(folder)?;
        check_path(to)?;
        items.iter().try_for_each(|(old, new)| check_name(old).and_then(|()| check_name(new)))?;
        let mut failed = Vec::new();
        let mut before = 0;
        for batch in items.chunks(40) {
            let number = format!("{:016x}", fnv1a(&format!("{}{:?}{to}{before}", now_ms(), std::thread::current().id())));
            let mut args = vec![folder.as_str(), to, &number, if *moves { "move" } else { "copy" }, if *create { "create" } else { "existing" }];
            args.extend(batch.iter().flat_map(|(old, new)| [old.as_str(), new.as_str()]));
            let mut reading = Reading::default();
            let end = self.stream(device, job, &format!("{TO_TRASH}{DENY}{COPY}"), &args, |bytes| {
                reading.take(bytes, |done, total| progress(before + done, before + total));
            });
            if let Some(e) = reading.failed {
                return Err(e);
            }
            if !reading.ended {
                return Err(end.err().unwrap_or_else(|| SshError::other("The copy stopped half way. Nothing of it was kept.")));
            }
            before += reading.total;
            for ((name, _), (code, says)) in batch.iter().zip(&reading.results) {
                if *code != 0 {
                    let e = error_of(*code, says);
                    failed.push(Failure { name: name.clone(), kind: e.kind, message: e.message });
                }
            }
        }
        Ok(failed)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ssh::ErrorKind;

    #[test]
    fn reads_records_in_any_pieces() {
        let text = b"t100\0p40\0p250\0r0\0\0r1\0cp: x: No space left on device\0z\0";
        for size in [1, 3, 7, 100] {
            let mut reading = Reading::default();
            let mut seen = Vec::new();
            for piece in text.chunks(size) {
                reading.take(piece, |done, total| seen.push((done, total)));
            }
            assert_eq!(seen, [(40, 100), (100, 100)]);
            assert!(reading.ended && reading.failed.is_none());
            assert_eq!(reading.results.len(), 2);
            assert!(error_of(1, &reading.results[1].1).message.contains("no space left"));
        }
        let mut reading = Reading::default();
        reading.take(b"x13\0helper=anna\0", |_, _| {});
        let e = reading.failed.unwrap();
        assert_eq!((e.kind, e.helper.as_deref()), (ErrorKind::Denied, Some("anna")));
    }
}
