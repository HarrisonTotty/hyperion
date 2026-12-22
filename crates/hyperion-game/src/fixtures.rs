//! The test kinds, their components, and the commands and events that act on them: what the world
//! and the tick are proven on (plan G03, Design notes 12, 13 and 16).
//!
//! They are always compiled, since no kind, column or variant of a saved, hashed or logged type is
//! ever behind a `cfg` or a feature (ruling R3.23), and inert in play: a [`TestCommand`] is the
//! server's alone, and nothing but one makes a test entity or schedules a [`TestEvent`]. A
//! [`TestUnit`] owns [`TestPiece`]s through a relation, and [`TestColumns`] holds one component for
//! each way state changes: [`TestLevel`] is stepped on the lattice, [`TestBeats`] changes at events
//! alone, [`TestSlope`] is set at spawn, and a [`TestPieceOf`]'s target takes its sources with it.
//! The names say nothing of the game on purpose.

use std::num::NonZeroU64;

use hyperion_ecs::{Attach, Entities, EntityId, Id, Init, Kind, OnTargetDespawn, Relation};
use hyperion_sim::time::UniverseTime;

use crate::event::GameEvent;
use crate::game::TickContext;
use crate::tick::{TimeRate, nanos_span, time_words};
use crate::world::{Commands, HeldAt, World};

/// The kind of a unit, which may own [`TestPiece`]s: number `0xF000`.
#[derive(Debug)]
pub enum TestUnit {}

/// The kind of a piece of a [`TestUnit`]: number `0xF001`.
#[derive(Debug)]
pub enum TestPiece {}

/// A dimensionless quantity a test system steps, 0 at spawn: nothing physical is meant.
///
/// It is an `f64`, so that the order of arithmetic and the hashing of floats are proven on both
/// targets.
#[derive(Clone, Copy, Debug, PartialEq, PartialOrd)]
pub struct TestLevel(pub f64);

/// The change of a [`TestLevel`] in one second of game time, chosen by the spawner.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct TestSlope(pub i32);

/// The beats counted for a unit: changed at events alone, never by a step.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct TestBeats {
    /// How many there have been.
    pub count: u64,
    /// The last one's exact time; before the first, the time of the spawn.
    pub last: UniverseTime,
}

/// The unit a piece belongs to; the unit's despawn despawns the piece.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct TestPieceOf(pub Id<TestUnit>);

const _: () = assert!(size_of::<TestLevel>() == 8);
const _: () = assert!(size_of::<TestSlope>() == 4);
const _: () = assert!(size_of::<TestBeats>() == 24);
const _: () = assert!(size_of::<TestPieceOf>() == 8);

hyperion_ecs::canonical! { TestLevel(level) }
hyperion_ecs::canonical! { TestSlope(slope) }
hyperion_ecs::canonical! { TestBeats { count, last => time_words(*last) } }
hyperion_ecs::canonical! { TestPieceOf(unit) }

impl Relation for TestPieceOf {
    type Target = TestUnit;
    const ON_TARGET_DESPAWN: OnTargetDespawn = OnTargetDespawn::Cascade;

    fn target(self) -> Id<TestUnit> {
        self.0
    }
}

hyperion_ecs::columns! {
    /// The test kinds' columns, one for each way state changes.
    pub struct TestColumns {
        batch TestColumnsBatch;
        snapshot TestColumnsSnapshot;
        columns {
            /// Each entity's level, stepped.
            level: TestLevel,
            /// Each entity's slope, set at spawn.
            slope: TestSlope,
            /// The beats of each unit that has them.
            beats: TestBeats,
        }
        relations {
            /// Each piece's unit.
            piece_of: TestPieceOf,
        }
    }
}

/// Every test kind starts at level 0, by its group and never by an [`Init`] (O1).
impl<K: Kind> Attach<K> for TestColumns {
    fn attach(batch: &mut TestColumnsBatch, id: Id<K>) {
        batch.level.insert(id, TestLevel(0.0));
    }
}

