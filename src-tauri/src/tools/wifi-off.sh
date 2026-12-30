root; systemd
trial=$1
has nmcli || say "This device does not use NetworkManager, so the app can't switch its Wi-Fi"
# Whoever is far away has to get back in, and the radio needs some seconds to find its network again.
arm "$trial" 'nmcli radio wifi on' 60
nmcli radio wifi off >/dev/null 2>&1 || { nmcli radio wifi on >/dev/null 2>&1; disarm "$trial"; say 'The device could not turn off its Wi-Fi'; }
exit 0
