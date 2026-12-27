root
has certbot || say 'This device has no certbot'
says=$(timeout 240 certbot renew --cert-name "$1" --non-interactive 2>&1) || say "It did not work. $(printf %s "$says" | grep -iE 'detail|error|failed' | tail -n 1)"
case $says in *'not yet due'*) say 'It is not due yet. certbot renews it by itself in its last 30 days' ;; esac
exit 0
