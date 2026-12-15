//! The store's allocations in steady state (G02 Design note 18; R4.5, R4.8): no block allocated over
//! 640 ticks of steady churn after 2 s of warm-up, which `buffer_bytes`' plateau cannot see of a
//! buffer allocated and freed within a sync; then, with the event queue (G02.T6), its B-tree nodes
//! alone, under a stated bound.
//!
//! dhat's `#[global_allocator]` counts every block of this binary, whose one test this is. G01's K5
//! found dhat 0.3.3 building and linting natively and on `wasm32-wasip1` but panicking on wasm at its
//! first profiled allocation, so the file and its dev-dependency are native alone (note 18).
#![cfg(not(target_family = "wasm"))]

use std::collections::VecDeque;
use std::marker::PhantomData;

use hyperion_ecs::{EventQueue, Id, Init, Tick};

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

/// A queue of a drone's events, by tick.
type Queue = Option<EventQueue<u64, u8>>;

/// One tick of the churn, as the store's plateau test runs it: eight drones spawned, the oldest
/// beyond 256 despawned, six apart every 16th tick (more than four runs, by `extract_if`), and the
/// ship's heat out and back in, a middle insert through the tail every other tick. With a queue,
/// each drone schedules an event 16 ticks on, which pops, and one 64 ticks on, which its despawn
/// cancels.
fn churn(
    world: &mut World,
    ship: Id<Ship>,
    drones: &mut VecDeque<Id<Drone>>,
    queue: &mut Queue,
    tick: u64,
) {
    world.begin_tick(Tick::new(tick));
    let commands = &mut world.commands;
    for heat in 0..8 {
        let drone = commands.spawn(BodyInit(heat, PhantomData));
        if let Some(queue) = queue {
            queue.schedule(tick + 16, Some(drone.raw()), 0);
            queue.schedule(tick + 64, Some(drone.raw()), 1);
        }
        drones.push_back(drone);
    }
    let mut despawn = |drone: Id<Drone>| {
        commands.despawn(drone);
        if let Some(queue) = queue.as_mut() {
            queue.cancel_owned(drone.raw());
        }
    };
    while drones.len() > 256 {
        despawn(drones.pop_front().expect("over 256 drones"));
    }
    if tick.is_multiple_of(16) && drones.len() > 200 {
        for i in [200, 160, 120, 80, 40, 20] {
            despawn(drones.remove(i).expect("256 drones"));
        }
    }
    if tick.is_multiple_of(2) {
        commands.hulls().heat.remove(ship);
    } else {
        commands.hulls().heat.insert(ship, Heat(300));
    }
    while queue
        .as_mut()
        .is_some_and(|queue| queue.pop_due(tick).is_some())
    {}
    world.sync();
}

#[test]
fn steady_churn_allocates_only_queue_nodes() {
    let mut world = World::new();
    world.begin_tick(Tick::new(1));
    let ship = world.commands.spawn(BodyInit(300, PhantomData));
    let (mut drones, mut queue) = (VecDeque::with_capacity(512), None);
    for tick in 2..2 + 128 {
        churn(&mut world, ship, &mut drones, &mut queue, tick);
    }
    let _profiler = dhat::Profiler::builder().testing().build();
    let before = dhat::HeapStats::get();
    for tick in 2 + 128..2 + 128 + 640 {
        churn(&mut world, ship, &mut drones, &mut queue, tick);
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
    // The queue joins, warmed up 2 s. A drone makes 4 map inserts, two events each in the entries
    // and the owner index. A B-tree node holds B − 1 to 2B − 1 entries (`BTreeMap`'s docs; B = 6,
    // `alloc/src/collections/btree/node.rs`), so a split, its one allocation, comes at most once in
    // B − 1 = 5 inserts, and merges free what splits take: blocks ≤ inserts / 5, the live blocks
    // the queue's live size (G02 Design note 13). Both counts fall at one point of the 16-tick
    // cycle, so the live ones differ by tree shape alone, a node or so a map and level (8).
    queue = Some(EventQueue::new());
    for tick in 770..770 + 128 {
        churn(&mut world, ship, &mut drones, &mut queue, tick);
    }
    let (before, inserts) = (dhat::HeapStats::get(), 640 * 8 * 4);
    for tick in 898..898 + 640 {
        churn(&mut world, ship, &mut drones, &mut queue, tick);
    }
    let after = dhat::HeapStats::get();
    let blocks = after.total_blocks - before.total_blocks;
    assert!(
        blocks * 5 <= inserts,
        "{blocks} blocks for {inserts} inserts"
    );
    assert!(
        after.curr_blocks <= before.curr_blocks + 8,
        "{before:?} then {after:?}"
    );
    assert_eq!(world.check(), Ok(()));
    assert!(world.entities.len() > 200, "the churn ran");
}
