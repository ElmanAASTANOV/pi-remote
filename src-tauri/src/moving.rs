//! Moves files and folders from one folder to another. Nothing on the way is ever replaced or deleted.

use crate::devices::Device;
use crate::files::{check_name, check_path, error_for, DENY};
use crate::ssh::{Ssh, SshError};
use crate::trash::{Failure, TO_TRASH};

// $1 from, $2 to, then the old and the new name of each item. Prints a code and what mv says for each.
const MOVE: &str = r#"
real "$2" || exit 12
to=$r
real "$1" || exit 12
from=$r
[ -w "$from/" ] || deny "$from"
[ -w "$to/" ] || deny "$to"
shift 2
while [ $# -gt 0 ]; do
  says=
  guard "$from" "$1"; c=$?
  if [ $c = 0 ] && ! [ -L "$from/$1" ]; then case "$to/" in "$from/$1/"*) c=22 ;; esac; fi
  if [ $c = 0 ] && { [ -e "$to/$2" ] || [ -L "$to/$2" ]; }; then c=17; fi
  if [ $c = 0 ]; then
    says=$(mv -nT -- "$from/$1" "$to/$2" 2>&1)
    # Whatever mv says, it only worked if the item is no longer at its old place.
    if [ -e "$from/$1" ] || [ -L "$from/$1" ]; then
      if [ -e "$to/$2" ]; then c=26; else c=1; fi
    fi
  fi
  printf '%s\0%s\0' "$c" "$says"
  shift 2
done
"#;

fn failure(name: &str, code: i32, says: &str) -> Failure {
    let e = match code {
        22 => SshError::other("A folder can't move into itself"),
        26 => SshError::other(format!("Only a part of it could be copied to the other disk. The original is still whole. {says}").trim()),
        27 => SshError::other("This is a mounted disk, so it stays where it is"),
        28 => SshError::other("This folder holds your home folder or the Trash, so it stays where it is"),
        _ if says.contains("Permission denied") || says.contains("Operation not permitted") => error_for(13, "").unwrap(),
        _ => error_for(code, says).unwrap_or_else(|| SshError::other(if says.is_empty() { "The device could not move this" } else { says })),
    };
    Failure { name: name.to_string(), kind: e.kind, message: e.message }
}

impl Ssh {
    /// `items` holds the old and the new name of each. Returns those that had to stay.
    pub fn move_items(&self, device: &Device, folder: &str, to: &str, items: &[(String, String)]) -> Result<Vec<Failure>, SshError> {
        check_path(folder)?;
        check_path(to)?;
        items.iter().try_for_each(|(old, new)| check_name(old).and_then(|()| check_name(new)))?;
        let mut failed = Vec::new();
        for batch in items.chunks(40) {
            let args: Vec<&str> = [folder, to].into_iter().chain(batch.iter().flat_map(|(old, new)| [old.as_str(), new.as_str()])).collect();
            let output = self.file_script(device, &format!("{TO_TRASH}{DENY}{MOVE}"), &args, b"")?;
            let output = String::from_utf8_lossy(&output).into_owned();
            let mut fields = output.split('\0');
            for (old, _) in batch {
                let code = fields.next().and_then(|c| c.parse().ok()).unwrap_or(1);
                let says = fields.next().unwrap_or_default().trim();
                if code != 0 {
                    failed.push(failure(old, code, says));
                }
            }
        }
        Ok(failed)
    }
}
