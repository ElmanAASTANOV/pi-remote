//! Adding Flue to a device and taking it away again. Like Stoker's test, each one starts a stand-in Pi of its own.

mod common;

use common::{Bench, Programs, Spare};
use pi_remote::devices::{Device, RunAs};
use pi_remote::ssh::ErrorKind;
use pi_remote::upload::Job;
use pi_remote::said;
use serde_json::{json, Value};
use std::sync::mpsc;
use std::time::Duration;

fn root(device: &Device, password: Option<&str>) -> Device {
    Device { run_as: Some(RunAs { user: "root".into(), password: password.map(String::from) }), ..device.clone() }
}

fn whole_way(b: &Bench, pi: &Device, root: &Device) {
    let run = |as_who: &Device, script: &str| String::from_utf8_lossy(&b.ssh.script(as_who, &format!("\n{script}"), &[], b"").unwrap().stdout).trim().to_string();
    let call = |args: &[&str], input: &str| b.ssh.flue_call(root, &args.iter().map(|a| a.to_string()).collect::<Vec<_>>(), input);
    // All that Flue could leave behind.
    let left = || run(root, "ls -d /etc/flue /var/lib/flue /var/lib/stoker/apps/flue /etc/stoker/services/flue* /var/log/stoker/flue* /var/lib/stoker/.flue* 2>/dev/null; getent passwd flue; getent group flue");
    let first_line = |port: u16| run(pi, &format!("bash -c 'exec 3<>/dev/tcp/127.0.0.1/{port} && printf \"GET / HTTP/1.0\\r\\n\\r\\n\" >&3 && read -r -t 5 l <&3 && echo \"$l\"' 2>/dev/null"));

    let fresh = b.ssh.flue_state(pi).unwrap();
    assert!(fresh.version.is_none() && !fresh.kept);
    assert!(b.ssh.flue_install(root, 80, 443, &[]).unwrap_err().message.contains("said.flueNeedsStokerWhich"));
    b.ssh.stoker_install(root).unwrap();

    // Somebody else has the port. Nothing changes, and the app learns who it is. SSH stands in for a web server.
    let taken = b.ssh.flue_install(root, 80, 22, &[]).unwrap_err();
    assert_eq!((taken.kind, taken.message.as_str()), (ErrorKind::Exists, said!("said.usesPort", by = "sshd", port = 22).as_str()));
    assert_eq!(left(), "");

    // An app passes visitors on from port 80, as Stoker did before there was a Flue.
    let mut app = json!({"name": "shell", "runner": "program", "entry": "x", "ports": [22], "forward": [{"from": 80, "to": 22}]});
    b.ssh.stoker_call(root, &json!({"do": "save", "config": app, "new": true})).unwrap();
    let there = b.ssh.flue_install(root, 80, 443, &[]).unwrap();
    assert!(there.version.is_some() && there.kept, "{there:?}");
    let list = b.ssh.stoker_call(pi, &json!({"do": "list"})).unwrap();
    let flue = &list["services"][0];
    assert_eq!((&flue["name"], &flue["phase"], &flue["user"], &flue["mine"]), (&json!("flue"), &json!("running"), &json!("flue"), &json!(false)), "{flue}");
    assert_eq!(run(root, "stat -c '%U %a' /var/lib/stoker/apps/flue /var/lib/stoker/apps/flue/flue /etc/flue /var/lib/flue | tr '\\n' ' '"), "root 755 root 755 root 750 flue 711");

    // The forward moves over: Stoker lets go of the port, then Flue takes it.
    let read = || serde_json::from_str::<Value>(&call(&["settings"], "").unwrap()).unwrap();
    app["forward"] = json!([]);
    b.ssh.stoker_call(root, &json!({"do": "save", "config": app})).unwrap();
    let mut now = read();
    now["settings"]["http"] = json!(8080);
    now["settings"]["forward"] = json!([{"port": 80, "to": ["127.0.0.1:22"], "app": "shell"}]);
    now["settings"]["site"] = json!([{"host": "pictures.local", "files": "/srv", "certificate": "home"}, {"host": "later.local"}]);
    let old = now.clone();
    let saved: Value = serde_json::from_str(&call(&["save"], &now.to_string()).unwrap()).unwrap();
    assert_eq!(saved["restart"], false);
    assert!(first_line(80).starts_with("SSH-2.0"), "{}", first_line(80));
    assert!(first_line(8080).starts_with("HTTP/1."), "{}", first_line(8080));
    // Who has no password for root still sees where the addresses lead, but no more.
    let known = b.ssh.flue_state(pi).unwrap().addresses.unwrap();
    assert_eq!((&known["site"][0]["host"], &known["forward"][0]["app"]), (&json!("pictures.local"), &json!("shell")));
    assert_eq!(run(pi, "cat /etc/flue/flue.toml /var/lib/flue/home.toml 2>/dev/null; ls /var/lib/flue 2>/dev/null"), "");
    // Two people at once, and a mistake.
    assert!(call(&["save"], &old.to_string()).unwrap_err().message.contains("Somebody else"));
    let mut bad = read();
    bad["settings"]["forward"][0]["port"] = json!(22);
    assert!(call(&["save"], &bad.to_string()).unwrap_err().message.contains("22"));
    assert!(first_line(80).starts_with("SSH-2.0"));

    let certificates: Value = serde_json::from_str(&call(&["certificates"], "").unwrap()).unwrap();
    assert!(certificates.to_string().contains("pictures.local"), "{certificates}");
    // This computer would take it, as it counts only at home. Looking changes nothing.
    let vouches = call(&["home-certificate"], "").unwrap();
    assert!(vouches.starts_with("-----BEGIN CERTIFICATE"));
    // A phone shows the guide of Flue instead.
    #[cfg(not(phone))]
    pi_remote::trust::look(&vouches).unwrap();
    assert!(call(&["key", "add", "My phone"], "").unwrap().trim().len() > 20);
    assert_eq!(call(&["serve"], "").unwrap_err().kind, ErrorKind::Other);

    let job = Job::default();
    let (tell, statuses) = mpsc::channel::<Value>();
    std::thread::scope(|scope| {
        let watching = scope.spawn(|| b.ssh.flue_watch(root, &job, 1, move |s| drop(tell.send(s))));
        // The first message has all that the pages need, so that nobody has to ask as root again.
        let look = statuses.recv_timeout(Duration::from_secs(8)).unwrap();
        assert!(look["now"]["settings"]["http"] == 8080 && look["now"]["was"].is_string() && look["certificates"].is_array() && look["keys"][0]["name"] == "My phone", "{look}");
        for _ in 0..2 {
            let status = statuses.recv_timeout(Duration::from_secs(8)).unwrap();
            assert!(status["forwards"][0]["count"]["requests"].as_u64().unwrap() >= 2, "{status}");
        }
        job.stop();
        assert_eq!(watching.join().unwrap().unwrap_err().kind, ErrorKind::Stopped);
    });
    std::thread::sleep(Duration::from_millis(1500));
    assert_eq!(run(pi, "cat /proc/[0-9]*/cmdline 2>/dev/null | tr '\\0' ' ' | grep -c 'flue [w]atch'"), "0", "a reader is left on the device");

    // An update keeps the settings. One that does not start gives way to the old one.
    b.ssh.flue_install(root, 1, 2, &[]).unwrap();
    assert!(first_line(80).starts_with("SSH-2.0"));
    let sum = || run(pi, "cksum < /var/lib/stoker/apps/flue/flue");
    let good = sum();
    let refused = b.ssh.flue_put(root, b"#!/bin/sh\n[ \"$1\" = version ]\n", 80, 443, &[]).unwrap_err();
    assert!(refused.message.contains("said.newFlueDoesNot"), "{}", refused.message);
    assert_eq!(sum(), good);
    assert!(first_line(80).starts_with("SSH-2.0"));

    // Without Flue its settings may stay, but out of reach for others. The next one finds them.
    b.ssh.flue_uninstall(root, false).unwrap();
    assert_eq!(left(), "/etc/flue\n/var/lib/flue");
    assert_eq!(run(root, "find /etc/flue /var/lib/flue ! -user root"), "");
    assert_eq!(first_line(80), "");
    assert_eq!(b.ssh.stoker_call(pi, &json!({"do": "list"})).unwrap()["services"].as_array().unwrap().len(), 1, "the apps stay");
    let again = b.ssh.flue_install(root, 80, 443, &[]).unwrap();
    assert!(again.version.is_some());
    assert!(first_line(80).starts_with("SSH-2.0"));

    // A new one that does not start leaves nothing.
    b.ssh.flue_uninstall(root, true).unwrap();
    assert_eq!(left(), "");
    let refused = b.ssh.flue_put(root, b"#!/bin/sh\n[ \"$1\" = version ] || { echo 'no luck today'; exit 1; }\n", 80, 443, &[]).unwrap_err();
    assert!(refused.message.contains("no luck today"), "{}", refused.message);
    assert_eq!(left(), "");
    b.ssh.flue_uninstall(root, true).unwrap(); // nothing there is fine too
}

