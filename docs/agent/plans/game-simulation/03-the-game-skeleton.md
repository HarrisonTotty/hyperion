# Plan G03: The game's skeleton, `hyperion-game`

- **Milestone:** none: the second half of step 2 of the brainstorm's
  [Suggested order of attack](../../brainstorming/game-simulation-ecs.md#suggested-order-of-attack),
  whose acceptance is this plan's Verification.
- **Depends on:** [G02](02-the-store.md)'s M1 (G02.T1.a to T7) for T6.b, T7 and T9 on, G02.T8
  (joins) before T9.b and G02.T10 (relations) before T10. T1 to T5, T6.a, T8 and T13 need nothing of
  G02 and land before it (L1.1, L10.5, L11.1); T2.a adds only the game's plumbing entries, and
  G02.T1.a adds the store's beside them.
- **Specification sections covered** (in
  [the specification](../../brainstorming/game-simulation-ecs.md), "spec" below): "Crates and
  boundaries", `hyperion-game`'s row, its determinism rules, lints and `serde`; "Entities and the
  generator's IDs", the kinds, "Generated objects stay generated" and "Randomness"; of "The store",
  the `World` declared, "The schedule" and `PartOf`; "The schedule and the tick" through "Rails
  between events", Rails alone of the tiers; "The inbox", commands, validation, generated data and
  the tick budget; `PLAY_VERSION` of "Saves and replays"; "The test harness", `hyperion-game`'s
  determinism, golden replays and bench; step 2; the gap "when a command takes effect after a cut
  tick". Every ruling of R1.1 to R7.4 and O1 that names G03 binds it.

## Goal

When this plan is done `hyperion-game` is a pure crate, versioned by `PLAY_VERSION` and checked
natively and on `wasm32-wasip1`, holding a session's world over G02's store: `Ship` and `Module`,
a craft on Rails as a linear segment with its `valid_until` event, `PartOf`, and play's one spawn
and one despawn path. `Game` runs the tick contract as two calls: logged, typed commands in
`(tick, seq)` order, validated and answered; then events at their exact times and the stepped
points of G through the schedule's two phases, with syncs at points of game time, a rate drop or
the clock window's end cutting the tick, and a state hash every 64 ticks. Session streams have a
scope, key and open path in base. Scenarios run twice equal and replay to golden hashes on both
targets, a tick bench records both loads for the owner's run, and `Simulation` is gone. No
gameplay system exists.

## Scope and non-goals

In scope: the README's "Scope by plan" list for G03, the plumbing it gives G03, and the homes of
the always-compiled test fixtures (R3.23).

Not here: the store (G02); the session host, seats, crew and placement (G04); saves (G05); views
(G06, R1.8); the wire (G07); Coarse, Fine, `set_motion` and other segments (G08); proper time
(G09); materialisation (G10); every gameplay system and policy (Decision 4).

## Provides

Sketches; every public type derives what `rust-dev.md` asks, every saved one serde, a saved `u64`
as 16 lowercase hex digits (R4.13).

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
// tick.rs, lattice.rs (T5; T6 adds the re-export and TimeRate's serde)
pub use hyperion_ecs::Tick;                   // T6
pub struct TimeRate(u32);   // 0 or 10ⁿ to 100,000; PAUSED, MAX, new, get, tick_span; serde (T6)
impl TryFrom<u32> for TimeRate { type Error = BuildTimeRateError; }
pub const TICK_SLOT: Span;                    // 15,625,000 ns
pub struct TickSpan(u64);                     // a tick's dt, whole ns; nanos(), span()
pub const GRID_G: Span;                       // 1 s
pub struct LatticeLevel(u8);                  // G = 0, MAX = 9; step() = 1 s ÷ 2^k
pub struct Lattice;   // index_at_or_before, point, next_after, points_in(level, after, through),
                      // moment (T11)
// kinds.rs, components.rs, relations.rs, world.rs, motion/{mod,segment}.rs (T6, T10)
pub enum Ship {}  pub enum Module {}          // KindId 1 and 2; 0xF000.. reserved for test kinds
world! { /* World, Commands, WorldSnapshot, Row, RowPatch; kinds { Ship = 1, Module = 2 }
             sets { craft: [Ship] } groups { core: Core } — Core attaches to no kind (R7.3) */ }
columns! { /* Core, its batch, snapshot, row and patch; { motion: Motion, held_at: HeldAt }
             relations { part_of: PartOf } */ }
pub struct ShipInit { pub motion: Motion }  pub struct ModuleInit { pub part_of: PartOf }
    // each holds only what its spawner chooses; kind-wide defaults come by Attach (O1)
pub struct HeldAt(pub UniverseTime);          // stepped at points of G; its state's time
pub struct PartOf(pub Id<Ship>);              // Relation, OnTargetDespawn::Cascade
pub use hyperion_sim::coords::Frame;
pub enum Motion { Rails(Segment) }            // G08 adds Coarse and Fine
pub enum Segment { Linear(LinearSegment) }    // G08 adds its kinds;
    // state_at, frame, start, valid_until
pub enum FramePosition { Galactic(GalacticPosition), System { system: SystemId,
    offset: SystemPosition }, Body { body: BodyId, offset: BodyPosition } }   // ShipPosition's
pub struct State { pub at: UniverseTime, pub position: FramePosition, pub velocity_m_s: [f64; 3] }
pub struct LinearSegment { start: State, valid_until: Option<UniverseTime> }   // Clone, PartialEq
// LinearSegment::new(start, valid_until) -> Result<_, BuildSegmentError> (finite, below c,
// valid_until after start, ≤ ClockWindow::END); state_at(t) -> State; renewed() -> Option<Self>;
// start() -> UniverseTime (the start state's `at`); start_state() -> &State (R5.1)
// command.rs, seat.rs (T7)
pub enum Command { SetRate { to: TimeRate, from: TimeRate }, Test(TestCommand) }   // growing
pub enum TestCommand { Schedule { after_ns: u64, event: TestEvent } }  // Server only; growing
pub struct CommandSeq(u64);  pub struct SeatId(u32);  pub struct SourceId(u32);  // SeatId: G04.T1
pub enum Origin { Seat(SeatId), External(SourceId), Server }                      // reshapes it
pub struct Stamped { pub tick: Tick, pub seq: CommandSeq, pub origin: Origin, pub command: Command }
pub struct Stamper { next: CommandSeq }       // new, resume_at, next, stamp(tick, origin, command)
pub enum CommandOutcome { Applied, Rejected(Rejection) }
pub enum Rejection { NotPermitted, AtWindowEnd, RateChanged { current: TimeRate } }  // growing
// log.rs (T7)
pub const HASH_INTERVAL: u64 = 64;
pub struct Applied { pub command: Stamped, pub outcome: CommandOutcome }
pub enum Cut { RateDrop, WindowEnd }
pub struct TickRecord { pub tick: Tick, pub start: UniverseTime, pub dt: TickSpan,
    pub rate: TimeRate, pub cut: Option<Cut>, pub applied: Vec<Applied>, pub events: u64,
    pub hash: Option<StateHash> }             // rate: the next tick's
pub struct CommandLog { records: Vec<TickRecord> }   // the caller's: push, records, commands_at
// event.rs (T7's types; T9.b the dispatch and TestEvent's handlers; T9.c SegmentEnd)
pub struct EventTime(UniverseTime);           // the queue's key: Ord, Copy, Canonical, serde
pub enum GameEvent { SegmentEnd(EntityId), Test(TestEvent) }      // growing; owned by its subject
pub enum TestEvent { Spawn, DropRate(TimeRate), ReadSystem(SystemId) }   // growing
// generated.rs (T8): GeneratedData::system(&self, SystemId) -> Result<SystemRecord,
// ResolveSystemError>; DirectGeneration<'g>::new(&'g Galaxy), the sim uncached
// game.rs, schedule.rs (T9.a, T9.b)
pub struct GameStart { pub session_seed: Seed, pub now: UniverseTime, pub rate: TimeRate }
pub struct SessionState {}                    // Game's other saved state; serde, Canonical (R4.14)
impl Game { pub fn new(start: GameStart) -> Result<Self, StartGameError>;  // and getters
    // tick, now, rate, session_seed, world, events (the queue), session and state_hash
    pub fn begin_tick(&mut self, commands: Vec<Stamped>, generated: &dyn GeneratedData)
        -> &[Applied];                                                    // step 1
    pub fn finish_tick(&mut self, generated: &dyn GeneratedData) -> TickRecord; } // steps 3, 4
impl TickContext<'_> {   // and tick(), now(), generated(), session(), session_mut()
    pub fn schedule(&mut self, at: UniverseTime, owner: Option<EntityId>, event: GameEvent)
        -> EventHandle<EventTime>;            // panics for an `at` before now; cancel(handle)
    pub fn drop_rate(&mut self, to: TimeRate);
    pub fn stream(&self, tag: DomainTag, entity: Option<EntityId>, moment: u64) -> Stream; }