/// What a spawner chooses for a [`TestUnit`].
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub struct TestUnitInit {
    /// The change of its level in one second of game time.
    pub slope: i32,
}

impl Init<Commands> for TestUnitInit {
    type Kind = TestUnit;

    fn queue(self, id: Id<TestUnit>, commands: &mut Commands) {
        let TestUnitInit { slope } = self;
        commands.test().slope.insert(id, TestSlope(slope));
    }
}

/// What a spawner chooses for a [`TestPiece`].
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub struct TestPieceInit {
    /// The unit it belongs to.
    pub piece_of: Id<TestUnit>,
    /// The change of its level in one second of game time.
    pub slope: i32,
}

impl Init<Commands> for TestPieceInit {
    type Kind = TestPiece;

    fn queue(self, id: Id<TestPiece>, commands: &mut Commands) {
        let TestPieceInit { piece_of, slope } = self;
        let test = commands.test();
        test.slope.insert(id, TestSlope(slope));
        test.piece_of.insert(id, TestPieceOf(piece_of));
    }
}

/// What to spawn as a unit: the unit, whether it is stepped, its pieces and its beat.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub struct TestUnitSpec {
    /// The slope of the unit and of each piece: the change of a level in one second of game time.
    pub slope: i32,
    /// Whether the unit and its pieces are stepped at points of G, or held as they are.
    pub stepped: bool,
    /// How many pieces the unit has.
    pub pieces: u32,
    /// The game time from one beat to the next, ns; `None` for a unit without beats.
    pub beat: Option<NonZeroU64>,
}

hyperion_ecs::canonical! { TestUnitSpec { slope, stepped, pieces, beat } }

/// Spawns a unit with all that `spec` asks: its pieces, each with its slope and stepped as it is,
/// and its first beat, one interval from now.
///
/// It is the one way to spawn a unit whole, for a command, a handler or a system. A stepped unit and
/// its pieces are held at the present instant, so their first step is from the spawn; the unit owns
/// its beat, so its despawn ends it.
pub fn spawn_test_unit(
    commands: &mut Commands,
    cx: &mut TickContext<'_>,
    spec: TestUnitSpec,
) -> Id<TestUnit> {
    let TestUnitSpec {
        slope,
        stepped,
        pieces,
        beat,
    } = spec;
    let unit = commands.spawn(TestUnitInit { slope });
    if stepped {
        commands.core().held_at.insert(unit, HeldAt(cx.now()));
    }
    let piece = TestPieceInit {
        piece_of: unit,
        slope,
    };
    for _ in 0..pieces {
        spawn_test_piece(commands, cx, piece, stepped);
    }
    if let Some(every) = beat {
        let beats = TestBeats {
            count: 0,
            last: cx.now(),
        };
        commands.test().beats.insert(unit, beats);
        schedule_beat(cx, unit, every);
    }
    unit
}

/// Spawns a piece, held at the present instant if it is stepped.
fn spawn_test_piece(
    commands: &mut Commands,
    cx: &TickContext<'_>,
    piece: TestPieceInit,
    stepped: bool,
) {
    let piece = commands.spawn(piece);
    if stepped {
        commands.core().held_at.insert(piece, HeldAt(cx.now()));
    }
}

/// Schedules `unit`'s next beat, `every` ns from now, owned by the unit.
fn schedule_beat(cx: &mut TickContext<'_>, unit: Id<TestUnit>, every: NonZeroU64) {
    let beat = GameEvent::Test(TestEvent::Beat { unit, every });
    cx.schedule(nanos_after(cx.now(), every.get()), Some(unit.raw()), beat);
}

/// The time `nanos` nanoseconds after `t`, a time in the clock window; it may lie past the window,
/// where play never comes.
#[must_use]
fn nanos_after(t: UniverseTime, nanos: u64) -> UniverseTime {
    t.checked_add(nanos_span(nanos))
        .expect("the window's end and 584 years, a u64 of nanoseconds, are far inside an i64")
}

