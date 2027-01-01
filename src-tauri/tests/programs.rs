//! Apps from the Store that bring a program: tools, which run for one question, and services, which Stoker runs. The apps here
//! are made up, and their programs are small scripts. If test/store has real ones, those run too.
//! All of the Store on a machine of its own, such as Debian in QEMU on another processor. Everything on it may get lost:
//! PI_REMOTE_VM=2250 cargo test --test programs -- --ignored    (its port of SSH on 127.0.0.1)

mod common;

use common::{docker, Bench, Programs, Shelf, Spare};
use pi_remote::devices::{Device, RunAs};
use pi_remote::program::Asked;
use pi_remote::ssh::ErrorKind;
use pi_remote::store::{Store, Web};
use pi_remote::upload::Job;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::Duration;

const TOOL: &str = r#"#!/bin/sh
[ "$1" = version ] && { echo 0.1.0; exit; }
read -r q
case $q in
  *'"boom"'*) echo '{"error":{"kind":"missing","message":"The file is gone"}}' >&2; exit 1 ;;
  *'"large"'*) head -c 3000000 /dev/zero | tr '\0' x; exit ;;
  *'"half"'*) seq 1 5000; echo '{"error":{"kind":"changed","message":"It changed"}}' >&2; exit 1 ;;
  *'"save"'*) seq 1 200000; exit ;;
  *'"slow"'*) while :; do seq 1 1000; sleep 0.2; done ;;
esac
printf '{"ok":{"file":"%s","asked":%s,"as":"%s"}}\n' "$1" "$q" "$(id -un)"
"#;

const SERVICE: &str = r#"#!/bin/sh
case $1 in
  version) echo 0.1.0; exit ;;
  window)
    read -r q
    [ -e "$DATA/runs" ] || { echo '{"error":{"kind":"stopped","message":"It does not run"}}'; exit; }
    case $q in *'"follow"'*) echo '{"ok":1}'; echo '{"ok":2}'; cat > /dev/null; echo x >> /tmp/ended; exit ;; esac
    printf '{"ok":%s}\n' "$(cat "$DATA/runs")"; exit ;;
esac
trap 'rm -f "$DATA/runs"; exit 0' TERM
printf '{"port":%s,"owner":"%s","as":"%s","version":"@VERSION@"}' "$PORT" "$OWNER" "$(id -un)" > "$DATA/runs"
while :; do sleep 0.1; done
"#;

struct Made {
    entry: Value,
    package: Vec<u8>,
}

fn hex(bytes: &[u8]) -> String {
    Sha256::digest(bytes).iter().map(|b| format!("{b:02x}")).collect()
}

/// As scripts/build.mjs of pi-remote-apps makes them.
fn make(id: &str, kind: &str, version: &str, program: Option<&str>, more: Value) -> Made {
    let page = b"<!doctype html><title>x</title>";
    let sum = { let mut all = Sha256::new(); all.update(format!("index.html\n{}\n", page.len())); all.update(page); all.finalize().iter().map(|b| format!("{b:02x}")).collect::<String>() };
    let mut entry = json!({ "id": id, "name": format!("Made {id}"), "about": "x", "version": version, "type": kind, "pi-remote": "0.21.0", "needs": if kind == "service" { vec!["stoker"] } else { vec![] }, "may": [], "icon": "<svg/>", "sum": sum });
    entry.as_object_mut().unwrap().extend(more.as_object().unwrap().clone());
    let mut all = tar::Builder::new(flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::fast()));
    let mut add = |name: &str, bytes: &[u8], mode: u32| {
        let mut head = tar::Header::new_ustar();
        head.set_size(bytes.len() as u64);
        head.set_mode(mode);
        all.append_data(&mut head, name, bytes).unwrap();
    };
    add("app.json", format!("{entry}\n").as_bytes(), 0o644);
    add("window/index.html", page, 0o644);
    if let Some(program) = program {
        add("program", program.replace("@VERSION@", version).as_bytes(), 0o755);
    }
    let package = all.into_inner().unwrap().finish().unwrap();
    let file = json!({ "name": format!("{id}-{version}.tar.gz"), "size": package.len(), "sha256": hex(&package) });
    entry["files"] = json!({ "arm": file, "arm64": file, "amd64": file });
    Made { entry, package }
}

