//! Lets the processor of a Raspberry Pi run a little faster than normal, by at most 5 percent.
//!
//! The app never touches a voltage. A new speed first runs on trial: the firmware takes `tryboot.txt` instead of
//! `config.txt` for one single start. If the device hangs, the next start is a normal one again. Only a speed that
//! passed a test under full load gets into `config.txt`.

use crate::devices::Device;
use crate::ssh::{Ssh, SshError};
use serde::Serialize;

/// More is not on offer, whatever the screen asks for.
pub const MOST_PERCENT: u32 = 5;
/// Too warm to begin with, in degrees. At 80 the chip slows itself down.
const TOO_WARM: f32 = 70.0;

/// The normal speeds in MHz, from Raspberry Pi's own table. A Pi 4 has one of two, by its board and firmware.
const MODELS: &[(&str, &[u32])] = &[
    ("Raspberry Pi Zero", &[1000]),
    ("Raspberry Pi 400", &[1800]),
    ("Raspberry Pi 4", &[1500, 1800]),
    ("Raspberry Pi Compute Module 4", &[1500, 1800]),
    ("Raspberry Pi 5", &[2400]), // also the 500
    ("Raspberry Pi Compute Module 5", &[2400]),
    ("Raspberry Pi 3 Model A Plus", &[1400]),
    ("Raspberry Pi 3 Model B Plus", &[1400]),
    ("Raspberry Pi 3 Model B", &[1200]),
    ("Raspberry Pi Compute Module 3", &[1200]),
    ("Raspberry Pi 2", &[900]),
    ("Raspberry Pi Model", &[700]),
];

