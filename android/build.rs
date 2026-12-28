use std::path::Path;
use std::{env, fs};

/// The build of the desktop app also builds Stoker and gets Flue, which both apps carry inside. The app's own part follows from there.
mod desktop {
    include!("../src-tauri/build.rs");

    pub fn build() {
        main();
    }
}

/// Four files of the desktop app fit the phone but for a few lines. Rather than keep copies that drift apart, this changes
/// just those lines. If one of them is no longer there, the build stops and says so.
///
/// - A command on a device is a program of the system there, and a session of our own connection here. See src/process.rs.
/// - What only a Mac does is left out, also when the tests run on a Mac.
fn adapt(name: &str, changes: &[(&str, &str)], without: Option<(&str, &str)>) {
    let file = Path::new(env!("CARGO_MANIFEST_DIR")).join("../src-tauri/src").join(name);
    println!("cargo:rerun-if-changed={}", file.display());
    let mut text = fs::read_to_string(&file).unwrap();
    for (from, to) in changes {
        assert!(text.contains(from), "{name} of the desktop app no longer has “{from}”. Look at android/build.rs.");
        text = text.replace(from, to);
    }
    if let Some((first, next)) = without {
        let from = text.find(first).unwrap_or_else(|| panic!("{name} of the desktop app no longer has “{first}”. Look at android/build.rs."));
        let to = from + text[from..].find(next).unwrap_or_else(|| panic!("{name} of the desktop app no longer has “{next}”. Look at android/build.rs."));
        text.replace_range(from..to, "");
    }
    // `include!` takes no comments that speak for the whole file.
    let text: String = text.lines().map(|l| if l.starts_with("//!") { "\n".into() } else { format!("{l}\n") }).collect();
    fs::write(Path::new(&env::var("OUT_DIR").unwrap()).join(name), text).unwrap();
}

fn main() {
    const NO_MAC: (&str, &str) = ("target_os = \"macos\"", "any()");
    adapt("upload.rs", &[("use std::process::{Child", "use crate::process::{Child")], None);
    adapt("pack.rs", &[NO_MAC], None);
    adapt("unpack.rs", &[NO_MAC], None);
    adapt("parcel.rs", &[], Some(("/// Shows the system's window to pick files or folders.", "#[cfg(test)]")));
    println!("cargo:rustc-cfg=phone");
    desktop::build();
}
