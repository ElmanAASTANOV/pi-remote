root
has certbot || say said.deviceHasNoCertbot
says=$(timeout 240 certbot renew --cert-name "$1" --non-interactive 2>&1) || say said.didNotWork says "$(printf %s "$says" | grep -iE 'detail|error|failed' | tail -n 1)"
case $says in *'not yet due'*) say said.notDueYetCertbot ;; esac
exit 0
