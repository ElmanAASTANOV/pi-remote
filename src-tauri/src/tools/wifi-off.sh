root; systemd
trial=$1
has nmcli || say said.deviceDoesNotUseNetworkmanager
# Whoever is far away has to get back in, and the radio needs some seconds to find its network again.
arm "$trial" 'nmcli radio wifi on' 60
nmcli radio wifi off >/dev/null 2>&1 || { nmcli radio wifi on >/dev/null 2>&1; disarm "$trial"; say said.deviceCouldNotTurn; }
exit 0