#[test]
fn adds_flue_to_a_pi_with_free_sudo() {
    let b = Bench::new("flue");
    let _spare = Spare::start(&b);
    let pi = b.trusted("spare");
    whole_way(&b, &pi, &root(&pi, None));
}

#[test]
fn adds_flue_to_a_pi_whose_sudo_wants_a_password() {
    let b = Bench::new("flue-old");
    let _spare = Spare::start_as(&b, "pi-remote-fake-pi-old");
    let pi = b.trusted("spare");
    assert_eq!(b.ssh.flue_install(&root(&pi, None), 80, 443, &[]).unwrap_err().kind, ErrorKind::NeedsPassword);
    whole_way(&b, &pi, &root(&pi, Some("raspberry")));
}

const COPY: &str = "#!/usr/bin/python3
import http.server, os
class H(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200); self.end_headers(); self.wfile.write(os.environ['PORT'].encode())
    def log_message(self, *a): pass
http.server.ThreadingHTTPServer(('127.0.0.1', int(os.environ['PORT'])), H).serve_forever()
";
/// Asks many times and counts who answered. "no" stands for a visitor without an answer.
const ASK: &str = "import collections, sys, time, urllib.request
seen = collections.Counter()
for _ in range(int(sys.argv[1])):
    try: seen[urllib.request.urlopen('http://127.0.0.1/', timeout=5).read().decode()] += 1
    except Exception: seen['no'] += 1
    time.sleep(float(sys.argv[2]))
