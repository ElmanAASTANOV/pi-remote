//! What runs on the device: a steady stream of readings, the details and log of one process, and ending processes.

use crate::devices::{Device, RunAs};
use crate::files::error_for;
use crate::ssh::{sudo_error, ErrorKind, Ssh, SshError, Use};
use crate::upload::{read_all, Job};
use serde::Serialize;
use std::io::{Read, Write};

// Runs until its input ends. It starts few programs per round, because each start costs a Zero some milliseconds.
// src/probe/monitor.ts reads the lines.
//
// $1 is the seconds between two readings, and $2 the page that is open: o(verview), c(pu), g(pu), m(emory), s(torage),
// n(etwork) or p(rocesses). A letter and a line end on the input change the page. All pages get the totals and what each
// process uses, since the sidebar shows them and its charts must have no gaps. The rest comes only for the page that shows
// it, and what changes seldom comes only now and then. What never changes comes once, with the second round, so that the
// first one is quick.
const WATCH: &str = r#"
echo "@start $$ $(getconf CLK_TCK 2>/dev/null || echo 100) $(getconf PAGESIZE 2>/dev/null || echo 4096)"
vc=$(command -v vcgencmd)
for stats in /sys/bus/platform/drivers/v3d/*/gpu_stats; do [ -r "$stats" ] || stats=; done
say() { name=$1; shift; echo "$name $(vcgencmd "$@" 2>/dev/null | head -n 1)"; }
every=$1; page=$2
n=0 # rounds so far
m=0 # rounds since the page opened
# Whether something that comes every so many seconds is due. All is due when a page opens.
due() { [ $((m % ($1 > every ? $1 / every : 1))) = 0 ]; }
on() { case $1 in *$page*) ;; *) return 1 ;; esac; }
while :; do
  case $page in [ocgmsn]) ;; *) page=p ;; esac
  echo "@page $page"
  echo @time; read -r l < /proc/uptime; echo "$l"
  echo @load; read -r l < /proc/loadavg; echo "$l"
  echo @temp; for f in /sys/class/thermal/thermal_zone*; do
    [ -r "$f/temp" ] && read -r l < "$f/temp" 2>/dev/null && read -r t < "$f/type" && echo "$l $t"; done
  [ -d /sys/class/thermal/thermal_zone0 ] || { [ "$vc" ] && vcgencmd measure_temp 2>/dev/null; }
  echo @clock; for f in /sys/devices/system/cpu/cpu[0-9]*; do
    [ -r "$f/cpufreq/scaling_cur_freq" ] && read -r l < "$f/cpufreq/scaling_cur_freq" && echo "${f##*/cpu} $l"; done
  [ "$stats" ] && echo @gpustats && cat "$stats" 2>/dev/null
  # One program for all of these. It puts a line such as "==> /proc/meminfo <==" before each file.
  head -v -n 100000 /proc/stat /proc/meminfo /proc/net/dev /proc/diskstats /proc/[0-9]*/stat 2>/dev/null
  if on sp; then echo; echo @io; grep -H -e '^read_bytes' -e '^write_bytes' /proc/[0-9]*/io 2>/dev/null; fi
  # A rate needs two readings, so the overview gets the first two at once.
  if on np || { on o && { [ $m = 1 ] || due 10; }; }; then echo @sockets; ss -Htinp 2>/dev/null; fi
  if due 30 || { on p && due 10; }; then echo @names; LC_ALL=C.UTF-8 ps -ewwo pid=,user:32=,args= 2>/dev/null; fi
  if on np && due 10; then echo @ports; ss -Htulnp 2>/dev/null; fi
  if on p && due 10; then
    echo @places; find /proc/[0-9]*/cwd -maxdepth 0 -printf '%h %l\n' 2>/dev/null
    echo @units; grep -H -e '^0:' -e name=systemd /proc/[0-9]*/cgroup 2>/dev/null
  fi
  if { on s && due 10; } || { on o && due 30; }; then echo @df; df -PTk 2>/dev/null; fi
  if [ "$vc" ]; then
    if on oc && due 10; then echo @power; vcgencmd get_throttled 2>/dev/null; fi
    if on g && due 6; then
      echo @gpu; for c in core v3d h264 isp; do echo "$c $(vcgencmd measure_clock $c 2>/dev/null)"; done
      echo "volts $(vcgencmd measure_volts core 2>/dev/null)"
    elif due 10; then echo @gpu; echo "v3d $(vcgencmd measure_clock v3d 2>/dev/null)"; fi
  fi
  if on g && due 30; then
    [ -x /sys/kernel/debug/dri ] && echo @pictures && cat /sys/kernel/debug/dri/[0-9]/bo_stats 2>/dev/null
    echo @screens; for s in /sys/class/drm/card*-*; do
      [ -r "$s/status" ] && read -r l < "$s/status" && { x=; read -r x < "$s/modes"; echo "${s##*/} $l $x"; }; done 2>/dev/null
  fi
  if [ $n = 1 ]; then
    echo @chip; f=/sys/devices/system/cpu/cpu0/cpufreq
    [ -r $f/scaling_max_freq ] && read -r a < $f/scaling_min_freq && read -r l < $f/scaling_max_freq && read -r t < $f/scaling_governor && echo "cpu $a $l $t"
    if [ "$vc" ]; then
      say ram get_config sdram_freq; cat /boot/firmware/config.txt /boot/config.txt 2>/dev/null | grep '^ *sdram_freq=' | sed 's/^/ram /'
      say ramvolts measure_volts sdram_c; say reserved get_mem gpu; say firmware version
      for c in H264 MPG4 MJPG MPG2 WVC1; do say codec codec_enabled $c; done
    fi
    for f in /sys/class/drm/card[0-9]/device/uevent; do [ -r "$f" ] && grep '^DRIVER=' "$f" | sed 's/^/driver /'; done
    cat /sys/kernel/debug/dri/[0-9]/v3d_ident 2>/dev/null
  fi
  echo @end || exit
  n=$((n + 1)); m=$((m + 1))
  # Rates need two readings, so the second one comes soon.
  if [ $m = 1 ]; then t=1; else t=$every; fi
  # Waits for another page meanwhile. The end of the input means that nobody reads any more. Then the session is free for
  # others at once.
  while p=$(timeout --foreground "$t" head -c 2); do
    [ "$p" ] || exit
    page=$p; m=0; t=1
  done
