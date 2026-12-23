# Plan G08: Rails, Fine and Coarse, with promotion

- **Status:** a later series, the physics engine's (Decision 11, 2026-12-22; L12.11). The plan is
  kept as written and no task of it starts until that series opens. What it says of G02 and G03 is
  of before that decision: [Re-validate first](#re-validate-first), at the end, lists what changed.
- **Milestones:** two, each separable into a plan of its own (R1.2): **G08-M1**, Rails, Fine and
  promotion (T1–T7), with step 7's acceptance, then **G08-M2**, Coarse (T8–T9), with step 8's, of
  the spec's
  [Suggested order of attack](../../brainstorming/game-simulation-ecs.md#suggested-order-of-attack).
- **Depends on:** [G03](03-the-game-skeleton.md), [G05](05-saves-and-replays.md) (load identity,
  migrations) and [G06](06-views-and-diffs.md) (craft records), as built, with G02.T11's rows
  (R6.2), and [G07](07-the-session-protocol.md) for T2.b (R4.26); through G03, G02's store, and
  G04's crew and placement.
- **Specification sections covered** (in
  [the specification](../../brainstorming/game-simulation-ecs.md), "spec" below): "Levels of
  fidelity"; in "The schedule and the tick", Fine's lattice levels, "Rails between events",
  "Fidelity tiers", promotion and demotion, "Time compression"; "Motion as segments" for Coarse
  and Fine craft; the asks table's `planned_path`; steps 7 and 8. **Settles** two gaps of "Open
  questions": how far a craft without a plan caps the rate (Design note 9), and whether a crewed
  ship flying a plan is on Rails or Fine (Design note 7).

## Goal

When this plan is done every craft moves in one of three tiers, chosen from state alone with
hysteresis: Rails (a Kepler coast about its frame's body, linear in the galactic frame, or a plan's
chain of integrated burns and coasts, changed only at events), Coarse (stepped on the grid G) or
Fine (sub-stepped at 15.625 ms ÷ 2ᵐ). A promotion takes the rails' own state, bit for bit; a
demotion folds into osculating elements. A craft flying a plan is on Rails at every rate; while one
manoeuvres without a plan the rate is capped, at 10× for Fine and 1,000× for Coarse. A held test
system shows constant-input systems as closed forms, so at 100,000× nothing is stepped. Craft cross
body frames at events; server and client evaluate each segment alike; forces come through the
flight model's seam, filled by a test field.

## Scope and non-goals

In scope: what Goal lists, with the test field and inputs, the client's evaluation of each segment
kind in the task that first sends it (R4.20), the bench's 100,000×, Fine and Coarse cases, and
goldens and load identity across every tier change.

Not here: the flight model (Decision 4: third bodies, the indirect term, J₂, attitude, control
laws, the flight computer's drops of the rate), for which `TestField` and the test inputs stand
in; proper time and history (G09); demotion to Seed (G10); sensors; a frame change between a
system and the galactic frame, which at sublight speeds takes centuries (R3.22); ballistic rounds
as event records; the pool's fork-join.

## Provides

Sketches, under `crates/hyperion-game/src/` unless named; every type derives what `rust-dev.md`
asks, and every saved one serde under G05's strict schema and `Canonical`.

```rust
// motion/mod.rs (G03's), extended
pub enum Motion { Rails(Segment), Coarse(Stepped), Fine(Stepped, FineLevel) }
pub struct Stepped { state: State, coasting_since: Option<UniverseTime>, close_action: bool }
// motion/segment.rs (G03's Linear), extended
pub enum Segment { Linear(LinearSegment), Kepler(KeplerSegment), Integrated(IntegratedSegment) }
impl Segment { pub fn state_at(&self, t: UniverseTime) -> State; pub fn frame(&self) -> Frame;
    pub fn start(&self) -> UniverseTime; pub fn valid_until(&self) -> Option<UniverseTime>; }
// motion/kepler.rs: orbit(), mu() and frame() for G09's τ
pub struct KeplerSegment { frame: Frame, orbit: Orbit, start: UniverseTime, valid_until: … }
impl KeplerSegment { pub fn fold(state: &State, mu: GravitationalParameter)
    -> Result<Self, FoldStateError>; }
pub enum FoldStateError { Radial, NotFinite, Unrepresentable } // the other two InvertStateErrors
// motion/integrated.rs: cubic Hermite, exact at nodes; galactic nodes relative to `origin`
pub struct IntegratedSegment { frame: Frame, origin: Option<GalacticPosition>, nodes: Vec<Node> }
pub struct Node { time: UniverseTime, position_m: [f64; 3], velocity_m_s: [f64; 3] }
// motion/set.rs: the one path for every write of a craft's Motion, which G09 and G10 extend
pub fn set_motion(world: &mut World, ctx: &mut TickContext<'_>, craft: EntityId, motion: Motion);
pub fn after_step(world: &mut World, ctx: &mut TickContext<'_>, craft: EntityId, potential: f64);
pub fn system_position(g: &dyn GeneratedData, m: &Motion, t: UniverseTime)
    -> Result<Option<SystemPosition>, ResolveSystemError>;          // Ok(None): galactic alone
// motion/integrate.rs: the flight model's seam
pub trait ForceModel { fn acceleration(&self, frame: Frame, at: StageTime,
    position_m: [f64; 3], velocity_m_s: [f64; 3], thrust_m_s2: [f64; 3]) -> [f64; 3];
    fn potential_m2_s2(&self, frame: Frame, at: StageTime, position_m: [f64; 3]) -> f64; }
pub struct StageTime { pub base: UniverseTime, pub offset_s: f64 }
pub struct TestField<'g> { generated: &'g dyn GeneratedData }   // frame body's point mass
pub fn rk4_step(force: &impl ForceModel, state: &State, thrust_m_s2: [f64; 3], h: Span) -> State;
// lattice.rs (G03's), extended
pub struct FineLevel(u8);           // m in 0..=3: G03's LatticeLevel 6 + m, TICK_SLOT ÷ 2^m
// motion/tier.rs
pub enum Tier { Rails, Coarse, Fine }  pub fn tier_for(inputs: &TierInputs, current: Tier) -> Tier;
pub struct TierInputs { /* manoeuvring, flying_plan, crewed, close_action, dwell_over: bool */ }
pub fn rate_ceiling(world: &World) -> TimeRate;
pub const FINE_RATE_CEILING: TimeRate; pub const COARSE_RATE_CEILING: TimeRate; // 10×, 1,000×
pub const DEMOTION_DWELL: Span;           // 10 s
pub const CLOSE_ACTION_RADIUS_M: f64;     // 1.0e5, entered at CLOSE_ACTION_ENTRY = 0.9 of it
// G08's group (R2.11), `motion_tiers: MotionTiers for craft` (G03's `sets { craft: [Ship] }`,
// R7.3): starting values by G02's `Attach` (O1); `MotionEvents` in its `out_of_rows { }` (R6.2);
// `scratch { candidates, nodes }`
pub struct TestThrust { accel_m_s2: [f64; 3], level: FineLevel, from, until } // OFF by default
pub struct FlightPlan { ahead: Vec<Segment> }          // after the current Rails segment
pub struct MotionEvents { segment_end: Option<Handle>, crossing: Option<Handle>,
    dwell_end: Option<Handle>, thrust: [Option<Handle>; 2] } // Handle = EventHandle<EventTime>
pub struct TestBurn { start: UniverseTime, end: UniverseTime, accel_m_s2: [f64; 3] }
pub const PLAN_STEP_LIMIT: u32 = 4_096;
pub fn planned_path(motion: &Motion, plan: &FlightPlan) -> Option<Arc<[State]>>; // ≤ 256 poses
// held.rs (new): a ship system's closed form; value_at(t), crossing(), reanchor(t, rate_per_s)
pub struct HeldScalar { value: f64, rate_per_s: f64, reference: UniverseTime, threshold: f64 }
pub struct TestDrain { /* Held(HeldScalar) | Stepped { value, law: DrainLaw } | Empty */ }
pub enum DrainInput { Constant { rate_per_s: f64 }, Varying { law: DrainLaw } }
pub struct DrainLaw { coefficients: [f64; 4] }   // a cubic in seconds since its anchor, Horner
// G03's homes for test items (R3.23), extended; `Server` origin only
TestCommand::{Thrust { craft: Id<Ship>, thrust: TestThrust },
    Plan { craft: Id<Ship>, burns: Vec<TestBurn> }, Drain { ship: Id<Ship>, input: DrainInput }}
TestEvent::{ThrustStart, ThrustEnd}(EntityId)
GameEvent::{DwellEnd, FrameCrossing, HeldThreshold}(EntityId) // G03's SegmentEnd flies a plan
Rejection::{AboveRateCeiling { ceiling: TimeRate }, PlanTooLong { steps: u32 }, PlanInvalid,
    ClockWhileStepped}
// generated.rs, provided over G04's planetary_system: Ok(None) the galactic frame alone
fn frame_gm(&self, frame: Frame) -> Result<Option<GravitationalParameter>, ResolveSystemError>;
fn body_state(&self, body: BodyId, t: UniverseTime)
    -> Result<Option<(SystemPosition, SystemVelocity)>, ResolveSystemError>;
fn body_frame_candidates(&self, frame: Frame, t: UniverseTime, at: &SystemPosition,
    into: &mut Vec<BodyFrameCandidate>) -> Result<(), ResolveSystemError>;
pub fn open_track(segment: &KeplerSegment) -> Option<[State; 64]>;  // motion/kepler.rs; open only
// view/craft.rs (G06's): CraftRecord gains planned_path: Option<Arc<[State]>> (T4.b)
// testing.rs: points_visited(); scenarios tiers, plans, coarse, compression in scenarios()
```

Elsewhere: in `crates/hyperion-protocol/src/scene.rs`, G06's growing `CraftSegmentDto` gains
`Kepler { orbit: OrbitDto }`, `Open { orbit: OpenOrbitDto, track: Vec<KinematicsDto> }` and
`Integrated { origin, nodes: Vec<KinematicsDto> }`, with `OpenOrbitDto` (pericentre, eccentricity,
three angles, time of pericentre, μ); `SceneStateDto` and `SceneNotificationDto` gain
`ship_segment: Option<CraftSegmentDto>`, optional and skipped when absent (R6.1); G07's
`RejectionCodeDto` gains `above_rate_ceiling`. The server's `Ship::velocity_m_s` takes `t`
(`scene/mod.rs:56`). The client's `lib/scene/craft.ts` gains `poseAt(pose, segment, t)`, read by
`viewCraft`, `predictedPath` and `shipObserver` (`lib/scene/apparent.ts:286-300`).

## Consumes

- **G02:** `Column`, `Mut`, joins in ID order; `EventQueue`'s `schedule`, `cancel`,
  `cancel_owned` (R2.7); `EventHandle<K>` with serde and `Canonical` (R4.13); `columns!` with its
  `out_of_rows { }` (T11, R6.2) and `scratch { }` sections, `Scratch`, `Attach` (O1); syncs.
- **G03:** `Game`, `begin_tick`, `finish_tick`; `World`, `Ship`, `Id<Ship>`, `Frame`; `spawn.rs`'s
  `spawn_ship` and `despawn(commands, id)` (R3.34, R6.7); `Motion`, `Segment::Linear`, `State`,
  `FramePosition`; `TimeRate`, `TICK_SLOT`, `GRID_G`, `LatticeLevel`, `Lattice` and the walk (its
  notes 4 and 5), which G08 extends (R4.22); `EventTime`; `TickContext::{schedule, cancel,
drop_rate, session}`; `SessionState` (R4.14); `SetRate`, `Rejection`, a command's effect at a cut
  (its note 7); `Command::Test`, `GameEvent::Test` (R3.23); `GameEvent::SegmentEnd`;
  `GeneratedData`, `DirectGeneration`; `PLAY_VERSION`; `testing::{Scenario, scenarios,
assert_runs_agree}`, the replay goldens; `benches/tick.rs`.
- **G04:** `Crew::is_crewed` in `SessionState`; `Origin::Server`, `NotFromServer`; `Place` and its
  clock (R3.10); `GeneratedData::planetary_system`, `CachedGeneration`; `SessionShip`.
- **G05:** `SNAPSHOT_FORMAT`, `Migrations::CURRENT` and a step per schema change, a step reading
  the tree's queue or scheduling from its next `EventSeq` (G05 note 3); the format goldens;
  `assert_load_identity` over `scenarios()`.
- **G06:** `CraftRecord { key, motion }`, its rebuild from `Motion`'s change ticks, `scene_craft`,
  `SceneCraftDto`, `CraftSegmentDto`; the rebuild in the tick bench; `tests/session_views.rs`.
- **G07:** `RejectionCodeDto` and the exhaustive conversion of `Rejection` (R4.26).

## Design notes

1. **Encke on Rails, Cowell under thrust, through a test field.** A coast is the osculating Kepler
   orbit about the frame's body plus integrated perturbations, and thrust a fixed-substep
   integration (single-player-experience.md:232-236): so a coasting craft's segment is that orbit,
   Encke's reference, exact under two-body gravity at any rate, while Fine, Coarse and a plan's
   burns integrate the whole state (Cowell), thrust making Encke's deviation grow at once. Forces
   come through `ForceModel`, whose one implementation, `TestField`, is the frame body's point mass
   (none in the galactic frame) plus the test thrust, one field for every tier. Third bodies, the
   indirect term (`planetary/body_frame.rs:20-22`) and J₂ are the flight model's.
2. **A Kepler segment is the sim's `Orbit`.** Bound, or open from e = 0.9999, folded by
   `elements_from_state` (`orbit/state.rs:137`): the bodies' record extended to craft (spec:504-507,
   `crates/hyperion-protocol/src/planetary.rs:114-134`). It is saved as the inputs of the
   constructor that built it (`KeplerElements::from_semi_major_axis` with the reduced mean anomaly
   at the epoch, or `OpenOrbit::new`) and reloads bit for bit: the period is recomputed by the same
   expression and `reduce_to_turn` keeps an angle in [0, 2π) (`orbit/orientation.rs:135-147`).
   `InvertStateError`'s other two variants map to `Unrepresentable`; a state that does not fold
   stays stepped, its dwell restarted. In the galactic frame a fold is linear.
3. **Fine levels stop at m = 3.** `UniverseTime` counts whole nanoseconds, and 15.625 ms ÷ 2ᵐ is
   2^−(6+m) s, whole only while 2^(6+m) divides 10⁹ = 2⁹ · 5⁹: sub-steps of 15.625, 7.8125,
   3.906 25 and 1.953 125 ms, G03's levels 6 to 9. A craft's level comes from its state (its test
   thrust's level, else the one it was promoted at; the flight model adds criteria), is re-chosen
   only at a level-0 point, so every sub-step lands on the lattice, and is saved in `Motion::Fine`.
   RK4's half-step times are not whole nanoseconds, so a force reads `StageTime`, a lattice time
   and an `f64` offset.
4. **One fixed integrator.** Classical RK4: no adaptivity, no tolerance stop, every vector sum in
   x, y, z order and every stage's terms in a written order, no `mul_add`, `min` and `max` through
   `hyperion_base::math` (R4.29), the thrust held over a step. Fine steps at its level, Coarse at G
   (1 s), a plan's burns at 2ᵏ s (note 8). A step that straddles a motion event of its craft (its
   thrust's start or end, its dwell's end; no other kind, so G09's do not) is split there
   (spec:481-482). Each step ends in `after_step`, with the potential beside the acceleration, for
   G09's τ. In the galactic frame it steps displacements from the step's start, applied by
   `GalacticPosition::translated`.
5. **Promotion is exact by construction, and no tier change is structural.** A promotion makes the
   stepped state the segment's own `state_at(t)` at the promoting event's time or the command's
   effect time (G03's rule after a cut), and steps from there: nothing at the old tier is owed, and
   the state equals the rails bit for bit (step 7). Coarse and Fine trade at points of G, where both
   are held, by copying the state. A tier change is a value of `Motion` (spec:493-495), a stepped
   craft's time is its state's `at` (no G03 `HeldAt` row), and G08's group is attached to every
   craft (`for craft`, R7.3) with its starting values by G02's `Attach` (O1), so nothing here is
   structural and every change is visible at once (R2.8). Its temporaries (the crossing search's
   candidates, a plan's nodes as they are integrated) are its group's `Scratch` (O1).
6. **Demotion after a dwell, folded.** A stepped craft that stops manoeuvring demotes after
   coasting for `DEMOTION_DWELL`, 10 s, at a `DwellEnd` event, its step split there: the time-side
   twin of the scene's Schmitt band (`crates/hyperion-server/src/scene/core.rs:59`), so a train of
   thrust pulses folds no elements between pulses. The fold is note 2's: exact to the inversion's
   rounding, not bit for bit, which the spec asks of a promotion only (spec:518-520).
7. **A crewed ship flying a plan is on Rails (gap 2),** at every rate: (a) results must not depend
   on the rate (spec:482-483), so no tier follows it, and compression's main case, a crewed cruise
   burn (single-player-experience.md:129-139), needs Rails at 100,000×, where a tick holds 100,000
   Fine sub-steps; (b) burns under compression are the flight computer's, flown to a plan, and
   manual inputs are ignored above 10× (`:134-135`), as KSP's rails warp leaves a vessel
   uncontrollable (<https://ksp-kos.github.io/KOS/structures/misc/timewarp.html>, read 2026-12-11);
   (c) the crew loses nothing: a Rails segment is exact at any time and frame rate. A manoeuvre
   without a plan (a test thrust, later the stick) cancels the plan and promotes at once (note 5);
   a plan given to a thrusting craft turns its thrust off and cancels the thrust's events.
8. **A plan is integrated once, when it is accepted.** `TestCommand::Plan`'s burns become
   `IntegratedSegment`s and its coasts Kepler folds of each burn's end, held in `FlightPlan` and
   flown by G03's `SegmentEnd`, one scheduled at a time; the current segment is the first coast. A
   burn steps 2ᵏ s between points of G whose index is a multiple of 2ᵏ, k ∈ 0–10, the largest
   with 2ᵏ ≤ √(r³ ÷ μ) ÷ 256 at the step's start, rising only at a multiple of the larger: 2 s in
   low Earth orbit, 1,024 s between planets. Its first and last steps are split at its start and
   end, and its nodes cut into segments of at most 64 (note 14). `PLAN_STEP_LIMIT`, 4,096 steps a
   plan, bounds an acceptance's work (Principia's "maximal step count per segment",
   <https://github.com/mockingbirdnest/Principia/wiki/Concepts>, read 2026-12-11); a longer plan
   is rejected. The nodes are saved, since the segment is the craft's truth, and every write of
   `FlightPlan` writes `Motion` too, so G06's rebuild from `Motion` sees it.
9. **How far a craft without a plan caps the rate (gap 1).** While any craft is Fine, to 10×
   (`FINE_RATE_CEILING`); else while any is Coarse, to 1,000× (`COARSE_RATE_CEILING`); else
   100,000×. (a) The tiers present are state, so results stay independent of the rate; (b) step 8
   runs Coarse at 1,000× (spec:766-767), at most 16 points of G a tick, against 157 at 10,000× and
   1,563 at 100,000× (spec:523-524), whose cost G01's E3 measures for ten uncapped Coarse craft; (c)
   Fine at 10× is at most 10 × 2ᵐ ≤ 80 sub-steps a tick, where manual flight stops
   (single-player-experience.md:134), as KSP's physics warp stops at 4× (kOS, above); (d) a fixed
   figure a tier tells the crew why. A step budget over the stepped craft was rejected: the crew's
   choice would move as unseen craft start and stop manoeuvring, and it needs a per-step cost only
   the flight model has. The ceiling only lowers: a tier change that puts it below the rate drops
   the rate to it then, ending the tick (spec:471-474), and it never raises the rate as it lifts. A
   `SetRate` above it is rejected `AboveRateCeiling`, the last of R3.7's checks, its wire message
   naming it (R3.24).
10. **The tier rule.** `tier_for` reads state alone (R2.4: values, never change stamps):

    | The craft                                               | Tier   |
    | ------------------------------------------------------- | ------ |
    | Coasting with its dwell over, or flying a plan          | Rails  |
    | Manoeuvring without a plan, crewed or in close action   | Fine   |
    | Manoeuvring without a plan otherwise (from G08-M2 only) | Coarse |

    A stepped craft that stops manoeuvring keeps its tier until its dwell is over. Crewed is
    `ctx.session().crew().is_crewed()` for the session's ship (G04, R4.14), from logged seat
    commands (spec:520-521); no other craft is. Close action is a Schmitt band about the crewed
    ship, in the same system: entered at 0.9 × `CLOSE_ACTION_RADIUS_M`, left above it, checked at
    points of G (spec:497-499), its side saved in `Stepped`; 100 km is a placeholder for the combat
    and AI plans. A coasting craft in the band stays on Rails: under the test field its two-body
    coast is exact, and whether it steps there is the flight model's and the combat plans' (Risks).
    G08-M1 has no Coarse row: every craft manoeuvring without a plan is Fine.

11. **One path for `Motion`, and events with owners** (R2.7). Every write of a craft's `Motion` (a
    segment, a tier, a frame, G04's `Place` from T2.a, R4.21) goes through `set_motion`, which
    cancels by handle the events its old segment scheduled, schedules the new one's with the craft
    as owner, and is where G09 folds τ and G10 replans (their asks; R2.4 rules out finding writes
    by stamps). `MotionEvents` keeps the handles, each an `EventHandle<EventTime>` saved with the
    column and restored as IDs are, a stale one cancelling nothing (R3.31, R4.13), and out of
    G10's rows, since a scratch spawn's `EventSeq`s differ (R6.2). A despawn or G10's demotion
    cancels by owner. `Place`'s `cancel_owned` goes, so G09's fold survives it. T2.a's migration
    step fills each craft's `segment_end` from its own `SegmentEnd` in the saved queue, and T5's
    its `crossing` with the re-check it schedules, so a save from before them cancels those events
    at its next write. As a guard against any orphan a later migration makes, a motion event's
    handler acts only if the event's handle is the one `MotionEvents` holds for its kind.
12. **Frame crossings within a system** (R3.22). A craft's frame follows `select_body_frame`
    (`planetary/body_frame.rs:207`), entered at 0.9 of a Hill radius and left above 1. On a Rails
    coast the rule is evaluated at 64 even times over its span, or over a horizon of one period, at
    most a day, and the first change is bisected on whole nanoseconds into a `FrameCrossing` event
    (with none, a re-check at the horizon); a stepped craft's frame is a threshold check at points
    of G. At a crossing the state is translated by the origins' `body_state`s and folded about the
    new body. Candidates are the frame body, its parent, satellites and siblings, with
    `planetary::derive::limits::hill_radius`. Under the test field a crossing is a patched conic;
    under n-body it changes only rounding (`body_frame.rs:6-11`). A plan keeps the frame it was
    integrated in; checks resume on its last coast. T5's migration step schedules a re-check at the
    snapshot's `now` for each saved Rails coast, from the queue's next `EventSeq` (G05 note 3), and
    records its handle in the craft's `MotionEvents::crossing` (note 11).
13. **Held systems** (spec:527-529). A system with constant inputs holds a `HeldScalar` in closed
    form, its threshold a `HeldThreshold` event at the first whole nanosecond at which `value_at`
    is at or past it (the root rounded up, then moved by one while `value_at` disagrees, at most
    two evaluations), and is stepped on G only while its input varies. A new input is its writer's
    replan, never a stamp (R2.4): the command that changes it re-anchors it at its effect time.
    `TestDrain` shows it, held under `DrainInput::Constant`, stepped under `Varying` (a polynomial
    law, no transcendental), the walk visiting G while one is stepped (R4.22). With all held and
    every craft on Rails the walk visits no lattice point (spec:533-534), as the 100,000× case
    counts.
14. **Both sides evaluate a segment** (spec:592-593; R4.19, R4.20, R6.1). G06's record holds the
    craft's `Motion`, so a Fine craft's record changes every tick (its 64 Hz sample) and a Coarse
    craft's at each new point of G; `scene_craft` sends a stepped craft's held state, no segment.
    The client's `poseAt` gives a position and a velocity: a bound Kepler coast's through
    `lib/orbit.ts`'s `stateAt`, as bodies are drawn, and an integrated segment's, whole since a burn
    is cut into segments of at most 64 nodes, by the game's Hermite in the same order. An open
    coast, which the client cannot propagate (`lib/orbit.ts:26-27`), carries in its segment a track
    of 64 poses, and `poseAt` fills between poses by cubic Hermite on their positions and
    velocities. The poses are spaced in the true anomaly at Δν = (384 × 1 mm ÷ r)^¼, r the radius at
    the pose before (a fourth root by two `sqrt`s), so the fill's error, about r Δν⁴ ÷ 384, stays
    near 1 mm: 0.015 rad at a 7,000 km pericentre, the poses closing up there as the bodies' tracks
    do (`crates/hyperion-protocol/src/planetary/requests.rs:257-258`). Its `valid_until` is the 64th
    pose's time, at most a day on, where G03's `SegmentEnd` renews it on the same orbit with the
    next track, so a close pass renews it every few minutes. The track rides in
    `CraftSegmentDto::Open`, not in `planned_path` as R4.20 words it (amended by R7.1), so that
    R6.1's `ship_segment` places an own ship on an open coast, and `planned_path` stays a plan's
    chain, which R11's sweep takes unwidened (Risks). Each kind is checked against a golden of the
    game's states, within 1 mm since `Math` is not `libm`, as `frames.test.ts` reads
    `frame/body_frames.golden`. The scene sends the own ship's segment as `ship_segment` with
    `ship`, absent for a stepped ship, and `shipObserver` places the ship through `poseAt` when it
    is present, so the observer every body is drawn from is on the server's curve. `planned_path`
    (T4.b) is a plan's chain from its current segment's start, so it changes only with `Motion`: at
    most 256 exact poses, each segment's ends among them, the last coast to one period or a day.
15. **Test inputs** (R3.23). `TestCommand::{Thrust, Plan, Drain}` and `TestEvent::{ThrustStart,
ThrustEnd}` sit in G03's homes, `Server` only, logged and replayed with no wire form; their
    columns are real, off or empty in live sessions, so a test build's world and hash equal the
    server's. `Place` (R3.10, R4.21) writes through `set_motion`, turns the thrust off and empties
    the plan, keeping its linear segment so R03's scene tests stand; with a clock it is refused
    `ClockWhileStepped` while a craft is stepped or on a plan, and re-anchors each held drain at the
    new time, its value kept.

## Tasks

Game suites are `#[cfg(test)]` modules under `src/` (R3.37, R4.11): a filter runs as
`cargo test -p hyperion-game <filter>` and "on wasip1" as
`just _wasip1 nextest run --target wasm32-wasip1 -p hyperion-game -E 'test(/<filter>/)'`. A client
check runs as `pnpm --filter hyperion exec vitest run src/renderer/src/lib/scene/craft.test.ts`.

### G08-M1: Rails, Fine and promotion

#### G08.T1.a Kepler segments, the force seam and the integrator

Size M. `motion/{kepler,integrate}.rs`: `KeplerSegment`, `fold`, its saved form (note 2; its
`Canonical` is T1.b's, L11.1), `open_track`, not yet a `Segment` variant; `ForceModel` with its
potential, `StageTime`, `TestField`, `rk4_step` (notes 1, 4); `system_position`;
`motion/hermite.rs`, the cubic Hermite that the track's test and T4.a.i's segment share.
`generated.rs`: `frame_gm` (a system's stars' total mass, or a body's), `body_state`
(`PlanetarySystem::state_at`, `planetary/system.rs:2646`) and `body_frame_candidates`, provided over
G04's `planetary_system`, `Ok(None)` for the galactic frame alone; an `Err` is a broken invariant,
and the walk panics naming it ("a craft's frame resolves, R7.2"), since G04's `Place`, the one way a
craft enters a system, is refused `FrameUnavailable` when the frame does not resolve.

- Tests: `motion::kepler`: `a_kepler_segment_states_what_its_orbit_gives`,
  `folding_a_state_reproduces_it_to_the_inversion_s_rounding`, `a_radial_state_is_not_folded`,
  `a_kepler_segment_reloads_bit_for_bit` (bound and open, `assert_same_bits`),
  `an_open_track_s_fill_stays_within_1_mm` (each interval's midpoint against the exact orbit, a
  7,000 km Earth flyby at v∞ 3 km/s). `motion::integrate`:
  `rk4_keeps_a_circular_orbit_s_energy_over_a_period` (1 s steps, relative drift under 10⁻¹⁰),
  `an_rk4_step_depends_on_its_inputs_alone`, `the_galactic_frame_has_no_field`. `generated`:
  `direct_body_states_are_the_sim_s`, `a_moon_s_candidates_are_its_planet_its_siblings_and_itself`,
  `an_unresolved_frame_is_not_the_galactic_frame`.
- Accept: `motion::` and `generated` pass natively and on wasip1; `just ci` passes.

#### G08.T1.b Kepler coasts on Rails, sent and drawn

Size M. `Segment::Kepler` (R4.19), with `KeplerSegment`'s canonical walk (note 2):
`CraftSegmentDto::{Kepler, Open}` (the open coast with its track), `OpenOrbitDto`, `scene_craft`'s
arms, `SessionShip`'s position on a Kepler coast; an open coast's `valid_until` at its track's end,
renewed on its orbit by G03's `SegmentEnd`; `just gen-protocol`; the client's `poseAt` for both,
`viewCraft` taking its position and velocity from it and `predictedPath` reading it (note 14); the
golden `tests/golden/craft/kepler_poses.golden`, a 7,000 km flyby's interval midpoints among its
states. A schema step (G05).

- Tests: `motion::kepler`: `kepler_poses_golden_is_pinned`,
  `an_open_coast_renews_with_its_next_track`. Protocol: `a_kepler_craft_segment_is_pinned`,
  `an_open_craft_segment_is_pinned`. `craft.test.ts`: "places a Kepler craft as the server does"
  (three times, within 1 mm), "places an open coast between its track's poses as the server does"
  (each midpoint of the flyby, within 1 mm), "a Kepler craft's view velocity is the orbit's at the
  frame's time".
- Accept: `motion::kepler` passes natively and on wasip1; `cargo test -p hyperion-protocol
craft_segment` and the client check pass; `just gen-protocol-check` passes; `just ci` passes.

#### G08.T2.a The motion path and Fine sub-steps

Size L, a day. `motion/set.rs`: `set_motion`, `after_step`; G08's group with `MotionEvents`,
attached `for craft` by G02's `Attach` (O1, R7.3) and in its `out_of_rows { }` (R6.2); G03's and
G04's writes of `Motion` (spawn, `SegmentEnd`'s renewal, `Place`) through `set_motion` (note 11,
R4.21); `Motion::Fine`, `Stepped`, `FineLevel`; the walk visits each point of the finest level a
Fine craft holds (R4.22) and steps each at its level in ID order, holding it at the last point at or
before the tick's end; Fine's arms in `scene_craft` and `SessionShip` (R4.19); a schema step whose
migration fills each craft's `segment_end` from its own `SegmentEnd` in the saved queue (note 11).

- Tests: `motion::set`: `set_motion_cancels_the_replaced_segment_s_events`,
  `motion_events_cancel_their_events_after_a_restore`, `a_placement_writes_through_set_motion`,
  `motion_events_are_in_no_row`, `an_older_snapshot_s_segment_end_is_cancelled_by_a_placement`.
  `motion::fine`: `fine_sub_steps_land_on_the_lattice_at_every_level`,
  `a_fine_craft_is_held_at_its_last_point`, `a_cut_tick_leaves_fine_results_unchanged`,
  `a_fine_craft_is_identical_at_1x_and_10x` (every common held point, `assert_same_bits`).
- Accept: `motion::set` and `motion::fine` pass natively and on wasip1; `just gen-protocol-check`
  passes; `just ci` passes.

#### G08.T2.b The test thrust, promotion and the Fine ceiling

Size M. `TestThrust` in G08's group, `TestCommand::Thrust`, `TestEvent::{ThrustStart, ThrustEnd}`;
a Fine step split at them and its level re-chosen at level-0 points (notes 3, 4); a thrust ended
at the first step whose speed would reach c, galactic once G09's `frame_velocity` exists (R6.7);
`Tier`, `tier_for`'s Rails and Fine rows; promotion at the thrust's start (note 5);
`rate_ceiling`, `FINE_RATE_CEILING`, the drop at the promotion's time, `AboveRateCeiling` and
G07's `above_rate_ceiling` (note 9); `Place` turning the thrust off and `ClockWhileStepped` (note
15); `convert/session.rs`'s arms, `AboveRateCeiling` to its code and `ClockWhileStepped` to
`internal` (R4.26, R6.7).

- Tests: `motion::tier`: `a_promoted_craft_s_state_equals_its_rails_at_the_event_bit_for_bit`
  (at 1,000×, the promotion at an event mid-tick: the spike's case, spec:735-736),
  `a_promotion_at_1000x_drops_the_rate_to_10x_and_ends_the_tick_there`,
  `a_fine_step_is_split_at_an_event_of_its_craft`, `a_fine_level_changes_only_at_a_level_0_point`,
  `a_thrust_ends_before_light_speed`, `a_rate_above_the_ceiling_is_rejected_naming_it`,
  `the_ceiling_never_raises_the_rate`, `a_test_thrust_from_another_origin_is_rejected`,
  `an_older_snapshot_opens_with_every_thrust_off`,
  `a_placement_puts_a_thrusting_craft_on_rails_with_its_thrust_off`,
  `a_clock_placement_is_refused_while_a_craft_is_stepped`; protocol:
  `above_rate_ceiling_s_wire_form_is_pinned`; server: G07's `every_rejection_converts`.
- Accept: `motion::tier` passes natively and on wasip1; `cargo test -p hyperion-protocol
above_rate_ceiling` and `cargo test -p hyperion-server every_rejection_converts` pass;
  `just gen-protocol-check` passes; `just ci` passes.

#### G08.T3 Demotion, the ship's segment, and step 7's acceptance

Size M. The dwell, `DwellEnd` and the fold (note 6); `tier_for`'s dwell; a thrust cancelling a
pending dwell; the `tiers` scenario in `scenarios()` (a Kepler coast promoted by a test thrust at
an event mid-tick at 1,000×, cut to 10×, demoted after its dwell), with its replay golden and load
identity; `src/motion/tests/tiers.rs`. The scene's ship (R4.20, R6.1): `Ship::velocity_m_s` takes
`t`; `SceneStateDto` and `SceneNotificationDto` gain `ship_segment`, from `SessionShip`'s
`Motion`, sent with `ship` and absent for a stepped ship; `shipObserver` places the ship through
`poseAt` when it is present; `just gen-protocol`.

- Tests: `motion::tests::tiers`: `a_craft_coasting_less_than_the_dwell_stays_fine`,
  `a_thrust_pulse_inside_the_dwell_folds_no_elements`,
  `a_demoted_craft_s_coast_reproduces_its_state_to_rounding`, `a_radial_coast_stays_fine`,
  `load_identity_holds_across_a_promotion_and_a_demotion` (k ∈ {1, N/2, N − 1}, the promotion
  before N/2 and the demotion after); G03's `replay_hashes_are_pinned_for_every_scenario`. Server
  (`session/seams.rs`, over `crate::testing`, R4.24): `the_scene_draws_a_ship_on_a_kepler_coast`,
  `a_stepped_ship_goes_out_with_no_segment`. Protocol: `a_ship_segment_is_skipped_when_absent`.
  `apparent.test.ts`: "places the own ship on a Kepler coast as the server does" (three times,
  within 1 mm, against `kepler_poses.golden`).
- Accept: `motion::tests::tiers` and `replay` pass natively and on wasip1, with T2.b's first test
  step 7's acceptance as the spec words it; `cargo test -p hyperion-server session::seams`,
  `cargo test -p hyperion-protocol ship_segment` and
  `pnpm --filter hyperion exec vitest run src/renderer/src/lib/scene/apparent.test.ts` pass;
  `just gen-protocol-check` passes; `just ci` passes.

#### G08.T4.a Integrated segments

Two parts, built in order and recorded together here: T4.a.i, a plan's integration, then T4.a.ii,
the segment on Rails, sent and drawn. R4.19's "T4.a" names both.

#### G08.T4.a.i A plan's integration

Size M. `motion/{integrated,plan}.rs`: `IntegratedSegment` with its `origin` and Hermite evaluation,
not yet a `Segment` variant (its `Canonical` is T4.a.ii's, L11.1); the burn's step rule, splits,
64-node cut and `PLAN_STEP_LIMIT` (note 8), as pure functions.

- Tests: `motion::integrated`: `an_integrated_segment_is_exact_at_its_nodes`,
  `its_velocity_is_its_position_s_derivative`, `a_galactic_segment_steps_from_its_origin`.
  `motion::plan`: `a_burn_is_split_at_its_start_and_end`,
  `burn_steps_land_on_the_lattice_at_their_level`, `a_burn_in_low_orbit_steps_at_2_s`,
  `a_plan_past_the_step_limit_is_refused`, `a_plan_integrated_twice_gives_the_same_bits`.
- Accept: `motion::integrated` and `motion::plan` pass natively and on wasip1; `just ci` passes.

#### G08.T4.a.ii Integrated segments on Rails, sent and drawn

Size S. `Segment::Integrated` (R4.19), with `IntegratedSegment`'s canonical walk:
`CraftSegmentDto::Integrated`, `scene_craft`'s and `SessionShip`'s arms, the client's Hermite in
`poseAt`, which also places a ship on a burn (R6.1), and the golden
`tests/golden/craft/integrated_poses.golden` (R4.20); a schema step.

- Tests: `motion::integrated`: `integrated_poses_golden_is_pinned`. Protocol:
  `an_integrated_craft_segment_is_pinned`. `craft.test.ts`: "draws an integrated segment as the
  server does".
- Accept: `motion::integrated` passes natively and on wasip1; `cargo test -p hyperion-protocol
craft_segment` and the client check pass; `just gen-protocol-check` passes; `just ci` passes.

#### G08.T4.b The plan on Rails

Size M. `FlightPlan` in G08's group, `TestCommand::Plan` and its validation (burns ordered, apart,
after the effect time; `PlanInvalid`, `PlanTooLong`, each `internal` in `convert/session.rs`,
R6.7), the chain flown by `SegmentEnd`; a test thrust cancelling a plan and promoting exactly
mid-burn; a stepped craft given a plan put on Rails at once, its thrust off (note 7);
`planned_path(motion, plan)` and `CraftRecord`'s `planned_path` (note 14); `Place` emptying a plan
(note 15); the migration; the `plans` scenario; `src/motion/tests/plans.rs`.

- Tests: `motion::tests::plans`: `a_craft_flying_a_plan_stays_on_rails_at_100000x`,
  `load_identity_holds_across_a_burn`, `a_plan_s_segments_are_flown_in_order_at_their_ends`,
  `a_thrust_mid_burn_promotes_to_the_burn_s_state_bit_for_bit_and_cancels_the_plan`,
  `a_plan_given_to_a_thrusting_craft_turns_its_thrust_off`, `a_placement_ends_a_plan`,
  `a_plan_s_states_are_identical_at_1x_and_100000x`, `planned_path_holds_at_most_256_poses`,
  `planned_path_samples_the_chain_at_exact_states`, `a_craft_without_a_plan_has_no_planned_path`;
  server: `every_rejection_converts`.
- Accept: `motion::tests::plans` passes natively and on wasip1; `cargo test -p hyperion-server
every_rejection_converts` passes; `just ci` passes.

#### G08.T5 Frame crossings within a system

Size M. `motion/frame.rs`: the crossing search on Rails coasts over the group's `Scratch`,
`FrameCrossing` and its re-check, the threshold check at G for stepped craft, the exact
re-expression and the fold (note 12); the guard on motion events' handles (note 11); a schema step
whose migration schedules each saved Rails coast's re-check at the snapshot's `now` and records its
handle in `MotionEvents::crossing` (note 12).

- Tests: `motion::frame`: `a_coast_into_a_moon_s_hill_sphere_changes_frame_at_the_crossing` (to
  the nanosecond, against a scan at 1 s), `a_craft_on_the_band_s_edge_changes_frame_once`,
  `a_stepped_craft_changes_frame_at_a_point_of_g`, `a_plan_s_segments_keep_their_frame`,
  `an_open_coast_rechecks_at_its_horizon`, `load_identity_holds_across_a_crossing`,
  `an_older_snapshot_s_coasts_recheck_their_frame`,
  `an_older_snapshot_s_recheck_is_cancelled_by_a_placement`,
  `a_motion_event_whose_handle_is_not_held_does_nothing`.
- Accept: `motion::frame` passes natively and on wasip1; `just ci` passes.

#### G08.T6 Craft in the session's views

Size S. Server unit tests over `crate::testing` (R4.24), placing and driving craft by `Server`
commands through the universe's `SessionHandle`, in G06's `session/views.rs`.

- Tests: `a_subscriber_sees_a_plan_s_planned_path`, `a_subscriber_sees_a_fine_craft_each_tick`;
  game: `view::craft`'s `a_fine_craft_s_record_changes_every_tick`.
- Accept: `cargo test -p hyperion-server session::views` and `cargo test -p hyperion-game
view::craft` pass; `just ci` passes.

#### G08.T7 Time compression: held systems and the 100,000× case

Size M. `held.rs`: `HeldScalar`; `TestDrain` in G08's group on every ship, `TestCommand::Drain`,
`HeldThreshold`, the walk's visit of stepped drains, the re-anchor at `Place`'s clock (notes 13,
15); `testing::points_visited`; the migration. The `compression` scenario (ten Rails craft, five
coasting and five on two-burn plans, ten held drains), which G09 extends with its observer
(R1.9), and in G03's tick bench `tick/compression_100000x` over it and `tick/fine_10x` (ten Fine
craft at level 3, 800 sub-steps a tick).

- Tests: `held`: `a_held_drain_s_threshold_fires_at_its_exact_time`, `a_held_drain_is_reanchored`,
  `a_varying_drain_is_stepped_on_g_and_a_constant_one_is_not`,
  `a_clock_placement_keeps_a_held_drain_s_value`,
  `at_100000x_with_everything_held_no_lattice_point_is_visited`.
- Accept: `held` passes natively and on wasip1; `cargo bench -p hyperion-game --features testing
--bench tick -- compression_100000x` and `-- fine_10x` run on a pod, their figures recorded
  under Risks with the pod's CPU model and load (R1.10); `just ci` passes.

### G08-M2: Coarse

#### G08.T8.a Coarse on G, and being crewed

Size M. `Motion::Coarse`, stepped at points of G in ID order before the systems (spec:496-498),
the walk visiting G while a craft is Coarse (R4.22), split at its events, held; `tier_for`'s
Coarse row, crewed through `TickContext::session()` (note 10); Rails, Coarse and Fine promotions
and demotions (notes 5, 6); `COARSE_RATE_CEILING`; Coarse's arms in `scene_craft` and
`SessionShip`; a schema step; `src/motion/tests/coarse.rs`; the `coarse` scenario whole, with its
replay golden: an uncrewed craft in a body's frame, thrusting from 17.3 s to 2,000.7 s, off the
lattice so steps split, and again from 2,900.3 s to 3,100.9 s.

- Tests: `motion::tests::coarse`: `an_uncrewed_craft_manoeuvring_without_a_plan_is_coarse`,
  `a_crewed_one_is_fine`, `a_crewed_ship_flying_a_plan_stays_on_rails`,
  `releasing_the_last_seat_turns_a_manoeuvring_fine_craft_coarse_at_a_point_of_g`,
  `coarse_steps_land_on_g_and_split_at_events`, `a_coarse_craft_at_100000x_drops_the_rate_to_1000x`,
  `a_promotion_from_rails_to_coarse_is_exact`, `load_identity_holds_across_rails_coarse_and_fine`.
- Accept: `motion::tests::coarse` and `replay` pass natively and on wasip1; `just
gen-protocol-check` passes; `just ci` passes.

#### G08.T8.b The close-action band

Size S. The band about the crewed ship at points of G, Coarse and Fine trading there, its side in
`Stepped` (note 10); the migration.

- Tests: `motion::tests::coarse`: `a_coarse_craft_entering_the_crewed_ship_s_band_turns_fine`,
  `it_turns_coarse_again_only_beyond_the_band`, `a_craft_on_the_band_s_edge_changes_tier_once`,
  `a_coasting_craft_in_the_band_stays_on_rails`,
  `a_coarse_craft_s_record_changes_only_at_a_new_point_of_g`.
- Accept: as T8.a's.

#### G08.T9 Step 8's acceptance and the Coarse bench

Size S. Over T8.a's `coarse` scenario, unchanged, the two runs and the bench group
`tick/coarse_1000x` (ten Coarse craft, 160 steps a tick).

- Tests: `motion::tests::coarse`: `after_an_hour_a_coarse_craft_is_identical_at_1x_and_1000x`,
  `#[ignore = "slow: an hour of game time at 1×"]` (to 3,625 s: 232,000 ticks at 1×, 232 at
  1,000×, every common held point compared with `assert_same_bits`), and the same to 625 s
  (40 ticks at 1,000×), `after_625_s_a_coarse_craft_is_identical_at_1x_and_1000x`, in `just ci`.
- Accept: `motion::tests::coarse` passes natively and on wasip1; `just test-slow` and
  `just test-wasm-slow` pass the hour on a pod, step 8's acceptance as the spec words it; the
  bench as T7's, for `coarse_1000x`; `just ci` passes.

## Verification

Every task's acceptance passes: step 7's checks are T2.b's bit-for-bit test and T3's load
identity across a promotion, step 8's is T9's hour, natively and on wasip1, as the spec words
them. The replay goldens of `tiers`, `plans` and `coarse` pin RK4, the folds and the event order
across targets, the pose goldens pin what the client draws, and load identity covers every tier
change, a burn and a crossing. The bench cases sit in G03's bench, so the owner's run on the
minimum machine (R1.10) includes them if taken after T9.

## Generator and play versions

No task changes generated output; `GENERATOR_VERSION` stays. G08 reads the sim and opens no
stream, so it reserves no tag.

- `PLAY_VERSION` is bumped, with `just bless`, by T2.a (G08's group enters the canonical walk),
  T2.b (`TestThrust`), T3 (a thrust's craft now demotes), T4.b (`FlightPlan`), T5 (crossings move
  Rails craft), T7 (`TestDrain`), T8.a (uncrewed craft turn Coarse, the `coarse` scenario and its
  golden) and T8.b (the band). T1.a, T1.b, T3's wire field, T4.a.i, T4.a.ii, T6 and T9 change no
  play output.
- `SNAPSHOT_FORMAT` gains a migration step and a format golden (G05 Design note 3) in T1.b (the
  Kepler variant), T2.a (Fine; `MotionEvents`, each `segment_end` from the saved queue), T2.b
  (`TestThrust` off), T4.a.ii (the integrated variant), T4.b (`FlightPlan` empty), T5 (each Rails
  coast's re-check scheduled at the snapshot's `now`), T7 (`TestDrain` empty), T8.a (Coarse) and
  T8.b (`close_action` false).
- Reserved: the events `DwellEnd`, `FrameCrossing`, `HeldThreshold`, the test events
  `ThrustStart`, `ThrustEnd` (G03's `SegmentEnd` extended); the test commands `Thrust`, `Plan`,
  `Drain`; the rejections `AboveRateCeiling`, `PlanTooLong`, `PlanInvalid`, `ClockWhileStepped`;
  G08's group (`TestThrust`, `MotionEvents`, `FlightPlan`, `TestDrain`); no directory name.

## Risks and open points

- **Brainstorm correction: Fine levels are 0 to 3.** spec:478-479's "15.625 ms ÷ 2ᵐ" lands on
  whole nanoseconds only for m ≤ 3 (note 3); a finer level needs a lattice index finer than
  `UniverseTime`.
- **Brainstorm correction: a Fine craft caps the rate too.** spec:531 has only a Coarse craft cap
  it, but a Fine craft at 100,000× would take 100,000 sub-steps a tick (note 9). The tiers table's
  "The crewed ship" under Fine (spec:516) reads "the crewed ship manoeuvring without a plan", with
  a plan taking precedence (note 7).
- **Brainstorm correction: a Rails segment need not be analytic.** The tiers table's "An analytic
  segment" (spec:514) reads "a closed-form or precomputed segment": a plan's burn is integrated
  once and evaluated between its nodes (note 8).
- **Brainstorm correction: close action steps only a manoeuvring craft.** spec:69-71's "only
  thrusting craft and close action are integrated" and spec:516's "an engagement" read: a craft
  manoeuvring in the band is Fine, and a coasting one there stays on Rails, exact under the test
  field (note 10); whether it steps is the flight model's and the combat plans'.
- **R4.20 reworded, as R7.1 amends it:** an open coast's sampled track rides in
  `CraftSegmentDto::Open { orbit, track }`, not in `planned_path`, so that R6.1's `ship_segment`
  places an own ship on an open coast; `planned_path` stays a plan's chain (note 14).
- **The test field is not the flight model.** A crossing under it is a patched conic, a plan
  passes through another body's sphere unaffected, and sampling can miss a grazing pass (note 12);
  a plan's acceptance takes up to 4,096 RK4 steps in a tick, perhaps an overrun under n-body (an
  overload, never a skip). The flight model replaces `TestField`, re-blessing the goldens, and may
  find crossings by roots and integrate plans in pieces; the tiers, events and folds stand.
- **Figures are provisional:** `DEMOTION_DWELL`, `CLOSE_ACTION_RADIUS_M`, the burn step's ÷ 256,
  `PLAN_STEP_LIMIT` and the ceilings, whose cost under n-body the benches record (R1.10).
- **Decision 6:** no task pays a large cost for exact replay alone. No open point remains (R3.22
  to R3.24 closed them). T1.a first reconciles its names with G03 and G04 as built.

### Re-validate first

Decision 11 (2026-12-22) ended the first series with the ECS, G01 to G03. Before a task of this plan
starts, run the `revalidate-plan` skill over it against the ECS as built, and ask of each task
whether it belongs to the series then open, as the README's "What belongs in this series" asks it of
the ECS. Known already:

- **G03 holds no motion** (L12.3, L12.4). This plan opens with "Taken from G03" below, on G03 as
  built: its walk, `HeldAt`, sync wrapper, events and note 19's steps for adding a kind, a system
  and an event. `Consumes` above names `Ship`, `Motion`, `spawn_ship`, `despawn(commands, id)`,
  `SessionState` and the `generated` argument, none of which G03 gives.
- **No rule for spawning** (L12.9). G03 has no `spawn.rs`, and no Clippy ban on `Commands::spawn`:
  what a craft always starts with comes by `Attach`, and its events by a spawn function of this
  plan's. R3.34's one path returns only if this plan needs it.
- **`out_of_rows { }`** is G02.T11's, not built (L12.2). While nothing consumes rows, T2.a's
  `MotionEvents` needs no mark; whoever builds G02.T11 for G10 marks it then.
- **Generated data** (L12.6). The first task that reads a body lands G03.T8's held commit, and the
  argument and context method with it (G04, "Re-validate first").
- **The physics engine comes before gameplay, and perhaps before the server's series.** T1.b, T2.b,
  T3, T4.a.ii and T6 reach the wire and the client, `T2.b`'s ceiling reaches `SetRate`, and T8.a's
  "being crewed" is a rule of play. Split what needs G04 to G07 from the tiers, the integrator and
  the segments, which need only G03; load identity in memory is there from G03.T14.b, and the
  format steps begin when G05 freezes a format.
- **Tuned values.** Ceilings of 10× and 1,000×, the close-action radius and the dwell are this
  plan's own provisional figures: rule on them anew.

### Taken from G03

G03 held the first motion until Decision 11 (its old T6.a, T9.c and T10, notes 12 and 13). It opens
this plan as three tasks, sizes M, S and S.

**The motion**, before T1.a. `Frame` is the sim's, re-exported. `FramePosition` mirrors the
stand-in's `ShipPosition` (`scene/ship.rs`), velocity in m/s along the galactic axes, so that a
session's ship reads as the scene's stand-in does. `state_at(t)` is the start's position plus
`v × (t − at)` in `Span::as_seconds_f64` seconds, x, y, z in order.

```rust
// motion/{mod,segment}.rs
pub enum Motion { Rails(Segment) }            // T2.a adds Coarse and Fine
pub enum Segment { Linear(LinearSegment) }    // state_at, frame, start, valid_until
pub enum FramePosition { Galactic(GalacticPosition), System { system: SystemId,
    offset: SystemPosition }, Body { body: BodyId, offset: BodyPosition } }
pub struct State { pub at: UniverseTime, pub position: FramePosition, pub velocity_m_s: [f64; 3] }
pub struct LinearSegment { start: State, valid_until: Option<UniverseTime> }   // Clone, PartialEq
// LinearSegment::new(start, valid_until) -> Result<_, BuildSegmentError> (finite, below c,
// valid_until after start, ≤ ClockWindow::END); state_at(t) -> State; renewed() -> Option<Self>;
// start() -> UniverseTime (the start state's `at`); start_state() -> &State (R5.1)
```

- Tests: `state_at_its_start_is_the_start`, `start_is_the_start_state_s_time`,
  `the_line_holds_in_each_frame`, `renewed_continues_from_its_exact_end`,
  `a_valid_until_past_the_window_is_refused`, `linear_states_are_pinned` (golden `motion/linear`).

**The ship on Rails.** The kind `Ship = 1`, its number saved for ever; the kind set
`sets { craft: [Ship] }`, so that this plan's and G09's groups reach every craft `for craft` and
G10 adds its test courier to the set alone (R7.3); `ShipInit { motion: Motion }`, which holds only
what the spawner chooses; and `GameEvent::SegmentEnd(EntityId)`. A segment with a `valid_until`
schedules `SegmentEnd(id)`, owned by the craft, whose handler renews the line for the same span from
its exact state there: a despawn cancels it, it lands at its exact time at every rate, and a view
sees the change.

- Tests: `a_craft_s_segment_renews_at_its_valid_until`,
  `a_segment_end_lands_at_its_time_at_1x_and_1000x`, `a_craft_without_valid_until_owns_no_event`,
  `a_despawned_craft_s_segment_end_is_cancelled`, `a_ship_hashes_by_its_motion`.

**Modules**, if this series needs parts; otherwise gameplay's. `Module = 2` and
`PartOf(Id<Ship>)`, a `Cascade` relation (spec:457-458). G03 proves the relation itself on
`TestPieceOf`.

- Tests: `a_ship_s_despawn_takes_its_modules`, `modules_are_sources_in_id_order`.
