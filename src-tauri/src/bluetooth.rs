//! Bluetooth on the device: reading it, searching, pairing and connecting.
//!
//! BlueZ, the Bluetooth program of Linux, answers over D-Bus. `busctl` reads all it knows in one call and changes most
//! things. Searching and pairing last only as long as the program that began them, so `bluetoothctl` runs for those.
//! It also answers the questions of the other device, and the app talks to it over its input.

use crate::devices::Device;
use crate::ssh::{ErrorKind, Ssh, SshError};
use crate::upload::Job;
use serde::Serialize;
use std::sync::Mutex;
use std::time::{Duration, Instant};

// src/probe/bluetooth.ts reads the lines. Without the check of the service, busctl would try to start it, and wait for
// 25 seconds on a device that has no radio. Not with --json: busctl fails on it as soon as BlueZ hears a device that
// sends data of its maker, since that has numbers for names.
const FACTS: &str = r#"
all() { busctl --auto-start=no call org.bluez / org.freedesktop.DBus.ObjectManager GetManagedObjects; }
facts() {
  if command -v busctl >/dev/null && command -v bluetoothctl >/dev/null; then echo programs:yes; else echo programs:no; fi
  for h in /sys/class/bluetooth/hci*; do [ -e "$h" ] && echo radio:yes && break; done
  # Right after the device started, the service may still be starting. That is not a stopped one.
  waits=0
  while service=$(systemctl is-active bluetooth 2>/dev/null); [ "$service" = activating ] && [ $waits -lt 10 ]; do
    sleep .5; waits=$((waits + 1)); done
  echo "service:$service"
  cat /boot/firmware/config.txt /boot/config.txt 2>/dev/null | grep -Eq '^[[:space:]]*dtoverlay=(pi3-)?disable-bt' && echo config:disabled
  for r in /sys/class/rfkill/rfkill*; do
    [ "$(cat "$r/type" 2>/dev/null)" = bluetooth ] && echo "hard:$(cat "$r/hard")" && break; done
  [ "$service" = active ] || return 0
  o=$(all 2>&1) || case $o in *[Dd]enied*) exit 13 ;; *) return 0 ;; esac
  printf '%s\n' "$o" | sed -n 's/^a{oa/objects:&/p'
}
"#;

// The input stays open as long as the app listens. bluetoothctl ends with it, and with it the search.
const SEARCH: &str = r#"
exec 3<&0
{ sleep 1; echo 'scan on'; cat <&3; } | bluetoothctl >/dev/null 2>&1 &
exec 3<&-
n=0
while [ $n -lt 11 ]; do
  sleep 2; facts; echo @end || exit
  n=$((n + 1))
done
"#;
const END_OF_TEXT: &[u8] = b"\n@end\n";

// rfkill keeps the radio off after a restart too. BlueZ alone would turn it on again.
const CHANGE: &str = r#"
what=$1 name=$3
find_radio() {
  radio=$(busctl --auto-start=no --list tree org.bluez 2>/dev/null | grep -x '/org/bluez/hci[0-9]*' | sort | head -n 1)
  radio=${radio:-/org/bluez/hci0}
  at="$radio/dev_$(echo "$2" | tr : _)"
}
find_radio "$@"
block() {
  for r in /sys/class/rfkill/rfkill*; do
    [ "$(cat "$r/type" 2>/dev/null)" = bluetooth ] && echo "$1" > "$r/soft"; done
  return 0
}
bus() { busctl --timeout="$t" --auto-start=no "$@" >/dev/null; }
set_it() { bus set-property org.bluez "$at" org.bluez.Device1 "$@"; }
t=25
case $what in
  start) systemctl enable -q bluetooth; systemctl start bluetooth || exit ;;
