# Plan G10: Materialisation and deltas

- **Status:** a later series, gameplay's (Decision 11, 2026-12-22; L12.11). The plan is kept as
  written and no task of it starts until that series opens. What it says of G02 and G03 is of before
  that decision: [Re-validate first](#re-validate-first), at the end, lists what changed.
- **Milestone:** none: step 10 of the brainstorm's
  [Suggested order of attack](../../brainstorming/game-simulation-ecs.md#suggested-order-of-attack).
- **Depends on:** [G05](05-saves-and-replays.md) (the snapshot, its strict schema, the save writer,
  the marks and load identity) and [G08](08-rails-fine-and-coarse.md)'s T2.a (the motion tiers,
  `set_motion` and the events a craft owns; L11.1), and through them G02–G04 and G06;
  [G09](09-proper-time-and-history.md) for G10.T8 alone.
- **Specification sections covered** (in
  [the brainstorm](../../brainstorming/game-simulation-ecs.md)): of "Entities and the generator's
  IDs", "Materialised content" and "Identity across demotion"; of "What the game simulation must
  do", "Lazy materialisation" and the delta's key under "Saves"; the Seed row of "Fidelity tiers"
  and its promotion and demotion; "the materialisation index" of "Saves and replays"; the demotion
  sentence of "Proper time and old light"; step 10; the rulings each note cites, and O1.

## Goal

When this plan is done, generated (and, later, pinned) content is an entity only while the world
needs it. A `GenKey` names it as generation keys it. Materialisation spawns it from its definition,
applies the delta play left and indexes it, once a key; demotion keeps what differs from
generation as a delta and despawns it with its parts and own events, while events others hold,
orders and Knowledge find it again by a `DurableRef`. A `ContentCheck` every 64 s of game time
decides both by a Schmitt band about anchors. Deltas are world state, hashed, replayed and saved in
generations of `deltas/content.v1.<n>.jsonl`, migrated with the snapshot. Only test kinds exist.

## Scope and non-goals

In scope: everything under Provides, with the scenarios and the test fixtures; τ and history
across Seed with G09.

Not here:

- **Gameplay content**: stations, traffic and their generators, each a content plan's kind,
  definition and `PLAY_VERSION` bump (Decision 4); which craft anchor content (R3.29: nothing
  materialises in a live session until then); play-born retirement (spec:422-423).
- **The `pinned/` overlay** (life:3369-3380), Knowledge's contacts of content (the sensors plan;
  note 10), and the life brainstorm's delta logs (life:3323-3330).

## Provides

Sketches; every type derives what `rust-dev.md` asks, and every saved one serde under G05's strict
schema. Under `crates/hyperion-game/src/content/`:

