//! New versions of this app. GitHub says which one is the newest, in the same list the desktop app reads. The phone gets its
//! file and installs it, see Updater.kt. Android itself takes only a file with the signer of the app that is there.

use crate::commands::{blocking, App};
use crate::phone::UpdateFacts;
use serde::{Deserialize, Serialize};
use tauri::ipc::Channel;
use tauri::State;

const RELEASES: &str = "https://github.com/ElmanAASTANOV/pi-remote/releases";

#[derive(Deserialize)]
struct List {
    version: String,
    #[serde(default)]
    notes: String,
}

#[derive(Serialize)]
pub struct Newer {
    version: String,
    notes: String,
    /// In bytes, if GitHub says so.
    size: Option<u64>,
}

fn numbers(version: &str) -> Option<[u64; 3]> {
    let mut parts = version.split('.').map(|p| p.parse().ok());
    let all = [parts.next()??, parts.next()??, parts.next()??];
    parts.next().is_none().then_some(all)
}

/// The version of the list, if it is newer than `now`.
fn newer(list: &str, now: &str) -> Result<Option<List>, String> {
    let odd = || "GitHub sent something this app can't read. Try again later.".to_string();
    let list: List = serde_json::from_str(list).map_err(|_| odd())?;
    let version = numbers(&list.version).ok_or_else(odd)?;
    Ok((Some(version) > numbers(now)).then_some(list))
}

/// Only numbers get into the address, whatever the page or the list says.
fn file_of(version: &str) -> Result<String, String> {
    let [a, b, c] = numbers(version).ok_or("There is no such version.")?;
    Ok(format!("{RELEASES}/download/v{a}.{b}.{c}/Pi-Remote.apk"))
}

#[tauri::command]
pub async fn newest_version(app: State<'_, App>) -> Result<Option<Newer>, String> {
    let phone = app.phone();
    let look = move || {
        let list = phone.web_text(&format!("{RELEASES}/latest/download/latest.json"))?;
        let Some(List { version, notes }) = newer(&list, env!("CARGO_PKG_VERSION"))? else { return Ok(None) };
        let size = phone.web_size(&file_of(&version)?);
        Ok(Some(Newer { version, notes, size }))
    };
    blocking(look).await.map_err(|e| e.message)?
}

#[tauri::command]
pub async fn update_facts(app: State<'_, App>) -> Result<UpdateFacts, String> {
    let phone = app.phone();
    blocking(move || phone.update_facts()).await.map_err(|e| e.message)?
}

/// `part` gets how much of it is here, from 0 to 1. At 1 it looks who made it.
#[tauri::command]
pub async fn fetch_version(app: State<'_, App>, version: String, part: Channel<f64>) -> Result<(), String> {
    let phone = app.phone();
    let address = file_of(&version)?;
    blocking(move || phone.fetch_version(&address, &version, move |now| drop(part.send(now)))).await.map_err(|e| e.message)?
}

/// If all goes well, the app ends here. Else "no", "ask" or "allow", as Updater.kt says.
#[tauri::command]
pub async fn place_version(app: State<'_, App>, asks: bool) -> Result<String, String> {
    let phone = app.phone();
    blocking(move || phone.place_version(asks)).await.map_err(|e| e.message)?
}

#[tauri::command]
pub async fn allow_installs(app: State<'_, App>) -> Result<bool, String> {
    let phone = app.phone();
    blocking(move || phone.allow_installs()).await.map_err(|e| e.message)?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_only_what_is_newer() {
        let list = |version: &str| format!(r#"{{"version":"{version}","notes":"One\nTwo","platforms":{{}}}}"#);
        let found = |version: &str, now: &str| newer(&list(version), now).unwrap().map(|l| l.version);
        assert_eq!(found("0.19.0", "0.18.0").as_deref(), Some("0.19.0"));
        assert_eq!(found("0.10.0", "0.9.9").as_deref(), Some("0.10.0"));
        assert_eq!(found("0.18.0", "0.18.0"), None);
        assert_eq!(found("0.9.0", "0.10.0"), None);
        assert_eq!(newer(&list("0.19.0"), "0.18.0").unwrap().unwrap().notes, "One\nTwo");
        assert!(newer("<html>", "0.18.0").is_err());
        assert!(newer(&list("next"), "0.18.0").is_err());
    }

    #[test]
    fn asks_for_no_other_address() {
        assert!(file_of("0.19.0").unwrap().ends_with("/releases/download/v0.19.0/Pi-Remote.apk"));
        for odd in ["", "1.2", "1.2.3.4", "../../x", "1.2.3/../../y", "1.2.-3"] {
            assert!(file_of(odd).is_err(), "{odd}");
        }
    }
}