esac
case $what in
  on|start)
    block 0; n=0
    until bus set-property org.bluez "$radio" org.bluez.Adapter1 Powered b true 2>/dev/null; do
      n=$((n + 1)); [ $n = 12 ] && break; sleep .5; find_radio "$@"; done
    [ $n != 12 ] || bus set-property org.bluez "$radio" org.bluez.Adapter1 Powered b true ;;
  off) bus set-property org.bluez "$radio" org.bluez.Adapter1 Powered b false && block 1 ;;
  connect) t=60; bus call org.bluez "$at" org.bluez.Device1 Connect ;;
  disconnect) bus call org.bluez "$at" org.bluez.Device1 Disconnect ;;
  trust) set_it Trusted b true ;;
  distrust) set_it Trusted b false ;;
  rename)
    if [ -n "$2" ]; then set_it Alias s "$name"; else bus set-property org.bluez "$radio" org.bluez.Adapter1 Alias s "$name"; fi ;;
  forget) bus call org.bluez "$radio" org.bluez.Adapter1 RemoveDevice o "$at" ;;
  *) exit 2 ;;
esac
"#;

const TALK: &str = "\nexec bluetoothctl 2>&1";

// bluetoothctl ends when the app no longer listens, for whatever reason. Then the device hides again.
const VISIBLE: &str = r#"
trap '' HUP
bluetoothctl 2>&1
for radio in $(busctl --auto-start=no --list tree org.bluez 2>/dev/null | grep -x '/org/bluez/hci[0-9]*'); do
  busctl --auto-start=no set-property org.bluez "$radio" org.bluez.Adapter1 Discoverable b false >/dev/null 2>&1
done
exit 0
"#;
/// BlueZ hides the device after this time by itself, unless somebody changed that.
const VISIBLE_FOR: Duration = Duration::from_secs(180);

/// How long the device looks for something that BlueZ has already forgotten again.
const LOOK_FOR: Duration = Duration::from_secs(20);
/// How long bluetoothctl may take to start. A first Zero needs a few seconds.
const START_WITHIN: Duration = Duration::from_secs(20);

const CHANGES: [&str; 9] = ["on", "off", "start", "connect", "disconnect", "trust", "distrust", "forget", "rename"];

/// How far a pairing is, and what the other device wants to know.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "step", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum Step {
    Looking,
    Pairing,
    /// This code has to be typed on the other device.
    Type { code: String, typed: usize },
    /// Both show this code. The answer is yes or no.
    Same { code: String },
    /// The other one asks for no code, only if it may. The answer is yes or no.
    Allow,
    /// The answer is the code of the other device.
    Pin { only_digits: bool },
    Connecting,
    /// Others see the device, and may ask to pair.
    Visible,
    /// This one asks. Its question comes next.
    Guest { address: String, name: Option<String> },
    Done { connected: bool, why: Option<String> },
}

fn is_address(text: &str) -> bool {
    text.len() == 17 && text.bytes().enumerate().all(|(i, b)| if i % 3 == 2 { b == b':' } else { b.is_ascii_digit() || (b'A'..=b'F').contains(&b) })
}

/// What BlueZ says went wrong, in words that help. It says the same thing in several ways, by version and kind of radio.
fn in_words(says: &str) -> String {
    let has = |parts: &[&str]| parts.iter().any(|p| says.contains(p));
    if has(&["profile-unavailable", "Protocol not available", "NotAvailable"]) {
        "No program on the device plays sound over Bluetooth. On Raspberry Pi OS Lite, install one: sudo apt install pipewire wireplumber libspa-0.2-bluetooth".into()
    } else if has(&["key-missing", "Invalid exchange"]) {
        "The other device no longer knows this one. Forget it here, then pair it again.".into()
    } else if has(&["AuthenticationFailed", "Authentication Failed", "AuthenticationRejected", "Authentication Rejected"]) {
        "It did not take the code, or did not want to pair.".into()
    } else if has(&["AuthenticationCanceled", "Authentication Canceled"]) {
        "The other device stopped the pairing.".into()
    } else if has(&["AuthenticationTimeout", "Authentication Timeout"]) {
        "Nobody confirmed the pairing in time.".into()
    } else if has(&["page-timeout", "Page Timeout", "ConnectionAttemptFailed", "Host is down", "connection-timeout", "abort-by", "NoReply", "timed out", "Connection timed out", "le-connection", "create-socket", "Connection refused"]) {
        "It does not answer. Turn it on, bring it closer, and check that it is not connected to something else.".into()
    } else if has(&["not available", "DoesNotExist", "Does Not Exist", "UnknownObject", "Unknown object", "doesn't exist"]) {
        "The device no longer knows it. Search again.".into()
    } else if has(&["InProgress", "In Progress", "Operation already in progress", "busy"]) {
        "The device is still busy with it. Try again in a moment.".into()
    } else if has(&["NotReady", "Not Ready", "adapter-not-powered"]) {
        "Bluetooth is off.".into()
    } else if has(&["Blocked", "rfkill"]) {
        "The device keeps its radio off. Restart it and try again.".into()
    } else {
        let short = says.trim().trim_start_matches("Call failed: ").trim_start_matches("Failed to pair: ").trim_start_matches("Failed to connect: ");
        if short.is_empty() { "The device did not say why.".into() } else { format!("The device says: {short}") }
    }
}

