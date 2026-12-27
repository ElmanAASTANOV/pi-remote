//! Looks for a newer version of this app on GitHub and puts it in place of the running one.
//!
//! `scripts/release` puts a list of the newest version there. A new version only gets in if it is signed with the key
//! that belongs to `pubkey` in tauri.conf.json, for the very version the list names.

use crate::system::COMPUTER;
use serde::Serialize;
use std::sync::Mutex;
use std::time::Duration;
use tauri::ipc::Channel;
use tauri::{AppHandle, State};
use tauri_plugin_updater::{Error, Update, UpdaterExt};

/// The version found last, until it is installed.
#[derive(Default)]
pub struct Found {
    update: Mutex<Option<Update>>,
    /// Downloaded and checked. On Windows the installer has to end the app, so it waits until the user wants a restart.
    #[cfg(windows)]
    ready: Mutex<Option<(Update, Vec<u8>)>>,
}

#[derive(Serialize)]
pub struct Newer {
    version: String,
    notes: String,
}

fn explain(e: Error) -> String {
    use std::io::ErrorKind::{PermissionDenied, ReadOnlyFilesystem};
    match e {
        Error::Reqwest(_) | Error::Network(_) => format!("GitHub did not answer. Check if this {COMPUTER} is online, then try again."),
        // The builds for Linux and Windows follow a while after the one for the Mac.
        Error::TargetNotFound(_) | Error::TargetsNotFound(_) => "There is a new version, but not for this system yet. Try again in an hour.".into(),
        Error::ReleaseNotFound => "GitHub has no version of the app to download right now.".into(),
        Error::Minisign(_) | Error::Base64(_) | Error::SignatureUtf8(_) | Error::SignedVersionMismatch { .. } | Error::MissingSignedVersion => {
            "The download is not signed with the key of this app, so it was not installed.".into()
        }
        Error::AuthenticationFailed => format!("Your {COMPUTER} did not get the permission to replace the app."),
        Error::TempDirNotOnSameMountPoint | Error::FailedToDetermineExtractPath => IN_APPLICATIONS.into(),
        Error::Io(e) if matches!(e.kind(), PermissionDenied | ReadOnlyFilesystem) => IN_APPLICATIONS.into(),
        other => format!("The update did not work: {other}"),
    }
}

const IN_APPLICATIONS: &str = if cfg!(target_os = "macos") {
    "The app can't be replaced where it is now. Move it to the Applications folder, start it there and try again."
} else {
    "The app can't be replaced where it is now. Move it to a folder of your own, start it there and try again."
};

#[tauri::command]
pub fn app_version(handle: AppHandle) -> String {
    handle.package_info().version.to_string()
}

#[tauri::command]
pub async fn look_for_update(handle: AppHandle, found: State<'_, Found>) -> Result<Option<Newer>, String> {
    let app = handle.clone();
    let updater = handle.updater_builder().timeout(Duration::from_secs(20)).on_before_exit(move || crate::leave(&app)).build().map_err(explain)?;
    let mut update = updater.check().await.map_err(explain)?;
    if let Some(update) = &mut update {
        update.timeout = None; // the time limit is for the question, a download may take long
    }
    let newer = update.as_ref().map(|u| Newer { version: u.version.clone(), notes: u.body.clone().unwrap_or_default() });
    *found.update.lock().unwrap() = update;
    Ok(newer)
}

/// Downloads the version found last and swaps the app, on Windows only with the restart. The old one runs on until then.
/// `part` gets how much of it is here, from 0 to 1.
#[tauri::command]
pub async fn install_update(found: State<'_, Found>, part: Channel<f64>) -> Result<(), String> {
    let update = found.update.lock().unwrap().take().ok_or("Look for a new version first.")?;
    let (mut here, mut told) = (0, 0.0);
    let progress = |more: usize, all: Option<u64>| {
        here += more;
        let now = all.map_or(0.0, |all| here as f64 / all.max(1) as f64);
        if now - told >= 0.01 {
            told = now;
            let _ = part.send(now);
        }
    };
    #[cfg(not(windows))]
    let done = update.download_and_install(progress, || ()).await;
    #[cfg(windows)]
    let done = update.download(progress, || ()).await.map(|bytes| *found.ready.lock().unwrap() = Some((update.clone(), bytes)));
    done.map_err(|e| {
        *found.update.lock().unwrap() = Some(update); // so it can be tried again
        explain(e)
    })
}

#[tauri::command]
#[cfg_attr(not(windows), allow(unused_variables))]
pub fn restart_app(handle: AppHandle, found: State<Found>) -> Result<(), String> {
    #[cfg(windows)]
    if let Some((update, bytes)) = found.ready.lock().unwrap().as_ref() {
        return update.install(bytes).map_err(explain); // ends this app and starts the new one
    }
    handle.request_restart(); // goes through RunEvent::Exit, which closes the connections
    Ok(())
}
