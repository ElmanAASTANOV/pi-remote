//! A new speed for the processor of a stand-in Pi: on trial, kept, given up, and never more than allowed.

mod common;

use common::{docker, Bench, Spare};
use pi_remote::devices::{Device, RunAs};
use pi_remote::said;
use std::time::{Duration, Instant};

const BOOT: &str = "/boot/firmware";

fn wait_for(b: &Bench, d: &Device, before: &str) {
    let since = Instant::now();
    while !b.ssh.came_back(d, before).unwrap_or(false) {
        assert!(since.elapsed() < Duration::from_secs(40), "it does not come back");
        std::thread::sleep(Duration::from_millis(500));
    }
}

#[test]
fn a_new_speed_is_tried_first() {
    let b = Bench::new("speed");
    let spare = Spare::start(&b);
    let on = |script: &str| docker(&["exec", &spare.0, "sh", "-c", script]);
    let d = b.trusted("spare");
    let root = Device { run_as: Some(RunAs { user: "root".into(), password: None }), ..d.clone() };

    // The stand-in says that it is a Zero 2 W
    assert_eq!(b.ssh.speed(&d).unwrap(), None, "no Raspberry Pi, no offer");
    on("mount -t tmpfs none /sys/firmware; mkdir -p /sys/firmware/devicetree/base; printf 'Raspberry Pi Zero 2 W Rev 1.0\\000' > /sys/firmware/devicetree/base/model");
    let setup = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../test/fake-pi/speed.sh");
    docker(&["cp", "-q", &setup.display().to_string(), &format!("{}:/usr/local/bin/speed.sh", spare.0)]);
    on("sh -e /usr/local/bin/speed.sh");
    let old = on(&format!("cat {BOOT}/config.txt"));
    let speed = b.ssh.speed(&d).unwrap().unwrap();
    assert_eq!((speed.normal, speed.now, speed.percent, speed.trial, speed.obstacle), (1000, 1000, 0, None, None));

    // Never more than 5 percent, and nothing without a trial
    for bad in [0, 6, 50, 4_294_967_295] {
        assert!(b.ssh.try_speed(&root, bad).is_err(), "{bad}");
    }
    assert!(b.ssh.keep_speed(&root).unwrap_err().message.contains("said.deviceDoesNotRun"));
    for refused in [b.ssh.try_speed(&d, 5).map(drop), b.ssh.test_speed(&d).map(drop), b.ssh.drop_trial(&d), b.ssh.normal_speed(&d)] {
        assert_eq!(refused.unwrap_err().message, said!("said.onlyRootMayChange"));
    }
    assert_eq!(on(&format!("ls {BOOT}")), "config.txt");

    // It hangs: the start after that is a normal one, and nothing has changed
    on("mkdir -p /var/lib; echo hangs > /var/lib/fake-speed");
    let before = b.ssh.try_speed(&root, 5).unwrap();
    wait_for(&b, &d, &before);
    let speed = b.ssh.speed(&d).unwrap().unwrap();
    assert_eq!((speed.now, speed.percent, speed.trial), (1000, 0, Some(5)));
    assert!(b.ssh.keep_speed(&root).is_err(), "what did not run can't be kept");
    b.ssh.drop_trial(&root).unwrap();
    assert_eq!((on(&format!("ls {BOOT}")), on(&format!("cat {BOOT}/config.txt"))), ("config.txt".into(), old.clone()));

    // It works
    on("rm /var/lib/fake-speed");
    let before = b.ssh.try_speed(&root, 5).unwrap();
    assert_eq!(on(&format!("cat {BOOT}/config.txt")), old, "the usual start stays as it was");
    wait_for(&b, &d, &before);
    let speed = b.ssh.speed(&d).unwrap().unwrap();
    assert_eq!((speed.now, speed.percent, speed.trial), (1050, 0, Some(5)));
    let since = Instant::now();
    let tested = b.ssh.test_speed(&root).unwrap();
    assert_eq!(tested.problem, None);
    assert!(since.elapsed() > Duration::from_secs(18), "{:?}", since.elapsed());
    b.ssh.keep_speed(&root).unwrap();
    let new = on(&format!("cat {BOOT}/config.txt"));
    assert!(new.starts_with(&old) && new.contains("\n[all]\narm_freq=1050\n") && !new.contains("voltage"), "{new}");
    assert_eq!(on(&format!("ls {BOOT}")), "config.txt\nconfig.txt.before-speed");
    let speed = b.ssh.speed(&d).unwrap().unwrap();
    assert_eq!((speed.normal, speed.now, speed.percent, speed.trial, speed.obstacle), (1000, 1050, 5, None, None));

    // Another one takes its place, and normal means as before
    let before = b.ssh.try_speed(&root, 2).unwrap();
    let trial = on(&format!("cat {BOOT}/tryboot.txt"));
    assert!(trial.contains("arm_freq=1020") && !trial.contains("1050"), "{trial}");
    wait_for(&b, &d, &before);
    b.ssh.normal_speed(&root).unwrap();
    assert_eq!(on(&format!("cat {BOOT}/config.txt")), old);

    // What others have set stays
    on(&format!("printf '\\narm_freq=1200\\r\\n' >> {BOOT}/config.txt"));
    assert!(b.ssh.speed(&d).unwrap().unwrap().obstacle.unwrap().contains("arm_freq=1200"));
    assert!(b.ssh.try_speed(&root, 1).unwrap_err().message.contains("said.somebodySetSpeedBy"));
}