/// The made-up apps, and Stoker from the real Store.
struct Stall(BTreeMap<String, Vec<u8>>);
impl Web for Stall {
    fn text(&self, address: &str) -> Result<String, String> {
        Ok(String::from_utf8(self.0[address.rsplit('/').next().unwrap()].clone()).unwrap())
    }
    fn file(&self, address: &str, size: u64, to: &Path, _: &Job, got: &dyn Fn(u64)) -> Result<(), String> {
        std::fs::write(to, &self.0[address.rsplit('/').next().unwrap()]).unwrap();
        got(size);
        Ok(())
    }
}

fn stall(b: &Bench, name: &str, apps: Vec<Made>) -> Store {
    use ring::signature::{Ed25519KeyPair, KeyPair};
    let pair = Ed25519KeyPair::from_seed_unchecked(&[7; 32]).unwrap();
    let text = |bytes: &[u8]| base64::Engine::encode(&base64::engine::general_purpose::STANDARD, bytes);
    let list = json!({ "format": 1, "number": 1, "made": "2026-12-31T00:00:00Z", "apps": apps.iter().map(|a| a.entry.clone()).collect::<Vec<_>>() }).to_string();
    let mut files: BTreeMap<_, _> = apps.into_iter().map(|a| (a.entry["files"]["arm"]["name"].as_str().unwrap().to_string(), a.package)).collect();
    files.insert("catalog.json".into(), json!({ "list": list, "signature": text(pair.sign(list.as_bytes()).as_ref()) }).to_string().into_bytes());
    let store = Store::new(b.dir.join(name), "x/", &text(pair.public_key().as_ref()), Box::new(Stall(files)));
    store.list(true).unwrap();
    store
}

fn root(device: &Device, password: Option<&str>) -> Device {
    Device { run_as: Some(RunAs { user: "root".into(), password: password.map(String::from) }), ..device.clone() }
}
fn asked(app: &str, kind: &str, file: Option<&str>, name: &str) -> Asked {
    Asked { app: app.into(), kind: kind.into(), file: file.map(String::from), question: json!({ "do": name }).to_string() }
}
fn ok(text: &str) -> Value {
    serde_json::from_str::<Value>(text).unwrap()["ok"].take()
}

fn a_tool(b: &Bench, pi: &Device, me: &Device) {
    let get = |store: &Store, id: &str| store.get(&b.ssh, me, &Job::default(), id, None, &|_| ());
    let store = stall(b, "tools", vec![
        make("peek", "tool", "0.1.0", Some(TOOL), json!({ "opens": ["db"] })),
        make("empty", "tool", "0.1.0", None, json!({})),
        make("broken", "tool", "0.1.0", Some("\u{7f}ELF nonsense"), json!({})),
    ]);
    assert_eq!(store.list(false).unwrap().apps[0].opens, ["db"]);
    get(&store, "peek").unwrap();
    assert!(get(&store, "empty").unwrap_err().message.contains("said.noApp"));
    assert!(get(&store, "broken").unwrap_err().message.contains("said.itsProgramDoesNot"));
    let there = b.ssh.store_there(pi).unwrap();
    assert_eq!((there.apps.len(), there.apps[0]["opens"][0].as_str()), (1, Some("db")));
    let mode = b.ssh.script(pi, "\nstat -c '%U %a' /usr/local/lib/pi-remote/apps/peek/program /usr/local/lib/pi-remote/apps/peek/app.json", &[], b"").unwrap();
    assert_eq!(String::from_utf8_lossy(&mode.stdout), "root 755\nroot 644\n");

    // It runs as whoever looks, and gets the file as it is called.
    let answer = ok(&b.ssh.app_ask(pi, &asked("peek", "tool", Some("/tmp/it's a $(reboot) file.db"), "tables")).unwrap());
    assert_eq!((answer["file"].as_str(), answer["asked"]["do"].as_str(), answer["as"].as_str()), (Some("/tmp/it's a $(reboot) file.db"), Some("tables"), Some("pi")));
    assert_eq!(ok(&b.ssh.app_ask(me, &asked("peek", "tool", None, "x")).unwrap())["as"], "root");
    let gone = b.ssh.app_ask(pi, &asked("peek", "tool", None, "boom")).unwrap_err();
    assert_eq!((gone.kind, gone.message.as_str()), (ErrorKind::Missing, "The file is gone"));
    assert!(b.ssh.app_ask(pi, &asked("peek", "tool", None, "large")).unwrap_err().message.contains("said.tooMuchShowAt"));
    assert_eq!(b.ssh.app_ask(pi, &asked("nobody", "tool", None, "x")).unwrap_err().kind, ErrorKind::Missing);

    // What it writes lands in a new file, and nothing takes the place of another one.
    let to = b.dir.join("downloads");
    std::fs::create_dir_all(&to).unwrap();
    let save = |name: &str, job: &Job| b.ssh.app_save(pi, job, 7, &asked("peek", "tool", None, name), &to, "all: rows.csv", |_| ());
    let all: String = (1..=200_000).map(|n| format!("{n}\n")).collect();
    let first = save("save", &Job::default()).unwrap();
    assert_eq!((first.file_name().unwrap().to_str(), std::fs::read_to_string(&first).unwrap() == all), (Some("all- rows.csv"), true));
    assert_eq!(save("save", &Job::default()).unwrap().file_name().unwrap(), "all- rows 2.csv");
    let half = save("half", &Job::default()).unwrap_err();
    assert_eq!((half.kind, half.message.as_str()), (ErrorKind::Changed, "It changed"));
    let job = Arc::new(Job::default());
    let stops = Arc::clone(&job);
    std::thread::spawn(move || { std::thread::sleep(Duration::from_millis(900)); stops.stop() });
    assert_eq!(save("slow", &job).unwrap_err().kind, ErrorKind::Stopped);
    assert_eq!(std::fs::read_dir(&to).unwrap().count(), 2);

    b.ssh.store_remove(me, "peek").unwrap();
    assert!(b.ssh.store_there(pi).unwrap().apps.is_empty());
    assert_eq!(b.ssh.app_ask(pi, &asked("peek", "tool", None, "x")).unwrap_err().kind, ErrorKind::Missing);
}

