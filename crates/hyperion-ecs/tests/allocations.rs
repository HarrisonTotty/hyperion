//! The store's allocations in steady state (G02 Design note 18; R4.5, R4.8): no block allocated over
//! 640 ticks of steady churn after 2 s of warm-up, which `buffer_bytes`' plateau cannot see of a
//! buffer allocated and freed within a sync. The event queue's nodes, under a stated bound, join
//! with the queue (G02.T6).
//!
//! dhat's `#[global_allocator]` counts every block of this binary, whose one test this is. G01's K5
//! found dhat 0.3.3 building and linting natively and on `wasm32-wasip1` but panicking on wasm at its
//! first profiled allocation, so the file and its dev-dependency are native alone (note 18).
#![cfg(not(target_family = "wasm"))]

use std::collections::VecDeque;
use std::marker::PhantomData;

use hyperion_ecs::{Id, Init, Tick};

#[global_allocator]
static ALLOC: dhat::Alloc = dhat::Alloc;

/// A body's heat, mK.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Heat(pub i64);

hyperion_ecs::canonical! { Heat(mk) }

hyperion_ecs::columns! {
    /// The churn's one group.
    pub struct Hulls {
        batch HullsBatch;
        snapshot HullsSnapshot;
        columns { heat: Heat }
    }
}

/// A ship.
enum Ship {}
/// A drone.
enum Drone {}

hyperion_ecs::world! {
    /// The churn's world.
    pub struct World;
    /// Its commands.
    commands Commands;
    /// Its snapshot.
    snapshot WorldSnapshot;
    kinds { Ship = 1, Drone = 2 }
    groups { hulls: Hulls }
}

/// A new body of kind `K` with its heat.
struct BodyInit<K>(i64, PhantomData<K>);

impl<K: hyperion_ecs::Kind> Init<Commands> for BodyInit<K> {
    type Kind = K;

    fn queue(self, id: Id<K>, commands: &mut Commands) {
        commands.hulls().heat.insert(id, Heat(self.0));
    }
}

/// One tick of the churn, as the store's plateau test runs it: eight drones spawned, the oldest
/// beyond 256 despawned, six apart every 16th tick (more than four runs, by `extract_if`), and the
/// ship's heat out and back in, a middle insert through the tail every other tick.
fn churn(world: &mut World, ship: Id<Ship>, drones: &mut VecDeque<Id<Drone>>, tick: u64) {
    world.begin_tick(Tick::new(tick));
    let commands = &mut world.commands;
    for heat in 0..8 {
        drones.push_back(commands.spawn(BodyInit(heat, PhantomData)));
    }
    while drones.len() > 256 {
        commands.despawn(drones.pop_front().expect("over 256 drones"));
    }
    if tick.is_multiple_of(16) && drones.len() > 200 {
        for i in [200, 160, 120, 80, 40, 20] {
            commands.despawn(drones.remove(i).expect("256 drones"));
        }
    }
    if tick.is_multiple_of(2) {
        commands.hulls().heat.remove(ship);
    } else {
        commands.hulls().heat.insert(ship, Heat(300));
    }
    world.sync();
}

#[test]
fn steady_churn_allocates_only_queue_nodes() {
    let mut world = World::new();
    world.begin_tick(Tick::new(1));
    let ship = world.commands.spawn(BodyInit(300, PhantomData));
    let mut drones = VecDeque::with_capacity(512);
    for tick in 2..2 + 128 {
        churn(&mut world, ship, &mut drones, tick);
    }
    let _profiler = dhat::Profiler::builder().testing().build();
    let before = dhat::HeapStats::get();
    for tick in 2 + 128..2 + 128 + 640 {
        churn(&mut world, ship, &mut drones, tick);
    }
    let after = dhat::HeapStats::get();
    assert_eq!(
        after.total_blocks, before.total_blocks,
        "no block is allocated in steady churn: {before:?} then {after:?}"
    );
    // dhat counts: a block allocated here shows, so the equality above is no vacuous one.
    let block: Vec<u64> = std::hint::black_box(Vec::with_capacity(8));
    assert!(dhat::HeapStats::get().total_blocks > after.total_blocks);
    drop(block);
    assert_eq!(world.check(), Ok(()));
    assert!(world.entities.len() > 200, "the churn ran");
}
