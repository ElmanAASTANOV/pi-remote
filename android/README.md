# Pi Remote for Android

The phone app. It offers what the desktop app does, on pages made for a phone. Everything that belongs only to the phone is in this folder. What both apps need stays where it was: this one reads those files from [`src`](../src) and [`src-tauri/src`](../src-tauri/src).

## Build it

You need Node.js, pnpm and Rust as for the desktop app, plus Java 21 and the Android SDK. On a Mac with Homebrew:

```sh
brew install openjdk@21
brew install --cask android-commandlinetools
sdkmanager 'platform-tools' 'platforms;android-37' 'build-tools;37.0.0' 'ndk;29.0.14206865'
rustup target add aarch64-linux-android arm-unknown-linux-musleabihf aarch64-unknown-linux-musl
pnpm install && cd android && pnpm install
```

| Command, in this folder | What it does |
|---|---|
| `pnpm dev:demo` | The app in a browser with made-up data, at http://127.0.0.1:1431. `?stoker` puts services there, `?stoker&flue` web addresses too, `?firewall=on` turns the firewall on, `?fail=unreachable&lost` shows a network that loses answers |
| `pnpm phone` | Run it on a phone or virtual phone for development, with live reload |
| `pnpm phone:build` | Build the APK: `gen/android/app/build/outputs/apk/universal/release/app-universal-release.apk`. It has a signature for trying it out |
| `pnpm check` and `pnpm test` | Types, and if the app knows every command that the shared code asks for |
| `pnpm test:ssh` | The tests of the desktop app against the SSH of the phone, and some of its own. Needs the mock Pis: `pnpm fake-pi` in the folder above. With fewer than 8 cores the parts run one after the other |

`scripts/android` finds Java and the SDK by itself if Homebrew put them there. Otherwise set `JAVA_HOME` and `ANDROID_HOME`.

## How it works

- An Android phone has no `ssh`, so the app brings a client: [russh](https://github.com/Eugeny/russh). The desktop app uses the same one on Windows, so it is in `src-tauri/src/`: `link.rs` makes one connection, `own.rs` shares it, and `process.rs` lets a command on the device look like a program of the phone. `src/ssh.rs` offers what the file of the same name in the desktop app does, so most files of the desktop app compile unchanged. `build.rs` changes a few lines in three of them.
- `page/` has the pages. They use the stores and the parsers of the desktop app. `page/system.ts` takes the place of `src/system.ts`.
- `page/nav.ts` knows where you are. Each app has its own pages one over the other, and `page/App.tsx` moves them. `page/apps.tsx` lists the apps, and `page/places.ts` keeps where they lie on the home screen and in which group.
- `page/touch.ts` follows the finger on the home screen. Nothing of ours starts at the rim of the screen, which belongs to Android: its own panel at the top, Back at the sides, its home screen at the bottom.
- `page/move.ts` moves things. The styles always say where something ends up, so nothing gets stuck half way. The moving wallpapers rest meanwhile, and as long as something covers them.
- `page/launch.ts` starts each change of page at once with an empty card, on which the page appears once it is ready.
- A phone's graphics chip is far slower than that of a computer, so three rules keep it smooth. Animate only `transform` and `opacity`. Let nothing move all the time, so that a home screen nobody touches draws nothing. Keep the layers few: a drawing with many moving parts needs `will-change: contents` around it, or each part gets a layer of its own. `adb shell dumpsys gfxinfo dev.piremote.android` says how a real phone does.
- The large scenes behind the home screen have a tall form of their own in `src/ui/Volcano.tsx`, `Harbour.tsx`, `Station.tsx`, `Board.tsx`, `Baku.tsx`, `Munich.tsx` and `Wiesn.tsx`, made of the same parts as the wide ones. `page/scene.ts` lets a scene that stands still show what the home screen has read already.
- `page/AppPage.tsx` shows an app from the [Store](../README.md#store). Its window fills the page, and our button to the home screen lies on top. `page/places.ts` gives it a place on the home screen, and remembers that place for when you open a device that does not have it.
- `page/thumbs.ts` finds the small picture inside of a photo and reads two at a time, only for what is in sight. `page/lately.ts` remembers the files you opened, on the phone.
- `gen/android` is the Android project that Tauri made, with our changes in it. `PhonePlugin.kt` does what only Android can: keep secrets, ask for a fingerprint, pick files and save to Downloads.
- `src/glance.rs` reads the four numbers of the home screen with one small script that keeps running, so a reading takes no new connection. It stops as soon as the page is out of sight.
- `page/versions.ts` decides when a new version gets in, `src/update.rs` asks GitHub which one is the newest, and `Updater.kt` downloads it, checks its key and hands it to Android. From Android 12 on this needs no question, unless the phone wants one.
- `page/careful.ts` makes it hard to turn off what matters: `page/GraveSheet.tsx` says what stops, waits ten seconds, and asks for a long press where you could lose the device.
- Passwords and the key of the phone are encrypted with a key from the Android Keystore.

## A network that loses answers

The SSH server of newer systems marks what it sends as background traffic, as soon as a connection runs commands without a terminal. Some Wi-Fi drops packets with that mark. Then you can sign in, but no answer arrives.

The app notices this: if the first answer is missing for 5 seconds, it runs the same command once without and once in a terminal. If only the second one answers, it offers "Fix it". That writes `IPQoS cs0 cs0` into the SSH settings of the device, so it stops marking. The device tries this for 30 seconds and takes it back if the app can't get in again. The switch is also in both apps, on the SSH page: "Works on every Wi-Fi".

## The key of the releases

Android installs an update only if the same key signed it. `scripts/new-key` makes that key once and gives it to GitHub, see [Publish a new version](../README.md#publish-a-new-version). An app you built yourself has another signature, so remove it before you install one from a release. That also removes its devices, passwords and backups. Such an app says so under App updates, and gets nothing from GitHub.
