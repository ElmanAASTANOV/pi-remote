//! Small scripts for the pages of Service Manager: services of the system, jobs, scripts at startup and logs.
//!
//! The screen names a tool and gives its values. Only what is in `TOOLS` can run, and each value has to pass its check
//! first. Nothing stays on the device. A change that could cut off this Mac runs on trial, see `unit.sh`.

use crate::devices::{Device, RunAs};
use crate::keys::ONLY_KEYS;
use crate::ssh::{now_ms, ErrorKind, Ssh, SshError};
use crate::upload::Job;
use std::io::Write;
use std::process::Stdio;
use std::time::{Duration, Instant};

/// Shorter than the 30 seconds of the device, so our own word comes first.
const PATIENCE: Duration = Duration::from_secs(24);
const COMMON: &str = include_str!("tools/common.sh");
const SETTLE: &str = concat!(include_str!("tools/common.sh"), include_str!("tools/settle.sh"));
const DISKS: &str = include_str!("tools/disk-common.sh");
const HARDWARE: &str = include_str!("tools/hw-common.sh");
const VPNS: &str = include_str!("tools/vpn-common.sh");
const TUNNEL: &str = include_str!("tools/tunnel-common.sh");
const MOST_INPUT: usize = 256 * 1024;

/// What a value may be.
enum Is {
    /// `ssh.service`, `getty@tty1.service`
    Unit,
    Timer,
    /// `job-…` or `startup-…`, as in the names of our own files
    Task,
    User,
    Number,
    OneOf(&'static [&'static str]),
    /// One line of anything. The scripts only use it in quotes.
    Line,
    /// `/etc/crontab` or a file in `/etc/cron.d`
    CronFile,
    /// 1 to 65535
    Port,
    /// `sda1`, `mmcblk0p2`: the name of a disk or a part of one, without the folder
    Disk,
    /// A place on a disk in sectors, or the number that tells disks apart
    Big,
    /// What people call a part of a disk. All kinds of file systems take 11 signs.
    Label,
    /// `SHA256:…` of an SSH key
    Print,
    /// `nm:<uuid>`, `unit:<service>`, `tailscale` or `zerotier:<network>`
    Vpn,
    /// A new VPN, whose name is also that of its network card
    VpnName,
    /// `pi-zero`: what a device calls itself
    Host,
    /// `photos.local`
    HomeName,
    /// `photos.example.com`
    Domain,
    /// The same without a star, for one address on the internet
    Public,
    /// `192.168.1.8`
    Address,
    /// `Family photos`: what a shared folder is called in the network
    Share,
    /// A folder, from the top
    Folder,
    /// Names of users with a space between them
    Users,
    /// The same, or nothing
    Maybe(&'static Is),
}
use Is::*;

