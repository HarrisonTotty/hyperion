//! The store's churn-load bench (plan G02, T7; Design notes 1, 8, 9, 13, 15 and 16): one Criterion
//! group `store` over a bench world of its own, ten columns of 24-byte values over 10⁴ entities,
//! 1,000 of them short-lived, churning at 10³ a second.
//!
//! A regression is a finding to raise, not a CI failure: CI compiles this and never runs it.
//! `just bench -- store/` times every case; `cargo bench -p hyperion-ecs --bench store -- --test`
//! runs each once, untimed.

use std::collections::VecDeque;
use std::hint::black_box;
use std::marker::PhantomData;

use criterion::{BatchSize, Criterion, criterion_group, criterion_main};
use hyperion_ecs::{Canonical, Canonicaliser, EntityId, EventQueue, Id, Init, Kind, Tick};
use hyperion_ecs::{Opt, join2, join3};
/// The bench world's durable entities.
const DURABLE: u32 = 9_000;
/// Its brief ones: with the durable, 10⁴ entities and 10⁵ rows (Design note 1).
const BRIEF: u32 = 1_000;
/// The brief entities spawned and despawned a tick: 10³ a second at 64 Hz (Design note 1).
const CHURN: u32 = 16;
/// The event queue's live events.
const EVENTS: u32 = 10_000;

/// Declares test value types of three words, 24 bytes each, with their `Canonical`.
macro_rules! values {
    ($( $name:ident ),+ $(,)?) => {$(
        #[doc = concat!("A test value of three words, `", stringify!($name), "`.")]
        #[derive(Clone, Copy, Debug, PartialEq, Eq)]
        pub struct $name(pub [u64; 3]);
        hyperion_ecs::canonical! { $name(words) }
    )+};
}

values!(
    Alpha, Beta, Gamma, Delta, Epsilon, Zeta, Eta, Theta, Iota, Kappa
);

hyperion_ecs::columns! {
    /// The first five columns.
    pub struct Left {
        batch LeftBatch;
        snapshot LeftSnapshot;
        columns { alpha: Alpha, beta: Beta, gamma: Gamma, delta: Delta, epsilon: Epsilon }
    }
}

hyperion_ecs::columns! {
    /// The other five.
    pub struct Right {
        batch RightBatch;
        snapshot RightSnapshot;
        columns { zeta: Zeta, eta: Eta, theta: Theta, iota: Iota, kappa: Kappa }
    }
}

/// A durable entity.
enum Durable {}
/// A brief one.
enum Brief {}

hyperion_ecs::world! {
    /// The bench world.
    pub struct World;
    /// Its commands.
    commands Commands;
    /// Its snapshot.
    snapshot WorldSnapshot;
    kinds { Durable = 1, Brief = 2 }
    groups { left: Left, right: Right }
}

/// An entity of kind `K`, its ten values from one number.
struct Values<K>(u64, PhantomData<K>);

impl<K: Kind> Init<Commands> for Values<K> {
    type Kind = K;

    fn queue(self, id: Id<K>, commands: &mut Commands) {
        let w = [self.0, self.0 + 1, self.0 + 2];
        let left = commands.left();
        left.alpha.insert(id, Alpha(w));
        left.beta.insert(id, Beta(w));
        left.gamma.insert(id, Gamma(w));
        left.delta.insert(id, Delta(w));
        left.epsilon.insert(id, Epsilon(w));
        let right = commands.right();
        right.zeta.insert(id, Zeta(w));
        right.eta.insert(id, Eta(w));
        right.theta.insert(id, Theta(w));
        right.iota.insert(id, Iota(w));
        right.kappa.insert(id, Kappa(w));
    }
}

/// The churn load at tick 1, synced: the durable entities, then the brief, whose handles are oldest
/// first.
fn churn_world() -> (World, VecDeque<Id<Brief>>) {
    let mut world = World::new();
    world.begin_tick(Tick::new(1));
    for i in 0..DURABLE {
        world
            .commands
            .spawn(Values::<Durable>(u64::from(i), PhantomData));
    }
    let brief = (0..BRIEF)
        .map(|i| {
            world
                .commands
                .spawn(Values::<Brief>(u64::from(i), PhantomData))
        })
        .collect();
    world.sync();
    (world, brief)
}

