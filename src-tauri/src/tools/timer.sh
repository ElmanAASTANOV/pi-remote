root; systemd
case $1 in
  on) systemctl enable -q --now "$2" 2>&1 || say 'The device did not take it' ;;
  off) systemctl disable -q --now "$2" 2>&1 || say 'The device did not take it' ;;
  run) systemctl start --no-block "$(systemctl show -p Unit --value "$2")" || say 'It could not start' ;;
  *) exit 2 ;;
esac