impl Is {
    fn fits(&self, value: &str) -> bool {
        let made_of = |more: &str| !value.is_empty() && value.len() <= 200 && value.chars().all(|c| c.is_ascii_alphanumeric() || more.contains(c));
        let unit = |ending: &str| made_of("@:._\\-") && !value.starts_with(['-', '.']) && value.len() > ending.len() && value.ends_with(ending);
        match self {
            Unit => unit(".service"),
            Timer => unit(".timer"),
            Task => {
                let name = value.strip_prefix("job-").or_else(|| value.strip_prefix("startup-"));
                name.is_some_and(|n| !n.is_empty() && !n.starts_with('-') && n.len() <= 60 && n.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-'))
            }
            User => made_of("._-") && !value.starts_with('-'),
            Number => !value.is_empty() && value.len() <= 6 && value.chars().all(|c| c.is_ascii_digit()),
            OneOf(all) => all.contains(&value),
            Line => value.len() <= 4000 && !value.contains(['\n', '\r', '\0']),
            CronFile => {
                value == "/etc/crontab"
                    || value.strip_prefix("/etc/cron.d/").is_some_and(|n| !n.is_empty() && n.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-'))
            }
            Port => value.len() <= 5 && !value.starts_with(['0', '+']) && value.parse::<u16>().is_ok(),
            Disk => made_of("") && value.starts_with(|c: char| c.is_ascii_lowercase()),
            Big => !value.is_empty() && value.len() <= 14 && value.chars().all(|c| c.is_ascii_digit()),
            Label => value.len() <= 11 && made_of("_-") && value.starts_with(|c: char| c.is_ascii_alphanumeric()),
            Print => value.strip_prefix("SHA256:").is_some_and(|p| p.len() == 43 && p.chars().all(|c| c.is_ascii_alphanumeric() || c == '+' || c == '/')),
            Vpn => match value.split_once(':') {
                None => value == "tailscale",
                Some(("nm", uuid)) => uuid.len() == 36 && uuid.chars().all(|c| c.is_ascii_hexdigit() || c == '-'),
                Some(("zerotier", network)) => network.len() == 16 && network.chars().all(|c| c.is_ascii_hexdigit()),
                Some(("unit", name)) => name.strip_suffix(".service").and_then(|n| n.split_once('@')).is_some_and(|(kind, n)| {
                    matches!(kind, "wg-quick" | "openvpn-client" | "openvpn") && !n.is_empty() && n.len() <= 100 && !n.starts_with(['-', '.']) && n.chars().all(|c| c.is_ascii_alphanumeric() || "_=+.-".contains(c))
                }),
                _ => false,
            },
            VpnName => value.len() <= 15 && made_of("_-") && value.starts_with(|c: char| c.is_ascii_alphanumeric()),
            Host => value.len() <= 63 && value.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-') && !value.is_empty() && !value.starts_with('-') && !value.ends_with('-'),
            // Somebody may have put names with more parts into the list by hand. Those can still go.
            HomeName => value.ends_with(".local") && Domain.fits(value),
            Domain => value.len() <= 253 && value.contains('.') && value.strip_prefix("*.").unwrap_or(value).split('.').all(|part| Host.fits(&part.replace('_', "a"))),
            Public => !value.contains(['*', '_']) && !value.ends_with(".local") && Domain.fits(value),
            Address => value.parse::<std::net::Ipv4Addr>().is_ok(),
            Share => value.chars().count() <= 40 && value.trim() == value && value.chars().next().is_some_and(char::is_alphanumeric) && value.chars().all(|c| c.is_alphanumeric() || " ._-".contains(c)) && !value.ends_with('.'),
            Folder => value.starts_with('/') && Line.fits(value),
            Users => value.split(' ').all(|name| User.fits(name)),
            Maybe(is) => value.is_empty() || is.fits(value),
        }
    }
}

const YES: Is = OneOf(&["yes", "no"]);
const SIZES: Is = OneOf(&["10M", "50M", "100M", "500M"]);

#[rustfmt::skip]
const TOOLS: &[(&str, &str, &[Is])] = &[
    ("units", include_str!("tools/units.sh"), &[]),
    ("unit", include_str!("tools/unit.sh"), &[OneOf(&["start", "stop", "restart", "on", "off", "kill"]), Unit]),
    ("unit-file", include_str!("tools/unit-file.sh"), &[Unit]),
    ("boot", include_str!("tools/boot.sh"), &[]),
    ("tasks", include_str!("tools/tasks.sh"), &[]),
    ("task-text", include_str!("tools/task-text.sh"), &[Task]),
    ("task-save", include_str!("tools/task-save.sh"), &[Task, Line, User, Line, YES, YES]),
    ("task", include_str!("tools/task.sh"), &[OneOf(&["run", "stop", "on", "off", "delete"]), Task]),
    ("timer", include_str!("tools/timer.sh"), &[OneOf(&["on", "off", "run"]), Timer]),
    ("cron", include_str!("tools/cron.sh"), &[Maybe(&User), Maybe(&CronFile), Line, Line, Line, Line]),
    ("cron-check", include_str!("tools/cron-check.sh"), &[]),
    ("journal", include_str!("tools/journal.sh"), &[Number, Maybe(&Unit), Maybe(&OneOf(&["0", "1", "2", "3", "4", "5", "6", "7"])), Line, Line, Line, YES, Line, YES]),
    ("journal-facts", include_str!("tools/journal-facts.sh"), &[]),
    ("journal-do", include_str!("tools/journal-do.sh"), &[OneOf(&["keep", "forget", "shrink"]), Maybe(&SIZES)]),
    ("hw-facts", include_str!("tools/hw-facts.sh"), &[]),
    ("hw-set", include_str!("tools/hw-set.sh"), &[OneOf(&["i2c", "spi", "serial", "console", "onewire", "camera"]), OneOf(&["on", "off"])]),
    ("pins", include_str!("tools/pins.sh"), &[YES]),
    ("pin-set", include_str!("tools/pin-set.sh"), &[Number, OneOf(&["in", "out"]), OneOf(&["up", "down", "none", "high", "low"])]),
    ("disk-facts", include_str!("tools/disk-facts.sh"), &[]),
    ("disk", include_str!("tools/disk.sh"), &[
        OneOf(&["mount", "unmount", "auto", "manual", "eject", "format", "rename", "delete", "add", "erase", "setup", "grow"]),
        Disk, Big, Maybe(&OneOf(&["ext4", "vfat", "exfat"])), Maybe(&Label), User, Maybe(&Big), Maybe(&Big),
    ]),
    ("disk-health", include_str!("tools/disk-health.sh"), &[OneOf(&["ask", "install"])]),
    ("share-facts", include_str!("tools/share-facts.sh"), &[]),
    ("share", include_str!("tools/share.sh"), &[OneOf(&["install"])]),
    ("share-set", include_str!("tools/share.sh"), &[OneOf(&["set"]), Maybe(&Share), Share, Folder, YES, YES, Maybe(&Users)]),
    ("share-remove", include_str!("tools/share.sh"), &[OneOf(&["remove"]), Share]),
    ("share-people", include_str!("tools/share-people.sh"), &[OneOf(&["list"])]),
    ("share-person", include_str!("tools/share-people.sh"), &[OneOf(&["set", "remove"]), User]),
    ("pulse", include_str!("tools/pulse.sh"), &[Number]),
    ("port-holder", include_str!("tools/port-holder.sh"), &[OneOf(&["who", "stop"]), Port, Line]),
    ("https-facts", include_str!("tools/https-facts.sh"), &[]),
    ("https", include_str!("tools/https.sh"), &[OneOf(&["on", "off"]), Port, Port]),
    ("cert-renew", include_str!("tools/cert-renew.sh"), &[User]),
    ("ssh-facts", include_str!("tools/ssh-facts.sh"), &[]),
    ("ssh-port", include_str!("tools/ssh-set.sh"), &[OneOf(&["port"]), Port]),
    ("ssh-set", include_str!("tools/ssh-set.sh"), &[OneOf(&["passwords", "root"]), OneOf(&["yes", "key", "no"])]),
    ("ssh-marks", include_str!("tools/ssh-set.sh"), &[OneOf(&["marks"]), OneOf(&["on", "off"])]),
    ("ssh-user", include_str!("tools/ssh-set.sh"), &[OneOf(&["allow", "deny"]), User]),
    ("ssh-power", include_str!("tools/ssh-power.sh"), &[OneOf(&["pause", "off", "on"])]),
    ("ssh-key", include_str!("tools/ssh-key.sh"), &[OneOf(&["add"])]),
    ("ssh-key-remove", include_str!("tools/ssh-key.sh"), &[OneOf(&["remove"]), Print]),
    ("wifi-off", include_str!("tools/wifi-off.sh"), &[]),
    ("vpn-facts", include_str!("tools/vpn-facts.sh"), &[]),
    ("vpn", include_str!("tools/vpn.sh"), &[OneOf(&["up", "down", "auto", "manual"]), Vpn]),
    ("vpn-add", include_str!("tools/vpn-add.sh"), &[OneOf(&["nm", "wg-quick", "openvpn"]), VpnName]),
    ("vpn-remove", include_str!("tools/vpn-remove.sh"), &[Vpn]),
    ("vpn-signin", include_str!("tools/vpn-signin.sh"), &[]),
    ("tunnel-facts", include_str!("tools/tunnel-facts.sh"), &[]),
    ("tunnel-install", include_str!("tools/tunnel-install.sh"), &[]),
    ("tunnel-signin", include_str!("tools/tunnel-signin.sh"), &[OneOf(&["ask", "forget"])]),
    ("tunnel-look", include_str!("tools/tunnel-look.sh"), &[Port]),
    ("tunnel-add", include_str!("tools/tunnel-add.sh"), &[Public, Port, OneOf(&["http", "https"]), YES]),
    ("tunnel", include_str!("tools/tunnel.sh"), &[OneOf(&["on", "off", "pause", "resume", "remove", "forget"]), Maybe(&Public)]),
    ("tunnel-remove", include_str!("tools/tunnel-remove.sh"), &[]),
    ("tunnel-check", include_str!("tools/tunnel-check.sh"), &[Public]),
    ("tunnel-count", include_str!("tools/tunnel-count.sh"), &[]),
    ("tunnel-traffic", include_str!("tools/tunnel-traffic.sh"), &[Number]),
    ("tunnel-speed", include_str!("tools/tunnel-speed.sh"), &[Public]),
    ("names-facts", include_str!("tools/names-facts.sh"), &[]),
    ("names-near", include_str!("tools/names-near.sh"), &[]),
    ("name-ask", include_str!("tools/name-ask.sh"), &[HomeName]),
    ("name-set", include_str!("tools/name-set.sh"), &[Maybe(&HomeName), Maybe(&HomeName), Maybe(&Address)]),
    ("host-name", include_str!("tools/host-name.sh"), &[Line, Host]),
    ("domain-look", include_str!("tools/domain-look.sh"), &[Domain, Number, Number]),
];

/// Without these, this Mac may no longer reach the device.
const WAY_IN: &[&str] = &["ssh", "sshd", "NetworkManager", "wpa_supplicant", "dhcpcd", "systemd-networkd", "networking", "ifupdown", "dbus", "dbus-broker", "tailscaled"];

/// `stop` of the network cuts this Mac off. Turning it off only counts from the next start, so a trial would prove nothing.
fn needs_trial(name: &str, args: &[String]) -> bool {
    if matches!(name, "ssh-port" | "ssh-set" | "ssh-marks" | "ssh-user" | "host-name" | "wifi-off") {
        return true;
    }
    let [what, unit] = args else { return false };
    if name == "vpn" {
        return matches!(what.as_str(), "up" | "down");
    }
    let unit = unit.trim_end_matches(".service").split('@').next().unwrap_or_default();
    name == "unit" && matches!(what.as_str(), "stop" | "restart" | "kill") && WAY_IN.contains(&unit)
}

fn find(name: &str, args: &[String]) -> Result<String, SshError> {
    let (_, script, takes) = TOOLS.iter().find(|t| t.0 == name).ok_or_else(|| SshError::other(said!("said.thereNoSuchTool")))?;
    if takes.len() != args.len() {
        return Err(SshError::other(said!("said.somethingMissingFor")));
    }
    if let Some((_, value)) = takes.iter().zip(args).find(|(is, value)| !is.fits(value)) {
        return Err(SshError::other(said!("said.deviceCantTakeHere", value = value.chars().take(60).collect::<String>())));
    }
    Ok([COMMON, match name { "hw-facts" | "hw-set" => HARDWARE, "disk" | "disk-facts" | "disk-health" => DISKS, "vpn" | "vpn-facts" | "vpn-add" | "vpn-remove" => VPNS, _ if name.starts_with("tunnel") => TUNNEL, _ => "" }, script].concat())
}

impl Ssh {
    pub fn tool(&self, device: &Device, name: &str, args: &[String], input: &str) -> Result<String, SshError> {
        let script = find(name, args)?;
        if input.len() > MOST_INPUT {
            return Err(SshError::other(said!("said.tooLong")));
        }
        let trial = needs_trial(name, args).then(|| format!("{:x}", now_ms()));
        // How this Mac has to get in after the change.
        let (mut reach, mut options) = (device.clone(), vec![]);
        match (name, args) {
            ("ssh-port", [_, port]) => {
                reach.port = port.parse().ok();
                if let Some((known, _)) = self.known_as(device)? {
                    options = vec!["-o".to_string(), format!("HostKeyAlias={known}")];
                }
            }
            // Those who come by the name of the device have to find it under the new one.
            ("host-name", [old, new]) if self.settings(device)?.address.eq_ignore_ascii_case(&format!("{old}.local")) => {
                reach.address = Some(format!("{new}.local"));
                if let Some((known, _)) = self.known_as(device)? {
                    options = vec!["-o".to_string(), format!("HostKeyAlias={known}")];
                }
            }
            ("ssh-set", [what, value]) if what == "passwords" && value == "no" => {
                if !self.key_works(device) {
                    return Err(SshError::other(said!("said.hasNoKeyOpens")));
                }
                options = ONLY_KEYS.map(String::from).into();
            }
            _ => {}
        }
        let options: Vec<&str> = options.iter().map(String::as_str).collect();
        let mut args: Vec<&str> = args.iter().map(String::as_str).collect();
        args.extend(trial.as_deref());
        let output = match (self.script(device, &script, &args, input.as_bytes()), &trial) {
            // The change may have cut the very connection that waits for the answer.
            (Err(e), Some(_)) if matches!(e.kind, ErrorKind::Dropped | ErrorKind::Unreachable | ErrorKind::Other) => {
                self.settle(device, &reach, &options, trial.as_deref().unwrap())?;
                return self.after(device, &reach).map(|()| String::new());
            }
            (output, _) => output?,
        };
        let says = String::from_utf8_lossy(&output.stderr).trim().to_string();
        match output.status.code() {
            Some(0) => {}
            Some(43) if device.run_as.is_none() => return Err(SshError::new(ErrorKind::Denied, said!("said.onlyAdministratorMayDo"))),
            Some(43) => return Err(SshError::new(ErrorKind::NoAdmin, said!("said.onlyAdministratorMayDo"))),
            Some(44) => return Err(SshError::other(says)),
            _ => return Err(SshError::other(if says.is_empty() { said!("said.deviceCouldNotDo2").into() } else { says })),
        }
        if let Some(trial) = &trial {
            self.settle(device, &reach, &options, trial)?;
            self.after(device, &reach)?;
        }
        Ok(String::from_utf8_lossy(&output.stdout).into_owned())
    }

    /// Hands on whole lines only, so a sign of more than one byte never gets cut.
    pub fn watch_tool(&self, device: &Device, job: &Job, name: &str, args: &[String], mut on_text: impl FnMut(String)) -> Result<(), SshError> {
        let script = find(name, args)?;
        let args: Vec<&str> = args.iter().map(String::as_str).collect();
        let mut rest: Vec<u8> = Vec::new();
        self.stream(device, job, &script, &args, |bytes| {
            rest.extend_from_slice(bytes);
            if let Some(end) = rest.iter().rposition(|b| *b == b'\n') {
                let whole: Vec<u8> = rest.drain(..=end).collect();
                on_text(String::from_utf8_lossy(&whole).into_owned());
            }
        })
    }

    /// The change holds. What this Mac has to remember about it.
    fn after(&self, device: &Device, reach: &Device) -> Result<(), SshError> {
        if (reach.port, &reach.address) == (device.port, &device.address) { Ok(()) } else { self.trust_at(device, reach) }
    }

    /// Keeps a change that is on trial if this Mac still gets in. If not, the device goes back to how it was.
    fn settle(&self, device: &Device, reach: &Device, options: &[&str], trial: &str) -> Result<(), SshError> {
        let Err(says) = self.keep_if_reached(reach, options, SETTLE, trial) else { return Ok(()) };
        // The old connection may still stand. Then there is no need to wait for the device to do it by itself.
        Err(SshError::new(ErrorKind::Unreachable, match self.script(device, SETTLE, &["undo", trial], b"").map(|o| o.status.code()) {
            Ok(Some(0 | 45)) => said!("said.couldNoLongerReach", says = says).to_string(),
            _ => said!("said.couldNoLongerReachDevice").into(),
        }))
    }

    /// Knocks at the front door like anybody else, since the connection that is open already proves nothing. Says "keep"
    /// to the script `settle` when it gets in. Otherwise returns what ssh says.
    pub(crate) fn keep_if_reached(&self, device: &Device, options: &[&str], settle: &str, trial: &str) -> Result<(), String> {
        let since = Instant::now();
        loop {
            let mut command = self.own_connection(device, &[options, &["-o", "ConnectTimeout=5", "-o", "ServerAliveInterval=3", "-o", "ServerAliveCountMax=2"]].concat());
            command.arg(Self::script_line(device, settle, &["keep", trial]));
            let failed = |e: std::io::Error| said!("said.cantRunSsh", why = e);
            let mut child = command.stdin(Stdio::piped()).stdout(Stdio::null()).stderr(Stdio::piped()).spawn().map_err(failed)?;
            let _ = child.stdin.take().unwrap().write_all(&Self::input_start(device));
            let output = child.wait_with_output().map_err(failed)?;
            match output.status.code() {
                Some(0) => return Ok(()),
                Some(255) if since.elapsed() < PATIENCE => std::thread::sleep(Duration::from_millis(500)),
                Some(30) if device.run_as.as_ref().is_some_and(|r| r.password.is_some()) => {
                    // Its sudo wants no password.
                    let user = device.run_as.as_ref().unwrap().user.clone();
                    return self.keep_if_reached(&Device { run_as: Some(RunAs { user, password: None }), ..device.clone() }, options, settle, trial);
                }
                _ => return Err(String::from_utf8_lossy(&output.stderr).trim().to_string()),
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ok(name: &str, args: &[&str]) -> bool {
        find(name, &args.iter().map(|a| a.to_string()).collect::<Vec<_>>()).is_ok()
    }

    #[test]
    fn takes_only_what_fits() {
        assert!(ok("unit", &["stop", "getty@tty1.service"]));
        assert!(ok("unit", &["stop", r"systemd-fsck@dev-disk-by\x2duuid-1.service"]));
        for bad in ["", ".service", "-H.service", "a b.service", "a;reboot.service", "$(x).service", "a.timer", "../a.service"] {
            assert!(!ok("unit", &["stop", bad]), "{bad}");
        }
        assert!(!ok("unit", &["mask", "ssh.service"]));
        assert!(!ok("unit", &["stop"]));
        assert!(!ok("nothing", &[]));
        assert!(ok("task", &["delete", "job-night-copy"]));
        for bad in ["job-", "night", "job-../x", "job-A", "startup--x", "job-a b", ""] {
            assert!(!ok("task", &["delete", bad]), "{bad}");
        }
        assert!(ok("cron", &["", "/etc/cron.d/pihole", "a", "", "", ""]));
        for bad in ["/etc/passwd", "/etc/cron.d/", "/etc/cron.d/../passwd", "/etc/cron.d/a.b"] {
            assert!(!ok("cron", &["", bad, "a", "", "", ""]), "{bad}");
        }
        assert!(!ok("cron", &["", "", "a", "b\nc", "", ""]));
        assert!(!ok("cron", &["", "", "a", "b", "", "a name\n* * * * * reboot"]));
        let disk = |name: &str, label: &str| ok("disk", &["format", name, "123", "ext4", label, "pi", "", ""]);
        assert!(disk("mmcblk0p2", "Photos-2"));
        for (name, label) in [("/dev/sda", "a"), ("../sda", "a"), ("", "a"), ("sda 1", "a"), ("sda1", "-L"), ("sda1", "a b"), ("sda1", "much-too-long")] {
            assert!(!disk(name, label), "{name} {label}");
        }
        let share = |name: &str, folder: &str, people: &str| ok("share-set", &["set", "", name, folder, "yes", "no", people]);
        assert!(share("Family photos", "/mnt/Photos", "pi anna") && share("Fotos für Əli", "/home/pi/a b", "") && ok("share-remove", &["remove", "Photos"]));
        for (name, folder, people) in [("", "/a", "pi"), ("[global]", "/a", "pi"), ("a]", "/a", "pi"), ("a\nb", "/a", "pi"), ("a/b", "/a", "pi"), (" a", "/a", "pi"), ("a%u", "/a", "pi"), ("a", "b", "pi"), ("a", "/a\nguest ok = yes", "pi"), ("a", "/a", "pi  anna"), ("a", "/a", "@admins"), ("a", "/a", "pi\nx")] {
            assert!(!share(name, folder, people), "{name} {folder} {people}");
        }
        let uuid = "11111111-2222-4333-8444-555555555555";
        for good in ["tailscale", &format!("nm:{uuid}"), "zerotier:8056c2e21c000001", "unit:wg-quick@wg0.service", "unit:openvpn-client@my.home.service"] {
            assert!(ok("vpn", &["up", good]), "{good}");
        }
        for bad in ["", "nm:", "nm:1; reboot", "zerotier:8056", "unit:ssh.service", "unit:wg-quick@../x.service", "unit:wg-quick@.service", "unit:wg-quick@$(x).service", "tailscale0", "tailscale:"] {
            assert!(!ok("vpn", &["up", bad]), "{bad}");
        }
        assert!(ok("vpn-add", &["nm", "Berlin-1"]));
        for bad in ["", "-x", "a b", "sixteen-letters-", "../x", "a.b"] {
            assert!(!ok("vpn-add", &["nm", bad]), "{bad}");
        }
        assert!(ok("host-name", &["Old Name", "pi-zero-2"]) && ok("name-set", &["", "nas.local", "192.168.1.8"]) && ok("name-set", &["a.b.local", "", ""]) && ok("domain-look", &["*.example.co.uk", "80", "443"]));
        for bad in ["", "Pi", "pi zero", "-pi", "pi-", "pi.local", "pi;reboot", "$(x)", "pi'", &"a".repeat(64)] {
            assert!(!ok("host-name", &["old", bad]), "{bad}");
            assert!(!ok("name-ask", &[&format!("{bad}.local ")]), "{bad}");
        }
        for (name, ip) in [("nas", "192.168.1.8"), ("nas.lan", "192.168.1.8"), (".local", "192.168.1.8"), ("nas.local", "192.168.1"), ("nas.local", "192.168.1.8 x"), ("nas.local", "::1"), ("n as.local", "192.168.1.8")] {
            assert!(!ok("name-set", &["", name, ip]), "{name} {ip}");
        }
        assert!(ok("tunnel-add", &["music.example.co.uk", "4533", "http", "no"]) && ok("tunnel", &["off", ""]) && ok("tunnel", &["pause", "example.com"]));
        for bad in ["", "music", "*.example.com", "_a.example.com", "music.local", "Music.example.com", "a b.example.com", "a.example.com\non", "a\".example.com", "-a.example.com", "a..com", "$(x).example.com"] {
            assert!(!ok("tunnel-add", &[bad, "4533", "http", "no"]), "{bad}");
        }
        assert!(!ok("tunnel-add", &["a.example.com", "0", "http", "no"]) && !ok("tunnel-add", &["a.example.com", "80", "ssh", "no"]) && !ok("tunnel-look", &["80;"]));
        assert!(ok("ssh-port", &["port", "65535"]) && ok("ssh-key-remove", &["remove", "SHA256:+DiY3wvvV6TuJJhbpZisF/zLDA0zPMSvHdkr4UvCOqU"]));
        for bad in ["0", "022", "65536", "+22", "", "2 2"] {
            assert!(!ok("ssh-port", &["port", bad]), "{bad}");
        }
    }

    #[test]
    fn tries_what_could_cut_us_off() {
        let trial = |what: &str, unit: &str| needs_trial("unit", &[what.into(), unit.into()]);
        assert!(trial("stop", "NetworkManager.service") && trial("restart", "ssh.service") && trial("kill", "wpa_supplicant@wlan0.service"));
        assert!(!trial("off", "ssh.service") && !trial("start", "ssh.service") && !trial("stop", "cups.service"));
        let vpn = |what: &str| needs_trial("vpn", &[what.into(), "tailscale".into()]);
        assert!(vpn("up") && vpn("down") && !vpn("auto") && !needs_trial("vpn-remove", &["tailscale".into()]));
        assert!(needs_trial("wifi-off", &[]) && ok("wifi-off", &[]) && !ok("wifi-off", &["1"]));
        assert!(needs_trial("ssh-port", &["port".into(), "2200".into()]) && needs_trial("host-name", &["a".into(), "b".into()]) && needs_trial("ssh-set", &["root".into(), "no".into()]) && needs_trial("ssh-marks", &["marks".into(), "off".into()]) && !needs_trial("ssh-power", &["off".into()]));
    }
}
