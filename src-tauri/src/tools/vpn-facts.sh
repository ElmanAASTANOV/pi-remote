# src/probe/vpn.ts reads this. No key and no password is in it, so never ask wg for its "dump".
echo "@from $SSH_CONNECTION"
R=
if [ "$(id -u)" != 0 ]; then
  if sudo -n true 2>/dev/null; then R='sudo -n'; else echo '@hidden'; fi
fi
calm() { timeout 6 "$@" 2>/dev/null </dev/null; }
echo '@links'
ip -j -d -s addr show 2>/dev/null
echo
# The card that leads to the internet now. A VPN for all traffic has rules of its own, and this follows them.
echo "@way $(ip -4 route get 1.1.1.1 2>/dev/null | sed -n 's/.* dev \([^ ]*\).*/\1/p')"
for c in nmcli wg-quick openvpn tailscale zerotier-cli resolvconf; do has $c && echo "@has $c"; done
echo '@nm'
if has nmcli; then
  LC_ALL=C.UTF-8 calm nmcli -t -f UUID,TYPE,AUTOCONNECT,DEVICE,STATE,NAME connection show | grep -E '^[^:]*:(wireguard|vpn):' | while IFS= read -r line; do
    u=${line%%:*}
    echo "nm:$line"
    echo "more:$u:$(calm nmcli -g vpn.service-type connection show uuid "$u"):$(calm nmcli -e no -g IP4.ADDRESS connection show uuid "$u" | head -n 1)"
  done
fi
echo '@units'
if has systemctl; then
  {
    calm $R sh -c 'cd /etc/wireguard && ls' | sed -n 's/^\([A-Za-z0-9_=+.-]*\)\.conf$/wg-quick@\1.service/p'
    calm $R sh -c 'cd /etc/openvpn/client && ls' | sed -n 's/^\([A-Za-z0-9_.-]*\)\.conf$/openvpn-client@\1.service/p'
    calm $R sh -c 'cd /etc/openvpn && ls' | sed -n 's/^\([A-Za-z0-9_.-]*\)\.conf$/openvpn@\1.service/p'
    calm systemctl list-units --all --plain --no-legend 'wg-quick@*.service' 'openvpn-client@*.service' 'openvpn@*.service' | sed 's/^ *//; s/ .*//'
  } | sort -u | while IFS= read -r u; do
    case $u in *@.service | '') ;; *) echo "unit:$u:$(state_of "$u"):$(calm systemctl is-enabled "$u")" ;; esac
  done
fi
echo '@peers'
if has wg; then
  calm $R wg show all latest-handshakes | sed 's/^/heard:/'
  calm $R wg show all endpoints | sed 's/^/server:/'
fi
echo "@time $(date +%s)"
if has tailscale; then
  echo "@tailscale $(calm systemctl is-active tailscaled)"
  calm tailscale status --json --peers=false
fi
if has zerotier-cli; then
  echo "@zerotier $(calm systemctl is-active zerotier-one)"
  calm $R zerotier-cli -j listnetworks
fi
exit 0
