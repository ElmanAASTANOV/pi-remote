//! Stoker, the small program that keeps services running on the device. The app carries it inside, puts it on the
//! device when asked to, and passes on what the Service Manager and Stoker say to each other.
//! Stoker's side is in the folder `stoker`. The two share no code, only the JSON in stoker/src/protocol.rs.

use crate::devices::Device;
use crate::ssh::{ErrorKind, Ssh, SshError};
use crate::upload::Job;
use serde::Serialize;
use serde_json::Value;

const VERSION: &str = env!("STOKER_VERSION");
const ARM: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/stoker-arm"));
const ARM64: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/stoker-arm64"));

const STATE: &str = r#"
echo "machine $(uname -m)"
[ -d /run/systemd/system ] && echo systemd
[ -x /usr/local/bin/stoker ] && echo "version $(/usr/local/bin/stoker version 2>/dev/null)"
systemctl is-active --quiet stoker 2>/dev/null && echo running
exit 0
"#;

// Stoker copies itself to its place, so a connection that breaks halfway never harms the one that is there. If the new
// one does not start, the old one comes back.
const INSTALL: &str = r#"
mkdir -p /usr/local/bin && t=$(mktemp /usr/local/bin/.stoker-XXXXXX) || exit
trap 'rm -f -- "$t" "$t.old"' EXIT
cat > "$t" || exit
[ "$(wc -c < "$t")" -eq "$1" ] || { echo 'Stoker did not arrive whole. Try again.' >&2; exit 1; }
p=/usr/local/bin/stoker
[ ! -x $p ] || cp -p $p "$t.old" || exit
answers() {
  i=0
  until $p list >/dev/null 2>&1; do
    i=$((i + 1))
    [ $i -lt 50 ] || return 1
    sleep 0.2
  done
}
chmod 755 "$t" && "$t" install && answers && exit
why=$(journalctl -u stoker -n 5 -o cat --no-pager 2>/dev/null)
if [ -e "$t.old" ]; then
  mv -f "$t.old" $p && systemctl reset-failed stoker; systemctl restart stoker && answers && echo 'The new Stoker does not start here, so the old one is back.' >&2
else
  echo 'Stoker is installed but does not start.' >&2
fi
printf '%s\n' "$why" >&2
exit 1
"#;

const UNINSTALL: &str = "\nexec /usr/local/bin/stoker uninstall \"$@\"";
const CALL: &str = "\nexec /usr/local/bin/stoker call";
const WATCH: &str = "\nexec /usr/local/bin/stoker watch \"$1\"";
const SIZE: &str = "\ndu -sk -- \"$1\" 2>/dev/null | cut -f1";
// A log nobody writes to would never notice that its reader is gone, and hold one of the 10 sessions of the connection.
// So a second shell waits for the end of the input, which comes when the app stops reading.
const LOGS: &str = r#"
exec 3<&0
/usr/local/bin/stoker logs "$1" -n 500 -f 3<&- &
log=$!
{ read -r _ <&3; kill $log; } >/dev/null 2>&1 &
guard=$!
exec 3<&-
wait $log
code=$?
kill $guard 2>/dev/null
exit $code
"#;

#[derive(Debug, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct State {
    /// What `uname -m` says, such as armv6l.
    pub machine: String,
    /// The version on the device. None if there is no Stoker.
    pub version: Option<String>,
    pub running: bool,
    /// Why Stoker can't run there, if so.
    pub problem: Option<String>,
    /// True if the app carries a newer one.
    pub old: bool,
    /// The version the app carries.
    pub newest: &'static str,
}

/// The build for a kind of processor. 32-bit systems on newer Pis run the one for the first Pi too.
fn build_for(machine: &str) -> Option<&'static [u8]> {
    match machine {
        "aarch64" => Some(ARM64),
        "armv6l" | "armv7l" | "armv8l" => Some(ARM),
        _ => None,
    }
}

