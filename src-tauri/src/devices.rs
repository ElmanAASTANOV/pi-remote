//! The device list: hosts from the SSH config plus the ones added in the app.

use crate::ssh::Settings;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Device {
    pub id: String,
    pub name: String,
    /// What we pass to ssh: a host name, an address, or an alias from the SSH config.
    pub target: String,
    pub user: Option<String>,
    pub port: Option<u16>,
    /// Where to reach a host of the SSH config, if somebody typed another address over the one in there.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub address: Option<String>,
    pub source: Source,
    /// Set for one action at a time, when it should run as somebody else.
    #[serde(skip)]
    pub run_as: Option<RunAs>,
}

/// Another user on the device, reached through the device's own sudo.
#[derive(Clone, PartialEq)]
pub struct RunAs {
    pub user: String,
    /// The signed-in user's password, if sudo asks for one. Lives in memory only.
    pub password: Option<String>,
}

impl std::fmt::Debug for RunAs {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "RunAs({})", self.user) // never the password
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Source {
    Config,
    Saved,
}

const GIT_HOSTS: [&str; 5] =
    ["github.com", "gitlab.com", "bitbucket.org", "ssh.dev.azure.com", "ssh.github.com"];

impl Device {
    pub fn saved(name: &str, target: &str, user: Option<&str>, port: Option<u16>) -> Result<Self, String> {
        let target = target.trim();
        let user = user.map(str::trim).filter(|u| !u.is_empty());
        if !is_safe_word(target) {
            return Err("Enter a host name or address, such as raspberrypi.local".into());
        }
        if user.is_some_and(|u| !is_safe_word(u)) {
            return Err("That user name has characters SSH can't use".into());
        }
        if port == Some(0) {
            return Err("The port must be between 1 and 65535".into());
        }
        let name = name.trim();
        Ok(Device {
            id: format!("saved:{}@{}:{}", user.unwrap_or(""), target, port.unwrap_or(0)),
            name: if name.is_empty() { target } else { name }.to_string(),
            target: target.to_string(),
            user: user.map(String::from),
            port,
            address: None,
            source: Source::Saved,
            run_as: None,
        })
    }

    /// Says if this is a host of the SSH config, also when some of its settings were changed here.
    pub fn in_config(&self) -> bool {
        self.id.starts_with("config:")
    }

    /// The same device with other settings. It keeps its id, so its password and windows stay with it.
    pub fn changed(&self, name: &str, address: &str, user: Option<&str>, port: Option<u16>) -> Result<Self, String> {
        let device = Device::saved(name, address, user, port)?;
        Ok(Device { id: self.id.clone(), ..device })
    }

    /// A host of the SSH config with other settings. It stays that host, so its keys and the way to it still count, and
    /// the file itself does not change. `None` if nothing differs from the config.
    pub fn over_config(&self, name: &str, address: &str, user: &str, port: u16, config: &Settings) -> Result<Option<Self>, String> {
        let typed = self.changed(name, address, Some(user), Some(port))?;
        let device = Device {
            name: if name.trim().is_empty() { self.target.clone() } else { typed.name },
            target: self.target.clone(),
            user: typed.user.filter(|u| *u != config.user),
            port: typed.port.filter(|p| *p != config.port),
            address: Some(typed.target).filter(|a| *a != config.address),
            ..typed
        };
        let same = device.name == device.target && device.user.is_none() && device.port.is_none() && device.address.is_none();
        Ok((!same).then_some(device))
    }

    pub fn same_place(&self, other: &Device) -> bool {
        (&self.target, &self.user, self.port, &self.address) == (&other.target, &other.user, other.port, &other.address)
    }
}

/// The saved devices, then the hosts of the SSH config that have no settings of their own here.
pub fn together(saved: Vec<Device>, config: Vec<Device>) -> Vec<Device> {
    let config: Vec<Device> = config.into_iter().filter(|c| !saved.iter().any(|d| d.id == c.id)).collect();
    saved.into_iter().chain(config).collect()
}