print(' '.join(f'{k}={seen[k]}' for k in sorted(seen)))
";

/// Stoker runs the copies, Flue shares the visitors, and nobody goes without an answer while the copies start again one after the other.
#[test]
fn shares_visitors_between_copies() {
    let b = Bench::new("flue-copies");
    let _spare = Spare::start(&b);
    let pi = b.trusted("spare");
    let root = root(&pi, None);
    let run = |script: &str, input: &str| String::from_utf8_lossy(&b.ssh.script(&root, &format!("\n{script}"), &[], input.as_bytes()).unwrap().stdout).trim().to_string();
    let call = |args: &[&str], input: &str| b.ssh.flue_call(&root, &args.iter().map(|a| a.to_string()).collect::<Vec<_>>(), input).unwrap();
    let stoker = |ask: Value| b.ssh.stoker_call(&root, &ask).unwrap();
    b.ssh.stoker_install(&root).unwrap();
    b.ssh.flue_install(&root, 80, 443, &[]).unwrap();
    run("mkdir -p /srv/web && cat > /srv/web/run.py && chmod -R a+rx /srv/web", COPY);
    run("cat > /srv/ask.py", ASK);
    stoker(json!({"do": "save", "new": true, "config": {"name": "web", "runner": "program", "entry": "run.py", "dir": "/srv/web", "user": "pi", "ports": [3000], "copies": [3001, 3002]}}));
    stoker(json!({"do": "start", "name": "web"}));
    let mut now: Value = serde_json::from_str(&call(&["settings"], "")).unwrap();
    now["settings"]["site"] = json!([{"host": "*", "app": "web", "route": [{"path": "/", "to": ["127.0.0.1:3000", "127.0.0.1:3001", "127.0.0.1:3002"]}]}]);
    call(&["save"], &now.to_string());

    let ask = |times: u32, pause: f32| run(&format!("python3 /srv/ask.py {times} {pause}"), "");
    // Once all three are up and Flue has noticed, they share evenly.
    let mut seen = String::new();
    let even = (0..30).any(|_| {
        std::thread::sleep(Duration::from_millis(500));
        seen = ask(30, 0.0);
        seen == "3000=10 3001=10 3002=10"
    });
    assert!(even, "{seen}");

    std::thread::scope(|scope| {
        let visitors = scope.spawn(|| ask(400, 0.03));
        std::thread::sleep(Duration::from_millis(500));
        stoker(json!({"do": "restart", "name": "web"}));
        let seen = visitors.join().unwrap();
        assert!(!seen.contains("no="), "somebody got no answer during the restart: {seen}");
        assert!(seen.contains("3000=") && seen.contains("3002="), "{seen}");
    });

    // Nor while Flue itself gets a new version, even with somebody who never hangs up.
    run("nohup python3 -c \"import socket,time; s=socket.create_connection(('127.0.0.1',80)); s.sendall(b'GET / HTTP/1.1\\r\\nHost: x\\r\\n'); time.sleep(20)\" >/dev/null 2>&1 &", "");
    let process = || run("pgrep -xo -u flue flue", "");
    let before = process();
    std::thread::scope(|scope| {
        let visitors = scope.spawn(|| ask(150, 0.03));
        std::thread::sleep(Duration::from_millis(500));
        b.ssh.flue_install(&root, 80, 443, &[]).unwrap();
        let seen = visitors.join().unwrap();
        assert!(!seen.contains("no="), "somebody got no answer during the update: {seen}");
    });
    assert!(!before.is_empty() && process() == before, "the new version took over from the old one, without Stoker");
}

