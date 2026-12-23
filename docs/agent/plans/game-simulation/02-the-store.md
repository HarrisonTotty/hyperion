# Plan G02: The store, `hyperion-ecs`

- **Status:** built, 2026-12-22: T1.a to T10, landed as one stack on G01's report (L10.1, L10.2,
  L10.4), with M1's design review and its speed step. T11 is a later series' (Decision 11, L12.2).
- **Milestones:** M1, G02.T1.a to G02.T7, after which the choice is not reopened (spec:354-355),
  with its ECS design review on T7's figures. M2, G02.T8 to G02.T10: joins, change detection and
  relations. Both land together on G01's report (L10.1, L10.4), before G03.T6. G02.T11, rows and
  patches, is a later series' (Decision 11, L12.2), so the store built is the spike's cut with the
  design review's twelve changes, the stack validation's fixes and the review's C1 (with the fixes
  of L15.2 and L16.1) and C2 (Risks).
- **Depends on:** [G01](01-the-spike.md)'s report (Decision 5), which has landed
  (`docs/measurements/ecs-spike/README.md`): C2 is not met, on the mean or the p99, so the choice
  stands. Nothing else in this set. T1.a to T10 were built, and T7's bench run untimed, on a held
  branch before the report, and landed as one stack (L1.1, L10.1, L10.2, L12.2).
- **Specification sections covered** (in
  [the specification](../../brainstorming/game-simulation-ecs.md), "spec" below): "The store" but
  its schedule (G03's); "Entities and the generator's IDs", its first two bullets; "Crates and
  boundaries", `hyperion-ecs`'s row, lints and determinism rules; "The test harness",
  `hyperion-ecs`'s bullet and "The canonical hash"; step 2's plumbing for the store's crate. The
  rulings R1.1, R1.4, R1.5, R1.8, R2.1 to R2.11, R3.3, R3.5, R3.6, R3.31, R3.38, R3.39, R4.4 to
  R4.8, R4.10, R4.13, R4.28, R4.29, R5.2, R6.2, R6.7, R7.3 and R7.4 bind it, with the owner's O1
  and O2 (Decision 8), which supersede R4.9's deferral; Decision 10 retires the line budget, and
  with it O2's limit and the budget clauses of R2.1, R3.38, R4.4 and R5.2 (note 19).

## Goal

When this plan is done `hyperion-ecs` is a workspace crate in safe Rust with no dependency but its
optional `serde`, holding the session's world for `hyperion-game`: `EntityId`s from 1, never reused,
and their saved counter; typed handles and a live entity table; columns of split arrays in
`EntityId` order, the only order anything iterates; structural changes deferred to named sync points
and applied in place, by one removal pass or a run-wise tail merge; leapfrog joins with galloping
seeks, optional and excluding terms; per-row change stamps and a one-tick removal log for the view
rebuild, outside the saved and hashed state; relations with a sorted index and a policy for their
target's despawn; an exactly cancelling event queue over an `Ord` key; `columns!` and `world!`, so
that a gameplay plan adds its group of columns in a file of its own and one line, its kinds'
starting values through `Attach`, its despawned values through `keep` columns and its systems'
temporaries in `Scratch`; snapshot and checked restore; and the canonicaliser, a four-lane 64-bit
state hash with per-column subhashes. Its suite runs natively and on `wasm32-wasip1`, with and
without `serde`, and a churn-load bench records its costs.

## Scope and non-goals

In scope: the Goal's list and the plumbing README "Scope by plan" gives G02.

Not here:

- `hyperion-game`: its crate and plumbing, `PLAY_VERSION`, the schedule, the tick contract and
  where it calls `sync` (R2.8), the kinds, components, `Init` structs (no single spawn path:
  L12.9), the queue's key `EventTime` (R3.31), the lints on the store's readers (R4.28) and the
  `World` declaration (G03 on). The saves' wire form and migrations (G05). Views and `diff` (G06).
  `Source(GenKey)`, its index and the deltas (G10).
- The spec's "Not built": dynamic components, archetypes, parallel execution, reflection,
  observers and hooks, a query language. The README's: the fork-join on the pool (`Column::ids`
  and `values` are the rows a kernel would map) and ballistic rounds as event records.
- Rows and patches (T11, note 23), with `out_of_rows { }`, `World::row`, `links_outside`,
  `apply_patch`, `Row`, `RowPatch` and the canonicaliser's `recording` and `into_words`: they serve
  G10's deltas alone, and G08's and G09's columns kept out of them, so the series that takes G10 up
  builds them (Decision 11, L12.2). Everything marked T11 below is that series'.
- A `Cursor` (note 22); the research's "leave" verdicts, and the alternatives of its "measure"
  verdicts but those note 21's rules take.

## Provides

All under `hyperion_ecs` (`crates/hyperion-ecs/src/`); the task that adds each item is in brackets.
Every public type derives or implements `Debug`. Under `serde` (T1.b), every `u64` the store saves
is 16 lowercase hex digits, written by hand (R2.2, R4.13); a `KindId` is a JSON number.