done
"#;

// A process number may be given to a new process later. The start time tells them apart.
// After the last ")" in stat come the state and, as the 20th value, the start time.
const SAME: &str = r#"
same() {
  s=$(cat "/proc/${1%:*}/stat" 2>/dev/null) || return 1
  s=${s##*") "}
  set -- "$1" $s
  [ "${21}" = "${1#*:}" ] && [ "$2" != Z ]
}
"#;

const DETAILS: &str = r#"
same "$1" || exit 12
p=/proc/${1%:*}
echo @exe; readlink "$p/exe" 2>/dev/null
echo @cwd; readlink "$p/cwd" 2>/dev/null
echo @args; tr '\000' '\n' < "$p/cmdline" 2>/dev/null; echo
echo @status; cat "$p/status" 2>/dev/null
echo @io; cat "$p/io" 2>/dev/null
echo @files; find "$p/fd" -type l -printf '%f %l\n' 2>/dev/null | grep '^[0-9]* /' | grep -v ' /dev/' | head -n 200
echo @links; ss -Htunap 2>/dev/null | grep "pid=${1%:*}," | head -n 60
exit 0
"#;

const LOG: &str = r#"
case "$1" in
  unit) set -- journalctl -u "$2" ;;
  user-unit) set -- journalctl "_SYSTEMD_USER_UNIT=$2" ;;
  process) set -- journalctl "_PID=$2" ;;
  container) docker logs --timestamps --tail 400 -- "$2" 2>&1 | tail -c 300000; exit 0 ;;
  file) [ -e "$2" ] || exit 12; [ -f "$2" ] || exit 21; [ -r "$2" ] || exit 13; tail -n 400 -- "$2" | tail -c 300000; exit 0 ;;
  *) exit 2 ;;
