//! The System Monitor against the stand-in Pis, which run test/fake-pi/busy.sh.

mod common;

use common::{on_pi, setup, Bench};
use pi_remote::devices::{Device, RunAs};
use pi_remote::ssh::ErrorKind;
use pi_remote::upload::Job;
use std::sync::{mpsc, Arc};
use std::time::Duration;

fn root(device: &Device, password: Option<&str>) -> Device {
    Device { run_as: Some(RunAs { user: "root".into(), password: password.map(String::from) }), ..device.clone() }
}

/// Reads `count` readings, then stops the stream.
fn readings(b: &Bench, device: &Device, count: usize) -> Vec<String> {
    let job = Arc::new(Job::default());
    let (tx, rx) = mpsc::channel();
    std::thread::scope(|scope| {
        let watching = scope.spawn(|| b.ssh.watch(device, &job, 1, move |text| drop(tx.send(text))));
        let got = (0..count).map(|_| rx.recv_timeout(Duration::from_secs(8)).expect("a reading")).collect();
        job.stop();
        assert_eq!(watching.join().unwrap().unwrap_err().kind, ErrorKind::Stopped);
        got
    })
}

fn part<'a>(reading: &'a str, name: &str) -> Vec<&'a str> {
    reading.lines().skip_while(|l| *l != format!("@{name}")).skip(1).take_while(|l| !l.starts_with('@')).collect()
}

/// "<number>:<start time>" for a process on the device.
fn process(b: &Bench, number: &str) -> String {
    format!("{number}:{}", on_pi(b, "\ns=$(cat /proc/$1/stat); s=${s##*\") \"}; set -- $s; echo ${20}", &[number]))
}

#[test]
fn streams_readings_and_leaves_nothing_running() {
    let (b, pi, _) = setup("watch");
    let old = b.trusted("fake-pi-old");
    for device in [&pi, &root(&pi, None), &root(&pi, Some("not needed")), &root(&old, Some("raspberry"))] {
        let got = readings(&b, device, 2);
        let own = got[0].lines().next().unwrap().split(' ').nth(1).unwrap().to_string();
        assert!(got[0].starts_with("@start ") && !got[1].contains("@names"), "names come once in three rounds");
        for reading in &got {
            assert!(part(reading, "cpu").len() > 1 && part(reading, "mem").len() > 3 && !part(reading, "net").is_empty());
            assert!(part(reading, "procs").iter().any(|l| l.starts_with("1 (systemd) ")), "{reading}");
        }
        assert!(part(&got[0], "names").iter().any(|l| l.contains("weather: sensor")));
        assert!(part(&got[0], "units").iter().any(|l| l.ends_with("/system.slice/weather.service")));
        // What the GPU says comes as seldom as the names, and what never changes only once
        if device.name == pi.name {
            assert!(part(&got[0], "gpu").contains(&"v3d frequency(46)=300000000") && part(&got[0], "chip").is_empty());
            let chip = part(&got[1], "chip");
            for line in ["ram sdram_freq=450", "ramvolts volt=1.2000V", "reserved gpu=64M", "codec H264=enabled", "codec MPG2=disabled"] {
                assert!(chip.contains(&line), "{chip:?}");
            }
            assert!(chip.iter().any(|l| l.starts_with("firmware Nov 18 2025")) && part(&got[1], "gpu").is_empty());
        }
        if device.run_as.is_some() {
            assert!(part(&got[0], "ports").iter().any(|l| l.contains(":8080") && l.contains("pid=")));
            assert!(got.iter().all(|r| part(r, "sockets").iter().any(|l| l.contains("bytes_received:"))));
            assert!(part(&got[1], "io").iter().any(|l| l.starts_with("/proc/1/io:read_bytes: ")));
            assert!(part(&got[0], "places").iter().any(|l| l.ends_with(" /home/anna")));
        }
        // The script on the device notices at its next line that nobody listens.
        std::thread::sleep(Duration::from_millis(1600));
        let alive = b.ssh.script(&Device { run_as: None, ..device.clone() }, "\n[ -d \"/proc/$1\" ]", &[&own], b"").unwrap();
        assert!(!alive.status.success(), "the script still runs on {}", device.name);
    }
    assert_eq!(b.ssh.watch(&root(&old, None), &Job::default(), 1, |_| {}).unwrap_err().kind, ErrorKind::NeedsPassword);
}

