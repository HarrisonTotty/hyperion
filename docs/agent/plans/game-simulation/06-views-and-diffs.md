# Plan G06: Views and diffs

- **Status:** a later series, the server's (Decision 11, 2026-12-22; L12.11). The plan is kept as
  written and no task of it starts until that series opens. What it says of G02 and G03 is of before
  that decision: [Re-validate first](#re-validate-first), at the end, lists what changed.
- **Step:** 5 of the brainstorm's
  [Suggested order of attack](../../brainstorming/game-simulation-ecs.md#suggested-order-of-attack).
- **Depends on:** [G03](03-the-game-skeleton.md) and [G04](04-the-session-host.md) as built, and
  through them G02's M1, with G02.T9 (change detection) landed before G06.T2.
- **Specification sections covered** (in
  [the specification](../../brainstorming/game-simulation-ecs.md)): "Replication out", whole;
  "Never on the wire as truth" of "Entities and the generator's IDs"; step 4's "rebuild the views
  that changed" of "The schedule and the tick", as R1.8 moves it; "The test harness"'s view
  rebuilds in the bench; the row "Craft through `CraftSource`; `SceneCraftDto`" of "What the
  sessions plan was asked for"; step 5's acceptance.

## Goal

When this plan is done, a session's views are built in the game and diffed at send. After every
`finish_tick` the session thread lends the game to `Views::rebuild`, the one game call that reads
Knowledge or change ticks, which rebuilds each open interest group's view and returns those that
changed; once the thread's probe passes, the server publishes each as an `Arc` through a `watch`,
and each subscription diffs the latest view against what it last sent, at the moment it sends, so
a reader that misses pushes converges on the full view. A view is keyed records, whole records
replaced: the scene's craft, keyed by Knowledge's contact or, in the labelled ground-truth mode
alone, by `EntityId`, each a Rails craft's segment and `valid_until`. `SceneCraftDto` is out of
draft with a ts-rs type per record and a delta type; `CraftSource` and `SceneKnowledge` come from
the session, the latter the universe's Knowledge read as the ship's. The rebuild is in the tick
bench. No gameplay is built.

## Scope and non-goals

In scope: the game's `view` module (interest groups, collections, `diff`, the craft view, its
whole and incremental rebuild, the Knowledge reader) and the lint on the stamp readers; the bench
cases; the wire types; the scene topic on views, the diff at send, the session's publisher,
`SessionCraft` and `ShipKnowledge`; the ground-truth switch; the client's reading of the new craft
records and their deltas.

Not here:

- Coarse and Fine craft in the records, their segments' conversion and the client's evaluation of
  them, and `planned_path` (G08, R4.19, R4.20); `DurableRef` keys (G10.T5).
- What a contact's record shows of a craft (its track, retarded and uncertain): the sensors plan.
  Until then only a test reader names a craft a contact (Design note 5).
- The scene's generated bodies, which stay with R03's `SceneCore` (Design note 2).
- Station views, modes and ship alerts: the ship-systems plan, over these views (Design note 3).
- The session messages, commands and `StationDto` (G07); saving Knowledge (G05).
- The developer's inspector, and any console's mark for ground truth beyond the wire's label.

## Provides

Sketches; every type derives what `rust-dev.md` asks. Under `crates/hyperion-game/src/view/`:

```rust
// mod.rs: collections, deltas, the view
pub trait ViewRecord: Clone + PartialEq + fmt::Debug {
    type Key: Clone + Ord + fmt::Debug;
    fn key(&self) -> &Self::Key;
}
pub struct Collection<R: ViewRecord> { /* records: Vec<Arc<R>>, keys strictly increasing */ }
impl<R: ViewRecord> Collection<R> {
    pub fn from_records(records: impl IntoIterator<Item = R>)
        -> Result<Self, BuildCollectionError>;          // a duplicate key
    pub fn get(&self, key: &R::Key) -> Option<&R>;
    pub fn iter(&self) -> impl ExactSizeIterator<Item = &R>; // key order
    pub fn len(&self) -> usize;
    pub fn is_empty(&self) -> bool;
    pub fn apply(&mut self, delta: &CollectionDelta<R>) -> Result<(), ApplyDeltaError>;
}
pub struct CollectionDelta<R: ViewRecord> { pub upserts: Vec<Arc<R>>, pub removes: Vec<R::Key> }
pub fn diff_collection<R: ViewRecord>(sent: &Collection<R>, latest: &Collection<R>)
    -> CollectionDelta<R>; // both lists in key order; empty when equal
pub struct View { /* tick: Tick, craft: Collection<CraftRecord> */ }
impl View {
    pub fn new(tick: Tick, craft: Collection<CraftRecord>) -> Self;
    pub fn tick(&self) -> Tick;
    pub fn craft(&self) -> &Collection<CraftRecord>;
    pub fn apply(&mut self, delta: &ViewDelta) -> Result<(), ApplyDeltaError>;
}
pub struct ViewDelta { pub craft: CollectionDelta<CraftRecord> } // is_empty()
pub fn diff(sent: &View, latest: &View) -> ViewDelta;
pub enum ApplyDeltaError { RemovesUnheld, OutOfOrder }
pub enum BuildCollectionError { DuplicateKey }

// interest.rs
pub struct InterestGroup { pub ship: Id<Ship>, pub scope: ViewScope, pub mode: ViewMode }
pub enum ViewScope { Scene }              // a topic; a station's scope joins with its collection
pub enum ViewMode { Knowledge, GroundTruth }

// knowledge.rs: the reader the server implements, as it implements `GeneratedData`
pub struct ContactRef(NonZeroU32);        // new(u32) -> Option<Self>, get() -> u32
pub trait KnowledgeReader {
    fn craft_contact(&self, ship: Id<Ship>, craft: EntityId) -> Option<ContactRef>; // G10.T5:
    fn revision(&self) -> u64;            // rises with every change that can move a contact
}                                         // `craft` becomes a `DurableRef`

// craft.rs
pub enum CraftKey { Contact(ContactRef), Entity(EntityId) } // Entity in ground truth alone
pub struct CraftRecord { /* key: CraftKey, motion: Motion */ }
impl CraftRecord {
    pub fn new(key: CraftKey, motion: Motion) -> Self;
    pub fn motion(&self) -> &Motion;
}
impl ViewRecord for CraftRecord { type Key = CraftKey; /* … */ }

// views.rs
pub struct Views { /* BTreeMap<InterestGroup, Group { view, built: Tick, revision, keys }> */ }
impl Views {
    pub fn open(&mut self, group: InterestGroup);  // built whole at the next rebuild, open or not
    pub fn close(&mut self, group: &InterestGroup);
    pub fn invalidate(&mut self);                  // every group whole next time
    pub fn view(&self, group: &InterestGroup) -> Option<&Arc<View>>;
    /// The one game call that reads Knowledge or change ticks (R1.8, R2.4): after every
    /// `finish_tick`, on a shared borrow. Yields the groups whose view changed.
    pub fn rebuild<'v>(&'v mut self, game: &Game, knowledge: &dyn KnowledgeReader)
        -> impl Iterator<Item = (&'v InterestGroup, &'v Arc<View>)>;
}
// testing/views.rs (new, in G03's `testing/`, feature `testing`): EveryCraftContact, a reader
// naming every craft
// clippy.toml: changed_since, removed_since and untouched_since banned (R4.28)
```

Under `crates/hyperion-server/src/`:

```rust
// scene/sensing.rs, reshaped
pub trait SceneKnowledge: KnowledgeReader + fmt::Debug + Send + Sync {
    fn grant(&self, body: BodyId, asked: DetailLevel) -> DetailLevel;
}
pub trait CraftSource: fmt::Debug + Send + Sync {
    fn open(&self, session: &SessionHandle, mode: ViewMode)
        -> BoxFuture<'static, Result<watch::Receiver<Arc<View>>, OpenViewError>>;
}
pub enum OpenViewError { SessionEnded }
// GrantAsked and NoCraft stay; CraftState goes.
// session/views.rs
pub(crate) struct ViewPublisher { /* Views, a watch::Sender<Arc<View>> per open group */ }
impl ViewPublisher {
    pub(crate) fn open(&mut self, group: InterestGroup) -> watch::Receiver<Arc<View>>;
    pub(crate) fn rebuild(&mut self, game: &Game, knowledge: &dyn KnowledgeReader); // post-tick
    pub(crate) fn publish(&mut self);              // once the probe passes (R4.23)
}
// session/inbox.rs: Control::OpenView { scope, mode, reply: oneshot::Sender<watch::Receiver<…>> }
// session/mod.rs: SessionHandle::open_view(scope, mode)
//     -> Result<watch::Receiver<Arc<View>>, OpenViewError>;
// SessionStart gains knowledge: Arc<dyn KnowledgeReader + Send + Sync> (R4.24)
// session/seams.rs: SessionCraft (CraftSource), ShipKnowledge (SceneKnowledge)
// convert/session.rs
pub(crate) fn scene_craft(record: &CraftRecord) -> SceneCraftDto; // exhaustive over `Motion`
pub(crate) fn craft_key(key: &CraftKey) -> CraftKeyDto;
pub(crate) fn craft_changes(delta: &CollectionDelta<CraftRecord>)
    -> ViewDeltaDto<SceneCraftDto, CraftKeyDto>;
// config.rs: `--ground-truth-views` (HYPERION_GROUND_TRUTH_VIEWS, off);
// ServerConfigBuilder::ground_truth_views(bool); scene_knowledge and craft_source as test overrides
```

Under `crates/hyperion-protocol/src/` (each optional field `#[serde(default, skip_serializing_if =
"Option::is_none")]` and `#[ts(optional)]`, as `tidal_radius_m` is):

```rust
// scene.rs
pub struct SceneCraftDto {
    pub craft: CraftKeyDto,
    pub hull: Option<String>,                    // optional: no hull definitions yet
    pub state: KinematicsDto,                    // at a segment's reference time, or a sample's
    pub segment: Option<CraftSegmentDto>,        // present for a craft on Rails
    pub valid_until: Option<UniverseTime>,       // the segment's end; absent: holds on
    pub attitude: Option<AttitudeDto>,           // optional: no attitude before the flight model
    pub planned_path: Option<Vec<KinematicsDto>>,
}
pub enum CraftKeyDto { Contact { contact: u32 }, Entity { entity: EntityIdHex } } // tag "kind"
pub enum CraftSegmentDto { Linear }              // tag "type"; growing (G08's kinds)
pub struct AttitudeDto { pub quaternion: [f64; 4], pub angular_velocity_rad_s: [f64; 3] }
// SceneNotificationDto.craft: Option<ViewDeltaDto<SceneCraftDto, CraftKeyDto>> (T6.b)
// SceneSubscribeRequest.mode, SceneStateDto.mode: Option<ViewModeDto> (T7.b)
// view.rs
pub struct ViewDeltaDto<R, K> { pub upserts: Vec<R>, pub removes: Vec<K> }
pub enum ViewModeDto { Knowledge, GroundTruth }
// primitives.rs
hex64_newtype!(EntityIdHex, "an entity's ID");
```

In the client, `applySceneNotification` (`apps/hyperion/src/renderer/src/lib/scene/sceneWire.ts`)
applies a craft delta by key, and `SceneCraft` (`lib/scene/model.ts`) takes the key, an optional
hull and attitude, and the segment's `valid_until`.

## Consumes

- **G02:** `EntityId`, `Id<K>` and `Id::raw`, iteration in ID order; `Tick`; from G02.T9,
  `Column::changed_since(t)` (the rows stamped after `t`, `(EntityId, &T)` in ID order; no
  `added`, R2.11), `Column::removed_since(t)` (the log for `t = now − 1`, R2.3) and
  `Column::untouched_since(t)` (one comparison).
- **G03:** `Game`'s `tick()` and `world()`; the `Core` group's `motion` column, `Ship`, `Id<Ship>`;
  `Motion::Rails(Segment)`, `Segment::Linear(LinearSegment)` (`state_at`, `frame`, an optional
  `valid_until`, and `start_state`, the line's reference state, which `scene_craft` reads for a
  record's `state`, R5.1; `Clone + PartialEq`), `State`, `FramePosition`; `testing::Scenario`
  (its `edit` runs in step 1, after the tick's commands) and `NoGeneration`; `benches/tick.rs`
  (`required-features = ["testing"]`, groups `tick/{design,churn}`); the game's `clippy.toml` and
  "Play state".
- **G04:** `SessionHandle` (`ship()`, `scene()`), `SessionStart`, `Control` ("G05 and G06 add
  theirs"), the thread's post-tick call after G04's ship and crew publication, its second probe;
  `Command::Place(Placement)` with `PlacedCraft::New`, `Existing` and `Ship`, `Command::Remove`,
  `Effect::Placed`, under the `Server` origin; `AppState::sessions`.
- **G05:** a reopened session restored into a new thread (empty `Views`); the open's clone of the
  universe's Knowledge holder (G05 Design note 11), passed as `SessionStart::knowledge`.
- **R03, as built:** `SceneCore`, the scene topic, `ScenePush` and its merge, `Subscriptions`'
  `next_step` and `offer`, `SceneKnowledge`, `CraftSource`, `GrantAsked`, `NoCraft`.
- **Plan 12, as built:** `PersistedKnowledge`, held per universe by `UniverseContacts::of`
  (`crates/hyperion-server/src/alerts/contacts.rs:44`).

## Design notes

1. **The game builds, the server publishes and diffs at send** (R1.8). `Views::rebuild` takes
   `&Game`, so interest cannot feed back into play (spec:581-582) by the borrow checker. It is the
   only reader of change ticks, their summaries and removal logs (R2.4): the game's `clippy.toml`
   bans `changed_since`, `removed_since` and `untouched_since`, and `view/views.rs`'s helpers alone
   `#[expect]` them (R4.28). Nothing a view holds is saved, hashed or logged. The rebuild runs in
   the thread's post-tick call after every `finish_tick` (R2.4), after G04's ship and crew
   publication; the views are published only once the thread's second probe passes, so a tick run
   under flush-to-zero sends none (R4.23, G04 Design note 3).
2. **A view holds world state only.** Systems and bodies are generated, not entities
   (spec:412-413). The scene's bodies stay with R03's `SceneCore` on the pool, which reads the body
   cache; building them on the session thread would put generation in the tick budget. The scene
   notification carries both: the core's bodies, the view's craft.
3. **The three filters** (spec:580-582; R3.16). Knowledge: the reader (note 5). Station or topic:
   the group's `ViewScope`, the scene alone until a station holds state of its own (Decision 4).
   Rate: per record, by its tier (spec:592-593). A Rails record changes only with its segment, so
   a coasting craft costs nothing between events; a Fine sample changes each tick (G08); a slow
   reader is conflated by the diff at send.
4. **Keys.** A craft record is keyed by `CraftKey::Contact` from the reader in Knowledge mode and
   by `CraftKey::Entity` in ground truth, so an `EntityId` reaches a view only there (spec:409-411).
   Records are diffed by key, so a craft that changes contact is a remove and an upsert. The
   group's own ship is in neither mode's craft: the scene's `ship` states it, and from G08.T3 its
   `ship_segment`, a `CraftSegmentDto` the client places the ship by (R6.1).
5. **The Knowledge reader.** `craft_contact` takes the ship, so per-ship keying (R1.6) changes the
   server's implementation, not the trait; G10.T5 makes its craft a `DurableRef`. A change of
   `revision` rebuilds the group whole, since Knowledge lives outside the world and its change
   ticks. In Knowledge mode a contact's record is the craft's `Motion` until the sensors plan gives
   contacts their tracks. Production's `ShipKnowledge` names no craft, so no truth leaks; only test
   readers name contacts.
6. **Whole and incremental rebuilds.** A group is built whole when opened, again on every `open`
   of it (R2.4: "on subscribe"), after `invalidate`, on a new revision and when its built tick is
   not the game's previous one, so `removed_since` is asked only for `now − 1` (R2.3). Otherwise the
   rebuild skips a group whose `motion` column is `untouched_since` its built tick with no removal,
   or reads `removed_since(built)` first, then `changed_since(built)`, as a removal and a
   re-insert in one tick appear in both, and merges the few changed records into the last view in
   one pass. A collection is a `Vec<Arc<R>>` in key order, so a rebuild copies pointers, not
   records, and an unchanged record is the same `Arc` in every view, which the diff skips by
   `Arc::ptr_eq`. An unchanged group yields nothing. The whole build walks the column in ID order
   and sorts by key: no hash map reaches a view. Restore stamps every row with the snapshot's tick
   (R2.3) and G05 restores into a new thread, whose `Views` start empty, so no view outlives a load;
   `invalidate` serves a restore in place, should one come.
7. **The diff at send** (spec:587-591). The pending push holds the latest view, which wins any
   merge. The connection diffs it against the subscription's last-sent view when it numbers the
   notification, keeps the view in the `Unsent` and `Ready` it hands out, and counts it sent only
   when the frame is queued. A waiting notification folded with later changes is diffed again
   from the last-sent view, never from the one it never sent. The opening state sets the first.
   The spec's delta `seq` is the notification's `sequence`, numbered when sent, as R03's Design
   note 4 has it, so a gap is still a server bug.
8. **`SceneCraftDto` out of draft.** No build has sent a craft: `NoCraft` lists none and
   `GrantAsked` names none (`scene/sensing.rs:33-57`), and the core sends a list only once one
   held craft (`scene/core.rs:359-371`). So reshaping it and the notification's `craft` leaves
   `PROTOCOL_VERSION` where it stands (R3.11), and the first build that sends one sets
   its shape, as the surface section's did (`crates/hyperion-protocol/src/lib.rs:177-186`). The
   paragraph T5 adds to the version's comment names no number (R4.32). Only what the scaffolding
   always holds is required: hull and attitude are optional until a craft plan and the flight
   model fill them (R3.18), and the client draws `TEST_HULL` and its stand-in attitude
   (`view/scene/fromServer.ts`) without them, as today. `CraftSegmentDto` is a growing enum, named
   so in the comment and shared by R6.1's `ship_segment`, and every record carries its `state`. A
   linear segment's state is its formula, x(t) = x₀ + v (t − t₀), the coast the client already
   draws. `scene_craft` matches `Motion` and `Segment` with no wildcard, so each kind G08 adds
   ships with its conversion and the client's evaluation in its own task (R4.19, R4.20).
9. **The seams.** `CraftSource` opens a view on the scene's session (`open(session, mode)`)
   instead of polling a list (`craft_at`), since only a held view can be diffed against what was
   sent. `SessionCraft`, the default, calls `SessionHandle::open_view`; a test source holds a
   `watch` of fixed views. `SceneKnowledge` keeps `grant` and takes `KnowledgeReader` for craft.
   `ShipKnowledge` wraps the universe's `PersistedKnowledge` (R1.6): the holder's clone G05's open
   keeps, passed upcast as `SessionStart::knowledge` (R4.24; trait upcasting is stable since Rust
   1.86, <https://blog.rust-lang.org/2025/04/03/Rust-1.86.0/>), and the same holder through
   `UniverseContacts::of` for the scene topic's grants. It answers as `GrantAsked` does, with a
   constant `revision`, until the sensors plan writes bodies' levels and craft contacts (R09
   Design note 16 asks for the first). The config's `scene_knowledge` is a test override.
10. **Opening and closing a view.** Opening is the inbox's Control class (spec:557): the scene
    topic asks `SessionHandle::open_view`, and the thread, between ticks, opens the group (a
    receiver watching from before its first build), rebuilds, probes, publishes and only then
    answers. Closing is the receiver's drop: each `publish` drops a group whose sender has no
    receiver (`watch::Sender::receiver_count`, tokio 1.53.3,
    <https://docs.rs/tokio/1.53.3/tokio/sync/watch/struct.Sender.html>), so an aborted topic task
    leaks no view and no close message is needed.
11. **Ground truth is a server switch** (R3.17). `--ground-truth-views`
    (`HYPERION_GROUND_TRUTH_VIEWS`), off by default. A scene subscription asking
    `mode: ground_truth` without it is refused `bad_request` naming `mode`. With it, the state
    says `mode`, its craft are keyed by entity and its bodies are granted the level asked
    (`GrantAsked`): the one way truth reaches the scene.
12. **The 64 Hz craft push retires.** The topic's craft tick (`scene/topic.rs:297`) and
    `CRAFT_PUSH_INTERVAL` (`limits.rs:122`) go: views are published after ticks, and a Rails craft
    is sent only when its segment changes. R03.T15's 0.191 MB/s for ten craft at 64 Hz is
    superseded; G08's Fine samples bring a per-tick record back. The hand-run latency measurement
    (`bulk.rs`, `push_latency_on_loopback`) keeps a test source that publishes at 64 Hz.
13. **Where the tests run.** The game's suites are `#[cfg(test)]` modules under
    `crates/hyperion-game/src/view/`, over `crate::testing`, natively and on wasip1 (R3.37, R4.11).
    A server test that places other craft is a unit test over `crate::testing`'s server, reaching
    the universe's `SessionHandle` through `AppState::sessions` and submitting `Place` and `Remove`
    under `Server`; a WebSocket test runs on the wall clock with `patiently` bounds, as
    `tests/scene.rs` does (R4.24).
14. **The bench** (spec:664-665). G03's `benches/tick.rs` gains the rebuild after the tick at both
    loads, in both modes, with `testing::EveryCraftContact`, run by `cargo bench -p hyperion-game
--features testing --bench tick -- view_` (R4.11). Pod figures are provisional and a miss is a
    finding (R1.10). How `changed_since` scans its stamps (one summary a column or per block, the
    spike's S4) is G02's; the bench records what the rebuild costs on it.

## Tasks

### G06.T1 Collections, deltas and `diff`

#### G06.T1.a Collections and their diff

Size S; needs nothing of G02 (L11.1). `crates/hyperion-game/src/view/mod.rs` (new), `lib.rs` (`pub
mod view`): `ViewRecord`, `Collection`, `CollectionDelta`, `diff_collection`, `Collection::apply`,
`BuildCollectionError`, `ApplyDeltaError` (Design note 7).

- Tests (unit, in `view/mod.rs`, over a test record):
  `a_diff_applied_to_what_was_sent_gives_the_latest`, `a_collection_diffed_with_itself_is_empty`,
  `upserts_and_removes_are_in_key_order`, `an_unchanged_record_is_not_upserted`,
  `a_remove_of_a_key_not_held_is_refused`, `a_duplicate_key_is_refused`,
  `diffs_from_what_was_sent_converge_whichever_views_are_skipped` (24 collections from a fixed
  integer generator, each of the 2¹² send patterns over the first 12, then the last).
- Accept: `cargo test -p hyperion-game view::` and
  `just _wasip1 nextest run --target wasm32-wasip1 -p hyperion-game -E 'test(/view::/)'` pass;
  `just ci` passes.

#### G06.T1.b Interest groups

Size S; after G03.T11. `view/interest.rs` (new): `InterestGroup`, `ViewScope`, `ViewMode` (Design
note 6).

- Accept: T1.a's.

### G06.T2 The craft view, built whole

Size M. `view/knowledge.rs`, `view/craft.rs`, `view/views.rs` (new); `view/mod.rs` gains `View`,
`ViewDelta`, `diff` and `View::apply`; `testing/views.rs` (new, declared and
re-exported by G03's `testing/mod.rs`): `EveryCraftContact`.
`Views::rebuild` builds every open group whole and yields those whose view differs from the last.
The game's `clippy.toml` bans the three stamp readers not yet banned, reason "R2.4: only
`Views::rebuild` reads change stamps" (Design notes 1 and 3 to 5).

- Tests (unit, in `view/views.rs`, over `crate::testing::Scenario` with five craft on Rails and a
  reader naming two of them): `a_knowledge_view_holds_the_contacts_keyed_by_contact_alone`,
  `the_ship_is_not_among_its_own_craft`,
  `a_ground_truth_view_holds_every_other_craft_keyed_by_entity`,
  `a_rails_record_holds_its_craft_s_motion`, `a_view_built_twice_is_the_same`,
  `a_rebuild_that_changes_nothing_yields_no_view`, `a_closed_group_is_not_rebuilt`.
- Accept: `cargo test -p hyperion-game view::` and
  `just _wasip1 nextest run --target wasm32-wasip1 -p hyperion-game -E 'test(/view::/)'` pass;
  each ban is checked once on a pod by a deliberate call that `just lint` refuses, then removed,
  recorded under Risks; `just ci` passes.

### G06.T3 The incremental rebuild

Size M. `view/views.rs`: each group's built tick, reader revision and entity-to-key index; the
incremental path from `untouched_since`, `removed_since` and `changed_since`, its helpers alone
`#[expect]`ing the ban; the whole build on `open`, after `invalidate`, on a new revision and when
the built tick is not the previous one (Design note 6).

- Tests (unit, in `view/views.rs`): `an_incremental_rebuild_equals_a_whole_one_after_every_tick`
  (40 ticks of `Scenario` edits in which craft are spawned, one is despawned, one is re-segmented
  at its `valid_until` and one is despawned in the tick it was re-segmented),
  `a_new_knowledge_revision_rebuilds_the_view_whole`, `opening_an_open_group_rebuilds_it_whole`,
  `after_invalidate_every_view_is_built_whole`,
  `a_rebuild_asks_the_reader_only_of_the_craft_that_changed` (a counting reader: one question per
  changed craft), `a_contact_s_new_key_is_a_remove_and_an_upsert`.
- Accept: `cargo test -p hyperion-game view::` and its wasip1 run, as in T2, pass; `just ci`
  passes.

### G06.T4 The rebuild in the tick bench

Size S. `crates/hyperion-game/benches/tick.rs` (G03's) gains, beside `tick/{design,churn}`,
`view_rebuild/{design,churn}/{knowledge,ground_truth}` (a tick, then the ship's scene group
rebuilt; and the rebuild alone) and `view_diff/churn/ground_truth` (`diff` of two consecutive
views, the work the diff at send does on the runtime) (Design note 14). Figures go under Risks as
built, with the pod's CPU model and load, each against the 4 ms budget with the tick's own time.

- Tests: none beyond the bench's; Clippy covers it under `--all-targets`.
- Accept: `cargo bench -p hyperion-game --features testing --bench tick -- view_` runs on a pod
  and its figures are recorded; `just ci` passes.

### G06.T5 `SceneCraftDto` out of draft

Size M. Protocol: `scene/craft.rs` (new, re-exported by `scene.rs`, L11.2: `SceneCraftDto` reshaped,
`CraftKeyDto`, `CraftSegmentDto`, `AttitudeDto`, its "draft" wording gone), `primitives.rs`
(`EntityIdHex`), `lib.rs` (exports; a paragraph of `PROTOCOL_VERSION`'s comment, without the number:
Design note 8, `CraftSegmentDto` growing); `just gen-protocol`; `packages/protocol/src/index.ts`.
Server: `CraftState::id` gives the key (`scene/sensing.rs`); the test sources' records
(`tests/common/scene.rs`'s `ten_craft_record`, `scene/topic.rs`, `bulk.rs`,
`convert/scene_fixture.rs`, `tests/scene.rs`); `tests/scene_knowledge.rs`'s contact names (`:33`,
`:55`) and its read of each craft's key (`:126-127`). Client: `lib/scene/model.ts`, `sceneWire.ts`'s
`toCraft` (the key as the model's craft name, `contact-7` or `entity-…`),
`view/scene/fromServer.ts`'s `viewCraft` (the stand-in attitude when none is sent),
`lib/scene/craft.test.ts`'s record, `test/sceneFixture.ts` and the view fixtures.

- Tests: `crates/hyperion-protocol/src/scene.rs`:
  `a_craft_states_its_key_state_and_segment_and_omits_what_it_lacks` (replacing
  `a_craft_omits_an_absent_planned_path`), `a_craft_key_is_a_contact_or_an_entity`,
  `a_craft_segment_is_tagged_by_its_type`; `primitives.rs`: `an_entity_id_is_16_hex_digits`.
  `sceneWire.test.ts`: "reads a craft without a hull or an attitude", "names a craft by its key";
  `fromServer.test.ts`: "draws a craft without an attitude nose along its velocity".
- Accept: `cargo test -p hyperion-protocol scene`, `cargo test -p hyperion-protocol entity_id`,
  `just gen-protocol-check`, `cargo test -p hyperion-server --test scene --test scene_knowledge`
  and
  `pnpm --filter hyperion exec vitest run src/renderer/src/lib/scene src/renderer/src/view/scene`
  pass; `just ci` passes.

### G06.T6 The scene on views

#### G06.T6.a The scene topic reads a craft view

Size M. `scene/sensing.rs`: `CraftSource::open`, `NoCraft` an empty view held open,
`OpenViewError`, `SceneKnowledge` on `KnowledgeReader`, `CraftState` and `is_contact` gone.
`scene/core.rs`: `craft`, `has_craft`, `craft_sent` and `build`'s craft argument gone (`:244-376`),
with their test `craft_are_the_contacts_and_an_empty_list_is_sent_once_when_the_last_leaves`, and
its three other `SceneKnowledge` fakes (`:1081`, `:1106`, `:1124`) on `KnowledgeReader`.
`scene/topic.rs`: the craft view opened with the scene on its session, the state's craft from
it, the task woken by its `changed()`, each new view converted and pushed as the whole list
(`ScenePush::craft` keeps its type until T6.b), the craft tick gone. `convert/session.rs` (new,
or G07's if it lands first): `scene_craft`, `craft_key`. `limits.rs`: `CRAFT_PUSH_INTERVAL` gone.
Tests' sources and fakes: `tests/common/scene.rs`'s `TenCraft` a fixed view, `tests/scene.rs`,
`scene_agree.rs`, `scene/topic.rs`, `bulk.rs`; `tests/scene_knowledge.rs` loses its craft half,
which T7.b's restrictive reader covers (Design notes 9 and 12).

- Tests: `tests/scene.rs`: `craft_are_pushed_when_their_view_changes_and_not_at_the_tick`
  (replacing `craft_are_pushed_at_64_hz_each_push_stating_its_time`: a second of heartbeats
  carries no craft, a new view one push); `scene/topic.rs`:
  `a_stuck_writer_gets_one_notification_with_the_latest_view_s_craft` (replacing the ten-craft
  stuck-writer test); `scene_agree.rs` over the fixed view; `convert/session.rs`:
  `a_rails_record_converts_to_its_state_segment_and_valid_until`.
- Accept: `cargo test -p hyperion-server scene`, `cargo test -p hyperion-server convert::session`
  and `cargo test -p hyperion-server --test scene --test scene_agree --test scene_knowledge` pass;
  `just ci` passes.

#### G06.T6.b Deltas diffed at send

Size M. Protocol: `view.rs` (new: `ViewDeltaDto`), `SceneNotificationDto::craft` as a delta,
`lib.rs`; `just gen-protocol`; `index.ts`. `subscriptions.rs`: `ScenePush::craft` holds the latest
`Arc<View>`; `Shared` keeps the last-sent view, which the topic sets with the state;
`PendingPush::into_body` takes it and diffs, and `from_body` takes the target view back (G07's
`Session` arm uses neither; whichever of T6.b and G07.T2 lands second adapts them, R6.7);
`Unsent` and `Ready` carry the view; `offer` and a waiting `Step::Send` count it sent (Design
note 7). `convert/session.rs`: `craft_changes`. Client:
`applySceneNotification` applies the delta by key, a remove of a craft not held a fault.

- Tests: `subscriptions.rs`: `a_notification_carries_the_craft_changed_since_the_last_one_sent`,
  `views_merged_for_a_slow_reader_send_one_delta_from_what_it_was_sent`,
  `a_waiting_notification_folded_with_a_later_view_is_diffed_again_from_what_was_sent`,
  `an_unchanged_view_sends_no_craft`; `scene.rs` (protocol):
  `a_notification_carries_the_craft_s_upserts_and_removes`; `sceneWire.test.ts`: "applies a craft
  delta by key, the latest record winning" (replacing "replaces the craft when they are sent and
  keeps them when not", `:524`), "faults a remove of a craft not held", and "equals the state built
  directly for its end, after every notification" (`:275`) extended with craft.
- Accept: `cargo test -p hyperion-server subscriptions`, `cargo test -p hyperion-protocol scene`,
  `just gen-protocol-check` and `pnpm --filter hyperion exec vitest run src/renderer/src/lib/scene`
  pass; `just ci` passes.

### G06.T7 The session's views

#### G06.T7.a The session publishes its views

Size M. `session/views.rs` (new): `ViewPublisher`. `session/thread.rs`: `rebuild` in the
post-tick call after G04's publication, `publish` once the second probe passes;
`Control::OpenView` handled between ticks (`session/inbox.rs`). `session/mod.rs`:
`SessionHandle::open_view`; `SessionStart::knowledge`, which the server fills from the config's
`scene_knowledge`, or `GrantAsked`, until T7.b; whichever of T7.a and G05.T9.c lands second wires
the open's holder clone into it (R4.24, R6.7). `session/seams.rs`: `SessionCraft`. `config.rs`,
`lib.rs`: `craft_source` an override, `SessionCraft` by default (Design notes 1, 9 and 10).

- Tests (unit, in `session/views.rs`): `an_opened_view_is_published_before_the_answer`,
  `a_view_no_receiver_watches_is_dropped_at_the_next_publish`,
  `a_tick_that_changes_no_craft_publishes_nothing`,
  `a_failed_probe_after_a_tick_publishes_no_view`; over `crate::testing`'s server (Design note
  13), `a_scene_subscription_is_told_the_session_s_craft` (two craft placed by
  `PlacedCraft::New`, a reader naming both) and `a_craft_moved_by_placement_is_one_upsert`.
- Accept: `cargo test -p hyperion-server session::views` passes; `just ci` passes.

#### G06.T7.b The ship's Knowledge and ground truth

Size M. `session/seams.rs`: `ShipKnowledge`, which the session's start passes as its reader.
`scene/mod.rs`: the scene's knowledge per universe, the override or a `ShipKnowledge` over
`UniverseContacts::of`'s holder. `config.rs`: the switch, its row in the module's table and in
`docs/development/running.md`; `scene_knowledge` an override, `None` by default. Protocol:
`ViewModeDto`, `SceneSubscribeRequest::mode`, `SceneStateDto::mode`; bindings. `scene/topic.rs`:
the refusal, the mode's view, `GrantAsked` for bodies in ground truth. Client: `sceneWire.ts`
keeps the state's mode on the model (Design notes 5, 9 and 11).

- Tests: unit, in `session/views.rs`, over `crate::testing`'s server:
  `a_subscriber_that_misses_pushes_converges_on_the_full_view` (a stuck reader while craft are
  placed, moved and removed; the opening state with every notification applied equals a new
  subscription's state), `a_restrictive_reader_s_scene_holds_its_contacts_alone`,
  `a_ground_truth_scene_keys_craft_by_entity_says_so_and_grants_every_body`,
  `the_ship_s_knowledge_holds_no_craft_until_the_sensors_plan`. `tests/session_views.rs` (new,
  wall clock, `patiently`): `ground_truth_is_refused_without_the_switch_naming_mode`,
  `a_ground_truth_scene_says_so_with_the_switch`. `config.rs`:
  `the_ground_truth_views_are_a_switch_off_by_default`. Protocol:
  `a_scene_subscription_reads_an_absent_mode_as_knowledge`. `sceneWire.test.ts`: "keeps a
  ground-truth state's mode".
- Accept: `cargo test -p hyperion-server session::views`,
  `cargo test -p hyperion-server --test session_views`, `cargo test -p hyperion-server config`,
  `cargo test -p hyperion-protocol scene`, `just gen-protocol-check` and
  `pnpm --filter hyperion exec vitest run src/renderer/src/lib/scene` pass; `just ci` passes.

## Verification

Every task's acceptance passes on a pod. Step 5's acceptance, "a subscriber that misses pushes
converges on the full view", is T7.b's server test end to end and T1's property in the game,
natively and on wasip1; T3's test holds the incremental rebuild to the whole one at every tick.
T4's figures are recorded with the tick's, provisional until the owner's run (R1.10). A pod run of
`just smart-ci` on the plan's last commit passes.

## Generator and play versions

None. Views read the world through a shared borrow and write nothing hashed, saved or logged, so
no task changes play output: no `PLAY_VERSION` bump, no re-bless, no `SNAPSHOT_FORMAT` change, and
no generated output moves. Reserved: no tags, event kinds, commands, snapshot fields or names in a
universe's directory. On the wire, `PROTOCOL_VERSION` stays at G04.T9.c's 4 (R3.11, Design note
8); reserved are `CraftKeyDto` (closed: `contact`, `entity`), `CraftSegmentDto` (growing: G08's
kinds; R6.1's `ship_segment` shares it), `ViewModeDto` (closed: `knowledge`, `ground_truth`),
`ViewDeltaDto`, `EntityIdHex`, the fields `mode` and `segment`, and the switch
`--ground-truth-views`.

## Risks and open points

- **Brainstorm correction** (R1.8): step 4's "rebuild the views that changed" (spec:502) is a
  third call after `finish_tick`, `Views::rebuild`, on a shared borrow.
- **Brainstorm correction:** "Each subscription task diffs the latest view against what it last
  sent" (spec:589-591): the connection's per-subscription step diffs, since only it knows what was
  sent; the topic's task only hands it the latest view.
- **Brainstorm correction:** "`CraftSource::craft_at` from the ship's tracks" (spec:594-595):
  the seam opens a view instead (`CraftSource::open`), since a polled list cannot be diffed
  against what was sent.
- **Brainstorm correction** (R1.6): "`SceneKnowledge` from its Knowledge, which becomes the ship's"
  (spec:595-596): it reads the universe's store as the ship's; per-ship keying is the sensors
  plan's.
- **Decision 6:** none. Views are outside the hash, the log and replay, and nothing here is paid
  for exact replay.
- **Closed:** the handoff's open points, by R3.16 (the filters), R3.17 (the switch) and R3.18 (hull
  and attitude optional).
- **Truth in a contact's record.** Until the sensors plan, a reader that names a craft a contact
  shows its true segment. Only test and bench readers do; production's `ShipKnowledge` names none.
- **Ground truth at the churn load.** A changed collection copies its `Arc`s once a tick, about
  10⁴ at the churn load, and the diff at send walks as many on the runtime. T4 records both; if
  either passes a millisecond, the collection becomes chunks of shared `Arc`s and a large diff
  moves to the pool, as a large notification's serialising did (R03 Design note 14).
- **Client and server agree by formula.** A linear segment is drawn by the client's coast, the
  same formula as G03's segment, not pinned bit for bit, as for bodies today; G08 tests its kinds'
  evaluation against the server's states (R4.20).
- **R07.T25's per-tick push.** R07.T25 names `CRAFT_PUSH_INTERVAL` as the flown camera's cadence
  (`rendering-and-planets/07-lit-bodies-styles-and-main-screen.md:3037-3039`). It reads G04's
  `SessionHandle::presentation()` watch, published every tick, in its place: for its re-validation.

### Re-validate first

Decision 11 (2026-12-22) ended the first series with the ECS, G01 to G03. Before a task of this plan
starts, run the `revalidate-plan` skill over it against the ECS as built, and ask of each task
whether it belongs to the series then open, as the README's "What belongs in this series" asks it of
the ECS. Known already:

- **What G03 no longer gives:** `Ship`, the `Core` group's `motion` column, `Motion`, `Segment`,
  `State` and `FramePosition` (G08, "Taken from G03"); `NoGeneration`; and `Scenario::edit`, which
  T3's tests use to change the world: a `TestCommand` or a test system does it now, so that the log
  alone replays the scenario (L12.9). The bench's loads are of `TestUnit` and `TestPiece`.
- **The generic half needs no craft.** Collections, `diff` and deltas (T1), the rebuild by change
  ticks (T3) and its bench (T4) can be proven over a view of G03's test components. The craft view,
  its filter by Knowledge, the scene topic and ground truth (T2, T5 to T7) wait for the physics
  engine's motion.
- **G02.T9's readers** (`changed_since`, `removed_since`, `untouched_since`) are built, with G02.
