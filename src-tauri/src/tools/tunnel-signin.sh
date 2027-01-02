# Asks Cloudflare for a page to sign in on, and gives its address. "forget" drops the sign-in at once.
root; systemd
if [ "$1" = forget ]; then systemctl stop $signer 2>/dev/null; rm -rf $login; exit 0; fi
[ -x $prog ] || say said.tunnelNoProgram
! signed || exit 0
if ! systemctl is-active -q $signer; then
  systemctl reset-failed $signer 2>/dev/null
  rm -rf $login; mkdir -m 700 $login || say said.tunnelCouldNotAsk
  # It waits on the device while the user signs in, so the app may close. What it prints can fetch the sign-in, so it does not go into the log.
  # Without a PATH it finds no browser on the device, and prints the address instead.
  systemd-run -q --collect --unit $signer -p ExecStopPost="/bin/rm -rf $login" sh -c 'umask 077; HOME=$1 timeout 900 env PATH=/nonexistent "$2" tunnel login > "$1/says" 2>&1 < /dev/null; rm -f "$1/says"; [ ! -s "$3" ] || sleep 3600' sh $login $prog $cert || say said.tunnelCouldNotAsk
fi
n=0
while [ $n -lt 20 ]; do
  link=$(grep -oE 'https://dash\.cloudflare\.com/[^[:space:]]+' $login/says 2>/dev/null | head -n 1)
  [ -z "$link" ] || { echo "$link"; exit 0; }
  ! signed || exit 0
  sleep 1; n=$((n + 1))
done
say said.tunnelGaveNoLink
