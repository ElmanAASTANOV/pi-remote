n=$1 way=$2 to=$3
[ "$n" -le 27 ] || exit 2
if has pinctrl; then t=pinctrl; elif has raspi-gpio; then t=raspi-gpio; else say said.needsPinctrlWhichDevice; fi
now=$($t get "$n" 2>/dev/null)
[ -n "$now" ] || { [ "$(id -u)" = 0 ] && say said.deviceDoesNotShow; exit 43; }
# pinctrl writes past every driver. So a pin that does something else stays as it is.
case $now in
  *': ip '* | *': op '* | *': no '* | *func=INPUT* | *func=OUTPUT*) ;;
  *) say said.gpioDoesAnotherJob pin "$n" ;;
esac
! has gpioinfo || ! gpioinfo 2>/dev/null | grep -E "GPIO$n\"?[[:space:]]" | grep -Eq '\[used\]|consumer=' || say said.programOnDeviceUses pin "$n"
case $way:$to in
  out:high) $t set "$n" op dh ;;
  out:low) $t set "$n" op dl ;;
  in:up) $t set "$n" ip pu ;;
  in:down) $t set "$n" ip pd ;;
  in:none) $t set "$n" ip pn ;;
  *) exit 2 ;;
esac >&2 || say said.deviceRefused
exit 0
