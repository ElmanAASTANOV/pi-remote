# Gets Cloudflare's program, and looks once a day for a newer one, as its own installer does. It stands open to the internet, so an old one is no good.
root; systemd; alone
if ! has curl; then
  has apt-get || say said.deviceNeedsProgramCurl
  get() { DEBIAN_FRONTEND=noninteractive timeout 600 apt-get -o DPkg::Lock::Timeout=60 install -y -q --no-install-recommends curl ca-certificates 2>&1 < /dev/null 9>&-; }
  says=$(get) || { timeout 600 apt-get -o DPkg::Lock::Timeout=60 update -q > /dev/null 2>&1 < /dev/null 9>&-; says=$(get); }
  has curl || say said.deviceCouldNotInstallIt says "$(printf '%s\n' "$says" | grep '^E:' | head -n 1)"
fi
mkdir -p "${prog%/*}" && chmod 755 "${prog%/*}" || say said.diskDeviceFullOr
cat > $getter <<'SH' || say said.diskDeviceFullOr
#!/bin/sh
# From Pi Remote: gets the version of cloudflared that Cloudflare recommends, if it is another one than now.
# Ends with 0 if all is well, 2 without an answer, 3 if the file is damaged, 4 if it does not run here, 5 if the disk is full.
to=/usr/local/lib/pi-remote/cloudflared u=pi-remote-tunnel
# Cloudflare has a second file for 32 bits, "armhf", which a Pi Zero or Pi 1 can't run. This one runs on all of them.
# What counts is the kernel: the program brings along all that it needs.
case $(uname -m) in aarch64 | arm64) a=arm64 ;; armv*) a=arm ;; x86_64 | amd64) a=amd64 ;; i?86) a=386 ;; *) exit 4 ;; esac
says=$(curl -fsS -m 30 "https://update.argotunnel.com?os=linux&arch=$a" 2>/dev/null) || exit 2
part() { printf %s "$says" | sed -n "s/.*\"$1\": *\"\([^\"]*\)\".*/\1/p"; }
version=$(part version) url=$(part url) sum=$(part checksum)
case $url in https://github.com/cloudflare/cloudflared/releases/download/*) ;; *) exit 2 ;; esac
printf %s "$version" | grep -qE '^[0-9.]{5,20}$' && printf %s "$sum" | grep -qE '^[0-9a-f]{64}$' || exit 2
[ ! -x $to ] || [ "$(cat $to.version 2>/dev/null)" != "$version" ] || exit 0
trap 'rm -f $to.new' EXIT
[ "$(df -Pk "${to%/*}" | awk 'NR == 2 { print $4 }')" -gt 90000 ] || exit 5
curl -fsSL --speed-limit 500 --speed-time 60 -o $to.new "$url" 2>/dev/null || exit 2
[ "$(sha256sum < $to.new | cut -d' ' -f1)" = "$sum" ] || exit 3
chmod 755 $to.new && timeout 60 $to.new --version > /dev/null 2>&1 || exit 4
was=; [ ! -x $to ] || { mv $to $to.old && was=$(cat $to.version 2>/dev/null); }
mv $to.new $to && echo "$version" > $to.version || exit 5
systemctl is-active -q $u || { rm -f $to.old; exit 0; }
systemctl restart --no-block $u
port=$(sed -n 's/^metrics //p' /etc/pi-remote/tunnel/about)
n=0
while [ $n -lt 90 ]; do
  curl -s -m 3 "http://127.0.0.1:$port/ready" 2>/dev/null | grep -q '"readyConnections":[1-9]' && { rm -f $to.old; exit 0; }
  sleep 1; n=$((n + 1))
done
# The old one worked, so it comes back.
[ -z "$was" ] || { mv $to.old $to; echo "$was" > $to.version; systemctl restart --no-block $u; }
exit 4
SH
chmod 755 $getter
sh $getter 9>&-
case $? in
  0) ;;
  2) say said.tunnelNoDownload ;;
  3) say said.tunnelDamaged ;;
  5) say said.diskDeviceFullOr ;;
  *) say said.tunnelNotForBoard ;;
esac
cat > /etc/systemd/system/$u-update.service <<E2
[Unit]
Description=Newer versions of cloudflared, set up with Pi Remote
Wants=network-online.target
After=network-online.target

[Service]
Type=oneshot
ExecStart=/bin/sh $getter
Nice=10
E2
cat > /etc/systemd/system/$u-update.timer <<E2
[Unit]
Description=Newer versions of cloudflared, set up with Pi Remote

[Timer]
OnCalendar=daily
RandomizedDelaySec=6h
Persistent=true

[Install]
WantedBy=timers.target
E2
systemctl daemon-reload && systemctl enable -q --now $u-update.timer || say said.diskDeviceFullOr
exit 0
