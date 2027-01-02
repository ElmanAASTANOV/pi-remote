#[macro_use]
pub mod said;
pub mod backup;
pub mod bluetooth;
pub mod clock;
pub mod closed;
pub mod copying;
pub mod devices;
pub mod download;
#[cfg(target_os = "macos")]
pub mod dragging;
pub mod files;
pub mod firewall;
pub mod flue;
pub mod keychain;
pub mod keys;
mod find;
mod link;
pub mod login;
pub mod monitor;
pub mod moving;
mod own;
pub mod pack;
pub mod parcel;
pub mod power;
pub mod process;
pub mod program;
mod seats;
pub mod shells;
pub mod speed;
pub mod ssh;
pub mod stoker;
pub mod store;
pub mod system;
pub mod terminal;
pub mod tools;
pub mod trash;
pub mod trust;
pub mod unpack;
pub mod update;
pub mod upload;
pub mod users;
pub mod web;
pub mod wifi;

use devices::{Device, RunAs, Source};
use files::{Folder, Saved, TextFile};
use keychain::Keychain;
use monitor::Ended;
use parcel::Parcel;
use ssh::{ErrorKind, HostKey, Settings, Snapshot, Ssh, SshError};
use store::Store;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::Write;
use std::net::ToSocketAddrs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tauri::ipc::{Channel, InvokeResponseBody};
#[cfg(target_os = "macos")]
use tauri::menu::{AboutMetadata, MenuBuilder, MenuItem, SubmenuBuilder};
use tauri::{AppHandle, Emitter, Manager, RunEvent, State, Theme};
use terminal::{Event, Terminals};
use trash::{Failure, TrashItem, TrashResult, Trashed};
use upload::Job;
use wifi::{JoinEnd, NewNetwork, WifiEdit};

/// Writes a file only this user can read, and never leaves a half-written one.
pub fn private_write(file: &Path, bytes: &[u8]) -> std::io::Result<()> {
    if let Some(dir) = file.parent() {
        system::private_folder(dir)?;
    }
    let part = file.with_extension("part");
    let _ = fs::remove_file(&part);
    system::private_file().write(true).create_new(true).open(&part)?.write_all(bytes)?;
    fs::rename(part, file)
}

struct App {
    ssh: Arc<Ssh>,
    ssh_config: PathBuf,
    ssh_dir: PathBuf,
    data: PathBuf,
    store: Arc<Store>,
    /// Keys shown to the user and waiting for a yes.
    offered_keys: Mutex<HashMap<String, HostKey>>,
    connected: Mutex<HashMap<String, Device>>,
    terminals: Terminals,
    uploads: Mutex<HashMap<u32, Arc<Job>>>,
    /// Files dragged out that macOS still waits for.
    wanted: Mutex<HashMap<u32, std::sync::mpsc::Sender<Option<String>>>>,
    /// Running streams of readings for the System Monitor.
    watches: Mutex<HashMap<u32, Arc<Job>>>,
    /// For sudo, per device. Never written to disk.
    passwords: Mutex<HashMap<String, String>>,
    keychain: Keychain,
    /// Whether to save the password a device is about to try, once it took it.
    remember: Mutex<HashMap<String, bool>>,
    /// Devices whose saved password did not work or could not be read. The app asks instead of trying it again.
    stale: Mutex<HashSet<String>>,
    /// True while a window holds text that is not saved, or an upload runs.
    unsaved: AtomicBool,
}

impl App {
    fn saved_file(&self) -> PathBuf {
        self.data.join("devices.json")
    }

    fn snapshot_file(&self, id: &str) -> PathBuf {
        self.data.join("snapshots").join(format!("{:016x}.txt", ssh::fnv1a(id)))
    }

    fn devices(&self) -> Result<Vec<Device>, String> {
        let config = devices::from_ssh_config(&self.ssh_config, &self.ssh_dir);
        Ok(devices::together(devices::load_saved(&self.saved_file())?, config))
    }

    fn device(&self, id: &str) -> Result<Device, SshError> {
        let all = self.devices().map_err(SshError::other)?;
        all.into_iter().find(|d| d.id == id).ok_or_else(|| SshError::other(said!("said.deviceNoLongerIn")))
    }
}

/// Runs blocking work off the main thread, so the screen never freezes.
async fn blocking<T: Send + 'static>(work: impl FnOnce() -> T + Send + 'static) -> Result<T, SshError> {
    tauri::async_runtime::spawn_blocking(work).await.map_err(|e| SshError::other(e.to_string()))
}

#[tauri::command]
fn list_devices(app: State<App>) -> Result<Vec<Device>, String> {
    app.devices()
}

#[tauri::command]
fn add_device(app: State<App>, name: String, target: String, user: Option<String>, port: Option<u16>) -> Result<Device, String> {
    let device = Device::saved(&name, &target, user.as_deref(), port)?;
    let mut saved = devices::load_saved(&app.saved_file())?;
    let device = devices::add(&mut saved, device);
    devices::store_saved(&app.saved_file(), &saved)?;
    Ok(device)
}

/// Where a connection goes and as whom, with the SSH config read in.
#[tauri::command]
async fn device_settings(app: State<'_, App>, id: String) -> Result<Settings, SshError> {
    let device = app.device(&id)?;
    let (ssh, keychain) = (Arc::clone(&app.ssh), app.keychain.clone());
    blocking(move || {
        let password = keychain.has(&id).map_err(SshError::other)?;
        Ok(Settings { password, ..ssh.settings(&device)? })
    })
    .await?
}

#[tauri::command]
async fn saved_password(app: State<'_, App>, id: String) -> Result<Option<String>, SshError> {
    let keychain = app.keychain.clone();
    blocking(move || keychain.get(&id)).await?.map_err(SshError::other)
}

/// Changes how to reach a device. Without a `password` the saved one stays, an empty one deletes it.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
async fn edit_device(
    app: State<'_, App>, id: String, name: String, target: String, user: Option<String>, port: Option<u16>, password: Option<String>,
) -> Result<(), SshError> {
    if password.as_ref().is_some_and(|p| p.contains(['\n', '\r', '\0'])) {
        return Err(SshError::other(said!("said.passwordCantContainLine")));
    }
    let old = app.device(&id)?;
    let config = devices::from_ssh_config(&app.ssh_config, &app.ssh_dir).into_iter().find(|d| d.id == id);
    let (ssh, keychain, before) = (Arc::clone(&app.ssh), app.keychain.clone(), old.clone());
    let new = blocking(move || {
        let new = match config {
            Some(host) => {
                let there = ssh.settings(&host)?;
                let (user, port) = (user.unwrap_or_else(|| there.user.clone()), port.unwrap_or(there.port));
                before.over_config(&name, &target, &user, port, &there)
            }
            None => before.changed(&name, &target, user.as_deref(), port).map(Some),
        };
        let new = new.map_err(SshError::other)?;
        match password.as_deref() {
            Some("") => keychain.delete(&before.id),
            Some(password) => keychain.save(&before.id, password),
            None => Ok(()),
        }
        .map_err(SshError::other)?;
        // The id stays the same, so a connection that is still open would lead to the old place.
        ssh.forget(&before.id);
        ssh.disconnect(&before);
        Ok::<_, SshError>(new)
    })
    .await??;
    app.stale.lock().unwrap().remove(&id);
    app.remember.lock().unwrap().remove(&id);
    if !new.as_ref().is_some_and(|new| new.same_place(&old)) {
        let _ = fs::remove_file(app.snapshot_file(&id)); // the values of another device, maybe
    }
    let mut saved = devices::load_saved(&app.saved_file()).map_err(SshError::other)?;
    let place = saved.iter().position(|d| d.id == id);
    match (place, new) {
        (Some(place), Some(new)) => saved[place] = new,
        (Some(place), None) => drop(saved.remove(place)),
        (None, Some(new)) => saved.push(new),
        (None, None) => return Ok(()),
    }
    devices::store_saved(&app.saved_file(), &saved).map_err(SshError::other)
}

/// Takes a device off the list and drops its saved copy and password. The device itself is not touched. A host of the
/// SSH config only goes back to the settings in there.
#[tauri::command]
fn remove_device(app: State<App>, id: String) -> Result<(), String> {
    let mut saved = devices::load_saved(&app.saved_file())?;
    saved.retain(|d| !(d.id == id && d.source == Source::Saved));
    devices::store_saved(&app.saved_file(), &saved)?;
    app.ssh.forget(&id);
    let _ = fs::remove_file(app.snapshot_file(&id));
    if id.starts_with("config:") {
        return Ok(());
    }
    app.keychain.delete(&id)
}

