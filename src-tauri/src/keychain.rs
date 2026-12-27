//! Passwords the user asked to save. They lie where the system keeps passwords, never in a file of the app: in the Mac's
//! keychain, in the Credential Manager of Windows, or on Linux in what answers as the Secret Service, such as GNOME
//! Keyring, KWallet or KeePassXC.

#[cfg(target_os = "linux")]
#[path = "keychain/linux.rs"]
mod store;
#[cfg(target_os = "macos")]
#[path = "keychain/mac.rs"]
mod store;
#[cfg(windows)]
#[path = "keychain/windows.rs"]
mod store;

pub use store::Keychain;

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
