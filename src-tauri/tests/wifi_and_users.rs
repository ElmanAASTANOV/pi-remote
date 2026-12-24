//! Saving and joining Wi-Fi networks, and the accounts on the device. The mock's nmcli is made up: see test/fake-pi/nmcli.

mod common;

use common::Bench;
use pi_remote::devices::{Device, RunAs};
use pi_remote::ssh::ErrorKind;
use pi_remote::wifi::{Address, JoinEnd, NewNetwork, WifiEdit};

fn root(device: &Device, password: Option<&str>) -> Device {
    Device { run_as: Some(RunAs { user: "root".into(), password: password.map(String::from) }), ..device.clone() }
}

fn network(name: &str, password: &str) -> NewNetwork {
    NewNetwork { name: name.into(), password: password.into(), only_wpa3: false, hidden: false, auto: true, priority: 0, by_hand: None }
}

const HOME: &str = "11111111-aaaa";

/// A stand-in of its own, because joining another network cuts it off for a while.
struct Spare(String);

fn docker(args: &[&str]) -> String {
    let out = std::process::Command::new("docker").args(args).output().unwrap();
    assert!(out.status.success(), "docker {args:?}: {}", String::from_utf8_lossy(&out.stderr));
    String::from_utf8_lossy(&out.stdout).trim().to_string()
}