fn a_service(b: &Bench, pi: &Device, me: &Device) {
    let how = json!({ "service": { "port": 8095, "memory_limit_mb": 24 } });
    let store = stall(b, "services", vec![make("bell", "service", "0.1.0", Some(SERVICE), how.clone()), make("bell-two", "service", "0.1.0", Some(SERVICE), how.clone())]);
    let get = |store: &Store, id: &str| store.get(&b.ssh, me, &Job::default(), id, None, &|_| ());
    let sh = |script: &str| { let out = b.ssh.script(me, script, &[], b"").unwrap(); String::from_utf8_lossy(&out.stdout).trim().to_string() };
    let call = |request: Value| b.ssh.stoker_call(me, &request);
    let bell = |name: &str| b.ssh.app_ask(pi, &asked("bell", "service", None, name)).unwrap();
    let left = "\nls -d /usr/local/lib/pi-remote/apps/bell /var/lib/pi-remote/bell /etc/stoker/services/bell.toml 2>/dev/null; id -un app-bell 2>/dev/null; true";

    assert!(get(&store, "bell").unwrap_err().message.contains("said.needsWhichNotOn"));
    b.ssh.stoker_install(me).unwrap();

    // A service of the user with this name stays as it is.
    call(json!({ "do": "save", "new": true, "config": { "name": "bell", "runner": "program", "entry": "x", "user": "pi" } })).unwrap();
    assert!(get(&store, "bell").unwrap_err().message.contains("said.youHaveServiceCalled"));
    call(json!({ "do": "remove", "name": "bell", "files": true })).unwrap();
    assert_eq!(sh(left), "");

    get(&store, "bell").unwrap();
    assert_eq!(sh("\nstat -c '%U %a' /var/lib/pi-remote/bell"), "app-bell 711");
    let config = call(json!({ "do": "get", "name": "bell" })).unwrap();
    assert_eq!((config["user"].as_str(), config["autostart"].as_bool(), config["restart"].as_str(), config["memory_limit_mb"].as_u64(), config["title"].as_str()), (Some("app-bell"), Some(false), Some("on-failure"), Some(24), Some("Made bell")));
    // Nothing runs before the user wants it.
    assert!(bell("state").contains("stopped"));

    call(json!({ "do": "start", "name": "bell" })).unwrap();
    std::thread::sleep(Duration::from_millis(500));
    let state = ok(&bell("state"));
    assert_eq!((state["port"].as_u64(), state["as"].as_str(), state["owner"].as_str().unwrap()), (Some(8095), Some("app-bell"), on_spare(b, pi, "\nid -u").as_str()));

    // The window follows it, and its end ends the program there too.
    let (heard, job) = (Mutex::new(String::new()), Job::default());
    std::thread::scope(|scope| {
        let follows = scope.spawn(|| b.ssh.app_follow(pi, &job, &asked("bell", "service", None, "follow"), |text| heard.lock().unwrap().push_str(&text)));
        std::thread::sleep(Duration::from_millis(1200));
        job.stop();
        assert_eq!(follows.join().unwrap().unwrap_err().kind, ErrorKind::Stopped);
    });
    assert_eq!(*heard.lock().unwrap(), "{\"ok\":1}\n{\"ok\":2}\n");
    std::thread::sleep(Duration::from_millis(500));
    assert_eq!(sh("\ncat /tmp/ended"), "x");

    // Another one wants the same port and gets the next.
    get(&store, "bell-two").unwrap();
    assert_eq!(call(json!({ "do": "get", "name": "bell-two" })).unwrap()["ports"], json!([8096]));

    // A new version begins again if it runs, with the settings that the user made.
    let mut mine = call(json!({ "do": "get", "name": "bell" })).unwrap();
    mine["ports"] = json!([8100]);
    call(json!({ "do": "save", "config": mine })).unwrap();
    let newer = stall(b, "newer", vec![make("bell", "service", "0.2.0", Some(SERVICE), how.clone()), make("bell-two", "service", "0.2.0", Some(SERVICE), how)]);
    get(&newer, "bell").unwrap();
    get(&newer, "bell-two").unwrap();
    std::thread::sleep(Duration::from_millis(800));
    let state = ok(&bell("state"));
    assert_eq!((state["port"].as_u64(), state["version"].as_str()), (Some(8100), Some("0.2.0")));
    let list = call(json!({ "do": "list" })).unwrap();
    let phase = |name: &str| list["services"].as_array().unwrap().iter().find(|s| s["name"] == name).unwrap()["phase"].clone();
    assert_eq!((phase("bell"), phase("bell-two")), (json!("running"), json!("stopped")));

    // It goes while it runs, with its user and its data.
    b.ssh.store_remove(me, "bell").unwrap();
    assert_eq!(sh(left), "");
    b.ssh.store_remove(me, "bell-two").unwrap();
    assert_eq!(sh("\nls -A /var/lib/pi-remote /usr/local/lib/pi-remote 2>/dev/null; grep -c ^app- /etc/passwd /etc/group; ls /etc/stoker/services"), "/etc/passwd:0\n/etc/group:0");
}

