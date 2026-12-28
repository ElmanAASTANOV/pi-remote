//! Lets this computer trust the certificates Flue makes for addresses at home, so the browser stops warning.
//!
//! The certificate comes from the device. If somebody took that over, it could send one that counts for every website
//! there is. So the only ones that get in are those that say themselves that they are good for names at home alone.

use crate::ssh::SshError;
use crate::system;
use base64::{Engine, engine::general_purpose::STANDARD};
use serde::Serialize;
use std::path::PathBuf;
use std::process::{Command, Output};

/// As in flue/src/settings.rs, but without the dot in front.
const HOME: [&[u8]; 5] = [b"local", b"lan", b"home", b"internal", b"home.arpa"];

#[derive(Serialize, Clone, Copy, PartialEq, Debug)]
#[serde(rename_all = "camelCase")]
pub enum Trust {
    Yes,
    No,
    /// Each browser on Linux has a list of its own.
    ByHand,
}

struct Root {
    der: Vec<u8>,
    /// How the systems call it: the SHA-1 of the whole certificate.
    print: String,
}

impl Root {
    fn read(pem: &str) -> Result<Root, SshError> {
        let no = || SshError::other("The device sent something that is no certificate");
        let inside = pem.trim().strip_prefix("-----BEGIN CERTIFICATE-----").and_then(|p| p.strip_suffix("-----END CERTIFICATE-----")).ok_or_else(no)?;
        let der = STANDARD.decode(inside.split_whitespace().collect::<String>()).map_err(|_| no())?;
        if only_at_home(&der) != Some(true) {
            return Err(SshError::other(format!("This certificate could count for any website, not only for addresses at home. This {} should not trust it", system::COMPUTER)));
        }
        let print = sha1(&der).iter().map(|b| format!("{b:02X}")).collect();
        Ok(Root { der, print })
    }

    /// The tools of the systems read it from a file.
    fn as_file<T>(&self, use_it: impl FnOnce(&PathBuf) -> std::io::Result<T>) -> std::io::Result<T> {
        let file = std::env::temp_dir().join(format!("pi-remote-{}-{:016x}.cer", std::process::id(), getrandom::u64().map_err(|e| std::io::Error::other(e.to_string()))?));
        std::io::Write::write_all(&mut system::private_file().write(true).create_new(true).open(&file)?, &self.der)?;
        let done = use_it(&file);
        let _ = std::fs::remove_file(&file);
        done
    }
}

/// One value of a certificate: its kind, what is in it, and what comes after it.
fn value(der: &[u8]) -> Option<(u8, &[u8], &[u8])> {
    let (&kind, rest) = der.split_first()?;
    let (&first, rest) = rest.split_first()?;
    let (size, rest) = match first {
        0..=0x7f => (first as usize, rest),
        0x81..=0x83 => {
            let (size, rest) = rest.split_at_checked(first as usize & 0x7f)?;
            (size.iter().fold(0, |n, b| n << 8 | *b as usize), rest)
        }
        _ => return None,
    };
    let (inside, after) = rest.split_at_checked(size)?;
    Some((kind, inside, after))
}

fn values(mut der: &[u8]) -> Option<Vec<(u8, &[u8])>> {
    let mut all = Vec::new();
    while !der.is_empty() {
        let (kind, inside, after) = value(der)?;
        all.push((kind, inside));
        der = after;
    }
    Some(all)
}

/// Whether it says, in a way nobody may skip, that it counts for names at home and for no bare addresses.
fn only_at_home(der: &[u8]) -> Option<bool> {
    let (0x30, certificate, []) = value(der)? else { return None };
    let (0x30, facts, _) = value(certificate)? else { return None };
    let facts = values(facts)?;
    let mut lists = facts.iter().filter(|(kind, _)| *kind == 0xa3);
    let (list, None) = (lists.next()?.1, lists.next()) else { return None };
    let (0x30, list, []) = value(list)? else { return None };
    let mut limits = Vec::new();
    for (_, one) in values(list)? {
        let parts = values(one)?;
        // 2.5.29.30, the limits on names
        if parts.first()? == &(6, &[0x55, 0x1d, 0x1e][..]) {
            limits.push(parts);
        }
    }
    let [limit] = &limits[..] else { return Some(false) };
    let [_, (1, [0xff]), (4, inside)] = limit[..] else { return Some(false) };
    let (0x30, inside, []) = value(inside)? else { return None };
    let (mut names, mut none) = (Vec::new(), Vec::new());
    for (kind, trees) in values(inside)? {
        for (_, tree) in values(trees)? {
            match kind {
                0xa0 => names.push(value(tree)?),
                0xa1 => none.push(value(tree)?),
                _ => return Some(false),
            }
        }
    }
    let at_home = !names.is_empty() && names.iter().all(|(kind, name, rest)| *kind == 0x82 && rest.is_empty() && HOME.contains(name));
    let no_numbers = [8, 32].iter().all(|size| none.iter().any(|(kind, ip, _)| *kind == 0x87 && ip.len() == *size && ip.iter().all(|b| *b == 0)));
    Some(at_home && no_numbers)
}