/// The last known values, so the desktop can fill before the device answers.
#[tauri::command]
fn saved_snapshot(app: State<App>, id: String) -> Option<Snapshot> {
    let file = app.snapshot_file(&id);
    let text = fs::read_to_string(&file).ok()?;
    let taken = fs::metadata(&file).ok()?.modified().ok()?;
    let taken_at = taken.duration_since(std::time::UNIX_EPOCH).ok()?.as_millis() as u64;
    Some(Snapshot { text, taken_at, elapsed_ms: 0, trouble: None })
}

#[tauri::command]
async fn read_device(app: State<'_, App>, id: String) -> Result<Snapshot, SshError> {
    let device = app.device(&id)?;
    let (ssh, keychain, target) = (Arc::clone(&app.ssh), app.keychain.clone(), device.clone());
    let look_up = !app.ssh.logins.has(&id) && !app.stale.lock().unwrap().contains(&id);
    let (result, unreadable) = blocking(move || {
        let saved = if look_up { keychain.get(&target.id) } else { Ok(None) };
        let unreadable = saved.is_err();
        if let Ok(Some(password)) = saved {
            if let Err(e) = ssh.sign_in_with(&target, &password) {
                return (Err(e), true);
            }
        }
        (ssh.probe(&target), unreadable)
    })
    .await?;
    if unreadable {
        app.stale.lock().unwrap().insert(id.clone());
    }
    let mut snapshot = result.map_err(|mut e| {
        // Forget a wrong password at once, so nothing tries it again.
        if e.kind == ErrorKind::NeedsLogin && app.ssh.logins.forget(&id) {
            e.kind = ErrorKind::WrongPassword;
            app.stale.lock().unwrap().insert(id.clone());
            app.remember.lock().unwrap().remove(&id);
        }
        e
    })?;
    let remember = app.remember.lock().unwrap().remove(&id);
    if let Some(remember) = remember {
        let (keychain, id, password) = (app.keychain.clone(), id.clone(), app.ssh.logins.password(&id));
        let done = blocking(move || match password.filter(|_| remember) {
            Some(password) => keychain.save(&id, &password),
            None => keychain.delete(&id),
        });
        snapshot.trouble = done.await?.err().map(|e| said!("said.couldNotSavePassword", why = e));
    }
    app.connected.lock().unwrap().insert(id.clone(), device);
    if let Err(e) = private_write(&app.snapshot_file(&id), snapshot.text.as_bytes()) {
        eprintln!("could not keep a copy of the settings: {e}");
    }
    Ok(snapshot)
}

/// Takes the password to sign in with. `read_device` then uses it, and saves it in the keychain if it worked and the
/// user wants that. If not, it stays in memory until you disconnect or quit.
#[tauri::command]
async fn sign_in_with(app: State<'_, App>, id: String, password: String, remember: bool) -> Result<(), SshError> {
    let device = app.device(&id)?;
    let ssh = Arc::clone(&app.ssh);
    blocking(move || ssh.sign_in_with(&device, &password)).await??;
    app.stale.lock().unwrap().remove(&id);
    app.remember.lock().unwrap().insert(id, remember);
    Ok(())
}

#[tauri::command]
async fn scan_host_key(app: State<'_, App>, id: String) -> Result<HostKey, SshError> {
    let device = app.device(&id)?;
    let ssh = Arc::clone(&app.ssh);
    let key = blocking(move || ssh.scan_host_key(&device)).await??;
    app.offered_keys.lock().unwrap().insert(id, key.clone());
    Ok(key)
}

#[tauri::command]
fn trust_host_key(app: State<App>, id: String) -> Result<(), String> {
    let key = app.offered_keys.lock().unwrap().remove(&id).ok_or(said!("said.thereNoKeyWaiting"))?;
    key.trust().map_err(|e| said!("said.cantSaveHostKey", why = e))
}

#[tauri::command]
async fn disconnect(app: State<'_, App>, id: String) -> Result<(), SshError> {
    app.passwords.lock().unwrap().remove(&id);
    app.remember.lock().unwrap().remove(&id);
    app.ssh.forget(&id);
    let device = app.connected.lock().unwrap().remove(&id);
    if let Some(device) = device {
        let ssh = Arc::clone(&app.ssh);
        blocking(move || ssh.disconnect(&device)).await?;
    }
    Ok(())
}

#[tauri::command]
async fn terminal_open(app: State<'_, App>, id: String, run_as: Option<String>, cols: u16, rows: u16, events: Channel<InvokeResponseBody>) -> Result<u32, String> {
    let device = app.device(&id).map_err(|e| e.message)?;
    let ssh = Arc::clone(&app.ssh);
    let start = blocking(move || ssh.shell(&device, run_as.as_deref())).await.and_then(|start| start).map_err(|e| e.message)?;
    app.terminals.open(start, cols, rows, move |event| {
        let _ = events.send(match event {
            Event::Data(bytes) => InvokeResponseBody::Raw(bytes),
            Event::Closed(code) => InvokeResponseBody::Json(format!("{{\"closed\":{code}}}")),
        });
    })
}

#[tauri::command]
fn terminal_write(app: State<App>, terminal: u32, data: String) -> Result<(), String> {
    app.terminals.write(terminal, data.as_bytes())
}

#[tauri::command]
fn terminal_resize(app: State<App>, terminal: u32, cols: u16, rows: u16) {
    app.terminals.resize(terminal, cols, rows)
}

#[tauri::command]
fn terminal_close(app: State<App>, terminal: u32) {
    app.terminals.close(terminal)
}

/// Runs one file action on a device, off the main thread.
async fn on_device<T: Send + 'static>(
    app: State<'_, App>,
    id: String,
    run_as: Option<String>,
    work: impl FnOnce(&Ssh, &Device) -> Result<T, SshError> + Send + 'static,
) -> Result<T, SshError> {
    let mut device = app.device(&id)?;
    let ssh = Arc::clone(&app.ssh);
    // Any action may open the shared connection again after sleep, so make sure we close it on quit.
    app.connected.lock().unwrap().insert(id.clone(), device.clone());
    device.run_as = run_as.map(|user| RunAs { user, password: app.passwords.lock().unwrap().get(&id).cloned() });
    blocking(move || work(&ssh, &device)).await?
}

#[tauri::command]
async fn list_folder(app: State<'_, App>, id: String, run_as: Option<String>, path: String) -> Result<Folder, SshError> {
    on_device(app, id, run_as, move |ssh, d| ssh.list_folder(d, &path)).await
}

#[tauri::command]
async fn new_file(app: State<'_, App>, id: String, run_as: Option<String>, folder: String, name: String) -> Result<(), SshError> {
    on_device(app, id, run_as, move |ssh, d| ssh.new_file(d, &folder, &name)).await
}

#[tauri::command]
async fn new_folder(app: State<'_, App>, id: String, run_as: Option<String>, folder: String, name: String) -> Result<(), SshError> {
    on_device(app, id, run_as, move |ssh, d| ssh.new_folder(d, &folder, &name)).await
}

#[tauri::command]
async fn move_items(app: State<'_, App>, id: String, run_as: Option<String>, folder: String, to: String, items: Vec<(String, String)>) -> Result<Vec<trash::Failure>, SshError> {
    on_device(app, id, run_as, move |ssh, d| ssh.move_items(d, &folder, &to, &items)).await
}

#[tauri::command]
async fn rename(app: State<'_, App>, id: String, run_as: Option<String>, folder: String, from: String, to: String) -> Result<(), SshError> {
    on_device(app, id, run_as, move |ssh, d| ssh.rename(d, &folder, &from, &to)).await
}

#[tauri::command]
async fn set_mode(app: State<'_, App>, id: String, run_as: Option<String>, path: String, mode: String) -> Result<(), SshError> {
    on_device(app, id, run_as, move |ssh, d| ssh.set_mode(d, &path, &mode)).await
}

#[tauri::command]
async fn read_text(app: State<'_, App>, id: String, run_as: Option<String>, path: String) -> Result<TextFile, SshError> {
    on_device(app, id, run_as, move |ssh, d| ssh.read_text(d, &path)).await
}

