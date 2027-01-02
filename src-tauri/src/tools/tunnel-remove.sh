# Takes the whole tunnel away: at Cloudflare as far as the sign-in allows, and all of it on the device. Says what is left there.
root; systemd; alone
systemctl disable -q --now $u $u-update.timer 2>/dev/null
if [ -s $dir/about ]; then
  id=$(about id)
  for name in $(cat $dir/addresses $dir/left 2>/dev/null | cut -d' ' -f1 | sort -u); do drop_dns "$name" || echo "left $name"; done
  if signed; then says=$(cf tunnel delete -f "$id") || echo "tunnel $id"; else echo "tunnel $id"; fi
fi
systemctl stop $signer 2>/dev/null
rm -rf $dir $login
rm -f $prog $prog.version $prog.old $getter $unit /etc/systemd/system/$u-update.service /etc/systemd/system/$u-update.timer
systemctl daemon-reload
systemctl reset-failed $u 2>/dev/null
userdel $u 2>/dev/null
exit 0