```rust
// key.rs
pub struct ContentKind(NonZeroU16);   // new(u16) -> Option<Self>, get(); 0 is never valid
pub enum ContentSubject { System(SystemId), Body(BodyId) }      // system() -> SystemId
pub struct PartSlot(u16);             // PartSlot::ROOT is 0; a part's slot in its definition
pub struct GenKey { subject: ContentSubject, kind: ContentKind, number: u64, slot: PartSlot }
impl GenKey {
    pub const fn new(subject: ContentSubject, kind: ContentKind, number: u64) -> Self; // a root
    pub const fn part(self, slot: PartSlot) -> Self;
    pub const fn root(self) -> Self;
    pub const fn is_root(self) -> bool;
    pub const fn subject(self) -> ContentSubject; // and kind(), number(), slot(), system()
    pub fn of_system(system: SystemId) -> RangeInclusive<Self>;  // all its keys: one range
}
// Ord, by hand: system, body index (the system's own content first), kind, number, slot.
// Display and FromStr: `<SystemId | BodyId>/<kind: 4 hex>.<number: 16 hex>.<slot: 4 hex>`,
// "0200080020000000.0003/ff01.000000000000002a.0001"; serde as that text.
pub enum ParseGenKeyError { Form, System(ParseSystemIdError), Body(ParseBodyIdError), Kind,
    Number, Slot }

// def.rs, kinds.rs
pub struct MaterialiseBand { enter: Metres, leave: Metres } // new: 0 < enter < leave, finite
pub trait ContentDef: fmt::Debug + Send + Sync {
    fn key(&self) -> GenKey;                            // its root's
    fn band(&self) -> MaterialiseBand;
    fn motion(&self, at: UniverseTime) -> Motion;  // its segment for the span holding `at`
    fn spawn(&self, cx: &mut ContentCx<'_, '_>) -> Vec<(PartSlot, EntityId)>; // places motion(at)
}
pub const CONTENT_CHECK: Span;        // 64 s: the band's cadence, from the epoch

// mod.rs: a column group of its own (R2.11), the saved state and the derived index
columns! { pub struct ContentColumns { source: Source => keep, anchor: Anchor }
    scratch { candidates: Scratch<GenKey>, despawned: Scratch<(EntityId, DurableRef)> } } // O1
pub struct Source(GenKey);            // on every materialised entity, its parts included
pub struct Anchor;                    // a tag: content materialises about it (R3.29)
pub struct ContentState { deltas: DeltaStore, check: Option<EventHandle<EventTime>> }
                                      // `SessionState.content`; serde, Canonical (R4.14)
pub struct DeltaStore { /* BTreeMap<GenKey, Delta>; saved and hashed in key order */ }
impl DeltaStore { pub fn get(&self, key: GenKey) -> Option<&Delta>;
    pub fn iter(&self) -> impl Iterator<Item = (GenKey, &Delta)> + '_; pub fn len(&self) -> u64; }
pub struct Delta { at: UniverseTime, patch: RowPatch,
    wake: Option<EventHandle<EventTime>> }      // T8 adds `lag`; serde, Canonical
pub struct MaterialisationIndex { /* BTreeMap<GenKey, EntityId>; derived, never saved */ }
impl MaterialisationIndex { pub fn get(&self, key: GenKey) -> Option<EntityId>;
    pub fn iter(&self) -> impl Iterator<Item = (GenKey, EntityId)> + '_; pub fn len(&self) -> u64; }
impl Game { pub fn content_index(&self) -> &MaterialisationIndex; }  // beside `SessionState`

// G03's game.rs, as G10.T4.a extends it (R6.5)
pub struct Detached { /* a queue, a `SessionState` and an index of its own; Default; unsaved */ }
impl TickContext<'_> { pub fn detached<'d>(now: UniverseTime, generated: &'d dyn GeneratedData,
    detached: &'d mut Detached) -> TickContext<'d>; }
impl Game { pub fn scratch_rows(&self, def: &dyn ContentDef, at: UniverseTime,
    generated: &dyn GeneratedData) -> Vec<(PartSlot, Row)>; } // content::scratch_rows, in a tick

// materialise.rs
pub struct ContentCx<'a, 'c> { world: &'a mut World, ctx: &'a mut TickContext<'c> }
pub fn materialise(cx: &mut ContentCx<'_, '_>, key: GenKey)
    -> Result<EntityId, MaterialiseContentError>;          // already in: Ok(its ID)
pub fn demote(cx: &mut ContentCx<'_, '_>, root: EntityId) -> Result<(), DemoteContentError>;
pub enum MaterialiseContentError { NotARoot(GenKey), Absent(GenKey) }
pub enum DemoteContentError { NotContent, NotARoot, NotOnRails, Linked(EntityId) }

// durable.rs
pub enum DurableRef { Content(GenKey), PlayBorn(EntityId) }     // Copy, Ord, serde
impl DurableRef {
    pub fn of(world: &World, id: EntityId) -> Option<Self>;  // its Source's key, else its ID
    pub fn resolve(self, world: &World, index: &MaterialisationIndex) -> Option<EntityId>;
}

// band.rs: `GameEvent::ContentCheck`'s handler (Design note 11)
pub(crate) fn check_band(cx: &mut ContentCx<'_, '_>);

// test_content.rs: always compiled, inert in play, made only by tests and `Server` (R3.23)
pub const TEST_BEACON: ContentKind;   // 0xff01: at rest in a body's frame, a part in slot 1
pub const TEST_COURIER: ContentKind;  // 0xff02: a linear Rails segment in its system's frame
// kinds TestBeacon, TestPart, TestCourier, numbered in G03's test block; Inits for each, and in
// G03's spawn.rs spawn_test_beacon, spawn_test_part and spawn_test_courier; the courier in G03's
// kind set, `sets { craft: [Ship, TestCourier] }`, so `Attach` starts it as every craft (R7.3)
columns! { pub struct TestColumns { tally: TestTally, order: TestOrder }   // Attach: TestTally(0)
    relations { test_part_of: TestPartOf /* -> TestBeacon, Cascade */,
                test_moored: TestMooredTo /* a Ship's, -> TestBeacon, Forbid */ } }
pub struct TestTally(u32); pub struct TestOrder(DurableRef);
// G03's growing homes: TestCommand::{Materialise(GenKey), Demote(DurableRef), Tally(DurableRef)};
// TestEvent::Fuse { target: DurableRef }, owned by the entity that schedules it
```

Beside them: `GeneratedData` gains `content_in(&self, system: SystemId, at: UniverseTime) ->
Vec<GenKey>` (roots, key order) and `content(&self, key: GenKey, at: UniverseTime) ->
Option<Arc<dyn ContentDef>>`; `GameEvent::{ContentCheck, ContentWake { key: GenKey }}`, owned by
none; G10's arm of G03's `SegmentEnd` handler; `Rejection::ClockBackward` unless G09.T2 adds it
(R6.4); `RestoreGameError::Content { key }`; `TickContext::content_index_mut`; G06's
`craft_contact` by `DurableRef`; G09's `RetiredHistories` by `DurableRef` through `map_as_pairs`
(T8). Under `#[cfg(any(test, feature = "testing"))]`, `testing/content.rs`: `WithTestContent<G>`,
`TestBeaconDef`, `TestCourierDef` and `TestContacts` (a `KnowledgeReader` by `DurableRef`).

