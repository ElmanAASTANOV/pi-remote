//! A command with a connection of its own. Only checks take this way, such as whether the device still lets the phone in.

use crate::link::{Connection, Way};
use crate::process::Child;
use std::io;
use std::process::{Output, Stdio};
use tokio::sync::watch;

pub struct Command {
    way: Result<Way, String>,
    line: String,
    terminal: bool,
}

impl Command {
    pub(crate) fn new(way: Result<Way, String>) -> Self {
        Command { way, line: String::new(), terminal: false }
    }

    /// Runs it in a terminal. What it says as an error then comes with the rest.
    pub(crate) fn in_terminal(&mut self) -> &mut Self {
        self.terminal = true;
        self
    }

    /// Joined with a space, as ssh does it.
    pub fn arg(&mut self, word: impl AsRef<str>) -> &mut Self {
        if !self.line.is_empty() {
            self.line.push(' ');
        }
        self.line += word.as_ref();
        self
    }

    // A child always has all three. What nobody takes just ends with it.
    pub fn stdin(&mut self, _: Stdio) -> &mut Self {
        self
    }

    pub fn stdout(&mut self, _: Stdio) -> &mut Self {
        self
    }

    pub fn stderr(&mut self, _: Stdio) -> &mut Self {
        self
    }

    pub fn spawn(&mut self) -> io::Result<Child> {
        let (way, line, terminal) = (self.way.clone(), self.line.clone(), self.terminal);
        Ok(Child::run(async move { Connection::with_session(&way?).await }, line, terminal, watch::channel(false).1))
    }

    pub fn output(&mut self) -> io::Result<Output> {
        self.spawn()?.wait_with_output()
    }
}
