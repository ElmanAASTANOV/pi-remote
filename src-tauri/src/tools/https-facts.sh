echo '@tailscale'
if has tailscale; then
  tailscale status --json --peers=false 2>/dev/null
  echo '@serve'
  tailscale serve status --json 2>/dev/null
fi
# Every port that something listens on, so a new address takes a free one.
echo '@ports'
has ss && ss -Htln 2>/dev/null | awk '{print $4}' | sed 's/.*://' | sort -un
echo '@tools'
has certbot && echo certbot
has openssl && echo openssl
# Those of certbot, and those that a web server names in its settings.
if [ -d /etc/letsencrypt ] && ! [ -x /etc/letsencrypt/live ]; then echo '@hidden'; echo /etc/letsencrypt; fi
{
  for f in /etc/letsencrypt/live/*/fullchain.pem; do echo "$f"; done
  for d in /etc/nginx /etc/apache2/sites-enabled /etc/lighttpd; do [ -r $d ] && grep -rhE '^[[:space:]]*(ssl_certificate|SSLCertificateFile|ssl.pemfile)[[:space:]=]' $d 2>/dev/null; done | sed 's/[";]//g; s/.*[[:space:]=]//'
} | sort -u | while read -r f; do
  [ -r "$f" ] || continue
  echo "@cert $f"
  openssl x509 -in "$f" -noout -subject -issuer -enddate -startdate -ext subjectAltName 2>/dev/null
done
exit 0