/// Puts a new device into the list. One that is there already only gets the new name.
pub fn add(saved: &mut Vec<Device>, mut device: Device) -> Device {
    if let Some(same) = saved.iter_mut().find(|d| !d.in_config() && d.same_place(&device)) {
        same.name = device.name;
        return same.clone();
    }
    // An id says where the device was when it was added. It may have moved since.
    while saved.iter().any(|d| d.id == device.id) {
        device.id.push('+');
    }
    saved.push(device.clone());
    device
}

/// Keeps a value from being read as an ssh option or as shell syntax.
pub(crate) fn is_safe_word(s: &str) -> bool {
    !s.is_empty()
        && !s.starts_with('-')
        && s.chars().all(|c| c.is_alphanumeric() || matches!(c, '.' | '-' | '_' | ':' | '%'))
}

/// Reads `Host` names from an SSH config, following `Include`. Patterns and git hosts are left out.
pub fn from_ssh_config(path: &Path, ssh_dir: &Path) -> Vec<Device> {
    let mut blocks = Vec::new();
    read_config(path, ssh_dir, 0, &mut blocks);
    let mut devices: Vec<Device> = Vec::new();
    for block in blocks {
        if block.user.as_deref() == Some("git") {
            continue;
        }
        for host in block.hosts {
            let known = devices.iter().any(|d| d.target == host);
            if known || !is_safe_word(&host) || GIT_HOSTS.contains(&host.as_str()) {
                continue;
            }
            devices.push(Device {
                id: format!("config:{host}"),
                name: host.clone(),
                target: host,
                user: None,
                port: None,
                address: None,
                source: Source::Config,
                run_as: None,
            });
        }
    }
    devices
}

#[derive(Default)]
struct Block {
    hosts: Vec<String>,
    user: Option<String>,
}

fn read_config(path: &Path, ssh_dir: &Path, depth: u8, blocks: &mut Vec<Block>) {
    if depth > 8 {
        return;
    }
    let Ok(text) = fs::read_to_string(path) else { return };
    for line in text.lines() {
        let line = line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let split = line.find(|c: char| c.is_whitespace() || c == '=').unwrap_or(line.len());
        let (key, rest) = line.split_at(split);
        let rest = rest.trim_start_matches(|c: char| c.is_whitespace() || c == '=');
        let words = || rest.split_whitespace().map(|w| w.trim_matches('"').to_string());
        match key.to_ascii_lowercase().as_str() {
            "host" => blocks.push(Block {
                hosts: words().filter(|h| !h.contains(['*', '?', '!'])).collect(),
                user: None,
            }),
            "match" => blocks.push(Block::default()),
            "user" => {
                if let Some(block) = blocks.last_mut() {
                    block.user.get_or_insert_with(|| rest.trim_matches('"').to_string());
                }
            }
            "include" => {
                for pattern in words() {
                    for file in expand_include(&pattern, ssh_dir) {
                        read_config(&file, ssh_dir, depth + 1, blocks);
                    }
                }
            }
            _ => {}
        }
    }
}

/// Supports `*` in the file name, which covers the usual `Include config.d/*`.
fn expand_include(pattern: &str, ssh_dir: &Path) -> Vec<PathBuf> {
    let path = if let Some(rest) = pattern.strip_prefix("~/") {
        ssh_dir.parent().unwrap_or(ssh_dir).join(rest)
    } else {
        ssh_dir.join(pattern) // join keeps absolute paths as they are
    };
    let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("").to_string();
    let Some((before, after)) = name.split_once('*') else { return vec![path] };
    let Some(entries) = path.parent().and_then(|dir| fs::read_dir(dir).ok()) else { return vec![] };
    let mut files: Vec<PathBuf> = entries
        .flatten()
        .filter(|e| {
            let n = e.file_name().to_string_lossy().into_owned();
            n.len() >= before.len() + after.len()
                && n.starts_with(before)
                && n.ends_with(after)
                && !(n.starts_with('.') && before.is_empty())
        })
        .map(|e| e.path())
        .filter(|p| p.is_file())
        .collect();
    files.sort();
    files
}