/// Takes the colours, bells and marks out of what a terminal program prints. A line drawn anew becomes a new line.
fn plain(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut chars = text.chars();
    while let Some(c) = chars.next() {
        match c {
            '\x1b' => {
                if chars.next() == Some('[') {
                    chars.by_ref().find(|c| c.is_ascii_alphabetic());
                }
            }
            '\r' => out.push('\n'),
            '\n' | '\t' => out.push(c),
            c if c.is_control() => {}
            c => out.push(c),
        }
    }
    out
}

#[derive(Debug, PartialEq)]
enum Act {
    Say(String),
    Show(Step),
    Fail(String),
}

/// Leads the talk with bluetoothctl: reads what it prints, and knows what comes next.
struct Talk<'a> {
    address: &'a str,
    stage: Stage,
    since: Instant,
    scanning: bool,
    /// What came since the last full line, still with its colours.
    rest: String,
    /// The last question handed on. It stands there until the answer comes, and the app may read it several times.
    asked: String,
    /// While others see the device: who came last, by address and name.
    guest: Option<(String, Option<String>)>,
}

#[derive(Debug, Clone, Copy, PartialEq)]
enum Stage {
    Starting,
    Looking,
    Pairing,
    Connecting,
    /// Waits for others to begin.
    Visible,
    /// One of them is paired.
    Welcome,
    Over,
}

impl<'a> Talk<'a> {
    fn new(address: &'a str) -> Self {
        Talk { address, stage: Stage::Starting, since: Instant::now(), scanning: false, rest: String::new(), asked: String::new(), guest: None }
    }

    /// Lets others begin.
    fn open() -> Self {
        Talk::new("")
    }

    fn go(&mut self, stage: Stage) {
        self.stage = stage;
        self.since = Instant::now();
    }

    fn hear(&mut self, text: &str) -> Vec<Act> {
        self.rest += text;
        let mut acts = Vec::new();
        while let Some(end) = self.rest.find(['\n', '\r']) {
            let line: String = self.rest.drain(..=end).collect();
            self.line(&line, &mut acts);
        }
        // A question has no end of line, since the answer comes behind it.
        self.question(&self.rest.clone(), false, &mut acts);
        acts
    }