/// Only to name a certificate the way the systems do. Nothing relies on it being hard to forge.
fn sha1(data: &[u8]) -> [u8; 20] {
    let mut h = [0x6745_2301u32, 0xefcd_ab89, 0x98ba_dcfe, 0x1032_5476, 0xc3d2_e1f0];
    let mut all = data.to_vec();
    all.push(0x80);
    while all.len() % 64 != 56 {
        all.push(0);
    }
    all.extend((data.len() as u64 * 8).to_be_bytes());
    for block in all.chunks(64) {
        let mut w = [0u32; 80];
        for i in 0..80 {
            w[i] = if i < 16 { u32::from_be_bytes(block[i * 4..i * 4 + 4].try_into().unwrap()) } else { (w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16]).rotate_left(1) };
        }
        let [mut a, mut b, mut c, mut d, mut e] = h;
        for (i, w) in w.iter().enumerate() {
            let (f, k) = match i / 20 {
                0 => (b & c | !b & d, 0x5a82_7999),
                1 => (b ^ c ^ d, 0x6ed9_eba1),
                2 => (b & c | b & d | c & d, 0x8f1b_bcdc),
                _ => (b ^ c ^ d, 0xca62_c1d6),
            };
            let next = a.rotate_left(5).wrapping_add(f).wrapping_add(e).wrapping_add(k).wrapping_add(*w);
            (e, d, c, b, a) = (d, c, b.rotate_left(30), a, next);
        }
        for (h, x) in h.iter_mut().zip([a, b, c, d, e]) {
            *h = h.wrapping_add(x);
        }
    }
    let mut out = [0; 20];
    out.chunks_mut(4).zip(h).for_each(|(o, h)| o.copy_from_slice(&h.to_be_bytes()));
    out
}

fn run(command: &mut Command) -> Result<Output, SshError> {
    command.output().map_err(|e| SshError::other(format!("The settings of this {} do not answer: {e}", system::COMPUTER)))
}

pub fn look(pem: &str) -> Result<Trust, SshError> {
    let root = Root::read(pem)?;
    look_for(&root)
}

/// Asks the system to trust it, or to forget it. The system wants a yes or a password first. Gives back how it is afterwards.
pub fn set(pem: &str, on: bool) -> Result<Trust, SshError> {
    let root = Root::read(pem)?;
    if look_for(&root)? != if on { Trust::No } else { Trust::Yes } {
        return look_for(&root);
    }
    let said = change(&root, on)?;
    let now = look_for(&root)?;
    // Somebody who closes the window of the system changed their mind. That is no mistake.
    let stopped = |s: &str| ["cancel", "denied", "interaction"].iter().any(|w| s.to_lowercase().contains(w));
    let text = format!("{}{}", String::from_utf8_lossy(&said.stderr), String::from_utf8_lossy(&said.stdout));
    if said.status.success() || now == if on { Trust::Yes } else { Trust::No } || cfg!(windows) || stopped(&text) {
        return Ok(now);
    }
    Err(SshError::other(format!("This {} did not take it: {}", system::COMPUTER, text.trim().lines().last().unwrap_or("it gave no reason"))))
}

#[cfg(target_os = "macos")]
fn look_for(root: &Root) -> Result<Trust, SshError> {
    // What this user trusts, and what an administrator set for everybody. Both can be read without a password.
    for whose in [&[][..], &["-d"]] {
        let file = std::env::temp_dir().join(format!("pi-remote-trust-{}-{:016x}.plist", std::process::id(), getrandom::u64().unwrap_or_default()));
        run(system::program("security").arg("trust-settings-export").args(whose).arg(&file))?;
        let list = std::fs::read_to_string(&file).unwrap_or_default();
        let _ = std::fs::remove_file(&file);
        if trusts(&list, &root.print) {
            return Ok(Trust::Yes);
        }
    }
    Ok(Trust::No)
}

/// Whether the certificate is on the list, and not there to be refused. 3 stands for "never trust".
#[cfg(any(target_os = "macos", test))]
fn trusts(list: &str, print: &str) -> bool {
    let Some((_, rest)) = list.split_once(&format!("<key>{print}</key>")) else { return false };
    let own = rest.split_once("<key>issuerName</key>").map_or("", |(_, own)| own);
    // The next one starts with its print, 40 letters long.
    let own = own.match_indices("<key>").find(|(i, _)| own[i + 5..].find("</key>") == Some(40)).map_or(own, |(i, _)| &own[..i]);
    !own.contains("<integer>3</integer>")
}

