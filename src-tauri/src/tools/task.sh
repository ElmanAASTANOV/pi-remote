root; systemd
what=$1 id=$2
case $id in job-?* | startup-?*) ;; *) exit 2 ;; esac
u=pi-remote-$id
[ -e "/etc/systemd/system/$u.service" ] || say 'It is no longer on the device'
main=$u.service; [ ! -e "/etc/systemd/system/$u.timer" ] || main=$u.timer
case $what in
  run) systemctl reset-failed "$u.service" 2>/dev/null; systemctl start "$u.service" || say 'It could not start. Its log may say why' ;;
  stop) systemctl stop "$u.service" ;;
  on) systemctl enable -q "$main" && { [ "$main" = "$u.service" ] || systemctl start "$main"; } ;;
  off) systemctl disable -q "$main"; [ "$main" = "$u.service" ] || systemctl stop "$main" ;;
  delete)
    systemctl disable -q --now "$main" 2>/dev/null
    systemctl stop "$u.service" 2>/dev/null
    rm -f "/etc/systemd/system/pi-remote-${id:?}.service" "/etc/systemd/system/pi-remote-${id:?}.timer" "/etc/pi-remote/tasks/${id:?}.sh"
    systemctl daemon-reload; systemctl reset-failed "$u.service" 2>/dev/null; exit 0 ;;
  *) exit 2 ;;
esac