#[tauri::command]
async fn write_text(app: State<'_, App>, id: String, run_as: Option<String>, path: String, text: String, version: String, force: bool) -> Result<Saved, SshError> {
    on_device(app, id, run_as, move |ssh, d| ssh.write_text(d, &path, &text, &version, force)).await
}

#[tauri::command]
async fn trash(app: State<'_, App>, id: String, run_as: Option<String>, folder: String, names: Vec<String>) -> Result<TrashResult, SshError> {
    on_device(app, id, run_as, move |ssh, d| ssh.trash(d, &folder, &names)).await
}

#[tauri::command]
async fn delete_forever(app: State<'_, App>, id: String, run_as: Option<String>, folder: String, names: Vec<String>) -> Result<Vec<Failure>, SshError> {
    on_device(app, id, run_as, move |ssh, d| ssh.delete_forever(d, &folder, &names)).await
}

#[tauri::command]
async fn list_trash(app: State<'_, App>, id: String, run_as: Option<String>) -> Result<Vec<TrashItem>, SshError> {
    on_device(app, id, run_as, |ssh, d| ssh.list_trash(d)).await
}

#[tauri::command]
async fn put_back(app: State<'_, App>, id: String, run_as: Option<String>, items: Vec<Trashed>) -> Result<Vec<Failure>, SshError> {
    on_device(app, id, run_as, move |ssh, d| ssh.put_back(d, &items)).await
}

#[tauri::command]
async fn empty_trash(app: State<'_, App>, id: String, run_as: Option<String>, names: Option<Vec<String>>) -> Result<(), SshError> {
    on_device(app, id, run_as, move |ssh, d| ssh.empty_trash(d, names.as_deref())).await
}

/// Runs something that ends only when it is stopped or the connection breaks.
async fn on_and_on(app: State<'_, App>, id: String, run_as: Option<String>, watch: u32, work: impl FnOnce(&Ssh, &Device, &Job) -> Result<(), SshError> + Send + 'static) -> Result<(), SshError> {
    let job = Arc::new(Job::default());
    app.watches.lock().unwrap().insert(watch, Arc::clone(&job));
    let result = on_device(app.clone(), id, run_as, move |ssh, d| work(ssh, d, &job)).await;
    app.watches.lock().unwrap().remove(&watch);
    result
}

#[tauri::command]
async fn watch(app: State<'_, App>, id: String, run_as: Option<String>, watch: u32, seconds: u32, page: String, readings: Channel<String>) -> Result<(), SshError> {
    on_and_on(app, id, run_as, watch, move |ssh, d, job| ssh.watch(d, job, seconds, &page, |text| drop(readings.send(text)))).await
}

#[tauri::command]
async fn stoker_state(app: State<'_, App>, id: String) -> Result<stoker::State, SshError> {
    on_device(app, id, None, |ssh, d| ssh.stoker_state(d)).await
}

#[tauri::command]
async fn store_list(app: State<'_, App>, fresh: bool) -> Result<store::Shown, String> {
    let store = Arc::clone(&app.store);
    blocking(move || store.list(fresh)).await.map_err(|e| e.message)?
}

/// What the device has from the Store.
#[tauri::command]
async fn store_there(app: State<'_, App>, id: String) -> Result<String, SshError> {
    on_device(app, id, None, |ssh, d| ssh.store_text(d)).await
}

#[tauri::command]
async fn store_picture(app: State<'_, App>, name: String, look: String) -> Result<String, SshError> {
    let store = Arc::clone(&app.store);
    blocking(move || store.picture(&name, &look)).await?
}

/// What Flue needs to know before it starts for the first time.
#[derive(serde::Deserialize)]
struct FlueWish {
    http: u16,
    https: u16,
    moves: Vec<serde_json::Value>,
}

/// Counts as an upload, so that stop_upload ends it too.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
async fn store_get(app: State<'_, App>, id: String, run_as: Option<String>, upload: u32, name: String, flue: Option<FlueWish>, steps: Channel<store::Step>) -> Result<(), SshError> {
    let job = Arc::new(Job::default());
    app.uploads.lock().unwrap().insert(upload, Arc::clone(&job));
    let store = Arc::clone(&app.store);
    let result = on_device(app.clone(), id, run_as, move |ssh, d| {
        let finish = |root: &Device, program: &store::Staged| flue.as_ref().map_or(Ok(()), |f| ssh.flue_take(root, program, f.http, f.https, &f.moves));
        store.get(ssh, d, &job, &name, flue.is_some().then_some(&finish), &|step| drop(steps.send(step)))
    })
    .await;
    app.uploads.lock().unwrap().remove(&upload);
    result
}

#[tauri::command]
async fn store_remove(app: State<'_, App>, id: String, run_as: Option<String>, name: String) -> Result<(), SshError> {
    on_device(app, id, run_as, move |ssh, d| ssh.store_remove(d, &name)).await
}

/// Gets the window of an app ready for closed.rs.
#[tauri::command]
async fn app_window(app: State<'_, App>, id: String, name: String, sum: String) -> Result<(), SshError> {
    let store = Arc::clone(&app.store);
    on_device(app, id, None, move |ssh, d| store.open(ssh, d, &name, &sum)).await
}

/// Asks the program of an app from the Store. Gives the line it answers with.
#[tauri::command]
async fn app_ask(app: State<'_, App>, id: String, run_as: Option<String>, asked: program::Asked) -> Result<String, SshError> {
    on_device(app, id, run_as, move |ssh, d| ssh.app_ask(d, &asked)).await
}

/// The same for one that goes on.
#[tauri::command]
async fn app_follow(app: State<'_, App>, id: String, run_as: Option<String>, watch: u32, asked: program::Asked, lines: Channel<String>) -> Result<(), SshError> {
    on_and_on(app, id, run_as, watch, move |ssh, d, job| ssh.app_follow(d, job, &asked, |text| drop(lines.send(text)))).await
}

/// Saves what the program of an app writes, into a folder of this computer. Counts as an upload, so that stop_upload ends it.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
async fn app_save(app: State<'_, App>, id: String, run_as: Option<String>, upload: u32, asked: program::Asked, to: PathBuf, name: String, progress: Channel<u64>) -> Result<PathBuf, SshError> {
    let job = Arc::new(Job::default());
    app.uploads.lock().unwrap().insert(upload, Arc::clone(&job));
    let result = on_device(app.clone(), id, run_as, move |ssh, d| ssh.app_save(d, &job, upload, &asked, &to, &name, |got| drop(progress.send(got)))).await;
    app.uploads.lock().unwrap().remove(&upload);
    result
}

#[tauri::command]
async fn stoker_uninstall(app: State<'_, App>, id: String, run_as: Option<String>, everything: bool) -> Result<(), SshError> {
    on_device(app, id, run_as, move |ssh, d| ssh.stoker_uninstall(d, everything)).await
}

#[tauri::command]
async fn stoker_call(app: State<'_, App>, id: String, run_as: Option<String>, request: serde_json::Value) -> Result<serde_json::Value, SshError> {
    on_device(app, id, run_as, move |ssh, d| ssh.stoker_call(d, &request)).await
}

#[tauri::command]
async fn folder_size(app: State<'_, App>, id: String, run_as: Option<String>, folder: String) -> Result<u64, SshError> {
    on_device(app, id, run_as, move |ssh, d| ssh.folder_size(d, &folder)).await
}

#[tauri::command]
async fn stoker_watch(app: State<'_, App>, id: String, watch: u32, seconds: u32, lists: Channel<serde_json::Value>) -> Result<(), SshError> {
    on_and_on(app, id, None, watch, move |ssh, d, job| ssh.stoker_watch(d, job, seconds, |list| drop(lists.send(list)))).await
}

#[tauri::command]
async fn stoker_logs(app: State<'_, App>, id: String, run_as: Option<String>, watch: u32, name: String, text: Channel<String>) -> Result<(), SshError> {
    on_and_on(app, id, run_as, watch, move |ssh, d, job| ssh.stoker_logs(d, job, &name, |more| drop(text.send(more)))).await
}

#[tauri::command]
async fn flue_state(app: State<'_, App>, id: String) -> Result<flue::State, SshError> {
    on_device(app, id, None, |ssh, d| ssh.flue_state(d)).await
}

