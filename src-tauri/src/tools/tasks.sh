systemd
read -r up _ < /proc/uptime; echo "@up $up"
P=Id,Description,UnitFileState,ActiveState,Result,ExecMainStatus,ExecMainStartTimestampMonotonic,ExecMainExitTimestampMonotonic,User,After,FragmentPath,MainPID
echo @next; systemctl list-timers --all --no-pager --output=json 2>/dev/null; echo
echo @timers
set --
for t in $(systemctl list-unit-files --type=timer --no-legend --no-pager --plain 2>/dev/null | cut -d' ' -f1); do case $t in *@.timer) ;; *) set -- "$@" "$t" ;; esac; done
[ $# = 0 ] || systemctl show "$@" -p Id,Description,UnitFileState,ActiveState,TimersCalendar,TimersMonotonic,Unit,FragmentPath,Persistent --no-pager 2>/dev/null
echo; echo @tasks
for f in /etc/pi-remote/tasks/*.sh; do
  [ -e "$f" ] || continue
  n=${f##*/}; systemctl show "pi-remote-${n%.sh}.service" -p $P --no-pager 2>/dev/null; echo
done
exit 0
