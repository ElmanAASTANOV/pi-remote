if has pinctrl; then get() { pinctrl get 0-27 2>/dev/null; }
elif has raspi-gpio; then get() { raspi-gpio get 0-27 2>/dev/null; }
else say 'This needs pinctrl, which this device does not have'; fi
now=$(get)
[ -n "$now" ] || { [ "$(id -u)" = 0 ] && say 'The device does not show its pins'; exit 43; }
# Which pins a driver holds. That changes rarely, and asking takes longer.
used() { has gpioinfo && gpioinfo 2>/dev/null | grep -E 'GPIO[0-9]+"?[[:space:]]' | grep -E '\[used\]|consumer='; }
show() { printf '@used\n%s\n@pins\n%s\n@end\n' "$(used)" "$now"; }
show
[ "$1" = yes ] || exit 0
{
  while sleep 1; do
    next=$(get)
    [ "$next" = "$now" ] || { now=$next; show || exit; }
  done
} & p=$!
cat > /dev/null; kill $p 2>/dev/null
exit 0