#[tauri::command]
async fn flue_uninstall(app: State<'_, App>, id: String, run_as: Option<String>, everything: bool) -> Result<(), SshError> {
    on_device(app, id, run_as, move |ssh, d| ssh.flue_uninstall(d, everything)).await
}

#[tauri::command]
async fn flue_call(app: State<'_, App>, id: String, run_as: Option<String>, args: Vec<String>, input: String) -> Result<String, SshError> {
    on_device(app, id, run_as, move |ssh, d| ssh.flue_call(d, &args, &input)).await
}

/// Counts as an upload, so that stop_upload ends it too.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
async fn flue_publish(app: State<'_, App>, id: String, run_as: Option<String>, upload: u32, paths: Vec<PathBuf>, name: String, fresh: bool, progress: Channel<(u64, u64)>) -> Result<String, SshError> {
    let job = Arc::new(Job::default());
    app.uploads.lock().unwrap().insert(upload, Arc::clone(&job));
    let result = on_device(app.clone(), id, run_as, move |ssh, d| {
        ssh.flue_publish(d, &job, &paths, &name, fresh, |sent, total| drop(progress.send((sent, total))))
    })
    .await;
    app.uploads.lock().unwrap().remove(&upload);
    result
}

#[tauri::command]
async fn flue_folder(app: State<'_, App>, id: String, run_as: Option<String>, path: String) -> Result<String, SshError> {
    on_device(app, id, run_as, move |ssh, d| ssh.flue_folder(d, &path)).await
}

#[tauri::command]
async fn flue_adopt(app: State<'_, App>, id: String, run_as: Option<String>, path: String, copy: bool) -> Result<String, SshError> {
    on_device(app, id, run_as, move |ssh, d| ssh.flue_adopt(d, &path, copy)).await
}

#[tauri::command]
async fn flue_websites(app: State<'_, App>, id: String) -> Result<Vec<flue::Website>, SshError> {
    on_device(app, id, None, |ssh, d| ssh.flue_websites(d)).await
}

#[tauri::command]
async fn look_at_site(paths: Vec<PathBuf>) -> Result<parcel::Pages, SshError> {
    blocking(move || parcel::look_at_site(&paths)).await?
}

#[tauri::command]
async fn flue_watch(app: State<'_, App>, id: String, run_as: Option<String>, watch: u32, seconds: u32, statuses: Channel<serde_json::Value>) -> Result<(), SshError> {
    on_and_on(app, id, run_as, watch, move |ssh, d, job| ssh.flue_watch(d, job, seconds, |status| drop(statuses.send(status)))).await
}

/// `machine` is what `uname -m` says on the device.
#[tauri::command]
async fn look_at_files(paths: Vec<PathBuf>, machine: String) -> Result<Parcel, SshError> {
    blocking(move || parcel::look_at(&paths, &machine)).await?
}

/// Whether this computer trusts the certificate that vouches for the addresses of a device at home.
#[tauri::command]
async fn home_trust(pem: String) -> Result<trust::Trust, SshError> {
    blocking(move || trust::look(&pem)).await?
}

#[tauri::command]
async fn set_home_trust(pem: String, on: bool) -> Result<trust::Trust, SshError> {
    blocking(move || trust::set(&pem, on)).await?
}

/// A text file for Downloads on this computer. An older one with the same name stays, and Finder or the like shows the new one.
#[tauri::command]
async fn save_text(app: tauri::AppHandle, name: String, text: String) -> Result<PathBuf, SshError> {
    let folder = app.path().download_dir().map_err(|e| SshError::other(e.to_string()))?;
    blocking(move || save_new(&folder, &name, &text)).await?.inspect(|file| {
        let _ = system::show_file(file);
    })
}

fn save_new(folder: &std::path::Path, name: &str, text: &str) -> Result<PathBuf, SshError> {
    let plain: String = name.chars().map(|c| if c.is_ascii_alphanumeric() || " .-_".contains(c) { c } else { '-' }).collect();
    let (stem, end) = plain.trim_start_matches('.').rsplit_once('.').map(|(s, e)| (s.to_string(), e.to_string())).unwrap_or((plain.clone(), "txt".into()));
    for n in 1..1000 {
        let file = folder.join(if n == 1 { format!("{stem}.{end}") } else { format!("{stem} {n}.{end}") });
        match fs::File::create_new(&file) {
            Ok(mut f) => return std::io::Write::write_all(&mut f, text.as_bytes()).map(|()| file).map_err(|e| SshError::other(said!("said.couldNotSave", why = e))),
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {}
            Err(e) => return Err(SshError::other(said!("said.couldNotSave", why = e))),
        }
    }
    Err(SshError::other(said!("said.downloadsHoldsTooMany")))
}

/// Where cloudflared sends its owner to sign in. What follows is the key of this one sign-in.
const CLOUDFLARE: &str = "https://dash.cloudflare.com/argotunnel?aud=&callback=https%3A%2F%2Flogin.cloudflareaccess.org%2F";

/// The front page of a device, or a page to sign in on at Tailscale or Cloudflare. A device could make up any other link.
fn may_open(address: &str) -> bool {
    let plain = |s: &str, more: &[u8]| !s.is_empty() && s.bytes().all(|b| b.is_ascii_alphanumeric() || more.contains(&b));
    if let Some(key) = address.strip_prefix(CLOUDFLARE) {
        return plain(key, b"-_%");
    }
    match address.strip_prefix("https://login.tailscale.com/") {
        Some(page) => plain(page, b"/?=&-_."),
        None => address.strip_prefix("http://").or(address.strip_prefix("https://")).is_some_and(|host| plain(host, b".-:[]")),
    }
}

/// Shows a page of a device in the user's browser. Takes nothing but what `may_open` allows.
#[tauri::command]
fn open_web(address: String) -> Result<(), String> {
    if !may_open(&address) {
        return Err(said!("said.appCantOpenAddress").into());
    }
    system::open_page(&address).map_err(|e| e.to_string())
}

/// `folders` says what to choose from. The Mac's window takes both at once.
#[tauri::command]
#[cfg_attr(target_os = "macos", allow(unused_variables))]
async fn choose_files(handle: AppHandle, folders: bool) -> Result<Vec<PathBuf>, SshError> {
    #[cfg(target_os = "macos")]
    {
        let (tell, chosen) = std::sync::mpsc::channel();
        handle.run_on_main_thread(move || drop(tell.send(parcel::choose()))).map_err(|e| SshError::other(e.to_string()))?;
        blocking(move || chosen.recv().unwrap_or_default()).await
    }
    #[cfg(not(target_os = "macos"))]
    blocking(move || parcel::choose(&handle, folders)).await
}

/// A folder on this computer to save something in.
#[tauri::command]
async fn choose_folder(handle: AppHandle, prompt: String) -> Result<Option<PathBuf>, SshError> {
    #[cfg(target_os = "macos")]
    {
        let (tell, chosen) = std::sync::mpsc::channel();
        handle.run_on_main_thread(move || drop(tell.send(parcel::choose_folder(&prompt)))).map_err(|e| SshError::other(e.to_string()))?;
        blocking(move || chosen.recv().unwrap_or_default()).await
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = prompt; // their windows have a button of their own
        blocking(move || parcel::choose_folder(&handle)).await
    }
}

#[tauri::command]
async fn bluetooth(app: State<'_, App>, id: String, run_as: Option<String>) -> Result<String, SshError> {
    on_device(app, id, run_as, |ssh, d| ssh.bluetooth(d)).await
}

#[tauri::command]
async fn search_bluetooth(app: State<'_, App>, id: String, run_as: Option<String>, watch: u32, readings: Channel<String>) -> Result<(), SshError> {
    on_and_on(app, id, run_as, watch, move |ssh, d, job| ssh.search_bluetooth(d, job, |text| drop(readings.send(text)))).await
}

#[tauri::command]
async fn change_bluetooth(app: State<'_, App>, id: String, run_as: Option<String>, what: String, address: String, name: String) -> Result<(), SshError> {
    on_device(app, id, run_as, move |ssh, d| ssh.change_bluetooth(d, &what, &address, &name)).await
}

#[tauri::command]
async fn pair_bluetooth(app: State<'_, App>, id: String, run_as: Option<String>, watch: u32, address: String, steps: Channel<bluetooth::Step>) -> Result<(), SshError> {
    on_and_on(app, id, run_as, watch, move |ssh, d, job| ssh.pair_bluetooth(d, job, &address, |step| drop(steps.send(step)))).await
}