    fn line(&mut self, raw: &str, acts: &mut Vec<Act>) {
        let line = plain(raw);
        let line = line.trim();
        if self.address.is_empty() {
            return self.open_line(raw, line, acts);
        }
        let ours = line.contains(self.address);
        match self.stage {
            Stage::Starting if line.contains("Agent registered") => {
                self.go(Stage::Looking);
                acts.push(Act::Say(format!("info {}", self.address)));
            }
            Stage::Looking if ours && line.contains("not available") && !self.scanning => {
                self.scanning = true;
                acts.push(Act::Say("scan on".into()));
            }
            // Either `info` begins with this line, or the search found it.
            Stage::Looking if line.contains(&format!("Device {}", self.address)) && !line.contains("not available") && !line.contains("[DEL]") => {
                self.go(Stage::Pairing);
                acts.push(Act::Show(Step::Pairing));
                if self.scanning {
                    acts.push(Act::Say("scan off".into()));
                }
                acts.push(Act::Say(format!("pair {}", self.address)));
            }
            Stage::Looking if line.contains("Failed to start discovery") => self.fail(line, acts),
            Stage::Pairing if line.contains("Pairing successful") || line.contains("Failed to pair") && line.contains("AlreadyExists") => {
                self.go(Stage::Connecting);
                acts.push(Act::Show(Step::Connecting));
                acts.push(Act::Say(format!("trust {}", self.address)));
                acts.push(Act::Say(format!("connect {}", self.address)));
            }
            Stage::Pairing if line.contains("Failed to pair") || ours && line.contains("not available") => self.fail(line, acts),
            Stage::Connecting if line.contains("Connection successful") => self.done(true, None, acts),
            Stage::Connecting if line.contains("Failed to connect") => self.done(false, Some(in_words(line)), acts),
            _ => self.question(raw, true, acts),
        }
    }

    /// A line while others see the device.
    fn open_line(&mut self, raw: &str, line: &str, acts: &mut Vec<Act>) {
        if self.stage == Stage::Starting && line.contains("Agent registered") {
            self.go(Stage::Visible);
            acts.extend(["default-agent", "pairable on", "discoverable on"].map(|l| Act::Say(l.into())));
            return;
        }
        if self.stage == Stage::Visible && line.contains("Failed to set discoverable") {
            return self.fail(line, acts);
        }
        if self.stage == Stage::Visible && line.contains("Changing discoverable on succeeded") {
            return acts.push(Act::Show(Step::Visible));
        }
        if self.stage == Stage::Welcome && line.contains("trust succeeded") {
            return self.done(false, None, acts);
        }
        if line.contains("Request canceled") {
            self.asked.clear();
            return acts.push(Act::Show(Step::Visible));
        }
        let about = line.split_once("Device ").and_then(|(before, rest)| Some((before, rest.get(..17)?, rest.get(17..)?.trim()))).filter(|(_, address, _)| is_address(address));
        let Some((before, address, says)) = about else { return self.question(raw, true, acts) };
        let same = self.guest.as_ref().is_some_and(|(a, _)| a == address);
        // Without a name, bluetoothctl prints the address with dashes.
        let name = |n: &str| Some(n.to_string()).filter(|n| !n.is_empty() && n.replace('-', ":") != address);
        if before.contains("[NEW]") {
            self.guest = Some((address.into(), name(says)));
        } else if says == "Connected: yes" && !same {
            self.guest = Some((address.into(), None));
        } else if let Some(n) = says.strip_prefix("Name: ").or_else(|| says.strip_prefix("Alias: ")).filter(|_| same) {
            self.guest = Some((address.into(), name(n)));
        } else if same && says == "Paired: yes" && self.stage == Stage::Visible {
            self.go(Stage::Welcome);
            acts.push(Act::Say(format!("trust {address}")));
        } else if same && says == "Trusted: yes" && self.stage == Stage::Welcome {
            self.done(false, None, acts);
        } else if same && says == "Connected: no" && self.stage == Stage::Visible && !self.asked.is_empty() {
            self.asked.clear();
            acts.push(Act::Show(Step::Visible));
        }
    }