/// A website of plain files: sent from here, shown by Flue, replaced as a whole, and never in the way of another one.
#[test]
fn puts_a_website_online() {
    let b = Bench::new("flue-site");
    let _spare = Spare::start(&b);
    let pi = b.trusted("spare");
    let root = root(&pi, None);
    let run = |script: &str| String::from_utf8_lossy(&b.ssh.script(&root, &format!("\n{script}"), &[], b"").unwrap().stdout).trim().to_string();
    let call = |args: &[&str], input: &str| b.ssh.flue_call(&root, &args.iter().map(|a| a.to_string()).collect::<Vec<_>>(), input).unwrap();
    b.ssh.stoker_install(&root).unwrap();
    b.ssh.flue_install(&root, 80, 443, &[]).unwrap();

    let here = std::env::temp_dir().join(format!("pi-remote-site-{}", std::process::id()));
    let write = |name: &str, text: &str| {
        let file = here.join(name);
        std::fs::create_dir_all(file.parent().unwrap()).unwrap();
        std::fs::write(file, text).unwrap();
    };
    write("index.html", "first");
    write("old.txt", "old");
    write("pics/a.txt", "a picture");
    // Closed for others here, as many things on a Mac are.
    #[cfg(unix)]
    std::fs::set_permissions(here.join("pics"), std::os::unix::fs::PermissionsExt::from_mode(0o700)).unwrap();
    let send = |fresh: bool| {
        let paths = pi_remote::parcel::look_at_site(&[here.clone()]).unwrap().paths;
        b.ssh.flue_publish(&root, &Job::default(), &paths, "pictures", fresh, |_, _| {})
    };
    assert_eq!(send(true).unwrap(), "/srv/flue/pictures");
    let mut now: Value = serde_json::from_str(&call(&["settings"], "")).unwrap();
    now["settings"]["site"] = json!([{"host": "*", "files": "/srv/flue/pictures"}]);
    call(&["save"], &now.to_string());
    let get = |path: &str| run(&format!("python3 -c \"import urllib.request,sys\ntry: print(urllib.request.urlopen('http://127.0.0.1{path}').read().decode())\nexcept Exception as e: print(e.code)\""));
    assert_eq!((get("/").as_str(), get("/pics/a.txt").as_str()), ("first", "a picture"));

    // The next version takes the place of the whole first one, which goes to the trash. Its owner stays.
    run("chown -R pi /srv/flue/pictures");
    write("index.html", "second");
    std::fs::remove_file(here.join("old.txt")).unwrap();
    assert_eq!(send(false).unwrap(), "/srv/flue/pictures");
    assert_eq!((get("/").as_str(), get("/old.txt").as_str()), ("second", "404"));
    assert_eq!(run("stat -c %U /srv/flue/pictures/index.html; cat /root/.local/share/Trash/files/pictures/index.html"), "pi\nfirst");
    // Another website with the same name gets a folder of its own.
    assert_eq!(send(true).unwrap(), "/srv/flue/pictures-2");
    assert_eq!(run("ls -A /srv/flue"), "pictures\npictures-2", "nothing hidden stays behind");

    run("mkdir -p '/srv/flue/no page' && mkdir /srv/flue/.hidden");
    let there = || b.ssh.flue_websites(&pi).unwrap().into_iter().map(|w| (w.folder, w.from.unwrap_or_default())).collect::<Vec<_>>();
    let own = |name: &str| (format!("/srv/flue/{name}"), String::new());
    assert_eq!(there(), [own("pictures"), own("pictures-2")], "without the one that has no page");
    run("rmdir '/srv/flue/no page' /srv/flue/.hidden");

    let stopped = Job::default();
    stopped.stop();
    let paths = [here.join("index.html")];
    assert_eq!(b.ssh.flue_publish(&root, &stopped, &paths, "never", true, |_, _| {}).unwrap_err().kind, ErrorKind::Stopped);
    assert!(b.ssh.flue_publish(&root, &Job::default(), &paths, "../etc", false, |_, _| {}).is_err());
    assert_eq!(run("ls -A /srv/flue"), "pictures\npictures-2");

    run("mkdir -p /srv/empty /srv/shut && echo hi > /srv/shut/index.html && chmod 700 /srv/shut");
    let look = |path: &str| b.ssh.flue_folder(&root, path).unwrap();
    assert_eq!([look("/srv/flue/pictures"), look("/srv/none"), look("/srv/empty"), look("/srv/shut")], ["fine", "missing", "bare", "closed"]);
    // A folder of the device stays where it is. One that Flue may not read comes over as a copy, without its secrets.
    run("mkdir -p '/opt/my blog/pics' && echo blog > '/opt/my blog/index.html' && echo key > /srv/shut/.env");
    let adopt = |path: &str, copy: bool| b.ssh.flue_adopt(&root, path, copy);
    assert_eq!((adopt("/opt/my blog", false).unwrap(), adopt("/opt/my blog/", false).unwrap()), ("/srv/flue/my-blog".into(), "/srv/flue/my-blog".into()), "once is enough");
    assert_eq!(adopt("/srv/flue/pictures", false).unwrap(), "/srv/flue/pictures");
    assert!(adopt("/srv/shut", false).unwrap_err().message.contains("said.flueMayNotLook"));
    assert_eq!(adopt("/srv/shut", true).unwrap(), "/srv/flue/shut");
    assert!(adopt("/srv/empty", false).unwrap_err().message.contains("said.thereNoIndexHtmlInPage"));
    assert_eq!(there(), [("/srv/flue/my-blog".into(), "/opt/my blog".into()), own("pictures"), own("pictures-2"), own("shut")]);
    assert_eq!(run("ls -A /srv/flue /srv/flue/shut | tr '\n' ' '; stat -c %a /srv/shut /srv/flue/shut | tr '\n' ' '"), "/srv/flue: my-blog pictures pictures-2 shut  /srv/flue/shut: index.html 700 755");
    let mut now: Value = serde_json::from_str(&call(&["settings"], "")).unwrap();
    now["settings"]["site"][0]["files"] = json!("/srv/flue/my-blog");
    call(&["save"], &now.to_string());
    run("echo newer > '/opt/my blog/index.html'");
    assert_eq!(get("/"), "newer", "changes there show at once");
    assert!(b.ssh.flue_publish(&root, &Job::default(), &paths, "my-blog", false, |_, _| {}).unwrap_err().message.contains("said.showsFolderOnDevice"));
    let gone = b.ssh.trash(&root, "/srv/flue", &["my-blog".into()]).unwrap();
    assert!(gone.failed.is_empty() && run("cat '/opt/my blog/index.html'") == "newer", "only the link goes");

    // Taking Flue away leaves the websites alone.
    b.ssh.flue_uninstall(&root, true).unwrap();
    assert_eq!(run("cat /srv/flue/pictures/index.html"), "second");
    let _ = std::fs::remove_dir_all(&here);
}

