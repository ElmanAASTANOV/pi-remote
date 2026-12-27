use std::path::Path;
use std::process::Command;
use std::{env, fs};

/// Every 32-bit Pi, down to the first Zero, and every 64-bit one.
const PIS: [(&str, &str); 2] = [("arm-unknown-linux-musleabihf", "stoker-arm"), ("aarch64-unknown-linux-musl", "stoker-arm64")];

/// Builds Stoker, which the app carries inside and puts on a Pi when asked to. See src/stoker.rs.
fn build_stoker() {
    let source = Path::new(env!("CARGO_MANIFEST_DIR")).join("../stoker");
    for part in ["src", "Cargo.toml", "Cargo.lock", ".cargo/config.toml"] {
        println!("cargo:rerun-if-changed={}", source.join(part).display());
    }
    let mut cargo = Command::new(env::var("CARGO").unwrap());
    // From inside its folder, so its own .cargo/config.toml counts, and not the flags this app is built with.
    cargo.current_dir(&source).args(["build", "--release", "--locked", "--target-dir", "target"]);
    for (target, _) in PIS {
        cargo.args(["--target", target]);
    }
    for flags in ["RUSTFLAGS", "CARGO_ENCODED_RUSTFLAGS", "CARGO_BUILD_TARGET", "CARGO_TARGET_DIR"] {
        cargo.env_remove(flags);
    }
    let built = cargo.status().is_ok_and(|s| s.success());
    let targets = PIS.map(|(target, _)| target).join(" ");
    assert!(built, "Stoker could not be built. If the lines above speak of a missing target, run: rustup target add {targets}");

    let out = env::var("OUT_DIR").unwrap();
    for (target, name) in PIS {
        fs::copy(source.join("target").join(target).join("release/stoker"), Path::new(&out).join(name)).unwrap();
    }
    let about = fs::read_to_string(source.join("Cargo.toml")).unwrap();
    let version = about.lines().find_map(|l| l.strip_prefix("version = ")).unwrap().trim_matches('"');
    println!("cargo:rustc-env=STOKER_VERSION={version}");
}

/// Windows gives a program the buttons and questions of today only if its manifest asks for them. Without, it does not even
/// start, because the old library lacks a function. Tauri puts the manifest into the app alone, so the tests would not run.
fn ask_for_new_controls() -> tauri_build::WindowsAttributes {
    let windows = tauri_build::WindowsAttributes::new();
    if env::var("CARGO_CFG_TARGET_ENV").as_deref() != Ok("msvc") {
        return windows;
    }
    let manifest = Path::new(env!("CARGO_MANIFEST_DIR")).join("windows.manifest");
    println!("cargo:rerun-if-changed={}", manifest.display());
    println!("cargo:rustc-link-arg=/MANIFEST:EMBED");
    println!("cargo:rustc-link-arg=/MANIFESTINPUT:{}", manifest.display());
    tauri_build::WindowsAttributes::new_without_app_manifest() // two of them would clash in the app
}

fn main() {
    build_stoker();
    let attributes = tauri_build::Attributes::new().windows_attributes(ask_for_new_controls());
    tauri_build::try_build(attributes).expect("Tauri could not prepare the build");
}
