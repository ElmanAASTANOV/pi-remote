//! What only Android can do, through PhonePlugin.kt: sealing passwords with the key store of the phone, choosing files,
//! saving into Downloads, opening web pages and
//! installing a new version of this app. Elsewhere, as in the tests, there is no phone to ask.

use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use tauri::ipc::Channel;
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

#[derive(Serialize)]
struct Owner<'a> {
    title: &'a str,
    why: &'a str,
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
#[derive(Serialize, Deserialize)]
struct Nothing {}
#[derive(Serialize)]
struct WebFile<'a> {
    address: &'a str,
    to: &'a Path,
    size: u64,
}
#[derive(Serialize)]
struct Dark {
    dark: bool,
}
#[derive(Serialize)]
struct Awake {
    on: bool,
}
#[derive(Serialize)]
struct Fetch<'a> {
    address: &'a str,
    version: &'a str,
    part: Channel<Part>,
}
#[derive(Clone, Copy, Serialize, Deserialize)]
struct Part {
    part: f64,
}
#[derive(Serialize)]
struct Place {
    asks: bool,
}
#[derive(Deserialize)]
struct Size {
    bytes: i64,
}
#[derive(Deserialize)]
struct Allowed {
    allowed: bool,
}
/// What decides if and how a new version gets in.
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateFacts {
    /// The version that is here already and waits to be installed.
    #[serde(default)]
    here: Option<String>,
    /// The phone is on mobile data, or on a Wi-Fi that counts what you use.
    costs_data: bool,
    /// Built to try it out, so it has another key than the versions on GitHub.
    tryout: bool,
    /// Android can install without a question.
    quiet: bool,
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
            PluginInvokeError::InvokeRejected(r) => r.message.unwrap_or_else(|| said!("said.phoneRefused").into()),
            e => e.to_string(),
        })
    }
    #[cfg(not(target_os = "android"))]
    fn ask<T: DeserializeOwned>(&self, _what: &str, _with: impl Serialize) -> Result<T, String> {
        Err(said!("said.notPhone").into())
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
    pub fn owner(&self, title: &str, why: &str) -> Result<String, String> {
        self.ask::<Answer>("owner", Owner { title, why }).map(|a| a.text)
    }

    /// The text at an address on the web.
    pub fn web_text(&self, address: &str) -> Result<String, String> {
        self.ask::<Answer>("webText", Text { text: address }).map(|a| a.text)
    }

    /// How many bytes there are at an address, if somebody says so.
    pub fn web_size(&self, address: &str) -> Option<u64> {
        self.ask::<Size>("webSize", Text { text: address }).ok().and_then(|s| u64::try_from(s.bytes).ok())
    }

    pub fn update_facts(&self) -> Result<UpdateFacts, String> {
        self.ask("updateFacts", ())
    }

    /// Downloads a version of this app and checks who made it. `part` goes from 0 to 1, and the check starts at 1.
    pub fn fetch_version(&self, address: &str, version: &str, part: impl Fn(f64) + Send + Sync + 'static) -> Result<(), String> {
        let part = Channel::new(move |now| {
            part(now.deserialize::<Part>()?.part);
            Ok(())
        });
        self.ask::<Nothing>("fetchVersion", Fetch { address, version, part }).map(drop)
    }

    /// Puts the downloaded version in place of this one. Updater.kt says what comes back.
    pub fn place_version(&self, asks: bool) -> Result<String, String> {
        self.ask::<Answer>("placeVersion", Place { asks }).map(|a| a.text)
    }

    /// Opens the page of the phone where the user allows this app to install. Tells if they did.
    pub fn allow_installs(&self) -> Result<bool, String> {
        self.ask::<Allowed>("allowInstalls", ()).map(|a| a.allowed)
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

/// The way of the phone to the Store. Android knows the certificates and the proxy of the network.
impl crate::store::Web for Phone {
    fn text(&self, address: &str) -> Result<String, String> {
        self.web_text(address)
    }

    fn file(&self, address: &str, size: u64, to: &Path, job: &crate::upload::Job, got: &dyn Fn(u64)) -> Result<(), String> {
        job.check().map_err(|e| e.message)?;
        // It runs over there until it is done, so this looks from time to time how much has arrived and if somebody stopped it.
        let (phone, address, file) = (self.clone(), address.to_string(), to.to_path_buf());
        let over = std::thread::spawn(move || phone.ask::<Nothing>("webFile", WebFile { address: &address, to: &file, size }).map(drop));
        while !over.is_finished() {
            std::thread::sleep(std::time::Duration::from_millis(80));
            if job.check().is_err() {
                let _ = self.ask::<Nothing>("stopFile", Nothing {});
            }
            got(std::fs::metadata(to).map_or(0, |m| m.len()));
        }
        over.join().unwrap_or_else(|_| Err(said!("said.downloadBrokeOffTry").into()))
    }
}
