//! Finds a device by its name. Phones before Android 13 don't know names that end in `.local`, which is what a Raspberry
//! Pi calls itself in its network. So the app asks the network for them too (multicast DNS, RFC 6762).

use std::collections::HashSet;
use std::io;
use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::time::Duration;
use tokio::net::UdpSocket;
use tokio::time::{sleep, timeout};

const EVERYBODY: (Ipv4Addr, u16) = (Ipv4Addr::new(224, 0, 0, 251), 5353);
const ONCE: Duration = Duration::from_millis(900);

pub(crate) async fn addresses(host: &str, port: u16) -> io::Result<Vec<SocketAddr>> {
    let system = async {
        let found: Vec<SocketAddr> = tokio::net::lookup_host((host, port)).await?.collect();
        if found.is_empty() { Err(io::ErrorKind::NotFound.into()) } else { Ok(found) }
    };
    if !host.to_ascii_lowercase().ends_with(".local") {
        return system.await;
    }
    // Whichever answers first. The system may take long to find out that it does not know the name.
    let ask = async {
        sleep(Duration::from_millis(80)).await;
        ask_network(host).await.map(|ip| vec![SocketAddr::new(ip, port)])
    };
    tokio::pin!(system, ask);
    tokio::select! {
        found = &mut system => if found.is_ok() { found } else { ask.await },
        found = &mut ask => if found.is_ok() { found } else { system.await },
    }
}

async fn ask_network(name: &str) -> io::Result<IpAddr> {
    let socket = UdpSocket::bind((Ipv4Addr::UNSPECIFIED, 0)).await?;
    let question = question(name).ok_or(io::ErrorKind::InvalidInput)?;
    let mut buffer = [0u8; 4096];
    for _ in 0..3 {
        socket.send_to(&question, EVERYBODY).await?;
        let answer = timeout(ONCE, async {
            loop {
                let (n, _) = socket.recv_from(&mut buffer).await?;
                if let Some(ip) = answer(&buffer[..n], name) {
                    return Ok::<_, io::Error>(ip);
                }
            }
        });
        if let Ok(found) = answer.await {
            return found;
        }
    }
    Err(io::ErrorKind::NotFound.into())
}

/// Asks for the IPv4 address, to be sent straight back to us.
fn question(name: &str) -> Option<Vec<u8>> {
    let mut packet = vec![0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0];
    for label in name.trim_end_matches('.').split('.') {
        packet.push(u8::try_from(label.len()).ok().filter(|n| (1..64).contains(n))?);
        packet.extend(label.as_bytes());
    }
    packet.extend([0, 0, 1, 0x80, 1]);
    Some(packet)
}

fn answer(packet: &[u8], name: &str) -> Option<IpAddr> {
    let number = |at: usize| Some(u16::from_be_bytes([*packet.get(at)?, *packet.get(at + 1)?]));
    if number(2)? & 0x8000 == 0 {
        return None; // a question of somebody else
    }
    let mut at = 12;
    for _ in 0..number(4)? {
        at = read_name(packet, at)?.1 + 4;
    }
    for _ in 0..number(6)? as u32 + number(8)? as u32 + number(10)? as u32 {
        let (whose, after) = read_name(packet, at)?;
        let (kind, length) = (number(after)?, number(after + 8)? as usize);
        let data = packet.get(after + 10..after + 10 + length)?;
        if kind == 1 && whose.eq_ignore_ascii_case(name.trim_end_matches('.')) {
            return Some(IpAddr::from(<[u8; 4]>::try_from(data).ok()?));
        }
        at = after + 10 + length;
    }
    None
}

/// A name in a packet and where it ends. It may go on somewhere else in the packet, but never in a circle.
fn read_name(packet: &[u8], mut at: usize) -> Option<(String, usize)> {
    let (mut labels, mut end, mut seen) = (Vec::new(), None, HashSet::new());
    loop {
        let length = *packet.get(at)? as usize;
        match length {
            0 => return Some((labels.join("."), end.unwrap_or(at + 1))),
            1..64 => {
                labels.push(String::from_utf8_lossy(packet.get(at + 1..at + 1 + length)?).into_owned());
                at += 1 + length;
            }
            192.. => {
                end.get_or_insert(at + 2);
                at = (length & 63) << 8 | *packet.get(at + 1)? as usize;
                if !seen.insert(at) {
                    return None;
                }
            }
            _ => return None,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_an_answer() {
        let mut packet = question("Pi-Zero.local").unwrap();
        assert_eq!(answer(&packet, "pi-zero.local"), None, "a question is no answer");
        packet[2] = 0x84;
        packet[7] = 2;
        packet.extend([192, 12, 0, 28, 0x80, 1, 0, 0, 0, 120, 0, 2, 1, 2]); // an address of another kind first
        packet.extend([192, 12, 0, 1, 0x80, 1, 0, 0, 0, 120, 0, 4, 10, 0, 0, 7]);
        assert_eq!(answer(&packet, "pi-zero.local"), Some("10.0.0.7".parse().unwrap()));
        assert_eq!(answer(&packet, "other.local"), None);
        for end in 0..packet.len() {
            let _ = answer(&packet[..end], "pi-zero.local"); // cut off anywhere, it must not panic
        }
    }

    #[test]
    fn never_reads_in_a_circle() {
        assert_eq!(read_name(&[192, 0], 0), None);
        assert_eq!(read_name(&[1, b'a', 192, 0], 0), None);
        assert!(question("a..b").is_none() && question(&"x".repeat(64)).is_none());
    }
}
