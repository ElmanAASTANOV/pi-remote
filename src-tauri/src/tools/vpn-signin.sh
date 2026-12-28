root; systemd
has tailscale || say 'This device has no Tailscale'
systemctl is-active -q tailscaled || systemctl start tailscaled || say 'Tailscale does not start on this device'
now() { timeout 5 tailscale status --json --peers=false 2>/dev/null; }
# It goes on waiting on the device while the user signs in, so the app may close.
u=pi-remote-tailscale-sign-in
systemctl is-active -q $u || { systemctl reset-failed $u 2>/dev/null; systemd-run -q --collect --unit $u timeout 900 tailscale up || say 'The device could not ask Tailscale'; }
n=0
while [ $n -lt 15 ]; do
  s=$(now)
  case $s in *'"BackendState": "Running"'*) exit 0 ;; esac
  link=$(printf %s "$s" | grep -oE '"AuthURL": "https://[^"]+"' | cut -d'"' -f4)
  [ -z "$link" ] || { echo "$link"; exit 0; }
  sleep 1; n=$((n + 1))
done
say 'Tailscale gave no link to sign in. Is the device online?'
