//! The closed box that the window of each app from the Store runs in. It is a frame without an origin of its own. It can
//! draw, and send messages to the page around it. It reaches neither the network, nor Pi Remote, nor the device.
//!
//! These keep it closed, and test/box tries to break out of them on every system:
//! - the frame has `sandbox="allow-scripts"`, set in src/box.ts, and again by the policy here
//! - the policy lets it load only its own files, and connect to nothing
//! - a script that runs before those of the app takes away what the policy does not reach on every system
//! - the web view itself may not use the network, since a policy says nothing about connections opened ahead of time

use std::sync::atomic::{AtomicBool, Ordering};
use tauri::http::{header, Response};

/// Until the last wall stands, no window of an app is given out.
static SHUT: AtomicBool = AtomicBool::new(false);

/// Windows and Android say `http://box.localhost/`, the others `box://localhost/`.
pub const SCHEME: &str = "box";

/// `webrtc` is not known to WebKit, so OPENED takes that away.
const POLICY: &str = "default-src 'none'; script-src box: http://box.localhost; style-src box: http://box.localhost 'unsafe-inline'; img-src box: http://box.localhost data: blob:; font-src box: http://box.localhost; media-src box: http://box.localhost blob:; connect-src 'none'; frame-src 'none'; worker-src 'none'; object-src 'none'; form-action 'none'; base-uri 'none'; webrtc 'block'; sandbox allow-scripts";

/// Runs first in every frame. Nothing in Pi Remote itself needs WebRTC. Android and Windows also give each frame the way to
/// call the app. The app refuses such calls, since they come from no page of its own, but there is no reason to offer it.
const OPENED: &str = r#"(() => {
  const gone = (name) => {
    try { delete window[name] } catch {}
    try { Object.defineProperty(window, name, { value: undefined, writable: false, configurable: false }) } catch {}
  }
  for (const name of ['RTCPeerConnection', 'webkitRTCPeerConnection', 'RTCDataChannel', 'RTCIceTransport', 'WebTransport']) gone(name)
  if (window !== window.top) for (const name of ['ipc', '__TAURI__', '__TAURI_INTERNALS__']) gone(name)
})()"#;

pub fn plugin<R: tauri::Runtime>() -> tauri::plugin::TauriPlugin<R> {
    tauri::plugin::Builder::new("closed").js_init_script_on_all_frames(OPENED).build()
}

/// Takes the network away from the whole web view, once at the start. Pi Remote needs none there: all it gets comes through
/// Rust. While developing, the page itself comes over the network, so then this does nothing.
#[cfg(target_os = "macos")]
pub fn shut(window: &tauri::WebviewWindow) {
    use objc2::{class, msg_send, rc::Retained, runtime::AnyObject};
    use objc2_foundation::{ns_string, NSError};
    if tauri::is_dev() {
        return SHUT.store(true, Ordering::Relaxed);
    }
    let _ = window.with_webview(|view| unsafe {
        let view = view.inner() as *mut AnyObject;
        let rules = ns_string!(r#"[{"trigger":{"url-filter":"^https?://"},"action":{"type":"block"}},{"trigger":{"url-filter":"^wss?://"},"action":{"type":"block"}}]"#);
        let config: Retained<AnyObject> = msg_send![view, configuration];
        let content: Retained<AnyObject> = msg_send![&config, userContentController];
        let store: Retained<AnyObject> = msg_send![class!(WKContentRuleListStore), defaultStore];
        let ready = block2::RcBlock::new(move |list: *mut AnyObject, error: *mut NSError| {
            if list.is_null() {
                return eprintln!("Apps from the Store can't open, since the network could not be taken from them: {:?}", error.as_ref());
            }
            let _: () = msg_send![&content, addContentRuleList: list];
            SHUT.store(true, Ordering::Relaxed);
        });
        let _: () = msg_send![&store, compileContentRuleListForIdentifier: ns_string!("no-network"), encodedContentRuleList: rules, completionHandler: &*ready];
    });
}

/// On Android, Closed.kt does it and calls the two below.
#[cfg(target_os = "android")]
pub fn shut(_window: &tauri::WebviewWindow) {}

#[cfg(target_os = "android")]
#[no_mangle]
extern "system" fn Java_dev_piremote_closed_Closed_open(_env: *mut std::ffi::c_void, _this: *mut std::ffi::c_void) -> bool {
    tauri::is_dev()
}

#[cfg(target_os = "android")]
#[no_mangle]
extern "system" fn Java_dev_piremote_closed_Closed_done(_env: *mut std::ffi::c_void, _this: *mut std::ffi::c_void) {
    SHUT.store(true, Ordering::Relaxed);
}

#[cfg(not(any(target_os = "macos", target_os = "android")))]
pub fn shut(_window: &tauri::WebviewWindow) {
    SHUT.store(true, Ordering::Relaxed);
}

/// What a file is, from its name. None for all that a window has no use for.
fn kind(path: &str) -> Option<&'static str> {
    Some(match path.rsplit_once('.')?.1 {
        "html" => "text/html; charset=utf-8",
        "js" => "text/javascript; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "json" => "application/json",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "jpg" => "image/jpeg",
        "webp" => "image/webp",
        "woff2" => "font/woff2",
        _ => return None,
    })
}

/// `find` gets the path without its first slash, such as `tasks/index.html`.
pub fn answer(path: &str, find: impl FnOnce(&str) -> Option<Vec<u8>>) -> Response<Vec<u8>> {
    let path = path.trim_start_matches('/');
    // The names of all files are plain, so nothing has to be decoded and nothing can climb out.
    let plain = !path.split('/').any(|part| part.is_empty() || part.starts_with('.')) && path.bytes().all(|b| b.is_ascii_alphanumeric() || b"-_./".contains(&b));
    let found = (plain && SHUT.load(Ordering::Relaxed)).then(|| kind(path)).flatten().and_then(|kind| Some((kind, find(path)?)));
    let (status, kind, body) = found.map_or((404, "text/plain", Vec::new()), |(kind, body)| (200, kind, body));
    Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, kind)
        .header(header::CONTENT_SECURITY_POLICY, POLICY)
        .header(header::X_CONTENT_TYPE_OPTIONS, "nosniff")
        .header(header::REFERRER_POLICY, "no-referrer")
        .header("X-DNS-Prefetch-Control", "off")
        .header(header::CACHE_CONTROL, "no-store")
        // The frame has no origin, so its own scripts and fonts count as foreign to it.
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "null")
        .body(body)
        .unwrap()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn gives_only_plain_files() {
        assert_eq!(answer("/tasks/index.html", |_| Some(vec![1])).status(), 404, "the box is not shut yet");
        SHUT.store(true, Ordering::Relaxed);
        let ask = |path: &str| answer(path, |p| Some(p.as_bytes().to_vec())).status().as_u16();
        assert_eq!(ask("/tasks/index.html"), 200);
        for bad in ["/tasks/../flue/index.html", "/tasks/.hidden.js", "/tasks//index.html", "/tasks/%2e%2e/a.js", "/tasks/run.sh", "/tasks/", "/", "/a\\b.js"] {
            assert_eq!(ask(bad), 404, "{bad}");
        }
        assert_eq!(answer("/tasks/index.html", |_| None).status(), 404);
    }

    #[test]
    fn every_answer_carries_the_policy() {
        for found in [Some(vec![1]), None] {
            assert_eq!(answer("/a/index.html", |_| found).headers()["content-security-policy"], POLICY);
        }
    }
}