#[cfg(target_os = "macos")]
fn change(root: &Root, on: bool) -> Result<Output, SshError> {
    let keychain = run(system::program("security").arg("login-keychain"))?;
    let keychain = String::from_utf8_lossy(&keychain.stdout).trim().trim_matches('"').to_string();
    let forget = || run(system::program("security").args(["delete-certificate", "-Z", &root.print, "-t", &keychain]));
    if !on {
        return forget();
    }
    // For websites and nothing else.
    let said = root.as_file(|file| system::program("security").args(["add-trusted-cert", "-r", "trustRoot", "-p", "ssl", "-k", &keychain]).arg(file).output());
    let said = said.map_err(|e| SshError::other(format!("Could not hand the certificate over: {e}")))?;
    if !said.status.success() {
        let _ = forget();
    }
    Ok(said)
}

#[cfg(windows)]
fn look_for(root: &Root) -> Result<Trust, SshError> {
    let found = run(system::program("certutil").args(["-user", "-store", "Root", &root.print]))?;
    Ok(if found.status.success() { Trust::Yes } else { Trust::No })
}

#[cfg(windows)]
fn change(root: &Root, on: bool) -> Result<Output, SshError> {
    if !on {
        return run(system::program("certutil").args(["-user", "-delstore", "Root", &root.print]));
    }
    root.as_file(|file| system::program("certutil").args(["-user", "-addstore", "Root"]).arg(file).output()).map_err(|e| SshError::other(format!("Could not hand the certificate over: {e}")))
}

#[cfg(not(any(windows, target_os = "macos")))]
fn look_for(_: &Root) -> Result<Trust, SshError> {
    Ok(Trust::ByHand)
}

#[cfg(not(any(windows, target_os = "macos")))]
fn change(_: &Root, _: bool) -> Result<Output, SshError> {
    Err(SshError::other("On Linux, each browser has a list of its own"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_certificates_as_the_systems_do() {
        let hex = |d: &[u8]| sha1(d).iter().map(|b| format!("{b:02x}")).collect::<String>();
        assert_eq!(hex(b""), "da39a3ee5e6b4b0d3255bfef95601890afd80709");
        assert_eq!(hex(b"abc"), "a9993e364706816aba3e25717850c26c9cd0d89d");
        // Around the end of a block, where the length may need one more.
        for (n, wanted) in [(55, "c1c8bbdc22796e28c0e15163d20899b65621d65a"), (56, "c2db330f6083854c99d4b5bfb6e8f29f201be699"), (63, "03f09f5b158a7a8cdad920bddc29b81c18a551f5"), (64, "0098ba824b5c16427bd7a1122a5a442a25ec644d"), (119, "ee971065aaa017e0632a8ca6c77bb3bf8b1dfc56")] {
            assert_eq!(hex(&vec![b'a'; n]), wanted, "{n}");
        }
    }

    #[test]
    fn takes_only_what_counts_at_home() {
        let good = include_str!("../tests/trust/home.pem");
        assert_eq!(Root::read(good).unwrap().print.len(), 40);
        for (name, bad) in [("no limits", include_str!("../tests/trust/anything.pem")), ("a limit nobody has to follow", include_str!("../tests/trust/soft.pem")), ("one name too many", include_str!("../tests/trust/more.pem")), ("bare addresses", include_str!("../tests/trust/numbers.pem")), ("a limit that is only text", include_str!("../tests/trust/fake.pem"))] {
            assert!(Root::read(bad).err().is_some_and(|e| e.message.contains("any website")), "{name}");
        }
        assert!(Root::read("hello").is_err() && Root::read(&good.replace("MII", "AAA")).is_err());
        assert!(Root::read(&format!("{good}{good}")).is_err(), "one at a time");
    }

    /// Only looks. Nobody trusts the one for the tests.
    #[cfg(any(windows, target_os = "macos"))]
    #[test]
    fn asks_this_computer() {
        assert_eq!(look(include_str!("../tests/trust/home.pem")).unwrap(), Trust::No);
    }

    #[test]
    fn reads_the_list_of_the_mac() {
        let (a, b) = ("A".repeat(40), "B".repeat(40));
        let one = |print: &str, result: u8| format!("<key>{print}</key><dict><key>issuerName</key><data>x</data><key>trustSettings</key><array><dict><key>kSecTrustSettingsResult</key><integer>{result}</integer></dict></array></dict>");
        let list = one(&a, 1) + &one(&b, 3);
        assert!(trusts(&list, &a) && !trusts(&list, &b) && !trusts(&list, &"C".repeat(40)));
    }
}
