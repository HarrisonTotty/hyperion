//! The world: a session's one concrete type, declared by `world!` over its kinds and its groups of
//! columns, and the frame's own group, [`Core`] (plan G03, Design notes 5 and 12).
//!
//! Every system, command and event names [`World`] itself; nothing in play is generic over it. A
//! plan that adds to the game declares its group in a file of its own and adds two lines here: its
//! kind, at the next number from 1, for ever, and its group (Design note 19). A group added moves
//! the world's walk, and so every hash.

use hyperion_sim::time::UniverseTime;

use crate::fixtures::{TestColumns, TestPiece, TestUnit};
use crate::tick::time_words;

/// The time an entity's stepped state is held at: the entity advances at points of the lattice's
/// grid G, [`GRID_G`](crate::GRID_G), and is held between them.
///
/// An entity with this component is stepped, and one without it is not. A spawner that steps its
/// entity inserts the time of its spawn, so the first step, at the point `p`, covers `p` less that
/// time; a system reads the span from here, for each entity, and never takes it to be G's (plan
/// G03, Design note 5).
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct HeldAt(pub UniverseTime);

const _: () = assert!(size_of::<HeldAt>() == 16);

hyperion_ecs::canonical! { HeldAt(t => time_words(*t)) }

hyperion_ecs::columns! {
    /// The frame's own group, attached to no kind: what the tick itself keeps for an entity.
    pub struct Core {
        batch CoreBatch;
        snapshot CoreSnapshot;
        columns {
            /// Each stepped entity's held time, written by its spawner and by the tick alone.
            held_at: HeldAt,
        }
    }
}

hyperion_ecs::world! {
    /// A session's world: its live entities, the frame's own group and each plan's.
    ///
    /// No kind of play's exists yet, so its kinds are the test's, numbered from the block ruling
    /// R3.23 reserves, `0xF000`; play's take 1 up. A kind's number is saved, so it is for ever.
    pub struct World;
    /// The world's queued changes: a spawn, a despawn, a row put in or taken out.
    ///
    /// Each is applied at the next sync, a point of game time, never at once.
    commands Commands;
    snapshot WorldSnapshot;
    kinds { TestUnit = 0xF000, TestPiece = 0xF001 }
    groups {
        /// The frame's own columns.
        core: Core,
        /// The test kinds' columns.
        test: TestColumns for [TestUnit, TestPiece],
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use hyperion_ecs::{Canonical, Canonicaliser, StateHash};

    use super::*;
    use crate::Tick;
    use crate::fixtures::{TestLevel, TestPieceInit, TestUnitInit};

    /// Runs tick `n` of a bare world with no game around it: what `queue` queues, then a sync.
    #[expect(
        clippy::disallowed_methods,
        reason = "a bare world, with no game and so no events to cancel after its sync"
    )]
    pub(crate) fn tick<R>(world: &mut World, n: u64, queue: impl FnOnce(&mut World) -> R) -> R {
        world.begin_tick(Tick::new(n));
        let queued = queue(world);
        world.sync();
        queued
    }

    fn hash(world: &World) -> StateHash {
        let mut c = Canonicaliser::new();
        world.canon(&mut c);
        c.finish()
    }

    /// A stepped unit of slope 3 and one piece of slope 5, at tick 1.
    fn unit_and_piece() -> World {
        let mut world = World::new();
        tick(&mut world, 1, |w| {
            let unit = w.commands.spawn(TestUnitInit { slope: 3 });
            w.commands
                .core()
                .held_at
                .insert(unit, HeldAt(UniverseTime::EPOCH));
            w.commands.spawn(TestPieceInit {
                piece_of: unit,
                slope: 5,
            });
        });
        world
    }

    #[test]
    fn the_world_hashes_by_its_columns() {
        let world = unit_and_piece();
        let names: Vec<_> = world.column_hashes().map(|(name, _)| name).collect();
        assert_eq!(
            names,
            [
                "entities",
                "Core.held_at",
                "TestColumns.level",
                "TestColumns.slope",
                "TestColumns.beats",
                "TestColumns.piece_of",
            ],
            "the walk's order, which is the hash's"
        );
        assert_eq!(hash(&world), hash(&unit_and_piece()), "the same spawns");

        // One level changed moves its own column's subhash and the world's hash, and no other's.
        let mut changed = unit_and_piece();
        let (_, mut level) = changed.test.level.iter_mut().next().unwrap();
        *level = TestLevel(-0.0);
        let moved: Vec<_> = world
            .column_hashes()
            .zip(changed.column_hashes())
            .filter(|(before, after)| before != after)
            .map(|(before, _)| before.0)
            .collect();
        assert_eq!(moved, ["TestColumns.level"], "−0.0 is not 0.0 to the hash");
        assert_ne!(hash(&world), hash(&changed));
    }

    #[test]
    fn a_held_time_hashes_as_seconds_then_nanoseconds() {
        let t = UniverseTime::new(-3, 250_000_000).unwrap();
        let words = |value: &dyn Canonical| {
            let mut c = Canonicaliser::new();
            value.canon(&mut c);
            c.finish()
        };
        assert_eq!(words(&HeldAt(t)), words(&(-3_i64, 250_000_000_u32)));
    }
}
