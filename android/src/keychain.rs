//! Passwords the user asked to save. A file holds them, sealed with a key that never leaves the key store of the phone.

use crate::phone::Phone;
use crate::private_write;
use std::collections::BTreeMap;
use std::fs;
use std::io::ErrorKind;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

#[derive(Clone)]
pub struct Keychain {
    phone: Phone,
    file: PathBuf,
    /// Two changes at once would lose one.
    turn: Arc<Mutex<()>>,
}

impl Keychain {
    pub fn new(phone: Phone, file: PathBuf) -> Self {
        Keychain { phone, file, turn: Arc::default() }
    }

    fn read(&self) -> Result<BTreeMap<String, String>, String> {
        match fs::read(&self.file) {
            Ok(text) => serde_json::from_slice(&text).map_err(|e| format!("Can't read the saved passwords: {e}")),
            Err(e) if e.kind() == ErrorKind::NotFound => Ok(BTreeMap::new()),
            Err(e) => Err(format!("Can't read the saved passwords: {e}")),
        }
    }

    fn change(&self, how: impl FnOnce(&mut BTreeMap<String, String>)) -> Result<(), String> {
        let _turn = self.turn.lock().unwrap();
        let mut all = self.read()?;
        how(&mut all);
        let text = serde_json::to_vec(&all).map_err(|e| e.to_string())?;
        private_write(&self.file, &text).map_err(|e| format!("Can't save the password: {e}"))
    }

    pub fn has(&self, id: &str) -> Result<bool, String> {
        Ok(self.read()?.contains_key(id))
    }

    pub fn get(&self, id: &str) -> Result<Option<String>, String> {
        self.read()?.get(id).map(|sealed| self.phone.unseal(sealed)).transpose()
    }

    pub fn save(&self, id: &str, password: &str) -> Result<(), String> {
        let sealed = self.phone.seal(password)?;
        self.change(|all| drop(all.insert(id.into(), sealed)))
    }

    pub fn delete(&self, id: &str) -> Result<(), String> {
        self.change(|all| drop(all.remove(id)))
    }
}
