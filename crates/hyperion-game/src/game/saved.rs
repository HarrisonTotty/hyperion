//! A game's state in memory: copied as plain data between ticks, and played on from later (plan
//! G03, Design note 20).
//!
//! A snapshot holds what the state hash walks and nothing derived from it: no change stamp, removal
//! log or index. A restore rebuilds those, so a restored game hashes and plays on as its original
//! does. [`Game::snapshot`] and [`Game::restore`] name every field of [`Game`], with no `..`, so a
//! field added later does not compile until it is saved here or passed over by name.

use std::error::Error;
use std::fmt;

use hyperion_base::Seed;
use hyperion_ecs::{EventQueue, EventQueueSnapshot, RestoreError};
use hyperion_sim::time::UniverseTime;

use super::Game;
use crate::event::{EventTime, GameEvent};
use crate::schedule::Schedule;
use crate::tick::{Tick, TimeRate};
use crate::world::{World, WorldSnapshot};

/// A [`Game`]'s whole state between two ticks, as plain data: [`Game::snapshot`] takes it, and
/// [`Game::restore`] gives the game back.
///
/// `==` compares floats as floats, so it takes −0.0 for 0.0, which [`Game::state_hash`] tells apart.
#[derive(Clone, Debug, PartialEq)]
pub struct GameSnapshot {
    tick: Tick,
    now: UniverseTime,
    rate: TimeRate,
    session_seed: Seed,
    world: WorldSnapshot,
    events: EventQueueSnapshot<EventTime, GameEvent>,
}

#[cfg(test)]
impl GameSnapshot {
    /// The world saved, for a test to change.
    pub(crate) fn world_mut(&mut self) -> &mut WorldSnapshot {
        &mut self.world
    }
}

/// Why a snapshot does not restore: the part of it that breaks an invariant of the store, whose own
/// error is the source.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub enum RestoreGameError {
    /// The world: its entities or one of its columns.
    World(RestoreError),
    /// The event queue, which is checked against the world's ID counter.
    Events(RestoreError),
}

impl fmt::Display for RestoreGameError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(match self {
            RestoreGameError::World(_) => "the snapshot's world breaks an invariant of the store",
            RestoreGameError::Events(_) => {
                "the snapshot's event queue breaks an invariant of the store"
            }
        })
    }
}

impl Error for RestoreGameError {
    fn source(&self) -> Option<&(dyn Error + 'static)> {
        match self {
            RestoreGameError::World(why) | RestoreGameError::Events(why) => Some(why),
        }
    }
}

impl Game {
    /// Copies the game's whole state, between two ticks.
    ///
    /// # Panics
    ///
    /// Inside a tick, from [`begin_tick`](Game::begin_tick) to [`finish_tick`](Game::finish_tick):
    /// a snapshot does not hold the span still to be played.
    #[must_use]
    pub fn snapshot(&self) -> GameSnapshot {
        let Game {
            tick,
            now,
            rate,
            session_seed,
            world,
            events,
            schedule: _,
            begun,
        } = self;
        assert!(
            begun.is_none(),
            "a snapshot in the middle of {tick:?}: finish_tick comes first"
        );
        GameSnapshot {
            tick: *tick,
            now: *now,
            rate: *rate,
            session_seed: *session_seed,
            world: world.snapshot(),
            events: events.snapshot(),
        }
    }

    /// The game a snapshot was taken of, ready for its next tick.
    ///
    /// Given the same commands it plays on as the original does, bit for bit: its next entity and
    /// its next event take the numbers the original's would. Every row of its world counts as
    /// changed at the snapshot's tick. The commands' numbers are their caller's: whoever stamps them
    /// saves [`Stamper::next`](crate::Stamper::next) beside the snapshot and resumes at it. The
    /// schedule is no state and is not in the snapshot: a restored game has play's, so a test puts
    /// its own back.
    ///
    /// # Errors
    ///
    /// [`RestoreGameError::World`] or [`RestoreGameError::Events`] if that part breaks an invariant
    /// of the store, the world being checked first. A snapshot as [`Game::snapshot`] took it breaks
    /// none.
    pub fn restore(snapshot: GameSnapshot) -> Result<Self, RestoreGameError> {
        let GameSnapshot {
            tick,
            now,
            rate,
            session_seed,
            world,
            events,
        } = snapshot;
        // The world first: an event's owner is checked against the counter the world resumes.
        let world = World::restore(world, tick).map_err(RestoreGameError::World)?;
        let events = EventQueue::restore(events, world.commands.allocator())
            .map_err(RestoreGameError::Events)?;
        Ok(Game {
            tick,
            now,
            rate,
            session_seed,
            world,
            events,
            schedule: Schedule::standard(),
            begun: None,
        })
    }
}

