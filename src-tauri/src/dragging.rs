//! Files dragged out of the window, onto the Finder or into a mail. macOS gets only a promise of each file. Once you let
//! go, it says where the file should be, and only then does the app fetch it.

use objc2::rc::Retained;
use objc2::runtime::{AnyObject, NSObject, NSObjectProtocol, ProtocolObject};
use objc2::{class, define_class, msg_send, AnyThread, DefinedClass, MainThreadMarker, MainThreadOnly};
use objc2_app_kit::{
    NSDragOperation, NSDraggingContext, NSDraggingItem, NSDraggingSession, NSDraggingSource, NSEvent, NSEventModifierFlags, NSEventType,
    NSFilePromiseProvider, NSFilePromiseProviderDelegate, NSImage, NSImageNameFolder, NSView,
};
use objc2_foundation::{NSArray, NSDictionary, NSError, NSOperationQueue, NSPoint, NSRect, NSSize, NSString, NSURL};
use serde::Deserialize;
use std::cell::RefCell;
use std::path::PathBuf;
use std::sync::Arc;

#[link(name = "UniformTypeIdentifiers", kind = "framework")]
extern "C" {}

#[derive(Debug, Clone, Deserialize)]
pub struct Item {
    pub name: String,
    pub folder: bool,
}

/// Puts the item with this number at this path, and returns only when it is there. Runs off the main thread.
pub type Fetch = Arc<dyn Fn(usize, PathBuf) -> Result<(), String> + Send + Sync>;

pub struct Promise {
    name: String,
    number: usize,
    fetch: Fetch,
    queue: Retained<NSOperationQueue>,
}

define_class!(
    // SAFETY: NSObject asks nothing of its subclasses, and there is no Drop.
    #[unsafe(super(NSObject))]
    #[name = "PiRemotePromise"]
    #[ivars = Promise]
    struct Giver;

    unsafe impl NSObjectProtocol for Giver {}

    unsafe impl NSFilePromiseProviderDelegate for Giver {
        #[unsafe(method_id(filePromiseProvider:fileNameForType:))]
        fn name_of(&self, _: &NSFilePromiseProvider, _: &NSString) -> Retained<NSString> {
            NSString::from_str(&self.ivars().name)
        }

        #[unsafe(method(filePromiseProvider:writePromiseToURL:completionHandler:))]
        fn write(&self, _: &NSFilePromiseProvider, url: &NSURL, done: &block2::DynBlock<dyn Fn(*mut NSError)>) {
            let Promise { fetch, number, .. } = self.ivars();
            let result = match url.path() {
                Some(path) => fetch(*number, PathBuf::from(path.to_string())),
                None => Err("There is no such place on this Mac".into()),
            };
            match result {
                Ok(()) => done.call((std::ptr::null_mut(),)),
                Err(text) => done.call((Retained::as_ptr(&error(&text)).cast_mut(),)),
            }
        }

        #[unsafe(method_id(operationQueueForFilePromiseProvider:))]
        fn queue(&self, _: &NSFilePromiseProvider) -> Retained<NSOperationQueue> {
            self.ivars().queue.clone()
        }
    }
);

fn error(text: &str) -> Retained<NSError> {
    let info = NSDictionary::from_slices(&[&*NSString::from_str("NSLocalizedDescription")], &[&*NSString::from_str(text)]);
    // SAFETY: NSError takes a text as its domain and a dictionary with texts as keys.
    unsafe { msg_send![class!(NSError), errorWithDomain: &*NSString::from_str("PiRemote"), code: 1isize, userInfo: &*info] }
}

/// What macOS calls this kind of file, and its icon.
fn kind(item: &Item) -> (Retained<NSString>, Option<Retained<NSImage>>) {
    if item.folder {
        // SAFETY: the name is a constant of AppKit.
        return (NSString::from_str("public.folder"), NSImage::imageNamed(unsafe { NSImageNameFolder }));
    }
    let end = item.name.rsplit_once('.').filter(|(stem, _)| !stem.is_empty()).map_or("", |(_, end)| end);
    // SAFETY: UTType exists since macOS 11 and both methods take and give what is written here.
    unsafe {
        let workspace: Retained<AnyObject> = msg_send![class!(NSWorkspace), sharedWorkspace];
        let known: Option<Retained<AnyObject>> = msg_send![class!(UTType), typeWithFilenameExtension: &*NSString::from_str(end)];
        let known = known.and_then(|t| {
            let id: Retained<NSString> = msg_send![&t, identifier];
            (!id.to_string().starts_with("dyn.")).then_some((id, t))
        });
        let (id, of) = known.unwrap_or_else(|| {
            let id = NSString::from_str("public.data");
            (id.clone(), msg_send![class!(UTType), typeWithIdentifier: &*id])
        });
        (id, msg_send![&workspace, iconForContentType: &*of])
    }
}

