//! Reads what the device knows about Wi-Fi, saves networks and joins them.
//!
//! Joining another network can cut the device off from this Mac. So the device does it on its own, and goes back to
//! the network it came from unless the app reaches it again within a minute.

use crate::devices::Device;
use crate::ssh::{Ssh, SshError};
use serde::{Deserialize, Serialize};
use std::process::Stdio;
use std::sync::mpsc;
use std::time::{Duration, Instant};

/// All that a saved network holds but its password, and what the device got from the router if it is in use.
const FACTS: &str = r#"
LC_ALL=C.UTF-8 # with plain C, nmcli prints "?" for every letter that is not English
facts() {
  nmcli -t -e no -f connection.id,connection.autoconnect,connection.autoconnect-priority,connection.timestamp,802-11-wireless.ssid,802-11-wireless.hidden,802-11-wireless-security.key-mgmt,802-1x.identity,ipv4.method,ipv4.addresses,ipv4.gateway,ipv4.dns connection show uuid "$1" 2>/dev/null </dev/null || return
  dev=$(nmcli -g GENERAL.DEVICES connection show uuid "$1" 2>/dev/null </dev/null)
  [ -n "$dev" ] || return 0
  nmcli -t -e no -f IP4,DHCP4 connection show uuid "$1" 2>/dev/null </dev/null
  echo "live.device:$dev"
  echo "live.hardware:$(cat "/sys/class/net/$dev/address" 2>/dev/null)"
  ip -o addr show dev "$dev" 2>/dev/null | awk '{ print "live.address:" $4 }'
  PATH=$PATH:/usr/sbin:/sbin
  echo "live.country:$(iw reg get 2>/dev/null | sed -n 's/^country \(..\):.*/\1/p' | head -n 1)"
  echo "live.saving:$(iw dev "$dev" get power_save 2>/dev/null | sed 's/.*: *//')"
}
"#;

const DETAILS: &str = r#"
command -v nmcli >/dev/null || exit 40
facts "$1" | sed 's/^/fact:/' | grep . || exit 44
"#;

/// Only root gets it. It goes to the app through the connection and is kept nowhere.
const PASSWORD: &str = r#"
LC_ALL=C.UTF-8
for f in 802-11-wireless-security.psk 802-1x.password 802-11-wireless-security.wep-key0; do
  p=$(nmcli -s -e no -g $f connection show uuid "$1") || exit
  [ -z "$p" ] || { printf %s "$p"; exit 0; }
done
"#;

// One tagged line per fact. src/probe/wifi.ts reads them. Many systems let only root search, and nmcli does not say so: it
// prints the old list and ends well. So this asks for the right first, and says if there is none.
const WIFI: &str = r#"
command -v nmcli >/dev/null || exit 0
echo tool:nmcli
nmcli -t -f WIFI general 2>/dev/null | sed 's/^/radio:/'
if [ "$1" = scan ]; then
  search() { "$@" nmcli -t -f SSID device wifi list --rescan yes >/dev/null 2>&1; }
  case $(nmcli -t general permissions 2>/dev/null | sed -n 's/.*[.]wifi[.]scan://p') in
    auth | no) if sudo -n true 2>/dev/null; then search sudo -n; else echo refused:scan; fi ;;
    *) search ;; # old versions do not know this right
  esac
fi
nmcli -t -f ACTIVE,SIGNAL,SECURITY,CHAN,FREQ,RATE,BSSID,SSID device wifi list --rescan no 2>/dev/null | sed 's/^/net:/'
nmcli -t -f UUID,TYPE,AUTOCONNECT,TIMESTAMP,NAME connection show 2>/dev/null |
while IFS=: read -r uuid type auto used name; do
  [ "$type" = 802-11-wireless ] || continue
  ssid=$(nmcli -g 802-11-wireless.ssid connection show uuid "$uuid" 2>/dev/null </dev/null)
  printf 'saved:%s:%s:%s:%s:%s\n' "$uuid" "$auto" "$used" "$ssid" "$name"
