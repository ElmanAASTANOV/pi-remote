//! Pi Remote for Android phones. The desktop app next door stays as it is: this one reads the files that both need from
//! there. Most of them compile unchanged, since `ssh.rs` here offers what the one there does.

/// Its macro names the sentences in all files below, so it comes first.
#[macro_use]
#[path = "../../src-tauri/src/said.rs"]
pub mod said;

/// A file of the desktop app, as it is.
macro_rules! shared {
    ($($name:ident = $file:literal,)*) => { $(#[path = $file] pub mod $name;)* };
}
shared! {
    backup = "../../src-tauri/src/backup.rs",
    bluetooth = "../../src-tauri/src/bluetooth.rs",
    clock = "../../src-tauri/src/clock.rs",
    closed = "../../src-tauri/src/closed.rs",
    copying = "../../src-tauri/src/copying.rs",
    devices = "../../src-tauri/src/devices.rs",
    download = "../../src-tauri/src/download.rs",
    files = "../../src-tauri/src/files.rs",
    find = "../../src-tauri/src/find.rs",
    firewall = "../../src-tauri/src/firewall.rs",
    flue = "../../src-tauri/src/flue.rs",
    link = "../../src-tauri/src/link.rs",
    monitor = "../../src-tauri/src/monitor.rs",
    moving = "../../src-tauri/src/moving.rs",
    own = "../../src-tauri/src/own.rs",
    power = "../../src-tauri/src/power.rs",
    process = "../../src-tauri/src/process.rs",
    program = "../../src-tauri/src/program.rs",
    seats = "../../src-tauri/src/seats.rs",
    speed = "../../src-tauri/src/speed.rs",
    stoker = "../../src-tauri/src/stoker.rs",
    store = "../../src-tauri/src/store.rs",
    terminal = "../../src-tauri/src/shells.rs",
    tools = "../../src-tauri/src/tools.rs",
    trash = "../../src-tauri/src/trash.rs",
    upload = "../../src-tauri/src/upload.rs",
    users = "../../src-tauri/src/users.rs",
    wifi = "../../src-tauri/src/wifi.rs",
}

/// A file of the desktop app with a few lines changed by build.rs, which says which and why.
macro_rules! adapted {
    ($($name:ident,)*) => { $(pub mod $name { include!(concat!(env!("OUT_DIR"), "/", stringify!($name), ".rs")); })* };
}
adapted! { pack, parcel, unpack, }

pub mod command;
pub mod commands;
pub mod glance;
pub mod keychain;
pub mod keys;
pub mod login;
pub mod phone;
pub mod ssh;
pub mod system;
pub mod update;

use std::fs;
use std::io::Write;
use std::path::Path;
use tauri::Manager;

/// Writes a file only this app can read, and never leaves a half-written one.
pub fn private_write(file: &Path, bytes: &[u8]) -> std::io::Result<()> {
    if let Some(dir) = file.parent() {
        system::private_folder(dir)?;
    }
    let part = file.with_extension("part");
    let _ = fs::remove_file(&part);
    system::private_file().write(true).create_new(true).open(&part)?.write_all(bytes)?;
    fs::rename(part, file)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(phone::plugin())
        .plugin(closed::plugin())
        .register_uri_scheme_protocol(closed::SCHEME, |context, request| {
            let store = std::sync::Arc::clone(&context.app_handle().state::<commands::App>().store);
            closed::answer(request.uri().path(), |path| store.window_file(path))
        })
        .setup(|app| {
            let phone = app.state::<phone::Phone>().inner().clone();
            app.manage(commands::App::new(app.path().app_data_dir()?, app.path().app_cache_dir()?, phone)?);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::list_devices, commands::add_device, commands::device_settings, commands::saved_password, commands::edit_device,
            commands::remove_device, commands::saved_snapshot, commands::read_device, commands::sign_in_with, commands::scan_host_key,
            commands::trust_host_key, commands::disconnect, commands::terminal_open, commands::terminal_write, commands::terminal_resize,
            commands::terminal_close, commands::list_folder, commands::new_file, commands::new_folder, commands::move_items, commands::rename,
            commands::set_mode, commands::read_text, commands::write_text, commands::trash, commands::delete_forever, commands::list_trash,
            commands::put_back, commands::empty_trash, commands::watch, commands::glance, commands::stoker_state, commands::stoker_uninstall,
            commands::store_list, commands::store_there, commands::store_picture, commands::store_get, commands::store_remove, commands::app_window, commands::app_ask, commands::app_follow, commands::app_save,
            commands::stoker_call, commands::folder_size, commands::stoker_watch, commands::stoker_logs, commands::look_at_files,
            commands::flue_state, commands::flue_uninstall, commands::flue_call, commands::flue_watch,
            commands::flue_publish, commands::flue_folder, commands::flue_adopt, commands::flue_websites, commands::look_at_site,
            commands::bluetooth, commands::search_bluetooth, commands::change_bluetooth, commands::pair_bluetooth, commands::show_bluetooth,
            commands::tell_watch, commands::tool, commands::find_name, commands::stop_marks, commands::mac_keys, commands::watch_tool, commands::stop_watch, commands::process_details,
            commands::process_log, commands::end_processes, commands::wifi, commands::save_wifi, commands::wifi_details, commands::wifi_password,
            commands::edit_wifi, commands::set_wifi_password, commands::change_wifi, commands::join_wifi, commands::users, commands::add_user,
            commands::set_user_password, commands::set_admin, commands::delete_user, commands::time_facts, commands::set_time_zone,
            commands::set_auto_time, commands::set_clock, commands::power, commands::firewall, commands::set_firewall, commands::speed,
            commands::try_speed, commands::test_speed, commands::settle_speed, commands::came_back, commands::space, commands::give_password,
            commands::upload, commands::copy_items, commands::peek, commands::download, commands::backups, commands::set_backup_plan,
            commands::back_up, commands::backup_folder, commands::save_from_backup, commands::put_back_from_backup, commands::delete_backup,
            commands::stop_upload, commands::screen_started, commands::look, commands::set_look, commands::save_wallpaper, commands::load_wallpaper,
            commands::app_version, commands::choose_files, commands::choose_folder, commands::open_web, commands::pasted, commands::report, commands::bars,
            commands::ground, commands::awake, commands::owner, commands::save_text, commands::set_unsaved,
            update::newest_version, update::update_facts, update::fetch_version, update::place_version, update::allow_installs,
        ])
        .run(tauri::generate_context!())
        .expect("the app could not start");
}