/// The world a snapshot saved, to change and sync once.
fn restored(snapshot: &WorldSnapshot) -> World {
    World::restore(snapshot.clone(), Tick::new(2)).expect("the bench's own snapshot restores")
}

/// The syncs (Design notes 8 and 9), the hash (note 16), the snapshot and restore (note 15).
fn store(c: &mut Criterion) {
    let mut group = c.benchmark_group("store");
    let (mut world, mut brief) = churn_world();
    group.bench_function("sync/empty", |b| b.iter(|| black_box(world.sync())));
    let mut tick = 1;
    group.bench_function("sync/churn", |b| {
        b.iter(|| {
            tick += 1;
            world.begin_tick(Tick::new(tick));
            for _ in 0..CHURN {
                let new = world.commands.spawn(Values::<Brief>(0, PhantomData));
                brief.push_back(new);
            }
            for _ in 0..CHURN {
                let oldest = brief.pop_front().expect("1,000 brief entities live");
                world.commands.despawn(oldest);
            }
            black_box(world.sync())
        });
    });
    let snapshot = world.snapshot();
    // The oldest entity's rows, first in every column: each of the ten columns moves its tail.
    let oldest = EntityId::new(1).expect("1 is an ID");
    group.bench_function("sync/oldest", |b| {
        b.iter_batched(
            || restored(&snapshot),
            |mut world| {
                world.commands.despawn(oldest);
                black_box(world.sync());
                world
            },
            BatchSize::LargeInput,
        );
    });
    // Four old entities, spread over the table, each despawned at a sync of its own (R4.6).
    let old: Vec<EntityId> = (0..4)
        .map(|i| EntityId::new(1 + 2_000 * i).expect("an ID above 0"))
        .collect();
    group.bench_function("sync/battle", |b| {
        b.iter_batched(
            || restored(&snapshot),
            |mut world| {
                for &id in &old {
                    world.commands.despawn(id);
                    black_box(world.sync());
                }
                world
            },
            BatchSize::LargeInput,
        );
    });
    group.bench_function("hash/churn", |b| {
        b.iter(|| {
            let mut c = Canonicaliser::new();
            world.canon(&mut c);
            black_box(c.finish())
        });
    });
    group.bench_function("snapshot/churn", |b| b.iter(|| black_box(world.snapshot())));
    group.bench_function("restore/churn", |b| {
        b.iter_batched(
            || snapshot.clone(),
            |snapshot| World::restore(snapshot, Tick::new(2)).expect("the bench's own snapshot"),
            BatchSize::LargeInput,
        );
    });
    group.finish();
}

/// The event queue at 10⁴ live events (Design note 13): an event replanned, cancelled and scheduled
/// again later, then the first due popped and its slot scheduled again, so the live size stays.
fn queue(c: &mut Criterion) {
    let mut group = c.benchmark_group("store");
    let mut queue: EventQueue<u64, u32> = EventQueue::new();
    let mut handles: Vec<_> = (0..EVENTS)
        .map(|slot| queue.schedule(u64::from(slot), None, slot))
        .collect();
    let (mut next, mut k) = (u64::from(EVENTS), 0_usize);
    group.bench_function("queue/replan", |b| {
        b.iter(|| {
            let slot = (k * 7_919) % handles.len();
            k += 1;
            assert!(queue.cancel(handles[slot]), "the slot's event is live");
            let slot_id = u32::try_from(slot).expect("10⁴ slots fit a u32");
            handles[slot] = queue.schedule(next, None, slot_id);
            let due = queue.pop_due(u64::MAX).expect("10⁴ events live");
            let popped = usize::try_from(due.event).expect("a slot fits a usize");
            handles[popped] = queue.schedule(next + 1, None, due.event);
            next += 2;
            black_box(queue.len())
        });
    });
    group.finish();
}

