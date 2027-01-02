# Turns the tunnel on or off, pauses one address, or takes it away. "forget" only drops a name from the list of those that are left at Cloudflare.
root; systemd; alone
what=$1 name=$2
[ -s $dir/about ] || say said.tunnelGone
there() { grep -q "^$name " $dir/addresses || say said.tunnelAddressGone name "$name"; }
turn() { awk -v n="$name" -v on="$1" '$1 == n { $4 = on } { print }' $dir/addresses > $dir/addresses.new && mv $dir/addresses.new $dir/addresses || say said.diskDeviceFullOr; }
case $what in
  on) systemctl enable -q $u 2>/dev/null; systemctl restart --no-block $u || say said.tunnelDoesNotStart; settled 45 || say said.tunnelNotConnected ;;
  off) systemctl disable -q --now $u 2>/dev/null; ! systemctl is-active -q $u || say said.deviceCouldNotStop ;;
  pause) there; turn off; apply; settled 45 || echo waits ;;
  resume) there; turn on; apply; settled 45 || echo waits ;;
  forget) without "$name" $dir/left ;;
  remove)
    if grep -q "^$name " $dir/addresses; then
      without "$name" $dir/addresses
      apply
    fi
    without "$name" $dir/left
    drop_dns "$name" || { echo "$name" >> $dir/left; echo "left $name"; } ;;
esac
chmod 644 $dir/addresses $dir/left 2>/dev/null
exit 0
