//! The firewall of the device: who gets in at which port, and where its apps may go.
//!
//! The rules live in one nftables table of our own, so those of Tailscale or Docker stay as they are. A change first
//! runs on trial: the device takes it back after 30 seconds, unless this Mac reaches it over a new connection and says
//! that it may stay. The script that does this on the device is firewall.sh. It also puts the rules back at each start.

use crate::devices::{Device, RunAs};
use crate::ssh::{now_ms, ErrorKind, Ssh, SshError};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet};
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr};
use std::process::Stdio;
use std::time::{Duration, Instant};

const SCRIPT: &str = include_str!("firewall.sh");
/// Shorter than the 30 seconds of the device, so our own word comes first.
const PATIENCE: Duration = Duration::from_secs(24);
/// The first Stoker that tells the firewall when it starts a service.
const STOKER_TELLS: [u32; 3] = [0, 1, 3];

const NO_GROUPS: &str = "The system of this Pi can't tell the traffic of one app from the rest. A newer system can.";
const OLD_STOKER: &str = "Update Stoker in Service Manager first. This version does not tell the firewall when it starts an app.";
const BY_HAND: &str = "Somebody started this program by hand, so the Pi can't tell its traffic from the rest. Run it in Service Manager to change this.";

/// Anybody may read all of this. Only the count of visitors sent away takes root.
const FACTS: &str = r#"
PATH=$PATH:/usr/sbin:/sbin
K=/etc/pi-remote/firewall R=/run/pi-remote-firewall
echo "from:$SSH_CONNECTION"
[ -e $K/on ] && echo is:on
[ -e $R/live ] && echo is:live
command -v nft >/dev/null && echo is:nft
[ -d /run/systemd/system ] && echo is:systemd
v=$(uname -r)
case $(nft --version 2>/dev/null) in 'nftables v0.'*) old=yes ;; *) old= ;; esac # can't name control groups yet
if [ -z "$old" ] && [ -e /sys/fs/cgroup/cgroup.controllers ] && { [ -e /sys/module/nft_socket ] || grep -qs '/nft_socket\.ko' "/lib/modules/$v/modules.dep" "/lib/modules/$v/modules.builtin" || zcat /proc/config.gz 2>/dev/null | grep -q '^CONFIG_NFT_SOCKET=[ym]'; }; then echo is:groups; fi
grep -qs '^ENABLED=yes' /etc/ufw/ufw.conf && echo other:ufw
for o in firewalld nftables; do systemctl is-active -q $o 2>/dev/null && echo other:$o; done
systemctl is-active -q netfilter-persistent 2>/dev/null && [ -e /etc/iptables/rules.v4 ] && echo other:iptables
ip -o addr show 2>/dev/null | awk '{ print "addr:" $2 " " $4 }'
ip -4 route show default 2>/dev/null | sed -n 's/.* dev \([^ ]*\).*/way:\1/p' | head -n 1
[ -r $K/rules.json ] && printf 'saved:%s\n' "$(tr -d '\n' < $K/rules.json)" # echo would read the backslashes
if [ -S /run/stoker.sock ]; then
  echo "stoker:$(/usr/local/bin/stoker version 2>/dev/null)"
  printf 'services:%s\n' "$(printf '{"do":"list"}\n' | /usr/local/bin/stoker call 2>/dev/null | tr -d '\n')"
fi
if [ "$1" = count ]; then
  if [ "$(id -u)" = 0 ]; then S=; else S='sudo -n'; fi
  $S nft list counter inet pi_remote away 2>/dev/null | sed -n 's/.*packets \([0-9]*\) .*/away:\1/p'
fi
ss -Hlntup --cgroup 2>/dev/null | sed 's/^/port:/'
exit 0
"#;

/// $1 number of the trial, $2 rules for nft, $3 control groups, $4 what the app keeps, $5 the script
const TRY: &str = r#"
[ "$(id -u)" = 0 ] || exit 43
PATH=$PATH:/usr/sbin:/sbin
command -v nft >/dev/null || exit 45
D=/usr/local/lib/pi-remote K=/etc/pi-remote/firewall R=/run/pi-remote-firewall
umask 022
mkdir -p $D $K $R/new || exit 41
printf '%s' "$5" > $D/firewall.new && chmod 755 $D/firewall.new && mv -f $D/firewall.new $D/firewall || exit 41
printf '%s' "$2" > $R/new/rules.nft && printf '%s' "$3" > $R/new/groups && printf '%s\n' "$4" > $R/new/rules.json || exit 41
[ "$1" != stop ] || exec $D/firewall stop
exec $D/firewall try "$1"
"#;
const SETTLE: &str = "\nexec /usr/local/lib/pi-remote/firewall \"$1\" \"$2\"";

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Place {
    Home,
    Tailscale,
    Internet,
}
use Place::{Home, Internet, Tailscale};
const ALL: [Place; 3] = [Home, Tailscale, Internet];
const NEAR: [Place; 2] = [Home, Tailscale];

