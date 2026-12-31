//! Date, time and time zone. The mock's clock is made up: see test/fake-pi/timedatectl.

mod common;

use common::Bench;
use pi_remote::devices::{Device, RunAs};
use pi_remote::ssh::now_ms;
use pi_remote::said;

/// Puts the clock and the zone back, also when the test fails.
struct Back;

fn docker(script: &str) -> String {
    let out = std::process::Command::new("docker").args(["exec", "pi-remote-fake-pi-old", "sh", "-c", script]).output().unwrap();
    String::from_utf8_lossy(&out.stdout).trim().to_string()
}

/// All containers share this clock, so nothing here may move it.
fn true_clock_is_right() -> bool {
    (docker("/usr/bin/date +%s").parse::<i64>().unwrap() - now_ms() as i64 / 1000).abs() <= 2
}

impl Drop for Back {
    fn drop(&mut self) {
        docker("rm -rf /var/lib/fake-time; ln -sfn /usr/share/zoneinfo/Etc/UTC /etc/localtime; echo Etc/UTC > /etc/timezone");
        assert!(std::thread::panicking() || true_clock_is_right(), "the test moved the clock of Docker");
    }
}

#[test]
fn sets_zone_and_clock() {
    let b = Bench::new("clock");
    let pi = b.trusted("fake-pi-old");
    // Without the stand-in, this test would change the clock of Docker.
    assert_eq!(docker("command -v timedatectl"), "/usr/local/bin/timedatectl", "run test/fake-pi/start.sh first");
    assert!(true_clock_is_right(), "the clock of Docker is off, so this test can't tell anything");
    let _back = Back;
    docker("rm -rf /var/lib/fake-time");
    let admin = Device { run_as: Some(RunAs { user: "root".into(), password: Some("raspberry".into()) }), ..pi.clone() };
    let fact = |name: &str| {
        let text = b.ssh.time_facts(&pi, true).unwrap();
        text.lines().find_map(|l| l.strip_prefix(&format!("{name}:")).map(String::from)).unwrap_or_default()
    };
    let off = || fact("now").split('.').next().unwrap().parse::<i64>().unwrap() - now_ms() as i64 / 1000;

    let all = b.ssh.time_facts(&pi, true).unwrap();
    assert!(all.contains("\nNTP:yes\n") && all.contains("CanNTP:yes") && all.contains("\ntz:Europe/Berlin\n"), "{all}");
    assert!(all.lines().last().unwrap().starts_with("now:"));
    let few = b.ssh.time_facts(&pi, false).unwrap();
    assert_eq!(few.lines().count(), 2, "{few}");
    assert!(off().abs() <= 2);

    // cron has to start again, or it keeps the old zone.
    let cron = docker("systemctl show -p MainPID --value cron");
    b.ssh.set_time_zone(&admin, "Asia/Tokyo").unwrap();
    assert_eq!(fact("zone"), "Asia/Tokyo");
    assert!(fact("now").ends_with(" +0900"));
    assert_eq!(docker("cat /etc/timezone"), "Asia/Tokyo");
    assert_ne!(docker("systemctl show -p MainPID --value cron"), cron);
    assert!(b.ssh.probe(&pi).unwrap().text.contains("zoneinfo/Asia/Tokyo"));
    assert_eq!(b.ssh.set_time_zone(&admin, "Asia/Nowhere").unwrap_err().message, said!("said.deviceDoesNotKnow"));
    assert!(b.ssh.set_time_zone(&pi, "Europe/Berlin").is_err(), "only an administrator may do it");
    assert_eq!(fact("zone"), "Asia/Tokyo");

    // By hand only while the internet does not set it. The time counts in the device's own zone.
    assert!(b.ssh.set_clock(&admin, Some("2030-05-06 07:08:00")).unwrap_err().message.contains("said.deviceSetsItsTime"));
    b.ssh.set_auto_time(&admin, false).unwrap();
    assert_eq!(fact("NTP"), "no");
    b.ssh.set_clock(&admin, Some("2030-05-06 07:08:00")).unwrap();
    let there = docker("date '+%Y-%m-%d %H:%M'");
    assert!(there == "2030-05-06 07:08" || there == "2030-05-06 07:09", "{there}");
    assert!(b.ssh.set_clock(&admin, Some("2039-01-01 00:00:00")).is_err());

    b.ssh.set_clock(&admin, None).unwrap();
    assert!(off().abs() <= 2, "{}", off());

    b.ssh.set_clock(&admin, Some("2030-05-06 07:08:00")).unwrap();
    b.ssh.set_auto_time(&admin, true).unwrap();
    assert_eq!(fact("NTP"), "yes");
    assert!(off().abs() <= 2);
}
