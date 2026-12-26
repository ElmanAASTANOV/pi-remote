#!/bin/sh
# Starts the stand-in Pis again after Docker or the Mac was off. Files on them stay. Builds them first if there are none.
set -e
cd "$(dirname "$0")"
for n in fake-pi fake-pi-old; do docker container inspect "pi-remote-$n" >/dev/null 2>&1 || exec ./up.sh; done
docker start pi-remote-fake-pi pi-remote-fake-pi-old >/dev/null
for n in fake-pi fake-pi-old; do
  i=0; until docker exec "pi-remote-$n" systemctl is-active -q ssh || [ $i = 60 ]; do sleep .5; i=$((i + 1)); done
done

# Made-up hardware values, laid over the real ones inside the container only. They are gone after each stop.
docker exec -i pi-remote-fake-pi sh -e <<'SH'
if ! [ -d /sys/firmware/devicetree/base ]; then
  mount -t tmpfs none /sys/firmware
  mkdir -p /sys/firmware/devicetree/base
  printf 'Raspberry Pi Zero 2 W Rev 1.0\000' > /sys/firmware/devicetree/base/model
fi
# Debian 13 blocks an address after several failed logins. The tests fail on purpose, so turn that off here.
echo 'PerSourcePenalties no' > /etc/ssh/sshd_config.d/tests.conf
systemctl restart ssh
SH
# Those built before the firewall came lack nftables, and those built before Bluetooth the programs for it.
for n in fake-pi fake-pi-old; do
  docker cp -q bluetooth.service "pi-remote-$n:/etc/systemd/system/bluetooth.service"
  docker cp -q bluetoothd "pi-remote-$n:/usr/local/bin/bluetoothd"
  docker exec "pi-remote-$n" sh -c 'command -v nft >/dev/null || { apt-get update -qq && apt-get install -y -qq --no-install-recommends nftables; } >/dev/null 2>&1; command -v bluetoothctl >/dev/null || { apt-get update -qq && apt-get install -y -qq --no-install-recommends bluez python3-dbus python3-gi; } >/dev/null 2>&1; systemctl daemon-reload; systemctl enable -q bluetooth; systemctl restart bluetooth'
done
for n in fake-pi fake-pi-old; do for f in nmcli timedatectl date systemctl reboot; do docker cp -q $f "pi-remote-$n:/usr/local/bin/$f"; done; docker exec "pi-remote-$n" sh -c 'mkdir -p /etc/NetworkManager/system-connections; nmcli >/dev/null'; done
docker exec -i pi-remote-fake-pi sh -e < speed.sh
docker exec -i pi-remote-fake-pi sh -e < hardware.sh
for n in fake-pi fake-pi-old; do docker exec -i "pi-remote-$n" sh < busy.sh; done
echo 'the stand-in Pis are running'