    /// `full` means that the line has ended.
    fn question(&mut self, raw: &str, full: bool, acts: &mut Vec<Act>) {
        let text = plain(raw);
        let Some((_, question)) = text.rsplit_once("[agent] ") else { return };
        if !matches!(self.stage, Stage::Pairing | Stage::Connecting | Stage::Visible | Stage::Welcome) {
            return;
        }
        let code = |after: &str| question.strip_prefix(after).map(|c| c.trim().chars().take_while(char::is_ascii_alphanumeric).collect::<String>()).filter(|c| !c.is_empty());
        let yes_or_no = question.split_once("(yes/no)").map(|(q, _)| q);
        let act = if let Some(code) = yes_or_no.and(code("Confirm passkey")) {
            Act::Show(Step::Same { code })
        } else if let Some(service) = yes_or_no.filter(|q| q.starts_with("Authorize service")) {
            if self.asked == service {
                return;
            }
            // What we are pairing with may use what it brings. Others that come by may not.
            let answer = if self.stage == Stage::Visible { "no" } else { "yes" };
            self.asked = service.into();
            return acts.push(Act::Say(answer.into()));
        } else if yes_or_no.is_some_and(|q| q.starts_with("Accept pairing")) {
            Act::Show(Step::Allow)
        } else if question.starts_with("Enter PIN code:") {
            Act::Show(Step::Pin { only_digits: false })
        } else if question.starts_with("Enter passkey") {
            Act::Show(Step::Pin { only_digits: true })
        } else if let Some(code) = code("Passkey:").or_else(|| code("PIN code:")).filter(|_| full) {
            // Those already typed are black, the others white.
            let typed = raw.split_once("\x1b[1;30m").and_then(|(_, r)| r.split_once("\x1b[1;37m")).map_or(0, |(typed, _)| typed.chars().filter(char::is_ascii_alphanumeric).count());
            Act::Show(Step::Type { code, typed })
        } else {
            return;
        };
        let asked = format!("{act:?}");
        if self.asked != asked {
            self.asked = asked;
            if let (Stage::Visible, Some((address, name))) = (self.stage, &self.guest) {
                acts.push(Act::Show(Step::Guest { address: address.clone(), name: name.clone() }));
            }
            acts.push(act);
        }
    }

    fn fail(&mut self, line: &str, acts: &mut Vec<Act>) {
        self.go(Stage::Over);
        acts.push(Act::Fail(in_words(line)));
    }

    fn done(&mut self, connected: bool, why: Option<String>, acts: &mut Vec<Act>) {
        self.go(Stage::Over);
        acts.push(Act::Show(Step::Done { connected, why }));
    }

    /// What to say if nothing comes any more. BlueZ itself ends a pairing or a connection that takes too long.
    fn late(&mut self) -> Option<String> {
        let why = match self.stage {
            Stage::Starting if self.since.elapsed() > START_WITHIN => "The Bluetooth program of the device does not answer.",
            Stage::Looking if self.since.elapsed() > LOOK_FOR => "The device does not hear it any more. Put it in pairing mode again and bring it closer.",
            // Without an open question, nobody came in time.
            Stage::Visible if self.since.elapsed() > VISIBLE_FOR && self.asked.is_empty() => "",
            Stage::Welcome if self.since.elapsed() > Duration::from_secs(5) => "",
            _ => return None,
        };
        self.go(Stage::Over);
        Some(why.into())
    }
}

impl Ssh {
    fn bluetooth_error(says: &str) -> SshError {
        if ["Access denied", "AccessDenied", "Permission denied", "not authorized"].iter().any(|p| says.contains(p)) {
            return SshError::new(ErrorKind::Denied, "Your user on the device may not use Bluetooth");
        }
        SshError::other(in_words(says))
    }

    pub fn bluetooth(&self, device: &Device) -> Result<String, SshError> {
        let output = self.script(device, &format!("{FACTS}facts"), &[], b"")?;
        if output.status.code() == Some(13) {
            return Err(Self::bluetooth_error("Access denied"));
        }
        Ok(String::from_utf8_lossy(&output.stdout).into_owned())
    }

    /// Listens for about 20 seconds, and hands on all that the device knows every two.
    pub fn search_bluetooth(&self, device: &Device, job: &Job, on_text: impl Fn(String)) -> Result<(), SshError> {
        let mut waiting: Vec<u8> = Vec::new();
        let mut heard = false;
        let ended = self.stream(device, job, &format!("{FACTS}{SEARCH}"), &[], |bytes| {
            waiting.extend_from_slice(bytes);
            while let Some(at) = waiting.windows(END_OF_TEXT.len()).position(|w| w == END_OF_TEXT) {
                let rest = waiting.split_off(at + END_OF_TEXT.len());
                on_text(String::from_utf8_lossy(&waiting).into_owned());
                waiting = rest;
                heard = true;
            }
        });
        // It ends by itself, which other streams don't.
        ended.or_else(|e| if e.kind == ErrorKind::Other && heard { Ok(()) } else { Err(e) })
    }

