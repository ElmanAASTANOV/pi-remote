//! The way of a computer to the Store. The phone has its own, see Updater.kt.

use crate::store::Web;
use crate::system::COMPUTER;
use crate::upload::Job;
use std::fs::File;
use std::io::Write;
use std::path::Path;
use std::time::Duration;

/// A list with all apps and their icons is far smaller.
const MOST_TEXT: usize = 4 * 1024 * 1024;

/// Now and then a way to GitHub hangs, and the next try gets through at once. So it is better to try again soon than to wait long.
const CONNECT: Duration = Duration::from_secs(4);
const TRIES: u32 = 4;

pub struct Net(reqwest::Client);

impl Net {
    pub fn new() -> Self {
        // No limit for the whole, since a download may take long. But if nothing comes for a while, it is over.
        Net(reqwest::Client::builder().connect_timeout(CONNECT).read_timeout(Duration::from_secs(30)).build().unwrap_or_default())
    }

    /// Tries again only as long as nothing came.
    async fn ask(&self, address: &str) -> reqwest::Result<reqwest::Response> {
        let mut n = 1;
        loop {
            match self.0.get(address).send().await {
                Err(_) if n < TRIES => n += 1,
                answer => return answer,
            }
        }
    }

    /// `take` gets one piece after the other and says if it wants more.
    fn get(&self, address: &str, mut take: impl FnMut(&[u8]) -> Result<(), String>) -> Result<(), String> {
        let away = |_: reqwest::Error| format!("GitHub did not answer. Check if this {COMPUTER} is online, then try again.");
        tauri::async_runtime::block_on(async {
            let mut answer = self.ask(address).await.map_err(away)?;
            if !answer.status().is_success() {
                return Err(match answer.status().as_u16() {
                    404 => "The Store has nothing at this address right now. Try again later.".into(),
                    code => format!("GitHub answered with {code}. Try again later."),
                });
            }
            while let Some(some) = answer.chunk().await.map_err(away)? {
                take(&some)?;
            }
            Ok(())
        })
    }
}

impl Default for Net {
    fn default() -> Self {
        Self::new()
    }
}

impl Web for Net {
    fn text(&self, address: &str) -> Result<String, String> {
        let mut all = Vec::new();
        self.get(address, |some| {
            all.extend_from_slice(some);
            if all.len() > MOST_TEXT { Err("GitHub sent far more than a list of apps.".into()) } else { Ok(()) }
        })?;
        String::from_utf8(all).map_err(|_| "GitHub sent something that is no list of apps. Try again later.".into())
    }

    fn file(&self, address: &str, size: u64, to: &Path, job: &Job, got: &dyn Fn(u64)) -> Result<(), String> {
        let cannot = |e: std::io::Error| format!("Can't keep the download: {e}");
        let mut file = File::create(to).map_err(cannot)?;
        let mut here = 0;
        self.get(address, |some| {
            job.check().map_err(|e| e.message)?;
            here += some.len() as u64;
            if here > size {
                return Err("The download is larger than the Store says, so it was not used.".into());
            }
            file.write_all(some).map_err(cannot)?;
            got(here);
            Ok(())
        })?;
        if here < size { Err("The download broke off. Try again.".into()) } else { Ok(()) }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Read;
    use std::net::TcpListener;

    /// Hangs up on the first `bad` visitors.
    fn server(bad: usize) -> String {
        let door = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = format!("http://{}/catalog.json", door.local_addr().unwrap());
        std::thread::spawn(move || {
            for (n, line) in door.incoming().enumerate() {
                let mut line = line.unwrap();
                if n >= bad {
                    let _ = line.read(&mut [0; 1024]);
                    let _ = line.write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 4\r\nConnection: close\r\n\r\nlist");
                }
            }
        });
        address
    }

    #[test]
    fn tries_again_if_a_way_fails_but_not_for_ever() {
        assert_eq!(Net::new().text(&server(3)).unwrap(), "list");
        assert!(Net::new().text(&server(99)).unwrap_err().contains("did not answer"));
    }
}
