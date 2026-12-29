# The devices at home that this one can see: "@near address hardware name".
me=$(ip -4 route get 1.1.1.1 2>/dev/null | sed -n 's/^.*src \([^ ]*\).*$/\1/p')
# A single word to each address makes the system look who is there. One small program does it, and nobody has to answer.
[ -n "$me" ] && has bash && timeout 5 bash -c 'for i in {1..254}; do echo > "/dev/udp/$1.$i/9"; done' bash "${me%.*}" 2>/dev/null
sleep 1.5
ip -4 neigh show 2>/dev/null | sed -n 's/^\([0-9.]*\) dev \([^ ]*\) lladdr \([0-9a-f:]*\) .*\(REACHABLE\|STALE\|DELAY\|PROBE\|PERMANENT\).*/\1 \3 \2/p' | grep -v ' \(docker\|br-\|veth\)' | sort -u | head -n 40 | {
  while read -r ip mac _; do
    {
      name=
      has busctl && name=$(timeout 3 busctl --system call org.freedesktop.Avahi / org.freedesktop.Avahi.Server ResolveAddress iisu -- -1 -1 "$ip" 0 2>/dev/null | sed -n 's/^iisisu [^"]*"[^"]*" [0-9]* "\([^"]*\)".*/\1/p')
      echo "@near $ip $mac $name"
    } &
  done
  wait
}
exit 0
