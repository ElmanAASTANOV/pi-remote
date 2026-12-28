//! Flue, the small web server in front of the apps on the device: web addresses, https and load balancing. It has a
//! repository of its own. The app carries one version of it inside and puts it on the device as a service of Stoker.
//! What the app and Flue say to each other is the command line of Flue, with JSON.

use crate::devices::Device;
use crate::ssh::{fnv1a, now_ms, ErrorKind, Ssh, SshError};
use crate::stoker::{is_older, Lines};
use crate::files::{check_path, DENY};
use crate::trash::{encode, full_path, trash_name, TO_TRASH};
use crate::upload::Job;
use serde::Serialize;
use serde_json::Value;
use std::path::PathBuf;

const VERSION: &str = env!("FLUE_VERSION");
const ARM: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/flue-arm"));
const ARM64: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/flue-arm64"));

const STATE: &str = r#"
echo "machine $(uname -m)"
p=/var/lib/stoker/apps/flue/flue
a=/var/lib/flue/addresses.json
if [ -x $p ]; then
  echo "version $($p version 2>/dev/null)"
  [ -r $a ] && echo "addresses $(cat $a)"
fi
[ -d /etc/flue ] && echo kept
exit 0
"#;

// Another program that holds a port gets named before anything changes. If a step fails, all that this run did goes again.
// Stoker may hold them for apps. It lets go right before Flue starts, since Flue gives up if it gets no port at all. What to
// tell Stoker comes in front of the program: $4 lines to let go, and as many to take all back.
// The program belongs to root, so that Flue, which strangers talk to, can't change itself.
const INSTALL: &str = r#"
PATH=$PATH:/usr/sbin:/sbin
S=/usr/local/bin/stoker D=/var/lib/stoker/apps/flue E=/etc/flue V=/var/lib/flue
[ "$(id -u)" = 0 ] || { echo 'Only root may add Flue' >&2; exit 1; }
[ -x $S ] || { echo 'Flue needs Stoker, which is not on this device' >&2; exit 1; }
ask() { a=$(printf '%s\n' "$1" | $S call 2>&1); case $a in '{"ok"'*) ;; *) echo "$a" >&2; return 1 ;; esac; }
answers() {
  i=0
  until $D/flue status >/dev/null 2>&1; do
    i=$((i + 1))
    [ $i -lt 50 ] || return 1
    sleep 0.2
  done
}
[ -x $D/flue ] && old=yes || old=
if [ -z "$old" ]; then
  for p in "$2" "$3"; do
    by=$(ss -Hltnp "sport = :$p" 2>/dev/null | sed -n 's/.*users:(("\([^"]*\)".*/\1/p' | grep -vx stoker | head -n 1)
    [ -z "$by" ] || { cat >/dev/null; echo "$by uses port $p" >&2; exit 45; }
  done
  uid=$(id -u flue 2>/dev/null)
  [ "${uid:-0}" -lt 1000 ] || { echo 'There is a person called flue on this device, so Flue can not use that name' >&2; exit 1; }
fi
umask 022
t=$(mktemp -d /var/lib/stoker/.flue-XXXXXX) || exit
trap 'rm -rf -- "$t"' EXIT
: > "$t/go"; : > "$t/back"
i=0; while [ $i -lt "$4" ] && IFS= read -r l; do printf '%s\n' "$l" >> "$t/go"; i=$((i + 1)); done
i=0; while [ $i -lt "$4" ] && IFS= read -r l; do printf '%s\n' "$l" >> "$t/back"; i=$((i + 1)); done
cat > "$t/flue" || exit
[ "$(wc -c < "$t/flue")" -eq "$1" ] || { echo 'Flue did not arrive whole. Try again.' >&2; exit 1; }
chmod 755 "$t/flue" && "$t/flue" version >/dev/null || { echo 'Flue does not run on this device' >&2; exit 1; }

if [ -n "$old" ]; then
  cp -p $D/flue "$t/old" && mv -f "$t/flue" $D/flue || exit
  # The new one takes the open ports over, and no visitor notices. Before 0.1.2, Flue could not do that yet.
  { $D/flue handover >/dev/null 2>&1 || ask '{"do":"restart","name":"flue"}'; } && answers && exit
  mv -f "$t/old" $D/flue && ask '{"do":"restart","name":"flue"}' && answers && echo 'The new Flue does not start here, so the old one is back.' >&2
  exit 1
fi

