root; systemd
what=$1 id=$2 trial=$3
key=${id#*:}
case $id in
  nm:*) nm_has "$key" || gone; up="nmcli --wait 20 connection up uuid $key" down="nmcli --wait 10 connection down uuid $key" ;;
  unit:*) [ -e "$(file_of "$key")" ] || gone; up="systemctl start $key" down="systemctl stop $key" ;;
  tailscale) has tailscale || gone; up='tailscale up' down='tailscale down' ;;
  zerotier:*) has zerotier-cli || gone; up="zerotier-cli join $key" down="zerotier-cli leave $key" ;;
esac
# "auto" could connect at once, or cut the device off at its next start. So it only takes what works right now.
case $what:$id in
  auto:nm:*) nm_on "$key" || say 'Connect it first, so that the app can see if the device stays in reach'; nmcli connection modify uuid "$key" connection.autoconnect yes; exit ;;
  manual:nm:*) nmcli connection modify uuid "$key" connection.autoconnect no; exit ;;
  auto:unit:*) [ "$(state_of "$key")" = active ] || say 'Connect it first, so that the app can see if the device stays in reach'; systemctl enable -q "$key"; exit ;;
  manual:unit:*) systemctl disable -q "$key"; exit ;;
  up:*) go=$up back=$down ;;
  down:*) go=$down back=$up ;;
  *) say 'This VPN has no such setting' ;;
esac
# Longer than the 20 seconds a server gets to answer, with room for the app to knock.
arm "$trial" "$back" 50
no() { sh -c "$back" >/dev/null 2>&1 </dev/null; disarm "$trial"; say "$*"; }
line() { printf %s "$1" | grep -v '^[[:space:]]*$' | tail -n 1 | sed 's/^Error: //' | cut -c1-300; }

if [ "$what" = up ]; then
  case $id in
    unit:*)
      systemctl reset-failed "$key" 2>/dev/null
      since=$(date '+%Y-%m-%d %H:%M:%S')
      systemctl start --no-block "$key" || no 'The device could not start it'
      n=0
      while :; do
        case $(state_of "$key") in active) exit 0 ;; failed) break ;; inactive) [ $n -lt 2 ] || break ;; esac
        [ $n -lt 20 ] || no 'The server did not answer within 20 seconds. The device stopped trying'
        sleep 1; n=$((n + 1))
      done
      log=$(journalctl -q -u "$key" --since "$since" -o cat --no-pager 2>/dev/null)
      case $log in
        *AUTH_FAILED*) no 'The server did not take the user name or the password' ;;
        *'resolvconf: command not found'* | *'resolvconf: not found'*) no 'This VPN brings its own DNS server, and for that the device needs a program. Type in the Terminal: sudo apt install openresolv' ;;
      esac
      why=$(printf '%s\n' "$log" | grep -vE '^\[#\]|^(Starting|Started|Stopping|Stopped|Failed to start) |\.service: |^Exiting due to|systemd')
      no "It did not start. $(line "$why")" ;;
    tailscale) systemctl is-active -q tailscaled || systemctl start tailscaled; says=$(timeout 20 tailscale up </dev/null 2>&1) || no "Tailscale did not connect. $(line "$says")" ;;
    zerotier:*) systemctl is-active -q zerotier-one || { systemctl start zerotier-one; sleep 2; } ;;
  esac
fi
case $id in tailscale) [ "$what" = up ] && exit 0 ;; esac
case $id in unit:*) systemctl stop "$key" || no 'The device could not stop it'; exit 0 ;; esac
says=$(timeout 25 $go </dev/null 2>&1) || no "It did not work. $(line "$says")"
exit 0
