# Opens the public address once, as a visitor would. It asks a name server on the internet, since the router may still remember that the name was free.
has curl || say said.deviceNeedsProgramCurl
name=$1 n=0
while :; do
  code=$(curl -s -m 10 --doh-url https://1.1.1.1/dns-query -o /dev/null -w '%{http_code}' "https://$name/" 2>/dev/null); why=$?
  # A new name takes a few seconds to get around, and so does its certificate.
  case $code in 000 | 530) [ $n -lt 8 ] || break; sleep 3; n=$((n + 1)) ;; *) break ;; esac
done
case $code:$why in
  000:6) echo 'no name' ;;
  000:35 | 000:60 | 000:51) echo 'no lock' ;;
  000:*) echo 'no answer' ;;
  530:*) echo 'no tunnel' ;;
  502:* | 504:*) echo 'no app' ;;
  *) echo "yes $code" ;;
esac
exit 0
