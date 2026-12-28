use sha2::Digest;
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

/// Flue comes finished from its own repository. Takes the two programs from src-tauri/flue, from a copy of that repository
/// next to this one, or from its release, whichever fits the checksums that are kept here.
fn get_flue() {
    let kept = Path::new(env!("CARGO_MANIFEST_DIR")).join("../src-tauri/flue");
    for file in ["VERSION", "SHA256SUMS", "flue-arm", "flue-arm64"] {
        println!("cargo:rerun-if-changed={}", kept.join(file).display());
    }
    let version = fs::read_to_string(kept.join("VERSION")).unwrap().trim().to_string();
    let sums = fs::read_to_string(kept.join("SHA256SUMS")).unwrap();
    let out = env::var("OUT_DIR").unwrap();
    for name in ["flue-arm", "flue-arm64"] {
        let sum = sums.lines().find_map(|l| l.strip_suffix(name)).unwrap_or_else(|| panic!("no checksum for {name}")).trim();
        let fits = |file: &Path| fs::read(file).is_ok_and(|bytes| sha2::Sha256::digest(&bytes).iter().map(|b| format!("{b:02x}")).collect::<String>() == sum);
        let file = kept.join(name);
        if !fits(&file) {
            let next_door = kept.join("../../../flue/dist").join(name);
            if fits(&next_door) {
                fs::copy(&next_door, &file).unwrap();
            } else {
                let from = format!("https://github.com/ElmanAASTANOV/flue/releases/download/v{version}/{name}");
                let _ = Command::new("curl").args(["-fsSL", "--retry", "3", "-o"]).arg(&file).arg(&from).status();
                assert!(fits(&file), "Flue {version} is not there, or not the one this app was tested with. Run scripts/build in its repository next to this one, or look at {from}");
            }
        }
        fs::copy(&file, Path::new(&out).join(name)).unwrap();
    }
    println!("cargo:rustc-env=FLUE_VERSION={version}");
}

fn main() {
    build_stoker();
    get_flue();
    // Some tests leave out what a phone has no part in. Its own build sets this.
    println!("cargo:rustc-check-cfg=cfg(phone)");
    tauri_build::build()
}