fn on_spare(b: &Bench, pi: &Device, script: &str) -> String {
    String::from_utf8_lossy(&b.ssh.script(pi, script, &[], b"").unwrap().stdout).trim().to_string()
}

#[test]
fn a_tool_answers_saves_and_goes() {
    let b = Bench::new("tool");
    let _spare = Spare::start(&b);
    let pi = b.trusted("spare");
    a_tool(&b, &pi, &root(&pi, None));
}

#[test]
fn a_service_runs_in_stoker_as_nobody_else() {
    let b = Bench::new("service");
    let _spare = Spare::start(&b);
    let pi = b.trusted("spare");
    a_service(&b, &pi, &root(&pi, None));
}

#[test]
fn both_work_where_sudo_wants_a_password() {
    let b = Bench::new("programs-sudo");
    let _spare = Spare::start_as(&b, "pi-remote-fake-pi-old");
    let pi = b.trusted("spare");
    let me = root(&pi, Some("raspberry"));
    a_tool(&b, &pi, &me);
    a_service(&b, &pi, &me);
}

/// The real ones, once the Store has them.
#[test]
fn the_real_apps_work() {
    let catalog: Value = serde_json::from_slice(&Shelf::read("catalog.json")).unwrap();
    let list = catalog["list"].as_str().unwrap().to_string();
    if !list.contains("\"database-viewer\"") || !list.contains("\"webhook-catcher\"") {
        return eprintln!("test/store does not have them");
    }
    let b = Bench::new("real");
    let spare = Spare::start(&b);
    let pi = b.trusted("spare");
    let me = root(&pi, None);
    let store = Store::new(b.dir.join("store"), "x/", &Shelf::key(), Box::new(Shelf));
    for id in ["database-viewer", "stoker", "webhook-catcher"] {
        store.get(&b.ssh, &me, &Job::default(), id, None, &|_| ()).unwrap();
    }
    // The smallest SQLite file there is: one page, and no table in it.
    let mut page = [0u8; 512];
    page[..24].copy_from_slice(b"SQLite format 3\0\x02\0\x01\x01\0\x40\x20\x20");
    for at in [27, 31, 59, 95] { page[at] = 1; }
    (page[47], page[100], page[105]) = (4, 13, 2);
    assert!(b.ssh.script(&pi, "\ncat > /tmp/empty.db", &[], &page).unwrap().status.success());
    assert_eq!(ok(&b.ssh.app_ask(&pi, &asked("database-viewer", "tool", Some("/tmp/empty.db"), "tables")).unwrap())["tables"], json!([]));

    let window = |question: Value| b.ssh.app_ask(&pi, &Asked { app: "webhook-catcher".into(), kind: "service".into(), file: None, question: question.to_string() }).unwrap();
    assert!(window(json!({ "do": "state" })).contains("\"stopped\""));
    b.ssh.stoker_call(&me, &json!({ "do": "start", "name": "webhook-catcher" })).unwrap();
    std::thread::sleep(Duration::from_millis(700));
    let secret = ok(&window(json!({ "do": "state" })))["secret"].as_str().unwrap().to_string();
    docker(&["exec", &spare.0, "sh", "-c", &format!("printf 'POST /{secret} HTTP/1.1\\r\\nHost: x\\r\\nContent-Length: 2\\r\\n\\r\\nhi' | timeout 3 bash -c 'exec 3<>/dev/tcp/127.0.0.1/8095; cat >&3; head -c 12 <&3'")]);
    let one = ok(&window(json!({ "do": "one", "id": 1 })));
    assert_eq!((one["method"].as_str(), one["text"].as_str()), (Some("POST"), Some("hi")), "{one}");
    for id in ["webhook-catcher", "database-viewer"] {
        b.ssh.store_remove(&me, id).unwrap();
    }
    assert!(b.ssh.store_there(&pi).unwrap().apps.is_empty());
    assert_eq!(on_pi_user(&b, &pi), "");
}

