//! Passwords the user asked to save. They lie in the Mac's keychain, never in a file of the app.

use security_framework::item::{ItemClass, ItemSearchOptions, Limit};
use security_framework::passwords::{delete_generic_password, get_generic_password, set_generic_password};

const NOT_FOUND: i32 = -25300;
const CANCELLED: i32 = -128;
const REFUSED: i32 = -25293;

#[derive(Clone)]
pub struct Keychain {
    /// The name Keychain Access shows.
    service: String,
}

type Problem = security_framework::base::Error;

fn explain(e: Problem) -> String {
    match e.code() {
        CANCELLED | REFUSED => "macOS did not let the app use the keychain".into(),
        _ => format!("The keychain says: {e}"),
    }
}

fn found<T>(result: Result<T, Problem>) -> Result<Option<T>, String> {
    match result {
        Ok(value) => Ok(Some(value)),
        Err(e) if e.code() == NOT_FOUND => Ok(None),
        Err(e) => Err(explain(e)),
    }
}

impl Keychain {
    pub fn new(service: String) -> Self {
        Keychain { service }
    }

    /// Does not read the password, so macOS never asks the user about this.
    pub fn has(&self, device: &str) -> Result<bool, String> {
        let mut search = ItemSearchOptions::new();
        search.class(ItemClass::generic_password()).service(&self.service).account(device);
        let items = found(search.load_attributes(true).limit(Limit::Max(1)).search())?;
        Ok(items.is_some_and(|i| !i.is_empty()))
    }

    /// macOS may ask the user first, if another build of the app saved it.
    pub fn get(&self, device: &str) -> Result<Option<String>, String> {
        let bytes = found(get_generic_password(&self.service, device))?;
        bytes.map(|b| String::from_utf8(b).map_err(|_| "The saved password is not text".to_string())).transpose()
    }

    pub fn save(&self, device: &str, password: &str) -> Result<(), String> {
        // A new item belongs to this build of the app. Changing one of an older build would make macOS ask.
        self.delete(device)?;
        set_generic_password(&self.service, device, password.as_bytes()).map_err(explain)
    }

    pub fn delete(&self, device: &str) -> Result<(), String> {
        found(delete_generic_password(&self.service, device)).map(drop)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn saves_shows_and_deletes() {
        let keychain = Keychain::new(format!("Pi Remote test {}", std::process::id()));
        assert_eq!((keychain.has("a"), keychain.get("a")), (Ok(false), Ok(None)));
        keychain.save("a", "it's a \\ \"secret\" ü").unwrap();
        keychain.save("a", "another ü").unwrap();
        let seen = (keychain.has("a"), keychain.get("a"), keychain.has("b"));
        keychain.delete("a").unwrap();
        assert_eq!(seen, (Ok(true), Ok(Some("another ü".into())), Ok(false)));
        assert_eq!(keychain.has("a"), Ok(false));
        keychain.delete("a").unwrap();
    }
}