pub(crate) fn is_older(there: &str, here: &str) -> bool {
    let numbers = |v: &str| v.split('.').map(|n| n.parse().unwrap_or(0)).collect::<Vec<u32>>();
    numbers(there) < numbers(here)
}

fn read_state(text: &str) -> State {
    let value = |name: &str| text.lines().find_map(|l| l.strip_prefix(name)).map(|v| v.trim().to_string());
    let has = |name: &str| text.lines().any(|l| l == name);
    let machine = value("machine ").unwrap_or_default();
    let version = value("version ");
    let problem = if build_for(&machine).is_none() {
        Some(format!("Stoker runs on Raspberry Pis and other ARM devices. This one has another processor ({machine})."))
    } else if !has("systemd") {
        Some("Stoker needs systemd, which this system does not use.".into())
    } else {
        None
    };
    State { old: version.as_ref().is_some_and(|v| is_older(v, VERSION)), running: has("running"), newest: VERSION, machine, version, problem }
}

/// Stoker's answer, or its refusal as one of our errors.
fn read_answer(text: &str) -> Result<Value, SshError> {
    let mut answer: Value = serde_json::from_str(text.trim()).map_err(|_| SshError::other("Stoker gave no answer the app understands"))?;
    if let Some(value) = answer.get_mut("ok") {
        return Ok(value.take());
    }
    let part = |name: &str| answer["error"][name].as_str().unwrap_or_default().to_string();
    let kind = match part("kind").as_str() {
        "missing" => ErrorKind::Missing,
        "exists" => ErrorKind::Exists,
        "denied" => ErrorKind::Denied,
        _ => ErrorKind::Other,
    };
    Err(SshError::new(kind, part("message")))
}

impl Ssh {
    pub fn stoker_state(&self, device: &Device) -> Result<State, SshError> {
        Ok(read_state(&self.stoker_script(device, STATE, &[], b"")?))
    }

    /// Puts Stoker on the device or brings it up to date. Needs root.
    pub fn stoker_install(&self, device: &Device) -> Result<State, SshError> {
        let as_me = Device { run_as: None, ..device.clone() };
        let state = self.stoker_state(&as_me)?;
        if let Some(problem) = state.problem {
            return Err(SshError::other(problem));
        }
        self.stoker_put(device, build_for(&state.machine).unwrap())?;
        self.stoker_state(&as_me)
    }

    /// Lets this program take the place of the Stoker on the device.
    pub fn stoker_put(&self, device: &Device, program: &[u8]) -> Result<(), SshError> {
        self.stoker_script(device, INSTALL, &[&program.len().to_string()], program).map(drop)
    }

    /// Stops all services and takes Stoker off the device. With `everything`, their files, settings and logs go too.
    pub fn stoker_uninstall(&self, device: &Device, everything: bool) -> Result<(), SshError> {
        let args: &[&str] = if everything { &["--everything"] } else { &[] };
        self.stoker_script(device, UNINSTALL, args, b"").map(drop)
    }

    pub fn stoker_call(&self, device: &Device, request: &Value) -> Result<Value, SshError> {
        read_answer(&self.stoker_script(device, CALL, &[], format!("{request}\n").as_bytes())?)
    }

    /// How many bytes a folder takes on the disk. Run it as somebody who may read all of it.
    pub fn folder_size(&self, device: &Device, folder: &str) -> Result<u64, SshError> {
        let text = self.stoker_script(device, SIZE, &[folder], b"")?;
        text.trim().parse::<u64>().map(|kb| kb * 1024).map_err(|_| SshError::missing("The folder is not there"))
    }

    /// Sends the list of services every few seconds until `job` is stopped or the connection breaks.
    pub fn stoker_watch(&self, device: &Device, job: &Job, seconds: u32, on_list: impl Fn(Value)) -> Result<(), SshError> {
        let mut lines = Lines::default();
        self.stream(device, job, WATCH, &[&seconds.max(1).to_string()], |bytes| {
            // Only the newest one matters if several came at once.
            if let Some(list) = lines.take(bytes).and_then(|text| read_answer(text.lines().last()?).ok()) {
                on_list(list);
            }
        })
    }

