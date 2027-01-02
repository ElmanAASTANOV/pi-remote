<p align="center"><img src="site/img/icon.svg" width="140" alt=""></p>
<h1 align="center">Pi Remote</h1>
<p align="center">A desktop for your Raspberry Pi, on your computer, over SSH. And an app for your phone.</p>

<p align="center">
  <a href="https://github.com/ElmanAASTANOV/pi-remote/releases/latest"><img src="https://img.shields.io/github/v/release/ElmanAASTANOV/pi-remote?label=release&amp;color=blue" alt="Newest release"></a>
  <a href="https://github.com/ElmanAASTANOV/pi-remote/actions/workflows/checks.yml"><img src="https://img.shields.io/github/actions/workflow/status/ElmanAASTANOV/pi-remote/checks.yml?event=pull_request&amp;label=CI" alt="Checks of the newest pull request"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/ElmanAASTANOV/pi-remote?color=blue" alt="License"></a>
</p>
<p align="center">
  <sub>Downloads of all releases</sub><br>
  <a href="#install-it"><img src="https://img.shields.io/github/downloads/ElmanAASTANOV/pi-remote/Pi-Remote.dmg?displayAssetName=false&amp;label=macOS&amp;color=blue&amp;logo=apple&amp;logoColor=white" alt="macOS downloads of all releases"></a>
  <a href="#linux-and-windows"><img src="https://img.shields.io/github/downloads/ElmanAASTANOV/pi-remote/Pi-Remote.AppImage?displayAssetName=false&amp;label=Linux%20AppImage&amp;color=blue&amp;logo=linux&amp;logoColor=white" alt="Linux AppImage downloads of all releases"></a>
  <a href="#linux-and-windows"><img src="https://img.shields.io/github/downloads/ElmanAASTANOV/pi-remote/Pi-Remote.deb?displayAssetName=false&amp;label=Linux%20deb&amp;color=blue&amp;logo=debian&amp;logoColor=white" alt="Linux deb downloads of all releases"></a>
  <a href="#linux-and-windows"><img src="https://img.shields.io/github/downloads/ElmanAASTANOV/pi-remote/Pi-Remote-Setup.exe?displayAssetName=false&amp;label=Windows&amp;color=blue" alt="Windows downloads of all releases"></a>
  <a href="#android"><img src="https://img.shields.io/github/downloads/ElmanAASTANOV/pi-remote/Pi-Remote.apk?displayAssetName=false&amp;label=Android&amp;color=blue&amp;logo=android&amp;logoColor=white" alt="Android downloads of all releases"></a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="site/img/hero-dark.webp">
    <img src="site/img/hero-light.webp" width="920" alt="The desktop of a Pi with the System Monitor, Files and a Terminal open">
  </picture>
</p>

