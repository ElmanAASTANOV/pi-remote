//! Restarting the device and turning it off.

use crate::devices::Device;
use crate::ssh::{Ssh, SshError};

/// Answers first, with the number of this start of the system. The rest waits a second, so the answer gets through.
const POWER: &str = r#"
[ "$(id -u)" = 0 ] || exit 43
case $1 in
  off) go='systemctl poweroff || shutdown -h now || poweroff' ;;
  trial) go='reboot "0 tryboot"' ;; # one start with tryboot.txt, see speed.rs
  *) go='systemctl reboot || shutdown -r now || reboot' ;;
esac
go="PATH=\$PATH:/usr/sbin:/sbin; sleep 1; $go"
cat /proc/sys/kernel/random/boot_id || exit
if ! systemd-run --quiet --collect sh -c "$go" 2>/dev/null; then
  setsid sh -c "$go" </dev/null >/dev/null 2>&1 &
fi
exit 0
"#;

const START: &str = "\ncat /proc/sys/kernel/random/boot_id";

impl Ssh {
    /// Returns the number of the present start, to tell later if the device has started anew.
    pub fn power(&self, device: &Device, off: bool) -> Result<String, SshError> {
        self.leave(device, if off { "off" } else { "restart" })
    }

    /// `how` is "off", "restart" or "trial".
    pub(crate) fn leave(&self, device: &Device, how: &str) -> Result<String, SshError> {
        let output = self.script(device, POWER, &[how], b"")?;
        match output.status.code() {
            Some(0) => {}
            Some(43) => return Err(SshError::other("Only an administrator may restart the device or shut it down")),
            _ => return Err(SshError::other(String::from_utf8_lossy(&output.stderr).trim())),
        }
        // What is left of the connection would hang once the device is gone.
        self.disconnect(device);
        Ok(String::from_utf8_lossy(&output.stdout).trim().to_string())
    }

    /// True once the device answers after a new start. Asks over a connection of its own that gives up quickly.
    pub fn came_back(&self, device: &Device, before: &str) -> Result<bool, SshError> {
        let mut command = self.own_connection(device, &["-o", "ConnectTimeout=5", "-o", "ServerAliveInterval=3", "-o", "ServerAliveCountMax=2"]);
        command.arg(Self::script_line(device, START, &[]));
        let output = command.stdin(std::process::Stdio::null()).output().map_err(|e| SshError::other(e.to_string()))?;
        if !output.status.success() {
            return Err(SshError::from_stderr(&String::from_utf8_lossy(&output.stderr)));
        }
        let new = String::from_utf8_lossy(&output.stdout).trim() != before;
        if new {
            self.disconnect(device); // whatever connected while it was going down
        }
        Ok(new)
    }
}
