
# How this device lets people in over SSH. Run as root it also gives the values that count for sure.
svc=ssh
systemctl cat ssh.service >/dev/null 2>&1 || svc=sshd
echo '@state'
me=${SUDO_USER:-$(id -un)}
echo "me=$me"
echo "from=${SSH_CONNECTION%% *}"
echo "active=$(systemctl is-active $svc 2>/dev/null)"
echo "boot=$(systemctl is-enabled $svc 2>/dev/null)"
echo "socket=$(systemctl is-active ssh.socket 2>/dev/null)"
[ "$(id -u)" != 0 ] || { echo '@effective'; sshd -T 2>/dev/null; }
for f in /etc/ssh/sshd_config /etc/ssh/sshd_config.d/*.conf; do
  [ -e "$f" ] || continue
  if [ -r "$f" ]; then echo "@file $f"; grep -v '^[[:space:]]*\(#\|$\)' "$f"; else echo "@hidden $f"; fi
done
# Everybody with a shell: is there a password, and which keys. Only root sees that of others.
echo '@people'
getent passwd | while IFS=: read -r n _ id _ _ home shell; do
  [ "$id" = 0 ] || { [ "$id" -ge 1000 ] && [ "$id" -lt 60000 ]; } || [ "$n" = "$me" ] || continue
  case $shell in */nologin | */false) continue ;; esac
  if [ "$(id -u)" = 0 ] || [ "$n" = "$(id -un)" ]; then sees=yes; else sees=no; fi
  echo "user $n $sees $(passwd -S "$n" 2>/dev/null < /dev/null | cut -d' ' -f2)"
  [ $sees = no ] || [ ! -s "$home/.ssh/authorized_keys" ] || ssh-keygen -lf "$home/.ssh/authorized_keys" 2>/dev/null < /dev/null
done
# The newest lines only. On a device that the internet can reach there are thousands of them.
echo '@signins'
journalctl -q -u ssh -u sshd -t sshd -t sshd-session --since -7d -n 4000 -o short-unix --no-pager 2>/dev/null |
  grep -E ' (Accepted|Failed) [^ ]+ for |Invalid user |maximum authentication attempts exceeded|authenticating user [^ ]+ [^ ]+ port .*\[preauth\]' | tail -n 400
exit 0
