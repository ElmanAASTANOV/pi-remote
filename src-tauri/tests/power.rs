//! Restarting and shutting down. The mock only plays along: see test/fake-pi/systemctl.

mod common;

use common::{docker, Bench, Spare};
use pi_remote::devices::{Device, RunAs};
use std::time::{Duration, Instant};

#[test]
fn restarts_and_comes_back() {
    let b = Bench::new("power");
    let spare = Spare::start(&b);
    // Without the stand-in, the container would stop for good.
    assert_eq!(docker(&["exec", &spare.0, "sh", "-c", "command -v systemctl"]), "/usr/local/bin/systemctl");
    let pi = b.trusted("spare");
    let admin = Device { run_as: Some(RunAs { user: "root".into(), password: None }), ..pi.clone() };

    assert!(b.ssh.power(&pi, false).unwrap_err().message.contains("said.onlyAdministratorMayRestart"));
    let before = b.ssh.power(&admin, false).unwrap();
    assert_eq!(before.len(), 36, "{before}");

    let began = Instant::now();
    let (mut same, mut away) = (0, 0);
    loop {
        assert!(began.elapsed() < Duration::from_secs(40), "still away");
        match b.ssh.came_back(&pi, &before) {
            Ok(true) => break,
            Ok(false) => same += 1,
            Err(_) => away += 1,
        }
        std::thread::sleep(Duration::from_millis(500));
    }
    assert!(away > 0, "it never went away, but answered {same} times");
    // The usual connection works again at once.
    assert!(b.ssh.probe(&pi).is_ok());

    b.ssh.power(&admin, true).unwrap();
    std::thread::sleep(Duration::from_secs(3));
    assert!(b.ssh.came_back(&pi, &before).is_err());
}
