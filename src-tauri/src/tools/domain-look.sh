# Where the domain $1 leads, and which address this home has on the internet. $2 and $3 are the ports of Flue.
host=$1 http=$2
timeout 8 getent ahostsv4 "$host" 2>/dev/null | sed 's/ .*//' | sort -u | sed 's/^/@leads /' &
home=
if has curl; then
  home=$(curl -4 -s -m 8 https://1.1.1.1/cdn-cgi/trace 2>/dev/null | sed -n 's/^ip=//p')
elif has wget; then
  home=$(wget -4 -q -T 8 -t 1 -O - https://1.1.1.1/cdn-cgi/trace 2>/dev/null | sed -n 's/^ip=//p')
fi
wait
echo "@home $home"
# Many routers let nobody in from the inside, so only a "yes" proves something. It does if the same answer comes from there and from here.
if [ -n "$home" ] && has curl && [ "$http" != 0 ]; then
  me=$(ip -4 route get 1.1.1.1 2>/dev/null | sed -n 's/^.*src \([^ ]*\).*$/\1/p')
  look() { curl -4 -s -m 4 -o /dev/null -w '%{http_code} %{redirect_url} %{size_download} %header{server}' -H "Host: $host" "http://$1/" 2>/dev/null; }
  inside=$(look "$me:$http") outside=$(look "$home:80")
  case $outside in 000* | '') echo '@back no' ;; "$inside") echo '@back yes' ;; *) echo '@back no' ;; esac
fi
exit 0
