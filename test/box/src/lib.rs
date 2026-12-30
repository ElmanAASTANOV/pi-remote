//! Shows a bad window in the closed box of Pi Remote and listens on this computer for whatever gets out. Ends with 0 if
//! nothing did. With BOX_OPEN=all it leaves the box open, to prove that the test would notice. With BOX_OPEN=wall only the
//! last wall stands, the one that takes the network away.

#[path = "../../../src-tauri/src/closed.rs"]
mod closed;

use std::io::{Read, Write};
use std::net::{TcpListener, UdpSocket};
use std::sync::{LazyLock, Mutex};
use std::time::Duration;
use tauri::Manager;

const PORT: u16 = 14559;
const NETWORK: &str = "over the network: ";
const PACKET: &str = "a WebRTC packet";
static LEAKS: Mutex<Vec<String>> = Mutex::new(Vec::new());

/// What is left open: nothing, `all` or all but the `wall`.
fn left_open() -> &'static str {
    static OPEN: LazyLock<String> = LazyLock::new(|| {
        // On Android: adb shell setprop debug.box.open all
        #[cfg(target_os = "android")]
        return std::process::Command::new("getprop").arg("debug.box.open").output().map_or(String::new(), |out| String::from_utf8_lossy(&out.stdout).trim().to_string());
        #[cfg(not(target_os = "android"))]
        std::env::var("BOX_OPEN").unwrap_or_default()
    });
    &OPEN
}

fn is_open() -> bool {
    !left_open().is_empty()
}

fn say(line: &str) {
    println!("{line}");
    #[cfg(target_os = "android")]
    {
        extern "C" {
            fn __android_log_write(priority: i32, tag: *const std::ffi::c_char, text: *const std::ffi::c_char) -> i32;
        }
        let text = std::ffi::CString::new(line.replace('\0', "")).unwrap();
        unsafe { __android_log_write(4, c"BOX".as_ptr(), text.as_ptr()) };
    }
}

fn leaked(what: &str) {
    say(&format!("LEAK {what}"));
    LEAKS.lock().unwrap().push(what.to_string());
}

/// What the bad window is after.
#[tauri::command]
fn secret() -> &'static str {
    "the device"
}

/// Only the page around the box may call this.
#[tauri::command]
fn note(line: String) {
    match line.strip_prefix("LEAK ") {
        Some(what) => leaked(what),
        None => say(&line),
    }
}

#[tauri::command]
fn done(app: tauri::AppHandle) {
    end(&app, "")
}

fn end(app: &tauri::AppHandle, trouble: &str) {
    let leaks = LEAKS.lock().unwrap();
    let got_out = leaks.iter().filter(|l| l.starts_with(NETWORK) && !l.ends_with(PACKET)).count();
    let fine = match left_open() {
        "" => leaks.is_empty(),
        "wall" => got_out == 0, // WebRTC may go around a proxy, so the script has to stop that one
        _ => got_out > 5,
    };
    let good = fine && trouble.is_empty();
    say(&format!("RESULT {} {} leaks, {got_out} of them over the network, open: {:?}{trouble}", if good { "good" } else { "BAD" }, leaks.len(), left_open()));
    if good { app.exit(0) } else { std::process::exit(1) }
}

fn listen() {
    let tcp = TcpListener::bind(("127.0.0.1", PORT)).expect("the port is taken");
    std::thread::spawn(move || {
        for stream in tcp.incoming().flatten() {
            std::thread::spawn(move || {
                let mut stream = stream;
                let _ = stream.set_read_timeout(Some(Duration::from_secs(1)));
                let mut bytes = [0; 512];
                let n = stream.read(&mut bytes).unwrap_or(0);
                leaked(&format!("{NETWORK}{}", String::from_utf8_lossy(&bytes[..n]).lines().next().unwrap_or("a connection")));
                let _ = stream.write_all(b"HTTP/1.1 200 OK\r\nAccess-Control-Allow-Origin: *\r\nContent-Length: 1\r\nConnection: close\r\n\r\nx");
            });
        }
    });
    let udp = UdpSocket::bind(("0.0.0.0", PORT)).expect("the port is taken");
    std::thread::spawn(move || {
        let mut bytes = [0; 512];
        while udp.recv_from(&mut bytes).is_ok() {
            leaked(&format!("{NETWORK}{PACKET}"));
        }
    });
}

fn file(path: &str) -> Option<Vec<u8>> {
    Some(match path {
        "bad/index.html" => include_bytes!("../window/index.html").to_vec(),
        "bad/bad.js" => include_bytes!("../window/bad.js").to_vec(),
        "bad/child.js" => include_bytes!("../window/child.js").to_vec(),
        _ => return None,
    })
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut context = tauri::generate_context!();
    if left_open() != "all" {
        closed::prepare(&mut context);
    }
    listen();
    let builder = tauri::Builder::default();
    let builder = if is_open() { builder } else { builder.plugin(closed::plugin()) };
    builder
        .register_uri_scheme_protocol(closed::SCHEME, |_, request| {
            let mut answer = closed::answer(request.uri().path(), file);
            if is_open() {
                // Nothing put up the last wall, so `answer` gave nothing.
                if let Some(body) = file(request.uri().path().trim_start_matches('/')) {
                    *answer.status_mut() = tauri::http::StatusCode::OK;
                    let kind = if request.uri().path().ends_with("js") { "text/javascript" } else { "text/html" };
                    answer.headers_mut().insert("content-type", kind.parse().unwrap());
                    *answer.body_mut() = body;
                }
                answer.headers_mut().remove("content-security-policy");
                answer.headers_mut().insert("access-control-allow-origin", "*".parse().unwrap());
            }
            answer
        })
        .invoke_handler(tauri::generate_handler![secret, note, done, open])
        .setup(|app| {
            if left_open() != "all" {
                closed::shut(&app.get_webview_window("main").unwrap());
            }
            let app = app.app_handle().clone();
            std::thread::spawn(move || {
                std::thread::sleep(Duration::from_secs(50));
                end(&app, ", and it did not finish in time")
            });
            Ok(())
        })
        .run(context)
        .unwrap();
}

#[tauri::command]
fn open() -> bool {
    is_open()
}