pub fn load_saved(file: &Path) -> Result<Vec<Device>, String> {
    match fs::read_to_string(file) {
        Ok(text) => serde_json::from_str(&text)
            .map_err(|e| format!("Can't read the device list at {}: {e}", file.display())),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(vec![]),
        Err(e) => Err(format!("Can't open the device list at {}: {e}", file.display())),
    }
}

pub fn store_saved(file: &Path, devices: &[Device]) -> Result<(), String> {
    let text = serde_json::to_string_pretty(devices).map_err(|e| e.to_string())?;
    crate::private_write(file, text.as_bytes())
        .map_err(|e| format!("Can't save the device list: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_hosts_and_includes_but_not_patterns_or_git() {
        let dir = std::env::temp_dir().join(format!("pi-remote-config-{}", std::process::id()));
        fs::create_dir_all(dir.join("config.d")).unwrap();
        fs::write(
            dir.join("config"),
            "Include config.d/*.conf\nHost github.com work-git\n  User git\n\nHost pi zero\n  HostName 10.0.0.5\nHost *\n  User x\nHost=attic\n",
        )
        .unwrap();
        fs::write(dir.join("config.d/a.conf"), "Host garage *.lan\n").unwrap();
        fs::write(dir.join("config.d/b.off"), "Host hidden\n").unwrap();
        let names: Vec<_> = from_ssh_config(&dir.join("config"), &dir).into_iter().map(|d| d.name).collect();
        fs::remove_dir_all(&dir).unwrap();
        assert_eq!(names, ["garage", "pi", "zero", "attic"]);
    }

    #[test]
    fn refuses_values_that_ssh_would_read_as_options() {
        assert!(Device::saved("", "-oProxyCommand=evil", None, None).is_err());
        assert!(Device::saved("", "pi.local", Some("-l"), None).is_err());
        assert!(Device::saved("", "a b", None, None).is_err());
        let ok = Device::saved(" ", "raspberrypi.local", Some("pi"), Some(22)).unwrap();
        assert_eq!(ok.name, "raspberrypi.local");
    }

    #[test]
    fn a_changed_host_of_the_ssh_config_takes_the_place_of_the_first() {
        let host = |name: &str| Device { id: format!("config:{name}"), source: Source::Config, ..Device::saved("", name, None, None).unwrap() };
        let config = Settings { address: "10.0.0.5".into(), user: "pi".into(), port: 22, password: false };
        let zero = host("zero");
        let changed = zero.over_config("Garage", "10.0.0.9", "pi", 22, &config).unwrap().unwrap();
        assert_eq!((changed.target.as_str(), changed.address.as_deref()), ("zero", Some("10.0.0.9")));
        assert_eq!((changed.user.as_deref(), changed.port, changed.source), (None, None, Source::Saved));
        assert!(serde_json::to_string(&changed).unwrap().contains("10.0.0.9"));
        let names: Vec<_> = together(vec![changed.clone()], vec![zero.clone(), host("attic")]).into_iter().map(|d| d.name).collect();
        assert_eq!(names, ["Garage", "attic"]);
        assert_eq!(changed.over_config("", "10.0.0.5", "pi", 22, &config).unwrap(), None);
        assert!(zero.over_config("", "-oProxyCommand=evil", "pi", 22, &config).is_err());
    }

    #[test]
    fn a_changed_device_keeps_its_id() {
        let mut saved = Vec::new();
        let first = add(&mut saved, Device::saved("", "a.local", Some("pi"), None).unwrap());
        saved[0] = first.changed("Shed", "b.local", Some("pi"), None).unwrap();
        assert_eq!((saved[0].id.as_str(), saved[0].target.as_str()), (first.id.as_str(), "b.local"));
        let second = add(&mut saved, Device::saved("", "a.local", Some("pi"), None).unwrap());
        assert_ne!(second.id, first.id);
        let again = add(&mut saved, Device::saved("New", "a.local", Some("pi"), None).unwrap());
        assert_eq!((again.id, again.name.as_str(), saved.len()), (second.id, "New", 2));
        // Lists from before still open.
        let old = r#"{"id":"saved:@a:0","name":"a","target":"a","user":null,"port":null,"source":"saved"}"#;
        assert_eq!(serde_json::from_str::<Device>(old).unwrap().address, None);
    }
}
