//! The Secret Service of the desktop. Not every Linux has one. Without it the app works too, it only can't save a password.

use secret_service::blocking::{Item, SecretService};
use secret_service::{EncryptionType, Error};
use std::collections::HashMap;

#[derive(Clone)]
pub struct Keychain {
    /// Shows in the program that manages the passwords.
    service: String,
}

fn explain(e: Error) -> String {
    match e {
        Error::Unavailable | Error::Zbus(_) | Error::ZbusFdo(_) => "This Linux has no place for passwords that the app can use, such as GNOME Keyring or KWallet".into(),
        Error::Locked | Error::Prompt | Error::PromptDisconnected => "The keyring stayed locked".into(),
        e => format!("The keyring says: {e}"),
    }
}

/// `None` if nothing on this system keeps passwords.
fn connect() -> Result<Option<SecretService<'static>>, String> {
    match SecretService::connect(EncryptionType::Dh) {
        Ok(service) => Ok(Some(service)),
        Err(Error::Unavailable | Error::Zbus(_) | Error::ZbusFdo(_)) => Ok(None),
        Err(e) => Err(explain(e)),
    }
}

impl Keychain {
    pub fn new(service: String) -> Self {
        Keychain { service }
    }

    fn about<'a>(&'a self, device: &'a str) -> HashMap<&'a str, &'a str> {
        HashMap::from([("service", self.service.as_str()), ("account", device)])
    }

    /// Finds a locked one too, without asking the user to unlock it.
    fn find<'a>(&self, keyring: &'a SecretService<'static>, device: &str) -> Result<Option<Item<'a>>, String> {
        let found = keyring.search_items(self.about(device)).map_err(explain)?;
        Ok(found.unlocked.into_iter().chain(found.locked).next())
    }

    /// Does not read the password, so the system never asks the user about this.
    pub fn has(&self, device: &str) -> Result<bool, String> {
        let Some(keyring) = connect()? else { return Ok(false) };
        Ok(self.find(&keyring, device)?.is_some())
    }

    /// The system may ask the user first to unlock the keyring.
    pub fn get(&self, device: &str) -> Result<Option<String>, String> {
        let Some(keyring) = connect()? else { return Ok(None) };
        let Some(item) = self.find(&keyring, device)? else { return Ok(None) };
        let secret = item.unlock().and_then(|()| item.get_secret()).map_err(explain)?;
        String::from_utf8(secret).map(Some).map_err(|_| "The saved password is not text".into())
    }

    pub fn save(&self, device: &str, password: &str) -> Result<(), String> {
        let keyring = connect()?.ok_or_else(|| explain(Error::Unavailable))?;
        let all = keyring.get_any_collection().map_err(explain)?;
        all.unlock().map_err(explain)?;
        let label = format!("{}: {device}", self.service);
        all.create_item(&label, self.about(device), password.as_bytes(), true, "text/plain").map(drop).map_err(explain)
    }

    pub fn delete(&self, device: &str) -> Result<(), String> {
        let Some(keyring) = connect()? else { return Ok(()) };
        while let Some(item) = self.find(&keyring, device)? {
            item.unlock().and_then(|()| item.delete()).map_err(explain)?;
        }
        Ok(())
    }
}
