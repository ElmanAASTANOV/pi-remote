umask 077
f=$HOME/.ssh/authorized_keys
has ssh-keygen || say said.deviceHasNoSsh
print() { printf '%s\n' "$1" | ssh-keygen -lf - 2>/dev/null | cut -d' ' -f2; }
case $1 in
  add)
    IFS= read -r key
    case $key in ssh-* | ecdsa-* | sk-*) ;; *) say said.notPublicKeyStarts ;; esac
    p=$(print "$key")
    [ "$p" ] || say said.keyNotCompleteCopy
    mkdir -p "$HOME/.ssh" || say said.deviceCouldNotMakeFolder
    [ ! -s "$f" ] || ! ssh-keygen -lf "$f" 2>/dev/null | cut -d' ' -f2 | grep -qxF "$p" || say said.keyOnListAlready
    [ ! -s "$f" ] || [ -z "$(tail -c 1 "$f")" ] || echo >> "$f"
    printf '%s\n' "$key" >> "$f" || say said.deviceCouldNotSave ;;
  remove)
    [ -s "$f" ] || say said.keyNoLongerOn

    new=$(while IFS= read -r l || [ "$l" ]; do
      case $l in '' | '#'*) ;; *) [ "$(print "$l")" != "$2" ] || continue ;; esac
      printf '%s\n' "$l"
    done < "$f")
    [ "$new" != "$(cat "$f")" ] || say said.keyNoLongerOn
    cp -p "$f" "$f.before" && printf '%s\n' "$new" > "$f" || say said.deviceCouldNotWrite ;;
  *) exit 2 ;;
esac
exit 0
