root; systemd
d=/etc/systemd/journald.conf.d
case $1 in
  keep) mkdir -p $d /var/log/journal && printf '[Journal]\nStorage=persistent\nSystemMaxUse=100M\n' > $d/90-pi-remote.conf && systemctl restart systemd-journald && journalctl --flush ;;
  forget) mkdir -p $d && printf '[Journal]\nStorage=volatile\n' > $d/90-pi-remote.conf && systemctl restart systemd-journald ;;
  shrink) journalctl -q --rotate; journalctl -q "--vacuum-size=$2" >/dev/null 2>&1 || say 'The device could not delete old logs' ;;
  *) exit 2 ;;
esac
