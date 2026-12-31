//! Talks to the made-up Bluetooth service of a stand-in Pi, through the real busctl and bluetoothctl.

mod common;

use common::{docker, Bench, Spare};
use pi_remote::bluetooth::Step;
use pi_remote::devices::{Device, RunAs};
use pi_remote::said;
use pi_remote::ssh::ErrorKind;
use pi_remote::upload::Job;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

const MOUSE: &str = "DC:2C:26:21:43:65";
const HEADPHONES: &str = "00:1B:66:98:76:54";
const KEYBOARD: &str = "34:88:5D:11:22:33";
const PHONE: &str = "AC:3E:B1:44:55:66";
const OLD_SPEAKER: &str = "00:1D:DF:77:88:99";
const SPEAKER: &str = "78:44:05:AA:BB:CC";
const VISITOR: &str = "A4:50:46:0A:0B:0C";
const FAR_MOUSE: &str = "D4:5E:EC:12:34:56";

/// What the service says about one device.
fn about(b: &Bench, d: &Device, address: &str) -> Option<String> {
    let text = b.ssh.bluetooth(d).unwrap();
    let objects = text.lines().find_map(|l| l.strip_prefix("objects:")).expect(&text);
    let path = format!("dev_{}\"", address.replace(':', "_"));
    objects.split("\"/org/bluez/hci0/").find(|o| o.starts_with(&path)).map(Into::into)
}

fn is(b: &Bench, d: &Device, address: &str, what: &str) -> bool {
    about(b, d, address).unwrap().contains(&format!("\"{what}\" b true"))
}

/// Pairs and gives `answer` to the first question. Returns all steps and how it ended.
fn pair(b: &Bench, d: &Device, address: &str, answer: &str) -> (Vec<Step>, Result<(), String>) {
    let job = Arc::new(Job::default());
    let steps = Mutex::new(Vec::new());
    let end = b.ssh.pair_bluetooth(d, &job, address, |step| {
        if matches!(step, Step::Same { .. } | Step::Allow | Step::Pin { .. }) {
            // The app answers later, from another thread.
            let (job, answer) = (Arc::clone(&job), answer.to_string());
            std::thread::spawn(move || { std::thread::sleep(Duration::from_millis(200)); job.say(&answer) });
        }
        steps.lock().unwrap().push(step);
    });
    (steps.into_inner().unwrap(), end.map_err(|e| e.message))
}

/// Lets others see the device, and gives `answer` to the first question. Stops when it is paired, or two seconds after a no.
fn be_visible(b: &Bench, d: &Device, answer: &str) -> (Vec<Step>, Result<(), String>) {
    let job = Arc::new(Job::default());
    let steps = Mutex::new(Vec::new());
    let end = b.ssh.show_bluetooth(d, &job, |step| {
        if matches!(step, Step::Same { .. }) {
            let (job, answer) = (Arc::clone(&job), answer.to_string());
            std::thread::spawn(move || {
                job.say(&answer);
                std::thread::sleep(Duration::from_secs(2));
                if answer == "no" { job.stop() }
            });
        }
        steps.lock().unwrap().push(step);
    });
    (steps.into_inner().unwrap(), end.or_else(|e| if e.kind == ErrorKind::Stopped && answer == "no" { Ok(()) } else { Err(e.message) }))
}

