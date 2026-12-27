# Says if this user may use the files that a line of cron starts. Changes nothing.
# Each line of the input is "run" or "read", a tab and the file. Each gets a line back: what was found, a tab and where.
tab=$(printf '\t')
# cron looks for programs in fewer folders than a shell, unless the crontab names others.
places=$(crontab -l 2>/dev/null | sed -n 's/^[[:space:]]*PATH[[:space:]]*=[[:space:]]*//p' | tail -n 1 | tr -d "\"'")
places=${places:-/usr/bin:/bin}
cd "$HOME" 2>/dev/null
# The first folder on the way that this user may not look into.
closed() {
  way=$1
  case $way in /*) ;; *) way=$PWD/$way ;; esac
  at=
  rest=${way#/}
  while case $rest in */*) true ;; *) false ;; esac; do
    at=$at/${rest%%/*} rest=${rest#*/}
    [ ! -d "$at" ] || [ -x "$at" ] || { echo "$at"; return 0; }
  done
  return 1
}
while IFS=$tab read -r how file || [ "$how" ]; do
  case $file in '~/'*) file=$HOME/${file#'~/'} ;; '$HOME/'*) file=$HOME/${file#'$HOME/'} ;; esac
  if [ "$how" = run ] && case $file in */*) false ;; *) true ;; esac; then
    found=
    IFS=:
    for place in $places; do [ -z "$found" ] && [ -f "$place/$file" ] && [ -x "$place/$file" ] && found=$place/$file; done
    unset IFS
    if [ "$found" ]; then printf 'ok\t%s\n' "$found"; else printf 'missing\t\n'; fi
  elif [ -d "$file" ]; then printf 'folder\t%s\n' "$file"
  elif [ -e "$file" ]; then
    if [ "$how" = run ] && [ ! -x "$file" ]; then printf 'noexec\t%s\n' "$file"
    elif [ "$how" = read ] && [ ! -r "$file" ]; then printf 'noread\t%s\n' "$file"
    else printf 'ok\t%s\n' "$file"; fi
  elif shut=$(closed "$file"); then printf 'closed\t%s\n' "$shut"
  else printf 'missing\t\n'; fi
done
exit 0
