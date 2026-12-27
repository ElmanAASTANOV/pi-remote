n=$1 way=$2 to=$3
[ "$n" -le 27 ] || exit 2
if has pinctrl; then t=pinctrl; elif has raspi-gpio; then t=raspi-gpio; else say 'This needs pinctrl, which this device does not have'; fi
now=$($t get "$n" 2>/dev/null)
[ -n "$now" ] || { [ "$(id -u)" = 0 ] && say 'The device does not show this pin'; exit 43; }
# pinctrl writes past every driver. So a pin that does something else stays as it is.
case $now in
  *': ip '* | *': op '* | *': no '* | *func=INPUT* | *func=OUTPUT*) ;;
  *) say "GPIO $n does another job right now" ;;
esac
! has gpioinfo || ! gpioinfo 2>/dev/null | grep -E "GPIO$n\"?[[:space:]]" | grep -Eq '\[used\]|consumer=' || say "A program on the device uses GPIO $n right now"
case $way:$to in
  out:high) $t set "$n" op dh ;;
  out:low) $t set "$n" op dl ;;
  in:up) $t set "$n" ip pu ;;
  in:down) $t set "$n" ip pd ;;
  in:none) $t set "$n" ip pn ;;
  *) exit 2 ;;
esac >&2 || say 'The device refused'
exit 0
