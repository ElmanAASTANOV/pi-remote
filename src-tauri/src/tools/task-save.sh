root; systemd
id=$1 title=$2 user=$3 when=$4 net=$5 new=$6
d=/etc/pi-remote/tasks u=pi-remote-$id s=/etc/systemd/system
f=$d/$id.sh
group=$(id -gn "$user" 2>/dev/null) || say said.deviceHasNoUser user "$user"
[ "$new" = no ] || [ ! -e "$f" ] || say said.thereOneWithName
if [ "$when" ]; then says=$(systemd-analyze calendar "$when" 2>&1) || say said.deviceDoesNotUnderstand says "$says"; fi
mkdir -p $d && chmod 755 /etc/pi-remote $d || exit
umask 077
{ IFS= read -r first; case $first in '#!'*) ;; *) echo '#!/bin/sh' ;; esac; printf '%s\n' "$first"; cat; } > "$f.new" || say said.thereNoRoomLeft
chown "root:$group" "$f.new" && chmod 750 "$f.new" && mv -f "$f.new" "$f" || exit
umask 022
title=$(printf %s "$title" | sed 's/%/%%/g')
{
  printf '[Unit]\nDescription=%s\n' "$title"
  [ "$net" != yes ] || printf 'Wants=network-online.target\nAfter=network-online.target\n'
  printf '\n[Service]\nType=exec\nUser=%s\nWorkingDirectory=~\nExecStart=%s\n' "$user" "$f"
  # What a script leaves running in the background stays, as with cron.
  printf 'KillMode=process\n'
  [ "$when" ] || printf '\n[Install]\nWantedBy=multi-user.target\n'
} > "$s/$u.service" || say said.thereNoRoomLeft
if [ "$when" ]; then
  printf '[Unit]\nDescription=%s\n\n[Timer]\nOnCalendar=%s\nPersistent=true\nAccuracySec=1s\n\n[Install]\nWantedBy=timers.target\n' "$title" "$when" > "$s/$u.timer" || exit
fi
systemctl daemon-reload
if [ "$when" ]; then
  [ "$new" = yes ] || systemctl is-enabled -q "$u.timer" || exit 0 # it stays paused
  systemctl enable -q "$u.timer" && systemctl restart "$u.timer" || say said.deviceDidNotTakeTimer
elif [ "$new" = yes ]; then systemctl enable -q "$u.service" || say said.deviceDidNotTakeScript; fi