pub type SystemFn = fn(&mut World, &mut TickContext<'_>);
pub enum Phase { Systems, Thresholds }
impl Schedule { pub fn standard() -> Self; pub fn with_system(self, Phase, SystemFn) -> Self; }
// spawn.rs (T9.b; T9.c adds SegmentEnd): play's only callers of Commands::spawn and despawn
pub fn spawn_ship(commands: &mut Commands, ctx: &mut TickContext<'_>, init: ShipInit) -> Id<Ship>;
pub fn spawn_module(commands: &mut Commands, ctx: &mut TickContext<'_>, init: ModuleInit)
    -> Id<Module>;                            // T10
pub fn despawn(commands: &mut Commands, id: EntityId);   // play's one Commands::despawn caller
// serde_forms.rs (T6): the sim's types' forms, and map_as_pairs for a saved map whose key is
// not a JSON string: [key, value] pairs in key order, a key out of order or repeated refused (R6.3)
// testing/{mod,scenarios}.rs, `#[cfg(any(test, feature = "testing"))]` (T9.b declares it; T11)
impl Game { pub fn with_schedule(self, schedule: Schedule) -> Self;
    pub fn begin_tick_with(&mut self, commands: Vec<Stamped>, generated: &dyn GeneratedData,
        edit: &dyn Fn(&mut World, &mut TickContext<'_>)) -> &[Applied]; }  // before step 1's sync
impl Scenario { pub fn new(start: GameStart) -> Self;  // with_schedule, command(tick, Origin,
    // Command) and edit(tick, impl Fn(&mut World, &mut TickContext<'_>)) build it
    pub fn schedule(&self) -> Schedule; pub fn start(&self) -> Game; pub fn run(&self, ticks: u64)
        -> (Game, CommandLog); pub fn step(&self, game: &mut Game) -> TickRecord; } // restored too
pub fn assert_runs_agree(scenario: &Scenario, ticks: u64);
pub struct NoGeneration;                      // a GeneratedData that panics naming the read
pub fn scenarios() -> Vec<(&'static str, Scenario)>;  // the one list (R4.12); each plan adds
```

## Consumes

- **G02, as drafted:** `Tick`, `EntityId`, `Id<K>`, `Kind`, `KindId`, `Entities`, `Column`,
  `Mut`, `join2` to `join4`; `Commands::spawn` and `despawn`, the group accessors
  (`commands.core()`), `Init`, `Attach<K>`, `columns!` (with `=> keep` and `scratch { }`),
  `world!` (with `sets { }`), `canonical!`, `Scratch`; `World::begin_tick`, `sync`, `despawned`,
  `spawned`; `Column::take_despawned`; `Relation`, `OnTargetDespawn::Cascade`,
  `RelationColumn::sources_of`; `EventQueue` (`schedule`, `cancel`, `cancel_owned`, `next_time`,
  `pop_due`), `EventSeq`, `DueEvent`; `Canonical`, `Canonicaliser`, `StateHash`; under `serde`,
  `EventHandle<K>` and `EventQueueSnapshot<K, E>` serde bounded on `K` and `E`,
  `impl<K: Canonical> Canonical for EventHandle<K>` and `StateHash` serde (R2.2, R4.13).
- **On `main`:** base's `Stream`, `DomainTag`, `domain_tags!`,
  `assert_registries_disjoint`, `RawEventKey`'s two steps (`rng/raw_event.rs:15-46`); the sim's
  `UniverseTime`, `Span`, `ClockWindow`, `Frame` and positions (`coords/frames.rs:49-57`),
  `SystemId`, `BodyId`, `Galaxy`, `galaxy::placement::resolve`; `GoldenWriter`, `golden!`;
  `hyperion_surface::num::{min, max}` (`num.rs:19-48`); the server's `TimeRate`
  (`crates/hyperion-server/src/scene/clock.rs:27-81`).

## Design notes

1. **The crate.** It depends on `hyperion-ecs` (with `serde`, R2.2), `hyperion-sim`,
   `hyperion-base` and `serde`, each added by the first task using it (`unused_dependencies`,
   `Cargo.toml:88-89`); not on `hyperion-surface`, whose registry the sim's `REGISTRIES` brings
   (spec:424-427). Its `clippy.toml` holds base's bans, float bits with no exception (floats are
   hashed through `Canonicaliser::f64` alone, G02 note 16), and bans `f64::min` and `f64::max`
   (`hyperion_base::math`'s are exact at a signed zero, R4.29); `alloc::vec::Vec::capacity` from
   T2.a, since capacity is not state and a reloaded `Scratch` starts at another;
   `Column::buffer_bytes`, `World::buffer_bytes`, `Column::changed_since`, `removed_since` and
   `untouched_since` (capacity again; only `Views::rebuild` reads stamps, R2.4), each from the
   first task after the store has it (R4.28); `Commands::spawn` and `despawn` outside `spawn.rs`
   (R3.34). Each ban is checked once on a pod by a deliberate call.
2. **The game keeps no log.** `begin_tick` returns the outcomes and `finish_tick` the record, kept
   by the caller (G04's thread, G05's `ReplayBatch`, the harness's `CommandLog`): a game holding
   them would grow 64 records a second for ever. The `seq` counter is the `Stamper`'s, owned by the
   session thread, since a hashed counter raised on receipt would make a hash depend on what arrived
   during a tick; G05 saves its next value in `SessionMarks` and G04 resumes it (R3.32).
3. **The contract** (spec:485-502). Between ticks the state is the last finished tick `n` (0 at the
   start), `now`, the rate, the session seed, the world, the queue and `SessionState`, the one home
   of `Game`'s other saved state, which G04, G09 and G10 fill and the context lends (R4.14).
   `begin_tick` (step 1) calls `World::begin_tick(n + 1)` (the stamping tick; the removal logs
   cleared, R2.3), applies each command, stamped for `n + 1` in increasing `seq` (else a panic),
   validated, applied or rejected, then syncs; the span `(now, now + rate.tick_span()]` is fixed
   after the commands, so a rate command never cuts its tick (spec:471-474). `finish_tick` (steps 3
   and 4) walks the span (note 4), syncs and returns the record, hashed at a multiple of
   `HASH_INTERVAL`. Between the calls the state is whole, for G04's presentation step; the view
   rebuild is a third call (R1.8). Syncs come after step 1, each handler, each stepped point and in
   step 4 (R2.8), through one wrapper in `game.rs`: `World::sync`; `cancel_owned` over
   `despawned()` (R2.7); then the after-sync calls, over `spawned()` and the `keep` columns'
   `take_despawned()`: G10's content step, then G09's `after_sync(world, ctx, despawned)`, taking
   G10's despawned pairs as its argument (R7.4); none in G03.
   Nothing inside the two calls reads a stamp, a summary or a removal log (R2.4).
4. **The walk.** Instants in time order: the due events' times and the stepped points in the span,
   and `now` for an event scheduled at it in step 1. At an instant `t`: if `t` is a point of G and
   something is stepped (note 5), the `Systems` phase, then `Thresholds`, then every `HeldAt` set
   to `t`, then a sync; then each event due at or before `t` in `(time, seq)` order, a sync after
   each handler, those scheduled at `t` included. Steps come first, so a handler at `t` sees the
   state held there. A drop ends the tick once its instant is finished, the next span `(t, …]`
   excluding `t`. Splitting a step at an event is G08's (spec:481-482).
5. **What is stepped.** `HeldAt(t)` marks an entity stepped at points of G and holds its stepped
   state's time. The walk visits points of G only while `HeldAt` has a row and the schedule a
   system, else it goes from event to event (spec:533). A spawner that steps its entity inserts
   `HeldAt(ctx.now())` through `commands.core().held_at`, so its first step is `p − t`
   (spec:437-438): a system reads `p − held` per entity, never G. No level registry: G08 extends
   this walk in G08.T2.a (Fine) and T8.a (Coarse), and G10's band is an event (R4.22, R3.28).
6. **Rate drops and the window's end.** `drop_rate(to)` lowers the rate to the lesser of the two,
   from the instant it cuts. The clock window's end, which the server enforces
   (single-player-experience.md:139-141), is a drop to `PAUSED` at `ClockWindow::END`
   (`time.rs:46-57`): a span past it ends there, cut `WindowEnd`, and `SetRate` is then rejected
   `AtWindowEnd`.
7. **When a command takes effect after a cut tick** (spec:724). At the next tick's step 1, whose
   `now` is the cut instant `t_c`, at the rate the drop left, before any event or point after
   `t_c`, and validated against the state there. A cut tick still ends a real-time slot, so a
   command received during it is stamped for the next tick (G04's pacing). No command moves to
   the uncut end, waits a tick or applies retroactively, and a promotion by command takes its state
   at `t_c` (G08 note 5). A raise sent before the crew saw the drop is refused (note 8, R3.7).
8. **The rate and its command.** `TimeRate` moves from the server, with `TryFrom<u32>` (G07), and
   the scene keeps its name by re-export (`scene/mod.rs:27`). `dt` is rate × 15,625,000 ns, whole
   at every rate and at most 1.5625 × 10¹² ns. `SetRate { to, from }`'s checks run in this order
   (R3.7): authority, `Server` and any seat now, `External` never (`NotPermitted`; G04 adds the
   Captain or single player and pause in single-player only, spec:467-469); the window's end
   (`AtWindowEnd`); staleness, `RateChanged { current }` when `from` is not the rate and `to` is
   above it, so a stale lowering applies and the current rate is a no-op; G08's ceiling. `SeatId`
   and `Origin::Seat` are provisional, reshaped by G04.T1.
9. **The lattice.** Levels of 1 s ÷ 2ᵏ from the epoch, k ≤ 9, the finest step whole in
   nanoseconds (2⁹ divides 10⁹, 2¹⁰ does not), so Fine's 15.625 ms ÷ 2ᵐ is level 6 + m, m ≤ 3
   (G08 note 3). A point's index is the floor of `(t − epoch) ÷ step`, an `i64` (at most
   1.6 × 10¹³ inside the window at k = 9). At 100,000× a tick holds 1,562 or 1,563 points of G.
10. **The hash.** `HASH_INTERVAL` = 64, a real second at 64 Hz: fine enough to place a divergence,
    with G02's four-lane hash over some 4 MB paid once in 64 ticks. It walks the envelope's play
    fields (tick, `now`, rate, session seed), then `World`, the queue and `SessionState`, each
    through `Canonical` (R3.32, R4.14). The queue's key is `EventTime`, a newtype over
    `UniverseTime` hashed as seconds then nanoseconds and serialised in G05's time form, so the
    queue, its snapshot and every saved `EventHandle<EventTime>` take the store's derives (R3.31,
    R4.13). Each tick's `dt`, cut and outcomes are in its record, compared whole by the harness and
    G05's check: by rate independence (spec:483) the state at a hash point does not depend on how
    ticks cut time, so a hashed `dt` would add nothing.
11. **Session streams** (spec:424-427; R4.30). Base gains `SessionKey { entity, moment }`, entity 0
    for the session, and `Stream::open_session`, deriving in two steps as `RawEventKey` does: one
    block, key `(seed, tag)` and counter `(entity, moment)`, keys a stream counting `(0, block)`;
    the block function is a bijection on the counter, so no two keys share a stream. `ObjectKey` is
    untouched and no golden moves. The seed is `GameStart::session_seed`. Each tag states its moment
    in the registry: a command's `seq`, a handler's `EventSeq`, or a lattice index at a named level;
    never the tick in a handler or a stepped system, since tick boundaries move with the rate.
12. **The world.** Kinds `Ship = 1` and `Module = 2`, numbers saved for ever (G02 note 3), and
    `0xF000` up reserved for test kinds (R3.23); one group, `Core`: `Motion`, `HeldAt` and
    `PartOf`, `Cascade` (spec:457-458), whose sources are modules. A kind's starting components
    come from the groups attached to it on their `world!` lines (`Attach<K>`, O1), never from an
    `Init` or the spawn path: `ShipInit` holds only the spawner's `Motion`. `world!` declares the
    kind set `sets { craft: [Ship] }`, so G08's and G09's groups reach every craft `for craft` and
    G10 adds its test courier to the set alone (R7.3). `Core` attaches to no kind. `ControlledBy` is
    G04's. `Frame` is the sim's, re-exported. Each component type is the game's, giving
    `Canonical` and serde (orphan rules, G02 note 14), its size pinned by a `const` assertion; the
    sim's types in it go through `serde_forms.rs` (a time as `{seconds, nanos}`, IDs as 16 hex
    digits, positions as metres, the galactic cell as integers), which G05 pins (R2.2), and a
    saved map whose key is not a JSON string through its `map_as_pairs` (R6.3).
13. **The craft on Rails and the two paths** (R3.34). `FramePosition` mirrors the stand-in's
    `ShipPosition` (`scene/ship.rs:19-36`), velocity in m/s along the galactic axes, so G04 reads
    a session's ship as the scene reads the stand-in. `state_at(t)` is the start's position plus
    `v × (t − at)` in `Span::as_seconds_f64` seconds, x, y, z in order. `spawn_ship` takes the ID
    from `Commands::spawn` and, for a segment with a `valid_until`, schedules `SegmentEnd(id)`
    owned by it, whose handler renews the line for the same span from its exact state there; so a
    despawn cancels it, it lands at its exact time at every rate, and G06 sees the change. The
    spawn path inserts nothing a kind starts with, which `Attach` does (note 12), and takes
    `&mut Commands`, so a system over its groups can spawn; `despawn(commands, id)` queues, its
    reactions running in the sync wrapper (note 3), a despawned value a plan keeps reaching it
    through a `keep` column, cascades included. G08.T2.a routes the paths' `Motion` writes through
    `set_motion`, and G10 extends the `SegmentEnd` handler for content movers (R6.5).
14. **Generated data.** One read now, `system(id)`, `placement::resolve`'s answer; G04 and G08 add
    their own. It comes per call as `&dyn GeneratedData`, carried by the context since a `SystemFn`
    cannot be generic, and the game holds none. From G09.T2 `DirectGeneration` takes a galaxy with
    its full potential grid and the scenarios move onto G09's `FixedField` (R4.16).
15. **Goldens with both versions.** `play_header` writes `# generator_version = <g>` and
    `# play_version = <p>`; `check` compares both, naming `PLAY_VERSION` for the second.
    `golden_diff.py` strips the play line (`split_header`, `golden_diff.py:102-112`), reads
    `PlayVersion::new(n)` from `crates/hyperion-game/src/version.rs`, requires both current
    versions on every golden under `crates/hyperion-game/tests/golden/`, makes a moved play golden
    with neither bump a problem, and a play rise of more than one, or with nothing moved, a check.
16. **Test fixtures and the harness** (R3.23, R3.37, R4.11, R4.12). No kind, group, column,
    relation, field or variant of a saved, hashed or logged type is behind `cfg` or a feature: test
    fixtures are always compiled, inert in play and `Server`-only, at `Command::Test`,
    `GameEvent::Test` and the test kinds' numbers. The `testing` feature gates harness code alone,
    none of it using the testkit (a dev-dependency): `Scenario`, `assert_runs_agree`,
    `NoGeneration`, `scenarios()` (the one list, which each plan extends and which feeds two runs,
    the replay goldens and G05's load identity), `Game::with_schedule` and `begin_tick_with`, whose
    edit runs before step 1's sync as a `Server` command's would, so G06's rebuild sees it. Every
    game suite is a `#[cfg(test)]` module under `src/`, run by `cargo test -p hyperion-game` and
    the wasip1 run (`-p` crates, no features); each plan's scenario suite sits beside
    `src/testing/replays.rs`. No doc text or doctest links to or uses a `testing` item, since
    the wasip1 doctest run builds the game without the feature. The server dev-depends on the
    game with `testing`, as on the sim's (`crates/hyperion-server/Cargo.toml:35`).
17. **The bench** (spec:664-665). G01's loads (G01 note 2) in the game's kinds: design, 10 ships
    of 50 modules; churn, 17 times that, Rails craft standing for rounds (1,000 spawned every 64
    ticks, each despawned 32 ticks later) and the lowest-ID module replaced each tick, through the
    two paths. Every module is `HeldAt` under one empty system at G, so every point is visited;
    later plans add their groups (G06's `view_`, G08's, G09's, G10's). Each load's mean tick over
    640 ticks and its worst (a point of G and a hash) are recorded with the pod's CPU model and
    load, against 4 ms (R1.10).
18. **Systems take the groups they touch** (R4.10): `fn heat(ship: &mut ShipSystems, core: &Core,
commands: &mut Commands, cx: &mut TickContext<'_>)`, scheduled by a non-capturing closure,
    `|w, cx| heat(&mut w.ship, &w.core, &mut w.commands, cx)`, that coerces to `SystemFn`, in the
    spec's order (spec:496-499). A system's temporaries live in its group's `scratch { }` section
    (`ship.flows.cleared()`, a `Scratch<HeatFlow>`), cleared at each use, so nothing persists
    between runs (O1); never a `static` or a value kept elsewhere.

## Tasks

Each obeys `.claude/rules/rust-dev.md` and the sim-determinism skill; T13 may land at any point.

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

### G03.T6 The world, the ship and its motion

Two parts (L11.1): the motion and the saved forms, which name no store type, then the world.

#### G03.T6.a The motion and the saved forms

Size M; needs nothing of G02. `motion/{mod,segment}.rs`: `State`, `FramePosition`, `LinearSegment`,
`Segment::Linear`, `Motion::Rails`, `Frame`'s re-export (with `Segment::start`,
`LinearSegment::{start, start_state}`, R5.1) and the pinned sizes; `serde_forms.rs`; `TimeRate`'s
serde; the dependency `serde`, and `serde_json` as a dev-dependency for the forms' tests (notes 12,
13).

- Tests: `segment.rs`: `state_at_its_start_is_the_start`, `start_is_the_start_state_s_time`,
  `the_line_holds_in_each_frame`, `renewed_continues_from_its_exact_end`,
  `a_valid_until_past_the_window_is_refused`, `linear_states_are_pinned` (golden `motion/linear`).
  `serde_forms.rs`: `map_as_pairs_round_trips_in_key_order`,
  `map_as_pairs_refuses_a_key_out_of_order_or_repeated`.
- Accept: `cargo test -p hyperion-game motion` and `cargo test -p hyperion-game serde_forms` pass,
  natively and on wasip1; `just ci` passes.

#### G03.T6.b The world and the ship

Size M; after G02's M1. `kinds.rs`, `components.rs` (`Core` without `part_of`), `world.rs`
(`world!`); every `Canonical` impl, T6.a's types' included (notes 12, 13); `tick.rs`'s
`pub use hyperion_ecs::Tick`; the dependency `hyperion-ecs` (`serde`); `clippy.toml` bans
`buffer_bytes` and each stamp reader the store has by then (note 1). Re-validates G02's names as
built first.

- Tests: `world.rs`: `a_spawned_ship_holds_its_motion_from_the_next_sync`,
  `a_ship_hashes_by_its_motion`.
- Accept: `cargo test -p hyperion-game world` passes;
  `cargo clippy -p hyperion-game --all-targets -- -D warnings` passes, and fails on a scratch call
  of each banned method (dropped); `just ci` passes.

### G03.T7 Commands, origins and the log's records

Size S. `command.rs` (`TestCommand` included), `seat.rs` (`SeatId`), `log.rs`, and `event.rs`
with its types alone: `EventTime` (note 10), `TestEvent` and `GameEvent { Test(TestEvent) }`;
validation as a pure function of the command, its origin and the game's rate and time, in note 8's
order; serde and `Canonical` on every type, `CommandSeq` and `TickSpan` as 16 hex digits.

- Tests: `command.rs`: `the_stamper_counts_every_command`, `an_external_source_may_not_set_rate`,
  `a_stale_raise_is_rejected_naming_the_rate`, `a_stale_lowering_applies`,
  `the_current_rate_applies_as_a_no_op`, `no_rate_is_set_at_the_window_s_end`,
  `the_checks_run_in_the_ruled_order`, `a_test_command_is_the_server_s_alone`. `log.rs`:
  `commands_at_keeps_seq_order`, `a_record_hashes_its_dt_cut_and_outcomes`.
- Accept: `cargo test -p hyperion-game command` and `cargo test -p hyperion-game log` pass;
  `just ci` passes.

### G03.T8 Generated data

Size S. `generated.rs`: `GeneratedData`, `DirectGeneration` (note 14). Tests:
`direct_generation_answers_as_resolve` (one `Galaxy::new`, two IDs). Accept:
`cargo test -p hyperion-game generated` passes; `just ci` passes.

### G03.T9 The tick contract

#### G03.T9.a The game, step 1 and step 4

Size M. `game.rs`: `GameStart`, `SessionState`, `Game::new`, `begin_tick`, `finish_tick` without
events or points (the span, the window's end, the record, the hash), the syncs of step 1 and step 4
with their owned events cancelled, `state_hash`; `TickContext` (notes 3, 6, 10).

- Tests: `game.rs`: `a_rate_command_applies_at_its_tick_s_start`, `dt_is_the_rate_s_span`,
  `outcomes_return_in_seq_order`, `a_command_for_another_tick_panics`,
  `the_hash_comes_every_64_ticks`, `the_window_s_end_cuts_the_tick_and_pauses`,
  `begin_tick_sets_the_world_s_tick` (a second `World::begin_tick` at the game's tick panics,
  G02 note 20), `a_start_outside_the_window_is_refused`.
- Accept: `cargo test -p hyperion-game game` passes; `just ci` passes.

#### G03.T9.b The walk, events and the schedule

Size L, a day; after G02.T8. `event.rs`: `TestEvent`'s handlers and the dispatch; `schedule.rs`
(`Schedule`, `Phase`, `SystemFn`); `spawn.rs`'s `spawn_ship` and `despawn`; the walk in
`game/walk.rs` (L11.2) with its syncs through note 3's wrapper, `HeldAt`'s stepping and `drop_rate`;
`TickContext::{schedule, cancel, stream, generated, session}`; `[features] testing = []` and
`Game::{with_schedule, begin_tick_with}` (notes 4 to 7, 10, 11, 13, 16).

- Tests: `game.rs` (test events scheduled by `TestCommand::Schedule`):
  `events_run_in_time_and_seq_order_at_their_exact_times`, `a_point_s_steps_run_before_its_events`,
  `points_are_visited_only_while_something_is_stepped`,
  `a_spawn_in_a_handler_is_seen_by_the_next_event_at_its_instant`,
  `a_drop_ends_the_tick_after_its_instant`, `the_next_tick_starts_at_the_cut_at_the_new_rate`,
  `a_command_after_a_cut_applies_at_the_cut`, `scheduling_before_now_panics`,
  `a_spawn_s_first_step_is_from_its_spawn_time`, `a_despawn_cancels_the_events_it_owns`.
- Accept: `cargo test -p hyperion-game game` passes; `just ci` passes.

#### G03.T9.c The craft on Rails and the two paths

Size S. `GameEvent::SegmentEnd`; `spawn_ship` schedules it, and its handler renews the segment
(note 13); `clippy.toml` bans `Commands::spawn` and `despawn` outside `spawn.rs` where Clippy can
name them, the "Play state" rule covering the rest (note 1); T6's world test moves onto
`spawn_ship`.

- Tests: `motion/mod.rs`: `a_craft_s_segment_renews_at_its_valid_until`,
  `a_segment_end_lands_at_its_time_at_1x_and_1000x`, `a_craft_without_valid_until_owns_no_event`,
  `a_despawned_craft_s_segment_end_is_cancelled`.
- Accept: `cargo test -p hyperion-game motion` passes; Clippy fails on a scratch
  `Commands::spawn` outside `spawn.rs` (dropped); `just ci` passes.

### G03.T10 Modules and `PartOf`

Size S; after G02.T10. The `Module` kind, `ModuleInit`, `spawn_module`, `PartOf` as `Core`'s
relation (note 12).

- Tests: `relations.rs`: `a_ship_s_despawn_takes_its_modules`,
  `a_cascade_cancels_every_despawned_entity_s_events`, `modules_are_sources_in_id_order`.
- Accept: `cargo test -p hyperion-game relations` passes; `just ci` passes.

### G03.T11 Scenarios, two runs and the golden replays

Size M. `src/testing/{mod,scenarios}.rs` fill the `testing` feature (note 16): `Scenario`,
`assert_runs_agree`, `NoGeneration`, `scenarios()` (coast, rates, cut, window end, mid-tick spawn,
despawn); `src/testing/replays.rs`, a `#[cfg(test)]` module holding `replay_golden` and the
goldens under `crates/hyperion-game/tests/golden/replay/`; `crates/hyperion-server/Cargo.toml`'s
dev-dependency `hyperion-game = { workspace = true, features = ["testing"] }`.

- Tests: `replays.rs`: `two_runs_agree_for_every_scenario` (640 ticks each),
  `replay_hashes_are_pinned_for_every_scenario` (one golden a scenario, a line a K: the state hash
  and a digest of the window's records), `stepping_is_the_same_at_1x_and_1000x` (a craft spawned
  at 15.625 s and one by `TestEvent::Spawn` at 100.3 s, stepped by a test system at G that drifts
  its line by a draw keyed by `Lattice::moment` of its lattice index; world, queue and session
  hashes equal at 1,000 s), `a_handler_reads_the_generator_through_the_context`.
- Accept: `cargo test -p hyperion-game replay` and `just _wasip1 nextest run --target
wasm32-wasip1 -p hyperion-game -E 'test(/replay/)'` pass; `just ci` passes.

### G03.T12 The tick bench

Size S. `crates/hyperion-game/benches/tick.rs`; `Cargo.toml`: `[lib] bench = false`, `criterion`
a dev-dependency, `[[bench]] name = "tick"`, `harness = false`, `required-features =
["testing"]`; groups `tick/{design,churn}` and `worst_tick/{design,churn}` (note 17); the figures
in this plan's Risks as built, and the ask in the README's "Awaiting the owner".

- Accept: `cargo bench -p hyperion-game --features testing --bench tick -- tick` runs on a pod,
  its figures recorded with the pod's CPU model and load against 4 ms; `just ci` passes, its
  Clippy covering the bench under `--all-targets`.

### G03.T13 The placeholder `Simulation` goes

Size S. `crates/hyperion-sim/src/lib.rs:92-160` (`use std::time::Duration` and `Simulation`) and
its three tests (`:166-186`, `:198-206`); `the_generator_version_is_the_sims` (`:188-196`) stays
in `mod tests`. `rust-dev.md`'s example link (`:159`) names `Game::begin_tick`.

- Accept: `git grep -n "Simulation::" crates` finds nothing; `just ci` passes. No test is added;
  the sim's determinism tests stand (`rust-dev.md:183-184`). _Built 2026-12-15._

## Verification

- Step 2's acceptance (spec:743-749): T11's two runs and golden replays, in `just ci` natively and
  on wasip1. Rate independence: T9.c's and T11's tests at 1× and 1,000×.
- `TagScope::Session` moves no golden: T1's `golden_diff.py` report; base's and the sim's goldens
  pass unchanged through T13.
- The budget: T12's pod figures, and the owner's one run of the same bench on the i7-8665U by hand
  (R1.10), whose ratio to the pod's then scales later pod figures.

## Generator and play versions

- **`GENERATOR_VERSION`:** unchanged. T1 adds a stream scope and T2.b moves two functions, neither
  moving output; T4 and T13 touch the sim without moving output.
- **`PLAY_VERSION`:** 1 from T2.a. Every G03 golden is created at 1 by the task that writes it, and
  the replay goldens come last (T11), after all the play code, so no G03 task bumps. From then a
  task that changes a replay's hashes, a command's effect or a snapshot's contents bumps it once
  and re-blesses with `just bless` (README, Conventions); base's `rng/session_streams` is play's
  too (L3.5).
- **Reserved:** the tag `play.selftest`; kinds `Ship = 1` and `Module = 2`, and `KindId` `0xF000`
  and above for test kinds; the events `SegmentEnd` and `Test`; the commands `SetRate` and `Test`;
  the rejections `NotPermitted`, `AtWindowEnd` and `RateChanged`; the group `Core`; goldens
  `rng/tags`, `motion/linear` and `replay/<scenario>` under `crates/hyperion-game/tests/golden/`,
  and base's `rng/session_streams`.

## Risks and open points

- **Decision 6.** No task pays a cost for exact replay alone: ordered commands, the hash every K
  and the session key are the spec's own, and the game keeps no log (note 2).
- **Provisional.** G02's names as drafted, which T6 re-validates as built; note 12's serde forms,
  first pinned by G05's wire-form test; note 8's rule for seats and `SeatId`'s shape, to G04.T1.
- **Clippy and generated methods.** Whether `disallowed-methods` can name `Commands::spawn`, a
  method `world!` writes in this crate, is checked by T9.c's scratch call; where it cannot, the
  auditor's "Play state" rule is the check (R3.34).
- **The bench.** Pod figures are provisional; a miss is a finding, not a failed task (R1.10).
- **Brainstorm correction: "The store", The schedule** (spec:454-455). `fn(&mut World,
&TickContext)` cannot schedule an event or drop the rate without interior mutability, which the
  store forbids. Fix: `fn(&mut World, &mut TickContext<'_>)`, spawns through the spawn path.
- **Brainstorm correction: "Entities and the generator's IDs", Randomness** (spec:427). "Keyed by
  entity, tick and purpose" makes a handler's or a stepped system's draws move with the rate. Fix:
  keyed by entity, moment and purpose, the moment a command's `seq`, an event's `seq` or a
  lattice index (note 11).
- **Brainstorm correction: "The schedule and the tick", The tick** (spec:465-466). `dt` in "the
  log and the hash": the hash covers the state, and each `dt` is in its record, compared whole
  (note 10).
- **Brainstorm correction: "One tick, in order", step 4** (spec:501; R2.8). Structural changes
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