#[test]
#[ignore = "needs a machine of its own"]
fn all_of_the_store_runs_there() {
    let b = Bench::new("all");
    let port = std::env::var("PI_REMOTE_VM").expect("PI_REMOTE_VM is the port of its SSH");
    let config = std::fs::read_to_string(b.dir.join("config")).unwrap();
    std::fs::write(b.dir.join("config"), config.replace("Host fake-pi\n", "Host vm\n").replace("Port 2222", &format!("Port {port}"))).unwrap();
    let pi = b.trusted("vm");
    let me = root(&pi, None);
    let store = Store::new(b.dir.join("store"), "x/", &Shelf::key(), Box::new(Shelf));
    let state = b.ssh.stoker_state(&pi).unwrap();
    assert!(state.problem.is_none(), "{state:?}");
    let flue = |d: &Device, program: &pi_remote::store::Staged| b.ssh.flue_take(d, program, 80, 443, &[]);
    store.get(&b.ssh, &me, &Job::default(), "stoker", None, &|_| ()).unwrap();
    store.get(&b.ssh, &me, &Job::default(), "flue", Some(&flue), &|_| ()).unwrap();
    let apps = store.list(false).unwrap().apps;
    for app in apps.iter().filter(|a| a.kind != "system") {
        store.get(&b.ssh, &me, &Job::default(), &app.id, None, &|_| ()).unwrap_or_else(|e| panic!("{}: {e:?}", app.id));
        if app.kind == "service" {
            b.ssh.stoker_call(&me, &json!({ "do": "start", "name": app.id })).unwrap();
        }
        println!("{} {} is there", app.id, app.version);
    }
    std::thread::sleep(Duration::from_secs(10));
    let there = b.ssh.store_there(&pi).unwrap();
    assert_eq!((there.apps.len(), there.programs.len()), (apps.len() - 2, 2), "{there:?}");
    let list = b.ssh.stoker_call(&me, &json!({ "do": "list" })).unwrap();
    println!("{} {list:#}", there.machine);
    for app in apps.iter().filter(|a| a.kind == "service") {
        let port = on_spare(&b, &pi, &format!("\nstoker list | grep -i {}; curl -s -o /dev/null -w '%{{http_code}}' http://127.0.0.1:{}/", app.id, app.service.as_ref().unwrap().port));
        println!("{port}");
        assert!(!port.ends_with("000"), "{} does not answer", app.id);
    }
    for app in apps.iter().filter(|a| a.kind != "system") {
        b.ssh.store_remove(&me, &app.id).unwrap();
    }
    assert_eq!(on_pi_user(&b, &pi), "");
}

fn on_pi_user(b: &Bench, pi: &Device) -> String {
    on_spare(b, pi, "\ngrep ^app- /etc/passwd; ls /var/lib/pi-remote 2>/dev/null; true")
}
