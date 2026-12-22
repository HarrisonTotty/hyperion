# Plan G04: The session host

- **Status:** a later series, the server's (Decision 11, 2026-12-22; L12.11). The plan is kept as
  written and no task of it starts until that series opens. What it says of G02 and G03 is of before
  that decision: [Re-validate first](#re-validate-first), at the end, lists what changed.
- **Milestone:** none: step 3 of the specification's
  [Suggested order of attack](../../brainstorming/game-simulation-ecs.md#suggested-order-of-attack).
- **Depends on:** [G03](03-the-game-skeleton.md) as built (`Game`, the tick contract, commands and
  the records, `SessionState`, `GeneratedData`, the ship on Rails, `testing::scenarios()`), and
  through it [G02](02-the-store.md)'s first milestone. G05, G06 and G07 build on it.
- **Specification sections covered** (in
  [the specification](../../brainstorming/game-simulation-ecs.md)): "The server's side", whole;
  "The inbox" but the tick budget's fork-join (the three classes, commands stamped and logged,
  sources outside the sim, generated data and readiness, the presentation step); of "The schedule
  and the tick", the rate's authority and "Overload"; of "Replication out", the `Clock` and `Ship`
  seams; the rows of "What the sessions plan was asked for" placed at step 3; of "The test
  harness", the server's session test; step 3 of "Suggested order of attack"; Decision 4's generic
  path for commands from outside the sim; the rulings each note cites.

## Goal

When this plan is done every open universe runs one session on a thread of its own, probed for
flush-to-zero at its start and before anything it computed leaves it. A tokio task releases its
ticks at 64 Hz from the wall clock, never skips one, slows under overload and publishes the
effective rate. Commands, presentation input and control share one bounded inbox; each command is
stamped on receipt, logged, answered with its stamp at once and its outcome at its tick. Clients
connect, disconnect, take seats and control and set the rate under the specification's authority;
content's readiness, outside sources and their timeouts are logged commands too. The presentation
step runs between the game's two calls. The scene topic reads the session through `Clock` and
`Ship`, `place_ship` replaces `scene_ship` and the stand-ins, and shutdown stops each session
before the CPU pool. The scene topic's tests pass on the session, and the session test runs under
`tokio::time::pause`.

## Scope and non-goals

In scope: everything under Goal, the session's start state, the single-player pool cap's counting,
and the protocol and client changes `place_ship` and the clock's tick and effective rate need.

Not here:

- **Saves and replays** (G05): `session.json`, `replay/`, snapshots, `Control::Save`, the final
  snapshot, the reopen and its departures (R3.33). This plan leaves the thread's hooks for them.
- **Views** (G06): the rebuild joins the call after `finish_tick` that this plan builds, and
  `CraftSource`, `SceneKnowledge` and `SceneCraftDto` stay R03's until then.
- **The session's wire** (G07): joining, `StationDto`, `command`, the input stream, `ClientRoleDto`.
- **The main screen's camera** (R07.T23–T24, R1.7): its arbitration and grants are presentation
  state, through `present` and the step's outcome (R4.27); this plan builds the generic step.
- **Knowledge** (R1.6): no Knowledge command; nothing here reads or writes it.
- Gameplay: stations' rules beyond the specification's lean, what an outside source asks, the
  fork-join of pure kernels on the pool, the client's session flow, sessions crewing two ships, an
  idle session's stop (R3.9).

## Provides

Sketches; every type derives what `rust-dev.md` asks. Under `crates/hyperion-game/src/`, extending
G03's names as the README allows. Test fixtures are always compiled and inert in play, created only
by tests and the `Server` origin (R3.23):

```rust
// seat.rs (T1, T2)
pub struct ClientId(u64);                // from 1 at Connect, never reused; 16 hex digits saved
pub enum ClientRole { Console, MainScreen }   // the one role (R3.36); ClientRoleDto converts
pub enum Station { Captain, Helm }       // growing; is_exclusive(self) -> bool, true for both
pub struct SeatId { pub ship: Id<Ship>, pub station: Station } // G03's SeatId(u32) reshaped
pub enum SessionMode { SinglePlayer, Crew }
pub struct ShipName(String);             // a component of the ship, in the `crew` group
pub struct Crew { /* mode, ship: Id<Ship>, clients: BTreeMap<ClientId, ClientRole>,
    seats: BTreeMap<SeatId, BTreeSet<ClientId>>, grants: Grants */ }
impl Crew { pub fn mode(&self) -> SessionMode; pub fn ship(&self) -> Id<Ship>;
    pub fn holders(&self, seat: SeatId) -> impl Iterator<Item = ClientId> + '_;
    pub fn holds(&self, client: ClientId, seat: SeatId) -> bool;
    pub fn is_crewed(&self) -> bool;     // a seat of the ship is held: G08's "crewed"
    pub fn grants(&self) -> &Grants; }
pub enum GrantKey { Test }               // growing: gameplay's grants; Test inert in play
pub struct Grants { /* BTreeMap<GrantKey, BTreeSet<Station>>: keys changed from defaults */ }
impl Grants { pub fn allows(&self, key: GrantKey, station: Station) -> bool; }
pub struct Controllable;                 // a marker: one seat controls it at a time
pub struct ControlledBy(pub SeatId);     // a plain component, outside the relation index (R2.9)
pub struct CrewStart { pub mode: SessionMode, pub ship_name: ShipName, pub ship: LinearSegment }
// GameStart gains crew: CrewStart, and Game::new spawns the ship through G03's spawn path.

// game.rs: G03's SessionState (R4.14) gains crew: Crew, readiness: Readiness,
// asks: BTreeMap<AskId, (SourceId, Ask)>, sources: BTreeSet<SourceId> (T8.a), and the next
// ClientId, AskId and SourceId; Crew.seats is saved as [key, value] pairs (map_as_pairs, R6.3);
// SessionState::{crew, readiness}, reached by Game::session and TickContext::session(_mut).
// Each map's Canonical is written by hand, key order, length first (G02 gives none).

// command.rs: Origin::Seat reshaped, Command and the outcome grown
pub enum Origin { Seat { seat: SeatId, client: ClientId }, External(SourceId), Server }
// Command gains: Connect(ClientRole), Disconnect(ClientId), TakeSeat { client, seat },
//   ReleaseSeat { client, seat }, Grant { key, station }, Revoke { key, station },
//   TakeControl(EntityId), ReleaseControl(EntityId)                                (T1, T2)
//   ContentReady(ContentKey), ContentUnavailable(ContentKey)                         (T7.a)
//   RegisterSource, UnregisterSource(SourceId), Answer { ask: AskId, answer: Answer },
//   AskTimedOut(AskId)                                                               (T8.a)
//   Place(Placement), Remove(EntityId)                                               (T9.a)
// TestCommand (G03's) gains Want(ContentKey), Ask(SourceId, Ask), MarkControllable(EntityId)
pub enum CommandOutcome { Applied(Effect), Rejected(Rejection) }  // G03's Applied gains Effect
pub enum Effect { None, Connected(ClientId), Registered(SourceId), Placed(EntityId) } // growing
// Rejection gains NotHeld and Taken (G07's codes beside G03's NotPermitted), NotFromServer,
//   NoSuchClient, NoSuchSource, NotControllable, UnknownAsk, AnsweredLate, ClockPastEvent,
//   NoSuchCraft, FrameUnavailable (R7.2); G09.T2 or G10.T4.a adds ClockBackward (R6.4)

// request.rs (T7.a, T8.a)
pub enum ContentKey { PlanetarySystem(SystemId) }            // growing
pub struct AskId(u64);                                       // from 1; 16 hex digits saved
pub enum Ask { Test(u64) }                                   // growing: gameplay's asks
pub enum Answer { Test(u64) }
pub enum GameRequest { Content(ContentKey), Ask { source: SourceId, ask: AskId, body: Ask } }
pub struct Readiness { /* ready and pending: BTreeSet<ContentKey> */ }
impl Readiness { pub fn is_ready(&self, key: &ContentKey) -> bool;
    pub fn pending(&self) -> impl Iterator<Item = &ContentKey> + '_; }  // G05's refetch (R3.33)
// TickRecord gains requests: Vec<GameRequest>, each once; TickContext gains want(key) and
// ask(source, body) -> AskId; GeneratedData gains
// planetary_system(SystemId) -> Result<Arc<(SystemContext, PlanetarySystem)>, ResolveSystemError>

// place.rs (T9.a)
pub struct Placement { pub craft: PlacedCraft, pub segment: Segment,
    pub clock: Option<(UniverseTime, TimeRate)> }            // the clock with the ship alone
pub enum PlacedCraft { Ship, Existing(EntityId), New }       // New spawns an uncrewed Ship
```

In `hyperion-server` (`crates/hyperion-server/src/session/`, a `pub` module, so that integration
tests and benches reach it and nothing is dead code before its user lands):

```rust
// mod.rs, as T7.b leaves it (before T7.b the start carries a plain `GeneratedData`)
pub async fn spawn_session<C: ContentSource>(start: SessionStart<C>)
    -> Result<SessionHandle, SpawnSessionError>;   // awaits the thread's start probe
pub struct SessionStart<C> { pub game: Game, pub presentation: PresentationState,
    pub step: Box<dyn PresentationStep>, pub content: C, pub config: SessionConfig }
    // G06.T7.a adds knowledge: Arc<dyn KnowledgeReader + Send + Sync> (R4.24)
pub struct SessionConfig { /* pacing: Pacing, probe: fn() -> FlushProbe */ }  // builder;
    // G05.T10 adds autosave_ticks(NonZeroU64) (R6.7)
pub enum Pacing { Wall, Unpaced }        // Unpaced: each tick released once the last is done
#[derive(Clone)] pub struct SessionHandle { /* inbox, watches, the task's handle */ }
impl SessionHandle {
    pub async fn submit(&self, origin: Origin, command: Command)
        -> Result<Pending, SubmitCommandError>;              // after the stamp, with it
    pub async fn present(&self, origin: Origin, input: PresentationInput)
        -> Result<Pending, SubmitCommandError>;
    pub async fn join(&self, role: ClientRole) -> Result<SessionClient, JoinSessionError>;
    pub async fn register_source(&self, timeout: Duration)
        -> Result<ExternalSource, JoinSessionError>;
    pub fn ship(&self) -> Id<Ship>;
    pub fn status(&self) -> watch::Receiver<SessionStatus>;          // every tick
    pub fn crew(&self) -> watch::Receiver<Arc<CrewView>>;            // on a change of the crew
    pub fn presentation(&self) -> watch::Receiver<PresentationState>; // every tick, after the step
    pub(crate) fn scene(&self) -> watch::Receiver<SceneSetting>;     // on a new law or ship
    pub async fn shutdown(&self) -> Result<SessionStopped, ShutDownSessionError>;
}                                        // G05.T10 adds save() (R4.15)
pub struct Pending { pub tick: Tick, pub seq: CommandSeq, /* the outcome's oneshot */ }
impl Pending { pub async fn outcome(self) -> Result<CommandOutcome, SubmitCommandError>; }
pub struct SessionClient { /* id, handle, departure */ }     // its drop departs; never blocks
impl SessionClient { pub fn id(&self) -> ClientId;
    pub async fn submit(&self, seat: SeatId, command: Command)
        -> Result<Pending, SubmitCommandError>; }            // Origin::Seat { seat, client }
pub struct CrewView { pub ship_name: String, pub mode: SessionMode,
    pub clients: BTreeMap<ClientId, ClientRole>, pub seats: BTreeMap<SeatId, BTreeSet<ClientId>> }
pub struct SessionStatus { pub tick: Tick, pub now: UniverseTime, pub rate: TimeRate,
    pub effective: EffectiveRate, pub state: RunState }      // tick: the last finished
pub enum RunState { Running, Faulted(FlushProbe), Stopped }
pub struct EffectiveRate { /* rate, mean release interval in ns */ }  // as_f64(self) -> f64
pub enum SpawnSessionError { SpawnThread(io::Error), FloatingPointMode(FlushProbe) }
pub enum SubmitCommandError { Ended, Faulted }
// inbox.rs and thread.rs
pub enum InboxMessage { Command(Submission), Presentation(Submission<PresentationInput>),
    Control(Control) }
pub enum Control { Release { done: oneshot::Sender<TickDone> },
    Shutdown { reply: oneshot::Sender<SessionStopped> } }    // G05 and G06 add theirs
pub fn run_session_thread<C: ContentSource>(/* game, step, reader, inbox, probe, started */);
pub struct TickDone { /* tick, start, dt, rate, requests, the changed ship and crew */ }
// task.rs
pub(crate) struct SessionTask;  pub(crate) struct Pacer;
// presentation.rs
pub trait PresentationStep: fmt::Debug + Send + 'static {
    fn input(&mut self, input: &StampedInput, game: &Game, state: &mut PresentationState)
        -> CommandOutcome;
    fn step(&mut self, context: &PresentationContext<'_>, state: &mut PresentationState); }
pub struct PresentationContext<'a> { pub tick: Tick, pub now: UniverseTime, pub dt: Span,
    pub game: &'a Game }
pub enum PresentationInput { Controls(ControlFrame) }       // growing; serde
pub struct ControlFrame { pub station: Station, pub rotation: [f64; 3],
    pub translation: [f64; 3] }                              // demands in [−1, 1] (R3.21)
pub struct StampedInput { pub tick: Tick, pub seq: u64, pub origin: Origin,
    pub input: PresentationInput }                           // G05's track records these
pub struct PresentationState {}          // serde, every field defaulted; R07 adds its camera
pub struct NoPresentation;               // rejects every input NotPermitted
pub type ServerPresentation = NoPresentation;                // R07.T24 replaces it
// seams.rs
pub struct SessionClock;                 // impl Clock: the law (Design note 7); fixed(..) for tests
pub struct SessionShip;                  // impl Ship; holds the ship's Motion (G08's
                                         // ship_segment reads it, R6.1); at(..) for tests; id()
pub(crate) struct SceneSetting { pub(crate) clock: SessionClock, pub(crate) ship: SessionShip,
    pub(crate) changed: Tick }
// generated.rs
pub trait ContentSource: fmt::Debug + Send + Sync + 'static {
    fn reader(&self) -> CachedGeneration;
    fn fetch(&self, key: ContentKey) -> BoxFuture<'static, Result<Content, FetchContentError>>; }
pub struct CachedGeneration { /* Arc<Galaxy>, the systems delivered */ } // impl GeneratedData
pub enum Content { PlanetarySystem(SystemId, Arc<GeneratedSystem>) }
pub enum FetchContentError { Unavailable, Refused }          // Refused: retried (note 12)
pub struct DirectContent;                // tests: generates off the runtime; wraps a reader
pub(crate) struct ServerContent;         // the server: the galaxy cache and `bodies_of`
// external.rs: its drop departs, as a client's does
pub struct ExternalSource; // id() -> SourceId; async next_ask(&mut self) -> Option<(AskId, Ask)>;
    // async answer(&self, AskId, Answer) and submit(&self, Command) -> Result<Pending, _>
// registry.rs, start.rs
pub(crate) struct Sessions;  // session(&self, state, universe), shutdown(&self)
pub(crate) fn fresh_game(universe: &Universe) -> Game;       // the start state (Design note 1)
```

- **Elsewhere in the server:** `AppState::sessions`; `ShutDownServerError::Sessions`;
  `limits::{SESSION_INBOX, MAX_SESSION_CLIENTS, MAX_SESSION_SOURCES, MAX_SESSION_ASKS}`;
  `ServerConfigBuilder::session_presentation(impl Fn() -> Box<dyn PresentationStep> + Send +
Sync)` and `session_pacing(Pacing)`, test overrides, `None` by default (R4.24, R6.7);
  `testing::place(state, universe, pose, rate)` for unit tests; `requests::scene::place` in place
  of `ship`; `ClockReading` gains its tick and effective rate;
  `SceneService` keeps its knowledge and craft until G06; `SceneClock`, `ShipStandIn`, the
  settings map and the scene's own `SceneSetting` and `unset` go.
- **Protocol:** `session.rs` (new) holds `PlaceShipRequest { universe, ship: KinematicsDto,
time_rate: u32 }` and `ShipPlaced { clock: SceneClockDto }`; `RequestBody::PlaceShip`,
  `ResponseBody::PlaceShip` and `place_ship` in `REQUEST_KINDS` replace `SceneShip`;
  `SceneClockDto` gains `#[ts(type = "number")] tick: u64` and `effective_rate: f64`;
  `PROTOCOL_VERSION` becomes 4 (R3.11).
- **Client:** `apps/hyperion/src/tools/placeShip.ts` sends `place_ship`; the scene clock renders
  at `effectiveRate` (`lib/scene/{model,sceneWire,sceneClock}.ts`).
- **Test helpers:** `tests/common/session.rs`: `paused_session` and `wall_session`, each over a
  `ContentSource` a test may wrap (G10's ask), and `TestStep`, a presentation step that counts and
  sums its frames behind a shared `counts()` handle (R6.7); `tests/common/scene.rs`'s `place_ship`.

## Consumes

- **G03, as drafted:** `Game::new(GameStart)`, `begin_tick(commands, generated) -> &[Applied]`,
  `finish_tick(generated) -> TickRecord`, `tick`, `now`, `rate`, `world`, `events`, `session` (its
  notes 2 and 3: the caller keeps the records); `SessionState` and `TickContext::session(_mut)`
  (R4.14); `Stamper` and `CommandSeq`, owned by the thread; `Command::SetRate`,
  `Command::Test(TestCommand)` (R3.23), `Stamped`, `Origin`, `SeatId`, `SourceId`,
  `CommandOutcome`, `Rejection`, `Applied`, `TickRecord`; `TimeRate` (`TryFrom<u32>`, moved to the
  game with the server's re-export), `TICK_SLOT`, `TickSpan`; `GeneratedData` (`system`),
  `DirectGeneration<'g>`, `NoGeneration`; `Ship`, `Motion::Rails`, `Segment::Linear`,
  `LinearSegment`, `State`, `FramePosition` (the stand-in's `ShipPosition`, its note 13),
  `GameEvent::SegmentEnd`; the spawn and despawn paths (R3.34); `world!` and its groups;
  `PLAY_VERSION`, `just bless`; `testing::{Scenario, assert_runs_agree, scenarios}` and the
  `replay` module; the server's dependency on the game, and G03.T11's `testing` among its
  dev-dependencies (R6.7); `serde_forms::map_as_pairs` (R6.3); `despawn(commands, id)` (R6.7);
  G02's `Attach` for a kind's default components (O1).
- **G02, through G03:** `Tick`, `EntityId`, `Id<K>` with the `serde` feature (R2.2), columns and
  `Mut`, the sync after step 1 (R2.8), `EventQueue::cancel_owned` (R2.7), `Canonical`.
- **G08, from G08.T2.a:** `set_motion`, through which `Place` writes `Motion` (R4.21).
- **R03, as built:** `Clock` and `Ship` (`scene/mod.rs:37-67`), `ClockReading`, `ShipPosition`,
  `SceneCore`, the scene topic (`scene/topic.rs:293-350`), `ShipRequest` (`convert/scene.rs:31`),
  `check_frame` and `frame_line` (`requests/scene.rs:78`, `:161`), `CRAFT_PUSH_INTERVAL`.
- **Galaxy plan 04 and R04, as built:** `Server::shutdown` (`lib.rs:364`), `StopRequests` and
  `--stop-on-stdin-close` (`stop.rs`, `main.rs`), `FlushProbe` and `probe_flush_to_zero`
  (`compute/float_mode.rs`), `workers_for` (`config.rs:1433`), `bodies_of`
  (`requests/system.rs:377`), `is_viewer` (`requests/viewer.rs:169`), `GalaxyCache::get`.
- **R12.T12.c:** the single-player pool cap and height-worker count, not yet written (R3.8).

## Design notes

1. **One session a universe, from its first need to shutdown** (R3.9). The server holds no open
   state for a universe (`requests/universe.rs:68-110` checks and warms it), so `Sessions` starts a
   universe's session at `open_universe` and before the work of any request that needs it or
   opens its Knowledge (scene and alerts subscriptions, `place_ship`, `survey_pass`,
   `surface_field`), as G05's Design note 11 asks, once however many ask at once
   (`tokio::sync::OnceCell::get_or_try_init` a universe, awaiting `spawn_session`). `fresh_game`
   is today's unset setting as a session (`scene/mod.rs:87-110`): the epoch, paused, the ship at
   rest at the galactic centre in the galactic frame, named `Hyperion` (R3.12), `SinglePlayer`,
   its seed the universe's ID, so that a start draws no entropy and the tests' entropy sequences
   hold. G05 opens a saved session in its place.
2. **The thread's loop.** A thread named `hyperion-session` owns the `Game`, the presentation step
   and state, and a `CachedGeneration`, and blocks on its inbox alone, since a tick's release is a
   message in it (spec:626-627). It probes at start and reports the probe on a `oneshot` that
   `spawn_session` awaits. At `Release` it runs `begin_tick`, applies the presentation inputs
   stamped for the tick and runs the step, probes, then answers each command's outcome and
   publishes the presentation state; it runs `finish_tick`, then the call on `&Game` (R1.8):
   G04's comparison of the ship and crew with what it last sent, by value, so it reads no stamp,
   and G06's rebuild, never skipped (R2.4). Then it probes again, and only then does anything of
   the post-tick call leave: `TickDone` with the changed ship and crew, and G06's views (R4.23).
   Commands' structural changes apply at the sync after step 1 (R2.8), so the presentation step and
   the tick's span see them.
3. **A probe that fails.** At start, `spawn_session` returns `FloatingPointMode` and no session
   runs; the request that wanted it answers `internal`. After the step or the post-tick call, as
   the pool withholds a job's value (`compute/pool.rs:343-348`), nothing of the tick leaves: the
   thread stops, the status reads `Faulted`, every later submission is refused `Faulted`, the
   session takes no final snapshot, its last good save standing (R4.15), and it stays faulted
   until shutdown, logged at `error`.
4. **One inbox, stamped on receipt.** A bounded `tokio::sync::mpsc` of `SESSION_INBOX` = 256
   messages, which the thread reads with `blocking_recv`; senders wait for room. A command is
   stamped as the thread receives it by the thread's `Stamper` (G03 note 2), `tick` the next tick
   not begun, kept in stamp order as that tick's commands, and only then answered `Pending`
   (spec:559-562). `begin_tick` takes them, its `TickRecord`'s `applied` carries them to G05's log,
   and each outcome goes back at its tick. A command received before a `Release` applies in that
   tick, so arrival order is the log's order. Presentation input is stamped alike with a `seq` of
   its own and kept for the tick as `StampedInput`s, which G05's track records; it reaches neither
   the command log nor the hash. A reopened session's thread resumes both counters from G05's
   `SessionMarks` (R3.32). Control is never logged.
5. **Pacing.** Release n+1 is due at max(due n + `TICK_SLOT`, done n): a late tick's successor is
   released as it ends, a cut tick ends its slot as any other (G03 note 7), none is skipped, and
   the schedule never catches up, so a slow stretch slows game time instead of bursting
   (spec:536-539). The task waits for each `TickDone` with `spawn_blocking` on the release's
   oneshot: under a paused clock on the current-thread runtime tokio holds auto-advance while a
   blocking task runs (tokio 1.24, #5115; the rule in `runtime/blocking/schedule.rs`, read
   2026-12-14, on the current-thread runtime with `test-util` alone), so virtual time stands still
   while the thread computes and a paused standalone session sees no spurious overload. Tests over
   a whole server run on the wall clock, since the pool's threads hold no such pause (R4.24).
   `Pacing::Unpaced` releases each tick once the last is done, for benches.
6. **Overload and the effective rate.** A tick is late when it ends after its slot. The effective
   rate is the rate times `TICK_SLOT` over the mean release interval of the last 64 ticks, kept as
   integers, published every tick in `SessionStatus` and on the scene clock as an `f64`.
7. **The clock law.** `SessionClock` is today's `SceneClock` arithmetic (`scene/clock.rs:141-244`)
   extended: an anchor (instant, tick, time), the rate and the mean release interval, reading time
   as anchor time + elapsed × rate × slot ÷ interval in whole nanoseconds, its tick likewise, held
   at `ClockWindow::END`. On time the interval is the slot and the law is exact at every release,
   so it never moves. The task re-anchors it at the release of a tick whose start or rate differs
   from the last tick's end and rate (a placement, a rate command, a cut tick), and, when the law's
   time or tick drifts from the session's by more than one tick, at most once per
   `SCENE_HEARTBEAT`. So the scene's watch changes rarely and no scene task wakes at 64 Hz.
8. **The ship seam.** `SessionShip` holds the ship's `Motion`, whose segment G08 sends as
   `ship_segment` (R6.1), and evaluates it as the game does, so `Ship`'s `position_at` and
   `velocity_m_s` agree with the world; it gives the placement's wire pose for `kinematics` while
   its segment stands. The scene topic finds the frame's `SystemLine` on the
   pool when the ship's frame changes, as `check_frame` does today, and keeps it with the ship
   (`frame_line`, `scene/core.rs:685-700`), so the session holds no server cache and a list
   member's frame still places. `SceneSetting::changed` is the tick of its last change; the task
   publishes a tick's scene change before that tick's status.
9. **Clients and seats.** `join` sends `Connect(role)` (`Server` origin) and returns the `ClientId`
   its outcome names. It refuses a client past `MAX_SESSION_CLIENTS` = 32, counting each until the
   task has read its departure, so the departure channel of 32 that a `SessionClient`'s drop
   `try_send`s on never lacks room; the task then submits `Disconnect`, which releases the client's
   seats and their controls. Seat commands name their client under the `Server` origin, since a
   client holds no seat before it takes one; a command from a seat carries
   `Origin::Seat { seat, client }`, and the game checks at its tick, in order, that the client holds
   the seat (`NotHeld`), so a take and a command stamped for one tick resolve by `seq` (R3.20). An
   exclusive seat holds one client (`Taken`); a client may hold several, as a single player does; a
   main screen takes none (`NotPermitted`). The crew lives in `SessionState` (R4.14). A reopened
   session's departures are G05.T9.b's (R3.33, R6.7).
10. **Grants and control.** `Grants` holds the keys whose stations differ from their defaults, set
    by `Grant` and `Revoke` from the Captain or the single player, after R07's designated users
    (R07 Design note 20); with only `GrantKey::Test`, play holds none. The main screen's camera is
    no key: its arbitration is R07's, in the presentation state (R4.27). `TakeControl` of a
    `Controllable` entity takes it if free or if the seat is the Captain's, and writes
    `ControlledBy`; releasing a seat releases its controls. `ControlledBy` is a plain component
    (R2.9); a seat's lookup scans its column, which only releases and disconnects read, at the
    scaffolding's 10³–10⁴ entities.
11. **The rate's authority** is the specification's lean (spec:466-469): a seat of the Captain, any
    seat of a single-player session, or the `Server` origin may set it, `External` never, and, from
    a seat, a rate of zero only in a single-player session (`NotPermitted`); `Server` may pause any
    session, as `Place`'s clock does. It is the first of `SetRate`'s checks,
    before `AtWindowEnd`, `RateChanged` and G08's ceiling (R3.7); any other rule is the gameplay
    plans'.
12. **Content's readiness.** A handler or system wants content by key; the want appears once in the
    tick's `TickRecord` and stays pending in `Readiness`. The task fetches it off the thread
    (`ServerContent` through `bodies_of`, sharing the body cache's `Arc`) and submits
    `ContentReady` under the `Server` origin, the content riding beside the logged command into
    `CachedGeneration`, never logged. `planetary_system` resolves a global list member's system in
    both readers (R7.2): `ServerContent` passes the server's listing to `bodies_of` in place of
    `Listing::Unlisted`, as `requests/scene.rs:123-133` takes it, and `DirectGeneration` builds its
    galaxy's list once, lazily (`GlobalList::build` and the member's tube tables, on R4.16's
    full-potential galaxy). Only `GenerateBodiesError::NoSuchSystem`, and a viewer
    system (`is_viewer`), which a replay's `DirectGeneration` could not rebuild, answer
    `ContentUnavailable`; every other failure (`queue_full`, `cancelled`, a panicked job, a galaxy
    that failed to build) is `Refused`, retried after a backoff and logged at `error`, so a server
    fault never enters play state. `DirectGeneration::planetary_system` is the definition, and
    `bodies_of`'s closure calls the same sim functions. A read never waits: `CachedGeneration`
    answers from what was delivered and, at a miss, generates on the thread with a `warn`, the same
    values.
    In a replay the logged command arrives at the same tick and `DirectGeneration` computes, so
    readiness alone is replayed. From G09.T2 the session's galaxy is built with its full potential
    grid (R4.16).
13. **Outside sources.** `register_source` sends `RegisterSource` (`Server`), its outcome naming
    the `SourceId`; the handle's drop departs, as a client's does, and `UnregisterSource` times out
    its open asks. A want of an outside answer is an `Ask` in the `TickRecord`, which the task
    `try_send`s on the source's bounded channel of `MAX_SESSION_ASKS`, so the task never awaits a
    source; an ask that finds it full waits out its timeout. Its `Answer` and any other command it
    sends carry `External(id)`. When the source's timeout passes on the wall clock the task submits
    `AskTimedOut`, and a later answer is rejected `AnsweredLate`. The log holds every answer and
    timeout, so a replay never calls out.
14. **The developer placement.** `Place` under the `Server` origin alone sets a craft's segment, or
    spawns an uncrewed `Ship` for `New` through G03's spawn path (R3.34), cancels the craft's own
    events (`cancel_owned`, R2.7; from G08.T2.a it writes through `set_motion`, R4.21) and
    schedules its `SegmentEnd`; with `clock`, for the ship, it sets `now` and the rate too. Forward,
    it is refused `ClockPastEvent` while an event of another owner that is a happening lies before
    the new time (R3.10), a later plan's cadence events being re-anchored instead (R6.4). Back, it
    applies here until G09.T2 or G10.T4.a, whichever lands first, refuses it `ClockBackward` (R6.4),
    which `place_ship` answers as `ClockPastEvent`. `Remove` despawns a craft but the ship, through
    G03's `despawn(commands, id)`.
    `place_ship` checks the request as `scene_ship` does (`requests/scene.rs:47-158`, plan 04's rule
    for IDs from a client), submits `Place`, and answers once `status()` reports the command's tick
    finished, so a subscription opened after the answer sees the new pose (note 8) and a placement
    that changed nothing answers too. `ClockPastEvent` answers `bad_request` naming `ship.time`; any
    other rejection, or a faulted or stopped session, answers `internal`. `Place` resolves the
    craft's frame through `planetary_system` at its tick and is refused
    `Rejection::FrameUnavailable` (`internal` by R4.26; `place_ship` answers `bad_request` naming
    `ship.position`) when it cannot, and `place_ship` makes the system ready before it submits
    `Place` (its `ContentReady` first, the fetched system beside it), so the tick's read is a hit.
    So a craft's frame is the galactic frame or a system `planetary_system` resolves, live and in
    replay alike (R7.2), `Place` being the one way a craft enters a system and a spawn taking its
    spawner's frame. G06's tests place other craft with it.
15. **Shutdown and the later hooks.** `Server::shutdown` closes the connections, then calls
    `Sessions::shutdown`, then the rest as today, the pool last. Each session's task stops
    releasing and sends `Shutdown`; the thread takes G05's final snapshot (none if faulted), then
    stamps what is left in its inbox, logs each at `info` and answers it `Pending` with no outcome,
    its request ending `internal`; these are never written to `replay/` nor applied at a reopen
    (R4.15). The thread ends; the task joins it on the blocking pool, then stops its fetches and its
    sources' asks; G05's writer joins after. G05.T10 adds `Control::Save`, `Shutdown`'s
    `knowledge`, `SessionHandle::save` and the autosave count, G06 `Control::OpenView`.
16. **The pool cap** (R3.8). The session thread counts against the single-player pool cap
    (spec:621-623): `workers_for`'s default leaves one more thread, at least one worker, so the
    i7-8665U's 8 threads give 6 workers where they gave 7, and on Apple silicon one fewer too (the
    owner's M5 3), the client's height workers unchanged until R12.T12.c's figures, which a
    follow-up task of this plan adopts.
17. **The wire.** `place_ship` keeps `scene_ship`'s fields and answer, renamed. The clock's `tick`
    is the law's, a JSON number as G07's ticks (G07 Design note 9); `effective_rate` is
    presentation, an `f64`, so `SceneClockDto` and `ShipPlaced` derive `PartialEq` without `Eq` or
    `Hash`, while `ClockReading` keeps `Eq` by holding `EffectiveRate`'s integers. Removing
    `scene_ship` removes a message, which bumps `PROTOCOL_VERSION` to 4 (`lib.rs:156-158`;
    R3.11, R4.32); the clock's two fields are additions.

## Tasks

Game suites are `#[cfg(test)]` modules under `crates/hyperion-game/src/`, and each game task's
scenario joins G03's `testing::scenarios()`, which the two-runs check, the replay goldens and G05's
load identity read (R3.37, R4.11, R4.12). `wasip1 <filter>` below stands for
`just _wasip1 nextest run --target wasm32-wasip1 -p hyperion-game -E 'test(/<filter>/)'`.

### G04.T1 Clients, seats and the ship's name

#### G04.T1.a The role and the stations

Size S; needs nothing of G02 or G03's later tasks (L11.1). `seat.rs`: `ClientRole`, and `Station`
with its `is_exclusive`, both with serde (T4's input track saves a `Station`).

- Accept: `cargo test -p hyperion-game seat` passes natively and on wasip1; `just ci` passes.

#### G04.T1.b The crew and its commands

Size M; after G03.T11. `seat.rs`: `ClientId`, `SessionMode`, `ShipName`, `CrewStart`, `Crew` in
`SessionState`, its `Canonical` by hand and T1.a's types'; G03's `SeatId(u32)` and
`Origin::Seat(SeatId)` reshaped to `SeatId { ship, station }` and `Seat { seat, client }`;
`GameStart`'s crew, the ship spawned by `Game::new`, its `ShipName` set there (a default component
of `Ship` would come through G02's `Attach`, O1; G04 adds none); `Crew.seats` through `map_as_pairs`
(R6.3); `CommandOutcome::Applied(Effect)`; `Connect`, `Disconnect`, `TakeSeat`, `ReleaseSeat` and
the seat check on every seat-origin command (Design note 9); the `crew` component group in `world!`;
the `seats` scenario. Bumps `PLAY_VERSION`.

- Tests (`seat.rs`): `connect_mints_client_ids_from_one`, `an_exclusive_seat_holds_one_client`,
  `a_client_holds_several_seats`, `a_main_screen_takes_no_seat`,
  `disconnect_releases_every_seat_of_the_client`,
  `a_seat_command_from_a_client_not_holding_it_is_rejected_not_held`,
  `a_take_and_a_command_for_one_tick_resolve_by_seq`, `seat_commands_need_the_server_origin`,
  `held_seats_round_trip_through_serde_json_as_pairs`.
- Accept: `cargo test -p hyperion-game seat`, `cargo test -p hyperion-game replay` and
  `wasip1 seat|replay` pass; `just bless` re-blesses the game's goldens; `just ci` passes.

### G04.T2 Grants, control and the rate's authority

Size M. `Grants`, `GrantKey`, `Grant` and `Revoke`, their `Canonical` by hand; `Controllable`,
`ControlledBy`, `TakeControl`, `ReleaseControl`, released with a seat or a client;
`TestCommand::MarkControllable`; the rate command's authority, first of its checks (Design notes
10, 11); the `grants_and_control` scenario. Bumps `PLAY_VERSION`.

- Tests (`seat.rs`): `a_grant_starts_from_its_key_s_defaults`,
  `only_the_captain_or_the_single_player_grants`, `control_is_taken_when_free`,
  `the_captain_takes_control_from_another_seat`, `a_seat_released_releases_its_controls`,
  `an_entity_not_controllable_is_rejected`, `the_captain_sets_the_rate`,
  `the_helm_may_not_set_the_rate_in_a_crew_session`,
  `any_seat_sets_the_rate_in_a_single_player_session`, `pause_is_single_player_only`,
  `the_server_pauses_a_crew_session`, `authority_is_checked_before_staleness`.
- Accept: `cargo test -p hyperion-game seat`, `cargo test -p hyperion-game replay` and
  `wasip1 seat|replay` pass; `just bless`; `just ci` passes.

### G04.T3 The session thread and its inbox

Size M. `session/{mod,inbox,thread}.rs`: the loop, the `Stamper`, the stamp and the two answers,
the start probe's `oneshot`, the probes, the fault, `Shutdown` (Design notes 2–4, 15's thread
part), without `InboxMessage::Presentation` and the step, which T4 adds; `SubmitCommandError`;
`SESSION_INBOX` and its pin in `every_limit_is_the_plans` (`limits.rs:280`). The thread reads a
plain `GeneratedData` until T7.b; tests drive it by hand with `Release`, over `DirectGeneration`.

- Tests (`session/thread.rs`): `a_command_is_in_its_tick_s_stamped_list_before_its_pending`,
  `a_command_received_before_a_release_applies_in_that_tick`, `commands_apply_in_seq_order`,
  `a_rejection_reaches_its_sender`, `a_failed_probe_at_start_refuses_the_session`,
  `a_failed_probe_after_a_tick_publishes_nothing_of_it_and_faults_the_session`,
  `a_faulted_session_refuses_submissions`, `shutdown_answers_what_is_left_with_no_outcome`.
- Accept: `cargo test -p hyperion-server session::thread` passes; `just ci` passes.

### G04.T4 The presentation step

Size S. `session/presentation.rs`: `PresentationStep`, `PresentationContext`, `PresentationInput`,
`ControlFrame`, `StampedInput`, `PresentationState`, `NoPresentation`, `ServerPresentation`;
`InboxMessage::Presentation`; the thread applies a tick's inputs in `seq` order, runs the step
between the calls, probes and publishes (Design notes 2, 4).

- Tests (`session/presentation.rs`, a test step summing its frames):
  `inputs_apply_at_their_tick_in_seq_order`, `the_step_runs_after_step_one_and_before_finish_tick`,
  `the_state_is_published_before_the_systems_run`,
  `inputs_reach_neither_the_command_log_nor_the_hash`, `no_presentation_rejects_every_input`.
- Accept: `cargo test -p hyperion-server session::presentation` passes; `just ci` passes.

### G04.T5 The session task

- **G04.T5.a The pacer and the clock law.** Size S. Pure and unit-tested, in two parts (L11.1).
  - **G04.T5.a.i The pacer.** Needs nothing unbuilt. `session/task.rs`'s `Pacer`, `Pacing` and
    `EffectiveRate` (Design notes 5, 6).
    - Tests: `session/task.rs`: `releases_at_64_hz_on_time`,
      `a_late_tick_releases_its_successor_at_once`, `no_tick_is_skipped_and_none_caught_up`,
      `the_effective_rate_is_the_mean_interval_s`.
    - Accept: `cargo test -p hyperion-server session::task` passes; `just ci` passes.
  - **G04.T5.a.ii The clock law.** After G03.T6.b, for `Tick`. `session/seams/clock.rs`'s
    `SessionClock` with `fixed`, its law from `SceneClock`'s arithmetic, which stays until T9.b
    (Design notes 5–7).
    - Tests: `session/seams/clock.rs`: `the_law_is_exact_at_every_release_on_time`,
      `instant_of_inverts_reading_at`, `the_law_holds_at_the_window_s_end`,
      `the_law_moves_only_on_a_change_or_a_drift`.
    - Accept: `cargo test -p hyperion-server session::seams` passes; `just ci` passes.
- **G04.T5.b The task and its handle.** Size M. `SessionTask`: the releases, the blocking wait, the
  re-anchoring, `status` and `crew`; `spawn_session` over a plain `GeneratedData` until T7.b;
  `join`, its count and the departures (Design note 9); `MAX_SESSION_CLIENTS` and its pin;
  `tests/common/session.rs`.
  - Tests (`tests/session.rs`, standalone sessions under `tokio::time::pause`):
    `a_second_releases_64_ticks`, `a_command_is_pending_at_once_and_settled_at_its_tick`,
    `a_dropped_client_disconnects`, `a_thirty_third_client_is_refused`,
    `the_captain_s_rate_reaches_the_status`, `the_crew_watch_changes_only_with_the_crew`,
    `shutdown_joins_the_thread`.
  - Accept: `cargo test -p hyperion-server --test session` passes; `just ci` passes.
- **G04.T5.c The bench.** Size S. `benches/session_tick.rs` and its `[[bench]]`: a `Criterion`
  bench of an unpaced empty session's release-to-done round trip, the figure R3.9 weighs.
  - Accept: `cargo bench -p hyperion-server --bench session_tick` runs on a pod, its figure and CPU
    recorded here; `just ci` passes.

### G04.T6 Sessions per universe, shutdown and the pool cap

Size M. `session/{registry,start,generated}.rs`: `Sessions`, `fresh_game`, `CachedGeneration` over
the galaxy cache's `Arc`; `AppState::sessions`; the openings of Design note 1 in `open_topic`
(`requests/mod.rs:190-205`, scene and alerts), `requests/universe.rs:68`, `requests/scene.rs:47`
and the survey and surface handlers (`requests/mod.rs:288-291`); `Server::shutdown`'s order and
`ShutDownServerError::Sessions`; `ServerConfigBuilder::{session_presentation, session_pacing}`;
`workers_for`'s default, its doc table row (`config.rs:12`) and `docs/development/running.md:53`
(Design notes 1, 15, 16).

- Tests: `session/registry.rs` (over `crate::testing`, on the wall clock):
  `one_session_a_universe_however_many_ask`, `open_universe_starts_the_session`,
  `an_alerts_subscription_starts_the_session_first`,
  `shutdown_stops_every_session_before_the_pool`. `config.rs`:
  `the_default_workers_leave_a_thread_for_the_session`, and
  `the_default_workers_leave_the_performance_cores_beside_the_height_workers` (`:1560`) edited to
  the new counts. `tests/stop.rs`: `closing_stdin_stops_a_server_with_a_session_cleanly` (its
  `session stopped` line before `server shut down`).
- Accept: `cargo test -p hyperion-server session::registry`, `cargo test -p hyperion-server
default_workers` and `cargo test -p hyperion-server --test stop` pass; `just ci` passes.

### G04.T7 Content's readiness

- **G04.T7.a Readiness in the game.** Size S, in two parts (L11.1; Design note 12).
  - **G04.T7.a.i The read.** After G03.T8. `planetary_system` on `GeneratedData` and its
    implementors, `DirectGeneration`'s lazily built global list (R7.2).
    - Tests (`generated.rs`): `direct_generation_resolves_a_feature_member_s_system`.
    - Accept: `cargo test -p hyperion-game generated` passes natively and on wasip1; `just ci`
      passes.
  - **G04.T7.a.ii Readiness.** After T1.b. `request.rs`'s `ContentKey`, `Readiness` in
    `SessionState` with its `Canonical` by hand, `GameRequest::Content`, `TickContext::want`,
    `ContentReady`, `ContentUnavailable`, `TestCommand::Want`, the `readiness` scenario. Bumps
    `PLAY_VERSION`.
    - Tests (`request.rs`): `a_want_is_requested_once`, `a_want_stays_pending_until_ready`,
      `content_is_ready_from_the_tick_its_command_applies`, `ready_needs_the_server_origin`.
    - Accept: `cargo test -p hyperion-game request`, `cargo test -p hyperion-game replay` and
      `wasip1 request|replay` pass; `just bless`; `just ci` passes.
- **G04.T7.b Fetching and delivery.** Size M. `ContentSource`, `SessionStart`'s source,
  `ServerContent` (the server's listing to `bodies_of`, R7.2) and `DirectContent`, the task's
  fetch and backoff, the delivery beside the command, `CachedGeneration`'s delivered systems
  (Design note 12).
  - Tests: `session/generated.rs`: `a_missing_system_is_unavailable`,
    `a_viewer_system_is_unavailable`, `a_refused_fetch_is_retried`, `a_panicked_fetch_is_retried`,
    `cached_generation_answers_as_direct_generation`, `delivered_content_equals_direct_generation`
    (a grid system, a feature member and a rogue planet). `tests/session.rs`:
    `a_wanted_system_is_fetched_and_made_ready_by_a_logged_command`,
    `a_replay_of_the_log_is_ready_at_the_same_tick_without_a_fetch`.
  - Accept: `cargo test -p hyperion-server session::generated` and `cargo test -p hyperion-server
--test session` pass; `just ci` passes.

### G04.T8 Outside sources and their timeouts

- **G04.T8.a Asks in the game.** Size S. `request.rs`'s `AskId`, `Ask`, `Answer`,
  `GameRequest::Ask`, `TickContext::ask`, the open asks and `sources` in `SessionState` with their
  `Canonical` by hand,
  `RegisterSource`, `UnregisterSource`, `Answer`, `AskTimedOut`, `Rejection::NoSuchSource`,
  `TestCommand::Ask`, the `asks` scenario (Design note 13). Bumps `PLAY_VERSION`.
  - Tests (`request.rs`'s `ask` module): `an_answer_from_its_source_closes_the_ask`,
    `an_answer_from_another_source_is_rejected`, `an_answer_after_its_timeout_is_rejected_late`,
    `unregistering_times_out_its_open_asks`, `an_unregistered_source_is_rejected`.
  - Accept: `cargo test -p hyperion-game request::ask`, `cargo test -p hyperion-game replay` and
    `wasip1 request|replay` pass; `just bless`; `just ci` passes.
- **G04.T8.b Sources in the server.** Size M. `session/external.rs`, the task's routing and
  wall-clock timeouts, `MAX_SESSION_SOURCES` and `MAX_SESSION_ASKS` with their pins (Design note
  13).
  - Tests (`tests/session.rs`): `a_source_s_commands_carry_its_origin`,
    `a_silent_source_s_ask_times_out_by_a_logged_command`, `a_full_ask_channel_times_the_ask_out`,
    `a_dropped_source_unregisters`.
  - Accept: `cargo test -p hyperion-server --test session` passes; `just ci` passes.

### G04.T9 The placement and the seams

- **G04.T9.a The placement and the ship seam.** Size M, in two parts (L11.1).
  - **G04.T9.a.i The placement.** After T7.a.ii. Game: `place.rs`'s `Placement`, `PlacedCraft`,
    `Place` with its frame resolved (`FrameUnavailable`, R7.2), `Remove` through G03's spawn path
    and `despawn(commands, id)`, the `placements` scenario (Design note 14); bumps `PLAY_VERSION`.
    - Tests (`place.rs`): `placing_the_ship_sets_its_segment_and_reschedules_its_segment_end`,
      `a_placement_with_a_clock_moves_now_and_the_rate`, `time_may_go_back_by_a_placement` (until
      R6.4's task makes it `a_clock_before_now_is_refused`),
      `a_clock_past_another_owner_s_event_is_refused`,
      `a_frame_the_game_cannot_resolve_is_refused` (a viewer system),
      `a_new_craft_is_spawned_uncrewed`, `the_ship_is_not_removed`,
      `placement_needs_the_server_origin`.
    - Accept: `cargo test -p hyperion-game place`, `cargo test -p hyperion-game replay` and
      `wasip1 place|replay` pass; `just bless`; `just ci` passes.
  - **G04.T9.a.ii The ship seam.** After T5.a.ii. Server: `session/seams/ship.rs`'s `SessionShip`,
    holding the ship's `Motion`, with `at`, and `scene/core.rs`'s unit tests moved onto
    `SessionShip::at` and `SessionClock::fixed`.
    - Tests: `session/seams/ship.rs`: `the_ship_seam_evaluates_the_game_s_segment`.
    - Accept: `cargo test -p hyperion-server session::seams` and
      `cargo test -p hyperion-server scene::core` pass; `just ci` passes.
- **G04.T9.b The scene on the session.** Size M. `SceneSetting` from the session; the scene topic
  and `build` on `SessionHandle::scene`, the frame line found on a change of frame (Design note 8);
  `scene_ship`'s handler submitting `Place` and waiting for its tick's status (note 14);
  `testing::place`; the unit tests of `scene/topic.rs` and `bulk.rs` on it; `SceneClock`,
  `ShipStandIn`, the settings map and the scene's `SceneSetting` and `unset` removed.
  - Tests: the scene's unit tests as moved; `tests/scene.rs`:
    `the_answer_comes_once_the_scene_shows_the_placement`,
    `a_repeated_placement_while_paused_is_answered`.
  - Accept: `cargo test -p hyperion-server scene`, `cargo test -p hyperion-server bulk` and
    `cargo test -p hyperion-server --test scene --test scene_agree --test scene_knowledge --test
surface_knowledge --test system_origins` pass, with `scene_ship` still on the wire; `just ci`.
- **G04.T9.c `place_ship` on the wire.** Size M. Protocol: `session.rs` (new, unless G07.T2
  landed first; then its clock literals move too), the envelope's arms,
  kinds and walks (`envelope.rs:1413`), `SceneClockDto`'s two fields with `Eq` and `Hash` dropped
  there and on `ShipPlaced` (`scene.rs:78`, `:137`, its literal `:369`), `ClockReading`'s tick and
  effective rate behind them, `PROTOCOL_VERSION` 4 with its paragraph and the pin renamed
  `protocol_version_is_four` (`lib.rs:264-266`; Design note 17); `just gen-protocol` and the
  re-exports. Server: `requests/scene.rs`'s `place`, the dispatch and its test
  (`requests/mod.rs:270`, `:381`, `:445`, `:1393`), `convert/scene.rs:71`'s `TryFrom` and its test
  (`:226`), the exhaustive matches (`requests::is_large`, `every_body`; R4.25), the clock literals
  (`bulk.rs:467`, `requests/mod.rs:1729`, `:1745`, `requests/scene.rs:307`,
  `subscriptions.rs:1031`, `tests/scene_agree.rs:93`); `tests/common/scene.rs`'s `place_ship` in
  place of `set_ship`, and the scene tests' direct requests. Client: `placeShip.ts`, its test, its
  doc and the `place-ship` recipe's comment; the exhaustive switches
  (`tools/placeShip.test.ts:226-315`, `test/bodyDetailSeam.ts:83-97`,
  `view/scenes/terrainFixture.ts:251-268`; R4.25); the clock
  fixtures (`test/sceneFixture.ts`, `lib/scene/apparent.test.ts:109`,
  `packages/protocol/src/subscriptions.test.ts`); `docs/development/running.md:21`.
  - Tests: `session.rs`: `place_ship_wire_forms`; `scene.rs`:
    `the_clock_states_its_tick_and_effective_rate`; `envelope.rs`: `scene_ship_is_an_unknown_kind`
    and the pinned kinds; `placeShip.test.ts`: "sends place_ship with the pose and the rate".
  - Accept: `cargo test -p hyperion-protocol place_ship`, `cargo test -p hyperion-protocol scene`,
    `cargo test -p hyperion-protocol envelope`, the five scene test binaries above,
    `pnpm --filter hyperion exec vitest run src/tools/placeShip.test.ts`,
    `just gen-protocol-check` and `just ci` pass.
- **G04.T9.d The client's clock at the effective rate.** Size S. `lib/scene/model.ts` gains
  `effectiveRate` beside `rate`; `sceneWire.ts` checks `effective_rate` (finite, from 0 to
  `time_rate`); `sceneClock.ts`'s `renderTime` runs at `effectiveRate`, and `advance` rounds its
  scaled sum to whole nanoseconds for any rate; `view/scene/fromServer.ts:579` keeps the nominal
  rate as the view's `timeRate` label.
  - Tests: `lib/scene/sceneWire.test.ts`: "refuses an effective rate above the rate".
    `lib/scene/sceneClock.test.ts`: "a fractional effective rate advances in whole nanoseconds",
    "renders at the effective rate, not the nominal".
  - Accept: `pnpm --filter hyperion exec vitest run src/renderer/src/lib/scene` and `just ci`
    pass.

## Verification

- **Step 3's acceptance** (spec:750-754): the scene topic's five test binaries pass on the session
  with `tests/common/scene.rs` placing through `place_ship` (T9.b, T9.c), and `tests/session.rs`
  passes under `tokio::time::pause`, every wait in a `timeout` (T5.b, T7.b, T8.b).
- **Replay of the commands this plan adds:** each game task's scenario, in `testing::scenarios()`,
  agrees across two runs and matches its replay golden natively and on wasip1, re-blessed at each
  bump; G05's load identity takes the same list (R4.12).
- **On a pod, by hand:** `just server`, `just place-ship --rate 10`, then a test client's scene
  subscription: the clock reads `effective_rate` 10 in the placed system; a second
  `just place-ship` moves it, and a repeat answers; `--stop-on-stdin-close` and `SIGINT` each log
  `session stopped` before `server shut down`. The bench's per-tick figure is recorded beside the
  4 ms budget, as provisional (R1.10).

## Generator and play versions

No task moves generated output, so `GENERATOR_VERSION` stands. T1, T2, T7.a, T8.a and T9.a change
play output (`SessionState` and the hash gain the crew, grants and controls, readiness, asks and
placements), and each bumps `PLAY_VERSION` once and re-blesses the game's goldens with
`just bless`. The server's tasks change no play output. Reserved here: the commands, effects,
rejections and test commands listed under Provides; in `SessionState`, `Crew` with the grants,
`Readiness`, the open asks, the registered sources, and the next `ClientId`, `AskId` and
`SourceId`; the components `ShipName`, `Controllable` and `ControlledBy`; no tag and no event kind
(`Place` reschedules G03's `SegmentEnd`); no name in a universe's directory. On the wire:
`place_ship`, `SceneClockDto`'s `tick` and `effective_rate`, and `PROTOCOL_VERSION` 4.

## Risks and open points

- **The pool cap's figures** (R3.8): R12.T12.c has not written the single-player pool cap or the
  height-worker count. T6 counts the session thread against today's default; a follow-up task of
  this plan adopts the figures in `workers_for` and `defaultHeightWorkers`
  (`view/terrain/workers/pool.ts:150`).
- **Idle sessions** (R3.9): every universe opened keeps a session ticking until shutdown, dozens in
  a test binary. If T5.c's figure or a test binary's CPU shows the cost, a later plan adds a stop
  over G05's save and reopen.
- **The clock setting's reach** (R3.10, R6.4): each later plan whose state holds a time refuses or
  re-anchors in `Place`'s handler, saying which in a Design note: G08 (`ClockWhileStepped`), G09
  and G10 (`ClockBackward`; happenings refused, cadences re-anchored).
- **A placeholder name** (R3.12): `fresh_game` names the ship `Hyperion` until the session flow
  (the startup outline's) names ships.
- **Brainstorm correction: the seat origin names its client.** Spec 559-560's `Seat(SeatId)`
  becomes `Seat { seat, client }`, so that the game checks at the tick that the client holds the
  seat (Design note 9); seat and connection commands take the `Server` origin and name the client.
- **Brainstorm correction: the probes.** "Probed ... after each tick" (spec:621-622) becomes after
  the presentation step and after the post-tick call, each before what it computed is published,
  since the step's state is pushed before the systems run (spec:570-572).
- **Brainstorm correction: a session starts at its universe's first need** (Design note 1), not
  when a universe is "open", which the server does not record.
- **Decision 6: no task pays a large cost for exact replay alone.** Connections, seats, readiness,
  timeouts and placements are logged commands, a few lines an hour; readiness costs a want at
  least one tick, ≤ 15.6 ms plus its fetch, which the specification chose.
- **G03 as drafted.** This plan reshapes G03's `SeatId`, `Origin::Seat` and `Applied`, fills its
  `SessionState`, and adds to `GameStart`, `TickContext`, `TickRecord`, `TestCommand` and
  `GeneratedData` (handoff). T1 re-validates against G03 as built.

### Re-validate first

Decision 11 (2026-12-22) ended the first series with the ECS, G01 to G03. Before a task of this plan
starts, run the `revalidate-plan` skill over it against the ECS as built, and ask of each task
whether it belongs to the series then open, as the README's "What belongs in this series" asks it of
the ECS. Known already:

- **What G03 no longer gives.** It has test kinds and components alone: no `Ship`, `Motion`,
  `spawn_ship` or `despawn(commands, id)` (G08, "Taken from G03"); no `SessionState`, `session` or
  `session_mut`; no `SeatId`, `seat.rs` or `Origin::Seat`; no `serde`; no `generated` argument or
  `TickContext::generated`; no `NoGeneration`, `begin_tick_with` or `Scenario::edit`. `Consumes`
  above names each. T1 therefore adds `SeatId` and `Origin::Seat { seat, client }` rather than
  reshaping them, and `SessionState`, one saved, hashed value after the queue (R4.14), which joins
  `GameSnapshot` through its patterns with no `..`.
- **The rate's rules come here** (L12.5). G03's command is `SetRate { to }`, which applies from
  every origin and is refused at the clock window's end alone. T2 adds R3.7's `from` and
  `Rejection::RateChanged { current }`, so that a stale raise is refused, a stale lowering applies
  and the current rate is a no-op; that `External` never sets it; the Captain's authority; and who
  may pause.
- **The session is generic without a ship.** Of these tasks only T1, T2, T7 and T9 name a ship, a
  seat or a system; the thread, its inbox, the pacer, the overload law, shutdown and outside sources
  (T3 to T6, T8, but T3's crew watch) can be built and tested on G03's test kinds, so a server's
  series that opens before the physics engine starts with them.
- **Generated data** (L12.6). G03.T8 is built and held on a branch of its own, not landed. The first
  plan that reads the generator lands it, with the `&dyn GeneratedData` argument of `begin_tick` and
  `finish_tick`, `TickContext::generated` and a reader that panics for scenarios that read nothing.
- **T7.a.i's lazy list breaks a rule as written** (G03.T8's lane). The sim-determinism skill, "Order
  independence", allows a value computed on first read only if it draws on no RNG stream and leaves
  `Debug` and `PartialEq` alone, and `GlobalList::build` draws the galaxy's debris from keyed
  streams. Either `DirectGeneration`'s constructor takes a built list, which needs no exception, or
  the skill's text is widened first; if it stays lazy it is a `OnceLock`, with a hand-written
  `Debug` and a bit-exact test.
- **T7.b's checks need the full potential** (the same lane). `placement::resolve` answers feature
  members and systems near the centre differently on a galaxy without its kinematic tables, so
  `cached_generation_answers_as_direct_generation`, and every other check of a cached reader,
  builds its galaxy `with_full_potential`, as the server's is, and not only from G09.T2.
- **The server's `testing` dev-dependency** on the game (R6.7) is there already: G03.T12 added it, so
  that the workspace's Clippy and `just bench` build the tick bench.