#[test]
fn searches_pairs_connects_and_forgets() {
    let b = Bench::new("bluetooth");
    let spare = Spare::start(&b);
    let d = b.trusted("spare");
    // The spare one waits for SSH only, and Bluetooth may need longer. This ends when it has started.
    docker(&["exec", &spare.0, "systemctl", "start", "bluetooth"]);
    let root = Device { run_as: Some(RunAs { user: "root".into(), password: None }), ..d.clone() };
    let change = |what: &str, address: &str, name: &str| b.ssh.change_bluetooth(&d, what, address, name).map_err(|e| e.message);

    // What it is paired with
    let text = b.ssh.bluetooth(&d).unwrap();
    assert!(text.contains("programs:yes") && text.contains("service:active"), "{text}");
    assert!(is(&b, &d, MOUSE, "Connected") && !is(&b, &d, HEADPHONES, "Connected"));
    change("disconnect", MOUSE, "").unwrap();
    assert!(!is(&b, &d, MOUSE, "Connected"));
    change("connect", MOUSE, "").unwrap();
    assert!(is(&b, &d, MOUSE, "Connected"));
    assert!(change("connect", HEADPHONES, "").unwrap_err().contains("said.doesNotAnswerTurn"));
    change("trust", HEADPHONES, "").unwrap();
    assert!(is(&b, &d, HEADPHONES, "Trusted"));
    change("distrust", HEADPHONES, "").unwrap();
    assert!(!is(&b, &d, HEADPHONES, "Trusted"));
    change("rename", HEADPHONES, "Köpfhörer \"$(id)\" 'x'").unwrap();
    let name = r#""Alias" s "K\303\266pfh\303\266rer \"$(id)\" \'x\'""#;
    assert!(about(&b, &d, HEADPHONES).unwrap().contains(name));
    assert!(change("rename", HEADPHONES, "two\nlines").is_err() && change("connect", "x; id", "").is_err() && change("explode", MOUSE, "").is_err());

    // The name others see. An empty one brings back the device's own
    let own = docker(&["exec", &spare.0, "uname", "-n"]);
    for (name, shown) in [("Living room 'Pi'", r"Living room \'Pi\'"), ("", own.as_str())] {
        change("rename", "", name).unwrap();
        let text = b.ssh.bluetooth(&d).unwrap();
        assert!(text.contains(&format!(r#""Alias" s "{shown}""#)), "{text}");
    }
    assert!(change("forget", "", "").is_err());

    // The search shows more and more, and ends when nobody listens any more
    let job = Job::default();
    let texts = Mutex::new(Vec::new());
    let end = b.ssh.search_bluetooth(&d, &job, |text| {
        let mut texts = texts.lock().unwrap();
        texts.push(text);
        if texts.len() == 3 { job.stop() }
    });
    assert_eq!(end.unwrap_err().kind, ErrorKind::Stopped);
    let texts = texts.into_inner().unwrap();
    assert!(texts[1].contains("Keyboard K380") && texts[1].contains("RSSI"), "{}", texts[1]);
    // busctl can't print the data of the maker as JSON, which once hid the whole radio
    assert!(texts[2].contains("ManufacturerData") && texts[2].contains("Adapter1"), "{}", texts[2]);
    let since = Instant::now();
    while about(&b, &d, KEYBOARD).is_some() {
        assert!(since.elapsed() < Duration::from_secs(12), "the search goes on after its end");
        std::thread::sleep(Duration::from_millis(300));
    }

    // The service has forgotten the keyboard by now, so this has to search first
    let (steps, end) = pair(&b, &d, KEYBOARD, "");
    end.unwrap();
    let code = |typed| Step::Type { code: "048213".into(), typed };
    assert_eq!(steps, [Step::Pairing, code(0), code(3), Step::Connecting, Step::Done { connected: true, why: None }]);
    assert!(is(&b, &d, KEYBOARD, "Paired") && is(&b, &d, KEYBOARD, "Trusted") && is(&b, &d, KEYBOARD, "Connected"));

    let (steps, end) = pair(&b, &d, PHONE, "yes");
    end.unwrap();
    assert_eq!(steps[1], Step::Same { code: "007391".into() });
    assert!(is(&b, &d, PHONE, "Paired"));

    let (steps, end) = pair(&b, &d, OLD_SPEAKER, "9999");
    assert_eq!(steps, [Step::Pairing, Step::Pin { only_digits: false }]);
    assert!(end.unwrap_err().contains("said.didNotTakeCode"));
    pair(&b, &d, OLD_SPEAKER, "1234").1.unwrap();
    assert!(is(&b, &d, OLD_SPEAKER, "Paired"));

    // Paired, but nothing plays its sound
    let (steps, end) = pair(&b, &d, SPEAKER, "");
    end.unwrap();
    assert!(matches!(steps.last(), Some(Step::Done { connected: false, why: Some(why) }) if why == said!("said.noProgramOnDevice")), "{steps:?}");
    assert!(pair(&b, &d, FAR_MOUSE, "").1.unwrap_err().contains("said.doesNotAnswerTurn"));

    change("forget", PHONE, "").unwrap();
    assert!(about(&b, &d, PHONE).is_none());
    assert!(change("forget", PHONE, "").unwrap_err().contains("said.deviceNoLongerKnows"));

    // A phone that begins. First nobody lets it in, then somebody does
    let visible = |b: &Bench| b.ssh.bluetooth(&d).unwrap().contains("\"Discoverable\" b true");
    for (answer, paired) in [("no", false), ("yes", true)] {
        let (steps, end) = be_visible(&b, &d, answer);
        end.unwrap();
        assert_eq!(steps[..3], [Step::Visible, Step::Guest { address: VISITOR.into(), name: Some("Redmi Note 9".into()) }, Step::Same { code: "123456".into() }]);
        assert_eq!(steps.last() == Some(&Step::Done { connected: false, why: None }), paired, "{steps:?}");
        assert_eq!(about(&b, &d, VISITOR).is_some_and(|o| o.contains("\"Paired\" b true") && o.contains("\"Trusted\" b true")), paired);
        let since = Instant::now();
        while visible(&b) {
            assert!(since.elapsed() < Duration::from_secs(5), "others still see it");
            std::thread::sleep(Duration::from_millis(200));
        }
    }

    // The radio itself
    b.ssh.change_bluetooth(&root, "off", "", "").unwrap();
    assert!(!is(&b, &d, MOUSE, "Connected"));
    assert_eq!(change("connect", MOUSE, "").unwrap_err(), said!("said.bluetoothOff"));
    b.ssh.change_bluetooth(&root, "on", "", "").unwrap();
    change("connect", MOUSE, "").unwrap();
    docker(&["exec", &spare.0, "systemctl", "stop", "bluetooth"]);
    let since = Instant::now();
    let text = b.ssh.bluetooth(&d).unwrap();
    assert!(text.contains("service:inactive") && !text.contains("objects:") && since.elapsed() < Duration::from_secs(5), "{text}");
    b.ssh.change_bluetooth(&root, "start", "", "").unwrap();
    assert!(b.ssh.bluetooth(&d).unwrap().contains("objects:"));

    // Right after the device started, the service is still starting too. That is not a stopped one
    docker(&["exec", &spare.0, "sh", "-ec", "
        mkdir -p /run/systemd/system/bluetooth.service.d
        printf '[Service]\\nExecStartPre=/bin/sleep 2\\n' > /run/systemd/system/bluetooth.service.d/slow.conf
        systemctl daemon-reload; systemctl restart --no-block bluetooth
        until [ \"$(systemctl is-active bluetooth)\" = activating ]; do sleep .05; done"]);
    let text = b.ssh.bluetooth(&d).unwrap();
    assert!(text.contains("service:active\n") && text.contains("objects:"), "{text}");

    // No bluetoothctl stays behind
    assert_eq!(docker(&["exec", &spare.0, "sh", "-c", "pgrep -c bluetoothctl || true"]), "0");
}

/// Debian 12 has bluetoothctl 5.66, which prints its signs in another way.
#[test]
fn understands_the_older_program_too() {
    let b = Bench::new("bluetooth-old");
    let d = b.trusted("fake-pi-old");
    for address in [KEYBOARD, PHONE] {
        let _ = b.ssh.change_bluetooth(&d, "forget", address, ""); // left from a test that failed
    }
    let (steps, end) = pair(&b, &d, KEYBOARD, "");
    end.unwrap();
    let code = |typed| Step::Type { code: "048213".into(), typed };
    assert_eq!(steps, [Step::Pairing, code(0), code(3), Step::Connecting, Step::Done { connected: true, why: None }]);
    let (steps, end) = pair(&b, &d, PHONE, "no");
    assert_eq!(steps, [Step::Pairing, Step::Same { code: "007391".into() }]);
    assert!(end.is_err());
    b.ssh.change_bluetooth(&d, "forget", KEYBOARD, "").unwrap();
    let _ = b.ssh.change_bluetooth(&d, "forget", VISITOR, "");
    let (steps, end) = be_visible(&b, &d, "yes");
    end.unwrap();
    assert_eq!(steps, [Step::Visible, Step::Guest { address: VISITOR.into(), name: Some("Redmi Note 9".into()) }, Step::Same { code: "123456".into() }, Step::Done { connected: false, why: None }]);
    b.ssh.change_bluetooth(&d, "forget", VISITOR, "").unwrap();
}
