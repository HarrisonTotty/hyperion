# Plan G05: Saves and replays

- **Status:** a later series, the server's (Decision 11, 2026-12-22; L12.11). The plan is kept as
  written and no task of it starts until that series opens. What it says of G02 and G03 is of before
  that decision: [Re-validate first](#re-validate-first), at the end, lists what changed.
- **Milestone:** none: step 4 of the brainstorm's
  [Suggested order of attack](../../brainstorming/game-simulation-ecs.md#suggested-order-of-attack).
- **Depends on:** [G03](03-the-game-skeleton.md) (the `Game`, its tick contract, log and scenario
  harness) and [G04](04-the-session-host.md) (the session thread, task, inbox, presentation step
  and `SessionState`'s parts), and through them [G02](02-the-store.md)'s snapshot, restore, event
  queue and hash.
- **Specification sections covered** (in
  [the brainstorm](../../brainstorming/game-simulation-ecs.md)): "Saves and replays", whole; of
  "The server's side", the bounded channel of snapshots to the save writer and the final snapshot
  at shutdown; of "The inbox", the presentation input's state and track; of "The test harness",
  load identity and the save, kill and reopen test; step 4; Decisions 6 and 7; rulings R1.6, R1.7,
  R2.2 to R2.4, R2.7, R2.10, R2.11, R3.13 to R3.15, R3.31 to R3.33, R3.37, R4.11 to R4.16, R4.18.

## Goal

When this plan is done an open universe's session saves itself every `AUTOSAVE_TICKS` ticks, on a
save request and at shutdown: the session thread snapshots between ticks, and the save writer
syncs the replay segment's logs, reads the save back, keeps it as a keyframe and replaces
`session.json`. A session reopens as it was left, its counters resumed and its saved clients and
sources departed, with its replay logs and its universe's Knowledge logs cut back to the line
counts its save recorded, so neither runs ahead of the world. A snapshot of an older
`SNAPSHOT_FORMAT` migrates before the typed parse and opens under a newer `PLAY_VERSION` in a new
replay segment; a later format or play version, or another generator, is refused and left as it
is. Load identity holds at k ∈ {1, N/2, N − 1} natively and on `wasm32-wasip1`, a segment replays
to its recorded hashes and outcomes, and a server killed mid-play reopens at its last save.

## Scope and non-goals

In scope: everything under Goal, with the snapshot's wire form, the durable replace, the replay
check and `photos/` reserved.

Not here:

- **Knowledge in the world.** It stays the server's, outside the world, its hash and its replay
  (R1.6); it joins the world with the sensors plan.
- **The main screen's camera.** R07.T23–T24 fill G04's presentation state and input with
  `MainScreenCamera`; this plan saves and tracks whatever they hold (R1.7).
- **Views.** A reopened session is a new thread, so G06 builds every view whole (its Design note 6).
- **`deltas/`, `pinned/`, `enrichment/`**: G10 (which adds the deltas log to this plan's save
  sequence, reader and cut, R3.40, R4.18) and later plans. Photos themselves: the instrument
  plans. A replay mode, seeking or showing a track to a client: the modes are the ship-systems
  plan's (README).
- **Save slots, named saves, or opening an earlier keyframe as the session.** A session has one
  live save.

## Provides

```rust
// crates/hyperion-game/src/snapshot/mod.rs (T1)
pub const SNAPSHOT_FORMAT: u32 = 1;          // the schema's version; every change adds a step
pub struct SnapshotEnvelope {          // serde, deny_unknown_fields; the spec's fields in order
    format: u32, generator_version: u32, play_version: u32, tick: Tick,
    now: UniverseTime, rate: TimeRate, session_seed: Seed }   // the two sim types: serde_forms
pub struct SessionSnapshot { envelope: SnapshotEnvelope, state: GameState }  // Clone, PartialEq
pub struct GameState { world: WorldSnapshot,                  // G03's world!
    events: EventQueueSnapshot<EventTime, GameEvent>,         // G02's, G03's key (R3.31, R4.13)
    session: SessionState }                                    // G03's, G04's parts (R4.14)
impl Game {
    pub fn snapshot(&self) -> SessionSnapshot;  // between ticks; destructures Game with no `..`
    pub fn restore(snapshot: SessionSnapshot) -> Result<Game, RestoreGameError>; }
pub enum RestoreGameError { World(RestoreError), Events(RestoreError),
    Envelope { field: &'static str }, Session { field: &'static str } }  // G10 adds Content
// snapshot/open.rs (T3)
pub struct SnapshotProbe { format: u32, generator_version: u32, play_version: u32 } // Deserialize
pub struct OpenPlan { migrate_from: Option<u32>, segment: SegmentContinuity }
pub enum SegmentContinuity { Continue, Begin(BeginReason) }
pub enum BeginReason { Migrated { from: u32 }, PlayVersion { saved: u32 },
    HashDiffers }                                  // the last set by the open, after restore
pub fn open_plan(probe: &SnapshotProbe, current: u32) -> Result<OpenPlan, OpenSnapshotError>;
pub enum OpenSnapshotError { GeneratorMismatch { saved: u32 }, LaterFormat { format: u32 },
    LaterPlayVersion { saved: u32 }, InvalidFormat }
// snapshot/{tree,migrate}.rs (T4)
pub enum Tree { Null, Bool(bool), U64(u64), I64(i64), F64(f64), Str(String),
    Seq(Vec<Tree>), Map(Vec<(String, Tree)>) }      // Serialize, Deserialize; order and kinds kept
impl Tree { /* at_mut, rename, insert, remove: by a path of keys, each error naming it */ }
pub type MigrationStep = fn(&mut Tree) -> Result<(), MigrateSnapshotError>;
pub struct Migrations { current: u32, steps: &'static [MigrationStep] }  // steps[n - 1]: n to n + 1
impl Migrations { pub const CURRENT: Self;  // steps.len() + 1 == SNAPSHOT_FORMAT, checked in const
    pub const fn current(&self) -> u32;
    pub fn migrate(&self, tree: &mut Tree, from: u32) -> Result<(), MigrateSnapshotError>; }
pub struct MigrateSnapshotError { format: u32, path: String, reason: &'static str }
// testing.rs (feature `testing`), beside G03's (T2, T4)
pub fn assert_load_identity(name: &str, scenario: &Scenario, ticks: u64, at: &[u64],
    round_trip: impl Fn(SessionSnapshot) -> SessionSnapshot);
pub const fn test_migrations(current: u32, steps: &'static [MigrationStep]) -> Migrations;
```

```rust
// crates/hyperion-server/src/session/{save,replay}.rs: `pub mod`s of G04's `pub mod session`
pub const SESSION_FILE_FORMAT: u32 = 1;
pub struct SessionFile { session_format: u32, state_hash: StateHash,
    snapshot: SessionSnapshot, presentation: PresentationState, marks: SessionMarks }
pub struct SessionMarks { segment: SegmentNumber, commands: u64, ticks: u64,
    presentation: u64, contacts: Option<u64>, surveys: Option<u64>,  // entry lines; None: uncut
    next_command: CommandSeq, next_input: u64 }          // resumed at reopen (R3.32)
pub fn read_session_file(path: &Path, chain: &Migrations)
    -> Result<(SessionFile, OpenPlan), ReadSessionError>;                       // blocking
pub enum WriterMessage { Replay(ReplayBatch), Save(Box<SaveRequest>) }
pub struct SaveRequest { snapshot: SessionSnapshot, state_hash: StateHash,
    presentation: PresentationState, knowledge: KnowledgeMarks, next_command: CommandSeq,
    next_input: u64, batch: ReplayBatch,
    reply: Option<oneshot::Sender<Result<SavedSession, SaveSessionError>>> }
pub struct SavedSession { tick: Tick, state_hash: StateHash }   // once session.json is in place
pub enum SaveSessionError { Write(WriteSaveError), ReadBack { columns: Vec<&'static str> },
    Faulted, Stopped }
pub struct SaveWriter;   // spawn(store, universe, ReplayWriter) -> Self; sender(); async close
pub struct ReplayBatch { ticks: Vec<TickRecord>, presentation: Vec<StampedInput> }
pub struct ReplayWriter; // one segment's segment.json and three logs: append, sync, marks, cut_to
pub struct SavedSegment; // new(store, universe, SegmentNumber)
pub fn check_segment(segment: &SavedSegment, generated: &dyn GeneratedData,
    probe: fn() -> FlushProbe) -> Result<ReplayCheck, CheckReplayError>;       // blocking
// session/open.rs (T9.a)
pub(crate) async fn open_saved_session(state: &AppState, universe: &Universe)
    -> Result<SessionStart<ServerContent>, OpenSessionError>;
// G04's names, extended
pub struct SessionStart<C> { /* G04's and G06's fields */ pub resume: Resume,  // T9.b
    pub saves: Saving, pub knowledge_lines: KnowledgeLines }                    // T9.a
pub enum Resume { Fresh, Saved { next_command: CommandSeq, next_input: u64 } }
pub enum Saving { Off, To(SaveWriter) }                  // Off: G04's own tests
pub struct KnowledgeLines;     // the holders' clones; marks(); none(), whose marks are None
// Control gains Save { knowledge: KnowledgeMarks, reply: Option<oneshot::Sender<…>> }, and
// Shutdown gains knowledge: KnowledgeMarks (T10, R4.15)
impl SessionHandle { pub async fn save(&self) -> Result<SavedSession, SaveSessionError>; } // G07.T7
// knowledge/ (T6)
pub struct KnowledgeMarks { contacts: Option<u64>, surveys: Option<u64> }  // None cuts nothing
impl PersistedKnowledge { pub fn lines(&self) -> u64; }    // entries applied: an atomic, no lock
impl SurveyLog { pub fn lines(&self) -> u64; }
pub fn cut_knowledge(store: &UniverseStore, universe: UniverseId, marks: KnowledgeMarks)
    -> Result<CutKnowledge, CutKnowledgeError>;                                 // blocking
// universe/store.rs (T5)
impl UniverseStore { /* session_path, replay_dir, photos_dir: (&self, UniverseId) -> PathBuf */ }
pub fn replace_file_durably(dir: &Path, name: &str, contents: &[u8])
    -> Result<(), WriteSaveError>;            // re-exported by universe/mod.rs's `pub use store`
// limits.rs and config (T8.b, T10)
pub const AUTOSAVE_TICKS: NonZeroU64;       // 19,200: 5 minutes at 64 Hz
pub const REPLAY_BATCH_TICKS: u64 = 64; pub const SAVE_QUEUE: usize = 4;
pub const KEPT_KEYFRAMES: usize = 8;
ServerConfigBuilder::autosave_ticks(NonZeroU64);   // --autosave-ticks, HYPERION_AUTOSAVE_TICKS
SessionConfig::autosave_ticks(NonZeroU64);         // G04's; AUTOSAVE_TICKS unless Sessions sets it
```

The server's items are `pub`, as G04's `session` is, so each lands with no dead code and the
integration tests reach them. A universe's directory, with this plan's names:

```text
<data_dir>/universes/<id>/
  session.json                          the live save (Design note 1)
  replay/<nnnn>/segment.json            the segment's versions, start tick and why it began
  replay/<nnnn>/commands.v1.jsonl       {"format":1}, then a line per tick that applied commands
  replay/<nnnn>/ticks.v1.jsonl          {"format":1}, then dt and cut lines, the hash every K ticks
  replay/<nnnn>/presentation.v1.jsonl   {"format":1}, then a line per presentation input applied
  replay/<nnnn>/keyframes/<tick>.json   each save's session.json, the tick in 16 hex digits
  photos/                               reserved; nothing creates it yet
  knowledge/                            plan 12's and R09's logs, unchanged, cut back at reopen
```

## Consumes

- **G02:** `world!`'s `WorldSnapshot`, `World::snapshot` and `World::restore` with `RestoreError`
  and R2.10's checks; `PartialEq` on the store's snapshot types; `Id::<K>::check`;
  `EventQueueSnapshot`, `EventHandle` and `EventSeq` with serde (R4.13); the `serde` feature
  (R2.2); `StateHash` with serde and the per-column subhashes by name (R2.11).
- **G03:** `Game`, `begin_tick`, `finish_tick`, `state_hash`, `with_schedule`; `SessionState`;
  `EventTime`; `Tick`, `TimeRate`, `PLAY_VERSION`, `Seed` as `session_seed`, `serde_forms.rs`;
  `Stamped`, `Stamper::resume_at`, `CommandSeq`, `Applied`, `CommandOutcome`; `TickRecord`,
  `HASH_INTERVAL`; `GameEvent`; `GeneratedData`, `DirectGeneration`; `testing::{Scenario,
scenarios}` and `Scenario::schedule`, `testing` in the server's dev-dependencies (G03.T11);
  `GoldenWriter::play_header`; `serde_forms.rs`'s adapter for a saved map whose key is no string.
- **G04:** `SessionStart`, `spawn_session`, `run_session_thread`, `SessionHandle`, `Sessions`;
  `SessionConfig`; `Control` and its `Shutdown`; `Crew`, `Readiness` with its ready and pending
  keys, the open asks, `SessionState`'s set of registered sources; `Disconnect`,
  `UnregisterSource`; `PresentationState`, `StampedInput`; `ServerContent`; `PlaceShipRequest`;
  `SceneClockDto`'s tick.
- **The tree:** `UniverseStore`; `PersistedKnowledge`, `SurveyLog` and their `jsonl` module;
  `probe_flush_to_zero` (`compute/float_mode.rs:113`); the holders `UniverseContacts::of`
  (`alerts/contacts.rs:44`) and `SurfaceService::survey_log` (`surface/service.rs:471`); `Running`
  and `TestServer` (`tests/common/process.rs:83,142`, `tests/common/mod.rs:410`);
  `ErrorCode::UnsupportedSaveFormat` (`envelope.rs:279`).

## Design notes

1. **`session.json`'s layout and owners.** The game owns `snapshot`: the spec's envelope first, then
   the state (spec:600-602). The server wraps it as
   `{session_format, state_hash, snapshot, presentation, marks}`. The text is compact JSON (a few MB
   at the design load), and a keyframe is the same bytes. Every `u64` a save holds is 16 lowercase
   hex digits (R2.2, R4.13): `EntityId`, `Tick`, `EventSeq`, `StateHash`, `CommandSeq`, `ClientId`,
   `AskId` and `next_input`; narrower integers are JSON numbers. Times are `{seconds, nanos}` and
   the seed 16 hex digits, through G03's `serde_forms.rs`; floats are JSON numbers. A saved map
   whose key serialises as no string (`Crew.seats` by `SeatId`, G10's `RetiredHistories` by
   `DurableRef`), which `serde_json` refuses as a key, is `[key, value]` pairs in key order through
   `serde_forms::map_as_pairs`, whose parse refuses a key out of order or repeated (R6.3). The
   wrapper, `SessionMarks` and `presentation` are lenient (R3.13): unknown fields are ignored and a
   later `session_format` is refused, as `universe.json` does (`universe/store.rs:5-7`), and a
   missing part reads as its default, so R07's camera and G10's deltas mark join without a bump.
   None is hashed.
2. **Floats are exact and finite.** The workspace's `serde_json` has `float_roundtrip`
   (`Cargo.toml:41-44`), which makes "f64 -> JSON -> f64" give back its input (serde_json's
   `Cargo.toml`; the lock pins 1.0.154), and its parser puts the sign on a zero significand, so
   −0.0 survives (`src/de.rs`, `f64_from_parts`). NaN and the infinities are written as `null`
   (`src/ser.rs`, `serialize_f64`), which no typed parse takes. So a save that holds one fails its
   read-back (note 6) and is refused before it can replace a good one.
3. **A strict schema, and migrations over a tree** (Decision 7; R3.13). Snapshot types deny
   unknown fields and take no `#[serde(default)]`. Each landed task that changes the schema, an
   added component or group included, bumps `SNAPSHOT_FORMAT` once, adds its step to
   `Migrations::CURRENT` and keeps the old form's wire golden as `tests/snapshots/format-<n>.json`,
   which opens for ever (its test first writes in the build's generator version, which no schema
   depends on). A step rewrites a `Tree`, the game's own untyped form, so `serde_json` stays in the
   server (spec:390-391), and may add an event, taking and raising the next `EventSeq` (G09). The
   server parses into a `Tree` only when the plan has `migrate_from`. The tree keeps `U64`, `I64`
   and `F64` apart and its maps in order, so a migrated save loses no bit (note 2). The store's
   part of the form is pinned with the rest, so a store change that moves it fails T3's golden and
   takes a step (R2.2). G10 folds its deltas log into the tree before the chain (R4.18). Format 1 is
   frozen by T4.b's kept file (L11.3): until then no build writes a save, so a schema change takes
   no step.
4. **The open rules.** A refusal leaves every file of the universe as it is: the cuts of note 9
   run only after a restore succeeds. A save the rules refuse answers `open_universe`, and every
   later request that needs the session, `unsupported_save_format`; one that does not parse or
   restore answers `internal`, logged with its cause.

   | Saved in `session.json`                | Outcome                                             |
   | -------------------------------------- | --------------------------------------------------- |
   | another `generator_version`            | refused; nor is the universe opened (`mod.rs:77`)   |
   | `format` 0, or above `SNAPSHOT_FORMAT` | refused, as a later save format is (`store.rs:222`) |
   | `play_version` above `PLAY_VERSION`    | refused: its rules are newer than the build's       |
   | `format` below `SNAPSHOT_FORMAT`       | migrated; opens in a new segment                    |
   | `play_version` below `PLAY_VERSION`    | opens in a new segment                              |
   | current versions, hash not as saved    | opens in a new segment, with a `warn` (R3.15)       |
   | current versions, hash as saved        | continues its segment                               |

5. **The snapshot: its moment and its whole.** The thread takes it after `finish_tick`, the
   post-tick call with G06's `ViewPublisher::rebuild`, the second probe and `publish` (R4.23), and
   before it next drains the inbox: a tick that fails its probe is never saved, no command is
   stamped and still unapplied, and the presentation state is this tick's. `Game::snapshot` and
   `Game::restore` destructure `Game` with no `..`, so a field a later plan adds fails to compile
   until it is saved or marked derived (R4.14). The copy holds no stamp, removal log or index
   (R2.3), the queue as its live entries and next `EventSeq` (R2.7), and `SessionState` whole (O1):
   a `keep` column is saved as any column, its despawned values' handover empty between ticks, where
   `snapshot` would panic on one held; a group's `Scratch` is no state, skipped by the snapshot and
   the hash and restored empty, cleared at each use; and `Attach` acts at spawn, which restore never
   does, so a restored row holds its saved values. G02.T4.c tests the first two over its fixture
   world; the plan that adds the game's first `keep` column (G09) or `Scratch` section adds its
   load-identity scenario, as R4.12 has every saved state do. The thread hashes the game there with
   `Game::state_hash`, the one hash (R3.32, R4.14), and records its `Stamper`'s next `seq` and the
   input's next `seq` beside it, outside the hash. Serialising is the writer's. Restore stamps every
   row with the snapshot's tick, leaves the removal logs empty, rebuilds the relation and owner
   indexes, and mints IDs and saved `EventHandle`s under R2.10's checks, a stale handle cancelling
   nothing.
6. **A save is read back before it replaces the last.** The writer renders the file, parses it as
   the open path does, restores the game and compares its hash with the thread's. A mismatch
   refuses the save, logged at `error` with the columns whose subhashes differ (R2.11), and the
   last save and its marks stand. It costs one parse, restore and hash a save, on a blocking
   thread. It protects every save, not replay alone.
7. **One writer, in order.** The `SaveWriter` task owns the segment's logs and `session.json`, fed
   by one bounded channel of `SAVE_QUEUE` = 4 `WriterMessage`s: a replay batch every
   `REPLAY_BATCH_TICKS` = 64 ticks, and saves. Each message's file work runs on `spawn_blocking`,
   awaited before the next, so lines reach their files in tick order and a save follows every line
   sent before it. The thread never blocks on the writer (spec:626-627): it uses `try_send`, and on
   a full queue keeps the batch, adding later ticks, or the save, and tries again after the next
   tick, dropping nothing (a batch held past 640 ticks is logged at `warn`). Only the final
   snapshot uses `blocking_send`, "outside of asynchronous contexts" (tokio 1.53's `Sender` docs),
   on a stopping thread (spec:630-631). `SessionHandle::save` answers with the tick once
   `session.json` is in place, or with the error. Commands stamped after the final snapshot are
   logged at `info`, answered `Pending` with no outcome, and never reach `replay/` or a reopen; a
   faulted session (G04 note 3) takes no final snapshot and answers a save `Faulted` (R4.15).
8. **Durable at saves only.** Lines are appended unsynced between saves, since a crash returns the
   session to its last save anyway. A save syncs the three logs (`sync_data`), writes the keyframe
   durably, replaces `session.json` durably, then prunes keyframes (note 13); G10 adds its deltas
   lines before the read-back (R3.40, R4.18). On macOS each sync is an `F_FULLFSYNC`
   (`universe/store.rs:256-260`), cheap every 5 minutes, not every tick. `replace_file_durably`
   generalises `write_file_durably` (`universe/store.rs:397-424`) from create-only to replace: a
   stale `<name>.tmp` removed first, written, synced, renamed over the old file (std's `rename`,
   "replacing the original file if `to` already exists"), synced under its name, and the directory
   synced where the platform allows (`:426-442`). A crash leaves the old file or the new.
9. **Marks: nothing runs ahead of the world** (R1.6). `marks` count the entry lines of the
   segment's three logs and of the universe's two Knowledge logs as the save saw them. At reopen
   each log is cut after its marked line (`set_len`, synced), as `KnowledgeLog::append` already cuts
   what lies past its good lines (`knowledge/jsonl.rs:94-99`), and keyframes past the saved tick (a
   save that died before its rename) are removed. A log shorter than its mark, which only damage
   makes, is kept whole with a `warn`: Knowledge older than the world is allowed, newer never. A
   Knowledge mark that was not counted (`KnowledgeLines::none()`, a save without the field) is
   `None` and cuts nothing.
10. **Knowledge's marks are read before the snapshot.** Its writers stay tokio tasks off the
    session thread (R1.6). `PersistedKnowledge::lines` and `SurveyLog::lines` are atomic counts
    raised after each apply, which follows the append (`knowledge/persist.rs:216-231`), so reading
    one waits on no disk. The session task reads both before it sends `Control::Save` or
    `Shutdown`, so every counted line was written before the world's snapshot; the marks ride the
    request. The scratch survey log lives in memory and is never saved
    (`knowledge/surveys.rs:773-803`).
11. **Knowledge is cut before it is opened.** G04 starts a universe's session at `open_universe` and
    before any request opens its Knowledge (G04 Design note 1). The session's open cuts the
    universe's logs to a saved session's marks, then opens them through the holders before any save,
    keeping the clones in `KnowledgeLines` and passing G06's reader over the contacts as
    `SessionStart`'s `knowledge` (R4.24; whichever of G05.T9.c and G06.T7.a lands second wires it,
    R6.7). A new session's tick-0 save records the holders' `lines()`, so Knowledge a universe held
    before sessions existed is kept. A holder found open already is a bug: the cut is skipped,
    logged at `error`, and the marks start from the holders' counts.
12. **Segments.** A segment is a run of ticks that one build replays: `replay/<nnnn>/`, four
    decimal digits from `0001`, whose `segment.json` holds `REPLAY_FORMAT`, both versions,
    `SNAPSHOT_FORMAT`, the start tick and a `BeginReason`. A new session writes segment `0001`,
    keyframe 0 and `session.json` at tick 0 before its first tick, so its start state is durable. A
    reopen continues the segment its marks name, or begins the next at the opened tick, its first
    keyframe the opened snapshot in the current format. Old segments stay, replayable by a build at
    their versions. A missing `session.json` beside a `replay/` that holds more than an unfinished
    first save (segment `0001`, no keyframe past tick 0) is refused, never cleared.
13. **Keyframes kept** (R3.14). Each segment keeps its first keyframe and its newest
    `KEPT_KEYFRAMES` = 8, removing older ones once `session.json` is durable: the log and the first
    keyframe replay every tick, and keeping all would grow some 36 MB an hour (an estimate).
14. **Autosave counts ticks.** The session task asks for a save every `AUTOSAVE_TICKS` = 19,200
    released ticks (5 minutes at 64 Hz), set by `--autosave-ticks`, as well as on a save request
    and at shutdown. Counting ticks makes save ticks deterministic, so tests need no clock, and an
    overloaded session saves less often a wall minute, as it ticks less often.
15. **The logs' lines**, from G03's `TickRecord` and G04's `StampedInput`. `commands.v1.jsonl`:
    `{tick, applied}` per tick that applied commands, each `Applied` its `Stamped` and its outcome.
    `ticks.v1.jsonl`: `{"kind":"dt", tick, dt_ns, cut}` at the first tick a `ReplayWriter` writes
    after it opens, at each tick whose `dt` differs from the one before and at each cut tick, and
    `{"kind":"hash", tick, hash}` every `HASH_INTERVAL` ticks, so a steady rate costs one line.
    `presentation.v1.jsonl`: one `StampedInput` per input applied, which no hash reads (spec:556,
    606-607). Each opens with `{"format":1}`, as the Knowledge logs do (`knowledge/jsonl.rs:4-7`).
16. **The replay check.** `check_segment` refuses a segment whose versions are not the build's,
    probes its thread for flush-to-zero before and after and refuses on one that flushes, as the
    pool does. It restores the first keyframe, takes the first `dt` from the first `dt` line,
    feeds each tick its logged commands through `begin_tick` and `finish_tick` over the
    `GeneratedData` it is given (`DirectGeneration` by default, R4.16), and compares every outcome,
    every `dt` and cut, every Kth hash and each later keyframe's `state_hash`, reporting the first
    divergence by tick and column subhash. It reads the presentation track and skips it. G03 keeps
    `dt` out of the hash because this check compares it (G03 Design note 10).
17. **Load identity through the save's form.** It is a `#[cfg(test)]` module under `src/`, run
    natively and on wasip1 (R3.37, R4.11). It runs every entry of G03's `scenarios()` (R4.12).
    `assert_load_identity` restores each with `Game::restore(…)?.with_schedule(scenario.schedule())`
    and takes the round trip as a closure: the game's tests pass `serde_json`, a dev-dependency
    there, and the server's its `SessionFile` round trip. It compares the hashes at every K and
    the last, naming the diverging columns, and the two runs' final `SessionSnapshot`s by
    `PartialEq`, which catches a part saved but left out of the hash. Since restore resets every
    stamp, it is also R2.4's check that nothing in the tick reads one.
18. **A reopen's departures and resumes** (R3.33). The thread's `Stamper` resumes at the saved
    `next_command` (`Stamper::resume_at`) and the input counter at `next_input`. Before the first
    release, the thread stamps for that first tick, under `Server` and logged, `Disconnect` for each
    saved client and `UnregisterSource` for each source in `SessionState`'s `sources` (G04.T8,
    R6.7), timing out their asks. The task fetches again each content key pending in the restored
    `Readiness`, and delivers in the background, the content only and with no command logged, the
    ready keys of the systems the restored craft's frames name, the first release not waiting; any
    other read is a miss, as G04 Design note 12 allows. So no seat stays `Taken` by a client that is
    gone, and no want issued before the save is lost.

## Tasks

### G05.T1 The snapshot and restore of a game

Size M. `snapshot/mod.rs`: `SNAPSHOT_FORMAT`, `SnapshotEnvelope`, `SessionSnapshot`, `GameState`,
`RestoreGameError`; `Game::snapshot` and `Game::restore` in `game.rs`, over G02's world and queue
snapshots and G03's `SessionState`, `TimeRate` validated on parse, the crew's ship checked with
`Id::<Ship>::check` against the restored world; `serde_json` as the game's
dev-dependency (notes 2, 5).

- Tests (`snapshot::tests`): `restored_game_hashes_as_its_original`,
  `restored_game_keeps_its_crew_readiness_and_asks`, `snapshot_holds_no_stamp_log_or_index`,
  `restore_stamps_every_row_with_the_snapshot_tick`, `restore_rebuilds_the_owner_index`,
  `restore_refuses_an_id_at_or_above_the_counter`, `restore_accepts_a_stale_handle`,
  `restore_refuses_a_relation_target_of_another_kind`,
  `restore_refuses_a_crew_ship_that_is_not_live`,
  `restore_refuses_a_rate_that_is_not_a_power_of_ten`,
  `snapshot_round_trips_through_json_bit_for_bit` (a −0.0 and a subnormal in a test column, a
  held seat in the crew),
  `a_non_finite_float_does_not_parse_back`.
- Accept: `cargo test -p hyperion-game snapshot::tests` passes;
  `just _wasip1 nextest run --target wasm32-wasip1 -p hyperion-game -E 'test(/snapshot::tests/)'`
  passes; `just ci` passes.

### G05.T2 Load identity, natively and on wasip1

Size S. `testing::assert_load_identity`; `src/snapshot/load_identity.rs`, a `#[cfg(test)]` module
over every `scenarios()` entry, G04's seat, grant, readiness, ask and placement scenarios among
them (note 17).

- Tests: `load_identity_holds_for_every_scenario` (k ∈ {1, N/2, N − 1}, N = 256),
  `load_identity_names_a_column_left_out_of_the_snapshot` (a test world whose restore drops one),
  `load_identity_catches_a_saved_part_the_hash_leaves_out`.
- Accept: `cargo test -p hyperion-game snapshot::load_identity` passes; `just _wasip1 nextest run
--target wasm32-wasip1 -p hyperion-game -E 'test(/snapshot::load_identity/)'` passes; `just ci`
  passes.

### G05.T3 The wire form and the open rules

#### G05.T3.a The open rules

Size S; needs nothing of G02 (L11.1). `snapshot/open.rs`: `SnapshotProbe`, `OpenPlan`,
`SegmentContinuity`, `BeginReason`, `open_plan`, `OpenSnapshotError` (note 4). `HashDiffers` is set
by the open (T9.a), not here.

- Tests: `another_generator_version_is_refused`, `format_zero_is_refused`,
  `a_later_format_is_refused`, `a_later_play_version_is_refused`,
  `an_earlier_play_version_begins_a_segment`, `the_current_versions_continue_the_segment`.
- Accept: `cargo test -p hyperion-game snapshot::` passes; `just _wasip1 nextest run --target
wasm32-wasip1 -p hyperion-game -E 'test(/snapshot::/)'` passes; `just ci` passes.

#### G05.T3.b The wire form

Size S; after T1. The `#[cfg(test)]` module `snapshot/wire.rs` and its golden,
`tests/golden/snapshot/wire.golden`: `play_header`, then the pretty JSON of a fixed scenario's
snapshot at tick 64 with a crew holding a seat (its seats as `map_as_pairs` writes them, R6.3), a
pending want and an open ask, the form R2.2 has G05 pin (note 1).

- Tests: `snapshot_wire_form_is_pinned`.
- Accept: T3.a's.

### G05.T4 Migrations before the typed parse

#### G05.T4.a The tree and the chain

Size M; needs nothing of G02 (L11.1). `SNAPSHOT_FORMAT` in `snapshot/mod.rs`; `snapshot/tree.rs`
(`Tree`, its serde and path edits) and `snapshot/migrate.rs` (`Migrations`, `MigrationStep`,
`MigrateSnapshotError`, the const check on an empty `CURRENT`) (note 3).

- Tests: `tree_round_trips_json_exactly` (u64::MAX, i64::MIN, −0.0, key order),
  `a_test_chain_renames_a_field_and_fills_a_value`,
  `migrating_from_the_current_format_does_nothing`, `a_failing_step_names_its_format_and_path`.
- Accept: T3.a's.

#### G05.T4.b The kept format

Size S; after T3.b. `test_migrations`; `tests/snapshots/format-1.json`, the T3.b golden's JSON,
embedded with `include_str!`, and its test, which freezes format 1 (note 3, L11.3).

- Tests: `a_step_adds_an_event_from_the_next_seq`, `every_kept_format_opens`.
- Accept: T3.a's.

### G05.T5 The durable replace and the reserved names

Size S. In `universe/store.rs`: `replace_file_durably`, re-exported in `universe/mod.rs`'s
`pub use store::{…}` (`:29-32`), with `write` keeping its create-only check before it;
`session_path`, `replay_dir`, `photos_dir`; the module documentation's reserved names
gain `replay/` and `photos/` (note 8).

- Tests (in the file): `a_replace_leaves_the_new_file_and_no_temporary`,
  `a_stale_temporary_is_removed_before_a_replace`, `a_failed_replace_keeps_the_old_file`; the
  existing `the_json_on_disk_equals_the_pinned_form` and `an_existing_save_is_never_rewritten`.
- Accept: `cargo test -p hyperion-server universe::store` passes; `just ci` passes.

### G05.T6 Knowledge's marks and the cut

Size S. `PersistedKnowledge::lines` and `SurveyLog::lines` (an `AtomicU64` in each `Shared`, set at
load and raised after each apply); `jsonl::cut_after(dir, name, lines)`; `KnowledgeMarks`,
`cut_knowledge` and `CutKnowledgeError` in `knowledge/mod.rs`. The writers, files and formats are
unchanged (notes 9, 10).

- Tests: `knowledge_lines_count_the_entries_applied`, `knowledge_lines_skip_a_failed_append`,
  `knowledge_cut_drops_the_lines_past_its_mark`, `knowledge_cut_keeps_a_log_shorter_than_its_mark`,
  `knowledge_cut_then_open_loads_only_the_kept_lines` (contacts and surveys),
  `knowledge_cut_of_a_universe_without_logs_creates_nothing`,
  `knowledge_cut_without_a_mark_cuts_nothing`.
- Accept: `cargo test -p hyperion-server knowledge` passes; `just ci` passes.

### G05.T7 The session file

Size M. `session/save.rs`: `SessionFile`, `SessionMarks`, `SESSION_FILE_FORMAT`, the render and
`read_session_file` (probe, plan, the tree only when migrating, the typed parse), `ReadSessionError`
naming the field or step at fault (notes 1, 3, 4).

- Tests: `session_file_wire_form_is_pinned` (inline, as `store.rs`'s pinned form),
  `a_later_session_format_is_refused`, `an_unknown_wrapper_field_is_ignored`,
  `an_older_format_migrates_before_the_typed_parse` (`test_migrations`),
  `a_file_without_its_presentation_state_opens_with_the_default`.
- Accept: `cargo test -p hyperion-server session::save` passes; `just ci` passes.

### G05.T8 The replay files and the save writer

- **G05.T8.a The replay files.** Size S. `session/replay.rs`: `ReplayBatch`, `ReplayWriter` (the
  segment's `segment.json` and three logs, their headers, unsynced appends, `sync`, its marks and
  `cut_to`), `SegmentNumber`, `REPLAY_FORMAT` (notes 12, 15).
  - Tests: `replay_lines_reach_their_files_in_tick_order`, `a_steady_rate_writes_one_dt_line`,
    `the_first_tick_after_an_open_writes_its_dt`, `a_cut_tick_writes_its_dt_and_cut`,
    `a_tick_line_holds_each_command_and_outcome`, `a_hash_line_every_hash_interval`,
    `marks_count_entry_lines`, `cut_to_drops_the_lines_past_the_marks`.
  - Accept: `cargo test -p hyperion-server session::replay` passes; `just ci` passes.
- **G05.T8.b The save writer.** Size M. `SaveWriter`, `WriterMessage`, `SaveRequest`,
  `SavedSession`, `SaveSessionError`; a save's sequence (sync, read-back, keyframe,
  `session.json`, prune, reply), logged at `info` as `saved session` with its tick, hash and
  `next_command`, as the open logs `opened session`;
  `SAVE_QUEUE` and `KEPT_KEYFRAMES` in `limits.rs` (notes 6, 7, 8, 13).
  - Tests (in the file, over a temporary store, no session thread):
    `a_save_syncs_the_logs_before_its_keyframe_and_session_json`,
    `a_save_that_does_not_read_back_is_refused_and_the_last_stands`,
    `a_save_records_the_marks_of_every_line_sent_before_it`,
    `a_reply_comes_once_session_json_is_in_place`, `a_refused_save_replies_with_its_error`,
    `keyframes_keep_the_first_and_the_newest_eight`, `the_writer_ends_once_its_senders_are_gone`.
  - Accept: `cargo test -p hyperion-server session::save` passes; `just ci` passes.

### G05.T9 Opening a session from its save

- **G05.T9.a The world, the presentation state and the segment.** Size M. `session/open.rs`:
  `open_saved_session`, `OpenSessionError`, called by G04's `Sessions` in place of `fresh_game`;
  `Saving` in `SessionStart`, the session's `SaveWriter` spawned beside `spawn_session` and closed
  by the task at shutdown; the universe's Knowledge opened through `UniverseContacts::of` and
  `SurfaceService::survey_log`, its clones in `KnowledgeLines`; a new session's segment `0001`,
  keyframe 0 and `session.json`, with the holders' counts as its marks, before its first tick; a
  saved one read, restored, its segment's logs cut to the marks and later keyframes removed, or a
  new segment begun; the refusals' codes; `opened session` logged with its tick and hash (notes
  4, 9, 11, 12). The tests plant a save at tick 128 and lines past it with
  T8's writers, over a game a scenario has run; they are server unit tests over `crate::testing`
  that reach the universe's `SessionHandle`, on the wall clock with `patiently` bounds (R4.24).
  - Tests (`session::open::tests`): `a_new_session_saves_tick_zero` (its marks the holders'),
    `a_reopened_session_resumes_at_its_saved_tick_and_hash`,
    `replay_lines_past_the_last_save_are_cut_at_reopen`,
    `a_restored_hash_that_differs_begins_a_segment`,
    `a_save_of_a_later_format_is_refused_and_left_untouched` (`unsupported_save_format`),
    `a_missing_session_json_beside_a_replay_is_refused`.
  - Accept: `cargo test -p hyperion-server session::open` passes; `just ci` passes.
- **G05.T9.b The resume and the departures.** Size S. `Resume` in `SessionStart`; in G04's
  `session/thread.rs`, `Stamper::resume_at` and the input counter, then the departures stamped for
  the first tick; in `session/task.rs`, the pending wants fetched again and the ready keys of the
  craft's systems delivered in the background (note 18).
  - Tests (`tests/session_saves.rs`, standalone sessions under `tokio::time::pause`):
    `a_reopened_session_stamps_on_from_its_saved_seq`,
    `a_reopened_session_holds_no_client_or_seat`, `a_saved_source_is_unregistered_at_reopen`,
    `an_open_want_is_fetched_again_after_reopen`,
    `a_ready_key_of_the_ships_system_is_delivered_at_reopen`.
  - Accept: `cargo test -p hyperion-server --test session_saves` passes; `just ci` passes.
- **G05.T9.c Knowledge's cut at the open.** Size S. The open cuts the universe's Knowledge to a
  saved session's marks before T9.a's opening of the holders, `None` cutting nothing; the
  holders' crate-private `is_open`; and, if G06.T7.a has landed, the contacts clone wired into
  `SessionStart::knowledge`, else G06.T7.a wires it (R6.7; notes 9 to 11).
  - Tests (`session::open::tests`): `contacts_recorded_after_the_last_save_are_gone_at_reopen` (a
    sighting appended through `PersistedKnowledge` before the server starts, past the marks),
    `survey_passes_after_the_last_save_are_gone_at_reopen`,
    `a_new_session_on_a_universe_with_knowledge_keeps_it_at_reopen`.
  - Accept: `cargo test -p hyperion-server session::open` passes; `just ci` passes.

### G05.T10 Saves from the session thread

Size M. In `session/inbox.rs`, `thread.rs`, `task.rs` and `mod.rs`: `Control::Save`, `Shutdown`'s
`knowledge`, `SessionHandle::save`; the pending batch and its `try_send` every 64 ticks; the marks
read before each request; the autosave count and `SessionConfig::autosave_ticks`, which
`Sessions` fills from `ServerConfig`; the snapshot once the second probe passes, after
`publish`, held on a full queue; the final snapshot by `blocking_send`, none when faulted; the
leftovers at shutdown; the writer closed before `Server::shutdown` stops the pool;
`AUTOSAVE_TICKS`, `REPLAY_BATCH_TICKS`, `--autosave-ticks` and its rows in `config.rs`'s table
(`config.rs:7-28`) and `docs/development/running.md` (notes 5, 7, 10, 14).

- Tests (`tests/session_saves.rs`, standalone sessions under `tokio::time::pause`):
  `a_session_saves_every_autosave_interval`, `save_answers_once_session_json_is_in_place`,
  `a_full_writer_queue_delays_a_save_and_drops_no_line` (a writer held on a test gate),
  `the_final_snapshot_holds_the_last_tick`,
  `commands_left_at_shutdown_are_neither_logged_nor_applied_at_reopen`,
  `a_faulted_session_takes_no_final_snapshot`.
- Accept: `cargo test -p hyperion-server --test session_saves` passes; `just ci` passes.

### G05.T11 The replay check

Size S. `SavedSegment`, `check_segment`, `ReplayCheck`, `CheckReplayError` in `session/replay.rs`
(note 16); a slow test of a game hour.

- Tests (`tests/session_replay.rs`): `a_saved_segment_replays_to_its_hashes`,
  `a_changed_outcome_fails_the_check_at_its_tick`, `the_presentation_track_reaches_no_hash`,
  `a_migrated_segment_replays_from_its_first_keyframe`,
  `a_segment_of_another_play_version_is_refused`, `a_check_on_a_flushing_thread_is_refused`, and,
  `#[ignore = "slow: a game hour at 1×, 230,400 ticks"]`, `a_game_hour_replays_to_its_hashes`.
- Accept: `cargo test -p hyperion-server --test session_replay` passes; `just test-slow` passes it
  on a pod; `just ci` passes.

### G05.T12 Save, kill and reopen

Size S. `tests/session_kill.rs`, over `Running`: the binary with `--autosave-ticks 64`, a universe
created and opened, the ship placed with `place_ship`, killed once a `saved session` line passes
tick 128, started again on its data directory and the universe opened; then the segment checked.

- Tests: `a_killed_server_reopens_at_its_last_save` (the `opened session` line's tick, hash and
  `next_command` equal the last `saved session` line's; `check_segment` passes; the scene clock's
  tick runs on from there).
- Accept: `cargo test -p hyperion-server --test session_kill` passes; `just ci` passes.

## Verification

Every task's acceptance passes, with `just ci` at each. Then, on a pod, `just ci-slow` runs T11's
game hour, and once by hand a server is played for ten minutes with the rate changed and a ship
placed, killed with `kill -9`, reopened, and its segment checked; the run's tick, hash and file
sizes (`session.json`, a keyframe, each log) are recorded in Risks as built, with the pod's CPU.

## Generator and play versions

No task moves generated output, so `GENERATOR_VERSION` is unchanged. No task changes play output:
snapshot and restore are new and move no replay hash, and a save changes no world, so
`PLAY_VERSION` is not bumped; later bumps re-bless the wire golden's header with `just bless`.
Reserved: `SNAPSHOT_FORMAT`, `SESSION_FILE_FORMAT` and `REPLAY_FORMAT`, each from 1; the log names
`commands.v1.jsonl`, `ticks.v1.jsonl` and `presentation.v1.jsonl`; `session.json`'s members, the
names under `replay/<nnnn>/`, and `photos/` in a universe's directory; `Control::Save` and
`Shutdown`'s `knowledge`. No tag, event kind or command.

## Risks and open points

- **Brainstorm correction: Knowledge is not in the snapshot** (R1.6). Spec 600-604 puts "the
  ship's Knowledge at the snapshot's tick" in the world and writes `knowledge/` from the snapshot.
  Knowledge stays the server's, outside the world and its hash: `session.json` holds a line count
  per Knowledge log, and a reopen cuts each log back to it (notes 9 to 11), so a reopened session
  never holds Knowledge newer than its world. It joins the world with the sensors plan.
- **Brainstorm correction: a new segment at any change of play version.** Spec 607-608 starts a
  segment at a migration only, yet "a replay or golden must match both" versions (spec:612-613), so
  a segment spanning a `PLAY_VERSION` bump could be replayed by no build. A segment begins at a
  migration, at a newer play version and at a state hash that differs from the save's (note 4).
- **Decision 6: no task pays a large cost for exact replay alone.** The replay-only costs are the
  logs (estimates: commands a few hundred kB an hour; tick checks 180 kB an hour at K = 64; the
  presentation track up to 23 MB an hour while the camera is flown, which R07's track sets), up to
  nine keyframes a segment (note 13), and the cuts at reopen. The read-back (note 6) protects every
  save. A first save's measured sizes may change this; T12 records them.
- **The draft's open points, ruled (2026-12-14).** R3.13 (a strict schema), R3.14 (the first and
  the newest eight keyframes) and R3.15 (a differing hash begins a segment) ruled as the draft
  leaned; notes 3, 13 and 4 carry them.

### Re-validate first

Decision 11 (2026-12-22) ended the first series with the ECS, G01 to G03. Before a task of this plan
starts, run the `revalidate-plan` skill over it against the ECS as built, and ask of each task
whether it belongs to the series then open, as the README's "What belongs in this series" asks it of
the ECS. Known already:

- **The snapshot and load identity exist in memory** (L12.8). G03.T14.a builds `Game::snapshot`,
  `Game::restore`, `GameSnapshot` and `RestoreGameError`, and G03.T14.b `assert_load_identity` over
  every scenario, natively and on wasip1. T1 shrinks to the envelope, the format and the serialised
  form around `GameSnapshot`, and T2 to load identity through that form.
- **What G03 no longer gives:** `serde` and `serde_forms` (below), `SessionState` (G04), and the
  `generated` argument, which T11's `check_segment` takes when G03.T8's commit lands (L12.6).
- **T11 needs the full potential** (G03.T8's lane). `placement::resolve` answers feature members and
  systems near the centre differently on a galaxy without its kinematic tables, so a replay's
  `DirectGeneration` is over a galaxy built `with_full_potential`, as the server's is, before
  G09.T2 asserts it too.
- **The clock a file gives is not checked.** The store refuses an entity or an event counter past
  2⁶³ (`Invariant::Counter`), but `World::restore` takes the tick as its caller gives it, and
  `Game::restore` the time, since in memory `Game::snapshot` is their only source. The file's parse
  refuses a tick or a `next_command` that could run out, a `now` outside the clock window, whose
  next tick would panic, and an event before `now`, which would run in the past.
- **The store's own forms are pinned already** by G02's `a_world_snapshot_round_trips_through_json`
  and its `serde` feature, which this plan is the first to enable.
- **What needs no ship:** all but the crew, Knowledge and presentation marks can be built on G03's
  test kinds.

### Taken from G03

G03 kept the saved forms until Decision 11 (its old T6.a; L12.3, L12.7). They open this plan, size
S, before T1:

- The dependency `serde`, `hyperion-ecs`'s `serde` feature, and `serde_json` as a dev-dependency.
- Serde on every saved, hashed or logged type of the game, a saved `u64` as 16 lowercase hex digits
  (R4.13), `CommandSeq` and `TickSpan` among them, and on `TimeRate` through `TryFrom<u32>`.
- `serde_forms.rs`: the forms of the sim's types that components hold (a time as `{seconds, nanos}`,
  IDs as 16 hex digits, positions as metres, the galactic cell as integers; R2.2), and
  `map_as_pairs`, for a saved map whose key is not a JSON string: `[key, value]` pairs in key order,
  whose parse refuses a key out of order or repeated (R6.3).
- Tests: `map_as_pairs_round_trips_in_key_order`,
  `map_as_pairs_refuses_a_key_out_of_order_or_repeated`.