    /// `address` is empty for the radio itself. `name` is only for renaming; an empty one brings back the own name.
    pub fn change_bluetooth(&self, device: &Device, what: &str, address: &str, name: &str) -> Result<(), SshError> {
        if !CHANGES.contains(&what) {
            return Err(SshError::other("The app does not know this change"));
        }
        let of_the_radio = matches!(what, "on" | "off" | "start") || what == "rename" && address.is_empty();
        if !of_the_radio && !is_address(address) {
            return Err(SshError::other("This is not the address of a Bluetooth device"));
        }
        if name.chars().any(char::is_control) || name.len() > 240 {
            return Err(SshError::other("Choose a shorter name, without line breaks"));
        }
        let output = self.script(device, CHANGE, &[what, address, name], b"")?;
        if output.status.success() {
            return Ok(());
        }
        Err(Self::bluetooth_error(&String::from_utf8_lossy(&output.stderr)))
    }

    /// Pairs, then lets the other device connect by itself from now on, and connects. `job.say` answers its questions.
    pub fn pair_bluetooth(&self, device: &Device, job: &Job, address: &str, on_step: impl Fn(Step) + Sync) -> Result<(), SshError> {
        if !is_address(address) {
            return Err(SshError::other("This is not the address of a Bluetooth device"));
        }
        self.talk(device, job, TALK, Talk::new(address), on_step)
    }

    /// Lets others see the device for three minutes, and asks before it pairs with one of them. Ends when one is paired.
    pub fn show_bluetooth(&self, device: &Device, job: &Job, on_step: impl Fn(Step) + Sync) -> Result<(), SshError> {
        self.talk(device, job, VISIBLE, Talk::open(), on_step)
    }

