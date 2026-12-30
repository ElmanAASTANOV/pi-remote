//! What the first page shows of a device, again and again: how busy the processor is, memory, storage and heat. The System
//! Monitor reads far more for this. Here the shell reads three small files by itself, and the only thing that starts in
//! each round is the wait, so that a Zero does not notice.

use crate::devices::Device;
use crate::ssh::{Ssh, SshError};
use crate::upload::Job;

// One line for each round: the counters of the processor, memory in KB, heat, storage in KB, and what a Pi says about its
// power supply. page/glance.ts reads them.
// The use of the processor takes two readings, so the second one comes soon.
const GLANCE: &str = r#"
n=0 disk= power=
while :; do
  read -r cpu < /proc/stat
  total= available=
  while read -r name size unit; do
    case $name in MemTotal:) total=$size ;; MemAvailable:) available=$size; break ;; esac
  done < /proc/meminfo
  heat=
  if [ -r /sys/class/thermal/thermal_zone0/temp ]; then read -r heat < /sys/class/thermal/thermal_zone0/temp; fi 2>/dev/null
  if [ $((n % $2)) = 0 ]; then
    disk=$(df -Pk / 2>/dev/null | { read -r l; read -r l a used free l; echo "$used $free"; })
    power=$(vcgencmd get_throttled 2>/dev/null)
  fi
  echo "$cpu|$total|$available|$heat|$disk|$power" || exit
  n=$((n + 1))
  # Waits for the end of the input meanwhile. Then nobody reads any more, and the session is free for others at once.
  if [ $n = 1 ]; then t=1; else t=$1; fi; timeout --foreground "$t" cat > /dev/null && exit
done
"#;
/// Seconds between two looks at the storage and the power supply, which change slowly and take a program to read.
const SELDOM: u32 = 60;

impl Ssh {
    /// Sends a line for each round until `job` is stopped or the connection breaks.
    pub fn glance(&self, device: &Device, job: &Job, seconds: u32, on_line: impl Fn(String)) -> Result<(), SshError> {
        let seconds = seconds.max(1);
        let mut waiting: Vec<u8> = Vec::new();
        self.stream(device, job, GLANCE, &[&seconds.to_string(), &(SELDOM / seconds).max(1).to_string()], |bytes| {
            waiting.extend_from_slice(bytes);
            while let Some(end) = waiting.iter().position(|b| *b == b'\n') {
                let line: Vec<u8> = waiting.drain(..=end).collect();
                on_line(String::from_utf8_lossy(&line).trim_end().to_owned());
            }
        })
    }
}