/// A command of the tests, taken from [`Origin::Server`](crate::Origin::Server) alone.
///
/// Its fields are integers and IDs, so none carries a NaN.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub enum TestCommand {
    /// Spawns a unit with its pieces.
    SpawnUnit(TestUnitSpec),
    /// Adds a piece to a live unit, sloped and stepped as the unit is.
    AddPiece {
        /// The unit, refused if it is not a live [`TestUnit`].
        unit: EntityId,
    },
    /// Despawns a live entity, a unit's pieces with it.
    Despawn(EntityId),
    /// Schedules an event.
    Schedule {
        /// The game time from the tick's start to the event, ns; at 0 the event runs in this tick
        /// before anything after its start.
        after_ns: u64,
        /// The live entity whose despawn cancels the event, if one owns it.
        owner: Option<EntityId>,
        /// The event.
        ///
        /// An entity it names is looked for when it runs, and may be born or die before then.
        event: TestEvent,
    },
}

hyperion_ecs::canonical! {
    enum TestCommand {
        SpawnUnit(spec) = 0,
        AddPiece { unit } = 1,
        Despawn(id) = 2,
        Schedule { after_ns, owner, event } = 3,
    }
}

impl TestCommand {
    /// Applies the command, found valid at this tick's start, to the world: every change it makes
    /// is queued for the sync after the tick's commands.
    pub(crate) fn apply(&self, world: &mut World, cx: &mut TickContext<'_>) {
        match self {
            TestCommand::SpawnUnit(spec) => {
                spawn_test_unit(&mut world.commands, cx, *spec);
            }
            TestCommand::AddPiece { unit } => {
                let unit = Id::<TestUnit>::check(*unit, &world.entities)
                    .expect("the command was found to name a live unit, and no sync has run since");
                let slope = world
                    .test
                    .slope
                    .get(unit)
                    .expect("a unit's Init gives it a slope, which nothing takes from it");
                let piece = TestPieceInit {
                    piece_of: unit,
                    slope: slope.0,
                };
                let stepped = world.core.held_at.contains(unit);
                spawn_test_piece(&mut world.commands, cx, piece, stepped);
            }
            TestCommand::Despawn(id) => world.commands.despawn(*id),
            TestCommand::Schedule {
                after_ns,
                owner,
                event,
            } => {
                let at = nanos_after(cx.now(), *after_ns);
                cx.schedule(at, *owner, GameEvent::Test(event.clone()));
            }
        }
    }

    /// Whether every entity the command acts on is live and of the kind it asks for: an event's own
    /// is not asked for until it runs.
    #[must_use]
    pub(crate) fn names_live(&self, entities: &Entities) -> bool {
        match self {
            TestCommand::SpawnUnit(_) => true,
            TestCommand::AddPiece { unit } => Id::<TestUnit>::check(*unit, entities).is_some(),
            TestCommand::Despawn(id) => entities.is_live(*id),
            TestCommand::Schedule {
                after_ns: _,
                owner,
                event: _,
            } => owner.is_none_or(|owner| entities.is_live(owner)),
        }
    }
}

/// An event of the tests, at its exact time.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub enum TestEvent {
    /// Spawns a unit with its pieces, in the middle of a tick.
    SpawnUnit(TestUnitSpec),
    /// Despawns an entity, if it still lives.
    Despawn(EntityId),
    /// Drops the clock's rate to at most this one, which ends the tick at the event if the rate was
    /// higher.
    DropRate(TimeRate),
    /// Counts a beat of a unit and schedules its next, which the unit owns, so its despawn ends the
    /// beat.
    ///
    /// A unit spawned without a beat has none to count: nothing happens, and none follows.
    Beat {
        /// The unit.
        unit: Id<TestUnit>,
        /// The game time to the next beat, ns.
        every: NonZeroU64,
    },
    /// Schedules another event, which no one owns, for its own instant.
    AtOnce(Box<TestEvent>),
}

hyperion_ecs::canonical! {
    enum TestEvent {
        SpawnUnit(spec) = 0,
        Despawn(id) = 1,
        DropRate(to) = 2,
        Beat { unit, every } = 3,
        AtOnce(event => **event) = 4,
    }
}