/// Lets other devices see this one, and pair with it.
#[tauri::command]
async fn show_bluetooth(app: State<'_, App>, id: String, run_as: Option<String>, watch: u32, steps: Channel<bluetooth::Step>) -> Result<(), SshError> {
    on_and_on(app, id, run_as, watch, move |ssh, d, job| ssh.show_bluetooth(d, job, |step| drop(steps.send(step)))).await
}

/// Answers a question of a pairing. Only one line, so that nobody can slip in a command of bluetoothctl behind it.
#[tauri::command]
fn tell_watch(app: State<App>, watch: u32, text: String) {
    if let Some(job) = app.watches.lock().unwrap().get(&watch).filter(|_| !text.contains(char::is_control)) {
        job.say(&text);
    }
}

/// Runs one of the small scripts in tools.rs and returns what it prints. `input` is the text for those that take one.
#[tauri::command]
async fn tool(app: State<'_, App>, id: String, run_as: Option<String>, name: String, args: Vec<String>, input: Option<String>) -> Result<String, SshError> {
    on_device(app, id, run_as, move |ssh, d| ssh.tool(d, &name, &args, input.as_deref().unwrap_or_default())).await
}

/// What this computer finds under a name, asked the way every program here asks. Names at home come from the network itself.
#[tauri::command]
async fn find_name(name: String) -> Result<Found, SshError> {
    if name.len() > 253 || !name.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_')) {
        return Err(SshError::other(said!("said.notName")));
    }
    blocking(move || {
        let since = std::time::Instant::now();
        let mut addresses: Vec<String> = (name.as_str(), 0).to_socket_addrs().map(|all| all.filter(|a| a.is_ipv4()).map(|a| a.ip().to_string()).collect()).unwrap_or_default();
        addresses.dedup();
        Found { addresses, millis: since.elapsed().as_millis() as u64 }
    })
    .await
}

#[derive(serde::Serialize)]
struct Found {
    addresses: Vec<String>,
    millis: u64,
}

/// The keys of this Mac. With `make` it first gets one.
#[tauri::command]
async fn mac_keys(app: State<'_, App>, id: String, make: bool) -> Result<keys::MacKeys, SshError> {
    on_device(app, id, None, move |ssh, d| {
        if make {
            ssh.make_key(d)?;
        }
        ssh.mac_keys(d)
    })
    .await
}

/// The same for one that goes on until `stop_watch`.
#[tauri::command]
async fn watch_tool(app: State<'_, App>, id: String, run_as: Option<String>, watch: u32, name: String, args: Vec<String>, text: Channel<String>) -> Result<(), SshError> {
    on_and_on(app, id, run_as, watch, move |ssh, d, job| ssh.watch_tool(d, job, &name, &args, |more| drop(text.send(more)))).await
}

#[tauri::command]
fn stop_watch(app: State<App>, watch: u32) {
    if let Some(job) = app.watches.lock().unwrap().get(&watch) {
        job.stop();
    }
}

#[tauri::command]
async fn process_details(app: State<'_, App>, id: String, run_as: Option<String>, process: String) -> Result<String, SshError> {
    on_device(app, id, run_as, move |ssh, d| ssh.process_details(d, &process)).await
}

#[tauri::command]
async fn process_log(app: State<'_, App>, id: String, run_as: Option<String>, kind: String, name: String) -> Result<String, SshError> {
    on_device(app, id, run_as, move |ssh, d| ssh.process_log(d, &kind, &name)).await
}

#[tauri::command]
async fn end_processes(app: State<'_, App>, id: String, run_as: Option<String>, processes: Vec<String>, force: bool) -> Result<Ended, SshError> {
    on_device(app, id, run_as, move |ssh, d| ssh.end_processes(d, &processes, force)).await
}

#[tauri::command]
async fn wifi(app: State<'_, App>, id: String, run_as: Option<String>, scan: bool) -> Result<String, SshError> {
    on_device(app, id, run_as, move |ssh, d| ssh.wifi(d, scan)).await
}

#[tauri::command]
async fn save_wifi(app: State<'_, App>, id: String, run_as: Option<String>, network: NewNetwork) -> Result<String, SshError> {
    on_device(app, id, run_as, move |ssh, d| ssh.save_wifi(d, &network)).await
}

#[tauri::command]
async fn wifi_details(app: State<'_, App>, id: String, uuid: String) -> Result<String, SshError> {
    on_device(app, id, None, move |ssh, d| ssh.wifi_details(d, &uuid)).await
}

#[tauri::command]
async fn wifi_password(app: State<'_, App>, id: String, run_as: Option<String>, uuid: String) -> Result<String, SshError> {
    on_device(app, id, run_as, move |ssh, d| ssh.wifi_password(d, &uuid)).await
}

#[tauri::command]
async fn edit_wifi(app: State<'_, App>, id: String, run_as: Option<String>, uuid: String, edit: WifiEdit, copy: bool) -> Result<String, SshError> {
    on_device(app, id, run_as, move |ssh, d| ssh.edit_wifi(d, &uuid, &edit, copy)).await
}

#[tauri::command]
async fn set_wifi_password(app: State<'_, App>, id: String, run_as: Option<String>, uuid: String, password: String) -> Result<(), SshError> {
    on_device(app, id, run_as, move |ssh, d| ssh.set_wifi_password(d, &uuid, &password)).await
}

#[tauri::command]
async fn change_wifi(app: State<'_, App>, id: String, run_as: Option<String>, what: String, uuid: String) -> Result<(), SshError> {
    on_device(app, id, run_as, move |ssh, d| ssh.change_wifi(d, &what, &uuid)).await
}

#[tauri::command]
async fn join_wifi(app: State<'_, App>, id: String, run_as: Option<String>, uuid: String, stay: bool) -> Result<JoinEnd, SshError> {
    on_device(app, id, run_as, move |ssh, d| ssh.join_wifi(d, &uuid, stay)).await
}

#[tauri::command]
async fn users(app: State<'_, App>, id: String) -> Result<String, SshError> {
    on_device(app, id, None, |ssh, d| ssh.users(d)).await
}

#[tauri::command]
async fn add_user(app: State<'_, App>, id: String, run_as: Option<String>, name: String, about: String, password: String, admin: bool) -> Result<(), SshError> {
    on_device(app, id, run_as, move |ssh, d| ssh.add_user(d, &name, &about, &password, admin)).await
}

#[tauri::command]
async fn set_user_password(app: State<'_, App>, id: String, run_as: Option<String>, name: String, password: String) -> Result<(), SshError> {
    on_device(app, id, run_as, move |ssh, d| ssh.set_user_password(d, &name, &password)).await
}

#[tauri::command]
async fn set_admin(app: State<'_, App>, id: String, run_as: Option<String>, name: String, admin: bool) -> Result<(), SshError> {
    on_device(app, id, run_as, move |ssh, d| ssh.set_admin(d, &name, admin)).await
}

#[tauri::command]
async fn delete_user(app: State<'_, App>, id: String, run_as: Option<String>, name: String, with_files: bool, end_programs: bool) -> Result<(), SshError> {
    on_device(app, id, run_as, move |ssh, d| ssh.delete_user(d, &name, with_files, end_programs)).await
}

#[tauri::command]
async fn time_facts(app: State<'_, App>, id: String, all: bool) -> Result<String, SshError> {
    on_device(app, id, None, move |ssh, d| ssh.time_facts(d, all)).await
}

#[tauri::command]
async fn set_time_zone(app: State<'_, App>, id: String, run_as: Option<String>, zone: String) -> Result<(), SshError> {
    on_device(app, id, run_as, move |ssh, d| ssh.set_time_zone(d, &zone)).await
}

#[tauri::command]
async fn set_auto_time(app: State<'_, App>, id: String, run_as: Option<String>, on: bool) -> Result<(), SshError> {
    on_device(app, id, run_as, move |ssh, d| ssh.set_auto_time(d, on)).await
}

#[tauri::command]
async fn set_clock(app: State<'_, App>, id: String, run_as: Option<String>, to: Option<String>) -> Result<(), SshError> {
    on_device(app, id, run_as, move |ssh, d| ssh.set_clock(d, to.as_deref())).await
}