user= etc= var= service= moved=
undo() {
  # The last thing Flue itself said, without the time.
  why=$($S logs flue -n 20 2>/dev/null | grep -vF '[stoker]' | sed 's/^[0-9-]* [0-9:]* //' | tail -n 1)
  [ -z "$service" ] || ask '{"do":"remove","name":"flue","files":false}' 2>/dev/null
  rm -rf $D
  [ -z "$user" ] || userdel flue 2>/dev/null
  [ -z "$etc" ] || rm -rf $E
  [ -z "$var" ] || rm -rf $V
  [ -z "$moved" ] || while IFS= read -r l; do ask "$l"; done < "$t/back"
  [ -z "$why" ] || printf '%s\n' "$why" >&2
  case $why in 'Port '*' is taken by '*) exit 45 ;; esac
  exit 1
}
if [ -z "$uid" ]; then useradd --system --user-group --no-create-home --home-dir $V --shell /usr/sbin/nologin flue >&2 || exit; user=yes; fi
[ -d $E ] || etc=yes
[ -d $V ] || var=yes
mkdir -p $E/certificates $V || undo
if [ ! -e $E/flue.toml ]; then printf 'http = %s\nhttps = %s\n' "$2" "$3" > $E/flue.toml || undo; fi
chown -R root:flue $E && find $E -type d -exec chmod 750 {} + && find $E -type f -exec chmod 640 {} + && chown -R flue:flue $V && chmod 700 $V || undo
rm -rf $D
ask '{"do":"save","new":true,"config":{"name":"flue","title":"Flue","runner":"program","entry":"flue","args":["serve"],"user":"flue","ports":[],"low_ports":true,"memory_limit_mb":30}}' || undo
service=yes
chown root:root $D && chmod 755 $D && mv "$t/flue" $D/flue && chown root:root $D/flue || undo
moved=yes
while IFS= read -r l; do ask "$l" || undo; done < "$t/go"
ask '{"do":"start","name":"flue"}' && answers || undo
"#;

// Folders with websites and the apps stay in any case. What is kept goes to root, since the number of the user may go
// to somebody else.
const REMOVE: &str = r#"
PATH=$PATH:/usr/sbin:/sbin
[ "$(id -u)" = 0 ] || { echo 'Only root may remove Flue' >&2; exit 1; }
a=$(printf '{"do":"remove","name":"flue","files":false}\n' | /usr/local/bin/stoker call 2>&1)
case $a in '{"ok"'* | *'"missing"'*) ;; *) echo "$a" >&2; exit 1 ;; esac
rm -rf /var/lib/stoker/apps/flue || exit
if [ "$1" = everything ]; then
  rm -rf /etc/flue /var/lib/flue || exit
else
  for d in /etc/flue /var/lib/flue; do [ ! -d $d ] || { chown -R root:root $d && chmod 700 $d; } || exit; done
fi
! id flue >/dev/null 2>&1 || userdel flue >&2 || exit
! getent group flue >/dev/null || groupdel flue >&2
"#;

/// Websites that came from here are in folders of this one, and nowhere else. So a new version can only ever replace a website.
/// Not in the folder of Flue's own data, since that goes when somebody deletes all of Flue. Websites stay.
const WEBSITES: &str = "/srv/flue";

// The files arrived in the hidden folder $2. Flue has to be able to read them there before the old version goes to the trash.
// The new one belongs to whoever had the old one.
const PUBLISH: &str = r#"
PATH=$PATH:/usr/sbin:/sbin
real "$1" || exit 12
d=$r new=.pi-remote-site-$2 name=$3
if [ "$6" = fresh ]; then
  k=2; while [ -e "$d/$name" ] || [ -L "$d/$name" ]; do name=$3-$k; k=$((k + 1)); done
fi
chmod -R a+rX -- "$d/$new" || exit
runuser -u flue -- test -r "$d/$new/index.html" || { echo "Flue may not look into $d. Let everybody open that folder first." >&2; exit 1; }
[ -L "$d/$name" ] && { echo "$name shows a folder on the device. Change the files there." >&2; exit 1; }
if [ -d "$d/$name" ]; then
  chown -R --reference="$d/$name" -- "$d/$new" || exit
  to_trash "$d" "$name" "$4" "$5" || { echo "The old version in $d/$name can not go to the trash, so nothing has changed." >&2; exit 1; }
fi
mv -nT -- "$d/$new" "$d/$name" && printf %s "$d/$name"
"#;

const FORGET: &str = r#"
[ -d "$1/.pi-remote-site-$2" ] || exit 0
rm -rf -- "${1:?}/.pi-remote-site-${2:?}"
"#;