    /// Sends the last lines a service wrote, and then each new one.
    pub fn stoker_logs(&self, device: &Device, job: &Job, name: &str, on_text: impl Fn(String)) -> Result<(), SshError> {
        let mut lines = Lines::default();
        self.stream(device, job, LOGS, &[name], |bytes| {
            if let Some(text) = lines.take(bytes) {
                on_text(text);
            }
        })
    }

    fn stoker_script(&self, device: &Device, script: &str, args: &[&str], input: &[u8]) -> Result<String, SshError> {
        let output = self.script(device, script, args, input)?;
        let says = String::from_utf8_lossy(&output.stderr);
        match output.status.code() {
            Some(0) => Ok(String::from_utf8_lossy(&output.stdout).into_owned()),
            Some(126 | 127) => Err(SshError::missing("Stoker is not on this device")),
            _ => Err(SshError::other(says.trim())),
        }
    }
}

/// Holds back the last, unfinished line of what comes in, so no letter is ever cut in two.
#[derive(Default)]
pub(crate) struct Lines(Vec<u8>);

impl Lines {
    pub(crate) fn take(&mut self, bytes: &[u8]) -> Option<String> {
        let waiting = &mut self.0;
        let end = bytes.iter().rposition(|b| *b == b'\n').map(|at| waiting.len() + at + 1);
        waiting.extend_from_slice(bytes);
        let rest = waiting.split_off(end?);
        Some(String::from_utf8_lossy(&std::mem::replace(waiting, rest)).into_owned())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn carries_a_program_for_each_kind_of_pi() {
        let machine = |bytes: &[u8]| (bytes[4], u16::from_le_bytes([bytes[18], bytes[19]]));
        assert_eq!(machine(build_for("armv6l").unwrap()), (1, 40)); // 32 bit, ARM
        assert_eq!(machine(build_for("aarch64").unwrap()), (2, 183));
        assert!(build_for("x86_64").is_none());
    }

    #[test]
    fn reads_the_state() {
        let there = read_state("machine armv6l\nsystemd\nversion 0.0.9\nrunning\n");
        assert!(there.running && there.old && there.problem.is_none());
        assert_eq!(there.version.as_deref(), Some("0.0.9"));
        let fresh = read_state("machine aarch64\nsystemd\n");
        assert!(!fresh.running && !fresh.old && fresh.version.is_none() && fresh.problem.is_none());
        assert!(read_state("machine x86_64\nsystemd\n").problem.unwrap().contains("x86_64"));
        assert!(read_state("machine aarch64\n").problem.unwrap().contains("systemd"));
    }

    #[test]
    fn offers_only_newer_versions() {
        assert!(is_older("0.1.0", "0.1.1") && is_older("0.9.0", "0.10.0"));
        assert!(!is_older("0.1.0", "0.1.0") && !is_older("1.0.0", "0.9.9"));
    }

    #[test]
    fn reads_answers_and_refusals() {
        assert_eq!(read_answer("{\"ok\":{\"a\":1}}\n").unwrap()["a"], 1);
        assert_eq!(read_answer("{\"ok\":null}").unwrap(), Value::Null);
        let no = read_answer("{\"error\":{\"kind\":\"denied\",\"message\":\"web belongs to anna\"}}").unwrap_err();
        assert_eq!((no.kind, no.message.as_str()), (ErrorKind::Denied, "web belongs to anna"));
        assert!(read_answer("").is_err());
    }

    #[test]
    fn passes_on_whole_lines_only() {
        let mut lines = Lines::default();
        let word = "grün\nweiß\n".as_bytes();
        assert_eq!(lines.take(&word[..3]), None); // in the middle of the ü
        assert_eq!(lines.take(&word[3..8]).as_deref(), Some("grün\n"));
        assert_eq!(lines.take(&word[8..]).as_deref(), Some("weiß\n"));
    }
}