Server: `UniverseStore::deltas_dir`; `session/deltas.rs`, `DeltaLog` (`append`, `sync`,
`fold_to`, `cut_after`, `compact`), `DeltaLine { format: u32, change: DeltaChange }` with
`DeltaChange::{Set { key, delta }, Clear { key }}`; G05's `SessionMarks.deltas: DeltaMark {
generation: u32, lines: u64 }` and a `Tree` visitor over columns and patches alike.

## Consumes

- **G02:** `EntityId`, `Id<K>` and `Id::<K>::check` (R2.10); `columns!`, `world!`, `Init`;
  syncs at points of game time with IDs at record time (R2.8); relations with `Cascade` and
  `Forbid` (R2.9); `EventHandle<K>` with serde and `Canonical` (R4.13); `World::row`,
  `Row::patch_from` by canonical words exactly, `Commands::apply_patch`, `out_of_rows { }` and
  `World::links_outside` (G02.T11, R3.5); `Attach`, `=> keep` with `Column::take_despawned`
  and `Scratch`, as review-ecs-design words them until G02 settles them (O1); `Canonical`; the
  `serde` feature (R2.2).
- **G03:** `Game`, `World`, its kinds and test block of `KindId`s, `Frame`, `TickContext`
  (`schedule`, `cancel`, `generated`, `session`, `session_mut`), `EventTime`, `SessionState`;
  `spawn.rs` (`spawn_ship`, `despawn(commands, id)`) and the sync wrapper (R3.34, R6.7);
  `Command::Test(TestCommand)`, `GameEvent::Test(TestEvent)` (R3.23) and `Rejection`;
  `Motion::Rails`, `LinearSegment`, `renewed`, `SegmentEnd`'s handler; `map_as_pairs` (R6.3);
  `PLAY_VERSION`; `testing::{Scenario, scenarios, assert_runs_agree}`, pinned by the test-only
  `replays.rs`; the server's `testing` dev-dependency (R6.7); the tick bench; "Play state".
- **G04:** `CachedGeneration`; `ContentKey` readiness; the placement's clock rule and
  `ClockPastEvent` (R6.4); `tests/common/session.rs`, wrapping the session's generation.
- **G05:** `GameState { world, events, session }`, `SNAPSHOT_FORMAT`, `Migrations`, `Tree`, the kept
  `tests/snapshots/format-<n>.json`; `Game::restore`, `RestoreGameError`; `assert_load_identity`;
  `SaveWriter`, `SessionFile`, `SessionMarks`, `read_session_file`, `jsonl::cut_after`, the cut at
  reopen, `check_segment` over a given `GeneratedData` (R4.16); the save, kill and reopen test.
- **G06:** `KnowledgeReader`, `Views::rebuild`, `CraftKey`.
- **G08:** `Motion`, `tier_for`, `Segment::{state_at, frame, valid_until}`, `set_motion`,
  `system_position` over a `Motion` held anywhere; `MotionEvents`, out of rows by G08.T2.a
  (R6.2), and the events a craft owns (G08 Design note 11); its group `for craft`; the 100,000×
  case.
- **G09:** `ProperTime`, `Lag`, `fold_window`, `TrajectoryHistory`, `HistoryPiece`, the
  `relativity` group `for craft`, each column out of rows by the G09 task adding it (R6.2);
  `RetiredHistories::retire`, its entry's lag and `take`, `PruneRetired` (G09 Design note 12).
- **The tree:** `SystemId` (`crates/hyperion-sim/src/id/system.rs:127`), `BodyId`
  (`id/body.rs:23`), `PinnedId` (`id/catalogue.rs:33-76`); `UniverseStore`'s reserved names
  (`crates/hyperion-server/src/universe/store.rs:9-12`); `knowledge/jsonl.rs:1-16`'s line rules.

## Design notes

1. **A `GenKey` keys content as generation keys it** (spec:78-80; life:3335-3338). The subject is
   the system or body whose generation makes the content, as `EventSubject` keys events
   (`id/event.rs:216-223`); the kind names its generator; the number is that generator's own count
   in the subject, 64 bits so that content made in time can carry an `EventWord`-like bin and index;
   the slot is a part's in the content's definition, the ID a crew's view names a part by
   (spec:409-411). `Ord` puts a system's keys in one range, which `content_in` and the band walk.
   Pinned content's subject is a pinned system (`SystemIdKind::Pinned`, prefix `110`,
   `id/mod.rs:71`), so it takes the same key and path as generated content. The text form follows
   `EventId`'s; like an `EventId` it names a host, so a view shows it only in ground truth.
2. **Kinds behind a trait.** A kind's number is fixed by its plan and never reused, 0 never valid,
   `0xff00`–`0xffff` the test block, and `kinds.rs` asserts the numbers distinct at compile time, as
   `id/event_tags.rs:7-10` does for event tags. A kind's behaviour is its `ContentDef`, reached as
   `Arc<dyn ContentDef>`: materialisation is a cold path (`rust-dev.md`, "Performance"), and a
   content plan adds a kind without editing a match. What generation gives is never written twice:
   note 6 takes it from `spawn` itself, and `motion` is checked against the spawned root's. A
   definition's `spawn` is a function of its key and time alone, opening no session stream and
   holding no value keyed by an `EntityId`, so its rows are the same in any world (note 6).
3. **Content is read from generation.** `content_in` and `content` are pure (spec:567-569), so the
   server's caches change only latency. `DirectGeneration` and `CachedGeneration` return nothing,
   since no kind exists; `WithTestContent` adds test content to any `GeneratedData`. Content slow
   to generate waits on G04's readiness of a `ContentKey`, as a jump's destination does.
4. **The index is derived** (R2.3, R4.14, O1). It lives in `Game` beside `SessionState`, lent by
   `TickContext`, never saved or hashed. `materialise` enters a key at record time, so a key asked
   twice in a span materialises once. `Source` is marked `=> keep`: G03's sync wrapper, after each
   `World::sync` and `cancel_owned`, runs G10's content step: it drains `Source`'s despawned
   values (`take_despawned`), cascades included, whoever despawned them, drops their keys, and
   fills the `despawned` scratch's `cleared()` vector with `(EntityId, DurableRef)` pairs, which it
   passes in the same span to G09's `after_sync` as its argument (T8, R7.4). So content despawned by
   other than demotion is in neither the index nor the store and returns from generation; a fate
   that outlives a despawn, such as destroyed, is a content plan's delta. `Game::restore` rebuilds
   the index from `Source`, a key twice refusing the snapshot (`RestoreGameError::Content`). After
   every sync a key is in the index or in the delta store, never in both.
5. **Materialisation** (spec:414-415). `materialise` calls the definition's `spawn` at the context's
   time, the entity's spawn time (spec:437-438), through the kind's function in G03's `spawn.rs`,
   whose `Attach`ed groups start it as its kind starts (O1), each part with its `Source`. Each
   part's delta is then applied in the same span by `Commands::apply_patch`, its `motion` taken out
   and set through `set_motion` (R4.21), which schedules the segment's events and fills
   `MotionEvents`; the delta leaves the store and its wake is cancelled. The sync after the span
   makes the whole content visible at once (R2.8). Keys asked together materialise in key order, so
   the IDs they take are deterministic.
6. **The delta is a value** (R2.4, R3.5, R6.5). Demotion spawns the definition at its time into a
   scratch `World` under `TickContext::detached`, its events dropped, and takes `World::row` for
   each slot (`content::scratch_rows`; `Game::scratch_rows` outside a tick): what generation
   gives, as `spawn` alone defines it. `Row::patch_from` compares each column with the entity's by
   canonical words, exactly: one that differs or that play added is set, one play removed cleared,
   so an untouched entity, or one changed back, leaves no delta. Rows leave out relations, which
   `spawn` rebuilds inside the content and note 7 refuses across it, and the columns their owners
   mark `out_of_rows` (R6.2): G08's `MotionEvents`, refilled at a return, and G09's `relativity`
   columns, which T8 carries. No stamp is read. An untouched mover's segments are its definition's:
   `motion(at)` gives the definition's segment for the span holding `at`, its k-th renewal in closed
   form, `spawn` places it, and G10's arm of G03's `SegmentEnd` handler renews a content mover
   whose segment equals its definition's from the definition, any other from its state as G03
   does. So an untouched mover equals generation's by value, where a renewal from the state, summing
   v Δt in another order, would differ in most states. At a span boundary t_k, where the
   `SegmentEnd` and a `ContentCheck` may fall in either `seq` order, the definition's segment
   ending there (`motion` just before t_k) and the one starting there both count as generation's.
7. **What may demote** (R3.34). A root, on Rails or with no `Motion` (a Fine or Coarse craft
   first falls to Rails by G08's rule, spec:518-521), whose content (the root and the parts indexed
   under its key) no relation links outside (`World::links_outside`): that refuses a play-born part,
   which never demotes (spec:422-423), and a moored ship, so no policy acts on a demotion. A
   refusal is retried at the next check. The root goes by G03's `despawn`, its parts by `Cascade`,
   G09 retiring the history at the sync that applies it (R6.7). Demotion runs in `ContentCheck`'s
   handler, whose span it ends (R3.28), so it is the last write to its entities there.
8. **Events** (R2.7, R3.30; spec:416-420). The sync that despawns the content cancels the events
   it and its parts own, its `MotionEvents`' among them. An event held against it is owned by its
   holder and names it by `DurableRef`, so it survives; a handler that resolves it in Seed finds
   nothing and decides, or materialises it at the event's time. A demoted mover with a delta
   segment holds a `ContentWake` at that segment's `valid_until`, owned by none, its handle in the
   delta; its handler materialises the mover then, so G08 ends the segment as for any Rails craft,
   and a return before it cancels it exactly. Under R3.10 (R6.4) a placement's clock before `now`
   is refused `ClockBackward`, since a delta's `at` is exact only forwards, and one past a pending
   `ContentWake`, a happening, is refused `ClockPastEvent`.
9. **References that outlive a demotion** hold a `DurableRef` (spec:420-421): the key for content,
   the `EntityId` for play-born entities. `resolve` returns `None` in Seed or after a despawn, and
   `Id::<K>::check` (R2.10) types it. A content component names another entity only by a relation
   or a `DurableRef`, never a stale-prone `Id<K>`: a "Play state" line G10 adds.
10. **Knowledge** (R1.6). Contacts are keyed by `EventId` (`knowledge/store.rs:13-33`) and survey
    passes by `BodyId` (`knowledge/surveys.rs:112-113`), not entities (spec:412-413), so
    `PersistedKnowledge` stays unchanged. G06's `craft_contact` takes a `DurableRef`, so a contact
    of content is found again when it returns; the sensors plan keys one by `GenKey`.
11. **The band** (R3.28; spec:518-519, `scene/core.rs:59`). The check is a `GameEvent::
ContentCheck`, owned by none, at each multiple of `CONTENT_CHECK` from the epoch, scheduled
    after a sync when none is and an `Anchor` or materialised content exists, its handle in
    `ContentState`; its handler runs the band and schedules the next while either exists. A
    placement's clock forward re-anchors it, a cadence, at the next multiple (R6.4). For each anchor
    in ID order, the content of its system, its Seed position by `system_position` over the
    delta's `Motion` or `motion(at)`, `expect`ing "a craft's frame resolves, R7.2": the band reads
    only the content of an anchor's own system, which resolves as the anchor's frame does. A key
    within some anchor's `enter` joins the `candidates` `Scratch` (O1) and materialises in key
    order; then, in key order, a root beyond every anchor's `leave` demotes (note 7). The checks
    fall at the same game times at every rate, 24 or 25 a tick at 100,000×, and cost nothing
    between; a crossing is found up to 64 s late (Risks). Nothing reads Knowledge, a view or a
    stamp (spec:581-582; R2.4).
12. **Deltas are world state, saved with the save** (R3.40, R4.18; spec:416-417, 602). A return
    reads them, so they are in `SessionState`, the hash and the replay. G05's writer appends what
    changed since its last save to the current generation, `deltas/content.v1.<n>.jsonl` (a
    `{"format":1}` header, then a line a changed key in key order, each with its `SNAPSHOT_FORMAT`),
    synced before the read-back and cut back on a refused save; `SessionMarks.deltas` names the
    generation and line, and `session.json` holds the set empty. `read_session_file` folds the log
    to its mark into the tree before the migration chain, whose steps change a component's form in
    columns and patches alike (the `Tree` visitor); a migrated open writes a new generation, as a
    save does once dead lines outnumber live keys; a generation goes once no kept keyframe names
    it; the reopen cuts after the mark. Nothing is written at demotion, the thread doing no I/O.
13. **In Seed nothing is stepped.** A returning entity takes its delta's values as at the
    demotion, its segment evaluated at the new time. Its history comes back with its Seed span
    covered by the segment it followed; its lag, beside the history and in any delta, which
    outlives the history's prune, is folded across Seed (T8). A component systems evolve is frozen
    in Seed; catching it up is each content plan's.

## Tasks

Order: T1, T2.a, T2.b, T3, T4.a; then T4.b, T5 and T7 side by side; T6 after T4.b; T8 after T4.b
and G09. Each passes `just ci` alone. Suites are `#[cfg(test)]` modules (R3.37): unit tests in
`content/`, scenario tests in `testing/content.rs`, each scenario listed in G03's `scenarios()`, so
G03's in-crate `replays.rs` pins its golden and G05's load identity runs it (R4.11, R4.12). "wasip1"
below is `just _wasip1 nextest run --target wasm32-wasip1 -p hyperion-game -E
'test(/content|replay/)'`.