done
now=$(nmcli -t -f UUID,TYPE connection show --active 2>/dev/null | sed -n 's/:802-11-wireless$//p' | head -n 1)
[ -z "$now" ] || { echo "active:$now"; facts "$now" | sed 's/^/fact:/'; }
exit 0
"#;

/// Writes the settings the way NetworkManager keeps them. The password comes in through the input, so it never shows
/// in the device's list of processes.
const SAVE: &str = r#"
command -v nmcli >/dev/null || exit 40
umask 077
f="/etc/NetworkManager/system-connections/pi-remote-$1.nmconnection"
cat > "$f" || exit
nmcli connection load "$f" >&2 && nmcli -g connection.uuid connection show uuid "$1" >/dev/null 2>&1 && exit 0
rm -f -- "$f"
exit 42
"#;

const NEW_PASSWORD: &str = r#"
LC_ALL=C.UTF-8
IFS= read -r p
printf 'set 802-11-wireless-security.psk %s\nsave persistent\nquit\n' "$p" | nmcli connection edit uuid "$1" >/dev/null 2>&1
[ "$(nmcli -s -e no -g 802-11-wireless-security.psk connection show uuid "$1" 2>/dev/null)" = "$p" ] || exit 42
"#;

/// Changes a saved network, or a copy of it that can be tried while the old one stays. Prints the id of what it changed.
/// A new password comes in through the input.
const EDIT: &str = r#"
LC_ALL=C.UTF-8
u=$1 copy=$2 new=$3; shift 3
if [ "$copy" = yes ]; then
  name=$(nmcli -e no -g connection.id connection show uuid "$u") || exit
  u=$(nmcli connection clone uuid "$u" "$name" | sed -n 's/.*(\([0-9a-f-]*\))\.$/\1/p')
  [ -n "$u" ] || exit 42
fi
undo() { [ "$copy" = no ] || nmcli connection delete uuid "$u" >/dev/null 2>&1; exit 42; }
if [ "$new" = yes ]; then
  IFS= read -r p
  printf 'set 802-11-wireless-security.psk %s\nsave persistent\nquit\n' "$p" | nmcli connection edit uuid "$u" >/dev/null 2>&1
  [ "$(nmcli -s -e no -g 802-11-wireless-security.psk connection show uuid "$u" 2>/dev/null)" = "$p" ] || undo
fi
nmcli connection modify uuid "$u" "$@" >/dev/null || undo
printf %s "$u"
"#;

const CHANGE: &str = r#"
case $1 in
  forget) nmcli connection delete uuid "$2" >/dev/null ;;
  auto) nmcli connection modify uuid "$2" connection.autoconnect yes ;;
  manual) nmcli connection modify uuid "$2" connection.autoconnect no ;;
  on) nmcli radio wifi on ;;
  *) exit 2 ;;
esac
"#;

/// Runs on the device by itself, because the connection to this Mac may break on the way.
const JOB: &str = r#"
new=$1 old=$2 stay=$3 dir=$4
say() { printf '%s\n' "$*" > "$dir/state.new" && mv -f "$dir/state.new" "$dir/state"; }
back() {
  if [ -z "$old" ]; then nmcli connection down uuid "$new" >/dev/null 2>&1
  elif [ "$old" != "$new" ]; then nmcli --wait 40 connection up uuid "$old" >/dev/null 2>&1; fi
}
say trying
if why=$(nmcli --wait 45 connection up uuid "$new" 2>&1); then
  say up
  [ "$stay" = yes ] && exit 0
  n=0
  while [ $n -lt "$5" ]; do
    [ -e "$dir/answer/ok" ] && { say joined; exit 0; }
    sleep 1; n=$((n + 1))
  done
  back; say returned
else
  back; say "failed $(printf %s "$why" | tr '\n' ' ')"
fi
exit 0
"#;