const FILES: &str = r#"
PATH=$PATH:/usr/sbin:/sbin
for c in /boot/firmware/config.txt /boot/config.txt ''; do [ -f "$c" ] && break; done
b=${c%/*}
mark='# Pi Remote speed'
ours() { sed -n "s/^$mark begin: +\([0-9]*\)% of \([0-9]*\).*/\1 \2/p" "$1" 2>/dev/null | tail -n 1; }
without() { awk -v m="$mark" 'index($0, m " begin") == 1 { skip = 1 } !skip { print } index($0, m " end") == 1 { skip = 0 }' "$1"; }
"#;

const FACTS: &str = r#"
echo "model:$(tr -d '\000' < /sys/firmware/devicetree/base/model 2>/dev/null)"
f=/sys/devices/system/cpu/cpu0/cpufreq/cpuinfo_max_freq
[ -r $f ] && echo "most:$(cat $f)"
if [ -r /sys/class/thermal/thermal_zone0/temp ]; then echo "milli:$(cat /sys/class/thermal/thermal_zone0/temp)"
else vcgencmd measure_temp 2>/dev/null | sed -n 's/^temp=\([0-9.]*\).*/heat:\1/p'; fi
vcgencmd get_throttled 2>/dev/null | sed -n 's/^throttled=0x/power:/p'
[ -n "$c" ] || exit 0
echo config:yes
echo "ours:$(ours "$c")"
without "$c" | tr -d '\r' | grep -E '^[[:space:]]*(arm_freq|over_voltage|over_voltage_delta|force_turbo|gpu_freq|core_freq|sdram_freq)=' | sed 's/^[[:space:]]*/hand:/'
grep -Eq '^[[:space:]]*(tryboot_a_b|boot_partition)=' "$b/autoboot.txt" 2>/dev/null && echo switched:yes
if [ -f "$b/tryboot.txt" ]; then
  if [ -n "$(ours "$b/tryboot.txt")" ]; then echo "trial:$(ours "$b/tryboot.txt")"; else echo taken:yes; fi
fi
exit 0
"#;

/// In front of all that changes something.
const ONLY_ROOT: &str = "\n[ \"$(id -u)\" = 0 ] || exit 43\n";

/// $1 percent, $2 normal speed, $3 new speed
const TRY: &str = r#"
[ -n "$c" ] || exit 40
{
  without "$c"
  printf '%s begin: +%s%% of %s MHz. Pi Remote wrote these lines, change them there.\n[all]\narm_freq=%s\n%s end\n' "$mark" "$1" "$2" "$3" "$mark"
} > "$b/tryboot.txt.new" && sync && [ "$(ours "$b/tryboot.txt.new")" = "$1 $2" ] && mv -f "$b/tryboot.txt.new" "$b/tryboot.txt" && sync && exit 0
rm -f "$b/tryboot.txt.new"
exit 41
"#;

// config.txt changes in one step, so a power cut in between can't leave half a file.
const KEEP: &str = r#"
[ -n "$(ours "$b/tryboot.txt")" ] || exit 42
cp "$c" "$b/config.txt.before-speed" && mv -f "$b/tryboot.txt" "$c" && sync || exit 41
"#;

const DROP: &str = r#"
[ -z "$(ours "$b/tryboot.txt")" ] || rm -f "$b/tryboot.txt"
sync
"#;

const NORMAL: &str = r#"
[ -z "$(ours "$b/tryboot.txt")" ] || rm -f "$b/tryboot.txt"
[ -n "$(ours "$c")" ] || exit 0
without "$c" > "$b/config.txt.new" && sync && [ -s "$b/config.txt.new" ] && mv -f "$b/config.txt.new" "$c" && sync && exit 0
rm -f "$b/config.txt.new"
exit 41
"#;

// Every core counts the same data again and again. A chip that runs too fast gets a wrong sum long before it breaks.
const TEST: &str = r#"
PATH=$PATH:/usr/sbin:/sbin
good='080acf35a507ac9849cfcba47dc2ad83e01b75663a516279c8b9d243b719643e  -'
up() { IFS=. read -r s _ < /proc/uptime; echo "$s"; }
end=$(( $(up) + $1 ))
work() {
  while :; do
    [ "$(head -c 16777216 /dev/zero | sha256sum)" = "$good" ] || { echo wrong; return; }
    [ "$(up)" -lt $end ] || return
  done
}
n=$(getconf _NPROCESSORS_ONLN)
while [ "$n" -gt 0 ]; do work & n=$((n - 1)); done
while [ "$(up)" -lt $end ]; do
  sleep 1
  if [ -r /sys/class/thermal/thermal_zone0/temp ]; then echo "milli:$(cat /sys/class/thermal/thermal_zone0/temp)"
  else vcgencmd measure_temp 2>/dev/null | sed -n 's/^temp=\([0-9.]*\).*/heat:\1/p'; fi
done
wait
vcgencmd get_throttled 2>/dev/null | sed -n 's/^throttled=0x/power:/p'
echo done
"#;
const TEST_SECONDS: &str = "20";

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Speed {
    /// What the maker set, in MHz.
    pub normal: u32,
    /// The highest speed the device uses now.
    pub now: u32,
    /// How much faster config.txt makes it, in percent.
    pub percent: u32,
    /// A speed on trial. If `now` is that speed, the device runs with it until its next start.
    pub trial: Option<u32>,
    pub heat: Option<f32>,
    pub most_percent: u32,
    /// Why the app can't change it right now.
    pub obstacle: Option<String>,
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Tested {
    /// The hottest it got.
    pub heat: Option<f32>,
    /// Why this speed is not safe here. None if all went well.
    pub problem: Option<String>,
}

/// What `vcgencmd get_throttled` says about the power supply: too weak now, or at some time since the start.
fn weak(bits: &str) -> bool {
    u32::from_str_radix(bits.trim(), 16).is_ok_and(|b| b & 0x1_0001 != 0)
}

fn faster(normal: u32, percent: u32) -> u32 {
    normal * (100 + percent.min(MOST_PERCENT)) / 100
}

fn close(a: u32, b: u32) -> bool {
    a.abs_diff(b) <= 4
}

fn values<'a>(text: &'a str, name: &'a str) -> impl Iterator<Item = &'a str> {
    text.lines().filter_map(move |l| l.strip_prefix(name)?.strip_prefix(':')).map(str::trim).filter(|v| !v.is_empty())
}

fn heats(text: &str) -> impl Iterator<Item = f32> + '_ {
    values(text, "milli").filter_map(|v| v.parse::<f32>().ok()).map(|v| v / 1000.0).chain(values(text, "heat").filter_map(|v| v.parse().ok()))
}

/// None if this is no Raspberry Pi whose normal speed the app knows.
fn judge(text: &str) -> Option<Speed> {
    let first = |name| values(text, name).next();
    let model = first("model")?;
    let known = MODELS.iter().find(|(name, _)| model.starts_with(name))?.1;
    let now = first("most")?.parse::<u32>().ok()? / 1000;
    let pair = |text: &str| text.split_once(' ').and_then(|(p, n)| Some((p.parse::<u32>().ok()?, n.parse::<u32>().ok()?)));
    let ours = first("ours").and_then(pair);
    let trial = first("trial").and_then(pair);
    let normal = [ours, trial].into_iter().flatten().map(|(_, n)| n).chain([now]).find(|n| known.contains(n));
    let hand: Vec<&str> = values(text, "hand").collect();
    let heat = heats(text).next();
    let obstacle = if !hand.is_empty() {
        Some(format!("Somebody set the speed by hand in config.txt ({}). The app leaves that alone.", hand.join(", ")))
    } else if normal.is_none() {
        Some(format!("The device runs at {now} MHz, which is not the normal speed of this model. The app leaves that alone."))
    } else if first("config").is_none() || first("switched").is_some() {
        Some("This system starts in a special way, so the app can't try a speed safely.".into())
    } else if first("taken").is_some() {
        Some("Another program is about to try a new start (tryboot.txt). Wait until it is done.".into())
    } else if first("power").is_some_and(weak) {
        Some("The power supply was too weak since the last start. Use a better one and restart, since a faster chip needs more.".into())
    } else if heat.is_some_and(|h| h >= TOO_WARM) {
        Some(format!("The chip is at {:.0} °C, too warm for more speed. Let it cool down, or give it a heatsink.", heat.unwrap_or_default()))
    } else {
        None
    };
    Some(Speed { normal: normal.unwrap_or(now), now, percent: ours.map_or(0, |(p, _)| p), trial: trial.map(|(p, _)| p), heat, most_percent: MOST_PERCENT, obstacle })
}

fn verdict(text: &str) -> Tested {
    let heat = heats(text).reduce(f32::max);
    let problem = if text.lines().any(|l| l == "wrong") {
        Some("The chip made a mistake in its sums at this speed.")
    } else if !text.lines().any(|l| l == "done") {
        Some("The test did not get to its end.")
    } else if values(text, "power").any(weak) {
        Some("The power supply is too weak for this speed.")
    } else if heat.is_some_and(|h| h >= 80.0) {
        Some("The chip got so hot that it has to slow down. More speed is of no use without better cooling.")
    } else {
        None
    };
    Tested { heat, problem: problem.map(Into::into) }
}

impl Ssh {
    fn not_root() -> SshError {
        SshError::other("Only root may change the speed of the processor")
    }

    /// Runs as root or not at all.
    fn change_speed(&self, device: &Device, script: &str, args: &[&str]) -> Result<String, SshError> {
        self.speed_script(device, &format!("{ONLY_ROOT}{script}"), args)
    }

    fn speed_script(&self, device: &Device, script: &str, args: &[&str]) -> Result<String, SshError> {
        let output = self.script(device, &format!("{FILES}{script}"), args, b"")?;
        match output.status.code() {
            Some(0) => Ok(String::from_utf8_lossy(&output.stdout).into_owned()),
            Some(43) => Err(Self::not_root()),
            Some(42) => Err(SshError::other("No speed is on trial")),
            _ => {
                let says = String::from_utf8_lossy(&output.stderr);
                Err(SshError::other(format!("The device can't change its config.txt, and nothing has changed. {}", says.lines().last().unwrap_or_default().trim()).trim_end()))
            }
        }
    }

    /// None if the device is no Raspberry Pi that the app knows.
    pub fn speed(&self, device: &Device) -> Result<Option<Speed>, SshError> {
        Ok(judge(&self.speed_script(device, FACTS, &[])?))
    }

    /// Restarts the device with a new speed, for this one start. Returns the number of the present start.
    pub fn try_speed(&self, device: &Device, percent: u32) -> Result<String, SshError> {
        if !(1..=MOST_PERCENT).contains(&percent) {
            return Err(SshError::other(format!("The app speeds a chip up by 1 to {MOST_PERCENT} percent only")));
        }
        let speed = self.speed(device)?.ok_or_else(|| SshError::other("The app does not know the normal speed of this device"))?;
        if let Some(why) = speed.obstacle {
            return Err(SshError::other(why));
        }
        self.change_speed(device, TRY, &[&percent.to_string(), &speed.normal.to_string(), &faster(speed.normal, percent).to_string()])?;
        self.leave(device, "trial")
    }

    /// Works all cores hard for 20 seconds.
    pub fn test_speed(&self, device: &Device) -> Result<Tested, SshError> {
        let output = self.script(device, &format!("{ONLY_ROOT}{TEST}"), &[TEST_SECONDS], b"")?;
        if output.status.code() == Some(43) {
            return Err(Self::not_root());
        }
        Ok(verdict(&String::from_utf8_lossy(&output.stdout)))
    }

    /// Makes the speed on trial the one for every start. Fails if the device does not run with it.
    pub fn keep_speed(&self, device: &Device) -> Result<(), SshError> {
        let speed = self.speed(device)?;
        if !speed.is_some_and(|s| s.trial.is_some_and(|p| (1..=MOST_PERCENT).contains(&p) && close(s.now, faster(s.normal, p)))) {
            return Err(SshError::other("The device does not run at the speed on trial"));
        }
        self.change_speed(device, KEEP, &[]).map(drop)
    }

    pub fn drop_trial(&self, device: &Device) -> Result<(), SshError> {
        self.change_speed(device, DROP, &[]).map(drop)
    }

    /// Goes back to the normal speed. That needs a restart.
    pub fn normal_speed(&self, device: &Device) -> Result<(), SshError> {
        self.change_speed(device, NORMAL, &[]).map(drop)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const ZERO: &str = "model:Raspberry Pi Zero 2 W Rev 1.0\nmost:1000000\nmilli:45100\npower:0\nconfig:yes\nours:\n";

    #[test]
    fn knows_when_it_may() {
        let speed = judge(ZERO).unwrap();
        assert_eq!((speed.normal, speed.now, speed.percent, speed.trial, speed.obstacle), (1000, 1000, 0, None, None));
        assert_eq!(judge("model:Some PC\nmost:3000000\n"), None);
        assert_eq!(judge("model:Raspberry Pi 6 Model B\nmost:3000000\n"), None);
        assert_eq!(judge("model:Raspberry Pi 4 Model B Rev 1.4\nmost:1800000\nconfig:yes").unwrap().normal, 1800);
        assert_eq!(judge("model:Raspberry Pi 400 Rev 1.0\nmost:1800000\nconfig:yes").unwrap().normal, 1800);
        assert_eq!(judge("model:Raspberry Pi 3 Model B Plus Rev 1.3\nmost:1400000\nconfig:yes").unwrap().obstacle, None);
    }

    #[test]
    fn knows_when_it_may_not() {
        let why = |more: &str| judge(&format!("{ZERO}{more}")).unwrap().obstacle.unwrap_or_default();
        assert!(why("hand:arm_freq=1200\n").contains("by hand"));
        assert!(why("switched:yes\n").contains("special way"));
        assert!(why("taken:yes\n").contains("tryboot.txt"));
        let with = |from: &str, to: &str| judge(&ZERO.replace(from, to)).unwrap().obstacle.unwrap_or_default();
        assert!(with("milli:45100", "milli:71000").contains("too warm"));
        assert!(with("power:0", "power:50000").contains("too weak"));
        assert!(with("power:0", "power:1").contains("too weak"));
        assert_eq!(with("power:0", "power:80000"), "", "it was only warm at some time");
        assert!(with("most:1000000", "most:1200000").contains("not the normal speed"));
        assert!(with("config:yes", "").contains("special way"));
    }

    #[test]
    fn follows_a_trial_and_what_was_kept() {
        let trial = judge(&ZERO.replace("most:1000000", "most:1050000").replace("ours:", "trial:5 1000")).unwrap();
        assert_eq!((trial.normal, trial.now, trial.percent, trial.trial, trial.obstacle), (1000, 1050, 0, Some(5), None));
        let kept = judge("model:Raspberry Pi 4 Model B Rev 1.5\nmost:1854000\nconfig:yes\nours:3 1800").unwrap();
        assert_eq!((kept.normal, kept.percent, kept.obstacle), (1800, 3, None));
    }

    #[test]
    fn never_more_than_five_percent() {
        assert_eq!((faster(1000, 5), faster(1000, 50), faster(2400, 5), faster(700, 1)), (1050, 1050, 2520, 707));
    }

    #[test]
    fn judges_the_test() {
        assert_eq!(verdict("milli:50000\nmilli:61500\npower:0\ndone\n"), Tested { heat: Some(61.5), problem: None });
        assert!(verdict("milli:50000\nwrong\npower:0\ndone\n").problem.unwrap().contains("mistake"));
        assert!(verdict("milli:81000\ndone\n").problem.unwrap().contains("hot"));
        assert!(verdict("power:50005\ndone\n").problem.unwrap().contains("weak"));
        assert!(verdict("milli:50000\n").problem.unwrap().contains("end"));
    }
}