/// Port 80 is seldom free on a device that people already use. Stoker passes it on for an app, or some other program has it.
#[test]
fn gets_port_80_from_others() {
    let b = Bench::new("flue-ports");
    let _spare = Spare::start(&b);
    let pi = b.trusted("spare");
    let root = root(&pi, None);
    let run = |script: &str, input: &str| String::from_utf8_lossy(&b.ssh.script(&root, &format!("\n{script}"), &[], input.as_bytes()).unwrap().stdout).trim().to_string();
    let stoker = |ask: Value| b.ssh.stoker_call(&root, &ask).unwrap();
    let port = |what: &str, port: u16, seen: &str| b.ssh.tool(&root, "port-holder", &[what.into(), port.to_string(), seen.into()], "").map(|t| t.trim().to_string());
    let answer = || run("for i in $(seq 40); do a=$(python3 -c \"import urllib.request as u; print(u.urlopen('http://127.0.0.1/', timeout=5).read().decode())\" 2>/dev/null) && break; sleep 0.2; done; echo \"$a\"", "");
    b.ssh.stoker_install(&root).unwrap();
    run("mkdir -p /srv/web && cat > /srv/web/run.py && chmod -R a+rx /srv/web", COPY);
    stoker(json!({"do": "save", "new": true, "config": {"name": "web", "runner": "program", "entry": "run.py", "dir": "/srv/web", "user": "pi", "ports": [3000], "forward": [{"from": 80, "to": 3000}], "env": {"SECRET": "it's \"one\""}}}));
    stoker(json!({"do": "start", "name": "web"}));
    assert_eq!(answer(), "3000");
    assert_eq!(port("who", 80, "").unwrap(), "fixed stoker");

    // The app says which ports Stoker should let go of. Without that, Flue has nowhere to listen, and says so in one sentence.
    let refused = b.ssh.flue_install(&root, 80, 443, &[]).unwrap_err();
    assert_eq!((refused.kind, refused.message.as_str()), (ErrorKind::Exists, "Port 80 is taken by another program"));
    let config = stoker(json!({"do": "get", "name": "web"}));
    let refused = b.ssh.flue_put(&root, b"#!/bin/sh\n[ \"$1\" = version ] || { echo 'no luck today'; exit 1; }\n", 80, 443, &[config.clone()]).unwrap_err();
    assert_eq!(refused.message, "no luck today");
    assert_eq!((answer().as_str(), &stoker(json!({"do": "get", "name": "web"}))), ("3000", &config), "Stoker has its port back");
    b.ssh.flue_install(&root, 80, 443, &[config.clone()]).unwrap();
    let now = stoker(json!({"do": "get", "name": "web"}));
    assert_eq!((&now["forward"], &now["env"]), (&Value::Null, &config["env"]), "it leaves empty lists out");
    let flue = |args: &[&str], input: &str| b.ssh.flue_call(&root, &args.iter().map(|a| a.to_string()).collect::<Vec<_>>(), input).unwrap();
    let mut look: Value = serde_json::from_str(&flue(&["look"], "")).unwrap();
    look["now"]["settings"]["site"] = json!([
        {"host": "*", "app": "web", "route": [{"path": "/", "to": ["127.0.0.1:3000"]}]},
        {"host": "web.local", "certificate": "home", "app": "web", "route": [{"path": "/", "to": ["127.0.0.1:3000"]}]},
    ]);
    // The answer to a change has the new state in its last line, with the certificate that Flue just made.
    let said = flue(&["and-look", "save"], &look["now"].to_string());
    let after: Value = serde_json::from_str(said.trim_end().lines().last().unwrap()).unwrap();
    assert!(after["now"]["settings"]["site"][1]["host"] == "web.local" && after["now"]["was"] != look["now"]["was"] && after["certificates"][0]["hosts"][0] == "web.local", "{after}");
    let said = flue(&["and-look", "key", "add", "phone"], "");
    assert!(said.lines().next().unwrap().len() > 20 && said.contains("\"name\":\"phone\""), "{said}");
    assert!(b.ssh.flue_call(&root, &["and-look".into(), "serve".into()], "").is_err());
    assert_eq!(answer(), "3000");
    b.ssh.flue_uninstall(&root, true).unwrap();

    // One of the apps, SSH, a service of the system, and a program that somebody started.
    let list = stoker(json!({"do": "list"}));
    let who = port("who", 3000, "").unwrap();
    assert!(who.starts_with("app ") && who.split(' ').any(|p| p == list["services"][0]["pid"].to_string()), "{who}");
    assert_eq!(port("who", 22, "").unwrap(), "fixed sshd");
    assert!(port("stop", 22, "fixed sshd").unwrap_err().message.contains("said.appDoesNotStop"));
    assert_eq!(port("who", 80, "").unwrap(), "");
    run("printf '[Service]\\nExecStart=/usr/bin/python3 -m http.server 80\\n[Install]\\nWantedBy=multi-user.target\\n' > /etc/systemd/system/shop.service; systemctl daemon-reload; systemctl enable -q --now shop", "");
    assert_ne!(answer(), "");
    let taken = b.ssh.flue_install(&root, 80, 443, &[]).unwrap_err();
    assert_eq!((taken.kind, taken.message.as_str()), (ErrorKind::Exists, said!("said.usesPort", by = "python3", port = 80).as_str()));
    assert_eq!(port("who", 80, "").unwrap(), "unit shop.service");
    assert!(port("stop", 80, "unit other.service").unwrap_err().message.contains("said.somethingElseUsesPortBy"));
    port("stop", 80, "unit shop.service").unwrap();
    assert_eq!(run("systemctl is-active shop; systemctl is-enabled shop", ""), "inactive\ndisabled");
    run("nohup python3 -m http.server 80 >/dev/null 2>&1 &", "");
    assert_ne!(answer(), "");
    assert_eq!(port("who", 80, "").unwrap(), "program python3");
    port("stop", 80, "program python3").unwrap();
    b.ssh.flue_install(&root, 80, 443, &[]).unwrap();
}
