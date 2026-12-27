has journalctl || say 'This device keeps no system journal'
n=$1 u=$2 p=$3 since=$4 until=$5 b=$6 k=$7 words=$8 live=$9
set -- -q --no-pager -o json --output-fields=MESSAGE,PRIORITY,_SYSTEMD_UNIT,UNIT,SYSLOG_IDENTIFIER,_PID -n "$n"
[ -z "$u" ] || set -- "$@" -u "$u"
[ -z "$p" ] || set -- "$@" -p "$p"
[ -z "$since" ] || set -- "$@" --since "$since"
[ -z "$until" ] || set -- "$@" --until "$until"
[ -z "$b" ] || set -- "$@" -b "$b"
[ "$k" != yes ] || set -- "$@" -k
[ -z "$words" ] || set -- "$@" --case-sensitive=no --grep "$words"
if [ "$live" = yes ]; then
  # The input ends when the Mac stops reading. A quiet log would otherwise keep journalctl here for good.
  journalctl "$@" -f & p=$!
  cat > /dev/null; kill $p 2>/dev/null; exit 0
fi
journalctl "$@"
exit 0
