//! Shared by the tests that need the stand-in Pis. Start them first: `pnpm fake-pi`.

use pi_remote::devices::{from_ssh_config, Device};
use pi_remote::ssh::{How, Ssh, SshError};
use pi_remote::store::{Staged, Web};
use pi_remote::upload::Job;
use pi_remote::{flue, stoker};
use std::fs;
use std::path::{Path, PathBuf};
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
        // Tries the ways of the other systems: the client inside the app, and a connection for each session.
        for (name, how) in [("PI_REMOTE_TEST_OWN", How::Own), ("PI_REMOTE_TEST_APART", How::Apart)] {
            if std::env::var_os(name).is_some() {
                ssh.how = how;
            }
        }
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

/// A stand-in of its own, because joining another network or a restart cuts it off for a while.
#[allow(dead_code)]
pub struct Spare(pub String);

#[allow(dead_code)]
pub fn docker(args: &[&str]) -> String {
    let out = std::process::Command::new("docker").args(args).output().unwrap();
    assert!(out.status.success(), "docker {args:?}: {}", String::from_utf8_lossy(&out.stderr));
    String::from_utf8_lossy(&out.stdout).trim().to_string()
}

#[allow(dead_code)]
impl Spare {
    pub fn start(b: &Bench) -> Self {
        Self::start_as(b, "pi-remote-fake-pi")
    }

    /// `image` is one of those that test/fake-pi/up.sh builds.
    pub fn start_as(b: &Bench, image: &str) -> Self {
        Self::start_with(b, image, &[])
    }

    /// `more` goes to `docker run`, such as another port to open.
    pub fn start_with(b: &Bench, image: &str, more: &[&str]) -> Self {
        let mocks = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../test/fake-pi");
        let name = format!("pi-remote-test-{}-{}", std::process::id(), b.dir.file_name().unwrap().to_string_lossy());
        docker(&[&["run", "-d", "--rm", "--name", &name, "--privileged", "--cgroupns=private", "--tmpfs", "/run", "--tmpfs", "/run/lock", "-p", "127.0.0.1::22"], more, &[image]].concat());
        let spare = Spare(name);
        let name = &spare.0;
        for file in ["nmcli", "timedatectl", "date", "systemctl", "bluetoothd", "reboot"] {
            docker(&["cp", "-q", &mocks.join(file).display().to_string(), &format!("{name}:/usr/local/bin/{file}")]);
        }
        let key = std::fs::read_to_string(mocks.join(".run/key.pub")).unwrap();
        docker(&["exec", name, "sh", "-ec", "
            mkdir -p /etc/NetworkManager/system-connections
            echo \"$1\" > /home/pi/.ssh/authorized_keys; chown pi:pi /home/pi/.ssh/authorized_keys; chmod 600 /home/pi/.ssh/authorized_keys
            echo 'PerSourcePenalties no' > /etc/ssh/sshd_config.d/tests.conf
            mkdir -p /run/sshd; /usr/sbin/sshd -t 2>/dev/null || rm /etc/ssh/sshd_config.d/tests.conf # an older one does not know it
            n=0; until systemctl is-active -q ssh || [ $n = 60 ]; do sleep .5; n=$((n + 1)); done
            systemctl restart ssh; nmcli", "sh", key.trim()]);
        let port = docker(&["port", name, "22/tcp"]);
        let config = std::fs::read_to_string(b.dir.join("config")).unwrap();
        let first = config.split("\nHost ").next().unwrap().replace("Host fake-pi\n", "Host spare\n");
        std::fs::write(b.dir.join("config"), format!("{}\n\n{config}", first.replace("Port 2222", &format!("Port {}", port.rsplit(':').next().unwrap())))).unwrap();
        spare
    }
}

impl Drop for Spare {
    fn drop(&mut self) {
        let _ = std::process::Command::new("docker").args(["rm", "-f", &self.0]).output();
    }
}

/// The Store in test/store, which scripts/get-store.mjs fills. No test needs the internet.
#[allow(dead_code)]
pub struct Shelf;

#[allow(dead_code)]
impl Shelf {
    fn dir() -> PathBuf {
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../test/store").canonicalize().expect("get the Store first: node scripts/get-store.mjs")
    }

    pub fn read(name: &str) -> Vec<u8> {
        fs::read(Self::dir().join(name)).unwrap_or_else(|e| panic!("{name}: {e}. Run node scripts/get-store.mjs"))
    }

    pub fn key() -> String {
        String::from_utf8(Self::read("store.pub")).unwrap()
    }

    /// The program for the chip of the mock Pi.
    pub fn program(id: &str) -> Vec<u8> {
        let catalog: serde_json::Value = serde_json::from_slice(&Self::read("catalog.json")).unwrap();
        let list: serde_json::Value = serde_json::from_str(catalog["list"].as_str().unwrap()).unwrap();
        let app = list["apps"].as_array().unwrap().iter().find(|a| a["id"] == id).unwrap();
        Self::read(app["files"]["arm64"]["name"].as_str().unwrap())
    }
}

impl Web for Shelf {
    fn text(&self, address: &str) -> Result<String, String> {
        Ok(String::from_utf8(Self::read(address.rsplit('/').next().unwrap())).unwrap())
    }

    fn file(&self, address: &str, size: u64, to: &Path, _job: &Job, got: &dyn Fn(u64)) -> Result<(), String> {
        fs::write(to, Self::read(address.rsplit('/').next().unwrap())).unwrap();
        got(size);
        Ok(())
    }
}

/// Puts programs on a device without the list, also broken ones.
#[allow(dead_code)]
pub trait Programs {
    fn stoker_install(&self, root: &Device) -> Result<stoker::State, SshError>;
    fn stoker_put(&self, root: &Device, program: &[u8]) -> Result<(), SshError>;
    fn flue_install(&self, root: &Device, http: u16, https: u16, moves: &[serde_json::Value]) -> Result<flue::State, SshError>;
    fn flue_put(&self, root: &Device, program: &[u8], http: u16, https: u16, moves: &[serde_json::Value]) -> Result<(), SshError>;
}

fn send(ssh: &Ssh, root: &Device, program: &[u8]) -> Result<Staged, SshError> {
    use sha2::Digest;
    let sum: String = sha2::Sha256::digest(program).iter().map(|b| format!("{b:02x}")).collect();
    ssh.stage(&Device { run_as: None, ..root.clone() }, &Job::default(), program, &sum, |_| ())
}

impl Programs for Ssh {
    fn stoker_install(&self, root: &Device) -> Result<stoker::State, SshError> {
        self.stoker_put(root, &Shelf::program("stoker"))?;
        self.stoker_state(&Device { run_as: None, ..root.clone() })
    }
    fn stoker_put(&self, root: &Device, program: &[u8]) -> Result<(), SshError> {
        self.stoker_take(root, &send(self, root, program)?)
    }
    fn flue_install(&self, root: &Device, http: u16, https: u16, moves: &[serde_json::Value]) -> Result<flue::State, SshError> {
        self.flue_put(root, &Shelf::program("flue"), http, https, moves)?;
        self.flue_state(&Device { run_as: None, ..root.clone() })
    }
    fn flue_put(&self, root: &Device, program: &[u8], http: u16, https: u16, moves: &[serde_json::Value]) -> Result<(), SshError> {
        self.flue_take(root, &send(self, root, program)?, http, https, moves)
    }
}
