//! The passwords to sign in with, by the id of the device. They stay in memory. Saved ones are the business of keychain.rs.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Mutex;

#[derive(Default)]
pub struct Logins {
    known: Mutex<HashMap<String, String>>,
    /// The desktop app needs a program that hands the password to `ssh`. Its tests set this.
    pub helper: PathBuf,
}

impl Logins {
    pub fn has(&self, device: &str) -> bool {
        self.known.lock().unwrap().contains_key(device)
    }

    pub fn password(&self, device: &str) -> Option<String> {
        self.known.lock().unwrap().get(device).cloned()
    }

    pub fn keep(&self, device: &str, password: &str) {
        self.known.lock().unwrap().insert(device.into(), password.into());
    }

    /// Says if there was one.
    pub fn forget(&self, device: &str) -> bool {
        self.known.lock().unwrap().remove(device).is_some()
    }

    /// What a terminal needs in its environment to ask for the password: here nothing.
    pub fn env(&self, _device: &str) -> Vec<(&'static str, std::ffi::OsString)> {
        Vec::new()
    }
}
