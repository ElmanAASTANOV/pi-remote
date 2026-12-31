root; systemd
svc=ssh
systemctl cat ssh.service >/dev/null 2>&1 || svc=sshd
all=$svc.service
systemctl cat ssh.socket >/dev/null 2>&1 && { systemctl is-active -q ssh.socket || systemctl is-enabled -q ssh.socket; } 2>/dev/null && all="ssh.socket $all"
case $1 in
  # A stop leaves the connections that are open.
  pause) says=$(systemctl stop $all 2>&1) ;;
  off) says=$(systemctl disable --now $all 2>&1) ;;
  on) says=$(systemctl enable --now $svc.service 2>&1) ;;
  *) exit 2 ;;
esac || { [ -z "$says" ] || tell "$says"; say said.didNotWorkAtAll; }
exit 0
