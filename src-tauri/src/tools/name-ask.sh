# Prints the address that answers to the name $1 at home, or nothing.
if has busctl && [ -d /run/avahi-daemon ]; then
  timeout 3 busctl --system call org.freedesktop.Avahi / org.freedesktop.Avahi.Server ResolveHostName iisiu -- -1 -1 "$1" 0 0 2>/dev/null | sed -n 's/^iisisu [^"]*"[^"]*" [0-9]* "\([^"]*\)".*/\1/p'
else
  timeout 7 getent ahostsv4 "$1" 2>/dev/null | sed -n '1s/ .*//p'
fi
exit 0
