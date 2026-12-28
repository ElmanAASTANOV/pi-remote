root
what=$1 port=$2 seen=$3
holders() { ss -Hltnp "sport = :$port" 2>/dev/null | grep -o 'pid=[0-9]*' | cut -d= -f2 | sort -nu; }
# One line: "app 812 640" with the processes above it, "unit nginx.service", "program python3", "fixed sshd" or nothing.
who() {
  pid=$(holders | head -n 1)
  if [ -z "$pid" ]; then [ -z "$(ss -Hltn "sport = :$port" 2>/dev/null)" ] || echo 'fixed Another program'; return; fi
  name=$(cat "/proc/$pid/comm" 2>/dev/null)
  group=$(sed -n 's/^\(0:\|[0-9]*:name=systemd\):\(.*\)$/\2/p' "/proc/$pid/cgroup" 2>/dev/null | head -n 1)
  unit=$(printf %s "$group" | sed -n 's#^\(.*/\)\{0,1\}system\.slice/\(.*/\)\{0,1\}\([^/]*\.service\).*#\3#p')
  case $unit:$name in
    stoker.service:stoker) echo 'fixed stoker' ;;
    stoker.service:*)
      p=$pid all=
      while [ "${p:-1}" -gt 1 ]; do all="$all $p"; p=$(sed -n 's/^PPid:[[:space:]]*//p' "/proc/$p/status" 2>/dev/null); done
      echo "app$all" ;;
    NetworkManager.service:* | wpa_supplicant*:* | dhcpcd.service:* | systemd-*:* | networking.service:* | dbus*:* | tailscaled.service:* | \
      docker.service:* | containerd.service:* | podman*:* | *:sshd* | *:systemd | *:tailscaled | *:docker-proxy) echo "fixed $name" ;;
    # What somebody started over SSH may count as a part of SSH.
    :* | ssh.service:* | sshd.service:* | ssh@*:* | sshd@*:*) echo "program $name" ;;
    *) echo "unit $unit" ;;
  esac
}
now=$(who)
[ "$what" = stop ] || { [ -z "$now" ] || printf '%s\n' "$now"; exit 0; }
[ -n "$now" ] || exit 0
[ "$now" = "$seen" ] || say "Something else uses port $port by now. Look again"
case $now in
  unit*)
    systemd
    u=${now#unit }
    says=$(systemctl stop "$u" 2>&1) || say "${says:-It did not stop.}"
    # Otherwise it takes the port again with the next start of the device.
    systemctl disable -q "$u" 2>/dev/null ;;
  program*) kill $(holders) 2>/dev/null ;;
  *) say "The app does not stop this one" ;;
esac
i=0
while [ -n "$(holders)" ]; do
  i=$((i + 1))
  [ $i -lt 50 ] || say "${now#* } does not let go of port $port"
  sleep 0.2
done
# Some have a keeper that starts them again at once.
sleep 1.5
[ -z "$(holders)" ] || say "${now#* } started again by itself. Something looks after it, so stop it there"
exit 0
