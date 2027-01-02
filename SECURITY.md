# Security

Pi Remote signs in to your devices and can act as root on them. This page says how to report a problem, and what the app protects and what it does not. Where it says Mac, the same goes for a computer with Linux or Windows, unless it says otherwise.

## Report a problem

Report it privately on GitHub: [open a private report](https://github.com/ElmanAASTANOV/pi-remote/security/advisories/new). You need a GitHub account. Only you and the people who look after this project can see it. Please don't put the details of a weakness in a public issue.

Say which version you use, what somebody could do with the problem, and how to make it happen. Leave out real passwords, keys and addresses.

Repairs come with a new version of the app. A repair of an app from the Store, such as Stoker or Flue, comes through the Store. For those, see [their own page](https://github.com/ElmanAASTANOV/pi-remote-apps/blob/main/SECURITY.md).

## What the app trusts

- **Your account on the Mac.** Any program that runs as you can use the app's open connections and, while you are signed in with a password, ask the app for that password. The app keeps other users of the Mac out, not other programs of yours.
- **Your SSH config.** The app uses the `ssh` of your system and your `~/.ssh/config`. It turns off port forwarding for its connections, but leaves the rest as it is. If you turned on `ForwardAgent` for a host, that also counts here.
- **Root on the device.** Whoever is root there can see all that the app does on it, and the password you give to `sudo`.

## Connecting and signing in

- Everything between the Mac and the device goes through SSH.
- The first time, the app shows the fingerprint of the device's host key and connects only after you trust it. The key then goes into your `known_hosts` file. If it changes later, the app refuses to connect.
- The app tries your SSH key first. If the device wants a password, `ssh` gets it from the running app through a socket that only your user can open. It never shows up in a command line, an environment variable or a file of the app. A host on the way, such as a jump host, does not get it.

## Where passwords and data are

| What | Where |
|---|---|
| The password to sign in with | The Mac's keychain, your keyring on Linux or the Credential Manager of Windows, unless you untick "Save it in …". Then only in memory, until you disconnect or quit |
| The password for `sudo` | Only in memory, until you disconnect or quit |
| Wi-Fi passwords and those of users on the device | Not kept by the app. They go to the device as input, not in a command line |
| VPN keys and passwords | Not kept by the app. They go to the device as input. There they are in `/etc/NetworkManager/system-connections`, `/etc/wireguard` or `/etc/openvpn/client`, readable only by root, not encrypted. The app never reads them back |
| The sign-in to Cloudflare | Only in the memory of the device, in `/run/pi-remote-tunnel`, readable only by root, for up to an hour or until you sign out. It may change the tunnels of your account and the DNS of the domain you chose |
| How much your public apps are used | `/var/lib/pi-remote/tunnel-traffic` on the device, readable only by root, for a month: the number of requests and bytes per hour and address. No visitor, page or content is in it |
| The key of the Cloudflare Tunnel | `/etc/pi-remote/tunnel/tunnel.json` on the device, readable by root and by the user the tunnel runs as, not encrypted. It can only run this one tunnel |
| The device list and the last values read | `~/Library/Application Support/dev.piremote.desktop`, on Linux `~/.local/share/dev.piremote.desktop`, on Windows `%APPDATA%\dev.piremote.desktop`, readable only by you, not encrypted. The values include cron lines, also those of other users if `sudo` needs no password, with any password written in them |
| Backups | In the folder `backups` next to the device list, or in the folder you choose, readable only by you, not encrypted. They hold what the backup read on the device, with its keys and passwords. A disk formatted for Windows can't keep others out |
| The variables of a service | `/etc/stoker/services` on the device, readable only by root, not encrypted |

The app itself contacts only GitHub, to look for new versions of itself and of the apps in the Store, and the devices you open. It sends no usage data.

## What runs as root on the device

The app signs in as your user. It uses `sudo` in these cases:

- **You change something that takes root**, such as users, Wi-Fi, VPNs, the Cloudflare Tunnel, the date, the firewall, the processor speed, Stoker, services of the system, jobs, disks or the cron jobs of another user, or you click "Act as root" or "Open as…" in a window.
- **By itself, only to read, if your `sudo` needs no password.** When it connects, it reads the cron jobs of all users. The System Monitor reads all processes, the Wi-Fi page starts a search for networks, the firewall page reads how many visitors were sent away, and the names and state of the VPNs and of the Cloudflare Tunnel are read.
- **For a backup**, if root is open to the app. It only reads. After you made the first one, a daily one starts by itself while the app is connected. You can turn that off. Putting files back takes a click.
- **For Bluetooth**, if the device does not let your user do it.

With a `sudo` that needs no password, anybody who gets into your account on the device is root there, with or without this app.

A VPN file can hold commands that run as root when it connects. The app leaves these out and shows you which. Whoever runs the VPN server can still see and change traffic that goes through it, so add only files you trust.

## Apps on the internet

A Cloudflare Tunnel makes an app public on purpose. Everybody can open it then, so what protects it is its own password.

- The firewall of the device does not stop these visitors. They come through the tunnel, which the device opens from the inside.
- https ends at Cloudflare, so Cloudflare can read and change what goes through.
- The app refuses SSH on any port, and everything that is not a website. It warns you if it sees no page to sign in on, but it can't judge how safe an app is.
- `cloudflared` runs as a user of its own, `pi-remote-tunnel`, that can change nothing on the device. It comes from Cloudflare, and the device checks it against the checksum that Cloudflare gives out. An update comes once a day by itself.
- Deleting the sign-in on the device does not take it back at Cloudflare. You can do that on your profile page there, under API Tokens.

Take care when you act as root in a folder that belongs to somebody you don't trust. They can change it while the app works in it. "Open as" that user instead.

## Apps from the Store

- The list of apps is signed, and names each file by its checksum. The key to check it is a part of Pi Remote. A list that is not signed with it, or that is older than the last one, does not count, and a file that differs from its checksum never gets onto the device. Root checks it there once more before it takes it.
- Only root can add or change an app on the device. If somebody changes the files of a window there, it no longer opens.
- A window runs in a closed box on your computer or phone. It has no network at all, no access to your computer, and no way into Pi Remote. It may put text on the clipboard when you click, but not read it. A test tries to break out of it for each change, on Mac, Linux and Windows.
- A window can only ask Pi Remote for something. It gets the files that its page in the Store names, those you choose for it, and nothing else.
- **Some apps bring a program for the device, which is not in such a box.** Its page in the Store says so before you get it.
  - A tool, such as Database Viewer, runs only while it answers its window. It runs as you, so it could do what you can do there. Its window can ask it only about files that you chose, dropped or opened with it.
  - A service, such as Webhook Catcher, runs in Stoker as a user of its own, `app-` and its name, and never as root. It starts only when you say so, with your `sudo`. It has one folder, `/var/lib/pi-remote/` and its name. The program, its user and that folder go when you remove it.
  - What a program saves on your computer goes only into the folder you choose, under a name that is free.
- Stoker and Flue are programs that run on the device too.
- An app can keep the processor of your computer busy, and Pi Remote with it. Every app in the Store was looked at before it got there.

## Stoker

- Stoker itself runs as root, and starts each service as the user in its settings. A service gets the rights and groups of that user. It is not shut in any further, so choose a user with few rights, and not root.
- Every user of the device can talk to Stoker through `/run/stoker.sock`, not over the network. Linux tells Stoker who asks. Users can add, change and read the logs of services that run as themselves. Everything else takes root, and so does passing on a port below 1024.
- Every user of the device can see the list of all services, with their names, users, folders and ports, but not their variables or logs.
- A port that Stoker passes on is open on all network cards, even if the service behind it listens only on the device itself. Use the firewall to limit it.

## Flue

- Flue runs as a user of its own, `flue`, and not as root. Its settings and keys take root to read or change.
- For https at home, Flue makes its own certificates. The key that signs them never leaves the device.
- Your computer trusts them only after you click the button for it and agree in the window of the system. The app refuses a certificate that is not limited to names at home, so a device that somebody took over can't use it to pose as other websites.
- The guide for phones comes over plain http and only to private addresses. Somebody who controls your network could swap the certificate on its way, so use it at home.
- Its own [security page](https://github.com/ElmanAASTANOV/pi-remote-apps/blob/main/SECURITY.md#flue) says more.

## Firewall

It is off until you turn it on. The [README](README.md#firewall) says how it works. These are its limits:

- Unless you choose otherwise, a port you have not set is open for the home network and Tailscale, and closed for the internet.
- "Home network" means every private address, also those of a café, a company or a VPN the device is in.
- The way you are connected when you change the rules stays open. If you come in over the internet, SSH stays open to the internet.
- Some traffic always gets in: `ping` and other traffic that is neither TCP nor UDP, answers to DHCP, mDNS (UDP 5353 to its own addresses) and the port of Tailscale (UDP 41641).
- **"Out" is no cage for a program you don't trust.** Even an app that may go nowhere can send UDP to the ports 67, 123, 547 and 5353 of any address, for things like the time, and can use `ping`. It can also talk to other programs on the device, and answer those who connected to it.

## Updates

- The app installs a new version only if it is signed with the project's own update key.
- It is not signed with an Apple Developer account or checked by Apple, and the one for Windows has no certificate either. For the first download you rely on GitHub.
- Apps come from the [Store](#apps-from-the-store), and so do Stoker and Flue. They reach the device over SSH, and it downloads nothing for them. Only Cloudflare's program for a tunnel is different: the device gets it from Cloudflare's releases on GitHub, once you set up a tunnel.