/// To check a password takes a Pi Zero two seconds of its only core.
#[test]
fn checks_the_password_once() {
    let b = Bench::new("watch-once");
    let old = b.trusted("fake-pi-old");
    let checks = || {
        std::thread::sleep(Duration::from_millis(700)); // until the log has it
        let out = b.ssh.script(&old, "\njournalctl -t sudo --no-pager -o cat | grep -c '#012true'", &[], b"").unwrap();
        String::from_utf8_lossy(&out.stdout).trim().parse::<usize>().unwrap()
    };
    let pi = root(&old, Some("raspberry"));
    b.ssh.script(&pi, "\ntrue", &[], b"").unwrap(); // what the app does with a password that somebody typed
    let before = checks();
    readings(&b, &pi, 1);
    readings(&b, &pi, 1);
    assert_eq!(checks(), before, "the password was right already");
    // Another password is another matter, and so is one that nobody tried since the app forgot the device.
    assert_eq!(b.ssh.watch(&root(&old, Some("nope")), &Job::default(), 1, |_| {}).unwrap_err().kind, ErrorKind::WrongPassword);
    b.ssh.forget(&old.id);
    let before = checks();
    readings(&b, &pi, 1);
    assert!(checks() > before);
}

#[test]
fn tells_about_a_process_and_its_logs() {
    let (b, pi, _) = setup("about");
    let admin = root(&pi, None);
    let number = on_pi(&b, "\nsystemctl show -P MainPID weather", &[]);
    let about = b.ssh.process_details(&admin, &process(&b, &number)).unwrap();
    assert_eq!(part(&about, "cwd"), ["/home/pi"]);
    assert_eq!(part(&about, "args")[1], "/usr/local/bin/weather");
    assert!(part(&about, "links").iter().any(|l| l.contains(":8080")));
    assert_eq!(b.ssh.process_details(&admin, &format!("{number}:1")).unwrap_err().kind, ErrorKind::Missing);

    assert!(b.ssh.process_log(&admin, "unit", "weather.service").unwrap().contains(" degrees"));
    assert!(b.ssh.process_log(&admin, "process", &number).unwrap().contains("weather listens"));
    let file = "/home/anna/photo-sync.log";
    assert!(b.ssh.process_log(&admin, "file", file).unwrap().contains("looked for new photos"));
    assert!(b.ssh.process_log(&pi, "file", file).is_err());
    assert_eq!(b.ssh.process_log(&admin, "file", "/nope").unwrap_err().kind, ErrorKind::Missing);
    assert!(b.ssh.process_log(&admin, "unit", "--rotate").is_err());

    let anna = on_pi(&b, "\nsystemctl show -P MainPID photo-sync", &[]);
    let about = b.ssh.process_details(&admin, &process(&b, &anna)).unwrap();
    assert!(part(&about, "files").contains(&"1 /home/anna/photo-sync.log"));
}

#[test]
fn ends_only_the_process_that_was_meant() {
    let (b, pi, _) = setup("end");
    let admin = root(&pi, None);
    let start = |script: &str| process(&b, &on_pi(&b, script, &[]));

    let polite = start("\nsleep 300 >/dev/null 2>&1 & echo $!");
    let (number, _) = polite.split_once(':').unwrap();
    // An old start time means another process had this number before.
    assert_eq!(b.ssh.end_processes(&pi, &[format!("{number}:7")], false).unwrap_err().kind, ErrorKind::Missing);
    assert!(b.ssh.process_details(&pi, &polite).is_ok());
    assert!(b.ssh.end_processes(&pi, &[polite.clone()], false).unwrap().left.is_empty());
    assert_eq!(b.ssh.end_processes(&pi, &[polite], false).unwrap_err().kind, ErrorKind::Missing);

    let stubborn = start("\nsh -c 'trap \"\" TERM; while :; do sleep 1; done' >/dev/null 2>&1 & sleep 0.2; echo $!");
    let left = b.ssh.end_processes(&pi, &[stubborn.clone()], false).unwrap().left;
    assert_eq!(left.len(), 1);
    assert!(b.ssh.end_processes(&pi, &[stubborn], true).unwrap().left.is_empty());

    let theirs = start("\nsudo -n -u anna sh -c 'sleep 300 >/dev/null 2>&1 & echo $!'");
    assert_eq!(b.ssh.end_processes(&pi, &[theirs.clone()], false).unwrap_err().kind, ErrorKind::Denied);
    assert!(b.ssh.end_processes(&admin, &[theirs], false).unwrap().left.is_empty());
    assert!(b.ssh.end_processes(&admin, &["1:0".into()], true).is_err());
}
