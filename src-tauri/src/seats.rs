//! How many connections and sessions the app may have to one device. Each costs a small Pi memory and time, and a new
//! connection costs it most. So whatever runs on a device takes a seat here first, and no app opens a connection by itself.
//!
//! There are two connections for commands, streams and terminals, and a third one for large files, so that those hold up
//! nobody. sshd allows 10 sessions on each, unless its owner changed that.

use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, Instant};

/// Sessions that sshd allows on one connection.
pub(crate) const MOST: usize = 10;
/// Commands that run at the same time. More of them wait for their turn.
const CLICKS: usize = 4;
/// What stays on the first connection before the second one opens. The rest of it is for clicks and spare sessions.
const FEW: usize = 5;
/// What may stay on the first connection once the second one is full. Two are left for clicks.
const MANY: usize = 8;
/// Large transfers at the same time. More of them wait for their turn.
const TRANSFERS: usize = 4;
/// How long to leave the first connection alone after the device refused a session on it.
const FULL_FOR: Duration = Duration::from_secs(20);
/// The same for clicks that find no room on the second one either.
const FULL_FOR_CLICKS: Duration = Duration::from_secs(1);

/// The device lets go of a session a little after it ended. One that comes before that is refused, and `ssh` would then
/// open a connection of its own.
pub(crate) const LEAVING: Duration = Duration::from_millis(500);

/// How sessions get to a device.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum How {
    /// The system's `ssh`, with sessions that share a connection.
    Shared,
    /// The client inside the app, whose sessions share a connection too.
    Own,
    /// Each session has a connection of its own. The `ssh` of Windows knows no other way.
    Apart,
}

/// What a session is for.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Use {
    /// Ends by itself, soon.
    Click,
    /// Stays open as long as somebody looks: a stream or a terminal.
    Stay,
    /// Large files.
    Files,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Place {
    First,
    Second,
    Files,
}

impl Place {
    #[allow(dead_code)] // the phone does not need it
    pub const ALL: [Place; 3] = [Place::First, Place::Second, Place::Files];
}

#[derive(Default)]
struct Taken {
    clicks: [usize; 2],
    stays: [usize; 2],
    files: usize,
    /// When the last ones ended on the first and the second connection.
    left: [Vec<Instant>; 2],
    /// When the device last refused a session on the first connection.
    refused: Option<Instant>,
}

impl Taken {
    fn is_full(&self, how_long: Duration) -> bool {
        self.refused.is_some_and(|t| t.elapsed() < how_long)
    }

    fn on(&self, n: usize) -> usize {
        self.clicks[n] + self.stays[n] + self.leaving(n)
    }

    fn leaving(&self, n: usize) -> usize {
        self.left[n].iter().filter(|t| t.elapsed() < LEAVING).count()
    }

    fn count(&mut self, what: Use, place: Place) -> &mut usize {
        match what {
            Use::Files => &mut self.files,
            Use::Click => &mut self.clicks[place as usize],
            Use::Stay => &mut self.stays[place as usize],
        }
    }

    /// None if there is no room now.
    fn place(&self, what: Use) -> Option<Place> {
        let first = !self.is_full(FULL_FOR) && self.on(0) < MOST;
        let second = self.on(1) < MOST;
        match what {
            Use::Files => (self.files < TRANSFERS).then_some(Place::Files),
            Use::Click if self.clicks.iter().sum::<usize>() >= CLICKS => None,
            Use::Click if first => Some(Place::First),
            Use::Click if second => Some(Place::Second),
            Use::Click => (!self.is_full(FULL_FOR_CLICKS) && self.on(0) < MOST).then_some(Place::First),
            Use::Stay if first && self.stays[0] < FEW => Some(Place::First),
            Use::Stay if second => Some(Place::Second),
            Use::Stay => (first && self.stays[0] < MANY).then_some(Place::First),
        }
    }
}

/// The seats of one device.
#[derive(Default)]
pub(crate) struct Seats {
    taken: Mutex<Taken>,
    freed: Condvar,
}

impl Seats {
    /// Commands and files wait until there is room, or until `go_on` says no. What stays waits only for sessions that just
    /// ended, because nobody knows how long the others take. None if there is no seat.
    pub fn take(self: &Arc<Self>, what: Use, go_on: impl Fn() -> bool) -> Option<Seat> {
        let mut taken = self.taken.lock().unwrap();
        loop {
            if let Some(place) = taken.place(what) {
                *taken.count(what, place) += 1;
                return Some(Seat { seats: Arc::clone(self), what, place });
            }
            let soon = taken.leaving(0) + taken.leaving(1) > 0;
            if what == Use::Stay && !soon || what != Use::Stay && !go_on() {
                return None;
            }
            // Looks again now and then, because nobody wakes it when `go_on` changes.
            taken = self.freed.wait_timeout(taken, Duration::from_millis(100)).unwrap().0;
        }
    }

