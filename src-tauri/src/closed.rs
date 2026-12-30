//! The closed box that the window of each app from the Store runs in. It is a frame without an origin of its own. It can
//! draw, and send messages to the page around it. It reaches neither the network, nor Pi Remote, nor the device.
//!
//! These keep it closed, and test/box tries to break out of them on every system:
//! - the frame has `sandbox="allow-scripts allow-forms"`, set in src/box.ts, and again by the policy here. Forms may be filled in, but the policy lets none be sent
//! - the policy lets it load only its own files, and connect to nothing
//! - a script that runs before those of the app takes away what the policy does not reach on every system
//! - the web view itself may not use the network, since a policy says nothing about connections opened ahead of time

use std::sync::atomic::{AtomicBool, Ordering};
use tauri::http::{header, Response};

/// Until the last wall stands, no window of an app is given out.
static SHUT: AtomicBool = AtomicBool::new(false);

/// Windows and Android say `http://box.localhost/`, the others `box://localhost/`.
pub const SCHEME: &str = "box";

/// `webrtc` is not known to WebKit, so closed.js takes that away.
const POLICY: &str = "default-src 'none'; script-src box: http://box.localhost; style-src box: http://box.localhost 'unsafe-inline'; img-src box: http://box.localhost data: blob:; font-src box: http://box.localhost; media-src box: http://box.localhost blob:; connect-src 'none'; frame-src 'none'; worker-src 'none'; object-src 'none'; form-action 'none'; base-uri 'none'; webrtc 'block'; require-trusted-types-for 'script'; trusted-types 'none'; sandbox allow-scripts allow-forms";

/// Runs first in every frame, before the scripts of an app.
const FIRST: &str = include_str!("closed.js");

pub fn plugin<R: tauri::Runtime>() -> tauri::plugin::TauriPlugin<R> {
    tauri::plugin::Builder::new("closed").js_init_script_on_all_frames(FIRST).build()
}

/// Takes the network away from the whole web view, once at the start. Pi Remote needs none there: all it gets comes through
/// Rust. While developing, the page itself comes over the network, so then this does nothing.
#[cfg(all(target_os = "macos", not(phone)))]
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

/// All goes to a proxy that nobody runs. Port 9 throws everything away.
#[cfg(all(target_os = "linux", not(phone)))]
pub fn shut(window: &tauri::WebviewWindow) {
    use webkit2gtk::{NetworkProxyMode, NetworkProxySettings, WebContextExt, WebViewExt, WebsiteDataManagerExt};
    if tauri::is_dev() {
        return SHUT.store(true, Ordering::Relaxed);
    }
    let _ = window.with_webview(|view| {
        let Some(data) = view.inner().context().and_then(|context| context.website_data_manager()) else {
            return eprintln!("Apps from the Store can't open, since the network could not be taken from them");
        };
        data.set_network_proxy_settings(NetworkProxyMode::Custom, Some(&mut NetworkProxySettings::new(Some("http://127.0.0.1:9"), &[])));
        SHUT.store(true, Ordering::Relaxed);
    });
}

/// On Windows, `prepare` did it already. And the tests of the phone run on a computer, without a page.
#[cfg(any(windows, all(phone, not(target_os = "android"))))]
pub fn shut(_window: &tauri::WebviewWindow) {
    SHUT.store(true, Ordering::Relaxed);
}

/// Changes how the window will be made, before the app starts. The web view of Windows takes such wishes only then.
pub fn prepare<R: tauri::Runtime>(context: &mut tauri::Context<R>) {
    if cfg!(windows) && !tauri::is_dev() {
        // The first three are those that Tauri would set itself.
        const ARGS: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --proxy-server=http://127.0.0.1:9 --proxy-bypass-list=<-loopback> --host-resolver-rules=\"MAP * ~NOTFOUND\"";
        for window in &mut context.config_mut().app.windows {
            window.additional_browser_args = Some(ARGS.into());
        }
    }
}

/// What a file is, from its name. None for all that a window has no use for.
fn kind(path: &str) -> Option<&'static str> {
    Some(match path.rsplit_once('.')?.1 {
        "html" => "text/html; charset=utf-8",
        "js" => "text/javascript; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "json" => "application/json",
        "svg" => "image/svg+xml; charset=utf-8",
        "png" => "image/png",
        "jpg" => "image/jpeg",
        "webp" => "image/webp",
        "woff2" => "font/woff2",
        _ => return None,
    })
}

/// A link can look up a name, and a name can carry data out. So pages may link to their stylesheets, in this one way of
/// writing it, and to nothing else. Pictures link to nothing. The Store and `./check` in pi-remote-apps say the same.
pub fn is_harmless(name: &str, body: &[u8]) -> bool {
    let (page, picture) = (name.ends_with(".html"), name.ends_with(".svg"));
    if !page && !picture {
        return true;
    }
    let Ok(text) = std::str::from_utf8(body) else { return false };
    let text = text.to_ascii_lowercase();
    if picture {
        return !["<link", ":link", "<!doctype", "<!entity", "<script"].iter().any(|bad| text.contains(bad));
    }
    text.match_indices("<link").all(|(at, _)| {
        let rest = text[at..].strip_prefix("<link rel=\"stylesheet\" href=\"").and_then(|rest| rest.split_once("\">"));
        rest.is_some_and(|(file, _)| !file.is_empty() && file.bytes().all(|b| b.is_ascii_alphanumeric() || b"-_./".contains(&b)))
    })
}

/// `find` gets the path without its first slash, such as `tasks/index.html`.
pub fn answer(path: &str, find: impl FnOnce(&str) -> Option<Vec<u8>>) -> Response<Vec<u8>> {
    let path = path.trim_start_matches('/');
    // The names of all files are plain, so nothing has to be decoded and nothing can climb out.
    let plain = !path.split('/').any(|part| part.is_empty() || part.starts_with('.')) && path.bytes().all(|b| b.is_ascii_alphanumeric() || b"-_./".contains(&b));
    let found = (plain && SHUT.load(Ordering::Relaxed)).then(|| kind(path)).flatten().and_then(|kind| Some((kind, find(path).filter(|body| is_harmless(path, body))?)));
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
    fn pages_link_only_to_stylesheets() {
        let page = |text: &str| is_harmless("a/index.html", text.as_bytes());
        assert!(page("<!doctype html><link rel=\"stylesheet\" href=\"kit.css\"><main>"));
        for bad in ["<link rel=dns-prefetch href=//a.b>", "<LINK rel=\"stylesheet dns-prefetch\" href=\"a\">", "<link rel=\"stylesheet\" href=\"a\" rel=x>", "<link\nrel=\"stylesheet\" href=\"a\">", "<link rel=\"stylesheet\" href=\"//a.b\"", "<link/rel=icon>"] {
            assert!(!page(bad), "{bad}");
        }
        assert!(!is_harmless("a/index.html", b"\xff\xfe<\0l\0i\0n\0k\0"), "another way to write letters");
        assert!(is_harmless("a/icon.svg", b"<svg xmlns=\"http://www.w3.org/2000/svg\"/>"));
        assert!(!is_harmless("a/icon.svg", b"<svg xmlns:h=\"http://www.w3.org/1999/xhtml\"><h:link rel=\"dns-prefetch\"/></svg>"));
    }

    #[test]
    fn every_answer_carries_the_policy() {
        for found in [Some(vec![1]), None] {
            assert_eq!(answer("/a/index.html", |_| found).headers()["content-security-policy"], POLICY);
        }
    }
}
