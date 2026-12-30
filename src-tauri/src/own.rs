//! The connections of the client inside the app to one device. The phone has no other client, and on Windows it stands in
//! for the system's `ssh`, which can't share a connection. Who gets on which connection says seats.rs.

use crate::link::{says, Connection, Session, Way};
use crate::process::{runtime, Child, Opened};
use crate::seats::{Place, Seat, Seats, MOST};
use std::collections::VecDeque;
use std::future::Future;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tokio::sync::{watch, Notify, Semaphore};

/// Sessions kept open ahead of time.
const SPARES: usize = 2;
/// How often to look whether the second connection and that for files are still needed.
const LOOK_AGAIN: Duration = Duration::from_secs(60);

pub(crate) struct Own {
    /// By `Place`.
    slots: [tokio::sync::Mutex<Slot>; 3],
    /// On the first connection.
    spares: Mutex<Spares>,
    /// Tells of a new spare session.
    came: Notify,
    pub seats: Arc<Seats>,
    /// Turns true when somebody disconnects. Then everything on the way ends, also on a connection that hangs.
    pub left: watch::Sender<bool>,
}

#[derive(Default)]
struct Spares {
    ready: VecDeque<Session>,
    /// Those that just open.
    coming: usize,
}

struct Slot {
    /// Counts the sessions, spare ones too, from the moment they start to open. The device refuses those above the limit.
    room: Arc<Semaphore>,
    connection: Option<Arc<Connection>>,
    /// How the last try ended, and when. For those that waited for it.
    failed: Option<(Instant, String)>,
}

/// The device lets go of a session a little after it ended, and refuses the next one until then. So this asks again.
async fn session_on(connection: &Connection) -> Result<Session, russh::Error> {
    for pause in [0, 30, 100] {
        match connection.session().await {
            Err(russh::Error::ChannelOpenFailure(_)) => tokio::time::sleep(Duration::from_millis(pause)).await,
            opened => return opened,
        }
    }
    connection.session().await
}

impl Default for Slot {
    fn default() -> Self {
        Slot { room: Arc::new(Semaphore::new(MOST)), connection: None, failed: None }
    }
}

impl Own {
    pub fn new(seats: Arc<Seats>) -> Self {
        Own { slots: Default::default(), spares: Default::default(), came: Notify::new(), seats, left: watch::channel(false).0 }
    }

    /// If the connection does not stand yet, the first one to come here opens it. The others wait and share the result,
    /// so that five clicks don't open five connections, or wait for five that fail one after the other.
    pub async fn connection(self: &Arc<Self>, place: Place, way: &Way) -> Result<(Arc<Connection>, Arc<Semaphore>), String> {
        let came = Instant::now();
        let mut slot = self.slots[place as usize].lock().await;
        if let Some(connection) = slot.connection.as_ref().filter(|c| c.stands()) {
            return Ok((Arc::clone(connection), Arc::clone(&slot.room)));
        }
        if let Some((_, why)) = slot.failed.as_ref().filter(|(when, _)| *when > came) {
            return Err(why.clone());
        }
        if place == Place::First {
            self.spares.lock().unwrap().ready.clear();
        }
        // Files are often packed already, and a small Pi has better things to do than to try it again.
        let way = Way { compress: way.compress && place != Place::Files, ..way.clone() };
        match Connection::open(&way).await {
            Ok(connection) => {
                let connection = Arc::new(connection);
                *slot = Slot { connection: Some(Arc::clone(&connection)), ..Slot::default() };
                if place != Place::First {
                    self.close_when_idle(place);
                }
                Ok((connection, Arc::clone(&slot.room)))
            }
            Err(why) => {
                *slot = Slot { failed: Some((Instant::now(), why.clone())), ..Slot::default() };
                Err(why)
            }
        }
    }