esac
command -v journalctl >/dev/null || exit 31
"$@" -n 400 --no-pager -q -o short-iso 2>&1 | tail -c 300000
"#;

const END: &str = r#"
how=$1; shift; found=
for i; do
  case "$i" in 0:*|1:*|*[!0-9:]*|:*|*:) exit 2 ;; esac
  same "$i" || continue
  found=1
  kill -s "$how" "${i%:*}" 2>/dev/null || ! same "$i" || exit 13
done
[ "$found" ] || exit 12
n=0
while :; do
  left=
  for i; do same "$i" && left="$left ${i%:*}"; done
  [ "$left" ] && [ $n -lt 15 ] || break
  n=$((n + 1)); sleep 0.2
done
echo $left
"#;

#[derive(Debug, Serialize)]
pub struct Ended {
    /// Processes that got the signal but still run after three seconds.
    pub left: Vec<u32>,
}

fn is_process(text: &str) -> bool {
    let number = |s: &str| !s.is_empty() && s.len() < 21 && s.bytes().all(|b| b.is_ascii_digit());
    text.split_once(':').is_some_and(|(pid, start)| number(pid) && number(start) && pid.parse::<u32>().is_ok_and(|p| p > 1))
}

fn check(processes: &[String]) -> Result<(), SshError> {
    match processes.iter().find(|p| !is_process(p)) {
        Some(p) => Err(SshError::other(said!("said.appCantDoWith", process = p))),
        None if processes.is_empty() => Err(SshError::other(said!("said.noProcessGiven"))),
        None => Ok(()),
    }
}

impl Ssh {
    /// Sends readings until `job` is stopped or the connection breaks. `page` is the letter of the page that is open, and
    /// `job.say` changes it. Any other letter gets everything.
    pub fn watch(&self, device: &Device, job: &Job, seconds: u32, page: &str, on_reading: impl Fn(String)) -> Result<(), SshError> {
        let seconds = seconds.max(1);
        const END_OF_READING: &[u8] = b"\n@end\n";
        let mut waiting: Vec<u8> = Vec::new();
        self.stream(device, job, WATCH, &[&seconds.to_string(), page], |bytes| {
            let mut seen = waiting.len().saturating_sub(END_OF_READING.len());
            waiting.extend_from_slice(bytes);
            while let Some(at) = waiting[seen..].windows(END_OF_READING.len()).position(|w| w == END_OF_READING) {
                let rest = waiting.split_off(seen + at + END_OF_READING.len());
                on_reading(String::from_utf8_lossy(&waiting).into_owned());
                waiting = rest;
                seen = 0;
            }
        })
    }

    /// Runs a script that keeps talking, and hands on what it says as it comes. Ends when `job` is stopped, the script
    /// ends or the connection breaks. All of them are errors, since a stream is meant to go on.
    pub(crate) fn stream(&self, device: &Device, job: &Job, script: &str, args: &[&str], on_bytes: impl FnMut(&[u8])) -> Result<(), SshError> {
        self.stream_with(device, job, script, args, b"", on_bytes)
    }

    /// The same for a script that wants to read something first.
    pub(crate) fn stream_with(&self, device: &Device, job: &Job, script: &str, args: &[&str], first: &[u8], mut on_bytes: impl FnMut(&[u8])) -> Result<(), SshError> {
        // Whether sudo wants the password has to be known before. If there is none, the script itself will tell.
        let settled = match &device.run_as {
            Some(RunAs { password: Some(_), .. }) => self.known_access(device)?,
            _ => device.clone(),
        };
        let line = Self::script_line(&settled, script, args);
        let end = match self.stream_once(&settled, job, &line, first, &mut on_bytes) {
            Err(e) if e.kind == ErrorKind::Full => self.stream_once(&settled, job, &line, first, &mut on_bytes),
            result => result,
        };
        if end.as_ref().is_err_and(|e| e.kind != ErrorKind::Stopped) {
            self.forget_access(device); // sudo may ask for something else by now, so the next try checks anew
        }
        end
    }

