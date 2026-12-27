root
number "$2"
t=$trials/$2
case $1 in
  keep) mv "$t" "$t.kept" 2>/dev/null || exit 45 ;;
  undo) mv "$t" "$t.undone" 2>/dev/null || exit 45; sh "$t.undone" >&2 ;;
  *) exit 2 ;;
esac
systemctl stop "pi-remote-trial-$2" 2>/dev/null
exit 0
