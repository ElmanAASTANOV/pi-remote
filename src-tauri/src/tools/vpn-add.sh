root; umask 077
how=$1 name=$2
! [ -e "/sys/class/net/$name" ] || say "The device already has a network card called $name. Choose another name"
taken() { say "The device already has a VPN called $name. Choose another name"; }
if has nmcli; then ! nmcli -g NAME connection show 2>/dev/null | grep -qixF -- "$name" || taken; fi
for f in "/etc/wireguard/$name.conf" "/etc/openvpn/client/$name.conf" "/etc/openvpn/$name.conf"; do [ ! -e "$f" ] || taken; done
case $how in
  nm)
    u=$(cat /proc/sys/kernel/random/uuid)
    f=/etc/NetworkManager/system-connections/pi-remote-$u.nmconnection
    sed "s/^uuid=.*/uuid=$u/" > "$f" || say 'The device could not save it'
    says=$(nmcli connection load "$f" 2>&1) && nm_has "$u" && exit 0
    rm -f -- "$f"
    say "The device did not take these settings. $says" ;;
  wg-quick)
    has wg-quick || say 'The device lacks the program for WireGuard. Type in the Terminal: sudo apt install wireguard-tools'
    f=/etc/wireguard/$name.conf
    cat > "$f" || say 'The device could not save it'
    ! wg-quick strip "$name" >/dev/null 2>&1 || exit 0
    rm -f -- "$f"
    say 'The device did not take these settings' ;;
  openvpn)
    has openvpn || say 'The device lacks the program for OpenVPN. Type in the Terminal: sudo apt install openvpn'
    [ -d /etc/openvpn/client ] || say 'This version of OpenVPN keeps its settings in a way the app does not know'
    f=/etc/openvpn/client/$name
    # The first two lines are the user name and the password, empty if the server wants none.
    IFS= read -r user; IFS= read -r pass
    cat > "$f.conf" || say 'The device could not save it'
    [ -z "$user" ] || printf '%s\n%s\n' "$user" "$pass" > "$f.login" || { rm -f -- "$f.conf" "$f.login"; say 'The device could not save it'; } ;;
esac
exit 0
