# Shares a folder at home with Samba, or stops that. Ours are in a file of their own, and smb.conf only gets one line that
# names it. So what somebody wrote there by hand stays as it is.
#   install
#   set OLD NAME FOLDER CHANGE GUESTS PEOPLE    OLD is empty for a new one, PEOPLE are names with spaces between them
#   remove NAME
root
what=$1
conf=/etc/samba/smb.conf ours=/etc/samba/pi-remote.conf
exec 9> /run/pi-remote-share.lock; flock -n 9 || say said.anotherChangeShareStill

if [ "$what" = install ]; then
  if ! has smbd || ! has testparm || ! has smbpasswd; then
    has apt-get || say said.deviceNeedsProgramSamba
    get() { DEBIAN_FRONTEND=noninteractive timeout 900 apt-get -o DPkg::Lock::Timeout=60 install -y -q --no-install-recommends samba samba-common-bin 2>&1 < /dev/null 9>&-; }
    says=$(get) || { timeout 600 apt-get -o DPkg::Lock::Timeout=60 update -q > /dev/null 2>&1 < /dev/null; says=$(get); }
    has smbd && has testparm && has smbpasswd || say said.deviceCouldNotInstallIt says "$(printf '%s\n' "$says" | grep '^E:' | head -n 1)"
  fi
  exit 0
fi
has smbd && has testparm || say said.deviceNeedsProgramSamba
[ -f $conf ] || say said.sambaHasNoSettings
t=$(mktemp -d) || say said.diskDeviceFullOr
trap 'rm -rf "$t"' EXIT
sound() { says=$(testparm -s "$1" 2>&1 > /dev/null) && return; says=$(printf '%s\n' "$says" | grep -iE 'error|unknown|bad|fail' | tail -n 1); return 1; }
# Nobody should get the blame for what was wrong before.
sound $conf || say said.sambaSettingsWrongAlready says "$says"
low() { tr 'A-Z' 'a-z'; }
names() { sed -n 's/^[[:space:]]*\[\(.*\)\][[:space:]]*$/\1/p' | low; }
touch "$t/ours"; [ ! -e $ours ] || cat $ours > "$t/ours"
testparm -s $conf 2>/dev/null | names > "$t/all"; names < "$t/ours" > "$t/mine"
mine() { grep -qxF "$(printf %s "$1" | low)" "$t/mine"; }
taken() { grep -qxF "$(printf %s "$1" | low)" "$t/all"; }
# Takes one of ours out, from its name to the next one.
without() { awk -v n="$(printf %s "$1" | low)" '/^\[/ { s = tolower($0); out = (s == "[" n "]") } !out' "$t/ours" > "$t/new" && cat "$t/new" > "$t/ours"; }

case $what in
  set)
    old=$2 new=$3 folder=$4 change=$5 guests=$6 people=$7
    [ -z "$old" ] || mine "$old" || say said.shareNotMadeHere name "$old"
    case $(printf %s "$new" | low) in global | homes | printers | 'print$' | 'ipc$' | 'admin$') say said.shareNameTaken name "$new" ;; esac
    [ "$(printf %s "$old" | low)" = "$(printf %s "$new" | low)" ] || ! taken "$new" || say said.shareNameTaken name "$new"
    # What the folder really is, so that no link leads into the system.
    f=$(readlink -f -- "$folder") && [ -d "$f" ] || say said.folderNoLongerThere folder "$folder"
    case $f in
      / | /home | /mnt | /media | /srv | /opt | /boot | /boot/* | /etc | /etc/* | /usr | /usr/* | /bin | /bin/* | /sbin | /sbin/* | /lib | /lib/* | /lib64* | /var | /var/lib | /var/lib/* | /var/log | /var/log/* | /var/run* | /var/spool* | /var/cache* | /root | /root/* | /proc | /proc/* | /sys | /sys/* | /dev | /dev/* | /run | /tmp) say said.folderSystemNotShared folder "$f" ;;
      /run/*) case $f in /run/media/*/*) ;; *) say said.folderSystemNotShared folder "$f" ;; esac ;;
    esac
    # These mean something else in the settings of Samba.
    case $f in *[%\"\;\#]* | *[[:space:]]) say said.folderNameNotShared folder "$f" ;; esac
    list=
    for p in $people; do
      id -u "$p" > /dev/null 2>&1 || say said.noSuchUser name "$p"
      list="$list $p"
    done
    [ "$list" ] || [ "$guests" = yes ] || say said.shareNeedsSomebody
    owner=$(stat -c %U "$f")
    [ -z "$old" ] || without "$old"
    {
      echo "[$new]"
      echo "path = $f"
      if [ "$guests" = yes ]; then echo 'guest ok = yes'; else echo 'guest ok = no'; echo "valid users =$list"; fi
      if [ "$change" = yes ]; then echo 'read only = no'; else echo 'read only = yes'; fi
      # All write as the one that the folder belongs to. Otherwise nobody could change what somebody else put there.
      case $owner in root | UNKNOWN) ;; *) echo "force user = $owner" ;; esac
      echo 'create mask = 0664'
      echo 'directory mask = 0775'
      # Without its disk the folder is empty, and new files would fill the disk of the system.
      m=$(findmnt -nfo TARGET -T "$f" 2>/dev/null)
      case $m in '' | / | *[[:space:]]*) ;; *) echo "root preexec = $(command -v mountpoint) -q $m"; echo 'root preexec close = yes' ;; esac
    } >> "$t/ours" ;;
  remove) mine "$2" || say said.shareNotMadeHere name "$2"; without "$2" ;;
  *) exit 2 ;;
esac

# First the way back, then the change.
cp -p $conf $conf.before || say said.diskDeviceFullOr
had=; [ ! -e $ours ] || { cp -p $ours $ours.before && had=1; } || say said.diskDeviceFullOr
back() {
  cat $conf.before > $conf
  if [ "$had" ]; then cat $ours.before > $ours; else rm -f $ours; fi
}
reload() {
  if [ -d /run/systemd/system ]; then
    systemctl enable -q smbd 2>/dev/null
    if systemctl is-active -q smbd; then systemctl reload smbd 2>/dev/null || systemctl restart smbd; else systemctl start smbd; fi
  elif pgrep -x smbd > /dev/null; then smbcontrol smbd reload-config
  else smbd -D; fi
}
cat "$t/ours" > $ours && chmod 644 $ours || { back; say said.diskDeviceFullOr; }
if ! grep -qE "^[[:space:]]*include[[:space:]]*=[[:space:]]*$ours[[:space:]]*\$" $conf; then
  [ -z "$(tail -c 1 $conf)" ] || echo >> $conf
  printf '\n# The folders shared with Pi Remote\n[global]\ninclude = %s\n' $ours >> $conf || { back; say said.diskDeviceFullOr; }
fi
sound $conf || { back; say said.sambaDidNotTake says "$says"; }
if [ "$what" = set ]; then testparm -s $conf 2>/dev/null | names | grep -qxF "$(printf %s "$new" | low)" || { back; say said.sambaDidNotTake says "$new"; }; fi
says=$(reload 2>&1) || { back; reload > /dev/null 2>&1; say said.sambaDidNotTake says "$(printf '%s\n' "$says" | tail -n 1)"; }
exit 0
