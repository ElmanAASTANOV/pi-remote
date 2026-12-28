
PATH=$PATH:/usr/local/sbin:/usr/sbin:/sbin
# What the app shows as the reason, word for word.
say() { echo "$*" >&2; exit 44; }
root() { [ "$(id -u)" = 0 ] || exit 43; }
has() { command -v "$1" >/dev/null 2>&1; }
systemd() { [ -d /run/systemd/system ] || say 'This needs systemd, which this system does not use'; }

# A change that could cut off the Mac is on trial. $1 is its number, $2 what takes it back. Unless a new connection
# from the Mac says "keep", the device does that by itself after 30 seconds, or after $3. Whoever renames the file first decides.
# A used file keeps its new name: it is a few bytes in memory, gone with the next restart.
trials=/run/pi-remote-trials
number() { case $1 in '' | *[!0-9a-z]*) exit 2 ;; esac; }
arm() {
  number "$1"
  mkdir -p -m 700 $trials && printf '%s\n' "$2" > "$trials/$1" || say 'The device could not prepare a way back, so nothing has changed'
  systemd-run -q --collect --unit "pi-remote-trial-$1" sh -c 'sleep "$2"; mv "$1" "$1.undone" 2>/dev/null && sh "$1.undone"' sh "$trials/$1" "${3:-30}" ||
    say 'The device could not prepare a way back, so nothing has changed'
}
disarm() { number "$1"; mv "$trials/$1" "$trials/$1.off" 2>/dev/null; systemctl stop "pi-remote-trial-$1" 2>/dev/null; }
