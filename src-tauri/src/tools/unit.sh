root; systemd
what=$1 u=$2 trial=$3
[ "$(systemctl show -p LoadState --value "$u")" != not-found ] || say said.deviceNoLongerHas2 unit "$u"
[ "$(systemctl show -p NeedDaemonReload --value "$u")" != yes ] || systemctl daemon-reload
if [ "$trial" ]; then
  case $what in
    off) back="systemctl enable $u" ;;
    *) back="systemctl reset-failed $u; systemctl start $u" ;;
  esac
  arm "$trial" "$back"
fi
case $what in
  start|restart|stop) says=$(systemctl "$what" "$u" 2>&1) ;;
  on) says=$(systemctl enable "$u" 2>&1) ;;
  off) says=$(systemctl disable "$u" 2>&1) ;;
  kill) says=$(systemctl kill -s KILL "$u" 2>&1) ;;
  *) exit 2 ;;
esac
code=$?
[ $code = 0 ] && exit 0
[ -z "$trial" ] || disarm "$trial"
# The usual text only tells which commands to type. The last lines of the log say more.
last=$(journalctl -q -u "$u" -n 3 -o cat --no-pager 2>/dev/null | cut -c1-200)
case $says in *'See "systemctl status'*) says= ;; esac
[ "$last" ] || { [ -z "$says" ] || tell "$says"; say said.didNotWorkAtAll; }
[ -z "$says" ] || say said.itsLogEndsWith says "$says" last "$last"
say said.didNotWorkIts last "$last"