/// Restarts the device or turns it off. Returns the number of its present start.
#[tauri::command]
async fn power(app: State<'_, App>, id: String, run_as: Option<String>, off: bool) -> Result<String, SshError> {
    on_device(app, id, run_as, move |ssh, d| ssh.power(d, off)).await
}

/// `count` also asks how many visitors the firewall sent away.
#[tauri::command]
async fn firewall(app: State<'_, App>, id: String, count: bool) -> Result<firewall::Firewall, SshError> {
    on_device(app, id, None, move |ssh, d| ssh.firewall(d, count)).await
}

/// Ends once this Mac has reached the device under the new rules, or once the old ones are back.
#[tauri::command]
async fn set_firewall(app: State<'_, App>, id: String, run_as: Option<String>, rules: firewall::Rules) -> Result<(), SshError> {
    on_device(app, id, run_as, move |ssh, d| ssh.set_firewall(d, rules)).await
}

#[tauri::command]
async fn speed(app: State<'_, App>, id: String) -> Result<Option<speed::Speed>, SshError> {
    on_device(app, id, None, |ssh, d| ssh.speed(d)).await
}

#[tauri::command]
async fn try_speed(app: State<'_, App>, id: String, run_as: Option<String>, percent: u32) -> Result<String, SshError> {
    on_device(app, id, run_as, move |ssh, d| ssh.try_speed(d, percent)).await
}

#[tauri::command]
async fn test_speed(app: State<'_, App>, id: String, run_as: Option<String>) -> Result<speed::Tested, SshError> {
    on_device(app, id, run_as, |ssh, d| ssh.test_speed(d)).await
}

/// Ends a trial: "keep" for every start from now on, "drop" to forget it. "normal" also undoes what was kept.
#[tauri::command]
async fn settle_speed(app: State<'_, App>, id: String, run_as: Option<String>, how: String) -> Result<(), SshError> {
    on_device(app, id, run_as, move |ssh, d| match how.as_str() {
        "keep" => ssh.keep_speed(d),
        "drop" => ssh.drop_trial(d),
        "normal" => ssh.normal_speed(d),
        _ => Err(SshError::other(said!("said.appDoesNotKnow2"))),
    }).await
}

#[tauri::command]
async fn came_back(app: State<'_, App>, id: String, before: String) -> Result<bool, SshError> {
    on_device(app, id, None, move |ssh, d| ssh.came_back(d, &before)).await
}

/// What fills the disk that is mounted at `path`.
#[tauri::command]
async fn space(app: State<'_, App>, id: String, run_as: Option<String>, path: String) -> Result<String, SshError> {
    on_device(app, id, run_as, move |ssh, d| ssh.space(d, &path)).await
}