impl TestEvent {
    /// Handles the event at its time, `cx`'s present: every structural change it makes is queued
    /// for the sync after it.
    pub(crate) fn handle(self, world: &mut World, cx: &mut TickContext<'_>) {
        match self {
            TestEvent::SpawnUnit(spec) => {
                spawn_test_unit(&mut world.commands, cx, spec);
            }
            TestEvent::Despawn(id) => world.commands.despawn(id),
            TestEvent::DropRate(to) => cx.drop_rate(to),
            TestEvent::Beat { unit, every } => {
                if let Some(mut beats) = world.test.beats.get_mut(unit) {
                    beats.count += 1;
                    beats.last = cx.now();
                    schedule_beat(cx, unit, every);
                }
            }
            TestEvent::AtOnce(event) => {
                cx.schedule(cx.now(), None, GameEvent::Test(*event));
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use hyperion_base::Seed;
    use hyperion_ecs::{Canonical, Canonicaliser};

    use super::*;
    use crate::world::tests::tick;
    use crate::{Command, EventTime, Game, GameStart, Origin, Stamper};

    /// A unit of slope 7 with two pieces of slope 1, spawned at tick 1, in ID order.
    fn unit_with_pieces(world: &mut World) -> (Id<TestUnit>, [Id<TestPiece>; 2]) {
        tick(world, 1, |w| {
            let unit = w.commands.spawn(TestUnitInit { slope: 7 });
            let piece = TestPieceInit {
                piece_of: unit,
                slope: 1,
            };
            (unit, [w.commands.spawn(piece), w.commands.spawn(piece)])
        })
    }

    #[test]
    fn the_test_kinds_keep_their_numbers() {
        assert_eq!((TestUnit::ID.get(), TestUnit::NAME), (0xF000, "TestUnit"));
        assert_eq!(
            (TestPiece::ID.get(), TestPiece::NAME),
            (0xF001, "TestPiece")
        );
    }

    #[test]
    fn an_event_scheduled_at_once_hashes_as_4_then_the_event() {
        let words = |value: &dyn Canonical| {
            let mut c = Canonicaliser::new();
            value.canon(&mut c);
            c.finish()
        };
        let drop = TestEvent::DropRate(TimeRate::PAUSED);
        assert_eq!(
            words(&TestEvent::AtOnce(Box::new(drop.clone()))),
            words(&(4_u64, drop))
        );
    }

    #[test]
    fn a_spawned_unit_holds_its_columns_from_the_next_sync() {
        let mut world = World::new();
        let unit = tick(&mut world, 1, |w| {
            let unit = w.commands.spawn(TestUnitInit { slope: 7 });
            assert!(!w.entities.is_live(unit), "nothing before the sync");
            assert_eq!(w.test.level.get(unit), None);
            unit
        });
        assert_eq!(world.entities.kind_of(unit), Some(TestUnit::ID));
        let level = world.test.level.get(unit).unwrap().0;
        assert!(
            level.total_cmp(&0.0).is_eq(),
            "the level its group attached: {level:?}"
        );
        assert_eq!(world.test.slope.get(unit), Some(&TestSlope(7)));
        assert_eq!(world.test.beats.get(unit), None, "no beat was asked for");
        assert_eq!(world.core.held_at.get(unit), None, "nor any step");
        world.check().unwrap();
    }

    #[test]
    fn a_unit_s_despawn_takes_its_pieces() {
        let mut world = World::new();
        let (unit, [a, b]) = unit_with_pieces(&mut world);
        let other = tick(&mut world, 2, |w| {
            w.commands.despawn(unit);
            w.commands.spawn(TestUnitInit { slope: 0 })
        });
        #[expect(
            clippy::disallowed_methods,
            reason = "shows what the store hands the game's wrapper after a sync"
        )]
        let despawned = world.despawned();
        assert_eq!(despawned, [unit.raw(), a.raw(), b.raw()]);
        let live: Vec<_> = world.entities.iter().map(|(id, _)| id).collect();
        assert_eq!(live, [other.raw()], "the other unit is left");
        assert_eq!(world.test.level.ids(), [other.raw()]);
        assert!(world.test.piece_of.column().is_empty());
        world.check().unwrap();
    }

    #[test]
    fn pieces_are_sources_in_id_order() {
        let mut world = World::new();
        let (unit, [a, b]) = unit_with_pieces(&mut world);
        // A second unit's piece in between, then one more of the first's.
        let second = tick(&mut world, 2, |w| {
            let second = w.commands.spawn(TestUnitInit { slope: 0 });
            for piece_of in [second, unit] {
                w.commands.spawn(TestPieceInit { piece_of, slope: 0 });
            }
            second
        });
        let of = |unit| -> Vec<u64> {
            let sources = world.test.piece_of.sources_of(unit);
            sources.map(EntityId::get).collect()
        };
        assert_eq!((a.raw().get(), b.raw().get()), (2, 3));
        assert_eq!(of(unit), [2, 3, 6]);
        assert_eq!(of(second), [5]);
    }

    /// A paused game at 2.5 s that has taken each of `ticks`' commands in turn, all applied.
    fn played(ticks: Vec<TestCommand>) -> Game {
        let mut game = Game::new(GameStart {
            session_seed: Seed::new(7),
            now: UniverseTime::new(2, 500_000_000).unwrap(),
            rate: TimeRate::PAUSED,
        })
        .unwrap();
        let mut stamper = Stamper::new();
        for command in ticks {
            let next = game.tick().next();
            let command = stamper.stamp(next, Origin::Server, Command::Test(command));
            let outcome = game.begin_tick(vec![command])[0].outcome;
            assert_eq!(outcome, crate::CommandOutcome::Applied);
            game.finish_tick();
        }
        game.world().check().unwrap();
        game
    }

    #[test]
    fn a_unit_is_spawned_with_its_pieces_held_time_and_first_beat() {
        let every = NonZeroU64::new(1_600_000_000).unwrap();
        let game = played(vec![TestCommand::SpawnUnit(TestUnitSpec {
            slope: -4,
            stepped: true,
            pieces: 2,
            beat: Some(every),
        })]);
        let world = game.world();
        let ids: Vec<u64> = world.entities.iter().map(|(id, _)| id.get()).collect();
        assert_eq!(ids, [1, 2, 3], "the unit, then its pieces");
        let unit = Id::<TestUnit>::check(EntityId::new(1).unwrap(), &world.entities).unwrap();
        assert_eq!(world.test.piece_of.sources_of(unit).count(), 2);
        assert_eq!(world.test.slope.values(), [TestSlope(-4); 3]);
        assert_eq!(world.core.held_at.values(), [HeldAt(game.now()); 3]);
        let none = TestBeats {
            count: 0,
            last: game.now(),
        };
        assert_eq!(
            world.test.beats.iter().collect::<Vec<_>>(),
            [(unit.raw(), &none)]
        );
        let events: Vec<_> = game.events().iter().collect();
        let [(handle, owner, event)] = events[..] else {
            panic!("one beat is to come: {events:?}");
        };
        let at = UniverseTime::new(4, 100_000_000).unwrap();
        assert_eq!((handle.at(), owner), (EventTime::new(at), Some(unit.raw())));
        assert_eq!(event, &GameEvent::Test(TestEvent::Beat { unit, every }));
    }

    #[test]
    fn a_piece_added_is_sloped_and_stepped_as_its_unit() {
        for stepped in [false, true] {
            let game = played(vec![
                TestCommand::SpawnUnit(TestUnitSpec {
                    slope: 9,
                    stepped,
                    pieces: 0,
                    beat: None,
                }),
                TestCommand::AddPiece {
                    unit: EntityId::new(1).unwrap(),
                },
            ]);
            let world = game.world();
            assert_eq!(world.test.slope.values(), [TestSlope(9); 2]);
            assert_eq!(world.core.held_at.len(), if stepped { 2 } else { 0 });
            assert_eq!(world.test.beats.len(), 0);
        }
    }
}
