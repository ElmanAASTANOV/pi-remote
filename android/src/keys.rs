//! The SSH key of this phone, and whether it opens a device. Only the public half ever leaves the phone.

use crate::devices::Device;
use crate::ssh::{HostKey, Ssh, SshError};
use crate::system::{computer_name, private_file, COMPUTER};
use russh::keys::known_hosts::known_host_keys_path;
use russh::keys::ssh_key::{private::Ed25519Keypair, LineEnding};
use russh::keys::{load_secret_key, HashAlg, PrivateKey};
use serde::Serialize;
use std::io::Write;
use std::path::PathBuf;

/// Sign in with a key and nothing else, also if there is a saved password.
pub(crate) const ONLY_KEYS: [&str; 2] = ["-o", "PasswordAuthentication=no"];

#[derive(Serialize)]
pub struct MacKeys {
    /// What goes into `authorized_keys`.
    pub keys: Vec<MacKey>,
    /// True if the device lets this phone in with a key, without a password.
    pub works: bool,
}

#[derive(Serialize)]
pub struct MacKey {
    pub line: String,
    /// `SHA256:…`
    pub print: String,
}

impl Ssh {
    pub(crate) fn own_key(&self) -> PathBuf {
        self.folder.join("id_ed25519")
    }

    pub fn mac_keys(&self, device: &Device) -> Result<MacKeys, SshError> {
        let keys = self.place_of(device).keys;
        let keys = keys.iter().filter_map(|file| load_secret_key(file, None).ok()).filter_map(|key| {
            let public = key.public_key();
            Some(MacKey { line: public.to_openssh().ok()?, print: public.fingerprint(HashAlg::Sha256).to_string() })
        });
        Ok(MacKeys { keys: keys.collect(), works: self.key_works(device) })
    }

    pub fn key_works(&self, device: &Device) -> bool {
        let mut try_it = self.own_connection(device, &[&ONLY_KEYS[..], &["-o", "ConnectTimeout=8"]].concat());
        try_it.arg("true").output().is_ok_and(|o| o.status.success())
    }

    /// Makes a key for this phone. Never touches one that is there.
    pub fn make_key(&self, _device: &Device) -> Result<(), SshError> {
        let failed = |e: &dyn std::fmt::Display| SshError::other(format!("Could not make a key: {e}"));
        let mut seed = [0u8; 32];
        getrandom::fill(&mut seed).map_err(|e| failed(&e))?;
        let name = computer_name();
        let key = PrivateKey::new(Ed25519Keypair::from_seed(&seed).into(), if name.is_empty() { COMPUTER.to_string() } else { name }).map_err(|e| failed(&e))?;
        let text = key.to_openssh(LineEnding::LF).map_err(|e| failed(&e))?;
        let mut file = private_file().write(true).create_new(true).open(self.own_key()).map_err(|e| failed(&e))?;
        file.write_all(text.as_bytes()).map_err(|e| failed(&e))
    }

    /// The device answers on another port from now on. It is still the same device, so the key this phone trusts counts there too.
    pub(crate) fn trust_on_port(&self, device: &Device, port: u16) -> Result<(), SshError> {
        let failed = |e: &dyn std::fmt::Display| SshError::other(format!("Could not save the key of the device: {e}"));
        let (old, new) = (self.place_of(device), self.place_of(&Device { port: Some(port), ..device.clone() }));
        let known = |name: &str| known_host_keys_path(name, 22, &old.known).map_err(|e| failed(&e));
        let host = new.known_as();
        if host == old.known_as() || !known(&host)?.is_empty() {
            return Ok(());
        }
        let lines = known(&old.known_as())?.iter().filter_map(|(_, key)| Some(format!("{host} {}\n", key.to_openssh().ok()?))).collect();
        HostKey { host, fingerprints: vec![], lines, file: old.known }.trust().map_err(|e| failed(&e))
    }
}