const JOIN: &str = r#"
command -v nmcli >/dev/null || exit 40
dir=/run/pi-remote-wifi
[ "$(cat $dir/state 2>/dev/null)" = trying ] && systemctl is-active -q pi-remote-wifi 2>/dev/null && exit 43
rm -rf $dir && mkdir -m 755 $dir $dir/answer || exit
chown "${SUDO_USER:-root}" $dir/answer
cat > $dir/job
echo trying > $dir/state
old=$(nmcli -t -f UUID,TYPE connection show --active 2>/dev/null | sed -n 's/:802-11-wireless$//p' | head -n 1)
if command -v systemd-run >/dev/null; then
  systemctl reset-failed pi-remote-wifi 2>/dev/null
  systemctl stop pi-remote-wifi 2>/dev/null
  systemd-run --quiet --collect --unit=pi-remote-wifi sh $dir/job "$1" "$old" "$2" $dir "$3" || exit
else
  setsid sh $dir/job "$1" "$old" "$2" $dir "$3" </dev/null >/dev/null 2>&1 &
fi
"#;

/// Seconds the device waits for the app before it goes back.
const PATIENCE: &str = "60";

const ASK: &str = r#"s=$(cat /run/pi-remote-wifi/state) && printf "%s" "$s"; [ "$s" = up ] && : > /run/pi-remote-wifi/answer/ok"#;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewNetwork {
    pub name: String,
    /// Empty for an open network.
    pub password: String,
    /// True when it takes only the newest kind of password check, WPA3.
    pub only_wpa3: bool,
    pub hidden: bool,
    pub auto: bool,
    /// The device joins the one with the highest number first. 0 is normal.
    #[serde(default)]
    pub priority: i32,
    /// None when the router gives out the address.
    #[serde(default)]
    pub by_hand: Option<Address>,
}

/// An address for the device that the user chose.
#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct Address {
    /// With its size, such as "192.168.1.50/24".
    pub address: String,
    pub router: String,
    pub dns: Vec<String>,
}

/// What can be changed about a saved network.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WifiEdit {
    /// None to leave it as it is.
    pub password: Option<String>,
    pub hidden: bool,
    pub auto: bool,
    pub priority: i32,
    pub by_hand: Option<Address>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase", tag = "end")]
pub enum JoinEnd {
    Joined,
    /// The device could not join. It is back on the network it came from.
    WrongPassword,
    OutOfReach,
    Failed { why: String },
    /// It joined, but this Mac could not reach it there, so it went back.
    Returned,
    /// It joined and stays there, but this Mac can't reach it.
    Gone,
}

/// For a value in NetworkManager's files.
fn escaped(text: &str) -> String {
    let body = text.replace('\\', "\\\\");
    let bare = body.trim_start_matches(' ');
    format!("{}{bare}", "\\s".repeat(body.len() - bare.len()))
}

fn settings(network: &NewNetwork, uuid: &str) -> String {
    let id: String = network.name.chars().map(|c| if c.is_control() { ' ' } else { c }).collect();
    let ssid: String = network.name.bytes().map(|b| format!("{b};")).collect();
    let mut text = format!(
        "[connection]\nid={}\nuuid={uuid}\ntype=wifi\nautoconnect={}\nautoconnect-priority={}\n\n[wifi]\nmode=infrastructure\nssid={ssid}\nhidden={}\n",
        escaped(&id), network.auto, network.priority, network.hidden
    );
    if !network.password.is_empty() {
        let way = if network.only_wpa3 { "sae" } else { "wpa-psk" };
        text += &format!("\n[wifi-security]\nkey-mgmt={way}\npsk={}\n", escaped(&network.password));
    }
    text += &match &network.by_hand {
        Some(a) => format!("\n[ipv4]\nmethod=manual\naddress1={}\ngateway={}\ndns={}\n", a.address, a.router, a.dns.iter().map(|d| format!("{d};")).collect::<String>()),
        None => "\n[ipv4]\nmethod=auto\n".into(),
    };
    text + "\n[ipv6]\nmethod=auto\n"
}

/// Only true addresses may reach the device's settings.
fn check_address(a: &Address) -> Result<(), SshError> {
    let ip = |text: &str| text.parse::<std::net::Ipv4Addr>().is_ok();
    let (own, size) = a.address.split_once('/').unwrap_or((&a.address, ""));
    let sized = size.parse::<u8>().is_ok_and(|n| (1..=32).contains(&n));
    match [(ip(own) && sized, &a.address), (ip(&a.router), &a.router)].into_iter().chain(a.dns.iter().map(|d| (ip(d), d))).find(|(good, _)| !good) {
        Some((_, wrong)) => Err(SshError::other(format!("\"{wrong}\" is not an address"))),
        None => Ok(()),
    }
}

