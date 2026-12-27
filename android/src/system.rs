//! What the files shared with the desktop app ask about the computer they run on. Here that is a phone.

use std::fs::{self, File};
use std::io;
use std::os::unix::fs::{DirBuilderExt, OpenOptionsExt, PermissionsExt};
use std::path::Path;

/// What the app calls what it runs on.
pub const COMPUTER: &str = "phone";

/// Makes a folder only this app can open.
pub fn private_folder(folder: &Path) -> io::Result<()> {
    fs::DirBuilder::new().mode(0o700).recursive(true).create(folder)
}

/// How to open a file that only this app can read, once it is made.
pub fn private_file() -> fs::OpenOptions {
    let mut options = File::options();
    options.mode(0o600);
    options
}

/// Gives a file or folder the mode it has on a device.
pub fn set_mode(path: &Path, mode: u32) {
    let _ = fs::set_permissions(path, fs::Permissions::from_mode(mode));
}

pub fn mode_of(about: &fs::Metadata) -> Option<u32> {
    Some(about.permissions().mode() & 0o7777)
}

/// Only Windows has names it can't keep.
pub fn can_keep(_path: &str) -> bool {
    true
}

/// The model of this phone, as a name for its key.
pub fn computer_name() -> String {
    #[cfg(target_os = "android")]
    if let Ok(out) = std::process::Command::new("/system/bin/getprop").arg("ro.product.model").output() {
        return String::from_utf8_lossy(&out.stdout).trim().replace(' ', "-");
    }
    String::new()
}
