#!/bin/sh
# Run inside a stand-in as root: 28 made-up pins, and a raspi-config that changes the same lines of the same files as the real one.
mkdir -p /opt/pins /boot/firmware && chmod 777 /opt/pins
[ -f /boot/firmware/cmdline.txt ] || echo 'console=serial0,115200 console=tty1 root=PARTUUID=1-02 rootwait' > /boot/firmware/cmdline.txt
[ -f /boot/firmware/config.txt ] || printf '# For more options see http://rptl.io/configtxt\n#dtparam=i2c_arm=on\ncamera_auto_detect=1\n\n[all]\nenable_uart=1\n' > /boot/firmware/config.txt
for n in $(seq 0 27); do echo 'ip pd lo' > /opt/pins/$n; done
echo 'a5 pn hi' > /opt/pins/14; echo 'a5 pu hi' > /opt/pins/15; echo 'op pn hi' > /opt/pins/17
chmod 666 /opt/pins/*
cat > /usr/local/bin/pinctrl <<'P'
#!/bin/sh
cd /opt/pins || exit 1
show() {
  read -r f p l < "$1"; d='  ' name=input
  case $f in op) name=output d=dl; [ "$l" != hi ] || d=dh ;; a*) name=TXD1; [ "$1" != 15 ] || name=RXD1 ;; esac
  printf '%2d: %2s %s %s | %s // GPIO%d = %s\n' "$1" "$f" "$d" "$p" "$l" "$1" "$name"
}
case $1 in
  get) if [ "$2" = 0-27 ]; then for n in $(seq 0 27); do show "$n"; done; else show "$2"; fi ;;
  set) n=$2; read -r f p l < "$n"; shift 2
    for o do case $o in ip | op) f=$o ;; pu) p=pu; [ "$f" = op ] || l=hi ;; pd) p=pd; [ "$f" = op ] || l=lo ;; pn) p=pn ;; dh) l=hi ;; dl) l=lo ;; esac; done
    echo "$f $p $l" > "$n" ;;
esac
P
cat > /usr/local/bin/gpioinfo <<'P'
#!/bin/sh
echo 'gpiochip0 - 54 lines:'
echo '	line   4:	"GPIO4"         	input consumer="onewire@0"'
echo '	line  17:	"GPIO17"        	output'
P
cat > /usr/local/bin/raspi-config <<'P'
#!/bin/sh
C=/boot/firmware/config.txt L=/boot/firmware/cmdline.txt
line() { if grep -q "^#*$1=" $C; then sed -i "s/^#*$1=.*/$1=$2/" $C; else echo "$1=$2" >> $C; fi; }
onoff() { [ "$1" = 0 ] && echo on || echo off; }
do_i2c() { line dtparam=i2c_arm "$(onoff "$1")"; }
do_spi() { line dtparam=spi "$(onoff "$1")"; }
do_onewire() { if [ "$1" = 0 ]; then echo dtoverlay=w1-gpio >> $C; else sed -i 's/^dtoverlay=w1-gpio/#&/' $C; fi; }
do_serial_hw() { line enable_uart $((1 - $1)); }
do_serial_cons() { if [ "$1" = 0 ]; then sed -i 's/root=/console=serial0,115200 root=/' $L; else sed -i 's/console=serial0,[0-9]* //' $L; fi; }
[ "$1" = nonint ] && [ "$(id -u)" = 0 ] || exit 1
shift; "$@"
P
chmod 755 /usr/local/bin/pinctrl /usr/local/bin/gpioinfo /usr/local/bin/raspi-config