fn check_password(password: &str) -> Result<(), SshError> {
    let hex = password.len() == 64 && password.bytes().all(|b| b.is_ascii_hexdigit());
    if !hex && !(8..=63).contains(&password.len()) {
        return Err(SshError::other("A Wi-Fi password has 8 to 63 characters"));
    }
    if password.bytes().any(|b| !(b' '..=b'~').contains(&b)) {
        return Err(SshError::other("A Wi-Fi password can only have plain letters, digits and signs"));
    }
    Ok(())
}

/// For a network the device already has. Its tool drops spaces at the start, and by then the old password is gone.
fn check_changed_password(password: &str) -> Result<(), SshError> {
    if password.starts_with(' ') {
        return Err(SshError::other("The device can't change to a password that starts with a space. Forget this network and add it again"));
    }
    check_password(password)
}

fn is_uuid(text: &str) -> Result<(), SshError> {
    let good = text.len() >= 8 && text.bytes().all(|b| b.is_ascii_hexdigit() || b == b'-');
    if good { Ok(()) } else { Err(SshError::other("The app does not know this network")) }
}

fn new_uuid() -> Result<String, SshError> {
    let mut b = [0u8; 16];
    getrandom::fill(&mut b).map_err(|e| SshError::other(e.to_string()))?;
    b[6] = b[6] & 0x0f | 0x40;
    b[8] = b[8] & 0x3f | 0x80;
    let hex: String = b.iter().map(|b| format!("{b:02x}")).collect();
    Ok([&hex[..8], &hex[8..12], &hex[12..16], &hex[16..20], &hex[20..]].join("-"))
}

fn ended(state: &str) -> Option<JoinEnd> {
    match state.split_once(' ').unwrap_or((state, "")) {
        // The app has just reached it, so the device will find the answer.
        ("up" | "joined", _) => Some(JoinEnd::Joined),
        ("returned", _) => Some(JoinEnd::Returned),
        ("failed", why) => Some(if why.contains("ecrets were required") || why.contains("802-11-wireless-security") {
            JoinEnd::WrongPassword
        } else if why.contains("could not be found") || why.contains("No network with SSID") || why.contains("not available") {
            JoinEnd::OutOfReach
        } else {
            JoinEnd::Failed { why: why.trim().trim_start_matches("Error: ").into() }
        }),
        _ => None,
    }
}

impl Ssh {
    /// With `scan` the device looks for networks first. If only root may do that, a line "refused:scan" says so.
    pub fn wifi(&self, device: &Device, scan: bool) -> Result<String, SshError> {
        let output = self.script(device, &format!("{FACTS}{WIFI}"), &[if scan { "scan" } else { "known" }], b"")?;
        Ok(String::from_utf8_lossy(&output.stdout).into_owned())
    }

    /// All settings of one saved network but its password, in the lines that `wifi` also gives for the one in use.
    pub fn wifi_details(&self, device: &Device, uuid: &str) -> Result<String, SshError> {
        is_uuid(uuid)?;
        self.wifi_script(device, &format!("{FACTS}{DETAILS}"), &[uuid], b"")
    }

    /// Empty when the device has none for this network.
    pub fn wifi_password(&self, device: &Device, uuid: &str) -> Result<String, SshError> {
        is_uuid(uuid)?;
        self.wifi_script(device, PASSWORD, &[uuid], b"")
    }

    fn wifi_script(&self, device: &Device, script: &str, args: &[&str], input: &[u8]) -> Result<String, SshError> {
        let output = self.script(device, script, args, input)?;
        let stderr = String::from_utf8_lossy(&output.stderr);
        match output.status.code() {
            Some(0) => Ok(String::from_utf8_lossy(&output.stdout).into_owned()),
            Some(44) => Err(SshError::missing("The device no longer has this network")),
            Some(40) => Err(SshError::other("This device does not use NetworkManager, so the app can't change its networks")),
            Some(42) => Err(SshError::other(format!("The device did not take these settings. {}", stderr.trim()))),
            Some(43) => Err(SshError::other("The device is still busy with another network")),
            _ if stderr.contains("unknown connection") || stderr.contains("no such connection") => Err(SshError::missing("The device no longer has this network")),
            _ => Err(SshError::other(stderr.trim())),
        }
    }