#[cfg(test)]
mod tests {
    use std::num::NonZeroU64;

    use hyperion_ecs::{Column, EntityId, Invariant};

    use super::*;
    use crate::command::{Command, CommandOutcome, Origin, Stamped, Stamper};
    use crate::fixtures::{TestCommand, TestEvent, TestLevel, TestUnitSpec};
    use crate::game::GameStart;
    use crate::log::{HASH_INTERVAL, TickRecord};

    /// An hour, ns: no event of these tests comes due while they play.
    const HOUR: u64 = 3_600_000_000_000;

    /// A stepped unit with two pieces and a beat each hour.
    const UNIT: TestUnitSpec = TestUnitSpec {
        slope: 3,
        stepped: true,
        pieces: 2,
        beat: NonZeroU64::new(HOUR),
    };

    fn id(raw: u64) -> EntityId {
        EntityId::new(raw).unwrap()
    }

    fn rate(rate: u32) -> TimeRate {
        TimeRate::new(rate).unwrap()
    }

    /// The server's `commands`, stamped for the tick `game` plays next.
    fn stamped(game: &Game, stamper: &mut Stamper, commands: Vec<Command>) -> Vec<Stamped> {
        let next = game.tick().next();
        commands
            .into_iter()
            .map(|command| stamper.stamp(next, Origin::Server, command))
            .collect()
    }

    /// Plays one tick on `commands`, every one of them applied.
    fn play(game: &mut Game, commands: Vec<Stamped>) -> TickRecord {
        game.begin_tick(commands);
        let record = game.finish_tick();
        for applied in &record.applied {
            assert_eq!(applied.outcome, CommandOutcome::Applied, "{applied:?}");
        }
        record
    }

    /// A game at tick 3, and its stamper.
    ///
    /// Live are a unit, 1, its pieces, 2 and 3, the unit's beat, `seq` 0, and an event with no
    /// owner, `seq` 1. The last ID and the last `seq` handed out, 4 and 2, were another unit's and
    /// its beat's, both gone. The rate is not the start's, no level is the +0.0 a spawn attaches,
    /// and no row was written in the last tick.
    fn played() -> (Game, Stamper) {
        let mut game = Game::new(GameStart {
            session_seed: Seed::new(7),
            now: UniverseTime::new(-5, 250_000_000).unwrap(),
            rate: rate(1),
        })
        .unwrap();
        let mut stamper = Stamper::new();
        let spawn = |pieces| Command::Test(TestCommand::SpawnUnit(TestUnitSpec { pieces, ..UNIT }));
        let unowned = Command::Test(TestCommand::Schedule {
            after_ns: 3 * HOUR,
            owner: None,
            event: TestEvent::DropRate(TimeRate::PAUSED),
        });
        let first = stamped(&game, &mut stamper, vec![spawn(2), unowned, spawn(0)]);
        play(&mut game, first);
        let levels = game.world.test.level.iter_mut();
        for ((_, mut level), to) in levels.zip([-1.5, 0.25, -0.0]) {
            *level = TestLevel(to);
        }
        let despawn = Command::Test(TestCommand::Despawn(id(4)));
        let faster = Command::SetRate { to: rate(10) };
        let second = stamped(&game, &mut stamper, vec![despawn, faster]);
        play(&mut game, second);
        play(&mut game, Vec::new());
        (game, stamper)
    }

    /// The live entities' IDs, in order.
    fn live(game: &Game) -> Vec<u64> {
        let entities = game.world().entities.iter();
        entities.map(|(id, _)| id.get()).collect()
    }

    /// Each event's `seq` and owner, in the queue's order.
    fn events(game: &Game) -> Vec<(u64, Option<EntityId>)> {
        let events = game.events().iter();
        events
            .map(|(handle, owner, _)| (handle.seq().get(), owner))
            .collect()
    }

    #[test]
    fn a_restored_game_hashes_as_its_original() {
        let (mut game, mut stamper) = played();
        let mut restored = Game::restore(game.snapshot()).unwrap();
        assert_eq!(restored.state_hash(), game.state_hash());
        // And on the same commands every tick's record agrees, a hashed one among them.
        while game.tick().get() < HASH_INTERVAL {
            let commands = match game.tick().get() {
                10 => vec![Command::Test(TestCommand::AddPiece { unit: id(1) })],
                20 => vec![Command::Test(TestCommand::Despawn(id(2)))],
                30 => vec![Command::SetRate { to: rate(100) }],
                _ => Vec::new(),
            };
            let commands = stamped(&game, &mut stamper, commands);
            let record = play(&mut restored, commands.clone());
            assert_eq!(record, play(&mut game, commands));
        }
        assert_eq!(restored.state_hash(), game.state_hash());
    }

