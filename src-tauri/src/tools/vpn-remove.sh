root
id=$1 key=${1#*:}
first='Disconnect it first'
case $id in
  nm:*) nm_has "$key" || gone; ! nm_on "$key" || say "$first"; nmcli connection delete uuid "$key" >/dev/null || say 'The device could not remove it' ;;
  unit:*)
    f=$(file_of "$key"); [ -e "$f" ] || gone
    ! runs "$key" || say "$first"
    systemctl disable -q "$key" 2>/dev/null
    rm -f -- "$f" "${f%.conf}.login" || say 'The device could not remove it'
    systemctl reset-failed "$key" 2>/dev/null ;;
  tailscale)
    ! tailscale status --json --peers=false 2>/dev/null | grep -q '"BackendState": *"Running"' || say "$first"
    says=$(timeout 20 tailscale logout </dev/null 2>&1) || say "It did not work. $says" ;;
  *) say 'Leave this network instead' ;;
esac
exit 0
