# What a VPN is called between the app and these scripts: nm:<uuid>, unit:<service>, tailscale or zerotier:<network>.
nm_has() { has nmcli && nmcli -g connection.uuid connection show uuid "$1" >/dev/null 2>&1; }
nm_on() { [ -n "$(nmcli -g GENERAL.STATE connection show uuid "$1" 2>/dev/null)" ]; }
gone() { say 'The device no longer has this VPN'; }
# Where the settings of a service are.
file_of() {
  n=${1#*@}; n=${n%.service}
  case $1 in
    wg-quick@*) echo "/etc/wireguard/$n.conf" ;;
    openvpn-client@*) echo "/etc/openvpn/client/$n.conf" ;;
    openvpn@*) echo "/etc/openvpn/$n.conf" ;;
  esac
}
# OpenVPN calls itself "active" before it has reached its server, and only its status text tells.
state_of() {
  s=$(systemctl show -p ActiveState --value "$1")
  case $s:$1 in active:openvpn*) case $(systemctl show -p StatusText --value "$1") in Pre-connection*) s=activating ;; esac ;; esac
  echo "$s"
}
# A service that is still starting already changes the network.
runs() { case $(systemctl show -p ActiveState --value "$1") in active | activating | reloading | deactivating) true ;; *) false ;; esac; }
