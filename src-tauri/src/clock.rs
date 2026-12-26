//! The date, the time and the time zone of the device.

use crate::devices::Device;
use crate::ssh::{now_ms, Ssh, SshError};

// One tagged line per fact. src/probe/time.ts reads them. The time comes last, so it is fresh when it arrives.
const FACTS: &str = r#"
PATH="$PATH:/usr/sbin:/sbin"
if [ "$1" = all ]; then
  if command -v timedatectl >/dev/null; then
    timedatectl show 2>/dev/null | sed -n 's/^\(CanNTP\|NTP\|NTPSynchronized\)=/\1:/p'
    timedatectl list-timezones 2>/dev/null | sed 's/^/tz:/'
  else
    awk '!/^#/ { print "tz:" $3 }' /usr/share/zoneinfo/zone.tab 2>/dev/null | sort
  fi
  for f in /sys/class/rtc/rtc*; do [ -e "$f" ] && echo rtc:yes && break; done
fi
z=$(readlink /etc/localtime)
case $z in */zoneinfo/*) ;; *) z=$(cat /etc/timezone 2>/dev/null) ;; esac
echo "zone:${z##*/zoneinfo/}"
date '+now:%s.%N %z'
"#;

/// cron keeps the zone it started with, so it has to start again. Its running jobs go on.
const ZONE: &str = r#"
[ -f "/usr/share/zoneinfo/$1" ] || exit 12
timedatectl set-timezone "$1" 2>/dev/null || ln -sfn "/usr/share/zoneinfo/$1" /etc/localtime || exit
[ ! -f /etc/timezone ] || printf '%s\n' "$1" > /etc/timezone
for s in cron crond; do systemctl try-restart $s 2>/dev/null; done
exit 0
"#;

const AUTO: &str = r#"
command -v timedatectl >/dev/null || exit 45
[ "$1" = false ] || timedatectl show | grep -q '^CanNTP=yes' || exit 45
timedatectl set-ntp "$1"
"#;

/// Asking for the state first wakes up the service that sets the time. A slow Pi needs a second for that,
/// so a time of the Mac moves on by what has passed since the script began.
const SET: &str = r#"
PATH="$PATH:/usr/sbin:/sbin"
up() { cut -d' ' -f1 /proc/uptime; }
began=$(up); to=$1; own=
if [ -d /run/systemd/system ] && s=$(timedatectl show 2>/dev/null); then
  case $s in *"
NTP=yes"*) exit 46 ;; esac
  own=yes
fi
case $to in @*) to=$(echo "${to#@} $began $(up)" | awk '{ printf "@%.2f", $1 + $3 - $2 }') ;; esac
if [ "$own" ]; then timedatectl set-time "$to"; exit; fi
date -s "$to" >/dev/null || exit
hwclock -w 2>/dev/null
exit 0
"#;

fn is_zone(name: &str) -> bool {
    let fine = |b: u8| b.is_ascii_alphanumeric() || b"_+-/".contains(&b);
    name.bytes().all(fine) && name.as_bytes().first().is_some_and(u8::is_ascii_alphabetic)
}

/// "2026-12-26 20:26:00". A 32-bit Pi can't count beyond January 2038.
fn is_time(text: &str) -> bool {
    let shape = text.len() == 19 && text.bytes().zip(b"0000-00-00 00:00:00").all(|(b, s)| if *s == b'0' { b.is_ascii_digit() } else { b == *s });
    shape && ("2000".."2038").contains(&&text[..4])
}

impl Ssh {
    /// `all` adds how the time gets set and the zones the device knows, which takes longer.
    pub fn time_facts(&self, device: &Device, all: bool) -> Result<String, SshError> {
        let output = self.script(device, FACTS, &[if all { "all" } else { "" }], b"")?;
        Ok(String::from_utf8_lossy(&output.stdout).into_owned())
    }

    fn time_script(&self, device: &Device, script: &str, arg: &str) -> Result<(), SshError> {
        let output = self.script(device, script, &[arg], b"")?;
        let stderr = String::from_utf8_lossy(&output.stderr);
        Err(match output.status.code() {
            Some(0) => return Ok(()),
            Some(12) => SshError::missing("The device does not know this time zone"),
            Some(45) => SshError::other("This device has no program that sets the time from the internet. On Raspberry Pi OS and Debian, systemd-timesyncd does that"),
            Some(46) => SshError::other("The device sets its time from the internet. Turn that off first"),
            _ => SshError::other(stderr.trim()),
        })
    }

    pub fn set_time_zone(&self, device: &Device, zone: &str) -> Result<(), SshError> {
        if !is_zone(zone) {
            return Err(SshError::other("This is not the name of a time zone"));
        }
        self.time_script(device, ZONE, zone)
    }

    /// Turns setting the time from the internet on or off.
    pub fn set_auto_time(&self, device: &Device, on: bool) -> Result<(), SshError> {
        self.time_script(device, AUTO, if on { "true" } else { "false" })
    }

    /// `to` is a date and time in the device's own zone. Without it, the device gets the time of this Mac.
    pub fn set_clock(&self, device: &Device, to: Option<&str>) -> Result<(), SshError> {
        match to {
            Some(to) if !is_time(to) => Err(SshError::other("Choose a date between 2000 and 2037")),
            Some(to) => self.time_script(device, SET, to),
            None => {
                let now = now_ms();
                self.time_script(device, SET, &format!("@{}.{:03}", now / 1000, now % 1000))
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn takes_only_zones_and_times() {
        assert!(is_zone("Europe/Berlin") && is_zone("America/Argentina/Buenos_Aires") && is_zone("Etc/GMT+5"));
        assert!(!is_zone("") && !is_zone("/etc/passwd") && !is_zone("../x") && !is_zone("Europe/../x") && !is_zone("a b"));
        assert!(is_time("2026-12-26 20:26:00") && is_time("2037-12-31 23:59:59"));
        assert!(!is_time("2038-01-01 00:00:00") && !is_time("1999-12-31 00:00:00") && !is_time("2026-12-26") && !is_time("2026-12-26 20:26:0x") && !is_time("tomorrow"));
    }
}
