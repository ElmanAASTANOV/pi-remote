umask 077
f=$HOME/.ssh/authorized_keys
has ssh-keygen || say 'The device has no ssh-keygen'
print() { printf '%s\n' "$1" | ssh-keygen -lf - 2>/dev/null | cut -d' ' -f2; }
case $1 in
  add)
    IFS= read -r key
    case $key in ssh-* | ecdsa-* | sk-*) ;; *) say 'This is not a public key. It starts with ssh-ed25519 or ssh-rsa' ;; esac
    p=$(print "$key")
    [ "$p" ] || say 'This key is not complete. Copy the whole line'
    mkdir -p "$HOME/.ssh" || say 'The device could not make the folder .ssh'
    [ ! -s "$f" ] || ! ssh-keygen -lf "$f" 2>/dev/null | cut -d' ' -f2 | grep -qxF "$p" || say 'This key is on the list already'
    [ ! -s "$f" ] || [ -z "$(tail -c 1 "$f")" ] || echo >> "$f"
    printf '%s\n' "$key" >> "$f" || say 'The device could not save the key' ;;
  remove)
    [ -s "$f" ] || say 'This key is no longer on the device'

    new=$(while IFS= read -r l || [ "$l" ]; do
      case $l in '' | '#'*) ;; *) [ "$(print "$l")" != "$2" ] || continue ;; esac
      printf '%s\n' "$l"
    done < "$f")
    [ "$new" != "$(cat "$f")" ] || say 'This key is no longer on the device'
    cp -p "$f" "$f.before" && printf '%s\n' "$new" > "$f" || say 'The device could not write the new list' ;;
  *) exit 2 ;;
esac
exit 0
