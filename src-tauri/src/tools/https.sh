root
has tailscale || say 'This device has no Tailscale'
to=$1 from=$2 port=$3
web() { tailscale serve status --json 2>/dev/null | tr -d ' \n\t'; }
# Is this app the one behind that address? Others may have put something else there.
mine() { web | grep -Eq "\"[^\"]*:$from\":\{\"Handlers\":\{\"/\":\{\"Proxy\":\"http://(127\.0\.0\.1|localhost):$port\""; }
case $to in
  on)
    ! web | grep -q "\"$from\":{" || mine || say "Something else uses port $from of Tailscale already"
    # If the network does not allow HTTPS yet, it prints a link and then waits for somebody to open it.
    says=$(timeout 20 tailscale serve --bg --https="$from" "http://127.0.0.1:$port" < /dev/null 2>&1)
    mine && exit 0
    link=$(printf %s "$says" | grep -oE 'https://login\.tailscale\.com/[^[:space:]]+' | head -n 1)
    [ -z "$link" ] || say "Your Tailscale network has to allow HTTPS first. Open $link and try again"
    say "It did not work. $(printf %s "$says" | tail -n 1)" ;;
  off)
    mine || say 'This address no longer leads to this app'
    says=$(tailscale serve --https="$from" off 2>&1)
    ! mine || say "It did not work. $(printf %s "$says" | tail -n 1)" ;;
esac
exit 0
