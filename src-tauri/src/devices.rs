//! The device list: hosts from the SSH config plus the ones added in the app.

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
            source: Source::Saved,
            run_as: None,
        })
    }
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
}
