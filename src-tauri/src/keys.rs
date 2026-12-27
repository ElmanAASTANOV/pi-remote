//! The SSH keys of this Mac, and whether one of them opens a device. Only public halves ever leave a file.

use crate::devices::Device;
use crate::ssh::{expand_home, run, Ssh, SshError};
use serde::Serialize;
use std::path::PathBuf;
use std::process::Command;

/// ssh takes the first value it sees, so these win over a saved password.
pub(crate) const ONLY_KEYS: [&str; 10] =
    ["-o", "BatchMode=yes", "-o", "PubkeyAuthentication=yes", "-o", "PasswordAuthentication=no", "-o", "KbdInteractiveAuthentication=no", "-o", "PreferredAuthentications=publickey"];

#[derive(Serialize)]
pub struct MacKeys {
    /// What goes into `authorized_keys`, the first one is what ssh tries first.
    pub keys: Vec<MacKey>,
    /// True if the device lets this Mac in with a key, without a password.
    pub works: bool,
}

#[derive(Serialize)]
pub struct MacKey {
    pub line: String,
    /// `SHA256:…`
    pub print: String,
}

impl Ssh {
    pub fn mac_keys(&self, device: &Device) -> Result<MacKeys, SshError> {
        let mut lines: Vec<String> = Vec::new();
        for file in self.key_files(device)? {
            let mut public = file.into_os_string();
            public.push(".pub");
            lines.extend(std::fs::read_to_string(public).ok().and_then(|t| t.lines().next().map(String::from)));
        }
        // Keys that only the agent holds, such as those of a password manager.
        if let Ok(agent) = run({ let mut c = Command::new("/usr/bin/ssh-add"); c.arg("-L"); c }, b"") {
            lines.extend(String::from_utf8_lossy(&agent.stdout).lines().filter(|l| agent.status.success() && !l.is_empty()).map(String::from));
        }
        let mut keys: Vec<MacKey> = Vec::new();
        for line in lines {
            if let Some(print) = print_of(&line).filter(|p| !keys.iter().any(|k| k.print == *p)) {
                keys.push(MacKey { line, print });
            }
        }
        Ok(MacKeys { keys, works: self.key_works(device) })
    }

    pub fn key_works(&self, device: &Device) -> bool {
        let mut try_it = self.own_connection(device, &[&ONLY_KEYS[..], &["-o", "ConnectTimeout=8"]].concat());
        try_it.arg("true");
        run(try_it, b"").is_ok_and(|o| o.status.success())
    }

    /// Makes a key for this Mac where ssh looks first. Never touches one that is there.
    pub fn make_key(&self, device: &Device) -> Result<(), SshError> {
        let files = self.key_files(device)?;
        let file = files.iter().find(|f| f.ends_with("id_ed25519")).or(files.first()).ok_or_else(|| SshError::other("ssh does not say where its keys are"))?;
        if file.exists() {
            return Err(SshError::other(format!("{} is there already", file.display())));
        }
        if let Some(folder) = file.parent().filter(|f| !f.exists()) {
            use std::os::unix::fs::DirBuilderExt;
            std::fs::DirBuilder::new().recursive(true).mode(0o700).create(folder).map_err(|e| SshError::other(format!("Could not make {}: {e}", folder.display())))?;
        }
        let name = run(Command::new("/bin/hostname"), b"").map(|o| String::from_utf8_lossy(&o.stdout).trim().trim_end_matches(".local").to_string()).unwrap_or_default();
        let mut make = Command::new("/usr/bin/ssh-keygen");
        make.args(["-q", "-t", "ed25519", "-N", "", "-C", if name.is_empty() { "Mac" } else { &name }, "-f"]).arg(file);
        let made = run(make, b"")?;
        if made.status.success() { Ok(()) } else { Err(SshError::other(String::from_utf8_lossy(&made.stderr).trim())) }
    }

    fn key_files(&self, device: &Device) -> Result<Vec<PathBuf>, SshError> {
        Ok(self.resolve_all(device, "identityfile")?.iter().map(|f| expand_home(f)).collect())
    }

    /// The device answers on another port from now on. It is still the same device, so the key this Mac trusts counts there too.
    pub(crate) fn trust_on_port(&self, device: &Device, port: u16) -> Result<(), SshError> {
        let Some((old, file)) = self.known_as(device)? else { return Ok(()) };
        let new = self.known_as(&Device { port: Some(port), ..device.clone() })?.map(|(name, _)| name).unwrap_or_default();
        let known = |name: &str| {
            let mut find = Command::new("/usr/bin/ssh-keygen");
            find.args(["-F", name, "-f"]).arg(&file);
            run(find, b"").map(|o| String::from_utf8_lossy(&o.stdout).into_owned())
        };
        if new == old || !known(&new)?.trim().is_empty() {
            return Ok(());
        }
        let lines: String = known(&old)?.lines().filter(|l| !l.starts_with('#')).filter_map(|l| l.split_once(' ')).map(|(_, key)| format!("{new} {key}\n")).collect();
        crate::ssh::HostKey { host: new, fingerprints: vec![], lines, file }.trust().map_err(|e| SshError::other(format!("Could not save the key of the device: {e}")))
    }
}

fn print_of(line: &str) -> Option<String> {
    let mut print = Command::new("/usr/bin/ssh-keygen");
    print.args(["-l", "-f", "-"]);
    let says = run(print, format!("{line}\n").as_bytes()).ok()?;
    String::from_utf8_lossy(&says.stdout).split_whitespace().nth(1).map(String::from)
}

#[cfg(test)]
mod tests {
    #[test]
    fn knows_the_print_of_a_key() {
        let line = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl github";
        assert_eq!(super::print_of(line).as_deref(), Some("SHA256:+DiY3wvvV6TuJJhbpZisF/zLDA0zPMSvHdkr4UvCOqU"));
        assert_eq!(super::print_of("not a key"), None);
    }
}
