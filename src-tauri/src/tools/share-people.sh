# Who may sign in to shared folders. Samba keeps passwords of its own, next to those of the system.
#   list
#   set USER       the new password comes as input, so it is in no list of programs and in no log
#   remove USER
root
has pdbedit && has smbpasswd || say said.deviceNeedsProgramSamba
case $1 in
  list) pdbedit -L 2>/dev/null | cut -d: -f1 ;;
  set)
    id -u "$2" > /dev/null 2>&1 || say said.noSuchUser name "$2"
    IFS= read -r word || [ "$word" ] || say said.passwordEmpty
    [ "$word" ] || say said.passwordEmpty
    printf '%s\n%s\n' "$word" "$word" | smbpasswd -s -a "$2" > /dev/null 2>&1 && smbpasswd -e "$2" > /dev/null 2>&1 || say said.sambaTookNoPassword name "$2" ;;
  remove) smbpasswd -x "$2" > /dev/null 2>&1 || say said.didNotWork says "$2" ;;
  *) exit 2 ;;
esac
exit 0
