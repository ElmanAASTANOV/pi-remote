//! What only Android can do, through PhonePlugin.kt: sealing passwords with the key store of the phone, choosing files,
//! saving into Downloads and opening web pages. Elsewhere, as in the tests, there is no phone to ask.

use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use tauri::plugin::TauriPlugin;
use tauri::{Manager, Wry};

#[cfg(target_os = "android")]
#[derive(Clone)]
pub struct Phone(tauri::plugin::PluginHandle<Wry>);
#[cfg(not(target_os = "android"))]
#[derive(Clone)]
pub struct Phone;

#[derive(Serialize)]
struct Text<'a> {
    text: &'a str,
}
#[derive(Deserialize)]
struct Answer {
    text: String,
}
#[derive(Serialize)]
struct Pick {
    folder: bool,
    to: PathBuf,
}
#[derive(Serialize)]
struct Paths<'a> {
    paths: &'a [PathBuf],
}
#[derive(Deserialize)]
struct Picked {
    paths: Vec<PathBuf>,
}
#[derive(Deserialize)]
struct Nothing {}
#[derive(Serialize)]
struct Dark {
    dark: bool,
}
#[derive(Serialize)]
struct Awake {
    on: bool,
}
/// How much of the page the bars of Android cover.
#[derive(Serialize, Deserialize)]
pub struct Bars {
    top: f64,
    bottom: f64,
}

impl Phone {
    #[cfg(target_os = "android")]
    fn ask<T: DeserializeOwned>(&self, what: &str, with: impl Serialize) -> Result<T, String> {
        use tauri::plugin::mobile::PluginInvokeError;
        self.0.run_mobile_plugin(what, with).map_err(|e| match e {
            PluginInvokeError::InvokeRejected(r) => r.message.unwrap_or_else(|| "The phone refused".into()),
            e => e.to_string(),
        })
    }
    #[cfg(not(target_os = "android"))]
    fn ask<T: DeserializeOwned>(&self, _what: &str, _with: impl Serialize) -> Result<T, String> {
        Err("This is not a phone".into())
    }

    /// Only this app on this phone can read it again.
    pub fn seal(&self, text: &str) -> Result<String, String> {
        self.ask::<Answer>("seal", Text { text }).map(|a| a.text)
    }

    pub fn unseal(&self, text: &str) -> Result<String, String> {
        self.ask::<Answer>("unseal", Text { text }).map(|a| a.text)
    }

    pub fn open_page(&self, address: &str) -> Result<(), String> {
        self.ask::<Nothing>("openPage", Text { text: address }).map(drop)
    }

    /// Copies of what the user chose, in a fresh folder below `to`. Empty if they chose nothing.
    pub fn pick(&self, folder: bool, to: PathBuf) -> Result<Vec<PathBuf>, String> {
        self.ask::<Picked>("pick", Pick { folder, to }).map(|p| p.paths)
    }

    /// Puts files and folders into Downloads, where every other app finds them.
    pub fn keep(&self, paths: &[PathBuf]) -> Result<(), String> {
        self.ask::<Nothing>("keep", Paths { paths }).map(drop)
    }

    pub fn bars(&self) -> Result<Bars, String> {
        self.ask("bars", ())
    }

    /// Whether the page behind the bars of Android is dark, whatever the look of the phone.
    pub fn ground(&self, dark: bool) -> Result<(), String> {
        self.ask::<Nothing>("ground", Dark { dark }).map(drop)
    }

    /// Keeps the screen on, so that Android does not stop a transfer halfway.
    pub fn awake(&self, on: bool) -> Result<(), String> {
        self.ask::<Nothing>("awake", Awake { on }).map(drop)
    }

    /// Asks for the finger, face or code of the owner: "yes", "no", or "none" if this phone has no lock.
    pub fn owner(&self, why: &str) -> Result<String, String> {
        self.ask::<Answer>("owner", Text { text: why }).map(|a| a.text)
    }

    pub fn pasted(&self) -> Result<String, String> {
        self.ask::<Answer>("pasted", Text { text: "" }).map(|a| a.text)
    }
}

pub fn plugin() -> TauriPlugin<Wry> {
    tauri::plugin::Builder::new("phone")
        .setup(|app, api| {
            #[cfg(target_os = "android")]
            app.manage(Phone(api.register_android_plugin("dev.piremote.android", "PhonePlugin")?));
            #[cfg(not(target_os = "android"))]
            {
                let _ = api;
                app.manage(Phone);
            }
            Ok(())
        })
        .build()
}

/// A folder of its own for each time something is chosen or saved, so that equal names never meet.
pub fn fresh(folder: &Path) -> std::io::Result<PathBuf> {
    let place = folder.join(crate::ssh::now_ms().to_string());
    std::fs::create_dir_all(&place)?;
    Ok(place)
}