Pi Remote is a light app for Mac, Linux and Windows that opens a macOS style desktop for a Raspberry Pi. For [Android](#android) there is an app that works like a phone: a home screen with apps, a control panel and settings. Your computer or phone draws everything. The Pi only runs small shell scripts, and nothing gets installed on it, unless you use a feature that needs it. The [Store](#store) has apps to add. To keep your own apps running, [Stoker](#service-manager-and-stoker), a small program, comes from there onto the Pi. To give them web addresses, [Flue](#web-addresses-and-flue), a small web server, goes next to it. For the [firewall](#firewall), it puts a script and a systemd service there, and each [timer or startup script](#the-other-pages) you make is a script with a systemd service of its own. To make an app [public through Cloudflare](#public-addresses-with-cloudflare-tunnel), Cloudflare's own program goes there. Connecting only reads. Files, users, networks and processes change only when you say so.

It also works with other Linux machines you reach over SSH. Debian and systems made from it fit best. Stoker, Flue and the firewall need systemd. Apps from the Store run on ARM and on 64-bit Intel and AMD, so a PC or a server at home works too.

> [!NOTE]
> This is an early build. It has been tested mostly on Debian 12 and 13 in containers that act like a Pi, and so far only a little on a real Pi Zero W. The versions for Linux and Windows are new: the Linux one has been tried against such containers, the Windows one has been built but never run on a real Windows. The Android app is new too, and has run on one real phone and on virtual ones so far. This page speaks of the Mac. [Linux and Windows](#linux-and-windows) and [Android](#android) say what is different there.

## What it does

<table>
  <tr>
    <td width="50%" valign="top">
      <picture><source media="(prefers-color-scheme: dark)" srcset="site/img/processes-dark.webp"><img src="site/img/processes-light.webp" alt="The process tree with details of one process"></picture>
      <h3>Processes</h3>
      CPU, memory, network, ports and folder of each one, as a tree or a list. Quit a process or read its log.
    </td>
    <td width="50%" valign="top">
      <picture><source media="(prefers-color-scheme: dark)" srcset="site/img/memory-dark.webp"><img src="site/img/memory-light.webp" alt="Memory drawn as a stick of RAM"></picture>
      <h3>Live readings</h3>
      CPU and each core, RAM, storage, network and temperature, and which process uses the most.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <picture><source media="(prefers-color-scheme: dark)" srcset="site/img/storage-dark.webp"><img src="site/img/storage-light.webp" alt="The storage page with what fills the memory card, and all disks"></picture>
      <h3>Storage</h3>
      What fills the memory card, and how much room each disk has left.
    </td>
    <td valign="top">
      <picture><source media="(prefers-color-scheme: dark)" srcset="site/img/network-dark.webp"><img src="site/img/network-light.webp" alt="The network page"></picture>
      <h3>Wi-Fi</h3>
      Join, save and change networks. If your Mac can't find the Pi on the new one within a minute, the Pi goes back.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <picture><source media="(prefers-color-scheme: dark)" srcset="site/img/files-dark.webp"><img src="site/img/files-light.webp" alt="A Files window with folders, disks in the sidebar and the details of a folder"></picture>
      <h3>Files</h3>
      Icons, list, columns or gallery. Copy, cut and paste between folders, the desktop and other disks, look into files with the space bar, and bring things in from the Mac.
    </td>
    <td valign="top">
      <picture><source media="(prefers-color-scheme: dark)" srcset="site/img/users-dark.webp"><img src="site/img/users-light.webp" alt="The users page"></picture>
      <h3>Users</h3>
      See, add, change and delete accounts, or open a window as somebody else.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <picture><source media="(prefers-color-scheme: dark)" srcset="site/img/bluetooth-dark.webp"><img src="site/img/bluetooth-light.webp" alt="The Bluetooth page while the Pi searches"></picture>
      <h3>Bluetooth</h3>
      Search, pair and connect keyboards, headphones and more, or let your phone find the Pi.
    </td>
    <td valign="top">
      <picture><source media="(prefers-color-scheme: dark)" srcset="site/img/gpu-dark.webp"><img src="site/img/gpu-light.webp" alt="The GPU of a Pi 5 with its use and its frequency"></picture>
      <h3>GPU and frequencies</h3>
      How fast CPU, GPU and RAM run. A Pi 4 or 5 also tells how busy its GPU is.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <picture><source media="(prefers-color-scheme: dark)" srcset="site/img/firewall-dark.webp"><img src="site/img/firewall-light.webp" alt="The firewall page with the apps and their ports"></picture>
      <h3>Firewall</h3>
      Open or close each port for your home network, Tailscale and the internet, and choose where apps may go. <a href="#firewall">You can't lock yourself out</a>.
    </td>
    <td valign="top">
      <picture><source media="(prefers-color-scheme: dark)" srcset="site/img/services-dark.webp"><img src="site/img/services-light.webp" alt="Service Manager with three services, their address and what each one uses"></picture>
      <h3>Service Manager</h3>
      Keep your own Node apps and programs running. They start with the Pi and start again when they fail. <a href="#service-manager-and-stoker">Stoker</a>, a small program on the Pi, does the work.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <picture><source media="(prefers-color-scheme: dark)" srcset="site/img/web-dark.webp"><img src="site/img/web-light.webp" alt="Addresses on the left, with arrows to the apps and websites they open"></picture>
      <h3>Web addresses</h3>
      Give an app or a website a name at home, or a domain of your own, and pull its arrow to something else at any time. <a href="#web-addresses-and-flue">Flue</a>, a small web server on the Pi, does the work.
    </td>
    <td valign="top">
      <picture><source media="(prefers-color-scheme: dark)" srcset="site/img/names-dark.webp"><img src="site/img/names-light.webp" alt="Each name at home, with an arrow to the Pi, an app or another device"></picture>
      <h3>Local names</h3>
      Every name at home and where it leads. Rename the Pi, or call the printer <code>printer.local</code>. <a href="#local-names">The Pi asks first</a> if somebody uses the name.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <picture><source media="(prefers-color-scheme: dark)" srcset="site/img/system-dark.webp"><img src="site/img/system-light.webp" alt="The list of system services, one of which failed"></picture>
      <h3>System services</h3>
      Everything systemd runs, in plain words. Start, stop or restart it, see why it failed, and choose what starts with the Pi.
    </td>
    <td valign="top">
      <picture><source media="(prefers-color-scheme: dark)" srcset="site/img/scheduled-dark.webp"><img src="site/img/scheduled-light.webp" alt="Jobs of the next 24 hours on a line, with a row for each below"></picture>
      <h3>Jobs and startup scripts</h3>
      Give a job a name, a command and a time. See what runs in the next 24 hours, and check first that the script is there and may run.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <picture><source media="(prefers-color-scheme: dark)" srcset="site/img/certificates-dark.webp"><img src="site/img/certificates-light.webp" alt="Apps with their https address, and a certificate with the days it has left"></picture>
      <h3>https and certificates</h3>
      One switch puts a lock on an address, at home with <a href="#web-addresses-and-flue">Flue</a> or everywhere with Tailscale. You also see how long each certificate on the Pi lasts.
    </td>
    <td valign="top">
      <picture><source media="(prefers-color-scheme: dark)" srcset="site/img/logs-dark.webp"><img src="site/img/logs-light.webp" alt="The log of the whole Pi with errors in red"></picture>
      <h3>Logs</h3>
      All logs of the Pi in one place, live. Filter by service, time and how bad it is, or search.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <picture><source media="(prefers-color-scheme: dark)" srcset="site/img/hardware-dark.webp"><img src="site/img/hardware-light.webp" alt="The 40 pins of the board, each in the colour of its job"></picture>
      <h3>Pins and interfaces</h3>
      See the 40 pins live and what each one does. Turn on I²C, SPI, 1-Wire or the serial port, and switch a pin by hand.
    </td>
    <td valign="top">
      <picture><source media="(prefers-color-scheme: dark)" srcset="site/img/ssh-dark.webp"><img src="site/img/ssh-light.webp" alt="The SSH page, with a lock between the Mac and the Pi"></picture>
      <h3>SSH</h3>
      Set up a key for your Mac, turn off passwords, or move the port. <a href="#dangerous-changes">You can't lock yourself out</a> by mistake.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <picture><source media="(prefers-color-scheme: dark)" srcset="site/img/disk-dark.webp"><img src="site/img/disk-light.webp" alt="The Disks window with a USB disk, its two parts and its health"></picture>
      <h3>Disks</h3>
      Set up a new disk in three steps, or open, format, divide, enlarge and eject one. See how warm and how worn it is. The disk that the system runs from is safe from all of this.
    </td>
    <td valign="top">
      <picture><source media="(prefers-color-scheme: dark)" srcset="site/img/shares-dark.webp"><img src="site/img/shares-light.webp" alt="A shared folder with its addresses for Mac, Windows and Android"></picture>
      <h3>Shared folders</h3>
      Share a folder at home with Samba, and choose who may open it. The Mac, Windows and phones find it under the address that the window shows.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <picture><source media="(prefers-color-scheme: dark)" srcset="site/img/people-dark.webp"><img src="site/img/people-light.webp" alt="The users of the Pi, one of them open with its key"></picture>
      <h3>Who may sign in</h3>
      See every user, with what they get in and when they last did. Manage their keys, or keep somebody out with one switch.
    </td>
    <td valign="top">
      <picture><source media="(prefers-color-scheme: dark)" srcset="site/img/startup-dark.webp"><img src="site/img/startup-light.webp" alt="The last start of the Pi, with a card for each startup script"></picture>
      <h3>Startup</h3>
      See how long the Pi took to start and what held it up, and run your own scripts at each start.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <picture><source media="(prefers-color-scheme: dark)" srcset="site/img/backup-dark.webp"><img src="site/img/backup-light.webp" alt="The Backup page, with a list of backups and what was new in each"></picture>
      <h3>Backup</h3>
      Back up the Pi to your Mac, by hand or once a day. Only files that changed travel, and each is kept once.
    </td>
    <td valign="top">
      <picture><source media="(prefers-color-scheme: dark)" srcset="site/img/restore-dark.webp"><img src="site/img/restore-light.webp" alt="A backup from inside, with a button to put back each file"></picture>
      <h3>Single files back</h3>
      Open a backup like a folder. Put one file or folder back where it was, or save it to your Mac.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <picture><source media="(prefers-color-scheme: dark)" srcset="site/img/tasks-dark.webp"><img src="site/img/tasks-light.webp" alt="Three columns with cards, each with a title, a description and a name"></picture>
      <h3>Tasks</h3>
      What is left to do, in three columns. Drag a task from one to the next and give it to somebody. All of it is in <a href="#tasks">one Markdown file</a> on the Pi. It comes from the <a href="#store">Store</a>.
    </td>
    <td valign="top">
      <picture><source media="(prefers-color-scheme: dark)" srcset="site/img/apps-dark.webp"><img src="site/img/apps-light.webp" alt="The apps on dark glass over the desktop, with the Dock below"></picture>
      <h3>Apps and the Dock</h3>
      See all apps at once and choose which stay in the Dock, and in which order. Drag them in, along and out, as on a Mac.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <picture><source media="(prefers-color-scheme: dark)" srcset="site/img/database-dark.webp"><img src="site/img/database-light.webp" alt="A table of a database with 24,000 rows, and all tables of the file at the left"></picture>
      <h3>Database Viewer</h3>
      Double-click an SQLite file to see its tables. Sort, filter, ask in SQL and save a table as CSV. <a href="#database-viewer">The file stays on the Pi</a>. It comes from the <a href="#store">Store</a>.
    </td>
    <td valign="top">
      <picture><source media="(prefers-color-scheme: dark)" srcset="site/img/hooks-dark.webp"><img src="site/img/hooks-light.webp" alt="The address that catches, the requests that came, and one of them in full"></picture>
      <h3>Webhook Catcher</h3>
      Get an address, and see each request that another service sends to it, as it arrives. <a href="#webhook-catcher">It stops by itself</a>. It comes from the <a href="#store">Store</a>.
    </td>
  </tr>
</table>

There is more: a calendar and the date and time of the Pi, restart and shut down from the menu at the top left, a processor that runs up to 5% faster, a terminal with tabs, windows side by side, a Dock that hides, and your own wallpaper. [Use it](#use-it) says where to find each.

## Install it

| For | Needs | File | Downloads, newest release |
| --- | --- | --- | --- |
| [macOS](#install-it) | Mac with an Apple chip | [`Pi-Remote.dmg`](https://github.com/ElmanAASTANOV/pi-remote/releases/latest/download/Pi-Remote.dmg) | ![macOS downloads of the newest release](https://img.shields.io/github/downloads/ElmanAASTANOV/pi-remote/latest/Pi-Remote.dmg?displayAssetName=false&label=downloads&color=blue) |
| [Linux AppImage](#linux-and-windows) | Ubuntu 22.04, Debian 12 or newer, 64-bit Intel or AMD | [`Pi-Remote.AppImage`](https://github.com/ElmanAASTANOV/pi-remote/releases/latest/download/Pi-Remote.AppImage) | ![Linux AppImage downloads of the newest release](https://img.shields.io/github/downloads/ElmanAASTANOV/pi-remote/latest/Pi-Remote.AppImage?displayAssetName=false&label=downloads&color=blue) |
| [Linux deb](#linux-and-windows) | Debian and Ubuntu, 64-bit Intel or AMD | [`Pi-Remote.deb`](https://github.com/ElmanAASTANOV/pi-remote/releases/latest/download/Pi-Remote.deb) | ![Linux deb downloads of the newest release](https://img.shields.io/github/downloads/ElmanAASTANOV/pi-remote/latest/Pi-Remote.deb?displayAssetName=false&label=downloads&color=blue) |
| [Windows](#linux-and-windows) | Windows 10 or 11, 64-bit Intel or AMD. Not tried on a real PC yet | [`Pi-Remote-Setup.exe`](https://github.com/ElmanAASTANOV/pi-remote/releases/latest/download/Pi-Remote-Setup.exe) | ![Windows downloads of the newest release](https://img.shields.io/github/downloads/ElmanAASTANOV/pi-remote/latest/Pi-Remote-Setup.exe?displayAssetName=false&label=downloads&color=blue) |
| [Android](#android) | Android 10 or newer, 64-bit ARM | [`Pi-Remote.apk`](https://github.com/ElmanAASTANOV/pi-remote/releases/latest/download/Pi-Remote.apk) | ![Android downloads of the newest release](https://img.shields.io/github/downloads/ElmanAASTANOV/pi-remote/latest/Pi-Remote.apk?displayAssetName=false&label=downloads&color=blue) |

You need a Mac with an Apple chip and SSH access to the device. Download `Pi-Remote.dmg` from the [newest release](https://github.com/ElmanAASTANOV/pi-remote/releases/latest), or build it yourself with [Node.js](https://nodejs.org), [pnpm](https://pnpm.io) and [Rust](https://rustup.rs) with rustup.

```sh
git clone https://github.com/ElmanAASTANOV/pi-remote.git
cd pi-remote
pnpm install
pnpm app:dmg
```

1. Open the DMG file, which a build leaves in `src-tauri/target/release/bundle/dmg`, and drag the app into Applications.
2. The app is not signed with an Apple Developer account. If macOS stops the first start, click Done, then "Open Anyway" under System Settings, Privacy & Security.
3. Choose your Pi. Hosts from your SSH config are in the list. For others, click "Add device". If the Pi does not know your SSH key, the app asks for your password. To go without one, run `ssh-copy-id pi@raspberrypi.local` once.
4. macOS asks if Pi Remote may find devices on your local network. Click Allow, or it can't reach your Pi. You can change this later under System Settings, Privacy & Security, Local Network.

### Linux and Windows

The [newest release](https://github.com/ElmanAASTANOV/pi-remote/releases/latest) has them from the first version that GitHub built, after 0.6.0. They are for PCs with a 64-bit Intel or AMD chip:

- `Pi-Remote.AppImage` for any Linux at least as new as Ubuntu 22.04 or Debian 12. Make it executable with `chmod +x Pi-Remote.AppImage`, then start it.
- `Pi-Remote.deb` for Debian and Ubuntu: `sudo apt install ./Pi-Remote.deb`.
- `Pi-Remote-Setup.exe` for Windows 10 or 11. It is not signed with a certificate, so Windows may warn about it.

Or build the app on the system it is for, with Node.js, pnpm and Rust as above:

```sh
rustup target add arm-unknown-linux-musleabihf aarch64-unknown-linux-musl
pnpm install
pnpm exec tauri build
```

On Linux this makes an AppImage and a `.deb` in `src-tauri/target/release/bundle`. On Debian and Ubuntu it first needs `sudo apt install build-essential file libayatana-appindicator3-dev librsvg2-dev libssl-dev libwebkit2gtk-4.1-dev openssh-client patchelf pkg-config xdg-utils`. On Windows it makes an installer in the same folder.

- Where this page says Cmd, press Ctrl. Delete does what Cmd-Backspace does.
- Saved passwords go into your keyring on Linux, such as GNOME Keyring or KWallet, and into the Credential Manager on Windows. Without a keyring, the app works but can't save a password.
- Dragging files out of the window works on the Mac only. Elsewhere, right-click and choose "Save to this computer…".
- Windows can't keep links or names with characters such as `:` and `?`. When you save files there, the app leaves those out and says so.
- The `ssh` of Windows can't share a connection, so the app brings an SSH client of its own there. It reads the same SSH config. For a device behind another host, or a key that needs an agent or a password, the app falls back to the `ssh` of Windows. Then each action opens its own connection and takes a little longer. If you turn SSH off from Windows, the app can't turn it on again.
- The app keeps its device list and the last values in `~/.local/share/dev.piremote.desktop` on Linux and `%APPDATA%\dev.piremote.desktop` on Windows.

### Android

<p>
  <picture><source media="(prefers-color-scheme: dark)" srcset="site/img/phone-home-dark.webp"><img src="site/img/phone-home-light.webp" width="250" alt="The home screen of the phone app: processor, memory, storage and heat as glasses that fill up, the apps, a group and the dock, over a volcano"></picture>
  <picture><source media="(prefers-color-scheme: dark)" srcset="site/img/phone-tasks-dark.webp"><img src="site/img/phone-tasks-light.webp" width="250" alt="Tasks on the phone: three open ones, each with a circle to tap, and who does them"></picture>
  <picture><source media="(prefers-color-scheme: dark)" srcset="site/img/phone-monitor-dark.webp"><img src="site/img/phone-monitor-light.webp" width="250" alt="Monitor on the phone: processor, graphics, memory and disks with their lines, and which programs use the most"></picture>
  <picture><source media="(prefers-color-scheme: dark)" srcset="site/img/phone-files-dark.webp"><img src="site/img/phone-files-light.webp" width="250" alt="Files on the phone: favourite folders, disks with their free space, one to open, and the Trash"></picture>
  <picture><source media="(prefers-color-scheme: dark)" srcset="site/img/phone-panel-dark.webp"><img src="site/img/phone-panel-light.webp" width="250" alt="The control panel on the phone, with switches for Wi-Fi, Bluetooth, the firewall and VPN"></picture>
  <picture><source media="(prefers-color-scheme: dark)" srcset="site/img/phone-careful-dark.webp"><img src="site/img/phone-careful-light.webp" width="250" alt="Turning off Wi-Fi on the phone: what stops, that it comes back by itself, and a button that waits"></picture>
</p>

From version 0.9.0 on, each release has `Pi-Remote.apk` for phones with Android 10 or newer and a 64-bit ARM chip, which nearly all have.

1. Download `Pi-Remote.apk` on the phone from the [newest release](https://github.com/ElmanAASTANOV/pi-remote/releases/latest) and open it. It is not in the Play Store, so Android asks if your browser may install apps.
2. Tap "Add a device" and type the address, user and password of your Pi.
3. To go without the password, open Settings, SSH, and tap "Set up" next to "With a key". The app then makes a key for this phone.

- The app has everything the desktop has, except what a phone can't do, such as windows side by side, columns in Files or dragging files out.
- The home screen has thirteen apps: Files, Monitor, Services, Terminal, Store, Disks, Names, Logs, Settings, Web, Schedule, Backup and Trash. Those from the Store come next to them.
- **Files** shows favourites, disks and what you opened last. A folder is a list, icons of any size or a gallery, in groups if you like. Photos show the small picture that the camera put into them, so the Pi sends only the first 96 KB of each. Hold a file to mark several.
- **Monitor** has a page for each part of the Pi and for each program: what it uses, its log and its open files.
- **Services** shows your apps and, next to them, what the system runs. Under "Access" you choose who may use the port of an app.
- **Schedule** checks if the files of a job are there and may run, before the first run fails at night.
- It brings its own SSH client. It does not read an SSH config.
- Passwords and the key are encrypted with a key from the Android Keystore. They go into no backup of the phone.
- What you save from the Pi goes to Downloads, in the folder "Pi Remote".
- Backups lie in the app's own part of the phone. If you remove the app, they go too.
- Home, System Monitor and Services read the Pi every 1, 2, 5, 10 or 30 seconds, or pause. One choice counts for all of them. The app reads only what you look at, and nothing while it is out of sight.
- Pull down on the home screen for the control panel, or tap its button. A tap on a tile switches it, and a long press opens its page. Pull up to search. These start in the middle of the screen, since its edges belong to Android.
- It speaks English, German and Azerbaijani, and at first the language of the phone. You choose another one under Settings, "Look and safety".
- The wallpapers stand still. Under Settings, Wallpaper you can let the large scenes move and show what the Pi does. That takes more battery, and an older phone may get slow.
- Hold an app to move it. Drop it on another app to make a group. In an open group, hold an app and drag it out, or tap "Take out".
- What can do harm says what stops, and waits 10 seconds before you can confirm it, such as restarting, stopping a service, or turning off Wi-Fi, Bluetooth, the firewall or SSH. What can cut you off takes a long press after that. Then the app asks for your fingerprint or the code of the phone. You can turn the fingerprint off under Settings, "Look and safety".
- If you turn off Wi-Fi and the phone can't reach the Pi any more, the Pi turns it on again after 60 seconds.
- The app looks for new versions on GitHub, and tells you in the control panel. Settings, App updates installs one: the app closes, and you open it again. Devices, passwords and backups stay. The first time, your phone may want you to allow it.
- Some Wi-Fi loses the answers of newer systems, and then the app says "Your network loses its answers". Tap "Fix it". This adds one line to the SSH settings of the Pi, and the Pi takes it back if it does not help. The same switch is on the SSH page of both apps: "Works on every Wi-Fi".

[android/README.md](android/README.md) says how to build it.

To look at the desktop app without a Pi, run `pnpm dev:demo` and open http://127.0.0.1:1421. It shows the app with made-up data. `pnpm --dir android dev:demo` does the same for the phone, at http://127.0.0.1:1431.

## Landing page

The page is [`site/index.html`](site/index.html), with its styles in [`site/style.css`](site/style.css), its script in [`site/page.js`](site/page.js) and its pictures in [`site/img`](site/img). The demo on it only works after a build: `pnpm site` puts everything together in `dist-site` and shows it at http://127.0.0.1:1422/pi-remote/. The downloads are links to the newest release on GitHub.

## Use it

| To do this | Do that |
|---|---|
| Upload files or folders | Drag them from Finder onto the desktop, a Files window or a folder in it. Or right-click there and choose "Add files or folders from this Mac…" |
| Save files to your Mac | Drag them out of the window, onto the desktop of the Mac, into Finder or into a mail. Or right-click and choose "Save to this Mac…" |
| Stop an upload or download, or see how far it is | The panel that shows while it runs |
| Back up the device | Settings, Backup, "Back up now". After the first one, the app makes one a day while it is open and connected |
| Choose what a backup holds, where it goes and how many stay | Settings, Backup, "What is saved" and "Where and when" |
| Get a file back from a backup | Settings, Backup. Click a backup, open its folders, then "Put back" or "Save to this Mac…" |
| Copy or move files on the device | Cmd-C or Cmd-X, then Cmd-V, on the desktop or in Files. Option-Cmd-V moves what you copied. Cmd-D makes a second one beside the first. Undo is in the message that follows |
| Move files with the mouse | Drag them onto a folder. To another disk it is a copy, as on a Mac. Hold Option to copy or Cmd to move in any case. Rest on a folder to open it |
| Change how Files shows a folder | The four signs at its top, or Cmd-1 to 4: icons, list, columns, gallery. The button next to them groups and sorts |
| Look into a picture or text without opening it | Space |
| Find a file in the open folder | Cmd-F, or type the first letters of its name |
| Show hidden files | Shift-Cmd-. or the "…" menu in Files |
| Change the favourites in the sidebar of Files | The pen next to "Favourites". Or drag a folder onto that word, drag favourites up or down, or drag one out |
| Open or eject a USB disk | Click it in the sidebar of Files. The arrow next to it ejects it |
| Delete | Cmd-Backspace, or right-click and Move to Trash. Open the Trash in the Dock to put things back or empty it |
| Mark several items | Cmd-click, Shift-click or Cmd-A |
| Create a file or folder | Right-click on the desktop or in Files |
| Move icons on the desktop | Drag them where you like, one or several. Your Mac remembers the places for each device. To undo it, right-click and choose "Line up by name" |
| Put two windows side by side | Drag a window by its title bar to the left or right edge. That half lights up, and the window fills it when you let go. Drag it away to get its old size back |
| Let a window fill the screen | The green button, or a double-click on the title bar. The same again undoes it |
| Open an app that is not in the Dock | Click Apps at the left end of the Dock, then the app. Or type the first letters of its name and press Enter |
| Keep an app in the Dock, or take it out | Drag it from Apps into the Dock, or out of the Dock. Or right-click it and choose "Keep in Dock" or "Remove from Dock". An app that is open shows there in any case |
| Change the order of the Dock | Drag the apps. Apps stays at the left and the Trash at the right |
| Choose when the Dock hides | Settings, Appearance, Dock: never, while a window fills the screen or half of it, or whenever you don't use it. Move the pointer to the bottom edge to bring it back |
| Open a folder that belongs to somebody else | Click "Open as anna" (or root) in the window. "Back to pi" ends it |
| See on the desktop what the device does | Settings, Appearance: Volcano, Harbour, Space station, Motherboard, Baku, Munich, Olympic Park or Oktoberfest. They carry a "Live" mark, and the page says what they take from your computer and from the device. They ask the device for nothing more than the System Monitor does, and stand still when nobody can see them |
| … with Volcano | Smoke, sparks and a red sky: the processor works and gets hot. Lava: it has been busy for half a minute. The lake is memory, and runs over when memory is full. The river is what the disk writes, and the open dam what it reads. Wind close by is a download, wind far away an upload |
| … with Harbour | The lighthouse turns faster the more the processor works. Heat brings clouds, rain and lightning. Waves break over the wall: it has been busy for half a minute. The tide is memory, and floods the quay when memory is full. The orange crane is what the disk writes, the grey one what it reads. Ships that come in are a download, ships that leave an upload |
| … with Space station | The engines are the processor, and the sun comes closer with its heat. Red lights turn: it has been busy for half a minute. The lit rooms are memory, and the big ring lights up when memory is full. The left arm is what the disk writes, the right one what it reads. Shuttles that land are a download, shuttles that start an upload |
| … with Motherboard | The processor shows its temperature, and the ring of light around it how much it works. Light runs along the line to each part as fast as that line is busy: teal to the processor, orange away from it. The lights on the memory are the part in use, and turn orange when it is almost full. Memory and disk have no line of their own, since what goes between them passes the processor chip. The coils glow red: the processor has been busy for half a minute. The disk is the kind the system is on (memory card, SSD, NVMe or hard disk), and the network card has antennas or a cable. The graphics card turns its fans on devices that count its work, such as a Raspberry Pi 4 or 5 |
| … with Baku | Day in the light look, night in the dark one. Fire runs up the Flame Towers: the processor works. It reaches the tips, and fireworks go up: it has been busy for half a minute. The sky turns red with its heat. Light fills the Crescent like memory, and its edge turns red when memory is full. The Ferris wheel turns as fast as the disk works. Boats that come in are a download, boats that leave an upload |
| … with Munich or Olympic Park | Day in the light look, evening in the dark one. Light climbs the Olympic Tower: the processor works. Fireworks: it has been busy for half a minute. The sky turns red with its heat. Light fills the halls below the tents like memory, and the lake covers its bank when memory is full. The disk turns the clocks of the Frauenkirche (left reads, right writes), or moves the two boats in the park. Swans that swim to the left are a download, swans that swim to the right an upload |
| … with Oktoberfest | Day in the light look, night in the dark one. The Ferris wheel turns faster the more the processor works. Fireworks: it has been busy for half a minute. The sky turns red with its heat. The giant mug fills like memory, and foams over when memory is full. The swing carousel is the disk. Trains of the roller coaster that come are a download, trains that go an upload |
| Use a picture of yours as the wallpaper | Settings, Appearance, "Add your picture…" |
| Get a new version of the app | The app looks for one when it starts, and asks. To let it update by itself, turn that on in the message or in Settings, App updates |
| Change the wallpaper or the text size, choose light or dark | Settings, Appearance. A right-click on the desktop also opens it |
| Use the app in German or Azerbaijani | Settings, Appearance, Language. At first the app takes the language of your computer. What the device itself says, such as logs, stays in English |
| Join a Wi-Fi network | Click the Wi-Fi sign in the menu bar, or Settings, Network. "Search" there looks for new ones. On many devices only root may do that, so the app asks for your password once |
| Change the address, user, port or saved password of a device | The pen next to it in the list of devices |
| See the Wi-Fi password and all settings, or change them | Settings, Network. For other saved networks, click the name in the list |
| Set up a Wi-Fi network without joining it | Settings, Network. "Save…" next to one nearby, or "Add network…" |
| See, add, change or delete users | Settings, Users |
| See the device's date, a calendar and a clock | Click the time in the menu bar. It is the time of the device, not of your Mac. Click the month to choose another month or year |
| Restart the device, shut it down or disconnect | The chip at the top left. Each asks first. After a restart the app waits for the device and goes on where you were |
| Change the date, time or time zone of the device | Settings, Date & Time |
| Pair headphones, a keyboard or another Bluetooth device | Settings, Bluetooth. Put the device in pairing mode, then click "Search" and "Pair…" |
| Pair a phone from the phone | Settings, Bluetooth, "Let a phone find it". Then choose the device in the phone's Bluetooth settings and compare the code. The device hides again after three minutes |
| Connect, rename or forget a Bluetooth device | Settings, Bluetooth. Click the device |
| Connect the device to a VPN, or see which one it uses | Settings, VPN & tunnels. The menu bar shows the one in use, and its panel has the same switches. On the phone, the control panel shows and switches it |
| Add a VPN | Settings, VPN & tunnels, "Add…". Choose the WireGuard or OpenVPN file you got, or type the number of a ZeroTier network |
| Let the device connect a VPN at each start | Settings, VPN & tunnels. Connect it, then choose "Connect at each start" in the "…" menu next to it |
| Open an app from anywhere under your own domain | Settings, VPN & tunnels, "Set up…". Install Cloudflare's program, sign in, choose the app and its name. Your domain has to be managed by Cloudflare. [More about it](#public-addresses-with-cloudflare-tunnel) |
| Pause or remove a public address, or look if it works from outside | Settings, VPN & tunnels, the "…" menu next to it |
| See how much your public apps are used | Settings, VPN & tunnels, the chart below "Public addresses". For one address, click the gauge next to it, or tap it on the phone and choose "Statistics" |
| Choose who may use a port | Settings, Firewall. Turn it on, click an app, and open or close it for your home network, Tailscale and the internet. Tailscale only shows up if the Pi has it |
| Choose where an app may go by itself | Settings, Firewall. Click the app, then "Out". This works for services of Service Manager and of systemd |
| Open a port that no app in the list has | Settings, Firewall, "New rule" |
| Change the name that other Bluetooth devices see | Settings, Bluetooth. The pen next to the name. Leave it empty to use the name of the device |
| Make the processor up to 5% faster | Settings, About, "Speed up…". The button shows only if the device can do it safely |
| Use the desktop as another user | Click your name in the menu bar and choose one |
| See what takes up the space | Settings, Storage. For the map of the largest folders, open Disks and choose the disk of the system |
| Open more shells | Cmd-T for a tab, Cmd-1 to 9 to choose one, Cmd-W to close it. Cmd-N for another window |
| See CPU, memory, storage, network and temperature | Open System Monitor in the Dock, or click the temperature in the menu bar |
| See the frequency of CPU, GPU and RAM | System Monitor, Overview. Click one for more, such as the GPU's cores, voltage, screens and video formats |
| See which process uses a port or folder | System Monitor, Processes. Search for the port, folder or name |
| Choose how often live numbers come in | "Refresh every" at the top of the System Monitor, "My apps" and Web: 1 to 30 seconds. One choice counts for all of them. Local names, System services, Scheduled, At startup and Certificates change seldom, so each has a choice of its own: 10 seconds to 5 minutes. The round arrow next to it reads at once |
| End a process or read its log | Click it, then Quit or Show log. A right-click also offers to end its subprocesses |
| Keep an app of yours running on the Pi | Open Service Manager in the Dock, then drop the app's files on it |
| See what each service uses, or its log | Service Manager. Click a service for charts, log and settings |
| Open a service in the browser, or copy its address | Its address is under its name in Service Manager, with a button to copy it. On the service's page, click the address to open it |
| Put a new version of your app on the Pi | Service Manager, click the service, then "Upload new version" |
| Add an app to the Pi, update it or remove it | Store. The sign of the Store shows how many have a newer version |
| Update Stoker | Its page in the Store. When there is a newer one, a line at the top of Service Manager leads there |
| Start, stop or restart a service of the system | Service Manager, System services |
| Run a script every day or every few minutes | Service Manager, Scheduled, "New job". Choose a cron job or a systemd timer there. "Check the file" says if the script is there and may run |
| Run a script at each start | Service Manager, At startup, "New script" |
| Name, pause, change or delete a job | Service Manager, Scheduled. The switch in its row pauses it, and "Edit" opens the same form |
| See the cron jobs of the system | Service Manager, Scheduled, the switch "System cron jobs". It shows only if there are any |
| Read and save the logs of the Pi | Service Manager, Logs |
| Give the Pi, a printer or a camera a name at home | Service Manager, Local names, "New name". Without an address, the name leads to the Pi |
| Change the name of the Pi | Service Manager, Local names, the pen next to its name |
| Put an app on the internet under your own domain | Service Manager, Web, "New address", "On the internet". "Check now" shows what is still open |
| Give an app an https address | Service Manager, Certificates. The Pi needs Tailscale for it |
| Sign in with a key, turn off passwords, change the SSH port | Settings, SSH |
| Get in from a phone or Wi-Fi that hangs after signing in | Settings, SSH, "Works on every Wi-Fi" |
| Choose who may sign in over SSH, and manage their keys | Settings, SSH, People. The switch lets a user in or keeps them out. Click the user for keys, password and more |
| Turn on I²C, SPI, 1-Wire or the serial port, or switch a pin | Settings, Hardware |
| Format, divide, enlarge or eject a disk | Disks in the Dock, then choose the disk |
| Set up a new disk | Disks, "Set up new disk". Choose the disk, what it is for and a name. It then opens again at each start |
| Share a folder at home | Disks, "Shared folders", then "Share a folder…". Choose who may open it, and give them a password for it |
| See the health of a disk | Disks, then choose the disk. The first time, the app asks if it may install smartmontools |
| Write down a task | Get Tasks from the Store and open it, then "New task". Give it a title, and a description, state and name if you like |
| Look into an SQLite file | Get Database Viewer from the Store, then double-click the file in Files. Or drop it on the window |
| Save a table as CSV | Database Viewer, the arrow at the top right |
| See what a service sends to a webhook | Get Webhook Catcher from the Store, start it, and give the service the address it shows |
| Change, move or delete a task | Click it. Or drag it to another column, click its ring when it is done, or right-click it |
| Start a new task file, or keep it in another place | Tasks, the path at the bottom left. It asks if your tasks should come along |
| Move around in the process list | Arrow keys. Left and Right close and open a branch, Cmd-Backspace asks to end it |

## Store

The Store has apps that you can add to your Pi: Tasks, Database Viewer, Webhook Catcher, Karvan, Uptime, Ulduz, Picraft, Stoker and Flue so far. It lists what is in [pi-remote-apps](https://github.com/ElmanAASTANOV/pi-remote-apps), where a [guide](https://github.com/ElmanAASTANOV/pi-remote-apps/blob/main/GUIDE.md) says how to make one of your own.

- Your computer or phone gets an app from GitHub, checks that it is signed, and brings it to the Pi. The Pi needs no internet for that.
- Its page shows the three steps: the download, the way to the Pi, and setting it up there. Its sign shows at once too, pale and with a ring that says how far it is. If the connection breaks, the app waits and tries again. If it does not get through, a click tries once more.
- The apps lie on the Pi, in `/usr/local/lib/pi-remote/apps`. So each computer and phone that opens this Pi has them.
- A number on the sign of the Store says how many have a newer version. "Update all" gets them. The Store looks for new versions when you open it, and "Check for updates" looks at once.
- Each app is marked with a category: Services, Productivity, Developer tools or Games. The buttons above the apps show only those of one category.
- Click an app to see its page: a picture, what it is good for, what it may do, its size and what is new. "Open" and "Remove" are at the top.
- If an app needs another one, both pages say so. Flue needs Stoker: "Get" on Flue brings both, and removing Stoker removes Flue too. The app asks before it does either.
- You remove every app there, and in the same way. What you made with it stays. For Stoker and Flue you can choose to delete that too, and then the app asks once more. In all other places, "Show in the Store" leads to that page.
- The window of an app runs in a closed box on your computer. It has no network, and reaches neither your computer nor the Pi. It can only ask Pi Remote for what its page in the Store lists, such as one file. A click in it may copy text to the clipboard, but it can never read what is there.
- Some apps bring a program for the Pi, which is not in that box. That of Database Viewer runs only while it answers, as you. That of Webhook Catcher runs in Stoker while you let it, as a user of its own. The page in the Store says so.
- An app can open a kind of file. A double-click in Files then opens it there, and "Open as text" in its menu still leads to the Text Editor. If you don't have the app yet, Files offers it.
- Apps share the one connection to the Pi. Each asks one thing at a time, at most 30 in a minute, and reads nothing while you don't see it.
- Tasks was a part of Pi Remote until version 0.20. If you have tasks on a Pi, the app gets Tasks from the Store once by itself.

## Tasks

Tasks comes from the [Store](#store). It keeps everything in one Markdown file on the Pi. Nothing new runs there. The first time, Tasks offers to create `Tasks.md` in your home folder. "Change" chooses another folder or name, or a file that you have.

```markdown
# Tasks

## To do

- [ ] Put a fan on the Pi @lena
  It reaches 71 °C when Motorhaus is busy.

## In progress

- [ ] Weather station in the garden @"Anna Maria"

## Done

- [x] Turn on the firewall @pi
```

- You can change the file by hand or with a script. Tasks reads it again when its window comes to the front. Lines it does not understand stay in the file.
- If the file changed since Tasks read it, Tasks reads it again and makes your change on top, so nobody's work is lost.
- If the Pi can't be reached, your changes wait and Tasks says so. The app asks before it quits or leaves the Pi with changes that are not saved.
- Your computer remembers which file you chose, for each user of each Pi. If you rename or move the file in Files, Tasks follows.
- On the phone, the three columns lie side by side: swipe, or tap a tab. A tap on the ring moves a task one on. Hold a card for its menu, or carry it to another place or onto a tab.
- The phone remembers its own choice of file. If you keep your tasks in another place than usual, choose it there too.

## Database Viewer

Database Viewer comes from the [Store](#store). It opens files with `.db`, `.db3`, `.sqlite` or `.sqlite3` at the end of their name.

- The file stays on the Pi. A small program there reads it, and only the rows you see come over. It runs only while it answers, with 2 to 5 MB of memory, also for large files.
- It only reads, and never holds up the app that writes.
- It shows 20 rows at a time, or up to 1,000 if you choose so. Click the head of a column to sort by it or to filter by its values. Drag its edge to make it wider.
- "Query" takes SQL that reads, with joins. It offers the names of your tables and columns while you type.
- The arrow at the top right saves the table, or what a filter or query leaves, as CSV on your computer or phone.
- "Open a database" shows the places and folders as Files does, with only the databases in them. It starts with the files you had open before. You can also drop a file on it, from Files or from your computer. One from your computer is copied to the Pi first, and the app asks before that.

## Webhook Catcher

Webhook Catcher comes from the [Store](#store) and needs Stoker. It helps you to see what GitHub, a shop or a sensor sends, before you write the app for it.

- "Start" gives you an address with a secret part. What comes there shows at once, with its headers and its body.
- "Send it again" sends the same request to any address, such as `http://localhost:3000/hook` for an app of yours on the Pi, or a server elsewhere. It goes out from the Pi, with all its headers.
- You choose what it answers, such as 200 or 500, to see what the other side does then.
- It keeps what it caught in memory only, and stops by itself after 8 hours. It uses about 3 MB.
- At home the address works as it is. If the firewall of the Pi is on, the app offers to open the port. For services on the internet, "Give it a web address" leads to [Flue](#web-addresses-and-flue), and your own domain has to lead to your Pi.

## Service Manager and Stoker

Service Manager keeps your own apps running on the Pi. When you open it the first time, it leads you to the [Store](#store) to get Stoker, a small program written in Rust that starts your apps with the Pi and starts them again when they fail.

- It needs systemd, and a Raspberry Pi, another ARM device (32-bit or 64-bit) or a PC with a 64-bit Intel or AMD processor.
- It runs Node apps and finished programs, from Rust, Go or C for example. Nothing is built on the Pi: a Node app arrives with its `node_modules`, a program is built for the chip of the device. The app warns you about files that were made for a Mac or another chip.
- For Node apps, Node has to be on the Pi already. Install it with `sudo apt install nodejs`, for example. Stoker also finds it if the user of the service got it with nvm or Volta.
- Give a service any name you like, and change it later. Stoker makes the name of its folder from the first one.
- Each service has its own folder in `/var/lib/stoker/apps`, a user it runs as, arguments, variables, a memory limit and a log.
- It can pass a port on, such as 80 to 3000. This works for TCP. With Flue on the Pi, Flue does this instead. The form checks while you type if somebody else uses a port, and offers a free one.
- It can run up to 20 copies of a service. Each copy has a port of its own, and Flue shares the visitors between them. You see what each copy uses.
- An app from the Store runs only once, unless its author says that it can do more, as Bulud and Ulduz can. Two instances of the others would send each message twice, for example, or not know what the other one did. The windows of Bulud and Ulduz show how many run, and "Change" there leads to this setting.
- A service with a port shows its address, such as `http://raspberrypi.local:3000`, ready to copy.
- It shows CPU, memory, network and disk of each service. If the device can't count the network of a single service, the app shows "–".
- "My apps" lists only services that Stoker runs. "System services" shows those of systemd.
- When a service ends, and its settings don't say otherwise, Stoker starts it again after 1 second, then 2, 4 and so on, up to 30. After 10 runs in a row that each lasted less than 30 seconds, it gives up until you start the service again.
- You can change and read the log of services that run as your own user. Those of others take root, and so does passing on a port below 1024.
- The settings are files in `/etc/stoker/services`, one per service. On the Pi, `stoker help` shows how to do the same from a shell. See [Settings of a service](#settings-of-a-service).
- When the Store has a newer Stoker, Service Manager says so, and "Show in the Store" opens its page with "Update". Services keep their settings, files and logs. What ran runs again, what was stopped stays so. If the new one does not start, the old one comes back.
- After an update, and when the Pi starts, services start one after the other: the next one waits until the last has calmed down, 20 seconds at most.
- You remove Stoker on its page in the Store. The settings, logs and files of your services stay, unless you choose to delete them. From a shell, `sudo stoker uninstall` keeps them and `sudo stoker uninstall --everything` deletes them.

### Settings of a service

The app writes these for you. You only need them to set up a service from a shell on the Pi. This is `weather.toml`:

```toml
name = "weather"
title = "Weather at home"
runner = "node"
entry = "server.js"
args = ["--city", "Baku"]
user = "pi"
ports = [3000]
restart = "always"
autostart = true
memory_limit_mb = 200
stop_seconds = 10

[[forward]]
from = 80
to = 3000

[env]
NODE_ENV = "production"
```

Only `name`, `runner` and `entry` are required. Stoker refuses a file with a setting it does not know.

| Setting | What it means | Without it |
|---|---|---|
| `name` | 1 to 40 small letters, digits and dashes, not starting with a dash. Also the name of its folder and files | Required |
| `title` | The name the app shows, up to 60 characters | `name` |
| `runner` | `node` for a Node app, `program` for a finished program | Required |
| `entry` | The file to run, seen from the folder of the service | Required |
| `args` | Arguments, as a list | None |
| `user` | Who it runs as. Can't change later | Whoever saves it |
| `dir` | The full path of its folder. Can't change later | `/var/lib/stoker/apps/<name>`, which Stoker makes |
| `ports` | The ports it listens on. It gets the first one in the variable `PORT` | None |
| `restart` | `always`, `on-failure` or `never` | `always` |
| `autostart` | Start it when the Pi starts | `true` |
| `memory_limit_mb` | Start it again when it uses more than this | No limit |
| `stop_seconds` | How long it may take to end before it is killed, 300 at most | `10` |
| `forward` | Pass TCP traffic on from one port to another. Repeat the block for more | None |
| `env` | More variables. It does not get those of your shell | None |

```sh
sudo stoker save --new < weather.toml   # sudo, because it passes on port 80
cp -r my-app/. /var/lib/stoker/apps/weather/
stoker start weather
```

To change a service later, let Stoker write the file, so that it checks the settings and knows about them at once:

```sh
stoker show weather > weather.toml
nano weather.toml
stoker save < weather.toml
stoker restart weather
```

Stoker reads the files in `/etc/stoker/services` only when it starts itself. If you edit one there, nothing changes until `sudo systemctl restart stoker`, which stops all services and then starts those with `autostart`.

### Web addresses and Flue

The page Web of Service Manager gives apps and websites an address such as `photos.local`, which works on the computers and phones at home without a domain. [Flue](https://github.com/ElmanAASTANOV/pi-remote-apps/tree/main/apps/flue), a small web server from the [Store](#store), does the work. It is not on the Pi until you get it there, and Stoker keeps it running. In the Android app, this is the app Web.

- Each address has an arrow to what it opens. Pull the arrow to another app or website to change it. On a phone, tap the address and choose "Connect to something else". The app asks first, and "Undo" takes it back.
- Click an app to see its requests on their way: from the address on the left to the copy on the right that answers. "Show each request" lists them instead and follows the newest one until you scroll up. On a phone, tap the app and choose "Show its requests". Flue remembers the last 60 requests, in memory and only while you look. It leaves out what comes after the `?` in an address.
- "My apps" shows the addresses of your apps even before you type a password. Flue tells everybody on the Pi where its addresses lead, but nothing else.
- **Websites** are folders with an `index.html`. Upload one, and it lies in `/srv/flue/<name>`, or choose a folder that is on the Pi already. It needs no app.
- **https:** Flue makes and renews the certificates for names at home. A browser warns about them until the device trusts Flue once. On the page Certificates, one button does this on a Mac or Windows computer. For a phone, scan the code there, and a page shows each step. The Android app opens that page itself.
- The app adds a certificate to your computer only if it is limited to names at home, such as those that end in `.local`. "Stop trusting…" takes it away again.
- The switch next to an address turns `http://` into `https://`, also called TLS. Next to it, "Encrypted" or "Not encrypted" says how it is now.
- For a name on the internet, bring your own certificate. "Check now" looks if the domain leads to your home, if the firewall of the Pi lets visitors in, and if a certificate fits, and shows what to type in at your router. To learn the address of your home on the internet, the Pi asks `1.1.1.1` of Cloudflare, and only when you click. From home, the app can't always tell if visitors get in. Then it says so.
- An address can ask for a key, and limit how often a visitor may ask.
- Flue needs port 80. If Stoker passes it on for one of your apps, it moves to Flue and the app keeps running. If another program has it, the app names it and asks: stop it, or let Flue use 8080 and 8443. It never offers to stop SSH, the network or containers.
- "My apps" shows what Flue itself uses, under "Behind your apps".
- When the Store has a newer Flue, the page Web says so, and "Show in the Store" opens its page with "Update". The new one takes over the open ports, so visitors still get answers. This works from Flue 0.1.2 on. If the new one does not start, the old one comes back.
- You remove Flue on its page in the Store. Its settings and certificates stay, unless you choose to delete them. Your apps and the folders of your websites stay in any case.

### Local names

The page Local names of Service Manager shows every name that ends in `.local` and where it leads. It asks for each name from your computer, so a check mark means that the name works there. In the Android app, this is the app Names, and the phone does the asking.

- **The name of the Pi:** the pen changes it, in `/etc/hostname`, `/etc/hosts` and Avahi, the program that tells your home the name. If your computer comes in by the old name, the app saves the new one. If it can't find the Pi under the new name, the Pi takes the old one back after 30 seconds.
- **Names you add** lead to the Pi or to another device. Before you add one, the Pi asks at home if somebody has it. A name may lead to the Pi before anything listens there. If an app on the page Web takes the name later, it leads to that app.
- These names work while the Pi is on. Another device needs an address that stays the same, which you set at your router. A name for the Pi itself goes along when the router gives the Pi a new address.
- With the first name, the Pi installs `avahi-utils` (320 KB) and starts the service `pi-remote-names`. The names are in `/etc/pi-remote/names`. When you delete the last one, the service goes too, and `avahi-utils` stays.

### The other pages

System services, Scheduled, At startup, Certificates and Logs work without Stoker. They need systemd, which Raspberry Pi OS and Debian have. Each page asks the Pi only while it is open, and nothing new keeps running there.

- A job is a cron job or a systemd timer, as you choose when you make it.
- A cron job is a line in the crontab of the user you choose. The app adds it at the end and leaves the other lines as they are. Its name is a comment above it, which starts with `#pi-remote-name#`. A cron job without a name shows as the script it starts. If the Pi is off at the time of a run, that run is skipped.
- A systemd timer or a startup script is a service of systemd in `/etc/systemd/system`, with a name that starts with `pi-remote-`, and a timer has a second file for its time. The script is in `/etc/pi-remote/tasks`. Both have a log, "Run now" and the result of the last run. A timer makes up for a missed run when the Pi is on again.
- The Pi runs all of these without the app. For another user or root, the Pi may ask for your password. If it does, a cron job does not show in the list afterwards, because reading it takes the password too.
- "Check the file" looks as the user the job runs as. A program or script has to be executable. A script that `python3`, `sh` or the like gets only has to be readable. It can't check what is only known when the job runs, such as a path with a variable in it, and it does not run anything.
- What a cron job prints is lost on most Pis, unless you let the app add it to a file.
- https away from home goes through `tailscale serve`. Only your own devices in Tailscale can open the address. Your network has to allow https once, and the app shows the page for it. The plain address stays.
- For https at home, see [Web addresses and Flue](#web-addresses-and-flue).

## Public addresses with Cloudflare Tunnel

Settings, VPN & tunnels makes an app on the device public under your own domain, such as `music.example.com`. The device opens a tunnel to Cloudflare, and Cloudflare brings visitors through it, with https. No port of your router opens, and the firewall can stay as it is.

- You need a free account at Cloudflare and a domain that Cloudflare manages.
- The device downloads Cloudflare's program `cloudflared`, about 40 MB, from Cloudflare's own releases, and compares its checksum. It gets the right one for the board, also for a Pi Zero or Pi 1. Once a day it looks for a newer version. If that one does not connect, the old one comes back.
- You sign in on the page of Cloudflare in your browser. The app never sees your password. The device keeps the sign-in in memory for up to an hour, so adding or removing an address later may ask you to sign in again. Pausing one never does.
- Only apps with a page for the browser can be public, and never SSH. The app opens the page first and warns you, more strongly if it sees nothing to sign in on. It can't tell for sure whether an app is safe.
- If your domain already uses the name, the app asks before it replaces that DNS entry.
- A name has one part in front of the domain, since the free certificate of Cloudflare covers no more: `music.example.com`, but not `my.music.example.com`.
- The tunnel starts again with the device. The page shows if it is connected, and "Check from outside" opens an address once as a visitor would.
- Removing an address also deletes its DNS entry, if you are signed in and Cloudflare allows it. If not, the page shows which entry to delete by hand.
- The tunnel needs port 7844 to the outside. Some networks at work or in a hotel block it.
- For the app, all visitors come from the device itself. Their real address is in the header `CF-Connecting-IP`.
- A tunnel that you set up by hand shows up too, but only to see.

The page also shows how much your public apps are used, by hour for a day and by day for a month: requests, and the data sent and received, for all addresses or one. Each address has a view of its own with today, yesterday, 7 and 30 days, its busiest day and the average. It also measures how fast the app answers on the device, how long the way to Cloudflare and back takes, and how much processor and memory the app uses. For that the device asks the app up to five times when you open the view, which shows up in the log of the app.

- The device counts with nftables in the kernel, and only what comes through the tunnel. Visitors from your home network are not in it. It doesn't record who visits or what they open.
- The numbers are written down once an hour, to spare the SD card, and go after a month. If the power fails, those of the last hour are lost.
- Bots count too, and one page often takes several requests. What Cloudflare answers from its own cache never reaches the device, so it is not in it.
- For an app that only speaks https, the device counts the data but not the requests. The same is true for systems older than Debian 12. Two addresses of the same port count for the first one.
- If nothing counts yet, for example since the device has no nftables, the page offers "Start counting" and installs what is missing.

## Dangerous changes

Some changes can break the Pi or lock you out: to turn off SSH or the firewall, stop a system service, format a disk, delete a user, and more. For these, a window says what will happen, and its button works only after 10 seconds. What nobody can bring back also wants a name typed in. Then the Pi asks for your password, if it has one for root.

- **SSH:** the Pi tries a new port or a new way to sign in for 30 seconds. Pi Remote opens a new connection meanwhile. If it can't, the Pi takes the change back.
- **Disks:** the Pi itself refuses to format, divide or erase the disk it runs from. Its last part can only grow. Right before each change it looks once more if it is still the same disk. Disks that open at each start never keep the Pi from starting when they are not there.
- **Shared folders:** the app keeps its shares in a file of its own, `/etc/samba/pi-remote.conf`, and leaves those alone that somebody wrote by hand. If Samba does not accept a change, the old settings come back. Only devices at home get in, and nobody gets in without a password unless you allow it.
- **Pins:** the app switches a pin only after you allow it, and never one that an interface uses.

## Firewall

Settings, Firewall decides who gets in at each port of the Pi, and where its apps may go by themselves. It is off until you turn it on.

- It uses nftables, which is part of the Linux kernel. The rules have a table of their own (`inet pi_remote`), so those of Tailscale and Docker stay as they are. If `ufw` or `firewalld` is on, the app leaves the ports to them.
- **Home network** is every private address, such as 192.168.x.x. **Tailscale** is what comes through its network card, and the app shows it only if the Pi has one. **Internet** is everybody else, and also your router itself, since some routers pass strangers on under their own address. At the port of SSH the router counts as home.
- **You can't lock yourself out.** The Pi tries each change for 30 seconds. Pi Remote opens a new connection meanwhile and tells the Pi to keep the change. If it can't, the Pi takes the old rules back. The way you are connected right now always stays open.
- Closing a port turns new visitors away. Those who are connected already stay until they leave.
- "Out" works for services of Service Manager and of systemd, not for programs you start by hand. It needs a system with nftables 1.0 or newer, such as Debian 12.
- On the Pi, `/usr/local/lib/pi-remote/firewall` puts the rules in place at each start, and your choices are in `/etc/pi-remote/firewall`. It does not keep running.
- Turning it on also adds the systemd service `pi-remote-firewall`, and something that looks up the home network again when it changes: a NetworkManager script (`/etc/NetworkManager/dispatcher.d/50-pi-remote-firewall`) or, without NetworkManager, a systemd timer that runs every 5 minutes. A systemd service that you limit under "Out" gets a small file of its own, `50-pi-remote-firewall.conf`, in `/etc/systemd/system/<service>.d`.
- To turn it off without the app: `sudo /usr/local/lib/pi-remote/firewall stop`. This takes away the rules and all of the above, but keeps the script and your choices for the next time, as turning it off in the app does.
- To remove the rest too, turn it off first, then run `sudo rm -r /usr/local/lib/pi-remote /etc/pi-remote/firewall`. Leave the rest of `/etc/pi-remote`: the scripts of your jobs are in there.

## Work on it

| Command | What it does |
|---|---|
| `pnpm install` | Get the web packages |
| `pnpm app` | Run it for development, with live reload. The app from which you start it, such as Terminal or your editor, needs the Local Network permission |
| `pnpm app:build` | Build `src-tauri/target/release/bundle/macos/Pi Remote.app` |
| `pnpm app:dmg` | The same, and a DMG file in `src-tauri/target/release/bundle/dmg` to pass on. It is for Macs with an Apple chip and not signed with an Apple Developer account, so other Macs must allow it once under System Settings, Privacy & Security |
| `pnpm release patch` | Let GitHub publish a new version, see [below](#publish-a-new-version). `minor` and `major` for larger changes |
| `pnpm try` | Open the built app with the two mock Pis (needs Docker) |
| `node scripts/get-store.mjs` | Get the apps of the Store into `test/store`, for the tests and the demo. If `../pi-remote-apps` is there and built, they come from there |
| `pnpm dev:demo` | Work on the screens in a browser with made-up data, at http://127.0.0.1:1421. `?open=Pi%20Zero%202` opens a device at once, `?ping=800` makes the line slow |
| `pnpm site` | Build the landing page with the demo, and show it at http://127.0.0.1:1422/pi-remote/ |
| `SITE_URL=https://example.com/pi-remote pnpm site:build` | Only build it, for that address. `dist-site` then holds all a web server needs |

### Texts and languages

No text stands in the code. Each has a name, and the names are the same in all languages: `src/texts/en.ts`, `de.ts` and `az.ts`. Both apps use them. A text that a language does not have yet shows in English.

- Add the English text to `src/texts/en.ts`, and show it with `say('files.moved', { n, to })` from `src/language.ts`. `rich` does the same for a text with bold words or links in it.
- Write whole sentences with their values in them. Don't put a sentence together from parts, because the order of words differs between languages.
- A text with a number has forms: `{ one: '{n} file', other: '{n} files' }`. Forms can also differ between `mac`, `linux`, `windows` and `phone`.
- Numbers, sizes, dates and lists go through `digits`, `count`, `dates` and `list`, so that they follow the language.
- The Rust part, the Android part and the scripts on the device send the name of a text and its values, see `src-tauri/src/said.rs`. The app makes the sentence.
- To see what is still in the code or has too little room, run `localStorage.language = 'test'` in the console of the demo and load it again. This made-up language marks each text and makes it a third longer.
- `pnpm test` fails if a text in the code has no name, if a name is not in use, or if a translation lost one of its values.

## Publish a new version

A push changes nothing for people who use the app. They get a new version only from a release. There are two ways to start one, and GitHub does the rest:

- On GitHub, open Releases, "Draft a new release", and choose a new tag with the next number, such as `v0.7.1`. Say what is new as below, and publish it.
- Or let it count for you: Actions, Release, "Run workflow", and choose how large the change is. `pnpm release patch` does the same from the command line, with the [GitHub CLI](https://cli.github.com):

```sh
pnpm release patch                       # 0.2.0 becomes 0.2.1, for repairs
pnpm release minor "## Added
- One line for each change
## Fixed
- Another one"                           # 0.2.1 becomes 0.3.0, for new features
pnpm release this                        # the number stays, if it was raised before
```

The titles are Added, Changed, Fixed, Removed and Security. The page of the release on GitHub gets those that have something below them, and the version as its heading. The app shows one list, and says what was fixed, changed or removed in the line itself. Without a text, the titles of the commits since the last version say what is new. The workflow builds the app for the Mac, Linux, Windows and Android, signs it, and puts the files on GitHub. That takes about 20 minutes. If a step fails, nobody gets the version. Run the failed jobs again, or repair it and publish a higher number.

- A release runs no tests. They run for each pull request only, so what is pushed to `main` without one gets out untested.
- The version is the number of the tag. The one in `package.json` and the files in `src-tauri` and `android` is only for what you build yourself.
- A release made on GitHub is marked as a pre-release until its files are there. The app always looks at the newest full release, so a release without files would leave everybody without updates.
- To try a version first, tick "Set as a pre-release" yourself. It gets its files too, but stays one, so nobody gets it as an update. Later, make it the latest release to give it to everybody.
- Only what is on `main` can become a release.
- The last step puts the [landing page](#put-the-landing-page-online) online, as it is in that version. If only that step fails, the release is out all the same.

### Put the landing page online

The page is a Cloudflare Worker with static files, see [`wrangler.jsonc`](wrangler.jsonc). A push to `main` does not change it. Each release does, and for a change to the page alone there is Actions, Website, "Run workflow". It has to be set up once:

1. In the settings of the repository, under Secrets and variables, Actions, add the secrets `CLOUDFLARE_API_TOKEN` (allowed to edit Workers scripts in the one account, nothing else) and `CLOUDFLARE_ACCOUNT_ID`, and the variable `SITE_URL`, such as `https://example.com/pi-remote`.
2. Run the workflow once, so that Cloudflare has the Worker `pi-remote`.
3. In Cloudflare, open that Worker, Settings, Domains & Routes, and add the route `example.com/pi-remote*`. Other routes of the domain stay as they are.

The page has a `sitemap.xml` to hand in at Google Search Console and Bing Webmaster Tools. A `robots.txt` only counts at the top of the domain, so there is none here.

### The keys

The key to sign with is `~/.tauri/pi-remote.key` on the Mac that made the first releases, and the secret `TAURI_SIGNING_PRIVATE_KEY` in the settings of the repository, under Secrets and variables, Actions. It is not in this repository. Keep a copy in a safe place: the app installs only updates signed with this key, so without it nobody gets an update again. Whoever has it can send updates to every user, and so can everybody who may push to the repository, because a workflow can use the secret. Pull requests from forks can't.

The Android app needs a key of its own. Make it once, before the first release with an APK:

```sh
android/scripts/new-key
```

It puts the key and its password into `~/.tauri/pi-remote-android.p12` and `~/.tauri/pi-remote-android.p12.password`, and adds the secrets `ANDROID_KEY` and `ANDROID_KEY_PASSWORD` to the repository. Keep a copy of both files too: phones take an update only if the same key signed it. Without the secrets, a release stops before it builds anything.

## Test it

| Command | What it checks |
|---|---|
| `pnpm check` | Types |
| `pnpm test` | Reading the device's answers, the System Monitor's sums and process tree, Wi-Fi, Bluetooth, VPNs and their files, users, disks, kinds, order and groups of files, favourites, the folder map, changes that wait for the device, cron schedules, permissions, line ends |
| `PI_REMOTE_VM=2250 pnpm test:ssh --test firewall -- --ignored` | Where apps may go, and a restart with the firewall on. Docker can't do that, so it takes a machine of its own, such as Debian in QEMU, with its SSH on this port of the Mac. Everything on it may get lost |
| `PI_REMOTE_VM=2250 pnpm test:ssh --test programs -- --ignored` | That all apps of the Store install, run and go again on a machine of its own, such as Debian for Intel and AMD in QEMU. Everything on it may get lost |
| `node scripts/get-store.mjs`, `pnpm fake-pi`, then `pnpm test:ssh` | SSH, host keys, signing in with a password, the terminal, file actions, copies to another disk, Trash, uploads, downloads, backups, acting as others, live readings, logs, ending processes, Wi-Fi, users, date and time, restarting, Bluetooth, VPNs, the processor speed, the firewall, Stoker and Flue, against the mock Pis. `far_away` puts a line with 400 ms delay in between and counts the trips. `connections` counts how many connections the app opens. It empties the Trash on `fake-pi` |
| `pnpm --dir android test:ssh` | The same against the SSH client of the phone app, and that it gets through a network that loses answers |
| `test/box/run` | Tries to break out of the closed box that app windows run in, on this computer: first with the box left open, to prove that the test notices. `test/box/run-android` does it on a phone. Its app is one of its own |
| `PI_REMOTE_OPEN=fake-pi pnpm try` | Opens that device at once and prints the timings |

## Mock Pis

| Name | System | `sudo` |
|---|---|---|
| `fake-pi` | Debian 13, claims to be a Zero 2 W | No password |
| `fake-pi-old` | Debian 12 | Asks for a password: `raspberry` |

They run in Docker at the speed of the Mac. Model, memory size, cores, GPU, temperature and Wi-Fi of `fake-pi` are made up. Its CPU and memory use are what the container really uses. `fake-pi-old` shows the cores and memory of Docker's own Linux. Two small services, `weather` and `photo-sync`, give the System Monitor something to show. `pnpm try` starts them again if they are stopped, and files on them stay. `pnpm fake-pi` builds both anew, so files you put there are lost. `pnpm fake-pi:down` removes them.

Their Wi-Fi is a script that plays along: "Neighbour" takes any password with "right" in it, and "Cafe guests" cuts the Mac off, so the device goes back by itself. An address by hand works if it starts with 192.168.1 and the router is 192.168.1.1. Any other cuts the Mac off too. Their clock plays along as well: it shows the time you set, but never sets the real one, because all containers share the clock of Docker. If you restart one, it is away for 8 seconds, and for 40 if you shut it down. The memory card and the USB drive of `fake-pi` are made up too.

Their Bluetooth is a stand-in for BlueZ, the Bluetooth service of Linux: it hears a few made-up devices, and a made-up phone asks to pair when the mock is visible. The programs that talk to it, `bluetoothctl` and `busctl`, are the real ones. The new processor speed is only a number in a file there.

Their WireGuard, Tailscale and ZeroTier are made up as well. A WireGuard file whose server is `cut.example.com` cuts the Mac off, so the device disconnects by itself, and one with `gone.example.com` never connects. OpenVPN is the real one, and its test starts a server next to it.

Cloudflare is made up too: `test/fake-pi/cloudflared` stands in for its program, its sign-in, its DNS and its visitors, so no test needs an account.

## Where things are

- `src-tauri/src/probe.sh`: the script that runs on the device at connect
- `src-tauri/src/ssh.rs`: the shared SSH connections and host key checks. Only this part opens connections. Whatever else needs the device asks it: `script` for an answer, `stream` for news as they come, `start` for a command of its own, `transfer` for large files and `shell` for a terminal
- `src-tauri/src/seats.rs`: how many connections and sessions there may be. `src-tauri/tests/connections.rs` fails if there are more, or if another file opens one
- `src/pace.ts`: how often a page reads whose facts change seldom, on the desktop and the phone. It reads only while somebody can see the page
- `src-tauri/src/own.rs`, `link.rs`, `process.rs`, `find.rs` and `shells.rs`: the SSH client inside the app, for Windows and the phone
- `src-tauri/src/keychain.rs`: saves passwords in the Mac's keychain, the keyring of Linux or the Credential Manager of Windows
- `src/language.ts` and `src/texts`: the languages, see [Texts and languages](#texts-and-languages)
- `src-tauri/src/system.rs` and `src/system.ts`: what Mac, Linux and Windows do differently
- `src-tauri/src/tools/`: the small scripts behind the pages of Service Manager, one file each
- `src/disks.ts`, `src/shares.ts`, `src/probe/disks.ts`, `health.ts` and `shares.ts`, and `src/ui/disks/`: the Disks window. The pages of the phone are in `android/page/Disks.tsx`. `src-tauri/src/tools/disk*.sh` and `share*.sh` do the work on the device
- `src-tauri/src/login.rs`: keeps the password to sign in with and hands it to `ssh`
- `src-tauri/src/files.rs`: the file actions, one short script each
- `src-tauri/src/copying.rs`: copies and moves on the device, also to another disk
- `src-tauri/src/trash.rs` and `upload.rs`: the Trash on the device, and sending files to it
- `src-tauri/src/download.rs`: brings files from the device. `pack.rs` and `unpack.rs` do the packing on each system, and `dragging.rs` hands files to macOS when you drag them out
- `src-tauri/src/backup.rs`, `src/backup.ts` and `src/ui/settings/BackupPage.tsx`: backups
- `src-tauri/src/wifi.rs`: reads, saves and joins Wi-Fi networks
- `src-tauri/src/users.rs`: the accounts on the device
- `src-tauri/src/bluetooth.rs`: finds, pairs and connects Bluetooth devices
- `src/vpn.ts`, `src/vpnWords.ts`, `src/probe/vpn.ts` and `src/ui/settings/VpnPage.tsx`: the VPNs. The page of the phone is `android/page/Vpn.tsx`. `src/probe/vpnFile.ts` reads the files, and `src-tauri/src/tools/vpn*.sh` do the work on the device
- `src/tunnel.ts`, `src/tunnelWords.ts`, `src/probe/tunnel.ts`, `src/probe/traffic.ts`, `src/probe/speed.ts`, `src/ui/Traffic.tsx`, `src/ui/StatsSheet.tsx`, `src/ui/TunnelSheet.tsx` and `src/ui/settings/Tunnel.tsx`: the Cloudflare Tunnel. The phone has `android/page/Tunnel.tsx`, and `src-tauri/src/tools/tunnel*.sh` do the work on the device
- `src/living.ts`, `src/ui/Living.tsx` and `src/living.css`: what the wallpapers that show the device share. It reads the device with `src-tauri/src/tools/pulse.sh` and moves the drawings, `src/ui/Volcano.tsx`, `src/ui/Harbour.tsx`, `src/ui/Station.tsx`, `src/ui/Board.tsx`, `src/ui/Baku.tsx`, `src/ui/Munich.tsx` (also the Olympic Park) and `src/ui/Wiesn.tsx`, each with its own `.css`. The last three share `src/ui/scenery.tsx`
- `src-tauri/src/speed.rs`: tries, tests and keeps a new processor speed
- `src-tauri/src/clock.rs`: the date, time and time zone of the device
- `src-tauri/src/power.rs`: restarts the device or turns it off, and tells when it is back
- `src-tauri/src/monitor.rs`: the live readings, process details, logs and ending processes
- `src-tauri/src/store.rs` and `web.rs`: get the signed list and the apps from GitHub, and bring them to the device. `store.pub` is the key that signs them
- `src-tauri/src/closed.rs` and `closed.js`: the closed box that app windows run in
- `src/shop.ts`, `src/apps.ts` and `src/ui/Store.tsx`: the Store and the list of apps. `android/page/Store.tsx` is that of the phone
- `src/box.ts` and `src/useBox.ts`: what a window in the box may ask for, and the rules for connections. `src/appFiles.ts` remembers which files the user gave to an app
- `src/pulse.ts`: the one small reading that wallpapers and apps share
- `src-tauri/src/program.rs` and `src/programs.ts`: run the programs that apps bring along, pass on what they and their windows say to each other, and save what they write
- `src-tauri/src/stoker.rs`: puts Stoker on the device, updates and removes it, and passes requests on
- `src-tauri/src/parcel.rs`: looks through files before they go to the Pi, and warns about parts made for another system
- `src-tauri/src/flue.rs`: puts Flue on the device, updates and removes it, and sends websites
- `src-tauri/src/trust.rs`: lets this computer trust the certificates of Flue, and refuses any that counts for more than names at home
- `src/flue.ts`, `src/site.ts`, `src/reach.ts`, `src/walk.ts` and `src/probe/flue.ts`: what both apps need for web addresses and websites
- `src/gates.ts`: what a visitor from the internet passes on the way to the Pi. Both apps ask it
- `src/ui/manager/`: the pages Web and Certificates of the desktop app. Those of the phone are `Web.tsx`, `Site.tsx`, `Keys.tsx` and `Https.tsx` in `android/page/`
- `src/services.ts` and `src/ui/Service*.tsx`: the Service Manager
- `src/probe/graphics.ts`: what GPU each Raspberry Pi has, and what the readings say about it
- `src/probe/`: turns the script's answer into values
- `src/board/`: the 3D models of the boards. `boards.ts` says which part sits where, `render.ts` draws them
- `src/folders.ts` and `changes.ts`: what the app shows before the device has answered
- `src/update.ts` and `src-tauri/src/update.rs`: look for a new version of the app and install it. The phone has its own: `android/page/versions.ts`, `android/src/update.rs` and `Updater.kt`
- `.github/workflows/release.yml`: publishes one, with the scripts next to `scripts/release`
- `.github/workflows/checks.yml`: for every pull request, looks for known security problems in the packages, then tests, then builds for the Mac, Linux, Windows and Android. `scripts/changed-parts` says which of that a change needs
- `src/ui/Files.tsx` and `src/ui/files/`: the Files window, its views and its sidebar. `src/kinds.ts` tells what a file is from its name, `src/arrange.ts` sorts and groups
- `src/clipboard.ts` and `src/carry.ts`: copy, cut and paste, and dragging inside the app
- `src/pins.ts`: the favourites
- `src/places.ts`: where the icons on the desktop lie
- `src/dock.ts`: when the Dock hides and comes back, and which apps stay in it. `src/ui/DockApps.tsx` shows and moves them
- `src/launcher.ts` and `src/ui/Launcher.tsx`: the view of all apps
- `src/lift.ts`: carries icons and cards with the pointer, and lets the others slide
- `src/ui/Window.tsx`: moves and resizes windows, and fills a half of the screen with them
- `src/firewall.ts` and `src/ui/settings/Firewall*.tsx`: the firewall page. `src-tauri/src/firewall.rs` makes the rules, `firewall.sh` puts them in place on the device
- `src/textSize.ts`: the five text sizes. The styles count in `--px`, which is one pixel at normal size
- `src/waiting.ts`: counts open questions to the device and how long it takes to answer
- `android/`: the app for phones. It reads what both apps need from the folders above, see [its own page](android/README.md)
- `site/index.html`: the landing page
- `src/ui/`: the desktop and its apps. `src/ui/settings/` has one file per page

## Good to know

- The app signs in with your SSH key. If the device does not take it, the app asks for your password. You can also type it when you add a device. Once it worked, the app saves it in the Mac's keychain, unless you untick that. Without that, it stays in memory until you disconnect, and the app asks again next time. The pen next to a device shows its settings and the saved password, and lets you change or delete both. A host of your SSH config keeps its place in the file: changes stay in the app. macOS may ask if Pi Remote may use the keychain after you build the app anew. Codes from a second step, such as an authenticator app, are not supported.
- The editor opens text files up to 2 MB. If a file changed on the device since you opened it, saving asks first.
- The app shares its SSH connections, because each new one costs a small Pi time and memory. Everything runs over the first one, where the device allows 10 sessions. The app needs 2, plus one for each terminal, live list or log you can see. The second connection opens for the sixth of those, or if the first one is full. Large files share a third one, up to four at a time. With 18 terminals, lists and logs open, the app says that there is no room for more. Nothing reads in a minimized window. Checks that you still get in, as after a change of Wi-Fi or SSH, open a short connection of their own.
- File actions run as your own user, until you click "Act as root" or "Open as anna". Then that one window uses `sudo` on the device. If the device asks for your password, the app keeps it in memory until you disconnect.
- Saving as root asks first and keeps the old version in `/var/backups/pi-remote` on the device. Markdown files are the exception, because Tasks saves one after each change.
- The desktop shows `~/Desktop` on the device. The app creates that folder when you first put something there.
- An upload never overwrites. It asks, and Replace moves the old item to the Trash. A stopped upload leaves nothing behind.
- A download never overwrites either: a file whose name is taken gets a number, as in Finder. A Mac can't keep two names that differ only in capital letters, such as `a.txt` and `A.txt`, so only the first one arrives, and the app says which are missing.
- A backup holds the home folders, `/etc`, `/opt`, `/srv`, `/usr/local`, the data of Stoker, the jobs of all users, and a list of the programs you installed. Caches and the Trash stay out. It is no picture of the whole card, so on a new card you install the system first. A database that is written to meanwhile may be saved half-way, so export it first.
- The device only lists its files and sends those that changed, with low priority. Your Mac compares them, and keeps each content once, compressed. It keeps one backup for each of the last 7 days and the last 4 weeks, unless you choose other numbers.
- What you put back takes its old place, and the version of now goes to the Trash. If the Trash is on another disk, that version stays next to the new one with "(before)" in its name. Folders at the top, such as `/etc`, only come back in parts.
- A backup holds passwords and keys of the device. Only your user on the Mac can open its folder, but it is not encrypted. If root was closed to the app, the backup lacks what your user may not read, and says so.
- The device copies its own files, one job at a time and with low priority. A copy first goes to a hidden folder and moves into place when all of it is there, so a stopped one leaves nothing behind. A move to another disk deletes the old files only when the new ones are safely written.
- Your Mac sorts, groups and searches files, and makes the previews. The device only lists the folder and sends the file you look at, up to 25 MB for a picture and the first 32 KB of a text. The search looks at the names in the open folder only. Your Mac keeps the favourites, for each device.
- Files copied in the Mac's Finder can't be pasted with Cmd-V yet. Drag them in instead.
- On a slow line the app shows a change at once, marks it as sent, and takes it back with a message if the device refuses. The menu bar says what it waits for. Typing in the Terminal still shows up only after one trip there and back.
- The System Monitor reads every 2 seconds unless you choose otherwise, and only while its window is open and visible. It reads what the open page shows, and the totals for the sidebar. So another page takes a second to fill, and its rates one more. New programs may show their short name for up to 30 seconds on all pages but Processes. It asks as root if `sudo` needs no password. If not, it shows what your user may see and offers "Show everything".
- The model in the Overview comes from the name the device gives itself. A device without one, such as a PC, shows as a server. The models are simplified, not exact copies.
- A Raspberry Pi has one temperature sensor for all cores. For a process, 100% CPU means one full core.
- The GPU of a Raspberry Pi 1 to 3 and Zero does not count how busy it is, so the app shows only its frequency. A Pi 4 and later count it. The user needs to be in the group `video` to ask the GPU, which the first user of Raspberry Pi OS is. The device often does not tell the frequency of its RAM. Then the app shows the normal one of the model.
- Network use of a process counts TCP only. Linux keeps no count for UDP.
- Joining a Wi-Fi network runs on the device by itself. If this Mac can't reach the device on the new network within a minute, the device goes back to the old one. This needs NetworkManager, which Raspberry Pi OS uses since version 12. The app sends Wi-Fi and user passwords as input, never as part of a command, and does not keep them.
- New settings for the Wi-Fi in use are tried on a copy. If this Mac can't reach the device with them, the device takes the old ones again and the copy goes away.
- Seeing a saved Wi-Fi password needs admin rights on the device. It hides again after a minute. If Raspberry Pi Imager set up the network, the device may hold only a key of 64 digits made from the password. The key works in its place.
- Counting what takes up the space reads the size of every file on the main disk once, with low priority. The result stays until you disconnect or click "Count again".
- The time in the menu bar is the device's own. If its clock differs from your Mac's by more than half a minute, the panel behind it says so. Most Pis have no clock that goes on without power, so leave "Set from the internet" on if the device is online. After a change of the time zone the app starts cron again. Other programs may need a restart to follow.
- Bluetooth needs BlueZ 5 on the device, which Raspberry Pi OS has. The device is hidden from others until you let a phone find it. Then the app shows who wants to pair and asks you. For headphones and speakers, the Pi also needs a program that plays sound over Bluetooth, such as PipeWire. Bluetooth that you turn off stays off after a restart.
- The VPN part of the page is about the device and not about your Mac. It works with WireGuard, OpenVPN, Tailscale and ZeroTier. Other tunnels show up too, but only to see. The device needs the program for each, and the page shows the line that installs it. WireGuard needs none if the device uses NetworkManager.
- Connecting or disconnecting a VPN runs on trial. If your Mac can't reach the device any more, the device takes it back by itself within a minute. On a phone, keep the app open meanwhile: Android may pause it in the background, and then the device takes the change back too. The VPN through which your Mac comes in can't be turned off here. "Connect at each start" can only be chosen while the VPN is connected, because the app then knows that you still get in.
- From a WireGuard or OpenVPN file the app takes only the settings for the connection. It leaves out commands that the file would run on the device, and tells you which. The app does not use DNS servers that an OpenVPN server sends.
- The processor speed goes up by 5% at most, needs root, and is for Raspberry Pis only. The app does not touch the voltage. It says no if the device is too warm, if its power is weak, or if somebody set the speed by hand. The new speed first runs on trial: the Pi restarts with it once, and the app tests it for 20 seconds under full load. Only if all goes well does the app write it to `config.txt`. If the Pi hangs on trial, unplug it and plug it in again, and it starts at its old speed. To go back, move the slider to Normal and click "Restart at normal speed".
- The app asks GitHub for the number of the newest version when it starts, and every 12 hours while it is open. You can turn this off in Settings, App updates. It installs only files signed with its own key. A new version runs after a restart of the app. The Android app does the same, and Android itself also refuses a file with another key. It downloads over mobile data only if you say so. Since the app is not signed with an Apple Developer account, your Mac may ask again if Pi Remote may use the keychain and the local network.
- An SD card's maker and date come from the card itself. Cheap copies may lie.
- Quitting from the Dock's menu does not ask about unsaved text. Cmd-Q and the red button do.
- The last values read are kept in `~/Library/Application Support/dev.piremote.desktop`, readable only by you. They include cron lines, so a password written in a cron job would be in there too.

## Security

[SECURITY.md](SECURITY.md) says how to report a problem, what runs as root, where passwords are, and what Stoker and the firewall do and don't protect.

## License

[MIT](LICENSE). The font of the landing page, Familjen Grotesk, has [its own license](site/fonts/LICENSE), the SIL Open Font License.
