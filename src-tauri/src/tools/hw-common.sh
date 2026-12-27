for c in /boot/firmware/config.txt /boot/config.txt ''; do [ -f "$c" ] && break; done
l=${c%/*}/cmdline.txt
# As raspi-config looks for them.
set_in() { grep -Eq "$1" "$c" 2>/dev/null && echo on || echo off; }
state() {
  case $1 in
    i2c) set_in '^(device_tree_param|dtparam)=([^,]*,)*i2c(_arm)?(=(on|true|yes|1))?(,.*)?$' ;;
    spi) set_in '^(device_tree_param|dtparam)=([^,]*,)*spi(=(on|true|yes|1))?(,.*)?$' ;;
    onewire) set_in '^dtoverlay=w1-gpio' ;;
    camera) set_in '^camera_auto_detect=1' ;;
    console) grep -Eq 'console=(serial0|ttyAMA0|ttyS0)' "$l" 2>/dev/null && echo on || echo off ;;
    serial) if [ "$(set_in '^enable_uart=1')" = on ]; then echo on; elif [ "$(set_in '^enable_uart=0')" = on ]; then echo off; else live serial; fi ;;
  esac
}
there() { for f do [ -e "$f" ] && { echo on; return; }; done; echo off; }
# What works right now. It may differ from the settings until the next start.
live() {
  case $1 in
    i2c) there /dev/i2c-1 /dev/i2c-0 ;;
    spi) there /dev/spidev* ;;
    onewire) there /sys/bus/w1/devices ;;
    serial) there /dev/serial0 ;;
    console) grep -Eq 'console=(serial0|ttyAMA0|ttyS0)' /proc/cmdline && echo on || echo off ;;
    camera) cat /run/pi-remote-camera 2>/dev/null || state camera ;;
  esac
}
