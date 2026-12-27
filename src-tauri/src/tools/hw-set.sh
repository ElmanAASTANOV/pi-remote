root
[ -n "$c" ] && has raspi-config || say 'This needs raspi-config, which this device does not have'
w=$1 to=$2 n=1
[ "$to" != on ] || n=0
[ "$(state "$w")" != "$to" ] || exit 0
rc() { says=$(raspi-config nonint "$@" 2>&1); }
new() { grep -q "^$1()" "$(command -v raspi-config)"; }
case $w in
  i2c | spi | onewire) rc "do_$w" $n ;;
  camera)
    [ -e /run/pi-remote-camera ] || state camera > /run/pi-remote-camera
    v=0; [ "$to" != on ] || v=1
    if grep -q '^camera_auto_detect=' "$c"; then sed "s/^camera_auto_detect=.*/camera_auto_detect=$v/" "$c"
    else cat "$c"; printf '\n[all]\ncamera_auto_detect=%s\n' $v; fi > "$c.new" && [ -s "$c.new" ] && mv "$c.new" "$c" ;;
  serial | console)
    if new do_serial_hw; then
      if [ "$w" = serial ]; then rc do_serial_hw $n; else rc do_serial_cons $n; fi
    # An older one takes both at once: 0 for both, 1 for none, 2 for the port alone.
    elif [ "$w$to" = consoleon ]; then rc do_serial 0
    elif [ "$w$to" = serialoff ]; then rc do_serial 1
    else rc do_serial 2; fi ;;
  *) exit 2 ;;
esac
sync
[ "$(state "$w")" = "$to" ] || say "It did not work. ${says:-The settings are as before.}"
exit 0
