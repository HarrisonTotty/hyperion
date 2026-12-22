//! Events: what the session's queue holds, each at its exact time of play (plan G03, Design notes
//! 4, 10 and 13).
//!
//! An event runs at its own time and never at a tick's end, in the order of its time and then of its
//! sequence number, so where ticks cut time changes nothing. A later plan adds a [`GameEvent`]
//! variant and its arm in the dispatch.

use hyperion_ecs::DueEvent;
use hyperion_sim::time::UniverseTime;

use crate::fixtures::TestEvent;
use crate::game::TickContext;
use crate::tick::time_words;
use crate::world::World;

/// A time as the event queue's key: ordered as time is, and hashed as whole seconds then
/// nanoseconds.
///
/// It is a type of the game's because the store asks a key for its canonical words, and
/// [`UniverseTime`] is the sim's, which knows nothing of the store.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct EventTime(UniverseTime);

hyperion_ecs::canonical! { EventTime(t => time_words(*t)) }

impl EventTime {
    /// The key of the time `t`.
    #[must_use]
    pub const fn new(t: UniverseTime) -> Self {
        EventTime(t)
    }

    /// The time.
    #[must_use]
    pub const fn get(self) -> UniverseTime {
        self.0
    }
}

/// An event of play: what the queue holds and its handler is given.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub enum GameEvent {
    /// A test's event, which no play schedules.
    Test(TestEvent),
}

hyperion_ecs::canonical! {
    enum GameEvent {
        Test(event) = 0,
    }
}

/// Runs a due event's handler, at its exact time, which is `cx`'s present.
///
/// An event whose owner was despawned while it waited never comes here: the sync that took the
/// owner cancelled it. An entity the event names without being owned by it may be dead, and is
/// looked for.
pub(crate) fn dispatch(
    world: &mut World,
    cx: &mut TickContext<'_>,
    due: DueEvent<EventTime, GameEvent>,
) {
    match due.event {
        GameEvent::Test(event) => event.handle(world, cx),
    }
}

#[cfg(test)]
mod tests {
    use hyperion_ecs::{Canonical, Canonicaliser};

    use super::*;

    #[test]
    fn an_event_s_time_hashes_as_seconds_then_nanoseconds() {
        let words = |value: &dyn Canonical| {
            let mut c = Canonicaliser::new();
            value.canon(&mut c);
            c.finish()
        };
        let t = UniverseTime::new(-3, 250_000_000).unwrap();
        assert_eq!(words(&EventTime::new(t)), words(&(-3_i64, 250_000_000_u32)));
    }
}