/// Checks the password with the device's sudo and, if it is right, keeps it in memory until you disconnect or quit.
#[tauri::command]
async fn give_password(app: State<'_, App>, id: String, run_as: String, password: String) -> Result<(), SshError> {
    if password.contains(['\n', '\0']) {
        return Err(SshError::other(said!("said.passwordCantContainLine")));
    }
    let mut device = app.device(&id)?;
    device.run_as = Some(RunAs { user: run_as, password: Some(password.clone()) });
    let ssh = Arc::clone(&app.ssh);
    blocking(move || ssh.script(&device, "\ntrue", &[], b"")).await??;
    app.passwords.lock().unwrap().insert(id, password);
    Ok(())
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct UploadRequest {
    upload: u32,
    paths: Vec<PathBuf>,
    folder: String,
    create: bool,
    replace: bool,
}

#[tauri::command]
async fn upload(app: State<'_, App>, id: String, run_as: Option<String>, request: UploadRequest, progress: Channel<(u64, u64)>) -> Result<Vec<String>, SshError> {
    let job = Arc::new(Job::default());
    let UploadRequest { upload, paths, folder, create, replace } = request;
    app.uploads.lock().unwrap().insert(upload, Arc::clone(&job));
    let result = on_device(app.clone(), id, run_as, move |ssh, d| {
        ssh.upload(d, &job, &paths, &folder, create, replace, |sent, total| drop(progress.send((sent, total))))
    })
    .await;
    app.uploads.lock().unwrap().remove(&upload);
    result
}

/// A copy counts as an upload, so that stop_upload ends it too.
#[tauri::command]
async fn copy_items(app: State<'_, App>, id: String, run_as: Option<String>, request: copying::CopyRequest, progress: Channel<(u64, u64)>) -> Result<Vec<trash::Failure>, SshError> {
    let job = Arc::new(Job::default());
    let copy = request.copy;
    app.uploads.lock().unwrap().insert(copy, Arc::clone(&job));
    let result = on_device(app.clone(), id, run_as, move |ssh, d| ssh.copy_items(d, &job, &request, |done, total| drop(progress.send((done, total))))).await;
    app.uploads.lock().unwrap().remove(&copy);
    result
}

#[tauri::command]
async fn peek(app: State<'_, App>, id: String, run_as: Option<String>, path: String, most: u32, whole: bool) -> Result<tauri::ipc::Response, SshError> {
    on_device(app, id, run_as, move |ssh, d| ssh.peek(d, &path, most, whole)).await.map(tauri::ipc::Response::new)
}

/// So does a download.
#[tauri::command]
async fn download(app: State<'_, App>, id: String, run_as: Option<String>, request: download::DownloadRequest, progress: Channel<(u64, u64)>) -> Result<download::Downloaded, SshError> {
    let job = Arc::new(Job::default());
    let number = request.download;
    app.uploads.lock().unwrap().insert(number, Arc::clone(&job));
    let result = on_device(app.clone(), id, run_as, move |ssh, d| ssh.download(d, &job, &request, |done, total| drop(progress.send((done, total))))).await;
    app.uploads.lock().unwrap().remove(&number);
    result
}

/// What the page about backups shows.
#[derive(serde::Serialize)]
struct Backups {
    plan: backup::Plan,
    /// The folder on this computer that holds them.
    place: PathBuf,
    runs: Vec<backup::Run>,
    size: u64,
    /// The folder you chose is not there, maybe because its disk is not plugged in.
    gone: bool,
}

fn read_plans(app: &App) -> Result<HashMap<String, backup::Plan>, SshError> {
    match fs::read(app.data.join("backups.json")) {
        Ok(text) => serde_json::from_slice(&text).map_err(|e| SshError::other(said!("said.cantReadSettingsBackups", why = e))),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(HashMap::new()),
        Err(e) => Err(SshError::other(said!("said.cantReadSettingsBackups", why = e))),
    }
}

fn vault(app: &App, id: &str) -> Result<(backup::Plan, backup::Vault), SshError> {
    let plan = read_plans(app)?.remove(id).unwrap_or_default();
    let vault = backup::Vault::new(&plan, &app.data, id);
    Ok((plan, vault))
}

#[tauri::command]
async fn backups(app: State<'_, App>, id: String) -> Result<Backups, SshError> {
    let (plan, vault) = vault(&app, &id)?;
    let gone = plan.to.as_ref().is_some_and(|to| !to.is_dir());
    blocking(move || Ok(Backups { runs: vault.runs()?, size: vault.size(), place: vault.0, plan, gone })).await?
}

#[tauri::command]
fn set_backup_plan(app: State<App>, id: String, plan: backup::Plan) -> Result<(), SshError> {
    let mut all = read_plans(&app)?;
    all.insert(id, plan);
    let text = serde_json::to_vec_pretty(&all).map_err(|e| SshError::other(e.to_string()))?;
    private_write(&app.data.join("backups.json"), &text).map_err(|e| SshError::other(said!("said.cantSaveSettingsBackups", why = e)))
}

/// `upload` is the number under which stop_upload ends it.
#[tauri::command]
async fn back_up(app: State<'_, App>, id: String, run_as: Option<String>, upload: u32, progress: Channel<(u64, u64)>) -> Result<backup::Run, SshError> {
    let (plan, vault) = vault(&app, &id)?;
    if plan.to.as_ref().is_some_and(|to| !to.is_dir()) {
        return Err(SshError::new(ErrorKind::Missing, said!("said.folderForBackupsNot")));
    }
    let job = Arc::new(Job::default());
    app.uploads.lock().unwrap().insert(upload, Arc::clone(&job));
    let result = on_device(app.clone(), id, run_as, move |ssh, d| ssh.back_up(d, &job, &vault, &plan, |done, total| drop(progress.send((done, total))))).await;
    app.uploads.lock().unwrap().remove(&upload);
    result
}

#[tauri::command]
async fn backup_folder(app: State<'_, App>, id: String, at: u64, path: String) -> Result<Vec<backup::Shown>, SshError> {
    let (_, vault) = vault(&app, &id)?;
    blocking(move || vault.folder(at, &path)).await?
}

#[tauri::command]
async fn save_from_backup(app: State<'_, App>, id: String, at: u64, paths: Vec<String>, to: PathBuf) -> Result<download::Downloaded, SshError> {
    let (_, vault) = vault(&app, &id)?;
    blocking(move || vault.save_here(at, &paths, &to)).await?
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
async fn put_back_from_backup(app: State<'_, App>, id: String, run_as: Option<String>, at: u64, path: String, upload: u32, progress: Channel<(u64, u64)>) -> Result<Option<String>, SshError> {
    let (_, vault) = vault(&app, &id)?;
    let job = Arc::new(Job::default());
    app.uploads.lock().unwrap().insert(upload, Arc::clone(&job));
    let result = on_device(app.clone(), id, run_as, move |ssh, d| ssh.put_back_from(d, &job, &vault, at, &path, |done, total| drop(progress.send((done, total))))).await;
    app.uploads.lock().unwrap().remove(&upload);
    result
}

#[tauri::command]
async fn delete_backup(app: State<'_, App>, id: String, at: u64) -> Result<(), SshError> {
    let (_, vault) = vault(&app, &id)?;
    blocking(move || vault.delete(at)).await?
}

/// Shows files on this computer in the Finder or the like.
#[tauri::command]
fn show_in_finder(paths: Vec<PathBuf>) {
    let paths: Vec<PathBuf> = paths.into_iter().filter(|p| p.is_absolute()).collect();
    let _ = system::show_files(&paths);
}

/// macOS wants a file that was dragged out. The page puts it in its line, fetches it and then calls `dragged_out`.
#[cfg(target_os = "macos")]
#[derive(Clone, serde::Serialize)]
struct Wanted {
    key: u32,
    drag: u32,
    number: usize,
    path: PathBuf,
}

/// Only the Mac can be promised a file that is not here yet.
#[cfg(not(target_os = "macos"))]
#[tauri::command]
fn drag_out() -> bool {
    false
}

/// Goes on with a drag of the page outside the window. False if there is nothing to go on with.
#[cfg(target_os = "macos")]
#[tauri::command]
async fn drag_out(webview: tauri::WebviewWindow, drag: u32, items: Vec<dragging::Item>) -> bool {
    let handle = webview.app_handle().clone();
    let (tell, began) = std::sync::mpsc::channel();
    let asked = webview.with_webview(move |view| {
        let ended = handle.clone();
        let fetch: dragging::Fetch = Arc::new(move |number, path| {
            use std::sync::atomic::AtomicU32;
            static KEYS: AtomicU32 = AtomicU32::new(1);
            let key = KEYS.fetch_add(1, Ordering::Relaxed);
            let (tell, done) = std::sync::mpsc::channel();
            let app = handle.state::<App>();
            app.wanted.lock().unwrap().insert(key, tell);
            handle.emit("wanted", Wanted { key, drag, number, path }).map_err(|e| e.to_string())?;
            done.recv().map_err(|_| said!("said.piRemoteStartedAgain").to_string())?.map_or(Ok(()), Err)
        });
        // SAFETY: this is the web view of the window, and it is a view of macOS.
        let view = unsafe { objc2::rc::Retained::retain(view.inner().cast::<objc2_app_kit::NSView>()) };
        let _ = tell.send(view.is_some_and(|v| dragging::start(v, &items, fetch, Box::new(move || drop(ended.emit("drag-over", ()))))));
    });
    asked.is_ok() && blocking(move || began.recv().unwrap_or(false)).await.unwrap_or(false)
}

/// The file with this key is where macOS wanted it, or the error says why not.
#[tauri::command]
fn dragged_out(app: State<App>, key: u32, error: Option<String>) {
    if let Some(waiting) = app.wanted.lock().unwrap().remove(&key) {
        let _ = waiting.send(error);
    }
}

#[tauri::command]
fn stop_upload(app: State<App>, upload: u32) {
    let job = app.uploads.lock().unwrap().get(&upload).cloned();
    if let Some(job) = job {
        job.stop();
    }
}

/// Called when the screen side starts. After a reload its old shells and uploads have nobody watching them.
#[tauri::command]
fn screen_started(app: State<App>) {
    app.terminals.close_all();
    app.wanted.lock().unwrap().clear();
    app.uploads.lock().unwrap().values().for_each(|job| job.stop());
    app.watches.lock().unwrap().values().for_each(|job| job.stop());
    app.unsaved.store(false, Ordering::Relaxed);
}

/// "light" or "dark". Anything else follows the Mac.
fn theme(look: &str) -> Option<Theme> {
    match look {
        "light" => Some(Theme::Light),
        "dark" => Some(Theme::Dark),
        _ => None,
    }
}

fn saved_look(data: &Path) -> String {
    fs::read_to_string(data.join("look")).unwrap_or_default()
}

#[tauri::command]
fn look(app: State<App>) -> String {
    saved_look(&app.data)
}

/// Changes the whole app, with its title bar and menus. The screen side sees it as if the Mac had changed.
#[tauri::command]
fn set_look(handle: AppHandle, app: State<App>, look: String) -> Result<(), String> {
    handle.set_theme(theme(&look));
    private_write(&app.data.join("look"), look.as_bytes()).map_err(|e| said!("said.cantKeepChoice", why = e))
}

/// Keeps the user's own background picture. The screen side has already made it a JPEG of a sensible size.
#[tauri::command]
fn save_wallpaper(app: State<App>, request: tauri::ipc::Request) -> Result<(), String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else { return Err(said!("said.notPicture").into()) };
    if !bytes.starts_with(&[0xff, 0xd8, 0xff]) || bytes.len() > 30_000_000 {
        return Err(said!("said.notPictureAppCan").into());
    }
    private_write(&app.data.join("wallpaper.jpg"), bytes).map_err(|e| said!("said.cantKeepPicture", why = e))
}

#[tauri::command]
fn load_wallpaper(app: State<App>) -> Result<tauri::ipc::Response, String> {
    fs::read(app.data.join("wallpaper.jpg")).map(tauri::ipc::Response::new).map_err(|e| e.to_string())
}

#[tauri::command]
fn set_unsaved(app: State<App>, unsaved: bool) {
    app.unsaved.store(unsaved, Ordering::Relaxed);
}

#[tauri::command]
fn quit(handle: AppHandle) {
    handle.exit(0);
}

/// Quits, unless there is unsaved text. Then the screen side asks first.
fn quit_or_ask(handle: &AppHandle) {
    if handle.state::<App>().unsaved.load(Ordering::Relaxed) {
        let _ = handle.emit("menu", "quit");
    } else {
        handle.exit(0);
    }
}

/// For measuring only: `PI_REMOTE_OPEN=<device name>` opens that device at start and prints the timings.
#[tauri::command]
fn auto_open() -> Option<String> {
    std::env::var("PI_REMOTE_OPEN").ok()
}

#[tauri::command]
fn report(line: String) {
    if std::env::var_os("PI_REMOTE_OPEN").is_some() {
        println!("[pi-remote] {line}");
    }
}

/// The Mac's own menu bar. The default one gives Cmd-W to the whole app, here it closes a desktop window.
/// Linux and Windows get none: its shortcuts would take keys such as Ctrl-R and Ctrl-W from the terminal. src/shortcuts.ts
/// looks after them there. The words come from the screen side as soon as it runs, see src/menubar.ts.
#[cfg(target_os = "macos")]
fn menu(app: &AppHandle, words: &HashMap<String, String>) -> tauri::Result<tauri::menu::Menu<tauri::Wry>> {
    let word = |name: &str| words.get(name).cloned().unwrap_or_default();
    let item = |id: &str, keys: &str| MenuItem::with_id(app, id, word(id), true, Some(keys));
    MenuBuilder::new(app)
        .items(&[
            &SubmenuBuilder::new(app, "Pi Remote")
                .about_with_text(word("about"), Some(AboutMetadata::default()))
                .text("update", word("update"))
                .separator()
                .hide_with_text(word("hide"))
                .hide_others_with_text(word("hideOthers"))
                .show_all_with_text(word("showAll"))
                .separator()
                .item(&item("quit", "CmdOrCtrl+Q")?)
                .build()?,
            &SubmenuBuilder::new(app, word("device"))
                .item(&item("terminal", "CmdOrCtrl+N")?)
                .item(&item("tab", "CmdOrCtrl+T")?)
                .item(&item("refresh", "CmdOrCtrl+R")?)
                .item(&item("save", "CmdOrCtrl+S")?)
                .separator()
                .item(&item("close", "CmdOrCtrl+W")?)
                .build()?,
            &SubmenuBuilder::new(app, word("edit"))
                .undo_with_text(word("undo"))
                .redo_with_text(word("redo"))
                .separator()
                .cut_with_text(word("cut"))
                .copy_with_text(word("copy"))
                .paste_with_text(word("paste"))
                .select_all_with_text(word("selectAll"))
                .build()?,
            &SubmenuBuilder::new(app, word("window")).minimize_with_text(word("minimize")).fullscreen_with_text(word("fullscreen")).build()?,
        ])
        .build()
}

/// Until the screen side runs: only the app's own menu, which the Mac shows by the name of the app.
#[cfg(target_os = "macos")]
fn first_menu(app: &AppHandle) -> tauri::Result<tauri::menu::Menu<tauri::Wry>> {
    MenuBuilder::new(app).item(&SubmenuBuilder::new(app, "Pi Remote").build()?).build()
}

#[tauri::command]
fn name_menu(handle: AppHandle, words: HashMap<String, String>) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    return menu(&handle, &words).and_then(|menu| handle.set_menu(menu)).map(drop).map_err(|e| e.to_string());
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (handle, words);
        Ok(())
    }
}

