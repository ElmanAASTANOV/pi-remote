<p align="center"><img src="site/img/icon.svg" width="140" alt=""></p>
<h1 align="center">Pi Remote</h1>
<p align="center">A desktop for your Raspberry Pi, on your Mac, over SSH.</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="site/img/hero-dark.webp">
    <img src="site/img/hero-light.webp" width="920" alt="The desktop of a Pi with the System Monitor, Files and a Terminal open">
  </picture>
</p>

Pi Remote is a light Mac app that opens a macOS style desktop for a Raspberry Pi. The Mac draws everything. The Pi only runs small shell scripts, and nothing gets installed on it, unless you want the app to keep your own apps running there. For that it puts [Stoker](#service-manager-and-stoker), a small program, on the Pi. Connecting only reads. Files, users, networks and processes change only when you say so.

It also works with other Linux machines you reach over SSH. Debian and systems made from it fit best.

> [!NOTE]
> Version 0.1 is an early build. So far it has been tested on Debian 12 and 13 in containers that act like a Pi. Tests on real boards come next.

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
      <picture><source media="(prefers-color-scheme: dark)" srcset="site/img/storage-dark.webp"><img src="site/img/storage-light.webp" alt="The storage page with the memory card and a map of folders"></picture>
      <h3>Storage</h3>
      What is on the memory card, its partitions, and a map of the largest folders.
    </td>
    <td valign="top">
      <picture><source media="(prefers-color-scheme: dark)" srcset="site/img/network-dark.webp"><img src="site/img/network-light.webp" alt="The network page"></picture>
      <h3>Wi-Fi</h3>
      Join, save and change networks. If your Mac can't find the Pi on the new one within a minute, the Pi goes back.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <picture><source media="(prefers-color-scheme: dark)" srcset="site/img/files-dark.webp"><img src="site/img/files-light.webp" alt="A Files window with permissions"></picture>
      <h3>Files</h3>
      Drag files and folders in from the Mac. Rename, edit, change permissions, and use the Trash.
    </td>
    <td valign="top">
      <picture><source media="(prefers-color-scheme: dark)" srcset="site/img/users-dark.webp"><img src="site/img/users-light.webp" alt="The users page"></picture>
      <h3>Users</h3>
      See, add, change and delete accounts, or open a window as somebody else.
    </td>
  </tr>
  <tr>
    <td colspan="2" valign="top">
      <picture><source media="(prefers-color-scheme: dark)" srcset="site/img/services-dark.webp"><img src="site/img/services-light.webp" alt="Service Manager with three services, their address and what each one uses"></picture>
      <h3>Service Manager</h3>
      Keep your own Node apps and programs running. They start with the Pi and start again when they fail. <a href="#service-manager-and-stoker">Stoker</a>, a small program on the Pi, does the work.
    </td>
  </tr>
</table>

## Install it

You need a Mac with an Apple chip, SSH access to the device, and to build the app: [Node.js](https://nodejs.org), [pnpm](https://pnpm.io) and [Rust](https://rustup.rs) with rustup.

```sh
git clone https://github.com/ElmanAASTANOV/pi-remote.git
cd pi-remote
rustup target add arm-unknown-linux-musleabihf aarch64-unknown-linux-musl
pnpm install
pnpm app:dmg
```

The `rustup` line lets your Mac build Stoker for 32-bit and 64-bit Pis.

1. Open the DMG file in `src-tauri/target/release/bundle/dmg` and drag the app into Applications.
2. The app is not signed with an Apple Developer account. If macOS stops the first start, click Done, then "Open Anyway" under System Settings, Privacy & Security.
3. Choose your Pi. Hosts from your SSH config are in the list. For others, click "Add device". If the Pi does not know your SSH key, the app asks for your password. To go without one, run `ssh-copy-id pi@raspberrypi.local` once.
4. macOS asks if Pi Remote may find devices on your local network. Click Allow, or it can't reach your Pi. You can change this later under System Settings, Privacy & Security, Local Network.

To look at it without a Pi, run `pnpm dev:demo` and open http://127.0.0.1:1421. It shows the app with made-up data.

## Landing page

The page is [`site/index.html`](site/index.html), with its styles in [`site/style.css`](site/style.css), its script in [`site/page.js`](site/page.js) and its pictures in [`site/img`](site/img). The demo and the download on it only work after a build: `pnpm site` puts everything together in `dist-site` and shows it at http://127.0.0.1:1422.

## Use it

| To do this | Do that |
|---|---|
| Upload files or folders | Drag them from Finder onto the desktop, a Files window or a folder in it |
| Delete | Cmd-Backspace, or right-click and Move to Trash. Open the Trash in the Dock to put things back or empty it |
| Mark several items | Cmd-click, Shift-click or Cmd-A |
| Create a file or folder | Right-click on the desktop or in Files |
| Open a folder that belongs to somebody else | Click "Open as anna" (or root) in the window. "Back to pi" ends it |
| Change the wallpaper or the text size, choose light or dark | Settings, Appearance. A right-click on the desktop also opens it |
| Join a Wi-Fi network | Click the Wi-Fi sign in the menu bar, or Settings, Network |
| Change the address, user, port or saved password of a device | The pen next to it in the list of devices |
| See the Wi-Fi password and all settings, or change them | Settings, Network. For other saved networks, click the name in the list |
| Set up a Wi-Fi network without joining it | Settings, Network. "Save…" next to one nearby, or "Add network…" |
| See, add, change or delete users | Settings, Users |
| Use the desktop as another user | Click your name in the menu bar and choose one |
| See what takes up the space, and the disks and their parts | Settings, Storage |
| Open more shells | Cmd-T for a tab, Cmd-1 to 9 to choose one, Cmd-W to close it. Cmd-N for another window |
| See CPU, memory, storage, network and temperature | Open System Monitor in the Dock, or click the temperature in the menu bar |
| See which process uses a port or folder | System Monitor, Processes. Search for the port, folder or name |
| Choose how often the System Monitor reads | "Refresh every" at its top: 1 to 30 seconds, or pause |
| End a process or read its log | Click it, then Quit or Show log. A right-click also offers to end its subprocesses |
| Keep an app of yours running on the Pi | Open Service Manager in the Dock, then drop the app's files on it |
| See what each service uses, or its log | Service Manager. Click a service for charts, log and settings |
| Open a service in the browser, or copy its address | Its address is under its name in Service Manager, with a button to copy it. On the service's page, click the address to open it |
| Put a new version of your app on the Pi | Service Manager, click the service, then "Upload new version" |
| Update Stoker | "Update now" at the top of Service Manager. It shows only when there is a newer one |
| Move around in the process list | Arrow keys. Left and Right close and open a branch, Cmd-Backspace asks to end it |

## Service Manager and Stoker

Service Manager keeps your own apps running on the Pi. When you open it the first time, it asks if it may install Stoker, a small program written in Rust that starts your apps with the Pi and starts them again when they fail.

- It runs Node apps and finished programs, from Rust, Go or C for example. Nothing is built on the Pi: a Node app arrives with its `node_modules`, a program is built for the Pi's chip. The app warns you about files that were made for a Mac or another chip.
- Give a service any name you like, and change it later. Stoker makes the name of its folder from the first one.
- Each service has its own folder in `/var/lib/stoker/apps`, a user it runs as, arguments, variables, a memory limit and a log.
- It can pass a port on, such as 80 to 3000. This works for TCP. The form checks while you type if somebody else uses a port, and offers a free one.
- A service with a port shows its address, such as `http://raspberrypi.local:3000`, ready to copy.
- It shows CPU, memory, network and disk of each service. If the device can't count the network of a single service, the app shows "–".
- It lists only services that Stoker runs. The System Monitor shows everything else.
- The settings are files in `/etc/stoker/services`, one per service. On the Pi, `stoker help` shows how to do the same from a shell.
- When the app brings a newer Stoker, it offers to update the one on the Pi. Services keep their settings, files and logs. What ran runs again, what was stopped stays so. If the new one does not start, the old one comes back.
- After an update, and when the Pi starts, services start one after the other: the next one waits until the last has calmed down, 20 seconds at most.
- "Remove Stoker from the device…" is in the menu with the three dots.

## Work on it

| Command | What it does |
|---|---|
| `pnpm install` | Get the web packages |
| `pnpm app` | Run it for development, with live reload. The app from which you start it, such as Terminal or your editor, needs the Local Network permission |
| `pnpm app:build` | Build `src-tauri/target/release/bundle/macos/Pi Remote.app` |
| `pnpm app:dmg` | The same, and a DMG file in `src-tauri/target/release/bundle/dmg` to pass on. It is for Macs with an Apple chip and not signed with an Apple Developer account, so other Macs must allow it once under System Settings, Privacy & Security |
| `pnpm try` | Open the built app with the two mock Pis (needs Docker) |
| `pnpm dev:demo` | Work on the screens in a browser with made-up data, at http://127.0.0.1:1421. `?open=Pi%20Zero%202` opens a device at once, `?ping=800` makes the line slow |
| `pnpm site` | Build the landing page with the demo and the DMG, and show it at http://127.0.0.1:1422. Needs `pnpm app:dmg` first |
| `pnpm site:build` | Only build it. `dist-site` then holds all a web server needs |

## Test it

| Command | What it checks |
|---|---|
| `pnpm check` | Types |
| `pnpm test` | Reading the device's answers, the System Monitor's sums and process tree, Wi-Fi, users, disks, the folder map, changes that wait for the device, cron schedules, permissions, line ends |
| `pnpm fake-pi`, then `pnpm test:ssh` | SSH, host keys, signing in with a password, the terminal, file actions, Trash, uploads, acting as others, live readings, logs, ending processes, Wi-Fi, users and Stoker, against the mock Pis. `far_away` puts a line with 400 ms delay in between and counts the trips. It empties the Trash on `fake-pi` |
| `scripts/test-stoker` | Stoker, the program in `stoker/` that keeps services running, on the running `fake-pi` |
| `PI_REMOTE_OPEN=fake-pi pnpm try` | Opens that device at once and prints the timings |

## Mock Pis

| Name | System | `sudo` |
|---|---|---|
| `fake-pi` | Debian 13, claims to be a Zero 2 W | No password |
| `fake-pi-old` | Debian 12 | Asks for a password: `raspberry` |

They run in Docker at the speed of the Mac. Model, memory size, cores, temperature and Wi-Fi of `fake-pi` are made up. Its CPU and memory use are what the container really uses. `fake-pi-old` shows the cores and memory of Docker's own Linux. Two small services, `weather` and `photo-sync`, give the System Monitor something to show. `pnpm try` starts them again if they are stopped, and files on them stay. `pnpm fake-pi` builds both anew, so files you put there are lost. `pnpm fake-pi:down` removes them.

Their Wi-Fi is a script that plays along: "Neighbour" takes any password with "right" in it, and "Cafe guests" cuts the Mac off, so the device goes back by itself. An address by hand works if it starts with 192.168.1 and the router is 192.168.1.1. Any other cuts the Mac off too. The memory card and the USB drive of `fake-pi` are made up too.

## Where things are

- `src-tauri/src/probe.sh`: the script that runs on the device at connect
- `src-tauri/src/ssh.rs`: the shared SSH connection and host key checks
- `src-tauri/src/keychain.rs`: saves passwords in the Mac's keychain
- `src-tauri/src/login.rs`: keeps the password to sign in with and hands it to `ssh`
- `src-tauri/src/files.rs`: the file actions, one short script each
- `src-tauri/src/trash.rs` and `upload.rs`: the Trash on the device, and sending files to it
- `src-tauri/src/wifi.rs`: reads, saves and joins Wi-Fi networks
- `src-tauri/src/users.rs`: the accounts on the device
- `src-tauri/src/monitor.rs`: the live readings, process details, logs and ending processes
- `src-tauri/src/stoker.rs`: puts Stoker on the device, updates and removes it, and passes requests on
- `src-tauri/src/parcel.rs`: looks through files before they go to the Pi, and warns about parts made for another system
- `stoker/`: the program that keeps services running. It shares no code with the app
- `src/services.ts` and `src/ui/Service*.tsx`: the Service Manager
- `src/probe/`: turns the script's answer into values
- `src/board/`: the 3D models of the boards. `boards.ts` says which part sits where, `render.ts` draws them
- `src/folders.ts` and `changes.ts`: what the app shows before the device has answered
- `src/textSize.ts`: the five text sizes. The styles count in `--px`, which is one pixel at normal size
- `src/waiting.ts`: counts open questions to the device and how long it takes to answer
- `site/index.html`: the landing page
- `src/ui/`: the desktop and its apps. `src/ui/settings/` has one file per page

## Good to know

- The app signs in with your SSH key. If the device does not take it, the app asks for your password. You can also type it when you add a device. Once it worked, the app saves it in the Mac's keychain, unless you untick that. Without that, it stays in memory until you disconnect, and the app asks again next time. The pen next to a device shows its settings and the saved password, and lets you change or delete both. A host of your SSH config keeps its place in the file: changes stay in the app. macOS may ask if Pi Remote may use the keychain after you build the app anew. Codes from a second step, such as an authenticator app, are not supported.
- The editor opens text files up to 2 MB. If a file changed on the device since you opened it, saving asks first.
- Everything runs over one SSH connection. A device allows 10 sessions on it, and the app needs 2, plus one for each terminal, live list or log you can see. A second connection opens only for a fourth terminal, or if the first one is full. Large uploads and Wi-Fi changes get one of their own.
- File actions run as your own user, until you click "Act as root" or "Open as anna". Then that one window uses `sudo` on the device. If the device asks for your password, the app keeps it in memory until you disconnect.
- Saving as root asks first and keeps the old version in `/var/backups/pi-remote` on the device.
- The desktop shows `~/Desktop` on the device. The app creates that folder when you first put something there.
- An upload never overwrites. It asks, and Replace moves the old item to the Trash. A stopped upload leaves nothing behind.
- On a slow line the app shows a change at once, marks it as sent, and takes it back with a message if the device refuses. The menu bar says what it waits for. Typing in the Terminal still shows up only after one trip there and back.
- The System Monitor reads every 2 seconds unless you choose otherwise, and only while its window is open and visible. It asks as root if `sudo` needs no password. If not, it shows what your user may see and offers "Show everything".
- The model in the Overview comes from the name the device gives itself. A device without one, such as a PC, shows as a server. The models are simplified, not exact copies.
- A Raspberry Pi has one temperature sensor for all cores. For a process, 100% CPU means one full core.
- Network use of a process counts TCP only. Linux keeps no count for UDP.
- Joining a Wi-Fi network runs on the device by itself. If this Mac can't reach the device on the new network within a minute, the device goes back to the old one. This needs NetworkManager, which Raspberry Pi OS uses since version 12. The app sends Wi-Fi and user passwords as input, never as part of a command, and does not keep them.
- New settings for the Wi-Fi in use are tried on a copy. If this Mac can't reach the device with them, the device takes the old ones again and the copy goes away.
- Seeing a saved Wi-Fi password needs admin rights on the device. It hides again after a minute. If Raspberry Pi Imager set up the network, the device may hold only a key of 64 digits made from the password. The key works in its place.
- Counting what takes up the space reads the size of every file on the main disk once, with low priority. The result stays until you disconnect or click "Count again".
- An SD card's maker and date come from the card itself. Cheap copies may lie.
- Quitting from the Dock's menu does not ask about unsaved text. Cmd-Q and the red button do.
- The last values read are kept in `~/Library/Application Support/dev.piremote.desktop`, readable only by you. They include cron lines, so a password written in a cron job would be in there too.
