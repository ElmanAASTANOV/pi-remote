root; systemd
has tailscale || say said.deviceHasNoTailscale
systemctl is-active -q tailscaled || systemctl start tailscaled || say said.tailscaleDoesNotStart
now() { timeout 5 tailscale status --json --peers=false 2>/dev/null; }
# It goes on waiting on the device while the user signs in, so the app may close.
u=pi-remote-tailscale-sign-in
systemctl is-active -q $u || { systemctl reset-failed $u 2>/dev/null; systemd-run -q --collect --unit $u timeout 900 tailscale up || say said.deviceCouldNotAsk; }
n=0
while [ $n -lt 15 ]; do
  s=$(now)
  case $s in *'"BackendState": "Running"'*) exit 0 ;; esac
  link=$(printf %s "$s" | grep -oE '"AuthURL": "https://[^"]+"' | cut -d'"' -f4)
  [ -z "$link" ] || { echo "$link"; exit 0; }
  sleep 1; n=$((n + 1))
done
say said.tailscaleGaveNoLink
