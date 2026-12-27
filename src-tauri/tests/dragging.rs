//! Asks for promised files as macOS does once you let go. macOS itself only does so in a real drag with the mouse.

#[cfg(target_os = "macos")]
use mac::main;

/// Only the Mac has this.
#[cfg(not(target_os = "macos"))]
fn main() {}

#[cfg(target_os = "macos")]
mod mac {
    use objc2::MainThreadMarker;
    use objc2::runtime::ProtocolObject;
    use objc2_app_kit::{NSFilePromiseProviderDelegate, NSPasteboard};
    use objc2_foundation::{NSArray, NSError, NSString, NSURL};
    use pi_remote::dragging::{promises, Item};
    use std::cell::RefCell;
    use std::rc::Rc;
    use std::sync::Arc;

    pub fn main() {
        let main = MainThreadMarker::new().expect("runs on the main thread");
        let dir = std::env::temp_dir().join(format!("pi-remote-dragging-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let item = |name: &str, folder| Item { name: name.into(), folder };
        let items = [item("photo.jpg", false), item("Pictures", true), item("no ending", false), item(".bashrc", false), item("locked.txt", false)];
        let given = promises(&items, Arc::new(|number, path| match number {
            1 => std::fs::create_dir(path).map_err(|e| e.to_string()),
            4 => Err("Only root may read it".into()),
            _ => std::fs::write(path, format!("item {number}")).map_err(|e| e.to_string()),
        }));
        let kinds: Vec<String> = given.iter().map(|p| p.fileType().to_string()).collect();
        assert_eq!(kinds, ["public.jpeg", "public.folder", "public.data", "public.data", "public.plain-text"]);

        // macOS takes them, and they still answer after the drag is over.
        let board = NSPasteboard::pasteboardWithUniqueName();
        let writers: Vec<_> = given.iter().map(|p| ProtocolObject::from_retained(p.clone())).collect();
        assert!(board.writeObjects(&NSArray::from_retained_slice(&writers)));
        drop(writers);

        let said: Rc<RefCell<Vec<Option<String>>>> = Rc::default();
        for (one, item) in given.iter().zip(&items) {
            let giver = one.delegate().expect("the promise keeps the one who gives");
            assert_eq!(giver.filePromiseProvider_fileNameForType(one, &one.fileType(), main).to_string(), item.name);
            let to = NSURL::fileURLWithPath(&NSString::from_str(dir.join(&item.name).to_str().unwrap()));
            let heard = Rc::clone(&said);
            let done = block2::RcBlock::new(move |e: *mut NSError| heard.borrow_mut().push(unsafe { e.as_ref() }.map(|e| e.localizedDescription().to_string())));
            giver.filePromiseProvider_writePromiseToURL_completionHandler(one, &to, &done);
        }
        let _: () = unsafe { objc2::msg_send![&board, releaseGlobally] };
        let mut names: Vec<_> = std::fs::read_dir(&dir).unwrap().map(|e| e.unwrap().file_name().into_string().unwrap()).collect();
        names.sort();
        std::fs::remove_dir_all(&dir).unwrap();
        assert_eq!(*said.borrow(), [None, None, None, None, Some("Only root may read it".into())]);
        assert_eq!(names, [".bashrc", "Pictures", "no ending", "photo.jpg"]);
        println!("test result: ok. promises 1 passed");
    }
}