/// One promise for each item. They keep their own giver alive.
pub fn promises(items: &[Item], fetch: Fetch) -> Vec<Retained<NSFilePromiseProvider>> {
    let queue = NSOperationQueue::new();
    // The device sends one after the other anyway.
    queue.setMaxConcurrentOperationCount(1);
    let one = |(number, item): (usize, &Item)| {
        let giver = Giver::alloc().set_ivars(Promise { name: item.name.clone(), number, fetch: Arc::clone(&fetch), queue: queue.clone() });
        // SAFETY: this is the plain init of NSObject.
        let giver: Retained<Giver> = unsafe { msg_send![super(giver), init] };
        let provider = NSFilePromiseProvider::initWithFileType_delegate(NSFilePromiseProvider::alloc(), &kind(item).0, ProtocolObject::from_ref(&*giver));
        // SAFETY: any object will do here. The provider holds its delegate only weakly, but this one strongly.
        unsafe { provider.setUserInfo(Some(&giver)) };
        provider
    };
    items.iter().enumerate().map(one).collect()
}

struct Drag {
    view: Retained<NSView>,
    ended: Box<dyn Fn()>,
}

define_class!(
    // SAFETY: NSObject asks nothing of its subclasses, and there is no Drop.
    #[unsafe(super(NSObject))]
    #[thread_kind = MainThreadOnly]
    #[name = "PiRemoteDrag"]
    #[ivars = Drag]
    struct Source;

    unsafe impl NSObjectProtocol for Source {}

    unsafe impl NSDraggingSource for Source {
        #[unsafe(method(draggingSession:sourceOperationMaskForDraggingContext:))]
        fn may(&self, _: &NSDraggingSession, _: NSDraggingContext) -> NSDragOperation {
            NSDragOperation::Copy
        }

        #[unsafe(method(draggingSession:endedAtPoint:operation:))]
        fn ended(&self, _: &NSDraggingSession, _: NSPoint, _: NSDragOperation) {
            let Drag { view, ended } = self.ivars();
            // macOS kept the release of the button to itself, so the page would think it is still down.
            if let Some(up) = mouse(view, NSEventType::LeftMouseUp, NSPoint::new(-10_000.0, -10_000.0)) {
                view.mouseUp(&up);
            }
            ended();
            NOW.with(|now| now.borrow_mut().take());
        }
    }
);

thread_local! {
    /// Lives as long as the drag. macOS does not promise to keep it.
    static NOW: RefCell<Option<Retained<Source>>> = const { RefCell::new(None) };
}

fn mouse(view: &NSView, what: NSEventType, at: NSPoint) -> Option<Retained<NSEvent>> {
    let window = view.window()?;
    let now = objc2_foundation::NSProcessInfo::processInfo().systemUptime();
    NSEvent::mouseEventWithType_location_modifierFlags_timestamp_windowNumber_context_eventNumber_clickCount_pressure(
        what, at, NSEventModifierFlags::empty(), now, window.windowNumber(), None, 0, 1, 1.0,
    )
}

/// Goes on with a drag that began on the page as one of macOS. False if the button is up already.
pub fn start(view: Retained<NSView>, items: &[Item], fetch: Fetch, ended: Box<dyn Fn()>) -> bool {
    let Some(main) = MainThreadMarker::new() else { return false };
    let Some(at) = view.window().map(|w| w.mouseLocationOutsideOfEventStream()) else { return false };
    if items.is_empty() || NSEvent::pressedMouseButtons() & 1 == 0 || NOW.with(|now| now.borrow().is_some()) {
        return false;
    }
    let Some(event) = mouse(&view, NSEventType::LeftMouseDragged, at) else { return false };
    let spot = view.convertPoint_fromView(at, None);
    const SIDE: f64 = 48.0;
    let pictures: Vec<_> = promises(items, fetch)
        .iter()
        .zip(items)
        .enumerate()
        .map(|(n, (provider, item))| {
            let picture = NSDraggingItem::initWithPasteboardWriter(NSDraggingItem::alloc(), ProtocolObject::from_ref(&**provider));
            // Several lie on each other, a bit apart.
            let off = n.min(6) as f64 * 5.0 - SIDE / 2.0;
            let frame = NSRect::new(NSPoint::new(spot.x + off, spot.y + off), NSSize::new(SIDE, SIDE));
            let icon = kind(item).1;
            // SAFETY: an image is one of the things it can show.
            unsafe { picture.setDraggingFrame_contents(frame, icon.as_deref().map(|i| i as &AnyObject)) };
            picture
        })
        .collect();
    let source = Source::alloc(main).set_ivars(Drag { view: view.clone(), ended });
    // SAFETY: this is the plain init of NSObject.
    let source: Retained<Source> = unsafe { msg_send![super(source), init] };
    NOW.with(|now| *now.borrow_mut() = Some(source.clone()));
    view.beginDraggingSessionWithItems_event_source(&NSArray::from_retained_slice(&pictures), &event, ProtocolObject::from_ref(&*source));
    true
}