    /// The device took no more sessions on the first connection. The second one takes over for a while.
    pub fn refused(&self) {
        self.taken.lock().unwrap().refused = Some(Instant::now());
    }

    /// How many sessions may wait on the first connection for a command to come, up to `most`.
    pub fn spares(&self, most: usize) -> usize {
        let taken = self.taken.lock().unwrap();
        if taken.is_full(FULL_FOR) { 0 } else { most.min(MOST.saturating_sub(taken.on(0))) }
    }
}

/// The right to one session. It ends with the session.
pub(crate) struct Seat {
    seats: Arc<Seats>,
    what: Use,
    pub place: Place,
}

impl Drop for Seat {
    fn drop(&mut self) {
        let mut taken = self.seats.taken.lock().unwrap();
        *taken.count(self.what, self.place) -= 1;
        if let Some(left) = taken.left.get_mut(self.place as usize) {
            left.retain(|t| t.elapsed() < LEAVING);
            left.push(Instant::now());
        }
        drop(taken);
        self.seats.freed.notify_all();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn on(seats: &[Seat], place: Place) -> usize {
        seats.iter().filter(|s| s.place == place).count()
    }

    #[test]
    fn many_apps_fit_on_two_connections() {
        let seats = Arc::<Seats>::default();
        let mut apps: Vec<Seat> = (0..5).map(|_| seats.take(Use::Stay, || false).unwrap()).collect();
        assert_eq!(on(&apps, Place::First), 5, "a few need no second connection");
        assert_eq!(seats.spares(2), 2);
        apps.extend((0..13).map(|_| seats.take(Use::Stay, || false).unwrap()));
        assert_eq!((on(&apps, Place::First), on(&apps, Place::Second)), (8, 10));
        assert!(seats.take(Use::Stay, || true).is_none(), "one more would need another connection");
        // Clicks still get through, and no more than fit.
        let clicks: Vec<Seat> = (0..2).map(|_| seats.take(Use::Click, || false).unwrap()).collect();
        assert_eq!((on(&clicks, Place::First), seats.spares(2)), (2, 0));
        assert!(seats.take(Use::Click, || false).is_none());
        drop(apps);
        assert!(seats.take(Use::Stay, || false).is_some_and(|s| s.place == Place::First));
    }

    #[test]
    fn commands_wait_for_their_turn() {
        let seats = Arc::<Seats>::default();
        let mut running: Vec<Seat> = (0..CLICKS).map(|_| seats.take(Use::Click, || false).unwrap()).collect();
        assert!(seats.take(Use::Click, || false).is_none());
        std::thread::scope(|scope| {
            let next = scope.spawn(|| seats.take(Use::Click, || true).is_some());
            std::thread::sleep(Duration::from_millis(30));
            assert!(!next.is_finished());
            running.pop();
            assert!(next.join().unwrap());
        });
    }

    #[test]
    fn files_keep_to_their_own_connection() {
        let seats = Arc::<Seats>::default();
        let files: Vec<Seat> = (0..TRANSFERS).map(|_| seats.take(Use::Files, || false).unwrap()).collect();
        assert_eq!(on(&files, Place::Files), TRANSFERS);
        assert!(seats.take(Use::Files, || false).is_none());
        assert!(seats.take(Use::Click, || false).is_some_and(|s| s.place == Place::First));
    }

    #[test]
    fn the_second_connection_helps_out_when_the_first_is_full() {
        let seats = Arc::<Seats>::default();
        seats.refused();
        assert_eq!(seats.spares(2), 0);
        for what in [Use::Click, Use::Stay] {
            assert_eq!(seats.take(what, || false).unwrap().place, Place::Second);
        }
        // Clicks don't wait long for the first one if there is no room elsewhere.
        let _others: Vec<Seat> = (0..MOST).map(|_| seats.take(Use::Stay, || false).unwrap()).collect();
        assert!(seats.take(Use::Click, || false).is_none() && seats.take(Use::Stay, || false).is_none());
        seats.taken.lock().unwrap().refused = Some(Instant::now() - FULL_FOR_CLICKS);
        assert!(seats.take(Use::Click, || false).is_some_and(|s| s.place == Place::First) && seats.take(Use::Stay, || false).is_none());
    }
}
