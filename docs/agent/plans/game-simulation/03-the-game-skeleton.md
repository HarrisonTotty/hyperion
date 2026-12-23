# Plan G03: The game's skeleton, `hyperion-game`

- **Milestone:** none: the second half of step 2 of the brainstorm's
  [Suggested order of attack](../../brainstorming/game-simulation-ecs.md#suggested-order-of-attack),
  whose acceptance is this plan's Verification, with step 4's load identity, in memory. It ends this
  series ([Decision 11](../../brainstorming/game-simulation-ecs.md#decisions)).
- **Depends on:** [G02](02-the-store.md)'s T1.a to T10, which land together on G01's report (L10.1,
  L10.4), for T6, T7 and T9.a on. T1 to T5 and T13 needed nothing of G02 and have landed (L1.1).
- **Specification sections covered** (in
  [the specification](../../brainstorming/game-simulation-ecs.md), "spec" below): "Crates and
  boundaries", `hyperion-game`'s row, its determinism rules and lints; "Entities and the
  generator's IDs", "Randomness"; of "The store", the `World` declared, "The schedule" and a
  relation; "The schedule and the tick" to "One tick, in order"; "The inbox", commands and the tick
  budget; `PLAY_VERSION` of "Saves and replays"; "The test harness", `hyperion-game`'s determinism,
  golden replays, load identity and bench; step 2; the gap "when a command takes effect after a cut
  tick". Every ruling of R1.1 to R7.4 and O1 that names G03 binds it, as Decision 11 and L12.1 to
  L12.12 narrow it.

## Goal

When this plan is done `hyperion-game` is a pure crate, versioned by `PLAY_VERSION` and checked
natively and on `wasm32-wasip1`, that makes a running world of G02's store. `Game` holds a declared
`World`, the clock, the rate and the event queue, and runs the tick contract as two calls: logged,
typed commands in `(tick, seq)` order, validated and answered; then events at their exact times and
the stepped points of G through the schedule's two phases, with syncs at points of game time, a rate
drop or the clock window's end cutting the tick, and a state hash every 64 ticks. A whole game
snapshots in memory and restores to one that plays on alike. Session streams have a scope, key and
open path in base. Scenarios run twice equal, replay from their log alone and match golden hashes on
both targets; a tick bench records three loads for the owner's run; and `Simulation` is gone.

Everything is proven on plain test components: no motion, ship, seat, planet, save file or message
exists. A later series adds its kinds, systems, commands and events by note 19's steps.

## Scope and non-goals

In scope: the README's "Scope by plan" list for G03, the plumbing it gives G03, and the homes of
the always-compiled test fixtures (R3.23).

Not here, each a later series' (Decision 11; README, "What belongs in this series"):

- the physics engine: motion, frames, segments, a craft on Rails, Coarse and Fine (G08), proper time
  and history (G09);
- gameplay: every kind, component, system and rule with a meaning in the game, seats and the crew,
  who may set the rate and when a stale raise is refused, materialised content (G10);
- the server, save files, views and messages (G04 to G07), and with them `serde` in this crate;
- reads of the generator: T8, built and held.

The store is G02's.

## Provides

Sketches; every public type derives what `rust-dev.md` asks. None derives serde: the save files'
plan adds it, with the forms it saves.

```rust
// crates/hyperion-base/src/rng/{mod,domain_tag,session,stream}.rs (T1); math.rs (T2.b)
pub enum TagScope { /* …, */ Session }        // opened only by Stream::open_session
pub struct SessionKey { entity: u64, moment: u64 }   // new(entity, moment); entity 0: the session
impl Stream { pub fn open_session(seed: Seed, tag: DomainTag, key: SessionKey) -> Self; }
// Stream::open refuses a Session tag; open_session refuses any other
pub fn min(a: f64, b: f64) -> f64; pub fn max(a: f64, b: f64) -> f64;   // moved from surface's num
// crates/hyperion-sim/src/rng/tags.rs (T4)
pub const REGISTRIES: [&[DomainTag]; 3];      // base's, the surface crate's, the sim's, in order
// crates/hyperion-testkit/src/golden.rs (T3)
impl GoldenWriter { pub fn play_header(&mut self, generator: u32, play: u32); } // two lines

// crates/hyperion-game/src/version.rs (T2.a), tags.rs (T4)
pub struct PlayVersion(u32);                  // new, get, Display; Copy, Eq, Ord, Hash
pub const PLAY_VERSION: PlayVersion;          // PlayVersion::new(1)
domain_tags! { PLAY_SELFTEST: Session = "play.selftest"; }   // moment: a lattice index at G
// tick.rs, lattice.rs (T5; T6 adds the re-export)
pub use hyperion_ecs::Tick;                   // T6
pub struct TimeRate(u32);   // 0 or 10ⁿ to 100,000; PAUSED, MAX, new, get, tick_span
impl TryFrom<u32> for TimeRate { type Error = BuildTimeRateError; }
pub const TICK_SLOT: Span;                    // 15,625,000 ns
pub struct TickSpan(u64);                     // a tick's dt, whole ns; nanos(), span()
pub const GRID_G: Span;                       // 1 s
pub struct LatticeLevel(u8);                  // G = 0, MAX = 9; step() = 1 s ÷ 2^k
pub struct Lattice;   // index_at_or_before, point, next_after, points_in(level, after, through),
                      // moment (T9.b)
// world.rs (T6): the frame's own group, and the world
pub struct HeldAt(pub UniverseTime);          // stepped at points of G; its stepped state's time
columns! { /* Core { held_at: HeldAt }, attached to no kind */ }
world! { /* World, Commands, WorldSnapshot
             kinds { TestUnit = 0xF000, TestPiece = 0xF001 }
             groups { core: Core, test: TestColumns for [TestUnit, TestPiece] } */ }
// fixtures.rs (T6 the types; T7 the commands' and events'; T9.a and T9.b what they do): test items,
// always compiled, inert in play (note 12)
pub enum TestUnit {}  pub enum TestPiece {}
pub struct TestLevel(pub f64);                // stepped by a test system; 0 at spawn, by Attach
pub struct TestSlope(pub i32);                // its change a second, the spawner's
pub struct TestBeats { pub count: u64, pub last: UniverseTime }    // changed at events alone
pub struct TestPieceOf(pub Id<TestUnit>);     // Relation, OnTargetDespawn::Cascade
columns! { /* TestColumns { level, slope, beats } relations { piece_of: TestPieceOf } */ }
pub struct TestUnitInit { pub slope: i32 }    // the two kinds' Inits
pub struct TestPieceInit { pub piece_of: Id<TestUnit>, pub slope: i32 }
pub struct TestUnitSpec { pub slope: i32, pub stepped: bool, pub pieces: u32,
    pub beat: Option<NonZeroU64> }            // T7: what to spawn; ns between beats; Copy, Eq
pub fn spawn_test_unit(commands: &mut Commands, cx: &mut TickContext<'_>, spec: TestUnitSpec)
    -> Id<TestUnit>;                          // T9.a: with its pieces, HeldAt and first beat
pub enum TestCommand { SpawnUnit(TestUnitSpec), AddPiece { unit: EntityId }, Despawn(EntityId),
    Schedule { after_ns: u64, owner: Option<EntityId>, event: TestEvent } }    // Server only
pub enum TestEvent { SpawnUnit(TestUnitSpec), Despawn(EntityId), DropRate(TimeRate),
    Beat { unit: Id<TestUnit>, every: NonZeroU64 },
    AtOnce(Box<TestEvent>) }                  // schedules the event for its own instant
// command.rs (T7)
pub enum Command { SetRate { to: TimeRate }, Test(TestCommand) }       // growing
pub struct CommandSeq(u64);  pub struct SourceId(u32);
pub enum Origin { Server, External(SourceId) }                         // growing
pub struct Stamped { pub tick: Tick, pub seq: CommandSeq, pub origin: Origin, pub command: Command }
pub struct Stamper { next: CommandSeq }       // new, resume_at, next, stamp(tick, origin, command)
pub enum CommandOutcome { Applied, Rejected(Rejection) }
pub enum Rejection { NotPermitted, AtWindowEnd, NoSuchEntity }         // growing
// log.rs (T7)
pub const HASH_INTERVAL: u64 = 64;
pub struct Applied { pub command: Stamped, pub outcome: CommandOutcome }
pub enum Cut { RateDrop, WindowEnd }
pub struct TickRecord { pub tick: Tick, pub start: UniverseTime, pub dt: TickSpan,
    pub rate: TimeRate, pub cut: Option<Cut>, pub applied: Vec<Applied>, pub events: u64,
    pub hash: Option<StateHash> }             // rate: the next tick's
pub struct CommandLog { records: Vec<TickRecord> }   // the caller's: push, records, commands_at
// event.rs (T7's types; T9.b the dispatch)
pub struct EventTime(UniverseTime);           // the queue's key: Ord, Copy, Canonical
pub enum GameEvent { Test(TestEvent) }        // growing
// game.rs, game/walk.rs, schedule.rs (T9.a, T9.b)
pub struct GameStart { pub session_seed: Seed, pub now: UniverseTime, pub rate: TimeRate }
impl Game { pub fn new(start: GameStart) -> Result<Self, StartGameError>;  // and getters
    // tick, now, rate, session_seed, world, events (the queue) and state_hash
    pub fn begin_tick(&mut self, commands: Vec<Stamped>) -> &[Applied];    // step 1
    pub fn finish_tick(&mut self) -> TickRecord; }                         // steps 3 and 4
impl TickContext<'_> {   // and now(); no tick, which moves with the rate (L14.1)
    pub fn schedule(&mut self, at: UniverseTime, owner: Option<EntityId>, event: GameEvent)
        -> EventHandle<EventTime>;            // panics for an `at` before now, and at the next
                                              // sync for an owner never spawned; cancel(handle)
    pub fn drop_rate(&mut self, to: TimeRate);                             // T9.b
    pub fn stream(&self, tag: DomainTag, entity: Option<EntityId>, moment: u64) -> Stream; }
pub type SystemFn = fn(&mut World, &mut TickContext<'_>);
pub enum Phase { Systems, Thresholds }
impl Schedule { pub fn standard() -> Self;    // the systems play runs: none in this series
    pub fn with_system(self, Phase, SystemFn) -> Self; }
// game/saved.rs (T14.a)
pub struct GameSnapshot { /* tick, now, rate, session_seed, world: WorldSnapshot,
    events: EventQueueSnapshot<EventTime, GameEvent> */ }   // private fields; Clone, PartialEq
pub enum RestoreGameError { World(RestoreError), Events(RestoreError) }
impl Game { pub fn snapshot(&self) -> GameSnapshot;   // panics inside a tick
    pub fn restore(snapshot: GameSnapshot) -> Result<Self, RestoreGameError>; }
// testing/{mod,scenarios,systems}.rs, `#[cfg(any(test, feature = "testing"))]` (T9.b declares the
// feature and adds systems; T11 the scenarios; T14.b the last assertion)
impl Game { pub fn with_schedule(self, schedule: Schedule) -> Self; }
// systems.rs, each over the groups it touches (note 18): `drift` (Systems) adds slope × (p − held)
// to each stepped level; `jitter` (Systems) adds it a draw of PLAY_SELFTEST; `trip` (Thresholds)
// drops the rate to 1× when a level passes TRIP_LEVEL, and zeroes that row's slope
impl Scenario { pub fn new(start: GameStart) -> Self;  // with_schedule and command(tick, Origin,
    // Command) build it
    pub fn schedule(&self) -> Schedule; pub fn start(&self) -> Game; pub fn run(&self, ticks: u64)
        -> (Game, CommandLog); pub fn step(&self, game: &mut Game) -> TickRecord; } // restored too
pub fn assert_runs_agree(scenario: &Scenario, ticks: u64);
pub fn assert_log_replays(scenario: &Scenario, ticks: u64);
pub fn assert_load_identity(name: &str, scenario: &Scenario, ticks: u64, at: &[u64]);    // T14.b
pub fn scenarios() -> Vec<(&'static str, Scenario)>;  // the one list (R4.12); each plan adds
```

## Consumes

- **G02, as built:** `Tick` (`new`, `get`, `next`), `EntityId`, `Id<K>` with
  `Id::check(raw, &Entities) -> Option<Id<K>>`, `Kind`, `KindId::get`, `Entities` (`is_live`),
  `Column` (made by its group alone), `Mut`, `join2` to `join4`; `Commands::spawn`, `despawn` and
  `allocator`, the group accessors (`commands.core()`), `Init<Commands>`, `Attach<K>`, `columns!`,
  `world!`, `canonical!` with its `enum` form; `World::begin_tick`, `sync`, `despawned`, `snapshot`,
  `restore(snapshot, tick)`, `column_hashes`, `check`, and its public fields, the groups,
  `commands` and `entities`; `Relation`, `OnTargetDespawn::Cascade`, `RelationColumn::sources_of`
  and `column`; `EventQueue` (`new`, `schedule`, `cancel`, `cancel_owned`, `greatest_owner`,
  `next_time`, `pop_due`, `iter`, `len`, `is_empty`, `snapshot`,
  `restore(snapshot, &EntityAllocator)`), `EventHandle` (`at`, `seq`), `EventSeq::get`,
  `DueEvent`, `EventQueueSnapshot`; `Canonical`, `Canonicaliser`, `StateHash`; `RestoreError`.
  A lookup takes an ID or a typed handle (`impl Into<EntityId>`). Not its `serde` feature.
- **On `main`:** base's `Stream`, `DomainTag`, `domain_tags!`,
  `assert_registries_disjoint`, `RawEventKey`'s two steps (`rng/raw_event.rs:15-46`); the sim's
  `UniverseTime`, `Span`, `ClockWindow`; `GoldenWriter`, `golden!`;
  `hyperion_surface::num::{min, max}` (`num.rs:19-48`); the server's `TimeRate`
  (`crates/hyperion-server/src/scene/clock.rs:27-81`).

## Design notes

1. **The crate.** It depends on `hyperion-ecs` (without `serde`), `hyperion-sim` (its clock and its
   tag registries) and `hyperion-base`, each added by the first task using it
   (`unused_dependencies`, `Cargo.toml:88-89`); not on `hyperion-surface`, whose registry the sim's
   `REGISTRIES` brings (spec:424-427). Its `clippy.toml` holds base's bans, float bits with no
   exception (floats are hashed through `Canonicaliser::f64` alone, G02 note 16), and bans
   `f64::min` and `f64::max` (`hyperion_base::math`'s are exact at a signed zero, R4.29);
   `alloc::vec::Vec::capacity` from T2.a, since capacity is not state and a reloaded `Scratch`
   starts at another; `Column::buffer_bytes`, `World::buffer_bytes`, `Column::changed_since`,
   `removed_since` and `untouched_since` from T6 (capacity again; the readers are for views outside
   the tick, R2.4, R4.28); and `World::sync` and `World::begin_tick` from T9.a, which only `game.rs`
   calls, each under one `#[expect]`: a system or a handler holds `&mut World`, and a sync of its own
   would skip note 3's wrapper and leave a dead entity's events queued; and `World::despawned` and
   `World::spawned` from T9.b, which the wrapper alone reads: a tick's start empties both as a sync
   does, so what a system finds there would move with the rate. The slice's `sort_unstable_by`,
   `sort_unstable_by_key` and `select_nth_unstable` family are banned too: they leave ties in
   another order on wasip1 than natively, so a system that ranks rows sorts stably, on a key that
   ends in the entity's ID. Each ban is checked once on a pod by a deliberate call.
2. **The game keeps no log.** `begin_tick` returns the outcomes and `finish_tick` the record, kept
   by the caller (the harness's `CommandLog`; later a session's thread): a game holding them would
   grow 64 records a second for ever. The `seq` counter is the `Stamper`'s, owned by the caller,
   since a hashed counter raised on receipt would make a hash depend on what arrived during a tick;
   its next value is saved beside the game, never in it (R3.32).
3. **The contract** (spec:485-502). Between ticks the state is the last finished tick `n` (0 at the
   start), `now`, the rate, the session seed, the world and the queue: the whole of what the hash
   walks and the snapshot holds. `begin_tick` (step 1) calls `World::begin_tick(n + 1)` (the
   stamping tick; the removal logs cleared, R2.3), applies each command, stamped for `n + 1` in
   increasing `seq` (else a panic), validated, applied or rejected, then syncs; so a command sees
   the world as the last tick left it, an entity spawned by an earlier command of its tick not
   among it. The span `(now, now + rate.tick_span()]` is fixed after the commands, so a rate
   command never cuts its tick (spec:471-474). `finish_tick` (steps 3 and 4) walks the span (note
   4), syncs and returns the record, hashed at a multiple of `HASH_INTERVAL`. Between the calls the
   state is whole, for a server's step there (spec:488-490); the pair is called in turn, else a
   panic. Syncs come after step 1, each handler, each stepped point and in step 4 (R2.8), through
   one wrapper in `game.rs`: `World::sync`, then `cancel_owned` over `despawned()`, cascades
   included (R2.7), and last a check that no event's owner is an ID never spawned, which a restore
   would refuse (L14.2). A later series' reactions to a spawn or a despawn join that wrapper, over
   `spawned()` and its `keep` columns (R7.4); there are none here. Nothing inside the two calls
   reads a stamp, a summary or a removal log (R2.4).
4. **The walk.** Instants in time order: the due events' times and the stepped points in the span,
   and `now` for an event scheduled at it in step 1. At an instant `t`: if `t` is a point of G in
   the span, so never `now`, which the tick before stepped if it is one, and something is stepped
   (note 5), the `Systems` phase, then `Thresholds`, then every `HeldAt` set
   to `t`, then a sync; then each event due at or before `t` in `(time, seq)` order, a sync after
   each handler, those scheduled at `t` included. Steps come first, so a handler at `t` sees the
   state held there. A drop ends the tick once its instant is finished, the next span `(t, …]`
   excluding `t`. Splitting a step at an event is the physics engine's (spec:481-482).
5. **What is stepped.** `HeldAt(t)` marks an entity stepped at points of G and holds its stepped
   state's time. The walk visits points of G only while `HeldAt` has a row and the schedule a
   system, else it goes from event to event (spec:533). A spawner that steps its entity inserts
   `HeldAt(cx.now())` through `commands.core().held_at`, so its first step is `p − t`
   (spec:437-438): a system reads `p − held` per entity, never G. No level registry: a finer level
   extends this walk with the first system that needs one (R4.22).
6. **Rate drops and the window's end.** `drop_rate(to)` lowers the rate to the lesser of the two,
   from the instant it cuts. The clock window's end, which the server enforces
   (single-player-experience.md:139-141), is a drop to `PAUSED` at `ClockWindow::END`
   (`time.rs:46-57`): a span past it ends there, cut `WindowEnd`, and `SetRate` is then rejected
   `AtWindowEnd`.
7. **When a command takes effect after a cut tick** (spec:769). At the next tick's step 1, whose
   `now` is the cut instant `t_c`, at the rate the drop left, before any event or point after
   `t_c`, and validated against the state there. A cut tick still ends a real-time slot, so a
   command received during it is stamped for the next tick. No command moves to the uncut end, waits
   a tick or applies retroactively.
8. **The rate and its command.** `TimeRate` moves from the server, with `TryFrom<u32>`, and
   the scene keeps its name by re-export (`scene/mod.rs:27`). `dt` is rate × 15,625,000 ns, whole
   at every rate and at most 1.5625 × 10¹² ns. `SetRate { to }` is the contract's one command of its
   own, since the rate is the clock's. Who may set it, pausing, and the refusal of a raise sent
   before a drop was seen (R3.7's `from` and `RateChanged`) are not settled here: it applies from
   every origin until the plan that brings clients adds them. A command's checks run in one order:
   permission (`NotPermitted`: a `Test` command from any origin but `Server`), the window's end
   (`AtWindowEnd`), then the entities it names, each a raw `EntityId` found live by `Id::check` or
   `is_live` (`NoSuchEntity`). A later check joins that order, and an outcome is output: logged,
   answered and in the record.
9. **The lattice.** Levels of 1 s ÷ 2ᵏ from the epoch, k ≤ 9, the finest step whole in nanoseconds
   (2⁹ divides 10⁹, 2¹⁰ does not), so a sub-step of 15.625 ms ÷ 2ᵐ is level 6 + m, m ≤ 3. A point's
   index is the floor of `(t − epoch) ÷ step`, an `i64` (at most 1.6 × 10¹³ inside the window at k
   = 9). At 100,000× a tick holds 1,562 or 1,563 points of G.
10. **The hash.** `HASH_INTERVAL` = 64, a real second at 64 Hz: fine enough to place a divergence,
    with G02's four-lane hash over some 4 MB paid once in 64 ticks. It walks the clock's fields
    (tick, `now`, rate, session seed), then `World` and the queue, each through `Canonical` (R3.32).
    The queue's key is `EventTime`, a newtype over `UniverseTime` hashed as seconds then nanoseconds
    (R3.31). An enum's `Canonical` is `canonical!`'s `enum` form, each variant's number given, the
    variant's own for ever. Each tick's `dt`, cut and outcomes are in its record, compared whole by
    the harness: by rate independence (spec:483) the state at a hash point does not depend on how
    ticks cut time, so a hashed `dt` would add nothing.
11. **Session streams** (spec:424-427; R4.30). Base gains `SessionKey { entity, moment }`, entity 0
    for the session, and `Stream::open_session`, deriving in two steps as `RawEventKey` does: one
    block, key `(seed, tag)` and counter `(entity, moment)`, keys a stream counting `(0, block)`;
    the block function is a bijection on the counter, so no two keys share a stream. `ObjectKey` is
    untouched and no golden moves. The seed is `GameStart::session_seed`. Each tag states its moment
    in the registry: a command's `seq`, a handler's `EventSeq`, or a lattice index at a named level;
    never the tick in a handler or a stepped system, since tick boundaries move with the rate, so
    `TickContext` does not give it. The first command or handler that draws is passed its own `seq`
    by its arm, `stamped.seq` in `Game::apply` or `due.handle.seq()` in the dispatch, and not
    through `TickContext`, since a system has no `seq` (L14.1). Both counters start at 0, so no tag
    takes its moment from both.
12. **The world, and its test components** (L12.4). `World` is one concrete type, declared once by
    `world!`; `Game`, `TickContext` and `SystemFn` name it, and nothing is generic over it. Its own
    group is `Core`, holding `HeldAt` alone and attached to no kind. No game kind exists yet, so its
    kinds are the test's, `TestUnit = 0xF000` and `TestPiece = 0xF001`, from the block R3.23
    reserves; play's take 1 up, and a number is saved for ever (G02 note 3). `TestColumns` holds one
    column for each way state changes: `TestLevel` stepped on the lattice, `TestBeats` changed at
    events alone, `TestSlope` set at spawn, and `TestPieceOf` a relation whose target's despawn
    cascades (spec:457-458). Both kinds take their level of 0 by `Attach`, never from an `Init` or a
    spawn function (O1). The level is an `f64`, so that arithmetic order and float hashing are
    proven on both targets; a command's own fields are integers, so none carries a NaN. The names
    say nothing of the game on purpose. Each component's size is pinned by a `const` assertion.
13. **Spawning.** Any code holding `Commands` spawns with an `Init` and despawns by ID. A kind whose
    spawn needs the time or an event has a function of its own beside it, as `spawn_test_unit` is:
    it takes the ID from `Commands::spawn`, inserts `HeldAt(cx.now())` if the unit is stepped,
    spawns its pieces with the typed handle, each with its slope and stepped as it is, and schedules
    `Beat`, owned by the unit, whose handler counts it, notes its time and schedules the next at
    `now + every`; so a despawn cancels it and it lands at its exact time at every rate. R3.34's one
    spawn path and one despawn path, with the ban on `Commands::spawn` and `despawn` elsewhere, are
    dropped (L12.9): they were to route steps of G08 and G09, which now join note 3's wrapper
    (R7.4).
14. **Generated data: held** (T8). The tick takes no reader of the generator: the two calls have no
    such argument, and no test component needs one (L12.6). The first plan whose systems read a
    system or a body lands T8's commit and adds `generated: &dyn GeneratedData` to both calls and to
    `TickContext`, given per call since a `SystemFn` cannot be generic, the game holding none.
15. **Goldens with both versions.** `play_header` writes `# generator_version = <g>` and
    `# play_version = <p>`; `check` compares both, naming `PLAY_VERSION` for the second.
    `golden_diff.py` strips the play line (`split_header`, `golden_diff.py:102-112`), reads
    `PlayVersion::new(n)` from `crates/hyperion-game/src/version.rs`, requires both current
    versions on every golden under `crates/hyperion-game/tests/golden/`, makes a moved play golden
    with neither bump a problem, and a play rise of more than one, or with nothing moved, a check.
16. **Test fixtures and the harness** (R3.23, R3.37, R4.11, R4.12). No kind, group, column,
    relation, field or variant of a saved, hashed or logged type is behind `cfg` or a feature: the
    fixtures of `fixtures.rs` are always compiled, inert in play and `Server`-only, at
    `Command::Test`, `GameEvent::Test` and the test kinds' numbers. The `testing` feature gates
    harness code alone, none of it using the testkit (a dev-dependency): the test systems, which are
    code and no state, `Scenario`, the assertions, `scenarios()` (the one list, which each plan
    extends and which feeds two runs, the log's replay, the goldens and load identity) and
    `Game::with_schedule`. A scenario is a start, a schedule and commands, with no other way into
    the world, so its log replays it (Decision 6). Every game suite is a `#[cfg(test)]` module under
    `src/`, run by `cargo test -p hyperion-game` and the wasip1 run (`-p` crates, no features); each
    plan's scenario suite sits beside `src/testing/replays.rs`. No doc text or doctest links to or
    uses a `testing` item, since the wasip1 doctest run builds the game without the feature.
17. **The bench** (spec:664-665). G01's loads (G01 note 2) in the test kinds: design, 10 units of 50
    pieces; churn, 17 times that, with 1,000 bare units spawned every 64 ticks, each despawned 32
    ticks later, and the lowest-ID piece replaced each tick, all by `Test` commands. Every unit and
    piece is `HeldAt`, but the churning ones, under `drift` at G, so every point is visited and
    every row stepped. Each load's mean tick over 640 ticks and its worst (a point of G and a hash)
    are recorded with the pod's CPU model and load, against 4 ms (R1.10): the frame's own cost, to
    which later series add their systems and views. Both loads run at 1×, and churn at 1,000× too,
    the rate the report judges the margin at, since at 1× 63 ticks in 64 step nothing (L15.3).
18. **Systems take the groups they touch** (R4.10): `fn drift(test: &mut TestColumns, core: &Core,
cx: &mut TickContext<'_>)`, scheduled by a non-capturing closure,
    `|w, cx| drift(&mut w.test, &w.core, cx)`, that coerces to `SystemFn`, in the spec's order
    (spec:496-499). A system's temporaries live in its group's `scratch { }` section
    (`ship.flows.cleared()`, a `Scratch<HeatFlow>`), cleared at each use, so nothing persists
    between runs (O1); never a `static` or a value kept elsewhere. A reduction by relation, each
    target's sum over its sources, joins the relation's column
    (`join2(piece_of.column(), &level)`), which runs in the sources' ID order, and adds to the
    target's row by `get_mut`: the sum's order is output, and `sources_of` per target would search
    the index for each. A join skips a row that lacks a required term without a word: where that
    is a bug, the term is an `Opt` and is `expect`ed.
19. **Adding to the game**, for a later plan. (a) In a file of its own: the kind's marker
    (`pub enum Drone {}`), its component types with `canonical!` and a pinned size, their group by
    `columns!`, `Attach<Drone>` for what every one starts with, an `Init` for what its spawner
    chooses, and a spawn function if that needs the time or an event. (b) In `world.rs`: the kind at
    the next number from 1, for ever, one line for the group, and its columns in the list of
    `the_world_hashes_by_its_columns`. (c) As it needs them: a system in `Schedule::standard()`, the
    first of which takes `play_has_no_system_yet` with it (a test that means no system uses
    `Schedule::default()`); a `Command` variant with its checks (note 8) and its effect, an arm in
    `Game::apply`; a `GameEvent` variant with its arm in the dispatch; a tag stating its moment,
    which moves the `rng/tags` golden. (d) A scenario in `scenarios()`, with an arm in
    `assert_plays_its_row` (`testing/replays.rs`) for what it must have played, which gives it the
    two runs, the log's replay, a golden and load identity. A new group moves the world's walk and
    so every replay golden: one `PLAY_VERSION` bump, which `play_version_is_one` and the header of
    every play golden follow, `rng/tags` among them, re-blessed by test name in the same commit.
    Nothing else in `Game`, the walk or the harness changes.
20. **The snapshot, in memory** (Decision 11: "snapshots and exact replay"; L12.8). `GameSnapshot`
    is plain data: the clock's fields and the store's snapshots of the world and the queue (G02
    notes 13 and 15), with no stamp, log, index or schedule. `Game::snapshot` and `Game::restore`
    destructure `Game` with no `..`, as `Game::state_hash` does, so a field a later plan adds fails
    to compile until it is saved and hashed, or marked derived (R4.14). It is taken between ticks.
    Restore stamps every row with the snapshot's tick, rebuilds the indexes and runs the store's
    checks, so its errors are the store's; its fields are private, so no other source of one exists.
    The file, its versions, its migrations and its form are the save files' plan's, which wraps this
    one; that the store's part serialises is G02's `a_world_snapshot_round_trips_through_json`.

## Tasks

Each obeys `.claude/rules/rust-dev.md` and the sim-determinism skill. T1 to T7, T9
and T11 to T14 are built; T8 is held.

### G03.T1 Session streams in base

Size S. `TagScope::Session`, `SessionKey` and `Stream::open_session` (note 11), in
`crates/hyperion-base/src/rng/{mod,domain_tag,session,stream}.rs`, `Stream::open` refusing a
`Session` tag; `mod.rs` declares `session` and re-exports `SessionKey` (`:70-93`), and its
"Keying" docs gain the session path (`:17-37`); the `Session` arm of
`crates/hyperion-surface/src/tags.rs:214-230`'s match.

- Tests: `session.rs`: `a_session_stream_is_keyed_by_one_block_of_its_tag`,
  `adjacent_session_keys_share_no_word` (entities and moments, 1,000 words).
  `foundation_golden.rs`: `session_streams_are_pinned` (eight words, twelve keys, golden
  `rng/session_streams`). `panics.rs`: `open_refuses_a_session_tag`,
  `open_session_refuses_a_body_tag`.
- Accept: `cargo test -p hyperion-base rng` and `cargo test -p hyperion-base --test panics` pass;
  `cargo test -p hyperion-sim binary_events` passes unchanged; `python3 -I
.claude/skills/sim-determinism/scripts/golden_diff.py --base HEAD^ --head HEAD` lists one new
  golden and no moved value; `just ci` passes, both wasm targets. _Built 2026-12-15._

### G03.T2 The crate and the signed-zero pair

#### G03.T2.a The crate, `PLAY_VERSION` and its plumbing

Size M. `crates/hyperion-game/` with no dependency yet: `Cargo.toml` (`[lints] workspace = true`),
`clippy.toml` (note 1's bans so far), `src/lib.rs`, `src/version.rs`. Beside G02.T1.a's entries:
the root `Cargo.toml`'s `[workspace.dependencies]` and `[profile.dev.package.hyperion-game]
opt-level = 2` (`:139`); `wasip1_crates` (`justfile:826`); `docs/development/checks.md:57-60`;
`NO_TARGET_FEATURE_CRATES` (`clippy_bans.rs:252`); `RUST_READERS`' sources row
(`tools/smart-ci/smart_ci.py:117`); `rust-dev.md`'s crate boundaries, library crates and
cross-target list (`:26-42`, `:50`, `:96`); the skill's `paths:` and description (`SKILL.md:3-9`);
the auditor's description and `clippy.toml` list, seven files (`determinism-auditor.md:3, 23-25`);
`review-changes`' routing (`SKILL.md:53-56`), with `crates/hyperion-server/src/session/` for the
auditor; `DETERMINISM_CRATES` (`.claude/skills/validate/scripts/select_checks.py:63`);
`implement-task`'s simulation-code bullet (`.claude/skills/implement-task/SKILL.md:112-114`).

- Tests: `version.rs`: `play_version_is_one`, `play_version_displays_its_number`. The testkit's
  `every_determinism_crate_has_its_own_clippy_toml` and `no_target_feature_attributes` cover it.
- Accept: `cargo test -p hyperion-game` and `cargo test -p hyperion-testkit --test clippy_bans`
  pass; `python3 -I .claude/skills/validate/scripts/test_select_checks.py` passes; Clippy fails
  on a scratch `f64::min` and a scratch `Vec::capacity` call (dropped); `just ci` passes, the
  game's wasip1 suite in it. _Built 2026-12-15._

#### G03.T2.b `min` and `max` move to base

Size S. `hyperion_surface::num::{min, max}` and their tests move to `hyperion_base::math`
(`crates/hyperion-base/src/math.rs`), a reviewed change; `crates/hyperion-surface/src/num.rs`
re-exports them, so that no caller changes and no output moves (R4.29).

- Accept, with the moved tests in base's `math.rs` on all three targets:
  `cargo test -p hyperion-base math` and `cargo test -p hyperion-surface num` pass; every golden
  passes unchanged; `just ci` passes, both wasm targets. _Built 2026-12-15._

### G03.T3 Goldens with both versions; the play rule

Size S. `GoldenWriter::play_header` and `check`'s second line (`golden.rs:27-29, 174-182, 225-228`;
note 15); `golden_diff.py`'s play rule; the skill's "Play state" section (a play change bumps
`PLAY_VERSION`; order independence binds the game's reads of the generator only; streams by
entity, moment and purpose; nothing in the tick reads a stamp, summary or removal log, R2.4; the
bans of note 1, play never reading a capacity, `Scratch`'s included, which a reload resets; play's
spawn and despawn paths; a kind's defaults by `Attach` and a system's temporaries in `Scratch`
alone, O1; no `cfg`'d saved state, note 16; the play golden rule) and step 2 of "When a golden
test fails"; the auditor's steps 2 and 4 (`determinism-auditor.md:43-45`) gain "Play state".

- Tests: `golden.rs`: `play_header_writes_both_versions`, `a_play_mismatch_names_play_version`,
  `a_golden_without_a_play_line_refuses_play_text`.
- Accept: `cargo test -p hyperion-testkit golden` passes; `python3 -I
.claude/skills/sim-determinism/scripts/golden_diff.py --base HEAD^ --head HEAD` exits 0;
  `just ci` passes. _Built 2026-12-15._

### G03.T4 The tag registry

Size S. `src/tags.rs` with `PLAY_SELFTEST` (scope `Session`, its moment stated); the sim's
`REGISTRIES`, which its own assertion then uses (`crates/hyperion-sim/src/rng/tags.rs:1341-1347`);
the four-registry assertion; "Streams and draws" for the game's fourth registry
(`.claude/skills/sim-determinism/SKILL.md:36-40`); the dependencies `hyperion-base` and
`hyperion-sim`, and `hyperion-testkit` as a dev-dependency.

- Tests: `tags.rs`: `registries_are_disjoint` (run time, naming the registries),
  `every_game_tag_has_session_scope`, `game_tags_are_pinned` (golden `rng/tags`, `play_header`).
- Accept: `cargo test -p hyperion-game tags` and `cargo test -p hyperion-sim tags` pass; the sim's
  `rng/tags` golden is unchanged; `golden_diff.py --base HEAD^ --head HEAD` exits 0 listing
  `crates/hyperion-game/tests/golden/rng/tags.golden` as new, exits 1 naming `PLAY_VERSION` on a
  scratch commit changing one of its values, and 0 again with `PlayVersion::new(2)` and
  `just bless` (both scratch commits dropped); `just ci` passes. _Built 2026-12-15._

### G03.T5 The rate, the tick's span and the lattice

Size M. `src/tick.rs` (`TimeRate` moved, `BuildTimeRateError`, `TryFrom<u32>`, `TICK_SLOT`,
`TickSpan`) and `src/lattice.rs` (notes 8, 9). The server depends on the game: `scene/clock.rs`
drops its `TimeRate` and its test, and `scene/mod.rs:27` re-exports the game's.

- Tests: `tick.rs`: `rates_are_zero_or_powers_of_ten_to_a_hundred_thousand`,
  `try_from_refuses_what_new_refuses`, `every_rate_s_span_is_whole_nanoseconds`. `lattice.rs`:
  `points_of_g_are_whole_seconds_from_the_epoch`, `indices_floor_before_the_epoch`,
  `level_nine_is_the_finest_whole_step`, `a_tick_at_100000x_holds_1562_or_1563_points`,
  `points_in_is_half_open`.
- Accept: `cargo test -p hyperion-game tick` and `cargo test -p hyperion-game lattice` pass; the
  server's `scene` tests pass unchanged; `just ci` passes. _Built 2026-12-15._

### G03.T6 The world and its test components

Size M; after G02.T10. `src/world.rs` (`HeldAt`, `Core`, `world!`), `src/fixtures.rs`, a `pub mod`
(the two kinds, the four components, `TestColumns` with its `Attach`, the two `Init`s), their
`Canonical` impls and pinned sizes (notes 5, 12); `tick.rs`'s `pub use hyperion_ecs::Tick`; the
dependency `hyperion-ecs`; `clippy.toml`'s first five bans of note 1 on the store, each added to
`clippy_bans.rs`'s `GAME_BANS`. "Play state" in `.claude/skills/sim-determinism/SKILL.md` loses its
bullet "One spawn path and one despawn path" (note 13).

- Tests: `fixtures.rs`: `the_test_kinds_keep_their_numbers`,
  `a_spawned_unit_holds_its_columns_from_the_next_sync` (its level the attached 0),
  `a_unit_s_despawn_takes_its_pieces`, `pieces_are_sources_in_id_order`. `world.rs`:
  `the_world_hashes_by_its_columns`.
- Accept: `cargo test -p hyperion-game world` and `cargo test -p hyperion-game fixtures` pass;
  `cargo clippy -p hyperion-game --all-targets -- -D warnings` passes, and fails on a scratch call
  of each banned method (dropped); `just ci` passes. _Built 2026-12-22._

First planned as T6.a, the motion and the saved forms, and T6.b, the world and the ship: the motion
went to the physics engine (G08, "Taken from G03") and the saved forms to the save files (G05,
"Taken from G03") (L12.3).

### G03.T7 Commands, origins and the log's records

Size S. `command.rs`, `log.rs`, `event.rs` with its types alone (`EventTime`, `GameEvent`), and
`fixtures.rs`'s `TestUnitSpec`, `TestCommand` and `TestEvent`; validation as a pure function of the
command, its origin, `now` and the live table, in note 8's order; `Canonical` on every type.

- Tests: `command.rs`: `the_stamper_counts_every_command`, `a_test_command_is_the_server_s_alone`,
  `no_rate_is_set_at_the_window_s_end`, `a_command_naming_no_live_entity_is_rejected`,
  `the_checks_run_in_the_ruled_order`. `log.rs`: `commands_at_keeps_seq_order`,
  `a_record_hashes_its_dt_cut_and_outcomes`.
- Accept: `cargo test -p hyperion-game command` and `cargo test -p hyperion-game log` pass;
  `just ci` passes. _Built 2026-12-22._

### G03.T8 Generated data

**Held, not landed** (Decision 11; L12.6): no test component reads the generator. Built 2026-12-22
and gated in one commit, `feat(game): G03.T8 Generated data` (`generated.rs`: `GeneratedData` with
one read, `system(id)`, `placement::resolve`'s answer, and `DirectGeneration`, the sim uncached;
`fmt::Debug` is the trait's supertrait), kept on a branch of its own. The first plan whose systems
read a system or a body lands it (note 14).

### G03.T9 The tick contract

#### G03.T9.a The game, step 1 and step 4

Size M. `game.rs`: `GameStart`, `Game::new`, `begin_tick`, `finish_tick` without events or points
(the span, the window's end, the record, the hash), the sync wrapper of note 3, `state_hash`;
`TickContext` with `now`, `schedule`, `cancel` and `stream`; the test commands' effects and
`spawn_test_unit` in `fixtures.rs` (notes 3, 6, 10, 11, 13); the bans of `World::sync` and
`World::begin_tick` in `clippy.toml` and `GAME_BANS`, each with one `#[expect]` at its caller in
`game.rs` (a test that drives a bare `World` has its own).

- Tests: `game.rs`: `a_rate_command_applies_at_its_tick_s_start`, `dt_is_the_rate_s_span`,
  `commands_apply_in_seq_order` (two rates in one tick, both ways round),
  `outcomes_return_in_seq_order`, `a_command_sees_no_entity_spawned_in_its_own_tick`,
  `a_command_for_another_tick_panics`, `the_hash_comes_every_64_ticks`,
  `the_window_s_end_cuts_the_tick_and_pauses`, `begin_tick_sets_the_world_s_tick` (a second
  `World::begin_tick` at the game's tick panics, G02 note 20), `the_two_calls_alternate`,
  `a_start_outside_the_window_is_refused`, `scheduling_before_now_panics`.
- Accept: `cargo test -p hyperion-game game` and `cargo test -p hyperion-testkit --test clippy_bans`
  pass; Clippy fails on a scratch call of `World::sync` and of `World::begin_tick` in a handler
  (dropped); `just ci` passes. _Built 2026-12-22._

#### G03.T9.b The walk, events and the schedule

Size L, a day; after T9.a. `game/walk.rs` (L11.2), with its syncs through note 3's wrapper,
`HeldAt`'s stepping and `drop_rate`; `event.rs`'s dispatch and `fixtures.rs`'s handlers;
`schedule.rs` (`Schedule`, `Phase`, `SystemFn`); `[features] testing = []`,
`Game::with_schedule`, `testing/systems.rs` and `Lattice::moment` for `jitter` (L3.3; notes 4 to 7,
11, 13, 16, 18).

- Tests: `game/walk.rs` (events scheduled by `TestCommand::Schedule`):
  `events_run_in_time_and_seq_order_at_their_exact_times`, `a_point_s_steps_run_before_its_events`,
  `points_are_visited_only_while_something_is_stepped`,
  `a_spawn_in_a_handler_is_seen_by_the_next_event_at_its_instant`,
  `a_drop_ends_the_tick_after_its_instant`, `a_threshold_s_drop_ends_the_tick_at_its_point`,
  `the_next_tick_starts_at_the_cut_at_the_new_rate`, `a_command_after_a_cut_applies_at_the_cut`,
  `a_spawn_s_first_step_is_from_its_spawn_time`, `a_despawn_cancels_the_events_it_owns`,
  `a_cascade_cancels_every_despawned_entity_s_events`,
  `a_beat_lands_at_its_exact_time_at_1x_and_1000x`. `lattice.rs`:
  `a_lattice_moment_is_the_indexs_twos_complement_bits`.
- Accept: `cargo test -p hyperion-game game` and `cargo test -p hyperion-game lattice` pass;
  `just ci` passes. _Built 2026-12-22._

T9.c, the craft on Rails and the two paths, went to the physics engine (G08, "Taken from G03"), and
T10, modules and `PartOf`, into T6 and T9.b as the test relation (L12.3, L12.9). Neither number is
used again.

### G03.T11 Scenarios, two runs and the golden replays

Size M; after T9.b. `src/testing/{mod,scenarios}.rs` fill the `testing` feature (note 16):
`Scenario`, `assert_runs_agree`, `assert_log_replays`, `scenarios()`; `src/testing/replays.rs`, a
`#[cfg(test)]` module holding `replay_golden` and the goldens under
`crates/hyperion-game/tests/golden/replay/`. The scenarios, 640 ticks each:

| Name             | What it proves                                                                              |
| ---------------- | ------------------------------------------------------------------------------------------- |
| `idle`           | an empty world: the clock, the records and the hash alone                                   |
| `stepped`        | units and pieces stepped at G by `drift` and `jitter`, at 1,000×                            |
| `beats`          | owned events renewed at exact times off the lattice, nothing stepped                        |
| `rates`          | rate commands from paused to 100,000× and back, two in one tick                             |
| `cut`            | a drop by an event between points and one by `trip` at a point, each then raised by command |
| `window_end`     | the clock window's end, and a rate refused after it                                         |
| `mid_tick_spawn` | a stepped unit with pieces spawned by an event between points                               |
| `despawn`        | units with pieces and beats despawned by command and mid-tick; a piece added to an old unit |
| `one_instant`    | things at one instant, in the walk's order: a step, events, drops and a despawn             |

- Tests: `replays.rs`: `two_runs_agree_for_every_scenario`, `a_log_replays_every_scenario` (a new
  `Game` from the scenario's start and schedule, fed the first run's `CommandLog` alone, gives its
  records), `replay_hashes_are_pinned_for_every_scenario` (one golden a scenario, a line a K: the
  state hash and a digest of the window's records), `stepping_is_the_same_at_1x_and_1000x` (a
  stepped unit spawned at 15.625 s and one by an event at 100.3 s, under `drift` and `jitter`; world
  and queue hashes equal at 1,000 s).
- Accept: `cargo test -p hyperion-game replay` and `just _wasip1 nextest run --target
wasm32-wasip1 -p hyperion-game -E 'test(/replay/)'` pass; `just ci` passes. _Built 2026-12-22._

### G03.T12 The tick bench

Size S; after T11, beside T14.b. `crates/hyperion-game/benches/tick.rs`; `Cargo.toml`:
`[lib] bench = false`, `criterion` a dev-dependency, `[[bench]] name = "tick"`, `harness = false`,
`required-features = ["testing"]`; groups `tick/{design,churn,churn_1000x}` and
`worst_tick/{design,churn,churn_1000x}` (note 17); the figures in this plan's Risks as built, and
the ask in the README's "Awaiting the owner".

- Accept: `cargo bench -p hyperion-game --features testing --bench tick -- tick` runs on a pod,
  its figures recorded with the pod's CPU model and load against 4 ms; `just ci` passes, its
  Clippy covering the bench under `--all-targets`. Cargo skips a target whose `required-features`
  are off without a word, so the server's dev-dependencies ask for the game's `testing` from this
  task on, as they do the sim's. _Built 2026-12-22._

### G03.T13 The placeholder `Simulation` goes

Size S. `crates/hyperion-sim/src/lib.rs:92-160` (`use std::time::Duration` and `Simulation`) and
its three tests (`:166-186`, `:198-206`); `the_generator_version_is_the_sims` (`:188-196`) stays
in `mod tests`. `rust-dev.md`'s example link (`:159`) names `Game::begin_tick`.

- Accept: `git grep -n "Simulation::" crates` finds nothing; `just ci` passes. No test is added;
  the sim's determinism tests stand (`rust-dev.md:183-184`). _Built 2026-12-15._

### G03.T14 Snapshots in memory and load identity

G05.T1's and T2's halves that need no file (note 20; L12.8).

#### G03.T14.a Snapshot and restore

Size S; after T9.a, beside T9.b. `game/saved.rs` (L11.2): `GameSnapshot`, `RestoreGameError`,
`Game::snapshot`, `Game::restore`.

- Tests: `saved.rs`: `a_restored_game_hashes_as_its_original`,
  `a_snapshot_restores_to_an_equal_snapshot`, `a_restored_game_plays_on_with_the_next_id_and_seq`,
  `an_owned_event_is_cancelled_after_a_restore`, `a_restore_stamps_every_row_with_its_tick`,
  `a_snapshot_inside_a_tick_panics`.
- Accept: `cargo test -p hyperion-game saved` passes, and on wasip1 by
  `just _wasip1 nextest run --target wasm32-wasip1 -p hyperion-game -E 'test(/saved/)'`; `just ci`
  passes. _Built 2026-12-22._

#### G03.T14.b Load identity

Size S; after T11 and T14.a. `testing::assert_load_identity`: run N ticks; apart, run k, snapshot,
restore with the scenario's schedule put back, and run N − k; the snapshots, every record after k
and the final hash agree, a difference naming the column by `World::column_hashes`.
`src/testing/load_identity.rs`, a `#[cfg(test)]` module over every `scenarios()` entry.

- Tests: `load_identity_holds_for_every_scenario` (k ∈ {1, 9, N/2, N − 1}, N = 640),
  `load_identity_names_the_column_that_differs` (a snapshot with one level changed).
- Accept: `cargo test -p hyperion-game load_identity` and `just _wasip1 nextest run --target
wasm32-wasip1 -p hyperion-game -E 'test(/load_identity/)'` pass; `just ci` passes. _Built
  2026-12-22._

## Verification

- Step 2's acceptance (spec:791-797): T11's two runs and golden replays, in `just ci` natively and
  on wasip1, on test components in place of its craft on Rails (Decision 11). Step 4's load identity
  at k ∈ {1, 9, N/2, N − 1}: T14.b's, both targets, in memory. Rate independence: T9.b's and T11's
  tests at 1× and 1,000×.
- `TagScope::Session` moves no golden: T1's `golden_diff.py` report; base's and the sim's goldens
  pass unchanged through T13.
- The budget: T12's pod figures, and the owner's one run of the same bench on the i7-8665U by hand
  (R1.10), whose ratio to the pod's then scales later pod figures.
- **The series is done:** every task but T8 has landed, 2026-12-22, `just ci` passes, and nothing
  under Provides is unbuilt but T8.
- The replay suite was run once by hand on AArch64 (an Apple M5, the test profile): its four tests
  pass, all nine goldens as blessed on x86-64. No CI step covers AArch64, and no release build was
  compared there.

## Generator and play versions

- **`GENERATOR_VERSION`:** unchanged. T1 adds a stream scope and T2.b moves two functions, neither
  moving output; T4 and T13 touch the sim without moving output.
- **`PLAY_VERSION`:** 1 from T2.a. Every G03 golden is created at 1 by the task that writes it, and
  the replay goldens come last (T11), after all the play code, so no G03 task bumps. From then a
  task that changes a replay's hashes, a command's effect or a snapshot's contents bumps it once
  and re-blesses the game's goldens by test name (README, Conventions); base's
  `rng/session_streams` is play's too (L3.5).
- **Reserved:** the tag `play.selftest`; `KindId` `0xF000` and above for test kinds, `TestUnit` and
  `TestPiece` the first two, with 1 up for play's; the event `Test`; the commands `SetRate` and
  `Test`; the rejections `NotPermitted`, `AtWindowEnd` and `NoSuchEntity`; the groups `core` and
  `test`; goldens `rng/tags` and `replay/<scenario>` under `crates/hyperion-game/tests/golden/`,
  and base's `rng/session_streams`.

## Risks and open points

- **Decision 6.** No task pays a cost for exact replay alone: ordered commands, the hash every K
  and the session key are the spec's own, and the game keeps no log (note 2).
- **Re-validated against the store as built** (2026-12-22, T6 on; the store with M1's design review
  taken). Every Consumes item is there under its name; Consumes now gives the forms a caller needs.
  The review's changes read here: an enum's `Canonical` is `canonical!`'s `enum` form (note 10);
  `World::sync` and `World::begin_tick` are banned in the game but at their callers in `game.rs`
  (note 1, T9.a); a reduction by relation joins the relation's column, and a join's term whose
  absence is a bug is an `Opt`, `expect`ed, since a join skips the row (note 18). A restored tick
  has no bound of its own, which is G05's to give ("Re-validate first" there).
- **The fixtures stay.** The test kinds and columns are always compiled, so a play world carries a
  few empty columns and a subhash each (R3.23); a later migration may remove them once play's own
  kinds prove the same things.
- **The bench.** Pod figures are provisional; a miss is a finding, not a failed task (R1.10).
- **T12 as built:** the bench's first two loads run at 1×: every 64th tick then ends at a point of G
  and is hashed, and `worst_tick` is the mean of those. On a pod (16 vCPU, AMD EPYC 7R13, load 0.9
  to 1.3), against 4 ms: `tick/design` 0.13 µs, `tick/churn` 43 µs, `worst_tick/design` 6.0 µs,
  `worst_tick/churn` 145 µs. Before the store's C1, the churn load's mean tick was 92%
  `World::sync`, three quarters of that closing the gaps the oldest rows leave in the columns and
  the relation's index. With the store's C2, and C1 with its fix (G02 Risks, L15.2), `tick/churn`
  took 32.28 µs and `worst_tick/churn` 132.7, on a pod of 32 vCPU, AMD EPYC 7R13 Processor, load 0.9
  to 4.8, and `tick/churn_1000x` 0.801 ms and `worst_tick/churn_1000x` 0.866 ms. Timed once in
  scratch at other rates, of which the bench now holds churn at 1,000× (L15.3): at 1,000×, a Coarse
  craft's cap (G08 note 9), 0.05 ms at design and 0.89 ms at churn; over the line, churn at 10,000×
  (8.4 ms) and 100,000× (85 ms) and design at 100,000× (5.1 ms), where the spec's own case steps
  nothing (G08.T7).
- **Brainstorm correction: "The store", The schedule** (spec:455-456). `fn(&mut World,
&TickContext)` cannot schedule an event or drop the rate without interior mutability, which the
  store forbids. Fix: `fn(&mut World, &mut TickContext<'_>)`.
- **Brainstorm correction: "Entities and the generator's IDs", Randomness** (spec:428). "Keyed by
  entity, tick and purpose" makes a handler's or a stepped system's draws move with the rate. Fix:
  keyed by entity, moment and purpose, the moment a command's `seq`, an event's `seq` or a
  lattice index (note 11).
- **Brainstorm correction: "The schedule and the tick", The tick** (spec:465-466). `dt` in "the
  log and the hash": the hash covers the state, and each `dt` is in its record, compared whole
  (note 10).
- **Brainstorm correction: "One tick, in order", step 4** (spec:502; R2.8). Structural changes
  apply at syncs from step 1 on, not as one batch in step 4 (note 3).
- **T2.a as built** (L1.1): the auditor lists six `clippy.toml` files and
  `NO_TARGET_FEATURE_CRATES` four; G02.T1.a adds the store's. The game's `clippy.toml` also bans
  base's relaxed-SIMD list and the other capacity readers (`Vec::spare_capacity_mut`, `VecDeque`'s,
  `BinaryHeap`'s and `String`'s `capacity`); `clippy_bans.rs`'s `GAME_BANS` holds it to them, and
  T6's bans join that list.
- **T3 as built:** play goldens are re-blessed by test name
  (`HYPERION_BLESS=1 cargo test -p hyperion-game <name>`), never a bare `just bless` (the lane
  rules), which "Play state", `check`'s hint and `golden_diff.py` say; `check` also refuses play
  golden text without a play line; `golden_diff.py` holds the generator's goldens to the
  generator's rules alone and makes play goldens moved under a generator bump alone a check.
  Base's `rng/session_streams` is play's: `golden_diff.py` holds it to the play rule under the
  generator header alone, with no play line (L3.5).
- **T4 as built:** the game's registry is the module `hyperion_game::tags` (`ALL`,
  `PLAY_SELFTEST`); the sim's `REGISTRIES` also orders its own `rng/tags` golden, and the game
  destructures it, so a registry added beneath the game must join its assertion. The Accept's
  re-bless ran by test name. A lattice index enters a `SessionKey`'s moment through
  `Lattice::moment`, its two's-complement bits (`i64::cast_unsigned`), index −1 being `u64::MAX`;
  a lattice-keyed tag names one level (L3.3).
- **T5 as built:** `tick` and `lattice` are private modules whose names the crate root
  re-exports (`hyperion_game::TimeRate`); `LatticeLevel::new(k)` returns
  `Result<_, BuildLatticeLevelError>`; `Lattice::points_in` gives the points' indices as a
  `RangeInclusive<i64>`, each time by `Lattice::point`; `TimeRate::tick_span` is not `const`.
- **G03.T13, as built (2026-12-15).** `rust-dev.md`'s example link names
  ``[`Game::begin_tick`]``, whose target arrives with T9.a; the rules file is prose, so no check
  reads the link.
- **T6 as built:** `fixtures` is a public module, and `world` a private one whose names the crate
  root re-exports (`hyperion_game::World`), so the bans name `hyperion_game::world::World`. A time
  hashes through `tick.rs`'s `time_words`, the one place that orders its seconds and nanoseconds.
  `TestColumns`' `Attach` is a blanket impl, so a kind joins it by the group's `for` list alone.
- **T7 as built:** the checks are `Command::validate`, one exhaustive match each for permission, the
  window's end and the entities named, so a later command answers all three. `Schedule` asks for
  its owner live; the entity its event names is looked for when the event runs. `CommandSeq`,
  `SourceId` and `EventTime` have `new` and `get`, and `Rejection` is an `Error`.
  `CommandLog::commands_at` gives the `Stamped`s by reference, and `push` panics for a record out of
  turn. `Stamper` alone has no `Canonical`: it is in no hash (note 2).
- **T9.a as built:** `game` is a private module, its names re-exported; `Game`'s fields are `tick`,
  `now`, `rate`, `session_seed`, `world`, `events` and `begun: Option<Begun>`, which is `Some` only
  between the two calls (T14.a's assertion). `Game::context` lends the world and a `TickContext`
  apart, and `Game::sync` is note 3's wrapper. `StartGameError::OutsideWindow { now }` is the one
  refusal, both ends of the window being inside it. An added piece takes its unit's slope and is
  stepped if the unit is.
- **T9.b as built:** `Game` gains `schedule`, code and no state, so in neither the hash nor a
  snapshot: a restored game takes `Schedule::standard()`, and a test's its own again
  (`with_schedule`, in `game.rs`). `Game::context` lends the world, the schedule and the
  `TickContext` apart. The walk ends once the rate is not the one it started at, which only a drop
  makes so, and `finish_tick` reads the cut from the two rates; the window's end outranks a drop at
  that same instant, since it is a drop to 0. A drop at the span's very last instant is a `RateDrop`
  too, its `dt` whole, so `cut` says what ended the tick and not that `dt` is short. A point at a
  tick's start is never stepped again (note 4). An empty schedule visits no point, so with no system
  `HeldAt` stays as spawned. A system's structural changes apply at its point's sync, after every
  system and before the point's events. `Schedule` has `standard` and `with_system(phase, system)`;
  the harness's is `testing::systems::drift_jitter_and_trip()`, whose `trip` acts only on a row
  whose slope is not 0 and then sets it to 0, so each row trips once, and a level that `jitter`
  alone carries past `TRIP_LEVEL` (1,000) drops nothing. A `Beat` of a dead unit, or of one spawned
  without beats, does nothing. An event scheduled for an owner already dead is no one's and runs;
  one for an owner never spawned panics at the next sync (L14.2). `World::despawned` and
  `World::spawned` are banned but in the wrapper (note 1).
- **T14.a as built:** `game::saved` is a crate-visible module, its two names re-exported by the crate
  root. A field added to `Game` takes a line in `Game::snapshot` and one in `Game::restore`, each a
  compile error until it is there. A caller saves `Stamper::next` beside the snapshot (note 2).
  `GameSnapshot`'s fields are private to `game/saved.rs`, so T14.b adds there what its changed
  snapshot needs; its `==` takes −0.0 for 0.0, so load identity compares the hash too.
- **T11 as built:** `Scenario`, the two assertions and what they compare by are in `testing/mod.rs`,
  the list in `testing/scenarios.rs`, which also gives `SCENARIO_TICKS` (640). A scenario stamps its
  commands as they are added, in tick order, so `Scenario::step` gives a restored game the numbers
  its original had. The assertions play two games side by side and name the first tick that differs
  and the parts that do: "record", "clock", a column's name, "events" or "state hash". A scenario
  added to the list also needs an arm in `replays.rs`'s `assert_plays_its_row`, which asks that it
  plays what it is for before its golden is compared or blessed. `testing::systems` gains
  `drifting()` and `drift_and_jitter()`. A scenario's spawns take IDs from 1 in the order they are
  made, a unit then its pieces, so its commands can name them. `Scenario::step` finds and clones its
  tick's commands inside the call, and a bench's load stays out of the list, which would give it a
  golden (T12). `one_instant` was added on the validation's finding that no other scenario tells
  seven wrong walks from the right one. The goldens were blessed on x86-64 and pass on wasip1.
- **T14.b as built:** `assert_load_identity` is in `testing/mod.rs`. It plays the restored game beside
  one that was never saved and compares them as T11's assertions do, at the tick it was saved at and
  after every later one, so the snapshots and the hashes agree at each and not at the end alone. A
  difference that neither a column nor the hash shows is named "snapshot", in T11's assertions too.
  A difference in the ID counter is named "ID counter". A save at tick 9 leaves a beat of `despawn`
  waiting whose owner dies in tick 10, so the restored queue's owners are asked for.
  `GameSnapshot::world_mut` is `#[cfg(test)]`, for the test that changes a level. A NaN in a column
  would read as a "snapshot" difference between equal games, since `==` takes it for unequal and the
  hash folds it; no component holds one.
