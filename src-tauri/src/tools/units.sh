systemd
read -r up _ < /proc/uptime; echo "@up $up"
echo @units
systemctl show '*.service' -p Id,Description,LoadState,ActiveState,SubState,UnitFileState,MainPID,MemoryCurrent,NRestarts,ActiveEnterTimestampMonotonic,Result,ExecMainStatus,FragmentPath,TriggeredBy,Type,User --no-pager 2>/dev/null
echo; echo @files
systemctl list-unit-files --type=service --no-legend --no-pager --plain 2>/dev/null
exit 0
