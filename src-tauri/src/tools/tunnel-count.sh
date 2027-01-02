# Counts requests and data of each address from now on. New tunnels do so by themselves.
root; systemd; alone
[ -s $dir/about ] || say said.tunnelGone
if ! has nft; then
  has apt-get || say said.tunnelNoCounting
  get() { DEBIAN_FRONTEND=noninteractive timeout 600 apt-get -o DPkg::Lock::Timeout=60 install -y -q --no-install-recommends nftables 2>&1 < /dev/null 9>&-; }
  says=$(get) || { timeout 600 apt-get -o DPkg::Lock::Timeout=60 update -q > /dev/null 2>&1 < /dev/null 9>&-; says=$(get); }
  has nft || say said.deviceCouldNotInstallIt says "$(printf '%s\n' "$says" | grep '^E:' | head -n 1)"
fi
count_on || say said.diskDeviceFullOr
! systemctl is-active -q $u || sh $counter load 9>&- || say said.tunnelNoCounting
exit 0