impl Spare {
    fn start(b: &Bench) -> Self {
        let mocks = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../test/fake-pi");
        let name = format!("pi-remote-test-{}-{}", std::process::id(), b.dir.file_name().unwrap().to_string_lossy());
        docker(&["run", "-d", "--rm", "--name", &name, "--privileged", "--cgroupns=private", "--tmpfs", "/run", "--tmpfs", "/run/lock", "-p", "127.0.0.1::22", "pi-remote-fake-pi"]);
        let spare = Spare(name);
        let name = &spare.0;
        docker(&["cp", "-q", &mocks.join("nmcli").display().to_string(), &format!("{name}:/usr/local/bin/nmcli")]);
        let key = std::fs::read_to_string(mocks.join(".run/key.pub")).unwrap();
        docker(&["exec", name, "sh", "-ec", "
            mkdir -p /etc/NetworkManager/system-connections
            echo \"$1\" > /home/pi/.ssh/authorized_keys; chown pi:pi /home/pi/.ssh/authorized_keys; chmod 600 /home/pi/.ssh/authorized_keys
            echo 'PerSourcePenalties no' > /etc/ssh/sshd_config.d/tests.conf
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

#[test]
fn saves_and_joins_networks() {
    let b = Bench::new("join");
    let _spare = Spare::start(&b);
    let pi = b.trusted("spare");
    let admin = root(&pi, None);
    let active = || {
        let text = b.ssh.wifi(&pi, false).unwrap();
        text.lines().find(|l| l.starts_with("net:yes")).unwrap_or("").to_string()
    };
    assert_eq!(b.ssh.join_wifi(&admin, HOME, false).unwrap(), JoinEnd::Joined);

    // Only an administrator may do it.
    assert!(b.ssh.save_wifi(&pi, &network("Neighbour", "right-one")).is_err());

    let uuid = b.ssh.save_wifi(&admin, &network("Neighbour", "not it at all")).unwrap();
    assert!(b.ssh.wifi(&pi, false).unwrap().contains(&format!("saved:{uuid}:yes:0:Neighbour:Neighbour")));

    // A wrong password leaves the device where it was.
    assert_eq!(b.ssh.join_wifi(&admin, &uuid, false).unwrap(), JoinEnd::WrongPassword);
    assert!(active().contains("Home"), "{}", active());
    b.ssh.set_wifi_password(&admin, &uuid, "the right & \\one").unwrap();
    assert_eq!(b.ssh.join_wifi(&admin, &uuid, false).unwrap(), JoinEnd::Joined);
    assert!(active().contains("Neighbour"), "{}", active());

    b.ssh.change_wifi(&admin, "manual", &uuid).unwrap();
    assert!(b.ssh.wifi(&pi, false).unwrap().contains(&format!("saved:{uuid}:no:")));

    // From this one the Mac can't reach the device, so it has to come back by itself.
    let cafe = b.ssh.save_wifi(&admin, &network("Cafe guests", "")).unwrap();
    assert_eq!(b.ssh.join_wifi_with(&admin, &cafe, false, "6").unwrap(), JoinEnd::Returned);
    assert!(active().contains("Neighbour"), "{}", active());

    let gone = b.ssh.save_wifi(&admin, &network("Not here", "right-one")).unwrap();
    assert_eq!(b.ssh.join_wifi(&admin, &gone, false).unwrap(), JoinEnd::OutOfReach);

    assert_eq!(b.ssh.join_wifi(&admin, HOME, false).unwrap(), JoinEnd::Joined);
    for id in [&uuid, &cafe, &gone] {
        b.ssh.change_wifi(&admin, "forget", id).unwrap();
    }
    assert_eq!(b.ssh.change_wifi(&admin, "forget", &uuid).unwrap_err().kind, ErrorKind::Missing);
    assert!(!b.ssh.wifi(&pi, false).unwrap().contains("Neighbour:Neighbour"));
}

fn by_hand(address: &str, router: &str) -> Option<Address> {
    Some(Address { address: address.into(), router: router.into(), dns: vec![router.into(), "1.1.1.1".into()] })
}

#[test]
fn shows_and_changes_all_settings() {
    let b = Bench::new("settings");
    let _spare = Spare::start(&b);
    let pi = b.trusted("spare");
    let admin = root(&pi, None);
    let has = |text: &str, lines: &[&str]| lines.iter().for_each(|l| assert!(text.lines().any(|t| t == *l), "{l} is missing in\n{text}"));

    // The one in use comes with the list, so the page needs no second question.
    let known = b.ssh.wifi(&pi, false).unwrap();
    has(&known, &["active:11111111-aaaa", "fact:802-11-wireless.ssid:Home:Net 5G", "fact:ipv4.method:auto", "fact:live.device:wlan0", "fact:IP4.DNS[1]:192.168.1.1"]);
    // Nobody but root gets the password, and it is in no other answer.
    assert_eq!(b.ssh.wifi_password(&admin, HOME).unwrap(), "right-one");
    assert_ne!(b.ssh.wifi_password(&pi, HOME).ok().as_deref(), Some("right-one"));
    assert!(!known.contains("right-one"));

    // Saved only: the device stays where it is.
    let new = NewNetwork { priority: 10, hidden: true, auto: false, by_hand: by_hand("192.168.1.60/24", "192.168.1.1"), ..network("Neighbour", "the right: \\one") };
    let uuid = b.ssh.save_wifi(&admin, &new).unwrap();
    let text = b.ssh.wifi_details(&pi, &uuid).unwrap();
    has(&text, &["fact:connection.autoconnect:no", "fact:connection.autoconnect-priority:10", "fact:802-11-wireless.hidden:yes", "fact:ipv4.method:manual",
        "fact:ipv4.addresses:192.168.1.60/24", "fact:ipv4.gateway:192.168.1.1", "fact:ipv4.dns:192.168.1.1,1.1.1.1", "fact:802-11-wireless-security.key-mgmt:wpa-psk"]);
    assert!(!text.contains("live."), "{text}");
    assert_eq!(b.ssh.wifi_password(&admin, &uuid).unwrap(), "the right: \\one");
    assert!(b.ssh.wifi(&pi, false).unwrap().contains("active:11111111-aaaa"));

    // Changed in place.
    let edit = WifiEdit { password: Some("all right & \\two".into()), hidden: false, auto: true, priority: -10, by_hand: None };
    assert!(b.ssh.edit_wifi(&pi, &uuid, &edit, false).is_err(), "only an administrator may");
    assert_eq!(b.ssh.edit_wifi(&admin, &uuid, &edit, false).unwrap(), uuid);
    has(&b.ssh.wifi_details(&pi, &uuid).unwrap(), &["fact:connection.autoconnect:yes", "fact:connection.autoconnect-priority:-10", "fact:ipv4.method:auto", "fact:ipv4.addresses:"]);
    assert_eq!(b.ssh.wifi_password(&admin, &uuid).unwrap(), "all right & \\two");

    // The device could not keep this one, so the old one must stay.
    let spaced = WifiEdit { password: Some(" right after a space".into()), hidden: false, auto: true, priority: 0, by_hand: None };
    assert!(b.ssh.edit_wifi(&admin, &uuid, &spaced, false).is_err());
    assert!(b.ssh.set_wifi_password(&admin, &uuid, " right after a space").is_err());
    assert_eq!(b.ssh.wifi_password(&admin, &uuid).unwrap(), "all right & \\two");

    // New settings for the network in use are tried on a copy. With a wrong address the device comes back to the old ones.
    let edit = |address, router| WifiEdit { password: None, hidden: false, auto: true, priority: 0, by_hand: by_hand(address, router) };
    let copy = b.ssh.edit_wifi(&admin, HOME, &edit("10.0.0.5/24", "10.0.0.1"), true).unwrap();
    assert_ne!(copy, HOME);
    has(&b.ssh.wifi_details(&pi, &copy).unwrap(), &["fact:connection.autoconnect:no", "fact:ipv4.addresses:10.0.0.5/24"]);
    assert_eq!(b.ssh.wifi_password(&admin, &copy).unwrap(), "right-one");
    assert_eq!(b.ssh.join_wifi_with(&admin, &copy, false, "6").unwrap(), JoinEnd::Returned);
    has(&b.ssh.wifi(&pi, false).unwrap(), &["active:11111111-aaaa", "fact:ipv4.method:auto"]);
    b.ssh.change_wifi(&admin, "forget", &copy).unwrap();

    let copy = b.ssh.edit_wifi(&admin, HOME, &edit("192.168.1.50/24", "192.168.1.1"), true).unwrap();
    assert_eq!(b.ssh.join_wifi(&admin, &copy, false).unwrap(), JoinEnd::Joined);
    has(&b.ssh.wifi(&pi, false).unwrap(), &[&format!("active:{copy}"), "fact:ipv4.addresses:192.168.1.50/24"]);

    assert_eq!(b.ssh.wifi_details(&pi, "99999999-ffff").unwrap_err().kind, ErrorKind::Missing);
    assert!(b.ssh.save_wifi(&admin, &NewNetwork { by_hand: by_hand("192.168.1.60", "x"), ..new }).is_err());
}

fn manages_accounts(b: &Bench, pi: &Device, admin: &Device, name: &str) {
    let line = |name: &str| b.ssh.users(pi).unwrap().lines().find(|l| l.starts_with(&format!("user:{name}:"))).map(String::from);
    let text = b.ssh.users(pi).unwrap();
    assert!(text.contains("me:pi\n") && text.contains("user:root:0:/root:") && !text.contains("user:daemon:"), "{text}");
    assert!(line("anna").is_some());

    assert!(b.ssh.add_user(pi, name, "", "secret 1", false).is_err(), "only an administrator may");
    b.ssh.add_user(admin, name, "Test Person", "secret: 1", true).unwrap();
    let made = line(name).unwrap();
    assert!(made.contains(&format!(":/home/{name}:/bin/bash:")) && made.contains("sudo") && made.ends_with(":Test Person"), "{made}");
    assert_eq!(b.ssh.add_user(admin, name, "", "secret 1", false).unwrap_err().kind, ErrorKind::Exists);
    assert!(b.ssh.add_user(admin, "Bad Name", "", "secret 1", false).is_err());

    b.ssh.set_admin(admin, name, false).unwrap();
    assert!(!line(name).unwrap().contains("sudo"));
    let mark = |d: &Device| b.ssh.script(d, "\ngetent shadow \"$1\"", &[name], b"").map(|o| String::from_utf8_lossy(&o.stdout).into_owned()).unwrap();
    let before = mark(admin);
    b.ssh.set_user_password(admin, name, "another one").unwrap();
    assert_ne!(before, mark(admin));

    // The app must not cut its own way to the device.
    assert!(b.ssh.set_admin(admin, "pi", false).unwrap_err().message.contains("needs this user"));
    assert!(b.ssh.delete_user(admin, "pi", true, true).unwrap_err().message.contains("needs this user"));
    assert!(b.ssh.delete_user(admin, "root", true, true).is_err());

    // Programs that still run are only ended when asked to.
    b.ssh.script(admin, "\nsu -c 'setsid sleep 300 >/dev/null 2>&1 &' -- \"$1\"", &[name], b"").unwrap();
    let busy = b.ssh.delete_user(admin, name, true, false).unwrap_err();
    assert_eq!((busy.kind, busy.message.as_str()), (ErrorKind::Changed, "1"));
    b.ssh.delete_user(admin, name, true, true).unwrap();
    assert!(line(name).is_none());
    assert!(!b.ssh.list_folder(pi, "/home").unwrap().entries.iter().any(|e| e.name == name));
    assert_eq!(b.ssh.delete_user(admin, name, false, false).unwrap_err().kind, ErrorKind::Missing);

    // Keeping the files, and refusing to delete a home folder that is not only this user's.
    b.ssh.add_user(admin, name, "", "secret 1", false).unwrap();
    b.ssh.delete_user(admin, name, false, false).unwrap();
    assert!(b.ssh.list_folder(pi, "/home").unwrap().entries.iter().any(|e| e.name == name));
    b.ssh.script(admin, "\nrm -r -- \"/home/${1:?}\"; useradd -d /home/anna -- \"$1\"", &[name], b"").unwrap();
    assert!(b.ssh.delete_user(admin, name, true, false).unwrap_err().message.contains("not only this user's own"));
    assert!(b.ssh.list_folder(pi, "/home").unwrap().entries.iter().any(|e| e.name == "anna"));
    b.ssh.delete_user(admin, name, false, false).unwrap();
}

#[test]
fn manages_accounts_without_a_password() {
    let b = Bench::new("users");
    let pi = b.trusted("fake-pi");
    manages_accounts(&b, &pi, &root(&pi, None), "tess");
}

#[test]
fn manages_accounts_with_a_password() {
    let b = Bench::new("users-old");
    let pi = b.trusted("fake-pi-old");
    manages_accounts(&b, &pi, &root(&pi, Some("raspberry")), "tess");
}

#[test]
fn measures_what_fills_the_disk() {
    let b = Bench::new("space");
    let pi = b.trusted("fake-pi");
    let text = b.ssh.space(&root(&pi, None), "/").unwrap();
    let kb = |path: &str| text.lines().find_map(|l| l.strip_suffix(&format!("\t{path}"))?.parse::<u64>().ok()).unwrap_or(0);
    assert!(kb("/usr") > 50_000 && kb("/") >= kb("/usr") && kb("/usr/lib") > 1024, "{text}");
    assert_eq!(kb("/proc"), 0);
}
