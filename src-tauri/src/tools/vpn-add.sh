root; umask 077
how=$1 name=$2
! [ -e "/sys/class/net/$name" ] || say said.deviceAlreadyHasNetwork name "$name"
taken() { say said.deviceAlreadyHasVpn name "$name"; }
if has nmcli; then ! nmcli -g NAME connection show 2>/dev/null | grep -qixF -- "$name" || taken; fi
for f in "/etc/wireguard/$name.conf" "/etc/openvpn/client/$name.conf" "/etc/openvpn/$name.conf"; do [ ! -e "$f" ] || taken; done
case $how in
  nm)
    u=$(cat /proc/sys/kernel/random/uuid)
    f=/etc/NetworkManager/system-connections/pi-remote-$u.nmconnection
    sed "s/^uuid=.*/uuid=$u/" > "$f" || say said.deviceCouldNotSave2
    says=$(nmcli connection load "$f" 2>&1) && nm_has "$u" && exit 0
    rm -f -- "$f"
    say said.deviceDidNotTakeThese says "$says" ;;
  wg-quick)
    has wg-quick || say said.deviceLacksProgramFor
    f=/etc/wireguard/$name.conf
    cat > "$f" || say said.deviceCouldNotSave2
    ! wg-quick strip "$name" >/dev/null 2>&1 || exit 0
    rm -f -- "$f"
    say said.deviceDidNotTakeTheseSettings ;;
  openvpn)
    has openvpn || say said.deviceLacksProgramForOpenvpn
    [ -d /etc/openvpn/client ] || say said.versionOpenvpnKeepsIts
    f=/etc/openvpn/client/$name
    # The first two lines are the user name and the password, empty if the server wants none.
    IFS= read -r user; IFS= read -r pass
    cat > "$f.conf" || say said.deviceCouldNotSave2
    [ -z "$user" ] || printf '%s\n%s\n' "$user" "$pass" > "$f.login" || { rm -f -- "$f.conf" "$f.login"; say said.deviceCouldNotSave2; } ;;
esac
exit 0