/// An item of the join cases.
enum Item {}

hyperion_ecs::columns! {
    /// The join cases' terms over 10⁴ items, each column on its share of them.
    pub struct Terms {
        batch TermsBatch;
        snapshot TermsSnapshot;
        columns {
            /// On every item.
            every: Alpha,
            /// On every item.
            all: Beta,
            /// On every item.
            each: Gamma,
            /// On 88% of the items.
            most: Delta,
            /// On one in ten.
            tenth: Epsilon,
            /// On 2%.
            few: Zeta,
            /// On one in 500.
            rare: Eta,
        }
    }
}

hyperion_ecs::world! {
    /// The join cases' world: 10⁴ items.
    pub struct JoinWorld;
    /// Its commands.
    commands JoinCommands;
    /// Its snapshot.
    snapshot JoinSnapshot;
    kinds { Item = 1 }
    groups { terms: Terms }
}

/// The `n`th item, with its values on the columns whose shares take it.
struct ItemInit(u32);

impl Init<JoinCommands> for ItemInit {
    type Kind = Item;

    fn queue(self, id: Id<Item>, commands: &mut JoinCommands) {
        let n = self.0;
        let w = [u64::from(n); 3];
        let terms = commands.terms();
        terms.every.insert(id, Alpha(w));
        terms.all.insert(id, Beta(w));
        terms.each.insert(id, Gamma(w));
        if n % 25 >= 3 {
            terms.most.insert(id, Delta(w));
        }
        if n.is_multiple_of(10) {
            terms.tenth.insert(id, Epsilon(w));
        }
        if n.is_multiple_of(50) {
            terms.few.insert(id, Zeta(w));
        }
        if n.is_multiple_of(500) {
            terms.rare.insert(id, Eta(w));
        }
    }
}

/// The joins (Design note 12; the spike's findings 6 and 7): a 20-row term against 10⁴ rows, which
/// gallops; three 10⁴-row terms with equal `ids`, which the leapfrog walks as a merge; a written
/// term with an optional one on 88% of its rows and one on 2%; and 1,000 rows against 10⁴, where a
/// gallop loses most to a linear step.
fn joins(c: &mut Criterion) {
    let mut group = c.benchmark_group("store");
    let mut world = JoinWorld::new();
    world.begin_tick(Tick::new(1));
    for n in 0..DURABLE + BRIEF {
        world.commands.spawn(ItemInit(n));
    }
    world.sync();
    group.bench_function("join/sparse", |b| {
        let terms = &world.terms;
        b.iter(|| {
            join2(&terms.rare, &terms.every)
                .map(|(_, rare, every)| rare.0[0] ^ every.0[0])
                .fold(0, u64::wrapping_add)
        });
    });
    group.bench_function("join/dense", |b| {
        let terms = &world.terms;
        b.iter(|| {
            join3(&terms.every, &terms.all, &terms.each)
                .map(|(_, x, y, z)| x.0[0] ^ y.0[1] ^ z.0[2])
                .fold(0, u64::wrapping_add)
        });
    });
    group.bench_function("join/tenth", |b| {
        let terms = &world.terms;
        b.iter(|| {
            join2(&terms.tenth, &terms.every)
                .map(|(_, tenth, every)| tenth.0[0] ^ every.0[0])
                .fold(0, u64::wrapping_add)
        });
    });
    group.bench_function("join/optional", |b| {
        b.iter(|| {
            let terms = &mut world.terms;
            for (_, mut every, most, few) in
                join3(terms.every.write(), Opt(&terms.most), Opt(&terms.few))
            {
                let add = most.map_or(1, |m| m.0[0]) ^ few.map_or(0, |f| f.0[0]);
                every.0[0] = every.0[0].wrapping_add(add);
            }
        });
    });
    group.finish();
}

criterion_group!(benches, store, queue, joins);
criterion_main!(benches);