    /// The first connection stays. The others cost the device memory, so they go when nothing runs on them.
    fn close_when_idle(self: &Arc<Self>, place: Place) {
        let own = Arc::downgrade(self);
        runtime().spawn(async move {
            loop {
                tokio::time::sleep(LOOK_AGAIN).await;
                let Some(own) = own.upgrade() else { return };
                let mut slot = own.slots[place as usize].lock().await;
                // While this holds the slot, nobody else can get at the connection to start something on it.
                let idle = slot.connection.as_ref().is_none_or(|c| !c.stands() || Arc::strong_count(c) == 1 && c.is_idle());
                if idle {
                    if let Some(connection) = slot.connection.take() {
                        connection.close().await;
                    }
                    return;
                }
            }
        });
    }

    async fn session(self: &Arc<Self>, place: Place, way: &Way) -> Result<Session, String> {
        if place == Place::First {
            let (first, room) = self.connection(place, way).await?;
            let opened = loop {
                let spare = self.spares.lock().unwrap().ready.pop_front();
                if let Some(spare) = spare {
                    break Ok(spare);
                }
                // If spare ones that just open take the rest of the room, one of them will do.
                tokio::select! {
                    biased;
                    Ok(room) = Arc::clone(&room).acquire_owned() => break session_on(&first).await.map(|s| s.within(room)),
                    () = self.came.notified() => {}
                }
            };
            self.keep_spares(first, room);
            match opened {
                Ok(session) => return Ok(session),
                Err(russh::Error::ChannelOpenFailure(_)) => self.seats.refused(),
                Err(e) => return Err(says(e, way)),
            }
        }
        let place = if place == Place::First { Place::Second } else { place };
        let connection = self.connection(place, way).await?.0;
        session_on(&connection).await.map_err(|e| match e {
            russh::Error::ChannelOpenFailure(_) => "Session open refused by peer".into(),
            e => says(e, way),
        })
    }

    /// Opens sessions ahead of time.
    fn keep_spares(self: &Arc<Self>, on: Arc<Connection>, room: Arc<Semaphore>) {
        let own = Arc::clone(self);
        runtime().spawn(async move {
            while !*own.left.borrow() {
                let part = {
                    let mut spares = own.spares.lock().unwrap();
                    if spares.ready.len() + spares.coming >= own.seats.spares(SPARES) {
                        return;
                    }
                    let Ok(part) = Arc::clone(&room).try_acquire_owned() else { return };
                    spares.coming += 1;
                    part
                };
                let opened = session_on(&on).await;
                let mut spares = own.spares.lock().unwrap();
                spares.coming -= 1;
                match opened {
                    Ok(session) if on.stands() => {
                        spares.ready.push_back(session.within(part));
                        own.came.notify_one();
                    }
                    Err(russh::Error::ChannelOpenFailure(_)) => own.seats.refused(),
                    _ => return,
                }
            }
        });
    }

    /// Brings a session for whoever has this place.
    pub fn open(self: &Arc<Self>, way: Way, place: Place) -> impl Future<Output = Result<Opened, String>> + Send + 'static {
        let own = Arc::clone(self);
        async move {
            let mut left = own.left.subscribe();
            tokio::select! {
                opened = own.session(place, &way) => opened.map(|s| (s, None)),
                _ = left.wait_for(|left| *left) => Err(format!("Connection closed by {}", way.host)),
            }
        }
    }

    pub fn run(self: &Arc<Self>, way: Way, seat: Seat, command_line: &str) -> Child {
        Child::run(self.open(way, seat.place), command_line.to_string(), false, self.left.subscribe()).with(seat)
    }

    /// Says if the device let us in. Never waits.
    #[allow(dead_code)] // only the phone needs it
    pub fn stands(&self) -> bool {
        self.slots[Place::First as usize].try_lock().is_ok_and(|slot| slot.connection.as_ref().is_some_and(|c| c.stands()))
    }

    pub fn close(&self) {
        self.left.send_replace(true);
        self.spares.lock().unwrap().ready.clear();
        runtime().block_on(async {
            for slot in &self.slots {
                // If it is held, somebody was just opening it. They have been told to stop.
                if let Ok(Some(connection)) = tokio::time::timeout(Duration::from_secs(1), slot.lock()).await.map(|mut s| s.connection.take()) {
                    connection.close().await;
                }
            }
        });
    }
}
