# What answers at the port $1 of the device: if it is a website, with http or https, and if it asks for a password.
root
has curl || say said.deviceNeedsProgramCurl
port=$1
! is_ssh "$port" || say said.tunnelNeverSsh
ss -Hltnp "sport = :$port" 2>/dev/null | grep -qE '"(sshd|dropbear)' && say said.tunnelNeverSsh
t=$(mktemp -d) || say said.diskDeviceFullOr
trap 'rm -rf "$t"' EXIT
# The address at the end tells of a page to sign in on. It follows only on this port.
look() { curl -s -k -m 8 -L --max-redirs 5 --max-filesize 3000000 --connect-to "::127.0.0.1:$port" -o "$t/$1" -w '%{http_code} %{url_effective}' "$1://localhost:$port/" 2>/dev/null; }
scheme=http got=$(look http)
case $got in
  000* | 400*) safe=$(look https); case $safe in 000*) ;; *) scheme=https got=$safe ;; esac ;;
esac
case $got in 000*) say said.tunnelNoWebsite port "$port" ;; esac
echo "scheme $scheme"
case $got in
  401* | 403*) echo 'login yes' ;;
  *) if printf %s "$got" | grep -qiE '/[^?]*(log-?in|sign-?in|auth)' || grep -qiE 'type=.?password' "$t/$scheme" 2>/dev/null; then echo 'login yes'; else echo 'login no'; fi ;;
esac
echo "title $(tr '\n\t' '  ' < "$t/$scheme" 2>/dev/null | tr -d '\000-\037' | sed -n 's/.*<[tT][iI][tT][lL][eE][^>]*>\([^<]*\)<.*/\1/p' | head -n 1 | cut -c1-80)"
exit 0
