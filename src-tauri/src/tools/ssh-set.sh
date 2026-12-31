root; systemd
what=$1 value=$2 trial=$3
d=/etc/ssh/sshd_config.d f=/etc/ssh/sshd_config.d/00-pi-remote.conf
has sshd && [ -d $d ] || say said.systemKeepsItsSsh
svc=ssh
systemctl cat ssh.service >/dev/null 2>&1 || svc=sshd
case $what:$value in
  port:*)
    systemctl is-active -q ssh.socket && say said.onSystemSshSocket
    [ -z "$(ss -Hltn "sport = :$value")" ] || say said.anotherProgramUsesPort value "$value"
    drops='port' line="Port $value" wants="port $value" ;;
  passwords:yes) drops='passwordauthentication|challengeresponseauthentication' line='PasswordAuthentication yes' wants='passwordauthentication yes' ;;
  passwords:no)
    # The other one is a second way to ask for the same password.
    drops='passwordauthentication|challengeresponseauthentication' wants='passwordauthentication no'
    line='PasswordAuthentication no
ChallengeResponseAuthentication no' ;;
  root:yes) drops=permitrootlogin line='PermitRootLogin yes' wants='permitrootlogin yes' ;;
  root:key) drops=permitrootlogin line='PermitRootLogin prohibit-password' wants='permitrootlogin without-password' ;;
  root:no) drops=permitrootlogin line='PermitRootLogin no' wants='permitrootlogin no' ;;
  # sshd marks its packets as urgent or as something for the background. Some Wi-Fi loses the second kind, and then a
  # program that signs in never hears back. Without marks they are packets like all others.
  marks:off) drops=ipqos line='IPQoS cs0 cs0' wants='ipqos cs0 cs0' ;;
  marks:on) drops=ipqos line= wants= ;;
  # Each name has a line of its own, and sshd adds them up.
  deny:* | allow:*)
    drops="denyusers $(printf %s "$value" | sed 's/[.]/\\./g')" wants= line=
    [ $what = allow ] || line="DenyUsers $value" ;;
  *) exit 2 ;;
esac
# A used copy keeps a name that sshd does not read.
if [ -e $f ]; then
  cp -p $f $f.before || say said.deviceCouldNotSaveOld
  back="mv $f.before $f"
else
  back="mv $f $f.undone"
fi
arm "$trial" "$back; systemctl restart $svc"
no() { sh -c "$back" 2>/dev/null; disarm "$trial"; say "$@"; }
{
  echo '# Pi Remote wrote this. The first value that sshd finds counts, and it reads this file first.'
  [ ! -e $f ] || grep -v '^#' $f | grep -Eiv "^($drops)( |$)"
  printf '%s\n' "$line"
} > $f.new && chmod 644 $f.new && mv $f.new $f || no said.deviceCouldNotWriteNew
bad=$(sshd -t 2>&1) || no said.sshdDoesNotAccept bad "$bad"
now=$(sshd -T 2>/dev/null)
first=${wants%% *}
listed() { printf '%s\n' "$now" | grep "^$1 " | tr ' ' '\n' | grep -qxF -- "$value"; }
case $what in
  deny) listed denyusers || no said.sshdDidNotTake ;;
  marks) [ $value = off ] || ! printf '%s\n' "$now" | grep -qx 'ipqos cs0 cs0' || no said.anotherFileInEtc ;;
  allow)
    ! listed denyusers || no said.anotherFileInEtcSsh value "$value"
    ! printf '%s\n' "$now" | grep '^allowusers ' | grep -vq '[*?@]' || listed allowusers || no said.anotherFileInEtcSshLets value "$value" ;;
esac
[ -z "$wants" ] || [ "$(printf '%s\n' "$now" | grep "^$first ")" = "$wants" ] || no said.anotherFileInEtcSshSets
[ "$what:$value" != passwords:no ] || ! printf '%s\n' "$now" | grep -Eq '^(kbdinteractive|challengeresponse)authentication yes' ||
  no said.anotherFileInEtcSshStill
systemctl reload $svc 2>/dev/null || systemctl restart $svc || no said.sshDidNotTake
exit 0