    #[test]
    fn a_snapshot_restores_to_an_equal_snapshot() {
        let start = GameStart {
            session_seed: Seed::new(7),
            now: UniverseTime::EPOCH,
            rate: TimeRate::PAUSED,
        };
        for game in [played().0, Game::new(start).unwrap()] {
            let snapshot = game.snapshot();
            let restored = Game::restore(snapshot.clone()).unwrap();
            assert_eq!(restored.snapshot(), snapshot);
        }
    }

    #[test]
    fn a_restored_game_plays_on_with_the_next_id_and_seq() {
        let (game, stamper) = played();
        assert_eq!(live(&game), [1, 2, 3], "4 was handed out, and is gone");
        assert_eq!(events(&game), [(0, Some(id(1))), (1, None)], "so was 2");
        let restored = Game::restore(game.snapshot()).unwrap();
        for (mut game, whose) in [(game, "the original"), (restored, "the restored")] {
            let spawn = Command::Test(TestCommand::SpawnUnit(UNIT));
            let commands = stamped(&game, &mut stamper.clone(), vec![spawn]);
            play(&mut game, commands);
            assert_eq!(live(&game), [1, 2, 3, 5, 6, 7], "{whose}");
            let beat = (3, Some(id(5)));
            assert!(
                events(&game).contains(&beat),
                "{whose}: {:?}",
                events(&game)
            );
        }
    }

    #[test]
    fn an_owned_event_is_cancelled_after_a_restore() {
        let (game, mut stamper) = played();
        let mut restored = Game::restore(game.snapshot()).unwrap();
        assert_eq!(events(&restored), [(0, Some(id(1))), (1, None)]);
        let despawn = Command::Test(TestCommand::Despawn(id(1)));
        let commands = stamped(&restored, &mut stamper, vec![despawn]);
        play(&mut restored, commands);
        assert_eq!(events(&restored), [(1, None)], "the unit's beat is gone");
        assert_eq!(live(&restored), [0_u64; 0], "and its pieces with it");
    }

    /// The number of rows of `column` stamped after `since`.
    #[expect(
        clippy::disallowed_methods,
        reason = "a test of the stamps themselves, which no play reads"
    )]
    fn stamped_after<T>(column: &Column<T>, since: Tick) -> usize {
        column.changed_since(since).count()
    }

    #[test]
    fn a_restore_stamps_every_row_with_its_tick() {
        let (game, _) = played();
        assert_eq!(game.tick(), Tick::new(3));
        let rows_after = |game: &Game, since| {
            let World { core, test, .. } = game.world();
            [
                stamped_after(&core.held_at, since),
                stamped_after(&test.level, since),
                stamped_after(&test.slope, since),
                stamped_after(&test.beats, since),
                stamped_after(test.piece_of.column(), since),
            ]
        };
        assert_eq!(rows_after(&game, Tick::new(2)), [0; 5], "written before");
        let restored = Game::restore(game.snapshot()).unwrap();
        let every_row = [3, 3, 3, 1, 2];
        assert_eq!(rows_after(&restored, Tick::new(2)), every_row);
        assert_eq!(rows_after(&restored, Tick::new(3)), [0; 5], "and no later");
    }

    #[test]
    #[should_panic(expected = "a snapshot in the middle of Tick(4): finish_tick comes first")]
    fn a_snapshot_inside_a_tick_panics() {
        let (mut game, _) = played();
        game.begin_tick(Vec::new());
        let _ = game.snapshot();
    }

    #[test]
    fn a_refused_restore_names_the_part() {
        // An owner at the world's next ID, 5: the queue is held to the world's own counter.
        let mut snapshot = played().0.snapshot();
        snapshot.events.entries[0].2 = Some(id(5));
        let error = Game::restore(snapshot.clone()).unwrap_err();
        let RestoreGameError::Events(why) = &error else {
            panic!("the queue is broken: {error:?}");
        };
        assert_eq!(
            (why.invariant(), why.id()),
            (Invariant::Counter, Some(id(5)))
        );
        assert_eq!(
            error.to_string(),
            "the snapshot's event queue breaks an invariant of the store"
        );
        assert_eq!(error.source().unwrap().to_string(), why.to_string());

        // With the world broken too, it is the world's.
        snapshot.world.core.held_at.ids.swap(0, 1);
        let error = Game::restore(snapshot).unwrap_err();
        let RestoreGameError::World(why) = &error else {
            panic!("the world is broken: {error:?}");
        };
        assert_eq!(
            (why.column(), why.invariant()),
            ("Core.held_at", Invariant::Order)
        );
        assert_eq!(
            error.to_string(),
            "the snapshot's world breaks an invariant of the store"
        );
    }
}