    fn stream_once(&self, device: &Device, job: &Job, line: &str, first: &[u8], on_bytes: &mut impl FnMut(&[u8])) -> Result<(), SshError> {
        job.check()?;
        let (child, start) = self.start(device, line, Use::Stay)?;
        let child = job.add(child);
        // The input stays open as long as we read. Its end tells the script that nobody does any more.
        let (mut from, mut says, input) = job.with(child, |c| {
            let mut input = c.stdin.take().unwrap();
            let _ = input.write_all(&[&start[..], &Self::input_start(device)[..], first].concat());
            (c.stdout.take().unwrap(), c.stderr.take().unwrap(), input)
        });
        *job.input.lock().unwrap() = Some(input);
        if job.check().is_err() {
            job.stop();
        }
        let says = std::thread::spawn(move || read_all(&mut says));
        let mut buffer = vec![0u8; 64 * 1024];
        while let Ok(n) = from.read(&mut buffer) {
            if n == 0 {
                break;
            }
            on_bytes(&buffer[..n]);
        }
        job.input.lock().unwrap().take();
        let status = job.wait(child)?;
        job.check()?;
        let says = says.join().unwrap_or_default();
        Err(match sudo_error(status.code(), &says) {
            Some(error) if device.run_as.is_some() => error,
            _ => {
                let error = SshError::from_stderr(&says);
                if error.kind == ErrorKind::Full {
                    self.refused(device);
                }
                error
            }
        })
    }

    /// `process` is "<number>:<start time>".
    pub fn process_details(&self, device: &Device, process: &str) -> Result<String, SshError> {
        check(&[process.to_string()])?;
        self.process_script(device, DETAILS, &[process])
    }

    pub fn process_log(&self, device: &Device, kind: &str, name: &str) -> Result<String, SshError> {
        if name.starts_with('-') || name.is_empty() {
            return Err(SshError::other(said!("said.thereNoSuchLog")));
        }
        self.process_script(device, LOG, &[kind, name])
    }

    /// Asks processes to quit, or with `force` ends them at once.
    pub fn end_processes(&self, device: &Device, processes: &[String], force: bool) -> Result<Ended, SshError> {
        check(processes)?;
        let mut args = vec![if force { "KILL" } else { "TERM" }];
        args.extend(processes.iter().map(String::as_str));
        let left = self.process_script(device, END, &args)?;
        Ok(Ended { left: left.split_whitespace().filter_map(|p| p.parse().ok()).collect() })
    }

    fn process_script(&self, device: &Device, script: &str, args: &[&str]) -> Result<String, SshError> {
        let output = self.script(device, &format!("{SAME}{script}"), args, b"")?;
        let stderr = String::from_utf8_lossy(&output.stderr);
        match output.status.code().unwrap_or(1) {
            0 => Ok(String::from_utf8_lossy(&output.stdout).into_owned()),
            12 => Err(SshError::missing(said!("said.hasAlreadyEnded"))),
            31 => Err(SshError::other(said!("said.deviceKeepsNoSystem"))),
            code => Err(error_for(code, &stderr).unwrap_or_else(|| SshError::other(stderr.trim().to_string()))),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_takes_real_processes() {
        assert!(is_process("42:123456"));
        for bad in ["1:0", "0:5", "42", "42:", ":5", "-1:5", "4 2:5", "42:5;reboot", "99999999999:5"] {
            assert!(!is_process(bad), "{bad}");
        }
    }
}