### G10.T1 The content key

#### G10.T1.a The key

Size S; needs nothing of G02 (L11.1). `content/{mod,key}.rs` and `lib.rs`'s `pub mod content`:
`ContentKind`, `ContentSubject`, `PartSlot`, `GenKey`, its order, text form, serde and `of_system`,
`ParseGenKeyError` (note 1).

- Tests: `a_systems_keys_sort_together_its_own_first`,
  `of_system_holds_every_key_of_the_system_and_no_other`, `a_key_round_trips_its_text`,
  `a_parts_text_form_is_pinned`, `a_pinned_systems_key_round_trips`, `kind_zero_is_refused`,
  `a_malformed_key_names_its_field`, `serde_writes_the_text_form`.
- Accept: `cargo test -p hyperion-game content` and wasip1 pass; `just ci` passes.

#### G10.T1.b The durable reference

Size S; after G03.T6.b, for `EntityId`. `content/durable.rs`: the `DurableRef` type and its serde,
its methods waiting for T3 (note 1).

- Tests: `a_durable_ref_round_trips_through_serde`.
- Accept: T1.a's.

### G10.T2 Content in the world

- **G10.T2.a The content columns and the test fixtures.** Size M. `ContentColumns` (`Source`
  kept, the band's `Scratch`) and its line in `world!`; `test_content.rs`: the test kinds in G03's
  block and their `Init`s, `TestColumns` attached to them, the two test relations, always compiled
  (R3.23); `spawn_test_beacon`, `spawn_test_part` and `spawn_test_courier` in G03's `spawn.rs`;
  `TestCourier` added to G03's set alone, `sets { craft: [Ship, TestCourier] }`, no group line of
  G08 or G09 edited (R7.3); `SNAPSHOT_FORMAT` bumped, its step adding the empty columns,
  `tests/snapshots/format-<n>.json` kept (R3.13).
  - Tests: `a_snapshot_of_the_last_format_migrates_with_empty_content_columns`,
    `every_kept_format_opens` (G05's, extended), `a_beacons_despawn_takes_its_part`,
    `a_test_courier_starts_with_every_crafts_groups`, `a_despawned_source_is_kept_for_the_sync`.
  - Accept: `cargo test -p hyperion-game content`, `cargo test -p hyperion-game migrate` and
    wasip1 pass; `just bless` re-blesses the game's goldens; `just ci` passes.
- **G10.T2.b Content definitions and their reads.** Size M. `content/{def,kinds}.rs`: `ContentDef`,
  `MaterialiseBand`, the registry and its distinctness assertion, `CONTENT_CHECK`; `GeneratedData`'s
  two reads, `DirectGeneration`'s and `CachedGeneration`'s empty answers
  (`crates/hyperion-server/src/session/generated.rs`); `testing/content.rs`: `WithTestContent`
  and the two definitions, one under a pinned subject (notes 2, 3).
  - Tests: `a_definitions_motion_is_its_spawned_roots` (each test kind),
    `the_couriers_kth_segment_is_its_closed_form` (`motion(t)` against x₀ + v (t_k − t₀)
    computed once, by value), `a_renewal_from_the_state_differs_from_the_closed_form` (a stated
    line where it does, pinning note 6's reason), `content_in_lists_roots_in_key_order`,
    `direct_generation_has_no_content`,
    `a_band_with_enter_not_below_leave_is_refused`, `with_test_content_answers_the_inner_reads`;
    in the server, `cached_generation_has_no_content`.
  - Accept: `cargo test -p hyperion-game content`, wasip1 and `cargo test -p hyperion-server
session::generated` pass; `just ci` passes.

### G10.T3 Materialisation, the index and resolution

Size M. `MaterialisationIndex` in `Game` and its loan through `TickContext`; `ContentCx`;
`materialise`; the index's drop of `Source`'s kept values in G03's sync wrapper and its rebuild in
`Game::restore`, `RestoreGameError::Content`; `DurableRef::of` and `resolve`;
`TestCommand::Materialise`; the scenarios `content_materialised` and `content_despawned` (a beacon
despawned by an edit) in `scenarios()` (notes 4, 5, 9).

- Tests: `a_key_materialises_once_however_often_it_is_asked`,
  `a_materialised_beacon_equals_its_definition_at_that_time`, `a_part_is_indexed_under_its_slot`,
  `keys_asked_together_take_ids_in_key_order`, `content_spawned_mid_tick_is_seen_after_its_sync`,
  `a_part_key_is_not_a_root`, `a_despawned_contents_key_leaves_the_index`,
  `a_durable_ref_of_content_names_its_key`, `a_despawned_play_born_reference_never_resolves_again`,
  `restore_rebuilds_the_index`, `restore_refuses_a_key_on_two_entities`; G03's and G05's
  scenario suites over the new scenarios.
- Accept: `cargo test -p hyperion-game content`, `cargo test -p hyperion-game replay` and wasip1
  pass; `just ci` passes.

### G10.T4 Demotion and the delta

- **G10.T4.a The delta store.** Size M. `ContentState` in `SessionState`, `DeltaStore`, `Delta`
  (its `wake` always `None` here, and `ContentState.check` too until T6); `demote` and
  `DemoteContentError`; `Detached`, `TickContext::detached` and `Game::scratch_rows` in G03's
  `game.rs`, and `content::scratch_rows`; the comparison over `Row` and `RowPatch`; a return's
  patch; `TestCommand::{Demote, Tally}`, a `Tally` on content in Seed rejected;
  `Rejection::ClockBackward` and its `convert/session.rs` arm (`internal`), unless G09.T2 has them
  (R6.4, R6.7); the "Play state" lines (note 9's, and note 2's on a definition's spawn) in
  `.claude/skills/sim-determinism/SKILL.md` and `.claude/agents/determinism-auditor.md`;
  `SNAPSHOT_FORMAT` bumped, its step adding the empty content state, a kept format (notes 2, 4, 6,
  7, 9).
  - Tests: `demoting_and_materialising_at_one_time_gives_back_every_row`,
    `an_untouched_demotion_leaves_no_delta`, `a_tally_changed_and_changed_back_leaves_no_delta`,
    `a_parts_delta_is_kept_under_its_slot`, `a_key_is_never_both_materialised_and_in_the_store`,
    `demotion_refuses_a_craft_not_on_rails`, `a_play_born_part_holds_its_parent`,
    `a_moored_ship_holds_its_beacon`, `a_tally_on_content_in_seed_is_rejected`,
    `scratch_rows_equal_a_live_spawns_whatever_its_ids`,
    `two_worlds_differing_in_one_delta_hash_apart`, `a_clock_before_now_is_refused` (G04's
    `time_may_go_back_by_a_placement`, if this task lands before G09.T2); the scenario
    `content_demoted` (a demotion and a return).
  - Accept: `cargo test -p hyperion-game content`, `cargo test -p hyperion-game migrate`,
    `cargo test -p hyperion-game replay` and wasip1 pass; `just ci` passes.
- **G10.T4.b Moving content across Seed.** Size M. A courier's `Motion` in its delta; G10's arm
  of G03's `SegmentEnd` handler, renewing an untouched content mover from its definition; its
  return through `set_motion`; `GameEvent::ContentWake`, its handler and the delta's `wake`;
  `ContentWake` a happening in G04's placement rule (notes 5, 6, 8).
  - Tests: `a_courier_demoted_and_returned_equals_one_left_materialised`,
    `an_untouched_courier_leaves_no_delta_and_holds_no_wake` (its segment renewed while
    materialised), `an_untouched_couriers_segment_end_takes_its_definitions_next_segment` (the
    arm's result against `motion(t_k)`, by value),
    `an_untouched_courier_demoted_at_a_span_boundary_leaves_no_delta` (either `seq` order),
    `a_moved_courier_renews_from_its_state`,
    `a_demotion_cancels_the_couriers_own_segment_end`,
    `a_demoted_courier_wakes_at_its_segments_end`, `a_return_before_the_wake_cancels_it`,
    `a_reloaded_wake_is_cancelled_by_its_saved_handle`, `a_clock_past_a_wake_is_refused`; the
    scenario `content_courier`.
  - Accept: `cargo test -p hyperion-game content`, `cargo test -p hyperion-game replay` and
    wasip1 pass; `just ci` passes.

### G10.T5 References across demotion

Size M. `TestEvent::Fuse` and its handler, and `TestOrder` read by a test system, each resolving
through `DurableRef`; G06's `craft_contact` taking a `DurableRef`, its call in `Views::rebuild`,
`ShipKnowledge` and the test readers; `TestContacts` (notes 8–10).

- Tests: `a_fuse_held_by_another_survives_its_targets_demotion_and_finds_it_again`,
  `a_fuse_firing_while_its_target_is_in_seed_finds_nothing`,
  `a_handler_may_materialise_its_target_at_the_events_time`,
  `an_order_keeps_its_target_across_a_demotion`,
  `a_contact_of_content_is_the_same_contact_when_it_returns` (a view over `TestContacts`); G06's
  view tests, passing as before; the scenario `content_references`.
- Accept: `cargo test -p hyperion-game content`, `cargo test -p hyperion-game view`,
  `cargo test -p hyperion-game replay` and wasip1 pass; `just ci` passes.

### G10.T6 The band

Size M. `Anchor`; `GameEvent::ContentCheck`, its scheduling after a sync and its handle in
`ContentState`, a cadence re-anchored by G04's placement; `check_band` over the `candidates`
scratch; a refusal retried; a `content_band` group in G03's tick bench, one anchor and 64 beacons
in its system at 100,000× beside G08's case (note 11).

- Tests: `content_inside_enter_materialises_and_beyond_leave_demotes`,
  `an_anchor_between_enter_and_leave_changes_nothing`, `two_anchors_materialise_a_key_once`,
  `the_band_is_checked_every_64_seconds_of_game_time`, `no_check_is_scheduled_without_an_anchor`,
  `the_band_agrees_at_10x_1000x_and_100000x` (over 3,125 s of game time, 20,000, 200 and 2 ticks,
  the materialised keys, their rows and the delta store equal at each check's time),
  `a_pinned_systems_content_materialises_as_a_generated_ones`,
  `a_clock_placement_moves_the_content_check`; the scenario `content_band`.
- Accept: `cargo test -p hyperion-game content`, `cargo test -p hyperion-game replay` and wasip1
  pass; `cargo bench -p hyperion-game --features testing --bench tick -- content_band` runs on a
  pod, its tick time and checks a tick recorded in Risks with the CPU (R1.10); `just ci` passes.

### G10.T7 The deltas on disk

- **G10.T7.a The log and its marks.** Size M. `deltas_dir` and the reserved names' documentation;
  `session/deltas.rs`; in G05's `SaveWriter`, the diff against the last written set appended and
  synced before the read-back, a refused save's lines cut back, the set emptied in
  `session.json`; `SessionMarks.deltas`, lenient as the wrapper's fields are (R3.13); the fold in
  `read_session_file`, so the open, the read-back and `check_segment` see one set; the cut at
  reopen (note 12).
  - Tests (`session/deltas.rs`; `tests/session_deltas.rs`, a standalone session under
    `tokio::time::pause`): `a_save_appends_only_the_deltas_changed_since_the_last`,
    `session_json_holds_no_delta`, `lines_past_the_mark_are_cut_at_reopen`,
    `a_torn_last_line_is_dropped`, `a_log_of_another_format_refuses_the_session`,
    `a_keyframe_replays_with_the_deltas_of_its_mark` (`check_segment` over `WithTestContent`),
    `a_reopened_session_gives_back_a_demoted_beacons_tally`; G05's
    `session_file_wire_form_is_pinned`, re-pinned with the mark.
  - Accept: `cargo test -p hyperion-server --test session_deltas` and `cargo test -p
hyperion-server session::deltas` pass; `just ci` passes.
- **G10.T7.b Generations, migration and compaction.** Size M. The `Tree` visitor over columns and
  patches; the fold into the tree before the chain; a migrated open's new generation; compaction
  at a save; a generation's removal once no kept keyframe names it; the log golden
  `tests/snapshots/deltas-format-<n>.jsonl` beside `format-<n>.json` (R4.18).
  - Tests: `a_delta_written_under_an_older_format_opens_migrated` (a test chain changing a test
    component's form), `a_migrated_open_writes_a_new_generation`,
    `a_save_compacts_once_dead_lines_outnumber_live_keys`,
    `a_generation_named_by_a_kept_keyframe_stays`, `every_kept_deltas_format_opens`.
  - Accept: `cargo test -p hyperion-server session::deltas` and `cargo test -p hyperion-game
migrate` pass; `just ci` passes.

### G10.T8 Proper time and history across Seed

Size S, after G09. `RetiredHistories` keyed by `DurableRef` (R3.35), saved through G03's
`map_as_pairs` (R6.3), and `Delta.lag`, one `SNAPSHOT_FORMAT` step for both; G09's
`after_sync(world, ctx, despawned: &[(EntityId, DurableRef)])` taking note 4's pairs as its
argument, keying a content entry by its `GenKey` (R7.4); at demotion the lag beside
the retired history and, if the content has a delta, in it; at a return the entry taken
back, its `PruneRetired` cancelled, the history's Seed span covered by a `HistoryPiece::Segment` of
the path it followed, and the lag folded across Seed in `fold_window`s, its `FoldProperTime`
scheduled anew (note 13).

- Tests: `a_demoted_contents_history_is_retired_under_its_key`,
  `a_demoted_couriers_history_still_answers_a_retarded_solve`,
  `a_returned_couriers_history_covers_its_time_in_seed`,
  `retired_histories_round_trip_through_json_as_pairs`,
  `tau_after_a_demotion_and_return_matches_tau_left_materialised` (to the folds' rounding, which
  G09 states), `a_lag_in_a_delta_outlives_the_historys_prune`; the scenario `content_history`.
- Accept: `cargo test -p hyperion-game content`, `cargo test -p hyperion-game migrate`,
  `cargo test -p hyperion-game replay` and wasip1 pass; `just ci` passes.

## Verification

Every task's acceptance passes. Step 10's check (spec:770-771) is T4.a's row test, T4.b's courier
against one left materialised and T5's references, natively and on wasip1, with load identity
across a demotion, a return and a wake; T7 reopens a demoted beacon's tally and migrates an old
log; T6's rates agree, its bench figure provisional (R1.10).

## Generator and play versions

No task moves generated output, and none opens a stream, so `GENERATOR_VERSION` is unchanged and
no tag is reserved. T2.a, T3, T4.a, T4.b, T5, T6 and T8 change play output and each bumps
`PLAY_VERSION` once, re-blessing the game's goldens with `just bless`. T2.a, T4.a and T8 each bump
`SNAPSHOT_FORMAT` with a step and a kept format; G09 runs beside this plan, and the later of the
two to land renumbers its steps and kept formats onto the earlier's (R4.31). A variant added to
`GameEvent`, `TestCommand` or `TestEvent` bumps no format: every kept form still opens, and the
`PLAY_VERSION` bump refuses the new one to an older build (G05 Design note 4). Reserved: content
kinds (`0xff00`–`0xffff` for tests, `0xff01` and `0xff02` taken), `GenKey`'s text, the groups, the
two events, `SessionState.content`, `deltas/content.v1.<n>.jsonl` and `SessionMarks.deltas`.

## Risks and open points

- **Brainstorm correction: deltas reach `deltas/` with the save, not at demotion.** Spec 416-417
  has demotion write the delta under `deltas/`. The delta is world state at demotion, hashed and
  replayed, since a return reads it, and the save writer appends it with the next save, in
  generations migrated with the snapshot (note 12; R3.40, R4.18).
- **Brainstorm correction: the materialisation index is not saved.** Spec 602 lists it in
  `session.json`; it is rebuilt from the saved `Source` column on restore (note 4; R2.3).
- **Brainstorm correction: a mover's delta carries its segment only if play changed it.** Spec
  419-420: "A moving entity's delta carries its last segment". An untouched mover renews from its
  definition and leaves no delta (note 6; R6.5); one with a delta segment wakes at its
  `valid_until` (note 8; R3.30), where the spec gives Seed no events.
- **Brainstorm correction: play-born entities and links hold their content.** Beside spec 422-423,
  content which a relation links to an entity outside it, a play-born part or a moored ship, does
  not demote (note 7).
- **Brainstorm correction: the band's crossing is found up to 64 s late** (R3.28). Spec 497-499 has
  a threshold act at the point of G where it is crossed. The band is checked every 64th point of
  G, so a fast anchor needs a kind's `enter` wide enough for 64 s of closing.
- **Decision 6: no task pays a large cost for exact replay alone.** A return reads the deltas,
  and compaction bounds the generations kept for keyframes (R4.18).
- **`Game::scratch_rows` takes `generated`, beyond R6.5's sketch.** `Game` holds no
  `GeneratedData` (G03's `begin_tick` and `finish_tick` take it a call), and a definition's
  `spawn` may read the generator, so the scratch spawn needs one passed in.
- **The band's cost.** T6's figure is provisional (R1.10), the scratch spawns of its demotions in.
- **Light from content.** G09's `ReceivedLight` keys sources by `EntityId`, so light from content
  arrives under a new ID after a return until the sensors plan keys it by `DurableRef`.

### Re-validate first

Decision 11 (2026-12-22) ended the first series with the ECS, G01 to G03. Before a task of this plan
starts, run the `revalidate-plan` skill over it against the ECS as built, and ask of each task
whether it belongs to the series then open, as the README's "What belongs in this series" asks it of
the ECS. Known already:

- **G02.T11, rows and patches, comes first.** It was deferred with this plan, its only consumer
  (L12.2): build it, with `out_of_rows { }` on the columns G08 and G09 name, before T4.a.
- **What G03 no longer gives:** `Motion`, `LinearSegment` and `SegmentEnd` (G08, "Taken from G03");
  `spawn.rs`, so the wrapper after each sync is where content reacts to a despawn (L12.9);
  `SessionState` (G04) and `map_as_pairs` (G05); and the server's `testing` dev-dependency (G04).
- **The test kinds' numbers.** G03 takes `0xF000` for `TestUnit` and `0xF001` for `TestPiece`; the
  kinds here take the next ones up, or reuse G03's where a plain unit would do.
- **Generated data** (L12.6): G03.T8's commit has landed with the first plan that read the
  generator, or lands here.
- **The figures of the band and the `ContentCheck` interval** are tuned for play; rule on them anew.