impl Place {
    fn name(self) -> &'static str {
        match self {
            Home => "home",
            Tailscale => "tailscale",
            Internet => "internet",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Tcp,
    Udp,
    Both,
}

/// A rule somebody made by hand.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Rule {
    pub id: String,
    pub title: String,
    pub from: u16,
    pub to: u16,
    pub kind: Kind,
    /// Who may use these ports of the device.
    #[serde(rename = "in")]
    pub ins: Vec<Place>,
    /// Where the device may call these ports of others.
    pub out: Vec<Place>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Fresh {
    #[serde(rename = "in")]
    pub ins: Vec<Place>,
    pub out: Vec<Place>,
}

impl Default for Fresh {
    fn default() -> Self {
        Fresh { ins: NEAR.into(), out: ALL.into() }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Port {
    pub port: u16,
    pub open: Vec<Place>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Out {
    pub group: String,
    pub open: Vec<Place>,
}

/// What the device keeps. Src/probe/firewall.ts has the same.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct Rules {
    pub on: bool,
    pub ports: Vec<Port>,
    pub out: Vec<Out>,
    pub own: Vec<Rule>,
    pub fresh: Fresh,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Door {
    pub port: u16,
    pub to: Option<u16>,
    pub open: Vec<Place>,
    /// The way this Mac is connected right now. Only the port of SSH has one.
    pub fixed: Vec<Place>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct NetApp {
    pub title: String,
    pub service: Option<String>,
    pub group: Option<String>,
    pub runner: Option<String>,
    pub doors: Vec<Door>,
    pub out: Option<Vec<Place>>,
    /// Why nobody can say where it may go, if so.
    pub why: Option<&'static str>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Inside {
    pub port: u16,
    pub title: String,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Firewall {
    pub on: bool,
    /// It should be on, but the device could not put its rules in place.
    pub broken: bool,
    pub other: Option<String>,
    pub tailscale: bool,
    pub home: String,
    pub apps: Vec<NetApp>,
    pub own: Vec<Rule>,
    pub fresh: Fresh,
    pub inside: Vec<Inside>,
    /// Why the device can't limit where new services go. None if it can.
    pub no_limits: Option<&'static str>,
    /// None if nobody asked, or if that takes a password.
    pub sent_away: Option<u64>,
}

// ---- What the device says ----

struct Facts<'a> {
    text: &'a str,
    saved: Rules,
}

fn bare(address: &str) -> Option<IpAddr> {
    let address = address.split('%').next()?.trim_matches(['[', ']']);
    Some(match address.parse().ok()? {
        IpAddr::V6(v6) => v6.to_ipv4_mapped().map_or(IpAddr::V6(v6), IpAddr::V4),
        v4 => v4,
    })
}

fn same_net(a: Ipv6Addr, b: Ipv6Addr, bits: u32) -> bool {
    bits > 0 && bits <= 128 && (u128::from(a) ^ u128::from(b)) >> (128 - bits) == 0
}

impl<'a> Facts<'a> {
    fn new(text: &'a str) -> Self {
        let mut facts = Facts { text, saved: Rules::default() };
        // What nobody can read counts as nothing: then the app shows the usual start.
        facts.saved = facts.first("saved").and_then(|s| serde_json::from_str(s).ok()).unwrap_or_default();
        facts
    }

    fn all(&self, name: &'a str) -> impl Iterator<Item = &'a str> {
        self.text.lines().filter_map(move |l| l.strip_prefix(name)?.strip_prefix(':')).map(str::trim)
    }

    fn first(&self, name: &'a str) -> Option<&'a str> {
        self.all(name).find(|v| !v.is_empty())
    }

    fn is(&self, what: &str) -> bool {
        self.all("is").any(|v| v == what)
    }

    /// Name of the interface and its address with the size of the network.
    fn addresses(&self) -> impl Iterator<Item = (&'a str, IpAddr, u32)> {
        self.all("addr").filter_map(|l| {
            let (name, net) = l.split_once(' ')?;
            let (address, bits) = net.split_once('/').unwrap_or((net, "32"));
            Some((name, address.parse().ok()?, bits.parse().ok()?))
        })
    }

    fn tailscale(&self) -> bool {
        self.addresses().any(|(name, ..)| name == "tailscale0")
    }

    /// The port of SSH and the place this Mac comes from.
    fn way_in(&self) -> Option<(u16, Place)> {
        let words: Vec<&str> = self.first("from")?.split_whitespace().collect();
        let [from, _, at, port] = words[..] else { return None };
        let (from, at) = (bare(from)?, bare(at)?);
        let place = if self.addresses().any(|(name, a, _)| name == "tailscale0" && a == at) {
            Tailscale
        } else {
            let near = match from {
                IpAddr::V4(a) => a.is_private() || a.is_link_local() || a.is_loopback(),
                IpAddr::V6(a) => {
                    let first = a.segments()[0];
                    first & 0xfe00 == 0xfc00 || first & 0xffc0 == 0xfe80 || a.is_loopback()
                        || self.addresses().any(|(_, b, bits)| matches!(b, IpAddr::V6(b) if bits < 128 && same_net(a, b, bits)))
                }
            };
            if near { Home } else { Internet }
        };
        Some((port.parse().ok()?, place))
    }

    fn home(&self) -> String {
        let way = self.first("way");
        let found = self.addresses().find_map(|(name, a, bits)| match a {
            IpAddr::V4(a) if Some(name) == way => Some((a, bits)),
            _ => None,
        });
        match found {
            Some((a, 24)) => format!("{}.{}.{}.x", a.octets()[0], a.octets()[1], a.octets()[2]),
            Some((a, bits)) if bits <= 32 => format!("{}/{bits}", Ipv4Addr::from(u32::from(a) & u32::MAX.checked_shl(32 - bits).unwrap_or(0))),
            _ => "your own network".into(),
        }
    }

    fn stoker_tells(&self) -> bool {
        let version: Vec<u32> = self.first("stoker").unwrap_or_default().split('.').map(|n| n.parse().unwrap_or(0)).collect();
        version[..] >= STOKER_TELLS[..]
    }
}

struct Listener<'a> {
    port: u16,
    udp: bool,
    /// Others can't reach it.
    inside: bool,
    group: &'a str,
    /// Only for programs of the signed-in user.
    program: Option<&'a str>,
}

/// One line of `ss -Hlntup --cgroup`.
fn listener(line: &str) -> Option<Listener<'_>> {
    let mut words = line.split_whitespace();
    let udp = words.next()? == "udp";
    let local = words.nth(3)?;
    let (address, port) = local.rsplit_once(':')?;
    let inside = bare(address).is_some_and(|a| a.is_loopback());
    let after = |mark: &str| line.split_once(mark).map(|(_, rest)| rest);
    let group = after("cgroup:").and_then(|r| r.split_whitespace().next()).unwrap_or_default();
    let program = after("users:((\"").and_then(|r| r.split('"').next());
    Some(Listener { port: port.parse().ok()?, udp, inside, group, program })
}

/// The name of a systemd service that has a control group right below system.slice.
fn unit(group: &str) -> Option<&str> {
    let unit = group.strip_prefix("/system.slice/")?.split('/').next()?;
    let plain = unit.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.' | '@' | ':'));
    (plain && unit.ends_with(".service")).then_some(unit)
}

fn title_of(unit: &str) -> String {
    match unit.trim_end_matches(".service") {
        "ssh" | "sshd" => "SSH".into(),
        "cups" => "Printing".into(),
        "docker" => "Docker".into(),
        "smbd" | "nmbd" => "File sharing".into(),
        "pihole-FTL" => "Pi-hole".into(),
        other => other.to_string(),
    }
}

/// Ports that stay open for all apps, or that belong to Tailscale itself. Not worth a line.
fn hidden(l: &Listener) -> bool {
    unit(l.group) == Some("tailscaled.service") || l.udp && (matches!(l.port, 67 | 68 | 123 | 546 | 5353) || l.port >= 32768)
}

fn judge(text: &str) -> Firewall {
    let f = Facts::new(text);
    let on = f.is("on") && f.is("live");
    let way = f.way_in();
    let saved: BTreeMap<u16, &Vec<Place>> = f.saved.ports.iter().map(|p| (p.port, &p.open)).collect();
    let outs: BTreeMap<&str, &Vec<Place>> = f.saved.out.iter().map(|o| (o.group.as_str(), &o.open)).collect();
    // What was open before the firewall came stays open for the networks you trust.
    let usual = if on { f.saved.fresh.ins.clone() } else { NEAR.to_vec() };
    let door = |port: u16, to: Option<u16>| {
        let fixed: Vec<Place> = way.iter().filter(|(p, _)| *p == port).map(|(_, place)| *place).collect();
        let mut open = saved.get(&port).map_or(usual.clone(), |o| o.to_vec());
        open.extend(&fixed);
        open.sort();
        open.dedup();
        Door { port, to, open, fixed }
    };
    let groups = f.is("groups");
    let listeners: Vec<Listener> = f.all("port").filter_map(listener).collect();
    let mut apps: Vec<NetApp> = Vec::new();
    let mut taken = BTreeSet::new();

    let services: Value = f.first("services").and_then(|s| serde_json::from_str(s).ok()).unwrap_or_default();
    for s in services["ok"]["services"].as_array().into_iter().flatten().filter(|s| s["pid"].is_number()) {
        let Some(name) = s["name"].as_str() else { continue };
        let number = |v: &Value| v.as_u64().and_then(|n| u16::try_from(n).ok());
        let mut doors: Vec<Door> = s["forward"].as_array().into_iter().flatten().filter_map(|x| Some(door(number(&x["from"])?, number(&x["to"])))).collect();
        let place = format!("/system.slice/stoker.service/app-{name}");
        let listens = listeners.iter().filter(|l| !l.inside && !hidden(l) && l.group == place).map(|l| l.port);
        let mut ports: Vec<u16> = s["ports"].as_array().into_iter().flatten().filter_map(number).chain(listens).collect();
        ports.retain(|p| !listeners.iter().any(|l| l.port == *p && l.inside && l.group == place) || listeners.iter().any(|l| l.port == *p && !l.inside));
        ports.sort_unstable();
        ports.dedup();
        doors.extend(ports.into_iter().map(|p| door(p, None)));
        taken.extend(doors.iter().map(|d| d.port));
        let key = format!("stoker/{name}");
        let able = groups && f.stoker_tells();
        apps.push(NetApp {
            title: s["title"].as_str().unwrap_or(name).into(),
            service: Some(name.into()),
            runner: s["runner"].as_str().map(Into::into),
            out: able.then(|| outs.get(key.as_str()).map_or(f.saved.fresh.out.clone(), |o| o.to_vec())),
            group: able.then_some(key),
            why: if !groups { Some(NO_GROUPS) } else if !able { Some(OLD_STOKER) } else { None },
            doors,
        });
    }

    // The rest by their service or, for what somebody started by hand, by the name of the program.
    let mut others: BTreeMap<String, NetApp> = BTreeMap::new();
    for l in listeners.iter().filter(|l| !l.inside && !hidden(l)) {
        if !taken.insert(l.port) {
            continue;
        }
        let unit = unit(l.group);
        let mut title = match (unit, l.program) {
            (Some(unit), _) => title_of(unit),
            (None, Some(program)) => program.to_string(),
            (None, None) => format!("Program on port {}", l.port),
        };
        if way.is_some_and(|(p, _)| p == l.port) {
            title = "SSH".into();
        }
        let group = unit.filter(|_| groups);
        let app = others.entry(title.clone()).or_insert_with(|| NetApp {
            title, service: None, runner: None, doors: Vec::new(),
            out: group.map(|g| outs.get(g).map_or(ALL.to_vec(), |o| o.to_vec())),
            group: group.map(Into::into),
            why: if !groups { Some(NO_GROUPS) } else if group.is_none() { Some(BY_HAND) } else { None },
        });
        app.doors.push(door(l.port, None));
        app.doors.sort_by_key(|d| d.port);
    }
    let ssh = |a: &NetApp| a.doors.iter().any(|d| !d.fixed.is_empty());
    let (last, first): (Vec<_>, Vec<_>) = others.into_values().partition(ssh);
    apps.extend(first);
    apps.extend(last);

    let mut inside: Vec<Inside> = Vec::new();
    for l in listeners.iter().filter(|l| l.inside && !l.udp && !taken.contains(&l.port)) {
        if !inside.iter().any(|i| i.port == l.port) {
            inside.push(Inside { port: l.port, title: unit(l.group).map(title_of).or(l.program.map(Into::into)).unwrap_or("A program".into()) });
        }
    }
    inside.sort_by_key(|i| i.port);
    let mut wall = Firewall {
        on, broken: f.is("on") && !on, other: if on { None } else { f.first("other").map(Into::into) },
        tailscale: f.tailscale(), home: f.home(), apps, own: f.saved.own.clone(), fresh: f.saved.fresh.clone(), inside,
        no_limits: if !groups { Some(NO_GROUPS) } else if f.first("services").is_some() && !f.stoker_tells() { Some(OLD_STOKER) } else { None },
        sent_away: f.first("away").and_then(|n| n.parse().ok()),
    };
    if !wall.tailscale {
        // A port that is open for Tailscale alone is a closed one then.
        let doors = wall.apps.iter_mut().flat_map(|a| a.doors.iter_mut().map(|d| &mut d.open).chain(&mut a.out));
        let own = wall.own.iter_mut().flat_map(|r| [&mut r.ins, &mut r.out]);
        for open in doors.chain(own).chain([&mut wall.fresh.ins, &mut wall.fresh.out]) {
            open.retain(|p| *p != Tailscale);
        }
    }
    wall
}

// ---- What the device gets ----

/// The control group of an app: its depth and its path below /sys/fs/cgroup.
fn path_of(group: &str) -> Option<(u32, String)> {
    let plain = |s: &str| !s.is_empty() && !s.starts_with('.') && s.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.' | '@' | ':'));
    match group.strip_prefix("stoker/") {
        Some(name) => plain(name).then(|| (3, format!("system.slice/stoker.service/app-{name}"))),
        None => (plain(group) && group.ends_with(".service")).then(|| (2, format!("system.slice/{group}"))),
    }
}

fn chain_to(open: &[Place]) -> String {
    let names: Vec<&str> = ALL.iter().filter(|p| open.contains(p)).map(|p| p.name()).collect();
    if names.is_empty() { "to_nowhere".into() } else { format!("to_{}", names.join("_")) }
}

/// The new rules on top of the old ones. Ports and services that are not there right now keep what they had.
fn merge(old: &Rules, new: Rules) -> Rules {
    let ports: BTreeMap<u16, Vec<Place>> = old.ports.iter().chain(&new.ports).map(|p| (p.port, p.open.clone())).collect();
    let out: BTreeMap<String, Vec<Place>> = old.out.iter().chain(&new.out).map(|o| (o.group.clone(), o.open.clone())).collect();
    Rules {
        ports: ports.into_iter().map(|(port, open)| Port { port, open }).collect(),
        out: out.into_iter().map(|(group, open)| Out { group, open }).collect(),
        ..new
    }
}

/// Every list of places in the rules, each with a name that stays the same.
fn lists(rules: &mut Rules) -> impl Iterator<Item = (String, &mut Vec<Place>)> {
    let own = rules.own.iter_mut().flat_map(|r| [(format!("rule in {}", r.id), &mut r.ins), (format!("rule out {}", r.id), &mut r.out)]);
    let fresh = [("fresh in".to_string(), &mut rules.fresh.ins), ("fresh out".to_string(), &mut rules.fresh.out)];
    rules.ports.iter_mut().map(|p| (format!("port {}", p.port), &mut p.open)).chain(rules.out.iter_mut().map(|o| (format!("out {}", o.group), &mut o.open))).chain(own).chain(fresh)
}

/// Without Tailscale the screen does not speak of it, so its choices say nothing about it. What nobody touched keeps
/// what it had. The rest does as for home, so that nobody finds the door shut who installs Tailscale later.
fn fill_in_tailscale(old: &Rules, new: &mut Rules) {
    let mut old = old.clone();
    let had: BTreeMap<String, Vec<Place>> = lists(&mut old).map(|(name, open)| (name, open.clone())).collect();
    for (name, open) in lists(new) {
        open.retain(|p| *p != Tailscale);
        let same = |p: &Place| had[&name].contains(p) == open.contains(p);
        let yes = if had.contains_key(&name) && same(&Home) && same(&Internet) { had[&name].contains(&Tailscale) } else { open.contains(&Home) };
        if yes {
            open.push(Tailscale);
        }
        open.sort();
    }
}

fn check(rules: &Rules) -> Result<(), SshError> {
    let no = |text: &str| Err(SshError::other(text));
    if rules.ports.iter().any(|p| p.port == 0) || rules.own.iter().any(|r| r.from == 0 || r.from > r.to) {
        return no("A port is a number from 1 to 65535");
    }
    if rules.own.iter().any(|r| r.title.chars().count() > 60 || r.title.contains(char::is_control) || r.id.len() > 80) {
        return no("The name of a rule has at most 60 letters");
    }
    if rules.own.len() > 200 || rules.ports.len() > 2000 || rules.out.len() > 500 {
        return no("These are too many rules");
    }
    match rules.out.iter().find(|o| path_of(&o.group).is_none()) {
        Some(o) => Err(SshError::other(format!("The firewall can't set rules for {}", o.group))),
        None => Ok(()),
    }
}

fn numbers(ports: impl Iterator<Item = (u16, u16)>) -> Option<String> {
    let list: Vec<String> = ports.map(|(a, b)| if a == b { a.to_string() } else { format!("{a}-{b}") }).collect();
    (!list.is_empty()).then(|| list.join(", "))
}

/// The rules in the language of nft. `ssh` is the way that has to stay open.
fn rules_text(r: &Rules, ssh: (u16, Place)) -> String {
    let mut t = String::from("# Pi Remote made this. Change it in the app: Settings, Firewall.\ntable inet pi_remote {\n");
    let mut chain = |name: &str, lines: &[String]| {
        t += &format!("\tchain {name} {{\n{}\t}}\n", lines.iter().map(|l| format!("\t\t{l}\n")).collect::<String>());
    };
    let s = |l: &str| l.to_string();
    let kinds = |k: Kind| [("tcp", k != Kind::Udp), ("udp", k != Kind::Tcp)].into_iter().filter(|(_, yes)| *yes).map(|(name, _)| name);
    // The port a visitor asked for, also if Docker or somebody's own rule leads it to another one.
    const ASKED: &str = "ct original proto-dst";
    // Sets of names here have no doubles: `own` rules come first, and the first match counts.
    let own = |way: fn(&Rule) -> &Vec<Place>, place: Place, asked: &str, yes: &str, no: &str| {
        let mut lines = Vec::new();
        for rule in &r.own {
            let ports = numbers([(rule.from, rule.to)].into_iter()).unwrap();
            for kind in kinds(rule.kind) {
                lines.push(format!("meta l4proto {kind} {asked} {ports} {}", if way(rule).contains(&place) { yes } else { no }));
            }
        }
        lines
    };

    for place in ALL {
        let no = format!("goto closed_{}", if place == Internet { "far" } else { "near" });
        let mut lines = Vec::new();
        if ssh.1 == place {
            lines.push(format!("meta l4proto tcp {ASKED} {} accept", ssh.0));
        }
        lines.extend(own(|r| &r.ins, place, ASKED, "accept", &no));
        for (open, then) in [(true, "accept"), (false, no.as_str())] {
            if let Some(ports) = numbers(r.ports.iter().filter(|p| p.open.contains(&place) == open).map(|p| (p.port, p.port))) {
                // An older nft reads these ports only if it knows the protocol, and only one of them at a time.
                lines.extend(["tcp", "udp"].map(|kind| format!("meta l4proto {kind} {ASKED} {{ {ports} }} {then}")));
            }
        }
        lines.push(if r.fresh.ins.contains(&place) { s("accept") } else { no });
        // nft wants to know a chain before another one names it, but reads the whole table first. So the order is free.
        chain(&format!("in_{}", place.name()), &lines);
    }
    // At home and on Tailscale a clear no is kinder than silence. The internet gets no answer at all.
    chain("closed_near", &[s("meta l4proto tcp counter name away reject with tcp reset"), s("reject")]);
    chain("closed_far", &[s("meta l4proto tcp counter name away"), s("drop")]);

    let by_source = |to: &dyn Fn(Place) -> String| {
        vec![
            format!("ip saddr {{ 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16, 169.254.0.0/16 }} {}", to(Home)),
            format!("ip6 saddr {{ fe80::/10, fc00::/7 }} {}", to(Home)),
            format!("ip6 saddr @near6 {}", to(Home)),
        ]
    };
    let into = |p: Place| format!("goto in_{}", p.name());
    let mut lines = vec![
        format!("iifname \"tailscale0\" {}", into(Tailscale)),
        format!("meta l4proto tcp {ASKED} {} ip saddr @routers {}", ssh.0, into(Home)),
        format!("ip saddr @routers {}", into(Internet)),
    ];
    lines.extend(by_source(&into));
    lines.push(into(Internet));
    chain("visitors", &lines);
    chain("input", &[
        s("type filter hook input priority -5; policy accept;"),
        s("ct state established,related accept"),
        s("iif \"lo\" accept"),
        s("meta l4proto != { tcp, udp } accept"),
        s("udp sport 67 udp dport 68 accept"),
        s("udp dport 546 ip6 saddr fe80::/10 accept"),
        s("ip daddr 224.0.0.251 udp dport 5353 accept"),
        s("ip6 daddr ff02::fb udp dport 5353 accept"),
        s("udp dport 41641 accept"),
        s("goto visitors"),
    ]);
    // Visitors of Docker never pass "input". What else the device passes on is not ours.
    chain("forward", &[s("type filter hook forward priority -5; policy accept;"), s("ct state established,related accept"), s("ct status dnat goto visitors")]);

    // Where a packet goes. The first two are for everybody in the network, and only that.
    let by_target = |to: &dyn Fn(Place) -> String| {
        vec![
            format!("oifname \"tailscale0\" {}", to(Tailscale)),
            format!("ip daddr {{ 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16, 169.254.0.0/16, 224.0.0.0/4, 255.255.255.255 }} {}", to(Home)),
            format!("ip6 daddr {{ fe80::/10, fc00::/7, ff00::/8 }} {}", to(Home)),
            format!("ip6 daddr @near6 {}", to(Home)),
            to(Internet),
        ]
    };
    const NO: &str = "reject with icmpx type admin-prohibited";
    let masks: BTreeSet<Vec<Place>> = r.out.iter().map(|o| &o.open).chain([&r.fresh.out]).map(|open| ALL.into_iter().filter(|p| open.contains(p)).collect()).collect();
    for open in masks {
        let mut lines = Vec::new();
        if !open.is_empty() {
            // An app that may go somewhere has to look up names, mostly at the router.
            lines.push(s("meta l4proto { tcp, udp } th dport 53 ip daddr { 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16 } accept"));
            lines.push(s("meta l4proto { tcp, udp } th dport 53 ip6 daddr { fe80::/10, fc00::/7 } accept"));
            lines.push(s("meta l4proto { tcp, udp } th dport 53 ip daddr 100.100.100.100 accept"));
            lines.extend(by_target(&|p| if open.contains(&p) { s("accept") } else { s(NO) }));
        } else {
            lines.push(s(NO));
        }
        chain(&chain_to(&open), &lines);
    }
    let limited = r.own.iter().any(|r| ALL.iter().any(|p| !r.out.contains(p)));
    if limited {
        for place in ALL {
            chain(&format!("out_{}", place.name()), &own(|r| &r.out, place, "th dport", "return", NO));
        }
        chain("limits", &by_target(&|p| format!("goto out_{}", p.name())));
    }
    chain("apps", &[]);
    let mut lines = vec![
        s("type filter hook output priority -5; policy accept;"),
        s("ct state established,related accept"),
        s("oif \"lo\" accept"),
        s("meta l4proto != { tcp, udp } accept"),
        s("udp dport { 67, 123, 547, 5353 } accept"),
    ];
    lines.extend(limited.then(|| s("jump limits")));
    lines.push(s("jump apps"));
    chain("output", &lines);
    t += "\tcounter away {\n\t\tpackets @AWAY@ bytes 0\n\t}\n";
    t += "\tset routers {\n\t\ttype ipv4_addr\n\t}\n\tset near6 {\n\t\ttype ipv6_addr\n\t\tflags interval\n\t\tauto-merge\n\t}\n}\n";
    t
}

/// Which control group goes by which chain: "level chain path". Only those that may not go everywhere.
fn groups_text(r: &Rules) -> String {
    let all = |open: &[Place]| ALL.iter().all(|p| open.contains(p));
    let fresh = !all(&r.fresh.out);
    let mut text = String::new();
    for o in &r.out {
        let Some((level, path)) = path_of(&o.group) else { continue };
        if !all(&o.open) || (fresh && level == 3) {
            text += &format!("{level} {} {path}\n", chain_to(&o.open));
        }
    }
    if fresh {
        text += &format!("2 {} system.slice/stoker.service\n", chain_to(&r.fresh.out)); // new services. The last line, so the others win
    }
    text
}

impl Ssh {
    fn firewall_facts(&self, device: &Device, count: bool) -> Result<String, SshError> {
        let output = self.script(device, FACTS, &[if count { "count" } else { "" }], b"")?;
        Ok(String::from_utf8_lossy(&output.stdout).into_owned())
    }

    /// `count` also asks how many visitors the firewall sent away, if that takes no password.
    pub fn firewall(&self, device: &Device, count: bool) -> Result<Firewall, SshError> {
        Ok(judge(&self.firewall_facts(device, count)?))
    }

    /// Runs as root or not at all.
    fn change_firewall(&self, device: &Device, script: &str, args: &[&str]) -> Result<(), SshError> {
        let output = self.script(device, script, args, b"")?;
        let says = String::from_utf8_lossy(&output.stderr).trim().to_string();
        match output.status.code() {
            Some(0) => Ok(()),
            Some(43) => Err(SshError::other("Only an administrator may change the firewall")),
            Some(45) => Err(SshError::other("This Pi has no nftables, which the firewall needs. Install it in the Terminal: sudo apt install nftables")),
            _ => Err(SshError::other(format!("The Pi did not take these rules, so nothing has changed. {}", says.lines().next().unwrap_or_default()).trim())),
        }
    }

    /// Puts rules in place once this Mac has reached the device with them. If it can't, the device takes the old ones back.
    pub fn set_firewall(&self, device: &Device, rules: Rules) -> Result<(), SshError> {
        let text = self.firewall_facts(&Device { run_as: None, ..device.clone() }, false)?;
        let facts = Facts::new(&text);
        let mut rules = merge(&facts.saved, rules);
        if !facts.tailscale() {
            fill_in_tailscale(&facts.saved, &mut rules);
        }
        check(&rules)?;
        let keep = |rules: &Rules| serde_json::to_string(rules).map_err(|e| SshError::other(e.to_string()));
        if !rules.on {
            return self.change_firewall(device, TRY, &["stop", "", "", &keep(&rules)?, SCRIPT]);
        }
        let now_on = facts.is("on") && facts.is("live");
        if let Some(other) = facts.first("other").filter(|_| !now_on) {
            return Err(SshError::other(format!("{other} looks after the ports of this Pi already. Turn it off first")));
        }
        if !facts.is("systemd") {
            return Err(SshError::other("The firewall needs systemd, which this system does not use"));
        }
        let way = facts.way_in().ok_or_else(|| SshError::other("The app can't tell how it is connected to the Pi, so it could lock itself out. Nothing has changed"))?;
        // Whatever the screen says, this way stays open.
        match rules.ports.iter_mut().find(|p| p.port == way.0) {
            Some(p) if p.open.contains(&way.1) => {}
            Some(p) => p.open.push(way.1),
            None => rules.ports.push(Port { port: way.0, open: if way.1 == Internet { ALL.into() } else { NEAR.into() } }),
        }
        let groups = groups_text(&rules);
        if !groups.is_empty() && !facts.is("groups") {
            return Err(SshError::other("The system of this Pi can't tell the traffic of one app from the rest"));
        }
        let trial = format!("{:x}", now_ms());
        self.change_firewall(device, TRY, &[&trial, &rules_text(&rules, way), &groups, &keep(&rules)?, SCRIPT])?;
        self.confirm_firewall(device, &trial)
    }

    /// Knocks at the front door like anybody else, since the connection that is open already proves nothing.
    fn confirm_firewall(&self, device: &Device, trial: &str) -> Result<(), SshError> {
        let since = Instant::now();
        let mut says;
        loop {
            let mut command = self.own_connection(device, &["-o", "ConnectTimeout=5", "-o", "ServerAliveInterval=3", "-o", "ServerAliveCountMax=2"]);
            command.arg(Self::script_line(device, SETTLE, &["keep", trial]));
            let failed = |e: std::io::Error| SshError::other(format!("Can't run ssh: {e}"));
            let mut child = command.stdin(Stdio::piped()).stdout(Stdio::null()).stderr(Stdio::piped()).spawn().map_err(failed)?;
            use std::io::Write;
            let _ = child.stdin.take().unwrap().write_all(&Self::input_start(device));
            let output = child.wait_with_output().map_err(failed)?;
            says = String::from_utf8_lossy(&output.stderr).trim().to_string();
            match output.status.code() {
                Some(0) => return Ok(()),
                Some(255) if since.elapsed() < PATIENCE => std::thread::sleep(Duration::from_millis(500)),
                Some(255) => break,
                Some(30) if device.run_as.as_ref().is_some_and(|r| r.password.is_some()) => {
                    // Its sudo wants no password.
                    let user = device.run_as.as_ref().unwrap().user.clone();
                    return self.confirm_firewall(&Device { run_as: Some(RunAs { user, password: None }), ..device.clone() }, trial);
                }
                _ => break,
            }
        }
        // The old connection may still stand. Then there is no need to wait for the device to do it by itself.
        let undone = self.script(device, SETTLE, &["undo", trial], b"");
        match undone.map(|o| o.status.code()) {
            // Nobody waits for a word on this trial any more: "keep" came through, only its answer got lost.
            Ok(Some(44)) if self.firewall_facts(&Device { run_as: None, ..device.clone() }, false).is_ok_and(|t| t.lines().any(|l| l == "is:on")) && since.elapsed() < Duration::from_secs(28) => Ok(()),
            Ok(Some(0 | 44)) => Err(SshError::new(ErrorKind::Unreachable, format!("This Mac could not reach the Pi under the new rules, so the Pi took the old ones back. Nothing has changed. {says}").trim())),
            _ => Err(SshError::new(ErrorKind::Unreachable, "This Mac could not reach the Pi under the new rules. The Pi takes the old ones back by itself within 30 seconds.")),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const PI: &str = "from:192.168.1.5 50000 192.168.1.20 22\nis:nft\nis:systemd\nis:groups\naddr:lo 127.0.0.1/8\naddr:wlan0 192.168.1.20/24\naddr:wlan0 2a02:1:2:3::20/64\naddr:tailscale0 100.90.1.2/32\nway:wlan0\n\
        stoker:0.1.3\nservices:{\"ok\":{\"services\":[{\"name\":\"file-sync\",\"title\":\"File Sync\",\"runner\":\"node\",\"pid\":7,\"ports\":[3000],\"forward\":[{\"from\":3030,\"to\":3000}]},{\"name\":\"idle\",\"title\":null,\"runner\":\"program\",\"pid\":null,\"ports\":[9],\"forward\":[]}]}}\n\
        port:tcp LISTEN 0 128 0.0.0.0:22 0.0.0.0:* ino:1 sk:6 cgroup:/system.slice/ssh.service <->\n\
        port:tcp LISTEN 0 128 [::]:22 [::]:* ino:2 sk:7 cgroup:/system.slice/ssh.service v6only:1 <->\n\
        port:tcp LISTEN 0 128 *:3030 *:* ino:3 sk:8 cgroup:/system.slice/stoker.service v6only:0 <->\n\
        port:tcp LISTEN 0 128 *:3000 *:* uid:1000 ino:4 sk:9 cgroup:/system.slice/stoker.service/app-file-sync <->\n\
        port:tcp LISTEN 0 128 *:4000 *:* users:((\"python3\",pid=88,fd=3)) uid:1000 ino:5 cgroup:/user.slice/user-1000.slice/session-3.scope <->\n\
        port:tcp LISTEN 0 128 127.0.0.1:631 0.0.0.0:* ino:6 cgroup:/system.slice/cups.service <->\n\
        port:udp UNCONN 0 0 0.0.0.0:5353 0.0.0.0:* ino:7 cgroup:/system.slice/avahi-daemon.service <->\n\
        port:udp UNCONN 0 0 0.0.0.0:53 0.0.0.0:* ino:8 cgroup:/system.slice/pihole-FTL.service <->\n\
        port:tcp LISTEN 0 0 100.90.1.2:44011 0.0.0.0:* ino:9 cgroup:/system.slice/tailscaled.service <->\n";

    fn saved(rules: &Rules) -> String {
        format!("{PI}is:on\nis:live\nsaved:{}\n", serde_json::to_string(rules).unwrap())
    }

    #[test]
    fn finds_apps_and_their_ports() {
        let f = judge(PI);
        let short: Vec<_> = f.apps.iter().map(|a| (a.title.as_str(), a.group.as_deref(), a.doors.iter().map(|d| (d.port, d.to)).collect::<Vec<_>>())).collect();
        assert_eq!(short, [
            ("File Sync", Some("stoker/file-sync"), vec![(3030, Some(3000)), (3000, None)]),
            ("Pi-hole", Some("pihole-FTL.service"), vec![(53, None)]),
            ("python3", None, vec![(4000, None)]),
            ("SSH", Some("ssh.service"), vec![(22, None)]),
        ]);
        assert!(f.apps[2].why.unwrap().contains("by hand"));
        assert_eq!((f.home.as_str(), f.inside[0].title.as_str(), f.inside.len()), ("192.168.1.x", "Printing", 1));
        assert_eq!(f.apps[3].doors[0].fixed, [Home]);
        // The names that src/probe/firewall.ts reads
        let json = serde_json::to_value(&f).unwrap();
        let names = |v: &Value| v.as_object().unwrap().keys().cloned().collect::<BTreeSet<_>>().into_iter().collect::<Vec<_>>().join(" ");
        assert_eq!(names(&json), "apps broken fresh home inside noLimits on other own sentAway tailscale");
        assert_eq!((names(&json["apps"][0]), names(&json["fresh"])), ("doors group out runner service title why".into(), "in out".into()));
        assert_eq!((names(&json["apps"][0]["doors"][0]), &json["apps"][0]["doors"][0]["open"][0]), ("fixed open port to".into(), &Value::from("home")));
        let old = judge(&PI.replace("stoker:0.1.3", "stoker:0.1.2"));
        assert!(old.apps[0].group.is_none() && old.apps[0].why.unwrap().contains("Update Stoker"));
    }

    #[test]
    fn knows_where_this_mac_comes_from() {
        let way = |from: &str, at: &str| Facts::new(&PI.replace("192.168.1.5 50000 192.168.1.20 22", &format!("{from} 5 {at} 2222"))).way_in();
        assert_eq!(way("192.168.1.9", "192.168.1.20"), Some((2222, Home)));
        assert_eq!(way("100.64.0.3", "100.90.1.2"), Some((2222, Tailscale)));
        assert_eq!(way("::ffff:10.0.0.3", "::ffff:192.168.1.20"), Some((2222, Home)));
        assert_eq!(way("fe80::1%wlan0", "fe80::2%wlan0"), Some((2222, Home)));
        assert_eq!(way("2a02:1:2:3::99", "2a02:1:2:3::20"), Some((2222, Home)));
        assert_eq!(way("2a02:1:2:4::99", "2a02:1:2:3::20"), Some((2222, Internet)));
        assert_eq!(way("8.8.8.8", "192.168.1.20"), Some((2222, Internet)));
        assert_eq!(Facts::new("from:\n").way_in(), None);
    }

    #[test]
    fn without_tailscale_nobody_hears_of_it() {
        let gone = |r: &Rules| judge(&saved(r).replace("addr:tailscale0 100.90.1.2/32\n", ""));
        let mut old = Rules { on: true, ports: vec![Port { port: 3000, open: vec![Tailscale] }, Port { port: 3030, open: vec![Home, Tailscale] }], ..Rules::default() };
        let f = gone(&old);
        assert!(!f.tailscale && !serde_json::to_string(&f).unwrap().contains("\"tailscale\"]") && f.apps[0].doors[1].open.is_empty(), "{f:?}");
        assert_eq!(judge(&saved(&old)).apps[0].doors[1].open, [Tailscale]);

        // What the screen sends back then knows nothing of Tailscale
        old.ports.push(Port { port: 22, open: vec![Home] });
        let mut new = old.clone();
        lists(&mut new).for_each(|(_, open)| open.retain(|p| *p != Tailscale));
        new.ports.push(Port { port: 80, open: vec![Home] });
        new.ports[1].open.clear();
        fill_in_tailscale(&old, &mut new);
        let open: Vec<_> = new.ports.iter().map(|p| (p.port, p.open.clone())).collect();
        assert_eq!(open, [(3000, vec![Tailscale]), (3030, vec![]), (22, vec![Home]), (80, vec![Home, Tailscale])]);
        assert_eq!(new.fresh, old.fresh);
    }

    #[test]
    fn keeps_what_a_change_does_not_name() {
        let port = |port, open: &[Place]| Port { port, open: open.into() };
        let old = Rules { on: true, ports: vec![port(80, &[Home]), port(9001, &[Tailscale])], out: vec![Out { group: "stoker/a".into(), open: vec![] }], ..Rules::default() };
        let new = merge(&old, Rules { on: true, ports: vec![port(80, &[])], ..Rules::default() });
        assert_eq!((new.ports, new.out), (vec![port(80, &[]), port(9001, &[Tailscale])], old.out));
    }

    #[test]
    fn refuses_what_nft_must_not_read() {
        let out = |group: &str| check(&Rules { out: vec![Out { group: group.into(), open: vec![] }], ..Rules::default() });
        assert!(out("stoker/file-sync").is_ok() && out("getty@tty1.service").is_ok());
        for bad in ["stoker/", "stoker/../x", "a b.service", "x\"; drop.service", "ssh", "../ssh.service"] {
            assert!(out(bad).is_err(), "{bad}");
        }
        let rule = Rule { id: "1".into(), title: "Game".into(), from: 9, to: 5, kind: Kind::Both, ins: vec![], out: vec![] };
        assert!(check(&Rules { own: vec![rule], ..Rules::default() }).is_err());
    }

    #[test]
    fn sets_apart_only_apps_with_limits() {
        let mut r = Rules { out: vec![Out { group: "stoker/bell".into(), open: vec![Home] }, Out { group: "stoker/free".into(), open: ALL.into() }, Out { group: "ssh.service".into(), open: vec![] }], ..Rules::default() };
        assert_eq!(groups_text(&r), "3 to_home system.slice/stoker.service/app-bell\n2 to_nowhere system.slice/ssh.service\n");
        r.fresh.out = vec![Internet];
        assert_eq!(groups_text(&r).lines().last(), Some("2 to_internet system.slice/stoker.service"));
        assert!(groups_text(&r).contains("app-free"), "it may do more than new services");
        let text = rules_text(&r, (22, Home));
        for chain in ["to_home {", "to_nowhere {", "to_internet {", "to_home_tailscale_internet {"] {
            assert!(text.contains(chain), "{chain}\n{text}");
        }
    }
}
