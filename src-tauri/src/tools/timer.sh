root; systemd
case $1 in
  on) systemctl enable -q --now "$2" 2>&1 || say said.deviceDidNotTake2 ;;
  off) systemctl disable -q --now "$2" 2>&1 || say said.deviceDidNotTake2 ;;
  run) systemctl start --no-block "$(systemctl show -p Unit --value "$2")" || say said.couldNotStart ;;
  *) exit 2 ;;
esac