const FOLDER: &str = r#"
PATH=$PATH:/usr/sbin:/sbin
if ! [ -d "$1" ]; then echo missing; elif ! [ -f "$1/index.html" ]; then echo bare
elif ! runuser -u flue -- test -r "$1/index.html"; then echo closed; else echo fine; fi
"#;

const WEBSITES_THERE: &str = r#"
for d in "$1"/*/; do
  d=${d%/}; [ -f "$d/index.html" ] || continue
  if [ -L "$d" ]; then t=$(readlink -f -- "$d"); else t=; fi
  printf '%s\0%s\0' "$d" "$t"
done
exit 0
"#;

// A folder of the device becomes a website. It stays where it is and gets a link here. If Flue may not look into it, a copy
// comes here, without hidden files, since those are often secrets and everybody on the device may read the copy.
const ADOPT: &str = r#"
PATH=$PATH:/usr/sbin:/sbin
umask 022
[ -f "$2/index.html" ] || { echo "There is no index.html in $2. That is the page visitors see first." >&2; exit 1; }
real "$2" || exit 12
from=$r
mkdir -p -- "$1" && real "$1" || exit 12
d=$r
case "$d/" in "$from/"*) echo "This folder holds all websites. Choose the folder of one." >&2; exit 1 ;; esac
[ "${from%/*}" = "$d" ] && { printf %s "$from"; exit 0; }
name=$3 k=2
while [ -e "$d/$name" ] || [ -L "$d/$name" ]; do
  [ -z "$5" ] && [ "$(readlink -f -- "$d/$name")" = "$from" ] && { printf %s "$d/$name"; exit 0; }
  name=$3-$k; k=$((k + 1))
done
if [ "$5" ]; then
  new=$d/.pi-remote-site-${4:?}
  trap 'rm -rf -- "${new:?}"' EXIT
  cp -rP --preserve=timestamps -T -- "$from" "$new" && find "$new" -mindepth 1 -name '.*' -prune -exec rm -rf -- {} + && chmod -R a+rX -- "$new" || exit 1
  runuser -u flue -- test -r "$new/index.html" || { echo "Flue may not look into $d. Let everybody open that folder first." >&2; exit 1; }
  mv -nT -- "$new" "$d/$name" && [ -d "$d/$name" ] || exit 1
else
  runuser -u flue -- test -r "$from/index.html" || { echo "Flue may not look into $from." >&2; exit 1; }
  ln -s -T -- "$from" "$d/$name" || exit 1
fi
printf %s "$d/$name"
"#;

// Each request as root checks the password, and that alone keeps a Pi Zero W busy for two seconds. So one request brings all
// that the pages need: "look" the settings, certificates and keys in one line, "and-look" the same after a change.
const CALL: &str = r#"
f=/var/lib/stoker/apps/flue/flue
look() {
  s=$($f settings </dev/null) && c=$($f certificates </dev/null) && k=$($f keys </dev/null) || exit
  printf '{"now":%s,"certificates":%s,"keys":%s}\n' "$s" "$c" "$k"
}
case $1 in
  look) look ;;
  and-look) shift; $f "$@" || exit; echo; look ;;
  watch) look; exec $f "$@" ;;
  *) exec $f "$@" ;;
esac
"#;

#[derive(Debug, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct State {
    /// The version on the device. None if there is no Flue.
    pub version: Option<String>,
    /// True if the app carries a newer one.
    pub old: bool,
    pub newest: &'static str,
    /// Settings are there, maybe from an earlier Flue.
    pub kept: bool,
    /// Where each address leads. Flue tells that much to everybody on the device, since 0.1.4.
    pub addresses: Option<Value>,
}

#[derive(Debug, PartialEq, Eq, PartialOrd, Ord, Serialize)]
pub struct Website {
    pub folder: String,
    /// Where its files really are, if they stayed in another folder of the device.
    pub from: Option<String>,
}

fn read_state(text: &str) -> State {
    let version = text.lines().find_map(|l| l.strip_prefix("version ")).map(|v| v.trim().to_string());
    let addresses = text.lines().find_map(|l| l.strip_prefix("addresses ")).and_then(|a| serde_json::from_str(a).ok());
    State { old: version.as_ref().is_some_and(|v| is_older(v, VERSION)), version, newest: VERSION, kept: text.lines().any(|l| l == "kept"), addresses }
}

fn build_for(machine: &str) -> Option<&'static [u8]> {
    match machine {
        "aarch64" => Some(ARM64),
        "armv6l" | "armv7l" | "armv8l" => Some(ARM),
        _ => None,
    }
}

/// What the app may ask Flue. The rest of its command line is for people.
fn may_ask(args: &[&str]) -> bool {
    let name = |n: &str| !n.is_empty() && !n.starts_with('-');
    match args {
        ["and-look", rest @ ..] => !matches!(rest, ["look" | "and-look", ..]) && may_ask(rest),
        ["look" | "settings" | "save" | "certificates" | "home-certificate" | "keys"] | ["status", "--json"] => true,
        ["certificate" | "key", "add" | "remove", n] => name(n),
        _ => false,
    }
}

impl Ssh {
    pub fn flue_state(&self, device: &Device) -> Result<State, SshError> {
        Ok(read_state(&self.flue_script(device, STATE, &[], b"")?))
    }

    /// Adds Flue or brings it up to date. Needs root and a running Stoker. An error of the kind "exists" names the
    /// program that has one of the two ports. Then nothing has changed. `moves` are the settings of the services whose ports
    /// Stoker passes on. It stops that, and whoever calls this tells Flue to go on with it.
    pub fn flue_install(&self, device: &Device, http: u16, https: u16, moves: &[Value]) -> Result<State, SshError> {
        let as_me = Device { run_as: None, ..device.clone() };
        let facts = self.flue_script(&as_me, STATE, &[], b"")?;
        let machine = facts.lines().find_map(|l| l.strip_prefix("machine ")).unwrap_or_default();
        let program = build_for(machine).ok_or_else(|| SshError::other(format!("Flue runs on Raspberry Pis and other ARM devices. This one has another processor ({machine}).")))?;
        self.flue_put(device, program, http, https, moves)?;
        self.flue_state(&as_me)
    }

    pub fn flue_put(&self, device: &Device, program: &[u8], http: u16, https: u16, moves: &[Value]) -> Result<(), SshError> {
        let save = |config: &Value| format!("{}\n", serde_json::json!({ "do": "save", "config": config }));
        let without = |config: &Value| { let mut c = config.clone(); c["forward"] = serde_json::json!([]); c };
        // As input and not as arguments, which everybody on the device can read. Settings may hold secrets.
        let mut input: Vec<u8> = moves.iter().map(|c| save(&without(c))).chain(moves.iter().map(save)).collect::<String>().into_bytes();
        input.extend_from_slice(program);
        self.flue_script(device, INSTALL, &[&program.len().to_string(), &http.to_string(), &https.to_string(), &moves.len().to_string()], &input).map(drop)
    }

    /// With `everything`, its settings, certificates and API keys go too.
    pub fn flue_uninstall(&self, device: &Device, everything: bool) -> Result<(), SshError> {
        self.flue_script(device, REMOVE, &[if everything { "everything" } else { "" }], b"").map(drop)
    }

    /// Runs one command of Flue and gives back what it prints.
    pub fn flue_call(&self, device: &Device, args: &[String], input: &str) -> Result<String, SshError> {
        let args: Vec<&str> = args.iter().map(String::as_str).collect();
        if !may_ask(&args) {
            return Err(SshError::other("Flue has no such command"));
        }
        self.flue_script(device, CALL, &args, input.as_bytes())
    }

    /// First sends what "look" gives, then what Flue does right now, every few seconds, until `job` is stopped or the connection breaks.
    pub fn flue_watch(&self, device: &Device, job: &Job, seconds: u32, on_status: impl Fn(Value)) -> Result<(), SshError> {
        let mut lines = Lines::default();
        self.stream(device, job, CALL, &["watch", &seconds.max(1).to_string()], |bytes| {
            let Some(text) = lines.take(bytes) else { return };
            let count = text.lines().count();
            // Of several numbers only the newest ones matter.
            text.lines().enumerate().filter(|(i, l)| i + 1 == count || l.starts_with("{\"now\"")).filter_map(|(_, l)| serde_json::from_str(l).ok()).for_each(&on_status);
        })
    }

    /// Sends a website of plain files and puts it in place as a whole. Gives back its folder. A `fresh` one never replaces another.
    /// The version before goes to the trash.
    pub fn flue_publish(
        &self, device: &Device, job: &Job, sources: &[PathBuf], name: &str, fresh: bool, progress: impl Fn(u64, u64),
    ) -> Result<String, SshError> {
        if name.is_empty() || !name.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
            return Err(SshError::other("The folder of a website has only letters, digits and dashes in its name"));
        }
        if !sources.iter().any(|s| s.ends_with("index.html")) {
            return Err(SshError::other("There is no index.html in it"));
        }
        let number = format!("{:016x}", fnv1a(&format!("{}{:?}{name}", now_ms(), std::thread::current().id())));
        let hidden = format!("{WEBSITES}/.pi-remote-site-{number}");
        let done = self.upload(device, job, sources, &hidden, true, false, progress).and_then(|_| {
            job.check()?;
            let args = [WEBSITES, &number, name, &trash_name(name), &encode(&full_path(WEBSITES, name)), if fresh { "fresh" } else { "" }];
            self.flue_script(device, &format!("{DENY}{TO_TRASH}{PUBLISH}"), &args, b"")
        });
        if done.is_err() {
            let _ = self.flue_script(device, FORGET, &[WEBSITES, &number], b"");
        }
        done
    }

    /// The folders of all websites from here, with or without an address.
    pub fn flue_websites(&self, device: &Device) -> Result<Vec<Website>, SshError> {
        let text = self.flue_script(device, WEBSITES_THERE, &[WEBSITES], b"")?;
        let parts: Vec<&str> = text.split_terminator('\0').collect();
        let mut found: Vec<Website> = parts.chunks_exact(2).map(|p| Website { folder: p[0].into(), from: Some(p[1]).filter(|f| !f.is_empty()).map(String::from) }).collect();
        // Each device sorts in its own language.
        found.sort();
        Ok(found)
    }

    /// Makes a website of a folder that is on the device already, and gives back its place among the websites.
    pub fn flue_adopt(&self, device: &Device, path: &str, copy: bool) -> Result<String, SshError> {
        check_path(path)?;
        let last = path.trim_end_matches('/').rsplit('/').next().unwrap_or("");
        let name: String = last.chars().map(|c| if c.is_ascii_alphanumeric() { c } else { '-' }).collect();
        let name = Some(name.trim_matches('-')).filter(|n| !n.is_empty()).unwrap_or("website");
        let number = format!("{:016x}", fnv1a(&format!("{}{:?}{path}", now_ms(), std::thread::current().id())));
        self.flue_script(device, &format!("{TO_TRASH}{ADOPT}"), &[WEBSITES, path, name, &number, if copy { "copy" } else { "" }], b"")
    }

    /// Whether Flue can show this folder of the device: "fine", "missing", "bare" without an index.html, or "closed" if Flue may not read it.
    pub fn flue_folder(&self, device: &Device, path: &str) -> Result<String, SshError> {
        check_path(path)?;
        Ok(self.flue_script(device, FOLDER, &[path], b"")?.trim().to_string())
    }

    fn flue_script(&self, device: &Device, script: &str, args: &[&str], input: &[u8]) -> Result<String, SshError> {
        let output = self.script(device, script, args, input)?;
        let says = String::from_utf8_lossy(&output.stderr);
        match output.status.code() {
            Some(0) => Ok(String::from_utf8_lossy(&output.stdout).into_owned()),
            Some(45) => Err(SshError::new(ErrorKind::Exists, says.trim())),
            Some(126 | 127) => Err(SshError::missing("Flue is not on this device")),
            _ => Err(SshError::other(says.trim())),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn carries_a_program_for_each_kind_of_pi() {
        let machine = |bytes: &[u8]| (bytes[4], u16::from_le_bytes([bytes[18], bytes[19]]));
        assert_eq!(machine(build_for("armv6l").unwrap()), (1, 40));
        assert_eq!(machine(build_for("aarch64").unwrap()), (2, 183));
        assert!(build_for("x86_64").is_none());
    }

    #[test]
    fn reads_the_state() {
        let there = read_state("machine armv6l\nversion 0.0.9\naddresses {\"http\":80}\nkept\n");
        assert_eq!(there.addresses, Some(serde_json::json!({ "http": 80 })));
        assert!(there.old && there.kept && there.version.as_deref() == Some("0.0.9"));
        assert_eq!(read_state("machine armv6l\n"), State { newest: VERSION, ..State::default() });
    }

    #[test]
    fn asks_only_what_the_app_needs() {
        assert!(may_ask(&["settings"]) && may_ask(&["key", "add", "My phone"]) && may_ask(&["status", "--json"]));
        for bad in [&["serve"][..], &[], &["check", "/etc/shadow"], &["key", "add", "--x"], &["certificate", "add"], &["watch", "1"]] {
            assert!(!may_ask(bad), "{bad:?}");
        }
    }
}