    /// Saves a network without joining it. Gives back its id.
    pub fn save_wifi(&self, device: &Device, network: &NewNetwork) -> Result<String, SshError> {
        if network.name.is_empty() || network.name.len() > 32 {
            return Err(SshError::other("The name of a Wi-Fi network has 1 to 32 characters"));
        }
        if !network.password.is_empty() {
            check_password(&network.password)?;
        }
        network.by_hand.as_ref().map_or(Ok(()), check_address)?;
        let uuid = new_uuid()?;
        self.wifi_script(device, SAVE, &[&uuid], settings(network, &uuid).as_bytes())?;
        Ok(uuid)
    }

    pub fn set_wifi_password(&self, device: &Device, uuid: &str, password: &str) -> Result<(), SshError> {
        is_uuid(uuid)?;
        check_changed_password(password)?;
        self.wifi_script(device, NEW_PASSWORD, &[uuid], format!("{password}\n").as_bytes()).map(drop)
    }

    /// Changes a saved network and gives back its id. With `copy` it changes a copy that the device does not join by
    /// itself, so the old settings are still there if the new ones do not work.
    pub fn edit_wifi(&self, device: &Device, uuid: &str, edit: &WifiEdit, copy: bool) -> Result<String, SshError> {
        is_uuid(uuid)?;
        edit.password.as_deref().map_or(Ok(()), check_changed_password)?;
        edit.by_hand.as_ref().map_or(Ok(()), check_address)?;
        let yes = |on: bool| if on { "yes" } else { "no" };
        let priority = edit.priority.to_string();
        let none = Address { address: String::new(), router: String::new(), dns: vec![] };
        let by_hand = edit.by_hand.as_ref().unwrap_or(&none);
        let dns = by_hand.dns.join(" ");
        let args = [
            uuid, yes(copy), yes(edit.password.is_some()),
            "connection.autoconnect", yes(edit.auto && !copy), "connection.autoconnect-priority", &priority,
            "802-11-wireless.hidden", yes(edit.hidden),
            "ipv4.method", if edit.by_hand.is_some() { "manual" } else { "auto" },
            "ipv4.addresses", &by_hand.address, "ipv4.gateway", &by_hand.router, "ipv4.dns", &dns,
        ];
        self.wifi_script(device, EDIT, &args, format!("{}\n", edit.password.as_deref().unwrap_or("")).as_bytes())
    }

    /// `what` is "forget", "auto", "manual" or "on".
    pub fn change_wifi(&self, device: &Device, what: &str, uuid: &str) -> Result<(), SshError> {
        if what != "on" {
            is_uuid(uuid)?;
        }
        self.wifi_script(device, CHANGE, &[what, uuid], b"").map(drop)
    }

    /// Joins a saved network and waits for the end. With `stay` the device does not go back if this Mac can't reach it.
    pub fn join_wifi(&self, device: &Device, uuid: &str, stay: bool) -> Result<JoinEnd, SshError> {
        self.join_wifi_with(device, uuid, stay, PATIENCE)
    }

    pub fn join_wifi_with(&self, device: &Device, uuid: &str, stay: bool, patience: &str) -> Result<JoinEnd, SshError> {
        is_uuid(uuid)?;
        self.wifi_script(device, JOIN, &[uuid, if stay { "yes" } else { "no" }, patience], JOB.as_bytes())?;
        let started = Instant::now();
        // Joining takes up to 45 seconds, going back up to 40 more.
        let limit = Duration::from_secs(if stay { 90 } else { 110 + patience.parse::<u64>().unwrap_or(60) });
        let end = loop {
            std::thread::sleep(Duration::from_millis(1500));
            if let Some(end) = self.wifi_state(device).and_then(|s| ended(&s)) {
                break end;
            }
            if started.elapsed() > limit {
                break JoinEnd::Gone;
            }
        };
        self.drop_if_dead(device);
        Ok(end)
    }

