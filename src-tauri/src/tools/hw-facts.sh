echo '@state'
[ -n "$c" ] && has raspi-config && echo tool=yes
if has pinctrl; then echo pins=yes; elif has raspi-gpio; then echo pins=yes; fi
echo '@ways'
[ -z "$c" ] || for w in i2c spi serial console onewire camera; do echo "$w $(state $w) $(live $w)"; done
echo '@found'
for f in /sys/bus/w1/devices/[0-9a-f][0-9a-f]-*; do [ -e "$f" ] && echo "onewire ${f##*/}"; done
exit 0
