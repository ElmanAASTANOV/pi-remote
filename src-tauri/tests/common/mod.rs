//! Shared by the tests that need the stand-in Pis. Start them first: `pnpm fake-pi`.

use pi_remote::devices::{from_ssh_config, Device};
use pi_remote::ssh::Ssh;
use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;

fn run_dir() -> PathBuf {
    let dir = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../test/fake-pi/.run").canonicalize();
    dir.expect("start the stand-in Pis first: pnpm fake-pi")
}

/// Each test gets its own config, known hosts and sockets, so they can run side by side.
pub struct Bench {
    pub dir: PathBuf,
    pub ssh: Ssh,
    /// Folders on `fake-pi` to remove at the end, also when the test fails.
    pub litter: Mutex<Vec<String>>,
}

const REMOVE: &str = r#"
for d do
  n=${d##*/pi-remote-test-}
  case $d in
    "/tmp/pi-remote-test-$n") sudo -n rm -rf -- "/tmp/pi-remote-test-${n:?}" ;;
    "/home/pi/pi-remote-test-$n") sudo -n rm -rf -- "/home/pi/pi-remote-test-${n:?}" ;;
    "/dev/shm/pi-remote-test-$n") sudo -n rm -rf -- "/dev/shm/pi-remote-test-${n:?}" ;;
  esac
done"#;

impl Bench {
    pub fn new(name: &str) -> Self {
        let dir = PathBuf::from(format!("/tmp/pr-{}-{name}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let config = fs::read_to_string(run_dir().join("ssh_config")).unwrap();
        let shared = run_dir().join("known_hosts").display().to_string();
        let own = dir.join("known_hosts").display().to_string();
        fs::write(dir.join("config"), config.replace(&shared, &own)).unwrap();
        let mut ssh = Ssh::new(Some(dir.join("config")), dir.join("s")).unwrap();
        ssh.logins.helper = env!("CARGO_BIN_EXE_pi-remote").into();
        Bench { dir, ssh, litter: Mutex::default() }
    }

    pub fn device(&self, name: &str) -> Device {
        let all = from_ssh_config(&self.dir.join("config"), &self.dir);
        all.into_iter().find(|d| d.name == name).unwrap()
    }

    pub fn trusted(&self, name: &str) -> Device {
        let device = self.device(name);
        self.ssh.scan_host_key(&device).unwrap().trust().unwrap();
        device
    }
}

impl Drop for Bench {
    fn drop(&mut self) {
        let litter = std::mem::take(self.litter.get_mut().unwrap_or_else(|e| e.into_inner()));
        if !litter.is_empty() {
            let names: Vec<&str> = litter.iter().map(String::as_str).collect();
            let _ = self.ssh.script(&self.device("fake-pi"), REMOVE, &names, b"");
        }
        for device in from_ssh_config(&self.dir.join("config"), &self.dir) {
            self.ssh.disconnect(&device);
        }
        let _ = fs::remove_dir_all(&self.dir);
    }
}

/// Runs a command on the device as the signed-in user and returns what it prints.
#[allow(dead_code)] // not every test file uses it
pub fn on_pi(bench: &Bench, script: &str, args: &[&str]) -> String {
    let device = bench.device("fake-pi");
    let out = bench.ssh.script(&device, script, args, b"").unwrap();
    assert!(out.status.success(), "{script}: {}", String::from_utf8_lossy(&out.stderr));
    String::from_utf8_lossy(&out.stdout).trim_end_matches('\n').to_string()
}

/// A trusted device with a new, empty folder of its own.
#[allow(dead_code)]
pub fn setup(name: &str) -> (Bench, Device, String) {
    let bench = Bench::new(name);
    let device = bench.trusted("fake-pi");
    let folder = on_pi(&bench, "\nmktemp -d /tmp/pi-remote-test-XXXXXX", &[]);
    bench.litter.lock().unwrap().push(folder.clone());
    (bench, device, folder)
}