    /// Asks on a connection of its own, because the shared one may hang since the address changed.
    fn wifi_state(&self, device: &Device) -> Option<String> {
        let mut command = self.own_connection(device, &["-o", "ConnectTimeout=6", "-o", "ServerAliveInterval=3"]);
        let output = command.arg(ASK).stdin(Stdio::null()).stderr(Stdio::null()).output().ok()?;
        Some(String::from_utf8_lossy(&output.stdout).into_owned()).filter(|s| !s.is_empty())
    }

    /// Closes the shared connection if nothing comes back on it, so the next click opens a new one at once.
    fn drop_if_dead(&self, device: &Device) {
        let plain = Device { run_as: None, ..device.clone() };
        std::thread::scope(|scope| {
            let (done, answer) = mpsc::channel();
            let asked = &plain;
            scope.spawn(move || done.send(self.script(asked, "\ntrue", &[], b"").is_ok()));
            if answer.recv_timeout(Duration::from_secs(6)).is_err() {
                self.disconnect(&plain); // which also ends the question above
            }
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_settings_that_survive_odd_names() {
        let network = NewNetwork { name: "Café; #1".into(), password: "  back\\slash;#".into(), only_wpa3: false, hidden: true, auto: false, priority: 10, by_hand: None };
        let text = settings(&network, "u");
        assert!(text.contains("ssid=67;97;102;195;169;59;32;35;49;\n"), "{text}");
        assert!(text.contains("psk=\\s\\sback\\\\slash;#\n") && text.contains("hidden=true") && text.contains("autoconnect=false"));
        let open = settings(&NewNetwork { password: String::new(), ..network }, "u");
        assert!(!open.contains("security") && open.contains("priority=10\n") && open.contains("[ipv4]\nmethod=auto\n"));
    }

    #[test]
    fn writes_only_true_addresses() {
        let home = Address { address: "192.168.1.50/24".into(), router: "192.168.1.1".into(), dns: vec!["192.168.1.1".into(), "1.1.1.1".into()] };
        assert!(check_address(&home).is_ok());
        let network = NewNetwork { name: "x".into(), password: String::new(), only_wpa3: false, hidden: false, auto: true, priority: 0, by_hand: Some(home.clone()) };
        assert!(settings(&network, "u").contains("[ipv4]\nmethod=manual\naddress1=192.168.1.50/24\ngateway=192.168.1.1\ndns=192.168.1.1;1.1.1.1;\n"));
        for wrong in ["192.168.1.50", "192.168.1.50/33", "192.168.1.50/0", "1.2.3/24", "1.2.3.4/24\nmethod=x"] {
            assert!(check_address(&Address { address: wrong.into(), ..home.clone() }).is_err(), "{wrong}");
        }
        assert!(check_address(&Address { router: String::new(), ..home.clone() }).is_err());
        assert!(check_address(&Address { dns: vec!["one".into()], ..home }).is_err());
    }

    #[test]
    fn reads_how_it_ended() {
        assert_eq!(ended("trying"), None);
        assert_eq!(ended("up"), Some(JoinEnd::Joined));
        assert_eq!(ended("returned"), Some(JoinEnd::Returned));
        assert_eq!(ended("failed Error: Connection activation failed: Secrets were required, but not provided. "), Some(JoinEnd::WrongPassword));
        assert_eq!(ended("failed Error: Connection activation failed: The Wi-Fi network could not be found "), Some(JoinEnd::OutOfReach));
        assert_eq!(ended("failed Error: No address"), Some(JoinEnd::Failed { why: "No address".into() }));
    }

    #[test]
    fn checks_passwords() {
        assert!(check_password("1234567").is_err() && check_password("12345678").is_ok());
        assert!(check_password(&"a".repeat(64)).is_ok() && check_password(&"z".repeat(64)).is_err());
        assert!(check_password("pässword1").is_err());
        assert!(is_uuid("1; reboot").is_err() && is_uuid(&new_uuid().unwrap()).is_ok());
    }
}
