fn main() {
    // Some tests leave out what a phone has no part in. Its own build sets this.
    println!("cargo:rustc-check-cfg=cfg(phone)");
    tauri_build::build()
}