/// While developing, `PI_REMOTE_STORE` and `PI_REMOTE_STORE_KEY` name another Store, such as one on this computer.
fn store(data: &Path) -> Store {
    let other = |name: &str, usual: &str| std::env::var(name).ok().filter(|_| cfg!(debug_assertions)).unwrap_or_else(|| usual.into());
    Store::new(data.join("store"), &other("PI_REMOTE_STORE", store::ADDRESS), &other("PI_REMOTE_STORE_KEY", store::KEY), Box::new(web::Net::new()))
}

pub fn run() {
    let builder = tauri::Builder::default();
    // macOS may end the process that draws the page, for example to free memory. Without this, the window stays empty.
    // The page opens the device and windows again that were open before.
    #[cfg(target_os = "macos")]
    let builder = builder.menu(first_menu).on_web_content_process_terminate(|page| drop(page.reload()));
    #[cfg(not(target_os = "macos"))]
    let builder = builder.plugin(tauri_plugin_dialog::init());
    let mut context = tauri::generate_context!();
    closed::prepare(&mut context);
    builder
        .plugin(closed::plugin())
        .register_uri_scheme_protocol(closed::SCHEME, |context, request| {
            let store = Arc::clone(&context.app_handle().state::<App>().store);
            closed::answer(request.uri().path(), |path| store.window_file(path))
        })
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(update::Found::default())
        .on_menu_event(|app, event| {
            match event.id().as_ref() {
                "quit" => quit_or_ask(app),
                item => drop(app.emit("menu", item)),
            }
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                quit_or_ask(window.app_handle());
            }
        })
        .setup(|tauri_app| {
            let paths = tauri_app.path();
            let ssh_dir = paths.home_dir()?.join(".ssh");
            let test_config = std::env::var_os("PI_REMOTE_SSH_CONFIG").map(PathBuf::from);
            let (data, service) = match std::env::var_os("PI_REMOTE_DATA").map(PathBuf::from) {
                Some(dir) => (dir.clone(), format!("Pi Remote ({})", dir.display())),
                None => (paths.app_data_dir()?, "Pi Remote".into()),
            };
            let sockets = paths.cache_dir()?.join("pi-remote/s");
            tauri_app.set_theme(theme(&saved_look(&data)));
            tauri_app.manage(App {
                ssh_config: test_config.clone().unwrap_or_else(|| ssh_dir.join("config")),
                ssh: Arc::new(Ssh::new(test_config, sockets)?),
                ssh_dir,
                store: Arc::new(store(&data)),
                data,
                offered_keys: Mutex::default(),
                connected: Mutex::default(),
                terminals: Terminals::default(),
                uploads: Mutex::default(),
                wanted: Mutex::default(),
                watches: Mutex::default(),
                passwords: Mutex::default(),
                keychain: Keychain::new(service),
                remember: Mutex::default(),
                stale: Mutex::default(),
                unsaved: AtomicBool::new(false),
            });
            tauri_app.get_webview_window("main").iter().for_each(closed::shut);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            list_devices, add_device, device_settings, saved_password, edit_device, remove_device, saved_snapshot, read_device, sign_in_with, scan_host_key,
            trust_host_key, disconnect, terminal_open, terminal_write, terminal_resize, terminal_close,
            auto_open, report, list_folder, new_file, new_folder, rename, move_items, copy_items, peek, set_mode, read_text, write_text,
            set_unsaved, quit, trash, delete_forever, list_trash, put_back, empty_trash, upload, stop_upload,
            bluetooth, search_bluetooth, change_bluetooth, pair_bluetooth, show_bluetooth, tell_watch, watch, stop_watch, process_details, process_log, end_processes, wifi, wifi_details, wifi_password, edit_wifi, save_wifi, set_wifi_password, change_wifi, join_wifi,
            users, add_user, set_user_password, set_admin, delete_user, time_facts, set_time_zone, set_auto_time, set_clock, power, came_back, firewall, set_firewall, tool, watch_tool, find_name, mac_keys, save_text, home_trust, set_home_trust, speed, try_speed, test_speed, settle_speed, space, give_password, screen_started, save_wallpaper, load_wallpaper,
            look, set_look, name_menu, store_list, store_there, store_picture, store_get, store_remove, app_window, app_ask, app_follow, app_save, stoker_state, stoker_uninstall, stoker_call, stoker_watch, stoker_logs, flue_state, flue_uninstall, flue_call, flue_watch, flue_publish, flue_folder, flue_adopt, flue_websites, look_at_site, folder_size, open_web, look_at_files, choose_files, choose_folder, download, show_in_finder, drag_out, dragged_out, backups, set_backup_plan, back_up, backup_folder, save_from_backup, put_back_from_backup, delete_backup,
            update::app_version, update::look_for_update, update::install_update, update::restart_app
        ])
        .build(context)
        .expect("the app could not start")
        .run(|handle, event| {
            if let RunEvent::Exit = event {
                leave(handle);
            }
        });
}

/// Ends what still runs on the devices, before the app itself ends.
fn leave(handle: &AppHandle) {
    let app = handle.state::<App>();
    app.uploads.lock().unwrap().values().for_each(|job| job.stop());
    app.watches.lock().unwrap().values().for_each(|job| job.stop());
    let open: Vec<Device> = app.connected.lock().unwrap().drain().map(|(_, d)| d).collect();
    open.iter().for_each(|d| app.ssh.disconnect(d));
    app.ssh.logins.close();
}

#[cfg(test)]
mod tests {
    #[test]
    fn opens_only_front_pages() {
        for good in ["http://pi.local:3000", "http://[fe80::1]:80", "https://pi.tail1.ts.net:8443", "https://login.tailscale.com/f/serve?node=n1_a", "https://dash.cloudflare.com",
            "https://dash.cloudflare.com/argotunnel?aud=&callback=https%3A%2F%2Flogin.cloudflareaccess.org%2FrxQ_a-B%3D"] {
            assert!(super::may_open(good), "{good}");
        }
        for bad in ["", "http://", "file:///etc/passwd", "https://pi.local/x?y=1", "https://login.tailscale.com/a b", "https://login.tailscale.com.evil.org/f", "https://dash.cloudflare.com/profile/api-tokens",
            "https://dash.cloudflare.com/argotunnel?aud=&callback=https%3A%2F%2Fevil.org%2Fa", "https://dash.cloudflare.com/argotunnel?aud=&callback=https%3A%2F%2Flogin.cloudflareaccess.org%2Fa&b=c"] {
            assert!(!super::may_open(bad), "{bad}");
        }
    }
}
