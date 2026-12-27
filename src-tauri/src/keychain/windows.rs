//! The Credential Manager of Windows.

use keyring::{Entry, Error};

#[derive(Clone)]
pub struct Keychain {
    /// Shows in the Credential Manager, behind the id of the device.
    service: String,
}

fn explain(e: Error) -> String {
    match e {
        Error::TooLong(..) => "Windows does not save a password this long".into(),
        Error::BadEncoding(_) => "The saved password is not text".into(),
        e => format!("Windows did not let the app use the Credential Manager: {e}"),
    }
}

fn found<T>(result: Result<T, Error>) -> Result<Option<T>, String> {
    match result {
        Ok(value) => Ok(Some(value)),
        Err(Error::NoEntry) => Ok(None),
        Err(e) => Err(explain(e)),
    }
}

impl Keychain {
    pub fn new(service: String) -> Self {
        Keychain { service }
    }

    fn entry(&self, device: &str) -> Result<Entry, String> {
        Entry::new(&self.service, device).map_err(explain)
    }

    pub fn has(&self, device: &str) -> Result<bool, String> {
        self.get(device).map(|password| password.is_some())
    }

    pub fn get(&self, device: &str) -> Result<Option<String>, String> {
        found(self.entry(device)?.get_password())
    }

    pub fn save(&self, device: &str, password: &str) -> Result<(), String> {
        self.entry(device)?.set_password(password).map_err(explain)
    }

    pub fn delete(&self, device: &str) -> Result<(), String> {
        found(self.entry(device)?.delete_credential()).map(drop)
    }
}
