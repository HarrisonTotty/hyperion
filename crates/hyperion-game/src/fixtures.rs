//! The test kinds and their components: what the world and the tick are proven on (plan G03,
//! Design notes 12 and 16).
//!
//! They are always compiled, since a kind, a group or a column of a saved or hashed type is never
//! behind a `cfg` or a feature (ruling R3.23), and inert in play: nothing but a test makes one. A
//! [`TestUnit`] owns [`TestPiece`]s through a relation, and [`TestColumns`] holds one component for
//! each way state changes: [`TestLevel`] is stepped on the lattice, [`TestBeats`] changes at events
//! alone, [`TestSlope`] is set at spawn, and a [`TestPieceOf`]'s target takes its sources with it.
//! The names say nothing of the game on purpose.

use hyperion_ecs::{Attach, Id, Init, Kind, OnTargetDespawn, Relation};
use hyperion_sim::time::UniverseTime;

use crate::tick::time_words;
use crate::world::Commands;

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

#[cfg(test)]
mod tests {
    use hyperion_ecs::EntityId;

    use super::*;
    use crate::World;
    use crate::world::tests::tick;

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
    fn a_spawned_unit_holds_its_columns_from_the_next_sync() {
        let mut world = World::new();
        let unit = tick(&mut world, 1, |w| {
            let unit = w.commands.spawn(TestUnitInit { slope: 7 });
            assert!(!w.entities.is_live(unit), "nothing before the sync");
            assert_eq!(w.test.level.get(unit), None);
            unit
        });
        assert_eq!(world.entities.kind_of(unit), Some(TestUnit::ID));
        assert_eq!(
            world.test.level.get(unit),
            Some(&TestLevel(0.0)),
            "the level its group attached"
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
        assert_eq!(world.despawned(), [unit.raw(), a.raw(), b.raw()]);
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
}
