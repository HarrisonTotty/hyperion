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
use hyperion_ecs::{OnTargetDespawn, Relation};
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
    // Eight old entities, spread over the table, despawned at one sync: eight removed runs in each
    // column (the design review's C1).
    let scattered: Vec<EntityId> = (0..8)
        .map(|i| EntityId::new(1 + 1_125 * i).expect("an ID above 0"))
        .collect();
    group.bench_function("sync/scattered", |b| {
        b.iter_batched(
            || restored(&snapshot),
            |mut world| {
                for &id in &scattered {
                    world.commands.despawn(id);
                }
                black_box(world.sync());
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
#[derive(Debug)]
pub enum Item {}

/// The item leading an item's run, by relation.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Near(pub Id<Item>);

impl Relation for Near {
    type Target = Item;
    const ON_TARGET_DESPAWN: OnTargetDespawn = OnTargetDespawn::Unlink;

    fn target(self) -> Id<Item> {
        self.0
    }
}

hyperion_ecs::canonical! { Near(item) }

/// Items a run: its lead, then the items that name it, then the rest.
const RUN: u32 = 60;
/// The items of a run that name its lead: 83% of the items, in runs of 50.
const NEAR: u32 = 50;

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
        relations {
            /// On 83%, in runs of 50, each naming its run's lead.
            near: Near,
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

/// The `n`th item, with its values on the columns whose shares take it, and its run's lead if it
/// names one.
struct ItemInit(u32, Option<Id<Item>>);

impl Init<JoinCommands> for ItemInit {
    type Kind = Item;

    fn queue(self, id: Id<Item>, commands: &mut JoinCommands) {
        let ItemInit(n, lead) = self;
        let w = [u64::from(n); 3];
        let terms = commands.terms();
        if let Some(lead) = lead {
            terms.near.insert(id, Near(lead));
        }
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
/// gallops; three 10⁴-row terms with equal `ids`, which the leapfrog walks as a merge, and the zip
/// that rule c sets it against (L13.1); a written term with an optional one on 88% of its rows and
/// one on 2%; 1,000 rows against 10⁴, where a gallop loses most to a linear step; and a relation's
/// column on 83% of the rows against a value on all (the design review's C2).
fn joins(c: &mut Criterion) {
    let mut group = c.benchmark_group("store");
    let mut world = JoinWorld::new();
    world.begin_tick(Tick::new(1));
    let mut lead = None;
    for n in 0..DURABLE + BRIEF {
        let near = (1..=NEAR).contains(&(n % RUN)).then_some(lead).flatten();
        let id = world.commands.spawn(ItemInit(n, near));
        if n.is_multiple_of(RUN) {
            lead = Some(id);
        }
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
    // The spike's `S1-dense/zip` over `dense`'s columns and fold: one comparison of the three
    // `ids` slices, then a zip of the driver's `ids` with the three value slices (L13.1).
    group.bench_function("join/zip", |b| {
        let terms = &world.terms;
        b.iter(|| {
            let (every, all, each) = (
                black_box(&terms.every),
                black_box(&terms.all),
                black_box(&terms.each),
            );
            assert!(
                every.ids() == all.ids() && every.ids() == each.ids(),
                "equal ids"
            );
            every
                .ids()
                .iter()
                .zip(every.values())
                .zip(all.values())
                .zip(each.values())
                .map(|(((_, x), y), z)| x.0[0] ^ y.0[1] ^ z.0[2])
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
    group.bench_function("join/related", |b| {
        let terms = &world.terms;
        b.iter(|| {
            join2(terms.near.column(), &terms.every)
                .map(|(_, near, every)| near.0.raw().get() ^ every.0[0])
                .fold(0, u64::wrapping_add)
        });
    });
    group.finish();
}

/// An owner, with its members.
#[derive(Debug)]
pub enum Owner {}
/// A member of an owner.
enum Member {}

/// The owner a member belongs to: a member goes with its owner (`Cascade`).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct MemberOf(pub Id<Owner>);

impl Relation for MemberOf {
    type Target = Owner;
    const ON_TARGET_DESPAWN: OnTargetDespawn = OnTargetDespawn::Cascade;

    fn target(self) -> Id<Owner> {
        self.0
    }
}

hyperion_ecs::canonical! { MemberOf(owner) }

hyperion_ecs::columns! {
    /// Each member's value and its owner, by relation, indexed by owner.
    pub struct Indexed {
        batch IndexedBatch;
        snapshot IndexedSnapshot;
        columns { value: Alpha }
        relations { member_of: MemberOf }
    }
}

hyperion_ecs::world! {
    /// The indexed world: 200 owners of 49 members each, 10⁴ entities.
    pub struct IndexedWorld;
    /// Its commands.
    commands IndexedCommands;
    /// Its snapshot.
    snapshot IndexedWorldSnapshot;
    kinds { Owner = 1, Member = 2 }
    groups { indexed: Indexed }
}

/// An owner of the unindexed twin.
#[derive(Debug)]
pub enum PlainOwner {}
/// A member of the unindexed twin.
enum PlainMember {}

/// A member's owner as a plain column, with no index.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct OwnerOf(pub Id<PlainOwner>);

hyperion_ecs::canonical! { OwnerOf(owner) }

hyperion_ecs::columns! {
    /// The same rows as `Indexed`, the owner a plain column.
    pub struct Unindexed {
        batch UnindexedBatch;
        snapshot UnindexedSnapshot;
        columns { value: Alpha, owner_of: OwnerOf }
    }
}

hyperion_ecs::world! {
    /// The unindexed twin of `IndexedWorld`.
    pub struct UnindexedWorld;
    /// Its commands.
    commands UnindexedCommands;
    /// Its snapshot.
    snapshot UnindexedWorldSnapshot;
    kinds { PlainOwner = 1, PlainMember = 2 }
    groups { unindexed: Unindexed }
}

/// An owner of either world, with no value of its own.
struct Bare<K>(PhantomData<K>);

impl Init<IndexedCommands> for Bare<Owner> {
    type Kind = Owner;

    fn queue(self, _: Id<Owner>, _: &mut IndexedCommands) {}
}

impl Init<UnindexedCommands> for Bare<PlainOwner> {
    type Kind = PlainOwner;

    fn queue(self, _: Id<PlainOwner>, _: &mut UnindexedCommands) {}
}

/// A member of `.0`, in the indexed world.
struct MemberInit(Id<Owner>);

impl Init<IndexedCommands> for MemberInit {
    type Kind = Member;

    fn queue(self, id: Id<Member>, commands: &mut IndexedCommands) {
        let indexed = commands.indexed();
        indexed.value.insert(id, Alpha([1; 3]));
        indexed.member_of.insert(id, MemberOf(self.0));
    }
}

/// A member of `.0`, in the unindexed twin.
struct PlainMemberInit(Id<PlainOwner>);

impl Init<UnindexedCommands> for PlainMemberInit {
    type Kind = PlainMember;

    fn queue(self, id: Id<PlainMember>, commands: &mut UnindexedCommands) {
        let unindexed = commands.unindexed();
        unindexed.value.insert(id, Alpha([1; 3]));
        unindexed.owner_of.insert(id, OwnerOf(self.0));
    }
}

/// Owners spawned, then their members in owner order, as the two worlds share them.
macro_rules! membership {
    ($world:ident, $owner:ty, $member:ident) => {{
        let mut world = $world::new();
        world.begin_tick(Tick::new(1));
        let owners: Vec<Id<$owner>> = (0..200)
            .map(|_| world.commands.spawn(Bare::<$owner>(PhantomData)))
            .collect();
        let mut first = VecDeque::new();
        for (i, &owner) in owners.iter().enumerate() {
            for _ in 0..49 {
                let member = world.commands.spawn($member(owner));
                if i == 0 {
                    first.push_back(member);
                }
            }
        }
        world.sync();
        (world, owners[0], first)
    }};
}

/// The refit (Design note 11; the spike's finding 3): a member of the oldest owner replaced, whose
/// (owner, member) pair is a middle insert into an index of 9,800, against the unindexed twin's
/// same rows; and the oldest member despawned, in either world, so that each pair's difference is
/// the index's share.
fn refit(c: &mut Criterion) {
    let mut group = c.benchmark_group("store");
    let (mut indexed, owner, mut first) = membership!(IndexedWorld, Owner, MemberInit);
    let (mut plain, plain_owner, mut plain_first) =
        membership!(UnindexedWorld, PlainOwner, PlainMemberInit);
    let indexed_snapshot = indexed.snapshot();
    let plain_snapshot = plain.snapshot();
    let mut tick = 1;
    group.bench_function("sync/refit", |b| {
        b.iter(|| {
            tick += 1;
            indexed.begin_tick(Tick::new(tick));
            let old = first.pop_front().expect("49 members of the oldest owner");
            indexed.commands.despawn(old);
            first.push_back(indexed.commands.spawn(MemberInit(owner)));
            black_box(indexed.sync())
        });
    });
    let mut tick = 1;
    group.bench_function("sync/refit/unindexed", |b| {
        b.iter(|| {
            tick += 1;
            plain.begin_tick(Tick::new(tick));
            let old = plain_first
                .pop_front()
                .expect("49 members of the oldest owner");
            plain.commands.despawn(old);
            plain_first.push_back(plain.commands.spawn(PlainMemberInit(plain_owner)));
            black_box(plain.sync())
        });
    });
    // The oldest member, the first after the 200 owners: its rows and its index pair go first.
    let oldest = EntityId::new(201).expect("201 is an ID");
    group.bench_function("sync/oldest/indexed", |b| {
        b.iter_batched(
            || IndexedWorld::restore(indexed_snapshot.clone(), Tick::new(2)).expect("restores"),
            |mut world| {
                world.commands.despawn(oldest);
                black_box(world.sync());
                world
            },
            BatchSize::LargeInput,
        );
    });
    group.bench_function("sync/oldest/unindexed", |b| {
        b.iter_batched(
            || UnindexedWorld::restore(plain_snapshot.clone(), Tick::new(2)).expect("restores"),
            |mut world| {
                world.commands.despawn(oldest);
                black_box(world.sync());
                world
            },
            BatchSize::LargeInput,
        );
    });
    group.finish();
}

/// A wide value: 25 words, 200 bytes a row (L16.1).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Wide(pub [u64; 25]);

hyperion_ecs::canonical! { Wide(words) }

hyperion_ecs::columns! {
    /// One column of wide values.
    pub struct Broad {
        batch BroadBatch;
        snapshot BroadSnapshot;
        columns { wide: Wide }
    }
}

/// An entity of the wide world.
enum Entry {}

hyperion_ecs::world! {
    /// The wide world: 10⁴ entries, each with a wide value.
    pub struct WideWorld;
    /// Its commands.
    commands WideCommands;
    /// Its snapshot.
    snapshot WideWorldSnapshot;
    kinds { Entry = 1 }
    groups { broad: Broad }
}

/// An entry, its wide value from one number.
struct EntryInit(u64);

impl Init<WideCommands> for EntryInit {
    type Kind = Entry;

    fn queue(self, id: Id<Entry>, commands: &mut WideCommands) {
        commands.broad().wide.insert(id, Wide([self.0; 25]));
    }
}

/// Many scattered removals (the closing review's S1, L16.1): every tenth of 10⁴ entries, each with
/// a 200-byte value, despawned at one sync, 1,000 removed runs in each column.
fn wide(c: &mut Criterion) {
    let mut group = c.benchmark_group("store");
    let mut world = WideWorld::new();
    world.begin_tick(Tick::new(1));
    for i in 0..10_000 {
        world.commands.spawn(EntryInit(i));
    }
    world.sync();
    let snapshot = world.snapshot();
    let scattered: Vec<EntityId> = (0..1_000)
        .map(|i| EntityId::new(1 + 10 * i).expect("an ID above 0"))
        .collect();
    group.bench_function("sync/scattered/wide", |b| {
        b.iter_batched(
            || WideWorld::restore(snapshot.clone(), Tick::new(2)).expect("restores"),
            |mut world| {
                for &id in &scattered {
                    world.commands.despawn(id);
                }
                black_box(world.sync());
                world
            },
            BatchSize::LargeInput,
        );
    });
    group.finish();
}

criterion_group!(benches, store, queue, joins, refit, wide);
criterion_main!(benches);
