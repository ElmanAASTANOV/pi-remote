//! The people who have an account on the device.

use crate::devices::Device;
use crate::ssh::{ErrorKind, Ssh, SshError};

const BUSY: i32 = 44;

// One tagged line per fact. src/probe/users.ts reads them.
const LIST: &str = r#"
PATH="$PATH:/usr/sbin:/sbin"
min=$(awk '$1 == "UID_MIN" { print $2 }' /etc/login.defs 2>/dev/null)
echo "me:$(id -un)"
sudo -n true 2>/dev/null && echo admin:me
command -v useradd >/dev/null && echo tool:useradd
getent passwd | head -n 5000 | while IFS=: read -r name x uid gid about home shell; do
  [ "$uid" = 0 ] || { [ "$uid" -ge "${min:-1000}" ] && [ "$uid" -lt 60000 ]; } || continue
  printf 'user:%s:%s:%s:%s:%s:%s\n' "$name" "$uid" "$home" "$shell" "$(id -nG "$name" 2>/dev/null)" "$about"
done
who 2>/dev/null | awk '{ print "in:" $1 }' | sort -u
ps -eo user:64= 2>/dev/null | sort | uniq -c | awk '{ print "runs:" $2 ":" $1 }'
exit 0
"#;

/// Groups that let somebody use the pins, the camera, sound and so on of a Pi, as its first user can.
const ADD: &str = r#"
PATH="$PATH:/usr/sbin:/sbin"
id -- "$1" >/dev/null 2>&1 && exit 17
sh=/bin/bash; [ -x $sh ] || sh=/bin/sh
useradd -m -s $sh -c "$2" -- "$1" || exit
if ! { printf '%s:' "$1"; cat; } | chpasswd; then userdel -r -- "$1" 2>/dev/null; exit 45; fi
for g in dialout audio video plugdev input render netdev gpio i2c spi; do
  getent group $g >/dev/null && usermod -aG $g -- "$1"
done
[ "$3" = admin ] || exit 0
for g in sudo wheel; do getent group $g >/dev/null && { usermod -aG $g -- "$1"; exit; }; done
exit 46
"#;

const PASSWORD: &str = r#"
PATH="$PATH:/usr/sbin:/sbin"
id -- "$1" >/dev/null 2>&1 || exit 12
{ printf '%s:' "$1"; cat; } | chpasswd || exit 45
"#;

const ADMIN: &str = r#"
PATH="$PATH:/usr/sbin:/sbin"
id -- "$1" >/dev/null 2>&1 || exit 12
[ "$1" = "${SUDO_USER:-root}" ] && exit 41
for g in sudo wheel; do
  getent group $g >/dev/null || continue
  if [ "$2" = yes ]; then usermod -aG $g -- "$1"; exit; fi
  id -nG -- "$1" | tr ' ' '\n' | grep -qx $g && { gpasswd -d "$1" $g >/dev/null || exit; }
done
[ "$2" = yes ] && exit 46
sudo -l -U "$1" 2>/dev/null | grep -q 'may run' && exit 47
exit 0
"#;

/// Deletes the home folder only if it is the user's own and nobody else lives in it.
const DELETE: &str = r#"
PATH="$PATH:/usr/sbin:/sbin"
uid=$(id -u -- "$1" 2>/dev/null) || exit 12
[ "$uid" = 0 ] || [ "$1" = "${SUDO_USER:-root}" ] && exit 41
runs() { ps -o pid= -u "$uid" 2>/dev/null | wc -l; }
if [ "$(runs)" -gt 0 ]; then
  [ "$3" = end ] || { runs >&2; exit 44; }
  loginctl terminate-user "$1" 2>/dev/null
  pkill -TERM -u "$uid"; sleep 1; pkill -KILL -u "$uid"; sleep .3
fi
home=$(getent passwd "$1" | cut -d: -f6)
if [ "$2" = files ]; then
  case $home in /home/?*) ;; *) exit 48 ;; esac
  case $home in *..*) exit 48 ;; esac
  [ "$(getent passwd | cut -d: -f6 | grep -cE "^$home(/|\$)")" = 1 ] || exit 48
  [ ! -e "$home" ] || [ "$(stat -c %u -- "$home")" = "$uid" ] || exit 48
  crontab -r -u "$1" 2>/dev/null
  userdel -r -- "$1" 2>/dev/null
  id -- "$1" >/dev/null 2>&1 && exit 1
  exit 0
fi
userdel -- "$1"
"#;

/// What Linux allows as a name everywhere.
fn check_user(name: &str) -> Result<(), SshError> {
    let first = name.bytes().next().is_some_and(|b| b.is_ascii_lowercase() || b == b'_');
    let rest = name.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_' || b == b'-');
    if first && rest && name.len() <= 32 {
        return Ok(());
    }
    Err(SshError::other("A user name has small letters, digits, - and _, and starts with a letter"))
}

fn check_password(password: &str) -> Result<(), SshError> {
    if password.is_empty() || password.contains(['\n', '\0']) {
        return Err(SshError::other("Type a password"));
    }
    Ok(())
}

impl Ssh {
    pub fn users(&self, device: &Device) -> Result<String, SshError> {
        let output = self.script(device, LIST, &[], b"")?;
        Ok(String::from_utf8_lossy(&output.stdout).into_owned())
    }

    fn user_script(&self, device: &Device, script: &str, args: &[&str], input: &[u8]) -> Result<(), SshError> {
        let output = self.script(device, script, args, input)?;
        let stderr = String::from_utf8_lossy(&output.stderr);
        let message = match output.status.code() {
            Some(0) => return Ok(()),
            Some(12) => return Err(SshError::missing("This user no longer exists on the device")),
            Some(17) => return Err(SshError::new(ErrorKind::Exists, "There is already a user with this name")),
            Some(41) => "The app needs this user to reach the device, so it can't change that",
            Some(BUSY) => return Err(SshError::new(ErrorKind::Changed, stderr.trim())),
            Some(45) => "The device did not take this password. Try a longer one",
            Some(46) => "This device has no group for administrators",
            Some(47) => "This user is still an administrator, because a file in /etc/sudoers.d says so",
            Some(48) => "The home folder is not only this user's own, so the app does not delete it. Delete the user and keep the files",
            _ => return Err(SshError::other(stderr.trim())),
        };
        Err(SshError::other(message))
    }

    pub fn add_user(&self, device: &Device, name: &str, about: &str, password: &str, admin: bool) -> Result<(), SshError> {
        check_user(name)?;
        check_password(password)?;
        if about.contains([':', ',', '\n']) {
            return Err(SshError::other("The full name can't contain : or ,"));
        }
        self.user_script(device, ADD, &[name, about, if admin { "admin" } else { "" }], format!("{password}\n").as_bytes())
    }

    pub fn set_user_password(&self, device: &Device, name: &str, password: &str) -> Result<(), SshError> {
        check_password(password)?;
        self.user_script(device, PASSWORD, &[name], format!("{password}\n").as_bytes())
    }

    pub fn set_admin(&self, device: &Device, name: &str, admin: bool) -> Result<(), SshError> {
        self.user_script(device, ADMIN, &[name, if admin { "yes" } else { "no" }], b"")
    }

    /// Fails with "changed" and the number of programs if some of them still run, unless told to end them.
    pub fn delete_user(&self, device: &Device, name: &str, with_files: bool, end_programs: bool) -> Result<(), SshError> {
        self.user_script(device, DELETE, &[name, if with_files { "files" } else { "" }, if end_programs { "end" } else { "" }], b"")
    }
}