```rust
// tick.rs [T1.a]
pub struct Tick(u64);                    // Clone, Copy, Eq, Ord, Hash, Default; serde (T1.b)
impl Tick { pub const ZERO: Tick; pub const fn new(n: u64) -> Self; pub const fn get(self) -> u64;
            pub fn next(self) -> Self; }  // panics past u64::MAX: 9 × 10⁹ years at 64 Hz

// entity.rs
pub struct EntityId(NonZeroU64);         // [T1.a] Clone, Copy, Eq, Ord, Hash; serde (T1.b)
impl EntityId { pub const fn new(raw: u64) -> Option<Self>; pub const fn get(self) -> u64; }
pub struct EntityAllocator { next: NonZeroU64 }   // [T1.a] Clone, Eq; saved
impl EntityAllocator { pub const fn new() -> Self;            // the first ID is 1
                       pub fn allocate(&mut self) -> EntityId; // increasing, never repeated
                       pub const fn next(&self) -> EntityId;   // above every ID handed out
                       pub const fn resume_at(next: EntityId) -> Self; }
pub struct KindId(u16);                  // [T2] Clone, Copy, Eq, Ord, Hash; serde; saved;
                                         // get(self) -> u16 public, its constructor not
pub trait Kind: 'static { const ID: KindId; const NAME: &'static str; }   // world! implements it
pub struct Id<K> { raw: EntityId, kind: PhantomData<fn() -> K> }          // [T2]
// by hand, no bound on K: Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Debug; serde as
// EntityId. Minted only by Commands::spawn, Id::check and Deserialize (R2.10).
impl<K> Id<K> { pub const fn raw(self) -> EntityId; }
impl<K: Kind> Id<K> { pub fn check(raw: EntityId, entities: &Entities) -> Option<Self>; }
impl<K> From<Id<K>> for EntityId;
pub struct Entities { rows: Column<KindId> }  // [T2] the live set, sorted; no public constructor
                                              // or mutator
impl Entities { pub fn len(&self) -> usize; pub fn is_empty(&self) -> bool;
                pub fn is_live(&self, id: impl Into<EntityId>) -> bool;
                pub fn kind_of(&self, id: impl Into<EntityId>) -> Option<KindId>;
                pub fn iter(&self) -> impl Iterator<Item = (EntityId, KindId)> + '_; }
pub struct EntitiesSnapshot { pub next: EntityId, pub ids: Vec<EntityId>, pub kinds: Vec<KindId> }

// column.rs
pub struct Column<T> { ids: Vec<EntityId>, stamps: Vec<Tick>, values: Vec<T>,   // [T2]
                       summary: Tick, now: Tick, removed: Vec<EntityId>, tail: Vec<T>,
                       kept: Option<Vec<(EntityId, T)>> }   // `kept`: a `keep` column's (T4.c)
                       // never Clone, never serde (R2.2); `tail` only after a middle insert
impl<T> Column<T> {   // no public constructor and no Default: a column comes with its group
    pub fn len(&self) -> usize; pub fn is_empty(&self) -> bool;
    pub fn ids(&self) -> &[EntityId]; pub fn values(&self) -> &[T];        // the rows, aligned
    pub fn contains(&self, id: impl Into<EntityId>) -> bool;
    pub fn get(&self, id: impl Into<EntityId>) -> Option<&T>;              // binary search
    pub fn get_mut(&mut self, id: impl Into<EntityId>) -> Option<Mut<'_, T>>;
    pub fn iter(&self) -> impl Iterator<Item = (EntityId, &T)>;            // ID order, the only one
    pub fn iter_mut(&mut self) -> impl Iterator<Item = (EntityId, Mut<'_, T>)>;
    pub fn buffer_bytes(&self) -> u64;   // reserved bytes, for tests; banned in the game (R4.28)
    pub fn take_despawned(&mut self) -> Drain<'_, (EntityId, T)>;  // [T4.c, column/keep.rs]
                                         // a `keep` column's values the last sync despawned, in
                                         // ID order; panics on a column not marked `keep`
    pub fn write(&mut self) -> Write<'_, T>;                                // [T8] a join term
    // no `position_from`: S3's rule f did not fire (note 21)
    pub fn changed_since(&self, since: Tick) -> impl Iterator<Item = (EntityId, &T)>;   // [T9]
    pub fn removed_since(&self, since: Tick) -> &[EntityId];  // [T9] panics for since < now − 1
    pub fn untouched_since(&self, since: Tick) -> bool;       // [T9] O(1), conservative
}
pub struct Mut<'a, T> { value: &'a mut T, stamp: &'a mut Tick, now: Tick }  // [T2]
impl<T> Deref for Mut<'_, T>; impl<T> DerefMut for Mut<'_, T>;   // deref_mut stamps the row
impl<T: PartialEq> Mut<'_, T> { pub fn set(&mut self, value: T) -> bool; }  // [T9] always writes;
                                                                 // stamps only a change
pub struct ColumnSnapshot<T> { pub ids: Vec<EntityId>, pub values: Vec<T> }  // [T4.b] serde
// every plain snapshot type: Clone, and PartialEq bounded on its parameters (R6.7)

// scratch.rs [T4.c]
pub struct Scratch<T>(Vec<T>);           // Default; a group's, not state
impl<T> Scratch<T> { pub fn cleared(&mut self) -> &mut Vec<T>; }   // clears, keeps the capacity

// batch.rs [T3]
pub struct StructuralBatch<T> { ops: Vec<(EntityId, u32, Op<T>)>, next: u32 }  // one column's
impl<T> StructuralBatch<T> { pub fn insert(&mut self, id: impl Into<EntityId>, value: T);
                             pub fn remove(&mut self, id: impl Into<EntityId>);
                             pub fn len(&self) -> usize; pub fn is_empty(&self) -> bool; }
pub struct SyncStats { pub spawned: u64, pub despawned: u64, pub inserted: u64,
                       pub removed: u64, pub dropped: u64 }      // Copy, Eq, Default

// error.rs [T2]
pub enum Invariant { Lengths, Order, Live, Summary, Index, Counter, TargetKind, UnknownKind }
pub struct RestoreError { column: &'static str, invariant: Invariant, id: Option<EntityId> }
impl RestoreError { pub fn column(&self) -> &'static str; pub fn invariant(&self) -> Invariant;
                    pub fn id(&self) -> Option<EntityId>; }   // Error, Send + Sync + 'static

// world.rs [T4.a; T4.b snapshot and restore; T4.c attach, keep, scratch; T5 the walk;
//            T10 relations; T11 rows]
pub trait Init<C> { type Kind: Kind; fn queue(self, id: Id<Self::Kind>, commands: &mut C); }
pub trait Attach<K: Kind>: __private::ColumnSet {   // [T4.c, world/attach.rs] starting values
    fn attach(batch: &mut Self::Batch, id: Id<K>); }
#[macro_export] macro_rules! columns { /* note 14 */ }
#[macro_export] macro_rules! world { /* note 14 */ }
// What world! writes in the calling crate, for
// `kinds { Ship = 1, … } sets { craft: [Ship] } groups { ship: Ships for [Ship],
// motion_tiers: MotionTiers for craft, core: Core, … }`; `for` is optional, and without it no
// kind attaches:
pub struct World { pub ship: Ships, /* one field a group */ pub commands: Commands,
                   pub entities: Entities, despawned: Vec<EntityId>,
                   spawned: Vec<(EntityId, KindId)> }
pub struct Commands { ship: ShipsBatch, /* … */ touched: bool, spawns: Vec<(EntityId, KindId)>,
                      despawns: Vec<EntityId>, allocator: EntityAllocator }
impl Commands { pub fn ship(&mut self) -> &mut ShipsBatch;   // one a group; marks `touched`
                pub fn spawn<I: Init<Self>>(&mut self, init: I) -> Id<I::Kind>;  // attaches first
                pub fn despawn(&mut self, id: impl Into<EntityId>);
                pub fn allocator(&self) -> &EntityAllocator;
                pub fn apply_patch(&mut self, id: impl Into<EntityId>, patch: RowPatch); } // [T11]
impl World {
    pub fn new() -> Self;
    pub fn begin_tick(&mut self, now: Tick);   // R1.4, R2.3: every column's tick; clears the logs
    pub fn sync(&mut self) -> SyncStats;       // applies `commands` at R2.8's points
    pub fn despawned(&self) -> &[EntityId];    // this sync's despawns, closed and sorted (R2.7)
    pub fn spawned(&self) -> &[(EntityId, KindId)];   // [T4.c, world/attach.rs] this sync's
                                               // spawns live after it, sorted; both
                                               // emptied by every sync and by `begin_tick`
    pub fn check(&self) -> Result<(), RestoreError>;          // every invariant restore checks
    pub fn snapshot(&self) -> WorldSnapshot;   // between ticks; panics if commands are pending
    pub fn restore(snapshot: WorldSnapshot, now: Tick) -> Result<Self, RestoreError>;
    pub fn column_hashes(&self) -> impl Iterator<Item = (&'static str, StateHash)> + '_;
                                               // panics on a kept value untaken, as the hash
    pub fn buffer_bytes(&self) -> u64;         // banned in the game (R4.28)
    pub fn row(&self, id: EntityId) -> Row;    // [T11] every rowed column's value, cloned
    pub fn links_outside(&self, set: &[EntityId]) -> Option<(EntityId, EntityId)>;   // [T11]
}
impl Canonical for World;                      // between ticks; panics if commands are pending
pub struct WorldSnapshot { pub entities: EntitiesSnapshot, pub ship: ShipsSnapshot, /* … */ }
pub struct Row { pub ship: ShipsRow, /* … */ }      // [T11] Default, Clone; a group's row has a
                                                    // `pub Option<T>` a rowed column
pub struct RowPatch { pub ship: ShipsPatch, /* … */ }   // [T11] `Option<Option<T>>` a rowed
                                                        // column; Canonical; caller's attributes
impl Row { pub fn patch_from(&self, base: &Row) -> RowPatch; }   // [T11] exact (note 23)

// event.rs [T6]; its serde, and EventHandle's Canonical, in event/serde.rs (R5.2)
pub struct EventSeq(u64);                // Clone, Copy, Eq, Ord, Hash; serde; Canonical; saved;
                                         // get(self) -> u64, a handler's moment
pub struct EventHandle<K> { at: K, seq: EventSeq }   // Clone, Copy, Eq, Ord, Hash; at(), seq();
                                         // serde bounded on K; Canonical: its key, then its seq
pub struct EventQueue<K, E> { entries: BTreeMap<(K, EventSeq), (Option<EntityId>, E)>,
                              by_owner: BTreeMap<(EntityId, EventSeq), K>, next_seq: EventSeq }
impl<K: Ord + Copy, E> EventQueue<K, E> {
    pub fn new() -> Self; pub fn len(&self) -> usize; pub fn is_empty(&self) -> bool;
    pub fn schedule(&mut self, at: K, owner: Option<EntityId>, event: E) -> EventHandle<K>;
    pub fn cancel(&mut self, handle: EventHandle<K>) -> bool;      // false for a stale handle
    pub fn cancel_owned(&mut self, owner: impl Into<EntityId>) -> u64;   // how many it removed
    pub fn greatest_owner(&self) -> Option<EntityId>;    // of the live events (L14.2)
    pub fn next_time(&self) -> Option<K>;
    pub fn pop_due(&mut self, until: K) -> Option<DueEvent<K, E>>; // the first at or before until
    pub fn iter(&self) -> impl Iterator<Item = (EventHandle<K>, Option<EntityId>, &E)> + '_;
    pub fn snapshot(&self) -> EventQueueSnapshot<K, E> where E: Clone;
    pub fn restore(snapshot: EventQueueSnapshot<K, E>, counter: &EntityAllocator)
        -> Result<Self, RestoreError>;
}
impl<K: Ord + Copy + Canonical, E: Canonical> Canonical for EventQueue<K, E>;
pub struct DueEvent<K, E> { pub handle: EventHandle<K>, pub owner: Option<EntityId>, pub event: E }
pub struct EventQueueSnapshot<K, E> { pub next_seq: EventSeq,     // serde bounded on K and E
                                      pub entries: Vec<(K, EventSeq, Option<EntityId>, E)> }

// canon.rs [T5]; StateHash's serde in canon/serde.rs (R5.2)
pub struct StateHash(u64);               // Clone, Copy, Eq, Ord, Hash; serde; Display: 16 hex
impl StateHash { pub const fn get(self) -> u64; }
pub struct Canonicaliser { lanes: [u64; 4], words: u64, record: Option<Vec<u64>> }
impl Canonicaliser { pub const fn new() -> Self; pub fn word(&mut self, w: u64);
                     pub fn f64(&mut self, x: f64);   // the store's one reader of float bits
                     pub fn finish(&self) -> StateHash; }
// `record`, `recording` and `into_words` are T11's, in `__private` (R6.7)
pub trait Canonical { fn canon(&self, c: &mut Canonicaliser); }
// impls: u8–u64, NonZeroU64, i8–i64, bool, f64, EntityId, Id<K>, KindId, Tick, StateHash,
// Option<T>, [T; N], [T] and Vec<T> (length first), str and String, tuples to four; never usize
// or f32
#[macro_export] macro_rules! canonical { /* Heat { kelvin => kelvin.value(), capacity } */ }
// and an enum's: `canonical! { enum Order { Halt = 0, Turn(rate) = 1 } }`, each number distinct

// join.rs [T8]
pub trait Term<'a>: sealed::Sealed { type Item; /* the leapfrog's seek and take */ }
pub trait Required<'a>: Term<'a> {}      // sealed: &'a Column<T> and Write<'a, T>
// Term is also implemented by Opt<Tm> (Option<Tm::Item>, Tm required) and Not<'a, T> (())
pub struct Write<'a, T>; pub struct Opt<Tm>(pub Tm); pub struct Not<'a, T>(pub &'a Column<T>);
pub fn join2<'a, A: Required<'a>, B: Term<'a>>(a: A, b: B)
    -> impl Iterator<Item = (EntityId, A::Item, B::Item)>;
pub fn join3<'a, A: Required<'a>, B: Term<'a>, C: Term<'a>>(a: A, b: B, c: C)
    -> impl Iterator<Item = (EntityId, A::Item, B::Item, C::Item)>;   // and join4

// relation.rs [T10]
pub enum OnTargetDespawn { Cascade, Unlink, Forbid }
pub trait Relation: Copy { type Target: Kind; const ON_TARGET_DESPAWN: OnTargetDespawn;
                           fn target(self) -> Id<Self::Target>; }
pub struct RelationColumn<R> { column: Column<R>, index: Vec<(EntityId, EntityId)>, /* … */ }
impl<R: Relation> RelationColumn<R> {
    pub fn column(&self) -> &Column<R>;    // reads and join terms; no Mut, no Write
    pub fn get(&self, source: impl Into<EntityId>) -> Option<R>;
    pub fn sources_of(&self, target: Id<R::Target>) -> impl Iterator<Item = EntityId> + '_;
}
```

`hyperion_ecs::__private` holds what the macros' expansions call and nothing else may: the
`ColumnSet` trait the groups implement (`begin_tick`, `cascade`, `apply`, `canon`, `snapshot`,
`restore`, `check`, `buffer_bytes`; T11's `row`, `patch`, `links`), each group's kind dispatch
for `Attach`, `mint`, `keep`, the despawn closure, `distinct` for the kinds' numbers, and T11's
`Canonicaliser::recording` and `into_words`, which `Row::patch_from` alone calls (R6.7).

## Consumes

- **G01:** its report, `docs/measurements/ecs-spike/README.md` (with `figures.json` and
  `runs.jsonl` beside it): the figures of its primary cut, which is notes 2 to 20 and 22 (its
  Design note 5, each row citing the note it takes, R2.6, R6.7), its rules fixed before measuring
  (note 21), the cut's forced changes ("The cut as built") and its findings for G02. The cut's code,
  archived on `spike/ecs` at `330865e9`, is what T1.a to T10 port (L1.1, L10.1).
- **On `main`:** `hyperion_testkit::lcg::Lcg` (`crates/hyperion-testkit/src/lcg.rs:25`) as a
  dev-dependency; `criterion` (`Cargo.toml:24`) and `serde_json` (`:41-44`) as dev-dependencies;
  `serde` (`:37`) optional.

## Design notes

1. **Loads, and where the time goes** (R3.39). The design load is step 1's ten ships of 50 modules
   with their drones and missiles, some 560 entities; the churn load is 10⁴ live entities with
   rounds, some 10⁵ rows and 4 MB at 24-byte values, inside the i7-8665U's shared 8 MB last-level
   cache. At 1,000× a tick holds 15.6 points of the 1 s grid, so a system visiting every row pays
   15.6 times: the store's levers are joins that follow the rarest term (note 12), syncs that cost
   one branch when idle and a memmove of the tail otherwise (note 8), and an O(1) skip of an
   unchanged column (note 6). Figures marked "estimate" are the research's, for G01 and T7.
2. **Identity** (research Changes 1 and 2, R2.10). `EntityId(NonZeroU64)`, so `Option<EntityId>`
   and `Option<Id<K>>` take 8 bytes ("`Option<NonZeroU64>` is the same size as `u64`",
   <https://doc.rust-lang.org/std/num/type.NonZeroU64.html>). `EntityAllocator` is saved and lives
   in the generated `Commands`, so a system allocates while it holds columns, as Bevy's `spawn`
   does. `Id<K>` holds `PhantomData<fn() -> K>`, covariant and `Send + Sync` whatever `K` is
   (<https://doc.rust-lang.org/nomicon/phantom-data.html>), its traits written by hand since
   derives would bound `K`. It is minted by `Commands::spawn`, `Id::check` and deserialisation,
   through `__private::mint`, never from a bare `u64` (R2.10); a stale handle finds nothing.
3. **Kinds and the entity table** (Change 2). `Entities` is the live set, `(EntityId, KindId)`
   rows kept as a `Column<KindId>` whose stamps go unread: 18 bytes a live entity, against a second
   merge routine. Spawns append and despawns merge as a column's batch does (note 8). It gives
   `Id::check` its kind, the dropped-op rule and restore their liveness, and the hash its first
   subhash. `world!` implements `Kind` for the game's marker types with the number each is given
   (`Ship = 1`), asserted distinct at compile time: numbers are saved, so a kind keeps its number
   for ever and a new one takes the next, as event tags do
   (`crates/hyperion-sim/src/id/event_tags.rs`).
4. **The column's layout** (Change 3, R2.11). Split arrays: `ids` alone serve searches and joins,
   eight to a 64-byte line; `stamps` alone serve change checks; `values` stay apart, so a join walks
   `&[EntityId]` while it hands out `&mut T` from `values`. A row costs 16 bytes plus `T` against
   the spec's 24 plus `T` padded (two ticks and an ID); `added` goes, since a spawn inserts all its
   components at once and each view diffs against what it sent. A zero-sized tag's `values` never
   allocates ("will not allocate", <https://doc.rust-lang.org/std/vec/struct.Vec.html>). Invariants,
   checked by `World::check` after every sync in the tests and by restore: **I1** equal lengths;
   **I2** `ids` strictly increasing; **I3** every row's ID live in `Entities`; **I4** `summary` at
   least every stamp; **I5** a relation's index equals its rows' (target, source) pairs sorted;
   **I6** every ID in the store's own fields below the counter, and a restored counter at most 2⁶³,
   so that it cannot run out (the design review's finding 8); **I7** every kind declared, every
   live relation target of its kind. Capacity: play never shrinks a buffer ("`Vec` will never
   automatically shrink itself"); restore reserves `len + len / 4`; capacity is not state, so the
   game may not read it (R4.28). A hot component pins its size with
   `const _: () = assert!(size_of::<Heat>() == 24);` beside its type, so growth is a reviewed
   change; the store pins `EntityId`, `Option<EntityId>` and `Tick`.
5. **Lookup.** `get` is `binary_search` over `ids`: 14 probes at 10⁴ rows, in 80 KB. No sparse
   index: with IDs never reused, EnTT-style pages are pinned by long-lived IDs, and every merge
   shifts the rows a page or a hash map would point at. G01's S3 counts the lookups (note 21).
6. **Change stamps** (R1.4, R2.3, R2.4, R4.28). A stamp is a `Tick`, one per row, never wrapping
   (Bevy's `u32` tick needs a clamping scan). `World::begin_tick(now)`, which G03's `begin_tick`
   calls, gives every column the session's tick; the store keeps no clock. `Mut` stamps its row on
   `deref_mut`, as Bevy's `Mut`; a sync stamps each row it inserts or replaces. `set` always writes
   (a derived `PartialEq` holds −0.0 equal to +0.0, so skipping the write would leave other bits
   than an assignment) and stamps only a change. `get_mut`, `iter_mut`, `write` and an insert
   set the column's `summary` to `now`, conservatively, so `changed_since(t)` and
   `untouched_since(t)` answer in one comparison when `summary <= t`, and otherwise scan the 8-byte
   stamps. `changed_since(t)` yields the rows stamped after `t`, in ID order, exact for `t` at or
   after the restore tick and every row for an older one. Stamps, summaries and logs are outside
   the snapshot and the hash; restore stamps every row with the snapshot's tick (R2.3). Nothing
   inside `begin_tick` or `finish_tick` reads them, only the view call (R2.4): the game's
   `clippy.toml` bans the three readers and both `buffer_bytes` at their defining paths, and
   `Views::rebuild`'s helpers alone `#[expect]` the readers (R4.28, G03 and G06).
7. **The removal log** (R1.8, R2.3). Each column logs the IDs a sync removes, in order. The log
   holds one tick: `begin_tick` clears it, so it is pruned by ticks alone and the view call keeps
   its shared borrow. `removed_since(t)` is the log for `t = now − 1`, empty for `t >= now`, and
   panics for an older `t`, which no rebuild asks (G06 rebuilds whole then). A row removed and
   inserted again in one tick is in both the log and `changed_since`; views read the log first.
8. **Structural batches, applied in place** (Change 4's merge, R2.11, R4.5). `StructuralBatch<T>` is
   one column's queued ops, `(id, seq, Insert(T) | Remove)`, `seq` a per-batch `u32` reset at each
   sync, so nothing in it is saved. At a sync, per column with ops:
   1. unless `is_sorted_by_key` (Rust 1.82), `sort_unstable_by_key(|op| (op.0, op.1))`: "in-place
      (i.e., does not allocate), and O(n log n) worst-case" (std's slice docs), and equal to a
      stable sort, since `seq` is unique;
   2. each ID's run reduced to its last op; an op on an ID not live after this sync's despawns and
      spawns is dropped and counted in `SyncStats::dropped`, as flecs discards commands on deleted
      entities; the sync's despawns join as removals; a replacement is written in place;
   3. if every remaining op inserts above the last ID, push (spawns always take this path);
   4. otherwise, from `p = ids.partition_point(|id| *id < first)`: (a) removals, as every despawn's
      are, go first, in one pass however many runs they make, each kept row above the first moving
      once: `values` and `stamps` by `rotate_left`, each stretch of kept rows rotated under the
      block removed so far, which then leaves by one `drain(i..j)`, so that the rows above it move
      by that drain's one memmove and one removed run goes by the drain alone, as before C1 (so a
      `keep` column's values reach `kept` in ID order, note 10), or, where those rotations would
      move more removed rows again than the removal spans, `values` and `stamps` by one `extract_if`
      each over that span (L16.1), and `ids` and a relation's index by `copy_within` (the design
      review's C1, with L15.2's fix); (b) then middle inserts, moving each unchanged row once: the
      `Copy` arrays (`ids`, `stamps`, a relation's index, `Entities`' kinds) in place from the back
      (`resize` by the inserts, then `copy_within` each run to its final place, highest first, the
      inserts written between), and `values` through its tail, drained once
      (`let mut rest = tail.drain(..)`, each run `values.extend(rest.by_ref().take(len))`), since a
      `Drain` dropped run by run would move the rest of the tail each time (review-ecs-design-r2 11,
      R6.7). Inserted rows take the stamp `now`; removed IDs go to the log.

   Cost: one branch for a sync with nothing pending (note 9), O(b) for appends, otherwise
   O(log n + (n − p) + b): each kept row moves once, and removed rows are moved again at most as
   many times as the removal spans rows (L16.1). No scratch but `values`' tail.
   IDs only grow, so short-lived entities sit at each column's tail and churn moves only them; the
   worst case, the oldest entity of a 10⁴-row column despawned, moves its 400 KB once, in place.
   Tombstones are G01's S2 (note 21), measured on a battle case of four old-row despawns at four
   syncs a tick (R4.6).

9. **Sync points** (R2.8). `World::sync` applies `commands`: G03 calls it after step 1's commands,
   after each event handler, after each lattice point at which something is stepped and once in step
   4, so a spawn at t is visible to every event and point after t at any rate. An empty sync costs
   one branch: `Commands` hands each group's batch out through an accessor (`commands.ship()`) that
   marks it touched, as `spawn`, `despawn` and T11's `apply_patch` do, and a sync of an untouched
   `Commands` empties `despawned` and `spawned` and returns, so both always hold this sync's sets;
   `begin_tick` empties them too, so none crosses a tick and a restored world matches a running one
   (two `clear`s: the idle cost stays a branch and two stores). An entity is visible from the sync
   after its spawn. Between ticks `commands` is empty: `snapshot` panics otherwise.
10. **Spawn, despawn, and what they carry** (O1; review-ecs-design 2, 3). A group's line in `world!`
    may name the kinds it attaches to (`livery: Livery for [Ship]`), and the group's file implements
    `Attach<K>` for each, inserting its components' starting values; a group named for a kind it has
    no `Attach` for fails to compile. The `for [Kind, …]` list is optional: a group without one
    attaches to no kind, and `Commands::spawn` queues none of its values (G03's `Core`). A group
    whose starting values do not depend on the kind implements `Attach` once,
    `impl<K: Kind> Attach<K> for MotionTiers`, and may name a kind set: `world!` takes named sets,
    `sets { craft: [Ship] }` (G03's), each written once as a constant list of `KindId`s, and a group
    line `motion_tiers: MotionTiers for craft` attaches to every kind in it, which needs the blanket
    impl. A new craft kind is then one token in `craft` (G10's `TestCourier`), with no edit of any
    group's line (review-ecs-design-r3 16, R7.3). `Commands::spawn(init)` allocates the ID, records
    `(id, K::ID)`, queues every attached group's values in declaration order (a dispatch on the
    kind's constant number, which each group's list writes and the optimiser folds), then calls
    `Init::queue`, which holds only what its spawner must choose; `let ShipInit { motion } = self;`
    in `queue` makes a forgotten field a compile error. A caller wanting other values inserts them
    in the same span and wins by the last-op rule (note 8), so a plan adds its kind-wide group with
    one `world!` line and no edit of another plan's `Init` or spawn sites. One generic
    `Commands::spawn` stands in for the spec's spawn function per kind (a brainstorm correction,
    Risks). `despawn` takes any `EntityId`, since joins yield untyped IDs; play's reactions to a
    despawn run after the sync, over `despawned()` and the `keep` columns (R7.4). At a sync the
    queued despawns are sorted and deduplicated, their dead IDs (neither live nor spawned in the
    span) dropped and counted, and the rest closed over the `Cascade` relations (note 11), removed
    from `Entities` and fed to every column as removals (decide-5). A column marked `=> keep` in
    `columns!` (`history: TrajectoryHistory => keep`) has that sync move each despawned row's value,
    cascades included, into its `kept` buffer in ID order, which `take_despawned` drains. A row
    despawned in a span is kept whatever else that span queued for it: its value as the sync found
    it, the span's other ops on the dead ID being dropped (note 8). A touched sync panics, naming
    the column, if a `keep` column still holds values when it starts; an untouched one stays note
    9's branch, so an untaken value is refused at the next touched sync or at `snapshot` (decide-4).
    Every kept value is taken by G03's sync wrapper, after every sync and step 4's too, before the
    next sync, so a missing reaction fails at once rather than at a save tick; `snapshot` panics
    likewise while one holds a value. These are play state the sync made, read in the same span,
    neither stamps nor the views' log, so R2.4 stands. `World::despawned` keeps this sync's closed
    despawn set, its span's own spawns included, and `World::spawned` this sync's spawns live after
    it, both in reused buffers (note 9), for G03's `cancel_owned` (R2.7), G10's keys and G09's
    `LightJoin` after the sync; an entity spawned and despawned in one span is in `despawned()`
    alone and leaves no kept value (decide-5). All of this is static code the macros write, not
    hooks or observers (spec:459-460).
11. **Relations** (R2.9; research §2.6). A relation is a component whose type implements `Relation`:
    its target kind, its `ON_TARGET_DESPAWN` policy and `target()`. It lives in a group's
    `relations { }` section as a `RelationColumn<R>`, which offers no `Mut` and no `Write`, so
    nothing re-targets it behind its index; re-targeting is a remove and an insert. The index is a
    sorted `Vec<(target, source)>`, updated from the same batch by note 8's merge: a new ship's
    parts append, and a part on an old ship is a middle insert merged in place from the back;
    `sources_of` is a `partition_point` range, one slice in source order. Policies, as flecs's
    `OnDeleteTarget`: `Cascade` despawns the sources, closed in sorted order before any column
    applies; `Unlink` removes the relation and keeps the source; `Forbid` panics naming both IDs if
    a source outlives the sync: one despawned in the same sync is spared, one the span only unlinks
    or re-targets is not, so a mooring is released a sync before its target goes (decide-5).
    `Unlink` removes, after the last-op reduction, the relation of each live source with no op of
    its own in the span, so a re-target queued in the span stands; restore accepts a dead target
    below the counter as a stale handle (R2.10), whose later despawn is dropped (decide-5). The plan
    that declares a relation chooses its policy (R2.9); `PartOf`'s is `Cascade` (spec:457-458); a
    cascaded craft's `keep` values reach `kept` as a despawned one's do (note 10). The closure
    follows the index as the sync found it and, each round, every insert the span queued into a
    `Cascade` relation whose target is in the set, so a part spawned or re-targeted onto a ship
    despawned in its span goes with it (spec:457-458; decide-5); any other insert whose target is
    not live after the sync, or is live and of another kind (a forged handle, which `check` and
    restore refuse; the same search), is dropped and counted before the last-op rule (L4.10). A
    relation column hashes and snapshots as a plain column; its index is rebuilt on restore in
    O(n log n).
12. **Joins** (Change 5, R2.11, R3.6, R4.7). Leapfrog over the required terms (Veldhuizen's
    leapfrog triejoin in one variable): the candidate is the largest head, each required term
    gallops to it, and when all agree the excluded terms are probed (a match skips the candidate),
    then the optional ones, and the row is yielded. The loop is a named iterator, which keeps no ID
    from row to row: the leading term's own position (a hidden `Lead`) says where it goes on (the
    design review's C2). A gallop's first probe is the next row, so equal
    lengths cost about a merge, and a 20-row tag against 10⁴ rows some 20 × log₂ 500 comparisons
    where a merge-walk makes 10⁴: O(Σₖ m log(nₖ / m)) for m matches. A `Write` advances
    `values.iter_mut()` and `stamps.iter_mut()` by `next` to the next row and `nth` past rows it
    skips, O(1) on a slice iterator
    (`post_inc_start`, `library/core/src/slice/iter/macros.rs`), so items borrow for the join's
    lifetime with no GAT and no `unsafe`. The first term drives and must be `Required` (sealed: a
    column or a `Write`), a trait error that `cargo check` reports, where an inline `const` fails
    only at monomorphisation (rust-lang/rust#99682); a column read and written in one join fails the
    borrow checker. Order is strictly increasing `EntityId`. Equal `ids` get no path of their
    own (rule c, note 21).
13. **The event queue** (R2.7, R3.31, R4.13). `entries` is a `BTreeMap` on `(at, seq)`; `by_owner` a
    `BTreeMap` on `(owner, seq)` holding `at`, so `cancel_owned` is one range of it. `schedule`,
    `cancel`, `pop_due` and `next_time` are O(log n) (`first_entry`, Rust 1.66); `cancel_owned` O(m
    log n). A stale handle cancels nothing and returns `false`. Same-time events pop in `seq` order,
    a saved counter, so the order is total. The snapshot is the live entries in key order and
    `next_seq`; `by_owner` is rebuilt, and restore refuses entries out of `(at, seq)` order or with
    a repeated `seq` (`Order`), a `seq` at or above `next_seq` (`Counter`) and an owner at or above
    the counter (`Counter`, naming it) (R2.10; decide-4), and a `next_seq` past 2⁶³ (`Counter`), so
    that a restored counter cannot run out (the design review's finding 8). The game keys the queue
    by its own `EventTime` (R3.31), so the snapshot and every saved `EventHandle<EventTime>` take
    the store's serde and `Canonical`; a saved handle is restored as IDs are, and a stale one
    cancels nothing. With exact removal the queue stays at its live size. A B-tree node holds B − 1
    to 2B − 1 entries ("we reduce the number of allocations by a factor of B",
    <https://doc.rust-lang.org/std/collections/struct.BTreeMap.html>), so schedule and cancel
    allocate and free a node now and then: the store's one allocation in steady state.
14. **`columns!` and `world!`** (Change 8, R2.11, R4.10). `columns!` writes a group's struct of
    `Column` and `RelationColumn` fields, its batch and snapshot structs (and T11's row and patch),
    each named in the call (`macro_rules!` cannot make a name; the snapshot and T11's patch take the
    caller's attributes, the game's serde derives), and its `__private::ColumnSet` impl, statically
    dispatched; a relation's steps sit behind `__private::RelationSteps`, a hidden trait called by
    path, its bounds stated once, as `ColumnSet` (decide-4). Its sections are the columns,
    `relations { }`, `out_of_rows { }` (note 23) and `scratch { flows: Scratch<HeatFlow> }`; a
    column in any section may be marked `=> keep` (note 10). A group may hold a `scratch { }`
    section alone, so a system that only reads a group's columns takes them by `&` and its
    temporaries' group by `&mut` (review-ecs-design-r3 17). `Scratch::cleared` clears and keeps the
    capacity, so nothing survives from one use to the next by construction and load identity holds;
    sync, snapshot, restore, `check`, rows and the hash skip it, `buffer_bytes` counts it, and its
    capacity, like a column's, is not state (note 4; O1; review-ecs-design 6). `world!` takes the
    three world names, the kinds and the groups, each with an optional `for [Kind, …]` list (without
    one, no kind attaches the group: note 10), and writes `World`, `Commands`, `WorldSnapshot`,
    T11's `Row` and `RowPatch`, the `Kind` impls and the rest of Provides, in declaration order,
    which is output (the hash's order). A gameplay plan owns a group file and adds one line to
    `world!`, with no `cfg` on it (R3.23). A session-wide singleton is a one-row column on an entity
    of a `Session` kind, as Bevy 0.19 made resources components (spec:182-183), so no plan edits
    `Game` for one. A system takes the groups it touches, as the fixture world's does:
    `fn heat(ship: &mut ShipSystems, core: &Core, commands: &mut Commands)`, scheduled by a
    non-capturing closure (`|w| heat(&mut w.ship, &w.core, &mut w.commands)`) that coerces to a
    function pointer; its temporaries are its group's `Scratch`, and the compiler checks every
    borrow, with no `RefCell`, `Any` or `TypeId`. By the orphan rules the game cannot give the sim's
    types `Canonical` or serde's traits, so a column's type is the game's, wrapping or mapping a sim
    type (`canonical!`'s `=>`). Expanded in `hyperion-game`, the macros are external and Clippy
    skips most lints, so the store's unit tests expand both over a fixture world, local and linted.
    No proc-macro crate, no `syn`. A `Relation` in a `columns { }` section, where it would have no
    index and no policy, fails to compile (the design review's finding 5).
15. **Snapshot and restore** (R2.2, R2.3, R2.10, R4.13). `World::snapshot` copies each column's
    `ids` and `values` (a memcpy for `Copy` values: some 0.4 ms for 4 MB, an estimate), the entity
    table and the counter; no stamps, logs or indexes. The game's writer serialises it, never the
    sim thread. `World::restore(snapshot, now)` checks I1 to I7, refusing a counter past 2⁶³ (the
    design review's finding 8), any ID at or above the counter in the store's own fields and a live
    relation target of another kind, but accepting a stale handle in a value (R2.10); it rebuilds
    the indexes, stamps every row with `now` and reserves headroom. The store's plain snapshot types
    derive serde with `deny_unknown_fields`; every snapshot type is `Clone`, `Send` and, bounded on
    its parameters, `PartialEq` (R6.7), and the generated ones take the caller's attributes.
    `snapshot` panics while commands are pending or a `keep` column holds a value. `Column`, `World`
    and the other live structures never derive serde (R2.2). The saved form is G05's, pinned by its
    wire-form test.
16. **The canonical hash** (R2.11). `Canonicaliser` takes `u64` words, never `usize`: word i goes to
    lane i mod 4, `l = (l ^ w).wrapping_mul(M); l ^= l >> 32`, with M = `0x9E37_79B9_7F4A_7C15`
    (⌊2⁶⁴/φ⌋, odd), the lanes starting at π's first four 64-bit fraction words
    (`0x243F_6A88_85A3_08D3`, `0x1319_8A2E_0370_7344`, `0xA409_3822_299F_31D0`,
    `0x082E_FA98_EC4E_6C89`); `finish` folds the word count and the lanes in lane order through
    MurmurHash3's `fmix64`. Four independent chains hide the multiply's latency, where base's FNV-1a
    (`crates/hyperion-base/src/rng/domain_tag.rs:110`) takes a multiply a byte. `f64` is its bits,
    so −0.0 and +0.0 differ, but every NaN hashes as `0x7ff8_0000_0000_0000`, since a NaN's bits are
    the target's choice (the skill's "Hazards across targets"; the testkit's `f64_word_digest` does
    the same, `golden.rs:399-406`). Each column has a subhash, of its row count and then each ID and
    value; `World`'s walk feeds the entity table's subhash, the counter and every column's subhash
    in declaration order, and `column_hashes` names the column a failing replay diverges in. The mix
    detects divergence; it is no equality test, since flipping bit 63 of a word and bits 63 and 31
    of its lane's next word cancel, so rows compare by words (note 23). Known-answer tests pin it on
    native and wasip1. The float-bit ban stays in the crate's `clippy.toml`, its reason naming
    `Canonicaliser::f64`, whose `#[expect(clippy::disallowed_methods, reason = …)]` is the one
    exception (spec:666-670). An enum hashes by `canonical!`'s `enum` form, each variant's number
    given, asserted distinct and fed before its fields (the design review's finding 4).
17. **Speed rules for the store's code.** Loops over zipped slices; where an index loop remains,
    one `assert_eq!` of the lengths before it, never `debug_assert!`, which tells the optimiser
    nothing in release. `#[inline]` on small public non-generic functions, since automatic
    cross-crate inlining takes only those whose MIR "does not contain any calls or asserts"
    (<https://github.com/rust-lang/rust/pull/116505>, Rust 1.75); generic code compiles where it is
    instantiated, so the game's opt-level matters most (note 22). A join's `next` and its terms'
    steps are `#[inline(always)]`, which a closure can't carry: left to the inliner, an unrelated
    edit moved the spike's `heat` from 48 to 68 µs (the design review's C2), so `join.rs` alone
    expects `clippy::inline_always`, with that reason. No `target_feature`: the crate
    joins `NO_TARGET_FEATURE_CRATES`. `f64::min` and `f64::max` are banned (R4.29).
18. **Allocations in steady state** (R4.5, R4.8). Target: none a tick beyond amortised growth, and
    B-tree nodes.

    | Buffer                                         | Grows when                   | Released   |
    | ---------------------------------------------- | ---------------------------- | ---------- |
    | A column's `ids`, `stamps`, `values`           | its rows pass capacity       | never      |
    | A column's `values` tail                       | only after a middle insert   | never      |
    | A column's removal log; a `keep` column's kept | a tick's or sync's pass it   | never      |
    | A `StructuralBatch`'s ops                      | a span's ops pass it         | never      |
    | `Commands`' spawns, despawns; the last sync's  | a sync's pass them           | never      |
    | A relation's index                             | its rows pass it             | never      |
    | A group's `Scratch`                            | a system's use passes it     | never      |
    | The event queue's B-tree nodes                 | a node splits                | on merges  |
    | A snapshot                                     | every save: one copy of rows | at drop    |
    | The canonicaliser                              | never: four lanes            | not at all |

    Removals and the `Copy` arrays' middle inserts move in place, so no batch takes scratch but
    `values`' tail (note 8). `buffer_bytes` sums every buffer's reserved bytes (a zero-sized type's
    count none), and T4.b's plateau test asserts it unchanged over 10 s of steady churn after 2 s of
    warm-up. That test cannot see a buffer allocated and freed within a sync: if G01's K5 shows
    dhat's `#[global_allocator]` building under `unsafe_code = "forbid"`, T4.b adds
    `tests/allocations.rs`, asserting no block allocated over 640 steady churn ticks outside the
    queue and the queue's under a stated bound, with dhat 0.3.3 in `[workspace.dependencies]`, and
    the dev-dependency and the test under `cfg(not(target_family = "wasm"))` unless K5's wasip1 run
    passed (R6.7; it built there, but dhat 0.3.3 panics at its first profiled allocation, so the
    gate stands: decide-4); if not, this blind spot stands, and G01's S8 (DHAT on a pod) is its
    check.

19. **No line budget** (Decision 10, superseding Decisions 8 and 9 on the limit and O2;
    decide-6). Lines of code gate nothing: the store has no budget test, and no task records
    its line count. Its scope is held by the feature list (spec:354-358; R1.1): each later
    task builds an item of it for a consumer G03 to G10 name, and an addition beyond it, as
    R3.5's rows and R4.13's serde were, is a ruling's. G01's report gives the cut's lines (its
    L5) as a figure. Decision 8's remedies stay (O1).
20. **Errors and panics.** `RestoreError`, the name G05 consumes, is the crate's one error: restore
    of the world and of the queue, and `World::check`. It names the column (or "entities",
    "events"), the `Invariant` and the ID; its `Display` is lowercase with no full stop. Panics are
    bugs, each stated under `# Panics`: `begin_tick` with a tick not after the last; `removed_since`
    for an older tick (R2.3); `snapshot` with commands pending or a `keep` column holding a value;
    the world's hash (`Canonical for World`) with commands pending or a `keep` column or relation
    holding a value, as `snapshot` (the design review's finding 9), and `World::column_hashes` with
    such a value; a touched `sync` starting with a `keep` value undrained, or given a column of
    another world, whose tick is not the live table's (the design review's finding 6);
    `take_despawned` on a column not marked `keep`; a `Forbid` relation's target despawned while a
    source that outlives the sync names it; `Tick::next` and `EntityAllocator::allocate` past
    `u64::MAX`, unreachable (9 × 10⁹ years at 64 Hz; 5.8 × 10⁸ years at 10³ spawns a second), as
    `expect`s.
21. **The measured choices** (R2.5, R2.6, R3.3, R4.6, R4.7, R6.7). G01's primary cut (its Design
    note 5) is notes 2 to 20 and 22, each "measure" verdict at its primary side. G02 departs from it
    only by G01's rules (its Design note 6), fixed before G01 measured and applied at this plan's
    re-validation against the report (L10.4), with the outcome the report gives each ("What G02
    takes"):

    | Note | Primary              | Alternative             | G01's figure: taken if             | The report                     |
    | ---- | -------------------- | ----------------------- | ---------------------------------- | ------------------------------ |
    | 8    | Removal pass, merge  | Tombstones              | S2: rule d                         | not fired: 0.145 ms of 0.4     |
    | 15   | Clone snapshots      | `Arc` copy-on-write     | S6: rule e                         | not fired: 0.277 ms of 1       |
    | 12   | Galloping seeks      | Linear seeks            | S1: rule a                         | not taken: 1.024, its line 1.1 |
    | 12   | Leapfrog alone       | The equal-ids path      | S1's dense case: rule c            | **taken**: 1.970, its line 1.5 |
    | 6    | A summary a column   | 256-row block summaries | S4: scans and saving over 0.2 ms   | not fired: 0.001 ms            |
    | 13   | `BTreeMap` queue     | Heap, skipping keys     | S5: rule b                         | not taken: 1.257, its line 2   |
    | 16   | Four lanes, uncached | One lane                | S7: never; over 0.5 ms, a finding  | 0.077 ms: none                 |
    | 4    | Split arrays         | Tuples                  | S9: never; recorded                | split ahead: 0.91              |
    | 5    | Binary search        | `position_from`         | S3: rule f                         | not fired: 0.096 ms of 0.4     |
    | 18   | No allocation        | None                    | S8: never; any extra, a finding    | none a tick                    |
    | 19   | No line budget       | None                    | S10: never; a figure (Decision 10) | a figure                       |

    Only rule c would have changed the store: read again with C2's loop, its equal-ids path was
    built and then left out by its keep test (L13.1, L15.1; Risks). No trigger fired, so T12 built
    nothing.

    The rules are G01's note 6's: a (S1, linear seeks below the crossover if galloping takes
    over 1.1 times linear at k = 10⁴), b (S5, the heap if the map costs over twice it and over
    0.2 ms a tick), c (the dense case: the equal-ids path if the leapfrog `join3` takes over 1.5
    times a zip, R4.7; 1.970 on the cut, and read once more on the store as built if the design
    review's C2 replaces the loop, L13.1), d (S2: the p99 of a tick's syncs summed over 0.4 ms on
    the battle case, tombstones compacted in step 4's sync, R4.6), e (S6: the median run's mean
    snapshot over 1 ms) and f (S3: over 0.4 ms a tick, `Column::position_from`, the joins' gallop
    from a position the caller holds, if `spike-alt` shows it saving over 0.2 ms on S3's phases,
    R6.7). A triggered variant is taken only if lower by more than 10% (R3.3), on its speed alone
    (Decision 10); it replaces the primary in its note, S2 and S6 both if both are taken, a store
    file both replace merged at this re-validation and the two timed together by T7's bench; a
    finding goes to the Risks.

22. **Adopt verdicts taken in another form, or left.** The tuple `Join` up to arity six becomes
    `join2` to `join4` (the README's names; R3.6): no plan of G03 to G10 joins five terms, and a
    further arity is one line of the same macro, added with its consumer. The forward-seek `Cursor`
    is left: no plan of G03 to G10 consumes one (R1.1) and the joins gallop already; S3's rule f,
    which would have added `position_from`, did not fire (note 21), and a plan that needs a cursor
    builds it over the gallop. The game's `opt-level = 2` is G03's; the store sets its own. Pinned
    sizes are the component author's (note 4). The fork-join's rows are `ids()` and `values()`
    alone. The log is cleared by `begin_tick`, not the view call (R2.3), and the stamp is `Tick`,
    not a `Stamp` (R1.4).
23. **Rows and patches** (a later series', with T11, L12.2; R3.5; G10's demotion deltas). Only
    `world!` knows every column, so a delta written per kind by hand would silently lose a column
    added later. `World::row` clones an entity's value from every rowed column: each column but
    those a group's `out_of_rows { }` section names (G08's `MotionEvents`, every column of G09's
    `relativity` group, each declared there by the task that adds it, R6.2), the relations and
    `Scratch`. `Row`'s fields are public `Option<T>` with `Default`, so a content definition builds
    one. `patch_from` compares each column's value with the base's by their canonical words exactly,
    through `__private`'s `Canonicaliser::recording` into two `Vec<u64>`s (R6.7), on demotion's cold
    path, so a float's bits decide, −0.0 differs from +0.0 and no collision hides a change (note
    16). A changed or added column is set, a removed one cleared, an equal one left; `RowPatch`
    takes the caller's attributes (serde) and has `Canonical`. `apply_patch` queues the inserts and
    removals, applied at the next sync. `links_outside(set)`, over a sorted set and every relation
    column, names the first relation row, in declaration then ID order, that links a member to or
    from an entity outside it. Rows read and queue only: they move no hash.

## Tasks

### G02.T1.a The crate, its plumbing, `Tick` and `EntityId`

Size M. `crates/hyperion-ecs/` with `Cargo.toml` (no dependency; `[lints] workspace = true`),
`clippy.toml` (the shared bans, self-contained as base's is, the float-bit bans' reason naming
`Canonicaliser::f64`, and `f64::min` and `f64::max` banned, "not exact at a signed zero; use
`hyperion_base::math::{min, max}`", R4.29), `src/lib.rs`, `src/tick.rs` and `src/entity.rs`
(`EntityId`, `EntityAllocator`). Plumbing: the root `Cargo.toml`'s `[workspace.dependencies]`
(`:15`) and `[profile.dev.package.hyperion-ecs] opt-level = 2` beside the game's (`:168`); the
`justfile`'s `wasip1_crates` (`:826`); `NO_TARGET_FEATURE_CRATES` in
`crates/hyperion-testkit/tests/clippy_bans.rs` (`:271`), five with the store; `RUST_READERS`'
sources row in `tools/smart-ci/smart_ci.py` (`:117`) gaining `ecs`; `DETERMINISM_CRATES` in
`.claude/skills/validate/scripts/select_checks.py` (`:64-65`); `.claude/rules/rust-dev.md`'s crate
boundaries (`:45-48`), library crates (`:59`) and cross-target list (`:105-108`);
`.claude/skills/sim-determinism/SKILL.md`'s description, `paths:` and opening (`:3-11`,
`:24-27`); `.claude/skills/implement-task/SKILL.md`'s "Simulation code" (`:112-115`);
`.claude/agents/rust-reviewer.md`'s "Crate boundaries" (`:38-42`);
`.claude/agents/determinism-auditor.md`'s description (`:3`) and its `clippy.toml` files, seven
with the store's (`:24-30`); `.claude/skills/review-changes/SKILL.md`'s routing (`:53-58`);
`docs/development/checks.md`'s wasip1 crates (`:59`). G03.T2.a added `hyperion-game` to each list
first (L1.1).

- Tests: `tick.rs`: `ticks_count_up_from_zero`, `next_panics_past_the_last_tick`.
  `entity.rs`: `ids_start_at_one_and_never_repeat`, `an_optional_id_takes_eight_bytes`,
  `the_allocator_resumes_at_its_saved_next`. The testkit's `no_target_feature_attributes` and
  `every_determinism_crate_has_its_own_clippy_toml` cover the crate.
- Accept: `cargo test -p hyperion-ecs` and `cargo test -p hyperion-testkit --test clippy_bans`
  pass; `just smart-ci` passes, its plan running the store's wasip1 suite; `just ci` passes.
  _Built 2026-12-15 on the held branch (L1.1)._

### G02.T1.b The `serde` feature

Size S. The `serde` feature (`dep:serde`, off by default; `serde_json` a dev-dependency) and the
hand-written hex forms of `EntityId` and `Tick`.

- Tests: `entity.rs` and `tick.rs` (feature `serde`):
  `an_id_serialises_as_sixteen_lowercase_hex_digits`, `zero_and_malformed_ids_are_refused`,
  `a_tick_serialises_as_sixteen_lowercase_hex_digits`.
- Accept: `cargo test -p hyperion-ecs` and `cargo test -p hyperion-ecs --features serde` pass;
  `just smart-ci` passes. _Built 2026-12-15 on the held branch (L1.1)._

### G02.T1.c The suite both ways in `just ci`

Size M. `just ci` runs the store's suite alone without the feature and with it, natively and on
wasip1 (R2.2): one `justfile` selection, run in `ci`'s locked phase and built in its main phase;
`tools/smart-ci/smart_ci.py`'s `CI_STEPS` (`:243`) and `CI_PHASES` (`:272`), with the step chosen
for a change reaching `crates/hyperion-ecs/`; `test_smart_ci.py`, which holds the table to the
justfile both ways; the step in `docs/development/checks.md`.

- Tests: `test_smart_ci.py`: the store's step planned for a change under `crates/hyperion-ecs/`
  and for none elsewhere; `ci` and smart-ci agreeing on the new step.
- Accept: `just smart-ci --plan` lists the step for a change to `crates/hyperion-ecs/src/lib.rs`;
  `just ci` passes. _Built 2026-12-15 on the held branch (L1.1)._

### G02.T2 The column, `Mut`, kinds and handles

Size M. `src/column.rs` (`Column`, `Mut`, reads, `iter_mut`, the summary, `buffer_bytes`, a
crate-private constructor from sorted rows), `src/entity.rs` (`KindId`, `Kind`, `Id<K>` with its
hand impls and serde, `Entities`), `src/error.rs` (`RestoreError`, `Invariant`) (notes 2 to 6, 20).

- Tests: `column.rs`: `rows_stay_in_id_order`, `get_searches_and_a_stale_id_finds_nothing`,
  `deref_mut_stamps_the_row_and_a_read_does_not`, `iter_mut_marks_the_summary`,
  `a_tag_column_reserves_no_value_bytes`, `check_names_each_broken_invariant`. `entity.rs`:
  `check_mints_only_the_live_kind`, `an_id_is_send_and_sync_for_any_kind`,
  `id_traits_need_no_bound_on_the_kind`, `an_id_serialises_as_its_entity_id` (feature).
- Accept: `cargo test -p hyperion-ecs` and `cargo test -p hyperion-ecs --features serde` pass;
  `just smart-ci` passes. _Built 2026-12-15 on the held branch (L1.1)._

### G02.T3 Structural batches, applied in place

Size M. `src/batch.rs` (`StructuralBatch`, `SyncStats`, the sort, reduction and dropped ops),
`src/column.rs` (the append path, removals in one pass, their block by one `drain` or, many and
scattered, by one `extract_if`, middle inserts in place from the back for the `Copy` arrays and
through one drained tail for `values`, the removal log), `src/entity.rs` (`Entities` applied through
the same merge); `hyperion-testkit` joins as a dev-dependency, for `Lcg` (notes 7, 8, 18). The merge
needs no buffer from the world.

- Tests: `batch.rs`: `spawns_take_the_append_path`, `the_last_op_on_an_id_wins`,
  `ops_on_dead_ids_are_dropped_and_counted`, `a_removal_only_batch_takes_no_scratch`
  (`buffer_bytes` unchanged), `a_merge_moves_only_the_tail_from_the_first_change`,
  `middle_inserts_merge_in_place_from_the_back`, `removals_are_logged_in_order`,
  `columns_agree_with_a_btreemap_over_random_batches` (64 seeds of `Lcg`, mixed appends, middle
  inserts, replacements and removals over several syncs, I1 to I4 after each).
- Accept: `cargo test -p hyperion-ecs` passes; `just smart-ci` passes. _Built 2026-12-15 on the held branch (L1.1)._

### G02.T4.a `columns!`, `world!`, spawn, despawn and sync

Size L, a day. `src/world.rs` (`columns!`, `world!`, `Init`, `__private`'s `ColumnSet`, `mint`
and `distinct`, the batch accessors, the despawn path, `begin_tick`, `sync`,
`despawned`, `check`) and its test module's fixture world (three kinds, two groups, a tag, and a
system over the groups it touches, note 14) (notes 3, 9, 10, 14).

- Tests: `world.rs`: `a_spawn_mints_its_kinds_handle_and_shows_at_the_next_sync`,
  `a_despawn_leaves_no_row_in_any_column`, `an_untouched_sync_returns_at_once`,
  `begin_tick_clears_the_removal_logs`, `begin_tick_panics_on_an_older_tick`,
  `despawned_holds_the_last_syncs_closed_set`, `a_system_over_its_groups_schedules_as_a_fn`,
  `worlds_agree_with_a_reference_over_random_syncs` (spawns, despawns, inserts and removals over
  64 seeds, `check` after every sync); doctest: `kinds_sharing_a_number_fail_to_compile`
  (`compile_fail`).
- Accept: `cargo test -p hyperion-ecs` and
  `cargo clippy -p hyperion-ecs --all-targets -- -D warnings` (the macros linted where local)
  pass; `just smart-ci` passes. _Built 2026-12-15 on the held branch (L1.1)._

### G02.T4.b Snapshot and restore

Size M. `World::snapshot` and `restore` with `WorldSnapshot`'s attributes, `ColumnSnapshot`,
`EntitiesSnapshot`, their `Clone` and bounded `PartialEq` (R6.7), restore's checks and headroom,
`buffer_bytes` over the world; if G01's K5 builds, `tests/allocations.rs` with dhat 0.3.3 a
reviewed dev-dependency, in `[workspace.dependencies]` and gated as note 18 says (notes 15, 18).

- Tests: `world.rs`: `snapshot_restore_snapshot_is_equal`, `restore_refuses_each_broken_invariant`,
  `restore_refuses_an_id_at_or_above_the_counter`, `restore_accepts_a_stale_handle_in_a_value`,
  `restore_stamps_every_row_with_its_tick`, `restore_reserves_a_quarter_more`,
  `a_snapshot_with_pending_commands_panics`, `steady_churn_reaches_a_buffer_plateau`,
  `a_world_snapshot_round_trips_through_json` (feature); `tests/allocations.rs` (if K5 builds):
  `steady_churn_allocates_only_queue_nodes`.
- Accept: `cargo test -p hyperion-ecs` and `cargo test -p hyperion-ecs --features serde` pass;
  `just smart-ci` passes. _Built 2026-12-15 on the held branch (L1.1)._

### G02.T4.c Attached groups, kept columns and scratch

Size M. For G03's kinds, G09's retired histories and the gameplay plans' systems
(O1), in G01's files (R7.3). `src/world/attach.rs`: `Attach<K>`, `world!`'s `for [Kind, …]` and
`for set` on a group's line and each group's kind dispatch, the kind sets, `Commands::spawn`
attaching before `Init::queue`, `World::spawned` and its emptying at every sync and `begin_tick`.
`src/column/keep.rs`: `columns!`' `=> keep` mark, `kept`, `take_despawned`, the sync's move of
despawned values. `src/scratch.rs`: `Scratch` and `columns!`' `scratch { }` section (notes 10,
14, 15, 18).

- Tests: `world.rs`: `an_attached_group_fills_every_spawn_and_an_insert_overrides_it`,
  `a_group_without_a_for_list_attaches_to_no_kind`,
  `a_group_attached_to_a_set_fills_every_kind_in_it`,
  `spawned_holds_this_syncs_spawns_with_their_kinds`,
  `spawned_leaves_out_an_entity_despawned_in_its_span`,
  `an_untouched_sync_empties_spawned_and_despawned`, `begin_tick_empties_spawned_and_despawned`,
  `a_kept_column_hands_over_its_despawned_values`, `an_explicit_remove_is_not_kept`,
  `a_row_removed_and_despawned_in_one_span_is_kept`,
  `an_untaken_kept_value_panics_at_the_next_sync`, `a_snapshot_with_kept_values_panics`,
  `take_despawned_panics_on_a_column_not_kept`,
  `scratch_is_cleared_at_each_use_and_skipped_by_snapshot`, `a_scratch_only_group_compiles`;
  doctest: `a_group_attached_to_a_kind_without_attach_fails` (`compile_fail`).
- Accept: `cargo test -p hyperion-ecs` passes; `just smart-ci` passes. _Built 2026-12-15 on the
  held branch (L1.1)._

### G02.T5 The canonicaliser and the state hash

Size M. `src/canon.rs` (`Canonicaliser`, `StateHash`, `Canonical` and its impls, `canonical!`)
and `src/canon/serde.rs` (`StateHash`'s serde, R4.13); `world!`'s walk, `Canonical for World` and
`column_hashes` (note 16; R5.2).

- Tests: `canon.rs`: `known_answers` (fixed word sequences and floats against pinned hashes, which
  `just ci` runs on native and wasip1), `each_word_and_its_position_move_the_hash`,
  `minus_zero_and_zero_differ_and_every_nan_hashes_alike`, `a_length_separates_adjacent_slices`.
  `canon/serde.rs` (feature): `a_state_hash_serialises_as_sixteen_hex_digits`. `world.rs`:
  `the_hash_survives_snapshot_and_restore`, `the_hash_ignores_stamps_logs_and_scratch`,
  `column_hashes_name_the_column_that_differs`, `a_hash_with_pending_commands_panics`; doctest:
  `canonical_without_a_field_fails` (`compile_fail`).
- Accept: `cargo test -p hyperion-ecs` and `cargo test -p hyperion-ecs --features serde` pass;
  `just smart-ci` passes, its wasip1 run of the known answers included. _Built 2026-12-15 on the
  held branch (L1.1)._

### G02.T6 The event queue

Size M. `src/event.rs`: the queue, `EventSeq` and `EventHandle`; `src/event/serde.rs`: their
serde, `EventHandle`'s `Canonical` and the snapshot's serde (R4.13) (notes 13 and 20; R5.2).

- Tests: `event.rs`: `events_pop_in_time_then_seq_order`, `pop_due_stops_after_its_bound`,
  `cancel_removes_exactly_and_a_stale_handle_returns_false`,
  `cancel_owned_removes_every_event_of_its_owner`, `the_queue_agrees_with_a_sorted_vec` (64 seeds
  of schedule, cancel, `cancel_owned` and pops), `snapshot_restore_keeps_order_and_next_seq`,
  `restore_refuses_an_owner_at_or_above_the_counter` (with the order, repeat and `next_seq`
  refusals), `the_hash_covers_the_live_entries_alone`.
  `event/serde.rs`: `a_handle_hashes_its_key_then_its_seq`,
  `a_saved_handle_round_trips_and_a_stale_one_cancels_nothing` (feature).
- Accept: `cargo test -p hyperion-ecs` and `cargo test -p hyperion-ecs --features serde` pass;
  `just smart-ci` passes. _Built 2026-12-15 on the held branch (L1.1)._

### G02.T7 The churn-load bench and M1's review

Size S. `crates/hyperion-ecs/benches/store.rs` over a bench world at the churn load (10⁴ entities,
ten columns), its `[[bench]]` entry, its cases in one Criterion group `store`; its figures in this
plan's Risks, as built.

- Cases: `store/sync/empty`; `store/sync/churn` (16 spawns and 16 despawns a tick among 1,000 live
  rounds, 10³ a second); `store/sync/oldest` (the oldest of 10⁴ despawned); `store/sync/battle`
  (four old-row despawns at four syncs, R4.6); `store/hash/churn` (10⁵ rows);
  `store/snapshot/churn`; `store/restore/churn`; `store/queue/replan` (schedule, cancel and pop at
  10⁴ live).
- Accept: `just bench -- store/` runs every case on a pod, its figures recorded with the pod's CPU
  model and load (provisional, R1.10); the ECS
  design review of M1 (README, Conventions) has the figures, and its findings are recorded in
  Risks. _The bench built 2026-12-22 on the held branch (L10.2, part 1), run once untimed, and M1's
  design review's FORM part taken; its figures taken 2026-12-22 in step 6, before and after the
  review's COST changes C1 (with L15.2's fix) and C2, both taken (parts 2 and 3; Risks)._

### G02.T8 Joins

Size M. For G03's test systems, and later G08's stepping and G06's records. `src/join.rs`
(`Term`, `Required`, `Write`, `Opt`, `Not`, the gallop, `join2` to `join4` from one macro),
`src/column.rs` (`write`), `store/join/` bench cases (notes 12, 21). Rule f did not fire, so no
`position_from`.

- Tests: `join.rs`: `joins_agree_with_nested_loops` (length ratios 1, 8, 64 and 1,000, with `Opt`
  and `Not`), `a_join_yields_in_strictly_increasing_id_order`,
  `a_write_term_stamps_only_rows_it_writes`; doctests: `a_join_led_by_an_opt_fails` and
  `reading_and_writing_one_column_in_a_join_fails` (`compile_fail`).
- Accept: `cargo test -p hyperion-ecs` passes; `just bench -- store/join` runs on a pod, figures
  recorded; `just smart-ci` passes. _Built 2026-12-22 on the held branch (L10.1); its bench cases
  run once untimed (L10.2), and timed in step 6 (Risks). Rule c's path is not built (L13.1)._

### G02.T9 Change detection for the views

Size S. For the later views, G06's rebuild; in the cut already. `changed_since`, `removed_since`,
`untouched_since` and `Mut::set` in `src/column.rs` (notes 6, 7).

- Tests: `column.rs`: `changed_since_yields_rows_stamped_after_its_tick`,
  `an_untouched_column_answers_in_one_comparison`, `removed_since_is_the_last_ticks_removals`,
  `removed_since_panics_for_an_older_tick`, `set_writes_always_and_stamps_only_a_change`,
  `a_row_removed_and_inserted_in_one_tick_is_in_both`.
- Accept: `cargo test -p hyperion-ecs` passes; `just smart-ci` passes. _Built 2026-12-22 on the
  held branch (L10.1)._

### G02.T10 Relations

Size M. For G03's `TestPieceOf`, and later G08's `PartOf` and G10's demotion. `src/relation.rs`;
`columns!`' `relations` section; the index's appends and middle inserts by note 8's merge; the
cascade closure and `Unlink` in `sync`; I5 and I7 in `check` and restore; a `store/sync/refit` bench
case, a module replaced on an old ship, which times the index's middle insert (note 11).

- Tests: `relation.rs`: `sources_of_is_one_slice_in_id_order`,
  `a_cascade_closes_in_sorted_order_before_any_column_applies`,
  `unlink_removes_the_relation_and_keeps_the_source`, `forbid_panics_naming_both_ids`,
  `an_insert_aimed_at_a_dead_target_is_dropped_and_counted`,
  `retargeting_is_a_remove_and_an_insert`, `the_index_is_rebuilt_on_restore`,
  `restore_refuses_a_live_target_of_another_kind`, `a_relation_hashes_as_a_plain_column`,
  `a_part_on_an_old_ship_merges_into_the_index_in_place`, `a_kept_column_takes_cascaded_values`,
  `forbid_spares_a_source_despawned_with_its_target`,
  `a_part_queued_onto_a_ship_despawned_in_its_span_goes_with_it`,
  `a_despawn_of_a_dead_target_is_dropped_and_cascades_nothing`; `world.rs`'s model suite gains a
  `Cascade` relation, parts added to old ships and to ships despawned in the span, I5 after every
  sync.
- Accept: `cargo test -p hyperion-ecs` passes; `just bench -- store/sync/refit` runs on a pod,
  its figure recorded; `just smart-ci` passes. _Built 2026-12-22 on the held branch (L10.1); its
  bench case runs once untimed (L10.2)._

### G02.T11 Rows and patches

**A later series'** (Decision 11, L12.2): not built in this one; the series that takes G10 up builds
it first, after re-validating it against the store as built.

Size M. For G10's demotion deltas (R3.5). `columns!`' `out_of_rows` section and its row and patch
structs; `world!`'s `Row`, `RowPatch`, `World::row`, `World::links_outside`, `Row::patch_from`,
`Commands::apply_patch`; `__private`'s `Canonicaliser::recording` and `into_words` (note 23,
R6.7).

- Tests: `world.rs`: `a_row_holds_every_rowed_column_of_its_entity`,
  `an_out_of_rows_column_is_in_no_row`, `scratch_is_in_no_row`,
  `an_unchanged_row_gives_an_empty_patch`,
  `a_patch_sets_changed_and_added_columns_and_clears_removed`,
  `minus_zero_against_zero_is_a_change`, `a_patch_applied_at_the_next_sync_gives_the_row_back`,
  `links_outside_names_a_relation_out_of_the_set_and_none_within`,
  `a_patch_round_trips_through_json` (feature).
- Accept: `cargo test -p hyperion-ecs` and `cargo test -p hyperion-ecs --features serde` pass;
  `just smart-ci` passes.

## Verification

The acceptance of T1.a to T10 passes, and `just ci` with it. The model-based suites (columns, worlds
with a cascading relation, the queue), the join references and the known answers pass natively and
on wasip1, with and without `serde`, which nothing but the suite enables in this series (L12.7).
T7's figures, and T8's, are recorded with the pod's CPU; a miss of a figure note 21 or the research
gives is a finding (R1.10), not a failed task. The ECS design review of M1 runs on T7's figures
(README, Conventions), beside the plan review of this plan.

## Generator and play versions

No task moves generated output: no `GENERATOR_VERSION` bump, no golden of the sim's. `PLAY_VERSION`
is G03's; until its goldens exist, no G02 task can move one. T8 to T11 add API and move no hash: a
relation column hashes as the plain column it replaces, and T11 reads and queues only. T4.c's
`Attach` inserts values at spawn as an `Init` would, `keep` hands over values the sync removes
anyway, and `Scratch` is in no hash, so none moves one. After
G03's goldens exist, any change to note 16's mix, constants or walk, or to a column's hashing,
moves play output: that task bumps `PLAY_VERSION` and re-blesses G03's goldens in its commit.
Reserved: each kind's `KindId` number for ever (note 3); the hash's constants and walk (note 16);
the saved forms of `EntityId`, `Tick`, `EventSeq` and `StateHash`, 16 lowercase hex digits, which
G05 pins.

## Risks and open points

- **Decision 5.** G01's report has landed: C2 is not met, on the mean (0.202 ms) or the p99
  (0.227 ms), so the choice stands and nothing went to the owner. After M1 the choice is not
  reopened (spec:354-355).
- **Decision 6.** No task pays a cost for exact replay alone. Ordered storage is the spec's own
  price; stamps outside the state (R2.3) lower one.
- **The remedies are static.** `Attach`, `keep` and `Scratch` are code the macros write and data a
  group holds, not hooks or observers (spec:459-460): `Attach` runs inside `spawn`, `keep` inside
  the sync's removal, and `Scratch` holds nothing between uses.
- **The macros' ergonomics.** `macro_rules!` errors point into the expansion, and the generated
  names are spelt out at each call, three a group (note 14). The fixture world's doctests show the
  forms, and the ECS design review judges them. `missing_debug_implementations` on generated
  items is unverified (spec:314-315); the macros derive `Debug` on everything they write.
- **Cargo's `unused_dependencies` and the optional `serde`.** With the feature off, `serde` is not
  built; with it on, `EntityId`'s impl uses it from T1.b. If Cargo 1.100 flags it either way,
  T1.b records it and the narrowest `[lints]` override, with its reason.
- **Brainstorm correction: "The store", Columns** (R2.11). Tuples spread IDs over every search
  and keep an `added` tick nothing reads. Fix: split arrays, one stamp a row (note 4).
- **Brainstorm correction: "The store", Change ticks** (R2.3, R2.4). The log's pruning and whether
  ticks are saved or hashed are unstated. Fix: both outside the state, the log one tick long
  (notes 6, 7).
- **Brainstorm correction: "The store", Structural changes** (R2.8, R4.5, R6.7). "Per phase" is
  undefined and one O(n + b) merge pass overstates. Fix: syncs at points of game time; appends,
  removals and middle inserts in place (notes 8, 9).
- **Brainstorm correction: "The store", Joins** (R2.11). A merge-walk "driven by the shortest"
  still reads every row of every term. Fix: leapfrog with galloping seeks (note 12).
- **Brainstorm correction: "The store", The event queue** (R2.7). Lazy cancellation keeps every
  cancelled event until its time. Fix: exact cancels by handle and owner, a `BTreeMap` (note 13).
- **Brainstorm correction: "The store", Relations** (R2.9). No index is specified, a mutable
  relation could re-target behind it. Fix: immutable columns, a sorted index, policies (note 11).
- **Brainstorm correction: "Entities and the generator's IDs"** (R2.10). No live table, no niche,
  and spawn alone cannot mint for restore. Fix: `NonZeroU64`, `Entities`, three minters
  (notes 2, 3).
- **Brainstorm correction: "The test harness", The canonical hash** (R2.11). The function is open
  and cannot name a diverging component. Fix: the four-lane mix, per-column subhashes (note 16).
- **Brainstorm correction: "The store", The world** (R2.11). One flat macro has every plan editing
  one list, unlinted where used. Fix: `columns!` groups under `world!`, linted here (note 14).
- **Brainstorm correction: "The store", The world, its spawn functions** (R1.5, O1). `world!`
  writes one per kind (spec:443-446). Fix: one generic `Commands::spawn` over `Init` types and the
  kind's attached groups (note 10).
- **Brainstorm correction: "The test harness", `hyperion-ecs`** (R2.11). Order tests per batch
  miss mixed batches and cascades. Fix: model-based suites against `BTreeMap`s (T3, T4.a, T10).
- **Brainstorm correction: "Crates and boundaries"** (R2.2). The store "depends on nothing", yet
  its IDs reach serde. Fix: one optional `serde` feature, which nothing but the store's suite
  enables in this series (L12.7).
- **T1.a as built** (held branch, L1.1): the store's `clippy.toml` bans the shared list, float bits
  (their reason naming `Canonicaliser::f64`) and `f64::min` and `max`, which `clippy_bans.rs`'
  `the_store_bans_min_and_max` holds it to, not base's relaxed-SIMD list (no browser runs the
  store). Cargo warns of the unused `hyperion-ecs` workspace dependency until
  G03.T6 depends on it.
- **T1.c as built:** the selection is `ecs_suite` and `ecs_suite_serde`, built by `_ecs-build` in
  `ci`'s main phase and run by `_ecs-run`, last in its locked phase, so that its nextest runs follow
  those smart-ci's timings record; smart-ci plans both for a change to the store's crate
  (`ECS_CRATE`), and they always take the heavy-test lock.
- **T3 as built** (L1.1): G01.T3.c's batch half alone; its change detection waits, the three
  readers for T4.a, whose tests call them (L3.1's lean), and `Mut::set` and T9's six tests for T9.
- **T4.a as built** (L1.1): with G01.T3.d's review fixes, the store's modules are private behind
  the root's re-exports; `begin_tick`'s tick check is the live table's (`World` keeps no tick);
  `KindId` has no public constructor (`__private::kind`) and, until the design review's changes,
  no getter, and `Commands` no `is_empty`.
  T9's three readers come with T4.a (L3.1's lean); their tests and `Mut::set` stay T9's.
  `columns!` lives in `src/world/groups.rs`; `RestoreError::column` names a group's type and
  column (`Hulls.heat`), since `columns!` cannot see the world's field name.
- **T4.b as built** (L1.1): K5 built and linted dhat on both targets but it panics on wasm, so
  `tests/allocations.rs` and the dhat dev-dependency (`=0.3.3`) are native alone (L4.5); it
  asserts no block over 640 churn ticks, and T6 adds the queue's nodes under a bound. `snapshot`
  panics on a touched `Commands`, so a batch accessor taken since the last sync counts as pending
  (note 9's "empty", read strictly); the plain snapshot types also derive `Eq` and `Hash`, which
  are not the state hash. `ColumnSet` also has `batch_bytes`, so `World::buffer_bytes` counts each
  group's batch (note 18).
- **No line budget** (Decision 10): `tests/budget.rs` and its two tests are gone, and the cut
  keeps its printing copy, so the port departs from the cut by that file (decide-6), as by the
  design review's changes and the stack validation's fixes (below).
- **T4.c as built** (L1.1, L4.8): forced by `macro_rules!`, `columns!` takes its columns in a
  `columns { col: T => keep, … }` section before `scratch { }`, and a `world!` group names its type
  as an identifier (`field: G for [K, …]` or `for set`); a kind set is `World::<set>`, a
  `&[KindId]`. A touched sync refuses a `keep` column still holding values, naming it; an untouched
  one stays note 9's branch, so an untaken value is refused at the next touched sync or at
  `snapshot` (decide-4). `world!` and `columns!` are one `macro_rules!` each, so the remedies'
  macro parts sit in them: `sets`, a group's `for`, `spawn`'s attach step and `spawned` in
  `src/world.rs`, `=> keep` and `scratch { }` in `src/world/groups.rs`; the kind dispatch is
  `$crate::__attach!`, a hidden crate-root macro, not an item of `__private`.
- **T5 as built** (L1.1): `ColumnSet`'s hash step is `column_hashes`, each column's name and
  subhash, read by the walk and `World::column_hashes`, in place of Provides' `canon`; the world's
  hash panics while commands are pending, as `snapshot` does
  (`a_hash_with_pending_commands_panics`).
- **T6 as built** (L1.1, L4.9): the queue's restore also refuses entries out of `(at, seq)` order
  or with a repeated `seq` (`Order`) and a `seq` at or above `next_seq` (`Counter`), beside the
  owner's check, with no new variant (decide-4); `EventQueueSnapshot`'s serde is two `cfg_attr`
  lines in `event.rs`, and `cancel_owned` sits in `src/event/owner.rs`, as the cut has it.
  `tests/allocations.rs` adds the queue: at most one block per 5 of its map inserts (B − 1 at
  B = 6), measured one per 6, its live blocks steady.
- **T7 as built** (L10.2): `benches/store.rs`'s eight cases run on a ten-column world of 9,000
  durable and 1,000 brief entities, with neutral test values; T8's `store/join/` cases and T10's
  `store/sync/refit` and `store/sync/oldest/*` take worlds of their own (10⁴ items; 200 owners of 49
  members, indexed and not), so the churn world keeps its ten columns. Step 6 (L13.1) adds
  `store/sync/scattered` (eight old rows apart in one sync, the review's C1), `store/join/related`
  (a relation's column on 83% of the join world's items against a value on all, C2's) and
  `store/join/zip` (the spike's `S1-dense/zip`, rule c's). L16.1 adds `store/sync/scattered/wide`
  (1,000 of 10⁴ rows of 200 bytes, every tenth, in one sync).
- **T8 as built** (L10.1): a `Term` carries a hidden `Seek` (`type Seek`, `fn start`), the
  leapfrog's seek, exclusion and take; `Rows`, `OptSeek` and `NotSeek` are hidden public types; and
  `Write`'s fields and `Mut::new` are crate-private.
- **T10 as built** (L10.1): the index takes a sync's removals and inserts through two reused
  buffers, scratch beyond `values`' tail; `ColumnSet` gains `cascade` and `forbid`, and its
  `check` and `restore` take the counter's next ID, for I6 on the targets;
  `RelationColumn::take_despawned` serves a relation marked `=> keep`, which Provides omits.
- **The design review's changes** (L10.2; M1's review, its twelve FORM findings, in
  `fix(ecs): G02.T7 The design review's changes`, the store's differences from the measured cut):
  `columns!` reaches `Column::buffer_bytes` through `__private::column_bytes`; `EventSeq::get` and
  `KindId::get` are public; `canonical!` takes an enum and `NonZeroU64` has words; a `Relation` in
  `columns { }` is refused; `Column` has no public constructor or `Default`, and a group is made by
  the hidden `ColumnSet::empty`; `Opt` takes a required term alone; restore refuses a counter past
  2⁶³; the hash refuses an untaken kept value; `Canonical`, `Attach`, `Term` and `Required` carry
  `#[diagnostic::on_unimplemented]`; seven lookups take `impl Into<EntityId>`; and four rules are
  in the docs (a `Cascade` source detached in the span still goes, a join skips a row lacking a
  required term, the `for` list decides an `Attach`, a restore empties the removal log).
- **The stack validation's fixes** (in `fix(ecs): G02 The stack validation's fixes`; no hash
  moved): `canonical! { Name }` destructures its unit, so a struct with fields fails to compile;
  the hash steps' `# Panics` and the queue restore's `# Errors` are complete; tests cover a kept
  relation's untaken value, `NonZeroU64`'s words and the seven typed lookups; a sync given a
  column of another world panics, which closes the design review's finding 6 for one moved in by
  assignment; the sync drops and counts an insert whose live target is of another kind (note 11);
  `close_despawns`' sorted-set assertion has its test; and the `Term` diagnostic names
  `Not(&column)`.
- **The cut's forced changes** (the report, "The cut as built"): each is in the note or task the
  report names, as notes 10 to 16 and 20 and the as-built lines above record them (L4.8 to L5.6, the
  macros' sections and identifier groups, `__private`, `column_hashes`, the queue snapshot's serde
  in `event.rs`, a join term's `Seek`, `RelationColumn::take_despawned`).
- **S7 and S8** (the report): the churn world's hash takes 0.077 ms against S7's 0.5 ms (0.112
  before the lanes' rotation), so no finding; S8 counted no allocation a tick, in the store or at
  all (DHAT's 524 blocks are the harness's, alike for 640 timed ticks and 1,280), so note 18's
  target holds where the slice has no queue, and T6's allocation test bounds the queue's (finding
  1).
- **T7's figures** (L10.2 2, step 6): pod, 32 vCPU, AMD EPYC 7R13, load 0.7 to 4.9; µs, each the
  median of five passes of `just bench -- store/`, each its own process, on the landed store with
  step 6's cases and then with C1 and C2. `sync/`: `empty` 0.0043 and 0.0043, `churn` 17.2 and
  22.9, `oldest` 87.4 and 86.9, `battle` 238.9 and 245.2, `scattered` 1,030 and 105.9, `refit` 8.26
  and 4.98 (unindexed 0.31 and 0.60), `oldest/indexed` 22.1 and 18.5 (unindexed 15.5 and 15.1);
  `hash/churn` 296.9 and 296.6; `snapshot/churn` 1,466 and 1,480; `restore/churn` 2,272 and 2,258;
  `queue/replan` 0.22 and 0.22; `join/`: `sparse` 0.48 and 0.49, `dense` 32.7 and 30.2, `zip` 16.7
  and 14.4, `tenth` 11.9 and 12.3, `optional` 47.8 and 35.5, `related` 15.9 and 13.4. Provisional
  (R1.10).
- **C1 and C2** (M1's design review, COST): C2 is taken by its test, and C1 is taken with a fix
  (L15.2). C1 passed its own test (`sync/scattered` fell 89.7%, `sync/oldest` 0.6%) but raised
  `sync/churn` 33% and `sync/refit/unindexed` by 0.29 µs, so its cost was read again, medians of
  five interleaved rounds without C1, with it, and with its removed block going by one `drain` (a
  profile put 41% of C1's churn sync in `std`'s chunked swap, rotating the block past the rows above
  it): `tick/churn` 43.34, 32.86 and 32.28 µs; `sync/churn` 17.67, 23.20 and 16.73; `sync/scattered`
  1,035, 106.5 and 106.3; `sync/oldest` 86.87, 87.15 and 86.88; `sync/refit/unindexed`, which
  decides nothing, 0.31, 0.59 and 0.43. The fix passes, so it is taken. Pod, 32 vCPU, AMD EPYC 7R13
  Processor, load 1.4 to 4.8; `crates/hyperion-ecs` at trees 70274cda41, 88a50bc397 and 430c61a79d.
  C2: `join/optional` (the review's `heat`) fell 25.7% and `join/related` (its `hull`) 16.2%, and
  the spike's slice, its store patched alike, ran a churn tick in 174.1 µs against 203.7 and a
  battle tick in 234.2 against 275.6, its syncs in 31.0 and 94.8 against 36.3 and 112.8 (medians of
  five interleaved runs).
- **Many scattered removals** (the closing review's S1, L16.1): C1 moves the removed block once a
  run, so its cost grew with runs times rows. With one `extract_if` an array past the bound in
  note 8, medians of five interleaved rounds, before and after: `sync/scattered/wide` 7,751 and
  239.3 µs; `sync/scattered` 104.9 and 105.0; `sync/oldest` 87.08 and 87.85; `sync/churn` 16.52 and
  16.76; `tick/churn` 32.25 and 32.29. It passes, so it is taken. Pod, 32 vCPU, AMD EPYC 7R13
  Processor, load 1.4 to 3.7; `crates/hyperion-ecs` at trees 5dbf2cecd8 and 4b076d1c54.
- **Rule c, read again** (L13.1, L15.1): with C2's loop, `store/join/dense` took 30.15 µs (29.86 to
  30.89) and `store/join/zip` 14.44 (14.15 to 17.19), medians of five passes: 2.088 against 1.5, so
  the equal-ids path and `rows_mut` were built and timed. `dense` fell 41.0%, to 17.79 µs, and none of
  the store's other joins rose by more than 1.4%. The keep test's words, "no other `store/join/` case",
  also cover the zip, which rose 17.3%, so neither is kept. The rise is not the path's: the zip runs
  none of the store's code, and its passes fall at 14.1 to 14.7 µs or 15.7 to 17.2 with the path or
  without it. A system that joins two or more required terms with equal IDs reopens the rule, timed on
  that system, with the zip as its floor and not among the cases that mustn't rise. Pod, 32 vCPU, AMD
  EPYC 7R13 Processor, load 0.7 to 4.9; `crates/hyperion-ecs` at tree 97bc0bc339.