    fn talk(&self, device: &Device, job: &Job, script: &str, talk: Talk, on_step: impl Fn(Step) + Sync) -> Result<(), SshError> {
        let talk = Mutex::new(talk);
        let failed: Mutex<Option<String>> = Mutex::default();
        let over = std::sync::atomic::AtomicBool::new(false);
        let ended = std::thread::scope(|threads| {
            // Nothing wakes us up if bluetoothctl stays silent, so somebody has to look at the clock.
            threads.spawn(|| {
                while !over.load(std::sync::atomic::Ordering::SeqCst) {
                    if let Some(why) = talk.lock().unwrap().late() {
                        *failed.lock().unwrap() = Some(why);
                        job.say("quit");
                    }
                    std::thread::sleep(Duration::from_millis(100));
                }
            });
            let mut bytes: Vec<u8> = Vec::new();
            let ended = self.stream(device, job, script, &[], |more| {
                // A letter may be cut in the middle.
                bytes.extend_from_slice(more);
                let whole = match std::str::from_utf8(&bytes) {
                    Err(e) if e.error_len().is_none() => e.valid_up_to(),
                    _ => bytes.len(),
                };
                let text = String::from_utf8_lossy(&bytes[..whole]).into_owned();
                bytes.drain(..whole);
                let acts = talk.lock().unwrap().hear(&text);
                for act in acts {
                    match act {
                        Act::Say(line) => job.say(&line),
                        Act::Show(step) => {
                            let last = matches!(step, Step::Done { .. });
                            on_step(step);
                            if last {
                                job.say("quit");
                            }
                        }
                        Act::Fail(why) => {
                            *failed.lock().unwrap() = Some(why);
                            job.say("quit");
                        }
                    }
                }
            });
            over.store(true, std::sync::atomic::Ordering::SeqCst);
            ended
        });
        if let Some(why) = failed.into_inner().unwrap().filter(|w| !w.is_empty()) {
            return Err(SshError::other(why));
        }
        match (talk.into_inner().unwrap().stage, ended) {
            (Stage::Over, Err(e)) if e.kind == ErrorKind::Other => Ok(()),
            (_, Err(e)) if e.kind == ErrorKind::Other => Err(SshError::other("The Bluetooth program of the device ended too early. Try again")),
            (_, ended) => ended,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const KEYBOARD: &str = "34:88:5D:11:22:33";

    /// What bluetoothctl 5.82 prints, taken from a real run.
    fn started(talk: &mut Talk) {
        assert_eq!(talk.hear("Waiting to connect to bluetoothd...\r\x1b[0;94m[bluetoothctl]> \x1b[0m"), []);
        assert_eq!(talk.hear("\r      \rAgent registered\n\x1b[0;94m[MX Master 3]> \x1b[0m"), [Act::Say(format!("info {}", talk.address))]);
    }

    fn pairing(talk: &mut Talk) {
        started(talk);
        let name = talk.address;
        assert_eq!(talk.hear(&format!("Device {name} not available\n")), [Act::Say("scan on".into())]);
        assert_eq!(talk.hear("\r[\x1b[0;92mNEW\x1b[0m] Device AC:3E:B1:44:55:66 Pixel 9\n"), []);
        assert_eq!(talk.hear(&format!("\r[\x1b[0;92mNEW\x1b[0m] Device {name} Thing\n")), [Act::Show(Step::Pairing), Act::Say("scan off".into()), Act::Say(format!("pair {name}"))]);
        assert_eq!(talk.hear(&format!("Attempting to pair with {name}\n\rDiscovery stopped\n")), []);
    }

    #[test]
    fn shows_the_code_to_type_and_how_much_of_it_is_typed() {
        let mut talk = Talk::new(KEYBOARD);
        pairing(&mut talk);
        assert_eq!(talk.hear("\r\x1b[0;91m[agent]\x1b[0m Passkey: \x1b[1;30m\x1b[1;37m0482"), [], "half a code");
        assert_eq!(talk.hear("13\n\x1b[0m\x1b[0;94m[MX Master 3]> \x1b[0m"), [Act::Show(Step::Type { code: "048213".into(), typed: 0 })]);
        assert_eq!(talk.hear("\r\x1b[0;91m[agent]\x1b[0m Passkey: \x1b[1;30m048\x1b[1;37m213\n"), [Act::Show(Step::Type { code: "048213".into(), typed: 3 })]);
        let next = [Act::Show(Step::Connecting), Act::Say(format!("trust {KEYBOARD}")), Act::Say(format!("connect {KEYBOARD}"))];
        assert_eq!(talk.hear("\rPairing successful\n"), next);
        assert_eq!(talk.hear("\rAttempting to connect to X\n\rConnection successful\n"), [Act::Show(Step::Done { connected: true, why: None })]);
    }

    #[test]
    fn lets_a_phone_begin() {
        const PHONE: &str = "A4:50:46:0A:0B:0C";
        let mut talk = Talk::open();
        let say = |l: &str| Act::Say(l.into());
        assert_eq!(talk.hear("\r      \rAgent registered\n"), [say("default-agent"), say("pairable on"), say("discoverable on")]);
        assert_eq!(talk.hear("\rDefault agent request successful\n\rChanging pairable on succeeded\n\rChanging discoverable on succeeded\n"), [Act::Show(Step::Visible)]);
        // A known device that nobody lets in
        assert_eq!(talk.hear("\r[agent] Authorize service 0000110b-0000-1000-8000-00805f9b34fb (yes/no): "), [say("no")]);
        // One that changes its mind
        let guest = |name: Option<&str>| Act::Show(Step::Guest { address: PHONE.into(), name: name.map(Into::into) });
        let same = |code: &str| Act::Show(Step::Same { code: code.into() });
        assert_eq!(talk.hear(&format!("\n\r[CHG] Device {PHONE} Connected: yes\n\rRequest confirmation\n\r[agent] Confirm passkey 004711 (yes/no): ")), [guest(None), same("004711")]);
        assert_eq!(talk.hear("\r\nRequest canceled\n"), [Act::Show(Step::Visible)]);
        // And comes back
        assert_eq!(talk.hear(&format!("\r[NEW] Device {PHONE} Redmi Note 9\n\r[agent] Confirm passkey 123456 (yes/no): ")), [guest(Some("Redmi Note 9")), same("123456")]);
        assert_eq!(talk.hear(&format!("yes\n\r[CHG] Device {PHONE} Bonded: yes\n\r[CHG] Device {PHONE} Paired: yes\n")), [Act::Say(format!("trust {PHONE}"))]);
        assert_eq!(talk.hear("\r[agent] Authorize service 0000110d-0000-1000-8000-00805f9b34fb (yes/no): "), [say("yes")]);
        assert_eq!(talk.hear(&format!("yes\n\r[CHG] Device {PHONE} Trusted: yes\n\rChanging {PHONE} trust succeeded\n")), [Act::Show(Step::Done { connected: false, why: None })]);
    }

    /// Version 5.66 puts a mark on both sides of each colour.
    #[test]
    fn counts_only_digits_as_typed() {
        let mut talk = Talk::new(KEYBOARD);
        pairing(&mut talk);
        assert_eq!(talk.hear("\r[agent] Passkey: \x01\x1b[1;30m\x02048\x01\x1b[1;37m\x02213\n"), [Act::Show(Step::Type { code: "048213".into(), typed: 3 })]);
    }

    #[test]
    fn asks_each_question_once() {
        let mut talk = Talk::new("AC:3E:B1:44:55:66");
        pairing(&mut Talk::new(KEYBOARD));
        started(&mut talk);
        assert_eq!(talk.hear("Device AC:3E:B1:44:55:66 (public)\n"), [Act::Show(Step::Pairing), Act::Say("pair AC:3E:B1:44:55:66".into())]);
        assert_eq!(talk.hear("\rRequest confirmation\n\r\x1b[1;39m\x1b[1;39m[agent] Confirm passkey 0073"), []);
        assert_eq!(talk.hear("91 (yes/no): \x1b[0m\x1b[0m"), [Act::Show(Step::Same { code: "007391".into() })]);
        assert_eq!(talk.hear("yes\n\x1b[0;94m[MX Master 3]> \x1b[0m"), []);
        assert_eq!(talk.hear("\r[agent] Authorize service 0000110e-0000-1000-8000-00805f9b34fb (yes/no): "), [Act::Say("yes".into())]);
        assert_eq!(talk.hear("yes\n"), []);
        assert_eq!(talk.hear("\r[agent] Enter PIN code: "), [Act::Show(Step::Pin { only_digits: false })]);
        assert_eq!(talk.hear("1234\n"), []);
        assert_eq!(talk.hear("Failed to pair: org.bluez.Error.AuthenticationFailed\n"), [Act::Fail("It did not take the code, or did not want to pair.".into())]);
    }

    #[test]
    fn a_pairing_without_a_connection_is_still_one() {
        let mut talk = Talk::new(KEYBOARD);
        pairing(&mut talk);
        talk.hear("\rFailed to pair: org.bluez.Error.AlreadyExists\n");
        let acts = talk.hear("\rFailed to connect: org.bluez.Error.NotAvailable br-connection-profile-unavailable\n");
        assert!(matches!(&acts[..], [Act::Show(Step::Done { connected: false, why: Some(why) })] if why.contains("plays sound")), "{acts:?}");
    }

    #[test]
    fn takes_only_addresses() {
        assert!(is_address("34:88:5D:11:22:33"));
        for bad in ["", "34:88:5d:11:22:33", "34-88-5D-11-22-33", "34:88:5D:11:22:3", "34:88:5D:11:22:33 ", "34:88:5D:11:22:G3"] {
            assert!(!is_address(bad), "{bad}");
        }
    }

    #[test]
    fn says_what_to_do() {
        assert!(in_words("Call failed: br-connection-page-timeout").contains("does not answer"));
        assert!(in_words("Call failed: Connection timed out").contains("does not answer"));
        assert!(in_words("Failed to pair: org.bluez.Error.ConnectionAttemptFailed").contains("does not answer"));
        assert_eq!(in_words("Call failed: Something new\n"), "The device says: Something new");
    }
}
