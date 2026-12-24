#!/bin/sh
# Starts two stand-in Pis on this Mac only (127.0.0.1):
#   fake-pi      port 2222, Debian 13, sudo without a password, claims to be a Zero 2 W
#   fake-pi-old  port 2223, Debian 12, sudo asks for a password
# Keys, SSH config and known hosts live in .run/, so your own ~/.ssh stays untouched.
set -e
cd "$(dirname "$0")"
RUN="$PWD/.run"
mkdir -p "$RUN"
[ -f "$RUN/key" ] || ssh-keygen -q -t ed25519 -N '' -C pi-remote-test -f "$RUN/key"

start() { # name base sudo port
  docker build -q -t "pi-remote-$1" --build-arg "BASE=$2" --build-arg "SUDO=$3" . >/dev/null
  docker rm -f "pi-remote-$1" >/dev/null 2>&1 || true
  docker run -d --name "pi-remote-$1" --hostname "$1" --privileged --cgroupns=private \
    --tmpfs /run --tmpfs /run/lock --memory 512m --cpus 2 -p "127.0.0.1:$4:22" "pi-remote-$1" >/dev/null
  docker exec -i "pi-remote-$1" sh -c \
    'cat > /home/pi/.ssh/authorized_keys && chown pi:pi /home/pi/.ssh/authorized_keys && chmod 600 /home/pi/.ssh/authorized_keys' < "$RUN/key.pub"
}
start fake-pi debian:trixie-slim yes 2222 & a=$!
start fake-pi-old debian:bookworm-slim no 2223 & b=$!
wait $a; wait $b

./start.sh

: > "$RUN/known_hosts"
for h in "fake-pi 2222" "fake-pi-old 2223"; do
  set -- $h
  printf 'Host %s\n  HostName 127.0.0.1\n  Port %s\n  User pi\n  IdentityFile %s/key\n  IdentitiesOnly yes\n  UserKnownHostsFile %s/known_hosts\n\n' "$1" "$2" "$RUN" "$RUN"
done > "$RUN/ssh_config"
echo "ready: $RUN/ssh_config"
