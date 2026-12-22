# Plan G09: Proper time and trajectory history

- **Status:** a later series, the physics engine's (Decision 11, 2026-12-22; L12.11). The plan is
  kept as written and no task of it starts until that series opens. What it says of G02 and G03 is
  of before that decision: [Re-validate first](#re-validate-first), at the end, lists what changed.
- **Step:** 9 of the brainstorm's
  [Suggested order of attack](../../brainstorming/game-simulation-ecs.md#suggested-order-of-attack).
- **Depends on:** [G05](05-saves-and-replays.md) (the snapshot, `Migrations`, load identity) and
  [G08](08-rails-fine-and-coarse.md) (segments, the tiers, `set_motion`, `after_step`, the
  100,000× case), and through them G02–G04 and G06.
- **Spec sections covered** ([the brainstorm](../../brainstorming/game-simulation-ecs.md)):
  "The schedule and the tick": "Proper time and old light", whole, and the sensors half of "Time
  compression"; "What the game simulation must do": the proper time and past trajectories of
  "Time"; "Entities and the generator's IDs": the history kept across a demotion (with G10);
  "Open questions": "sensors stepping every game second at 100,000×" (R1.9); step 9's acceptance.

## Goal

When this plan is done every craft carries its proper time τ, integrated from the weak-field metric
of the IAU's 2000 resolutions in the galaxy's rest frame: its speed there and the potential of the
galaxy and of every star and body of its system (R3.26, R4.17), in closed form for a conic's own
term, by a fixed quadrature for the rest, and step by step on Coarse and Fine craft, the same bits
at every rate and across a save. Each craft's past is a saved column of pieces, compacted to a
tolerance that grows with the light's age and kept back to the light time across the occupied
systems, and a despawned craft's past is kept until no observer can need it. Light is solved both
ways in the galaxy's rest frame (R6.6): backwards by the sim's `retarded_in_system` against a
rebased history, forwards by `reception_time` along a receiver's path. A contact is an event at
its reception time, one in the queue per source and receiver, so at 100,000× a test observer costs
one solve per contact event and none per point of G. No sensor model, Knowledge or view of a
contact is built.

## Scope and non-goals

- In scope: everything under Goal; the generator reads it needs and `testing::FixedField`; its
  columns, events and migration steps; its scenarios in G03's `scenarios()`; the count of solves in
  G08's 100,000× case.
- Not here: a sensor model (range, detection, noise), Knowledge in the world (R1.6), a contact's
  record in a view (G06's Scope: the sensors plan), the crew's clock on the wire, and what real time
  paces under dilation (spec:42-44). Light deflection and the Shapiro delay are omitted, as the sim
  omits deflection (`crates/hyperion-sim/src/observe/in_system.rs:19-21`). Strong fields are
  outside Design note 3's bound. Nothing reads a change stamp (R2.4).

## Provides

All under `crates/hyperion-game/src/relativity/` unless named. Signatures are sketches; every saved
type derives serde under G05's strict schema and `Canonical`.

```rust
// rate.rs: the metric (Design note 1)
pub struct Potential(f64);   // w, m² s⁻², ≥ 0, zero at infinity (IAU sign); new, value, Add, Sub
pub fn lag_rate(speed: MetresPerSecond, w: Potential) -> f64;  // 1 − dτ/dt; speed in the galaxy's
pub const GL4_NODES: [f64; 4];  pub const GL4_WEIGHTS: [f64; 4];  // rest frame; A&S 25.4.29
// lag.rs (Design note 2)
pub struct Lag { hi: f64, lo: f64 }   // t − τ, s, a compensated pair; add(seconds), seconds()
// proper_time.rs (Design notes 4, 5)
pub struct ProperTime { lag: Lag, folded_at: UniverseTime, fold: Option<EventHandle<EventTime>>,
    held: HeldField, rate_then: f64 }                      // a column; R4.13's saved handle
pub struct HeldField { w_rest: Potential, frame_velocity: GalacticVelocity } // per point of G
impl ProperTime {
    pub fn lag_at(&self, motion: &Motion, t: UniverseTime, generated: &dyn GeneratedData)
        -> Seconds;                                      // a Rails craft's, folded or not
    pub fn fold_to(&mut self, segment: &Segment, t: UniverseTime,
        generated: &dyn GeneratedData);                  // window by window; G10.T8's return
    pub fn reading_at(&self, ...) -> ProperReading;       // the craft's clock, floored to the ns
}
pub struct ProperReading { seconds: i64, nanos: u32 }     // not a UniverseTime: τ is no coordinate
pub const FOLD_WINDOW_MAX: Span;                          // 2¹⁶ s
pub fn fold_window(segment: &Segment, generated: &dyn GeneratedData) -> Span;  // Design note 4
pub(crate) fn conic_lag(mu: GravitationalParameter, from: (SystemVector, SystemVelocity),
    to: (SystemVector, SystemVelocity), span: Span) -> f64;   // the conic's own term
// history.rs, compact.rs, horizon.rs, retired.rs (Design notes 6–9, 12)
pub enum HistoryPiece { Segment(Segment), Fitted(FittedPiece) }   // Segment: G03's and G08's
pub struct FittedPiece { from: UniverseTime, to: UniverseTime, frame: Frame,
    start: (SystemPosition, SystemVelocity), end: (SystemPosition, SystemVelocity),
    error: Metres }                                       // cubic Hermite, its carried bound
pub struct TrajectoryHistory { pieces: Vec<HistoryPiece> }  // oldest first, the open one last
impl TrajectoryHistory {
    pub fn pieces(&self) -> &[HistoryPiece];
    pub fn next_start_after(&self, t: UniverseTime) -> Option<UniverseTime>;
    pub fn rebased<'a>(&'a self, system: SystemId, reading: UniverseTime,
        generated: &'a dyn GeneratedData) -> HistoryTrack<'a>;  // sim's SystemTrajectory, R6.6
}
pub struct HistoryBuilder { samples: Vec<(UniverseTime, SystemPosition, SystemVelocity)> } // Fine
pub const HISTORY_ANGLE: f64 = 1e-9;                     // rad (Design note 7)
pub const HISTORY_FLOOR: Metres;                         // 1 m
pub fn history_tolerance(age: Span) -> Metres;           // max(floor, angle × c × age)
pub fn history_horizon(world: &World, generated: &dyn GeneratedData, now: UniverseTime) -> Span;
pub struct RetiredHistories(BTreeMap<EntityId, Retired>);   // in G03's SessionState (R4.14)
pub struct Retired { history: TrajectoryHistory, lag: Option<ProperTime>,
    prune: Option<EventHandle<EventTime>> }
impl RetiredHistories {
    pub fn retire(ctx: &mut TickContext<'_>, craft: EntityId, history: TrajectoryHistory,
        lag: Option<ProperTime>);                        // from the kept columns; G10.T8 too
    pub fn take(ctx: &mut TickContext<'_>, craft: EntityId) -> Option<Retired>; // cancels prune
}                                     // G10.T8 rekeys by DurableRef (R3.35, R6.3)
pub fn after_sync(world: &mut World, ctx: &mut TickContext<'_>,
    despawned: &[(EntityId, DurableRef)]);    // from G10.T8 (R7.4); before it, no third argument
                       // starts World::spawned()'s craft, retires the kept despawned (note 12)
// light.rs (Design notes 10, 11)
pub enum LightPoint { System(SystemId, SystemPosition), Galactic(GalacticPosition) } // at a t
pub trait ObserverPath { fn position_at(&self, t: UniverseTime) -> LightPoint;
    fn line(&self) -> Option<Line>; }                    // Some for a line: the quadratic applies
pub fn reception_time(emitted: UniverseTime, at: &LightPoint, observer: &impl ObserverPath,
    generated: &dyn GeneratedData) -> Result<ReceptionSolve, SolveReceptionError>;
pub struct ReceptionSolve { received: UniverseTime, light_time: Span, evaluations: u8 }
pub enum SolveReceptionError { AfterClockWindow { received: UniverseTime } }
// receiver.rs (Design notes 11, 12)
pub struct Receiver;                                      // a marker; play code (R3.27)
pub struct ReceivedLight { by_source: BTreeMap<EntityId, Received>,  // the newest light arrived
    receptions: u64, solves: u64 }                        // the receiver's running totals
pub struct Received { emitted: UniverseTime, received: UniverseTime, solves: u32 }
pub struct PendingReceptions(BTreeMap<EntityId, Pending>);  // one a source: the next to arrive
pub struct Pending { emitted: UniverseTime, handle: EventHandle<EventTime>, solves: u32 }
// command.rs (G03's), extended: Rejection::ClockBackward (R6.4; G09.T2 or G10.T4.a, the first
// to land) and Rejection::FasterThanLight (R6.7), each with its convert/session.rs arm
```

- **Event kinds** (G03's `GameEvent`): `FoldProperTime { craft }`, owned by the craft;
  `Reception { observer, source, emitted }`, owned by the observer; `PruneRetired { source }`,
  owned by none (R2.7), since it outlives its craft.
- **Columns:** one `relativity` group in `world!` (R2.11), compiled always (R3.23), every column
  in its `out_of_rows { }` (R6.2). `ProperTime`, `TrajectoryHistory` and `HistoryBuilder` (empty
  but on a Fine craft) come to every craft through `Attach`, the group's line in `world!` reading
  `relativity: Relativity for craft` against G03's `sets { craft: [Ship] }` (O1, R7.3), and are
  marked `keep`, so a sync hands a despawned craft's values over (O1). `Receiver`,
  `ReceivedLight` and `PendingReceptions` are inserted where a receiver is made, by tests until the
  sensors plan.
- **`GeneratedData` reads** (G03's trait). Required, implemented by `DirectGeneration` and G04's
  `CachedGeneration`: `galactic_potential(&GalacticPosition) -> Potential`, from
  `Galaxy::potential().potential(R, z)` (`crates/hyperion-sim/src/galaxy/potential/tables.rs:567`,
  (km/s)², zero at infinity, negated and × 10⁶); `frame_velocity(Frame, UniverseTime) ->
GalacticVelocity`, the barycentre's drift (`Drift::velocity_at`, `observe/retarded.rs:449`) plus
  a body frame's `body_state` velocity, zero for the galactic frame; and
  `sphere_of_influence(SystemId, UniverseTime) -> Option<(GalacticPosition, Metres)>`, the
  barycentre and tidal radius (`galaxy/frame.rs:464`, `candidate_at`). The first two need the
  galaxy's (R, |z|) grid and panic naming it without one (R4.16); the server's galaxies have it
  (`crates/hyperion-server/src/compute/galaxies.rs:454`). Provided, over G04's `planetary_system`
  and G08's `frame_gm` and `body_state`: `system_potential(Frame, &SystemPosition, UniverseTime)
-> Potential`, every star and body of the frame's system summed in index order, zero in the
  galactic frame. `system_potential` and `frame_velocity` are infallible: a craft's frame is the
  galactic frame or a system `planetary_system` resolves, live and in replay, since G04's `Place`
  is refused `FrameUnavailable` otherwise (R7.2), so each `expect`s G08's reads with "a craft's
  frame resolves, R7.2".
- **Testing** (`testing.rs`): `FixedField`, a `GeneratedData` wrapper answering a stated galactic
  potential and frame velocity, zero by default, and the system's potential as the frame body's
  point mass alone, as G08's `TestField` sees it (R4.16); the scenarios `proper_time`,
  `light_in_flight`, `light_join`, `retired` and `compression_light`, in G03's `scenarios()`
  (R4.12).

## Consumes

- **G02:** `EntityId`; `Column<T>`, the groups of `world!` and their `out_of_rows { }` (R6.2);
  `Attach<K>`, the `keep` mark with `Column::take_despawned()`, and `World::spawned()` (O1, as
  review-ecs-design findings 2 and 3 word them); `EventQueue::schedule(at, owner, event)`,
  `cancel(handle) -> bool`, `cancel_owned(owner)` (R2.7); `EventHandle<K>`'s serde and
  `Canonical` (R4.13); the syncs (R2.8).
- **G03:** `Game`, `World`, `EventTime` (`event.rs`), `TickContext::{schedule, cancel, session,
session_mut}` and `SessionState` (R4.14); `GameEvent` and its handlers; `Rejection`;
  `spawn.rs`'s `spawn_ship` and `despawn(commands, id)` (R3.34, R6.7) and the sync wrapper, which
  calls, after each `World::sync`, `cancel_owned` over `despawned()`, then G10's content step,
  then `after_sync` (R7.4); `sets { craft: [Ship] }` (R7.3); `serde_forms::map_as_pairs`
  (R6.3); `GeneratedData`, `DirectGeneration::new` over a galaxy with its full grid,
  `NoGeneration` (R4.16); `Frame`; `PLAY_VERSION`; `testing::{Scenario, scenarios,
assert_runs_agree}`, the replay goldens of `src/testing/replays.rs`; the tick bench.
- **G04:** `CachedGeneration`, which implements the three required reads; `planetary_system`;
  `Place` with its clock and `ClockPastEvent` (R3.10, R6.4), answered by `place_ship`.
- **G07:** `convert/session.rs`, which gains an arm for each rejection added here (R4.26, R6.7).
- **G05:** `SNAPSHOT_FORMAT`, `Migrations::CURRENT` and `MigrationStep` over a `Tree`, a step that
  schedules an event from the next `EventSeq`, the format goldens, `assert_load_identity` (a unit
  module, R3.37).
- **G08:** `Motion::{Rails(Segment), Coarse(Stepped), Fine(Stepped, FineLevel)}`;
  `Segment::{Linear, Kepler, Integrated}`, matched exhaustively, with `state_at`, `frame`, `start`
  and `valid_until`; `KeplerSegment::{orbit, mu, frame}`; `IntegratedSegment`'s nodes;
  `set_motion`, which G09 extends (G08 note 11); its developer plan command, which checks note
  1's invariant; `after_step`, where G09 adds its step (its
  `potential` argument unused: w is note 1's sum, R4.17); `frame_gm`, `body_state`,
  `system_position`; G08 note 4's split rule, under which G09's events split no step; G08 note
  13's walk, which visits no point of G with nothing stepped; `testing::points_visited` and the
  `compression` entry of G03's `scenarios()` (R4.12), which T10's entry copies.
- **The sim, read only:** `observe::retarded_in_system`, `SystemTrajectory`, `light_time`
  (`observe/in_system.rs:196, 373`; `observe/retarded.rs:477`); `observe::Drift`;
  `orbit::Orbit::relative_state_at` (`orbit/state.rs:21-37`); `time::{UniverseTime, Span}`;
  `coords`; `math`; `units::consts::SPEED_OF_LIGHT` (`crates/hyperion-base/src/units.rs:25`).

## Design notes

1. **The rate, in the galaxy's rest frame** (R3.26, R4.17). IAU 2000 Resolution B1.3 fixes the
   metric g₀₀ = −1 + 2w/c² − 2w²/c⁴, g₀ᵢ = −4wᵢ/c³, gᵢⱼ = δᵢⱼ(1 + 2w/c²), its coordinates one
   system's and w = G∫σ/|x − x′| ≥ 0 over every mass, vanishing far away (SYRTE's text of the
   resolutions, read 2026-12-11; Soffel et al. 2003, AJ 126, 2687). With the vector potential
   dropped (of order w v_src v/c⁴), (dτ/dt)² = 1 − 2w/c² + 2w²/c⁴ − (1 + 2w/c²) v²/c². Since
   `UniverseTime` is "one coordinate time in the galaxy's rest frame" (`time.rs:1`), v is the
   craft's velocity there: its frame-relative velocity plus `frame_velocity`, the body's about the
   barycentre and the barycentre's drift. w is the galaxy's potential, zero at infinity
   (`tables.rs:563-567`), plus `system_potential`, independent of G08's force model. Each counts
   far past note 3's bound: the galaxy's w/c² is at least 1.6 × 10⁻⁶ at the Sun's radius (the
   escape speed to a finite boundary, 533 km/s, Piffl et al. 2014, A&A 562, A91), some 50 s a year;
   the Sun's drift of 230 km/s adds v²/2c² ≈ 2.9 × 10⁻⁷, 25 ms a day; a star's w at 1 au,
   9.9 × 10⁻⁹, 0.85 ms a day. `lag_rate` returns 1 − dτ/dt as x ÷ (1 + √(1 − x)),
   x = 1 − (dτ/dt)², so nothing cancels at 10⁻¹⁰. Velocities add Galilean-wise, so v_gal < c is an
   invariant checked where `set_motion` and a spawn take a segment or a stepped state: a placement
   or developer plan that breaks it is rejected `FasterThanLight` (`internal`, R6.7), G08's stepper
   ends a test thrust before it, and `lag_rate` panics, naming it, on a broken one.
2. **τ as a lag.** A craft's τ starts at its spawn time, `lag` 0, and τ(t) = t − lag(t). The lag is
   a pair of `f64` seconds summed by Knuth's two-sum, as `observe/retarded.rs:913-919` does, so a
   lag of 4 × 10⁷ s (ten years at 0.5 c) keeps far below a nanosecond. `ProperReading` floors
   t − lag to the nanosecond for display; nothing in the tick reads it.
3. **Accuracy.** τ is held to 1 µs a day of the metric's value (1.2 × 10⁻¹¹), which resolves GPS's
   38.6 µs a day (Ashby 2003, Living Rev. Relativ. 6, 1; ESA Navipedia's fractional
   4.464 × 10⁻¹⁰) to 3%, wherever w/c² ≤ 10⁻⁵ and to β ≲ 0.03, its errors notes 4's and 5's
   quadratures. Above that speed the dropped g₀ᵢ, of order 4 w v_src v/c⁴, can reach 10⁻¹⁰ (some
   10 µs a day at 0.5 c), from mass currents the generator does not model.
4. **Rails: a closed form, then a quadrature of the rest.** A Rails craft's τ is a pure function of
   its segment and t, evaluated on demand and folded at window ends, so nothing steps it.
   - **A conic's own term.** About its centre C with parameter μ, (μ/r + v_rel²/2) ÷ c² integrates
     in closed form to [(3μ ÷ 2a) Δt + 2 Δ(r · v)] ÷ c², with r, v relative to C at the ends and
     1 ÷ a = 2 ÷ r − v² ÷ μ signed, one form for ellipse, parabola and hyperbola: Ashby's and the
     GPS eccentricity correction, 2 √(μa) e sin E ÷ c² = 2 r · v ÷ c² (ESA Navipedia,
     "Relativistic Clock Correction", read 2026-12-11; Ashby's equation numbers unverified). It
     needs only `KeplerSegment::orbit` and `Orbit::relative_state_at`.
   - **The rest**, `lag_rate(v_gal, w)` less that integrand on a conic, and the whole `lag_rate` on
     a line or an integrated segment, by 4-point Gauss–Legendre over [folded_at, t] (Abramowitz and
     Stegun 25.4.29; nodes ±0.339 981 043 584 856, ±0.861 136 311 594 053, weights
     0.652 145 154 862 546 and 0.347 854 845 137 454), exact for degree 7. On a conic it holds the
     other masses' w, the frame's v_C²/2c², the cross term v_C · v_rel/c² and the second-order
     terms.
   - **Windows.** The cross term and the other masses' gradient oscillate at the craft's own period
     about its frame body, with amplitudes v_C v_rel ÷ (c² ω) at the Sun's drift alone of some
     17 µs in a low orbit and 0.5 ms 2 × 10⁸ m from a hot Jupiter at 0.04 au (half its Hill
     radius). `fold_window` is the largest 2ᵏ s at most a quarter of the circular period at the
     segment's least distance q from its frame body, (π/2) √(q³/μ) (q the pericentre of a conic,
     the nearest node of an integrated segment), and at most 2¹⁶ s; 2¹⁶ s on a line and in the
     galactic frame. So a periapsis passage spans several windows, and GL-4 leaves under 10⁻¹² s a
     window near-circular and under 10⁻⁹ s a periapsis passage. A low orbit folds every 1,024 s,
     once or twice a tick at 100,000×; a GPS orbit every 8,192 s. A `FoldProperTime` event adds
     the window's lag and opens the next, and `set_motion` folds at every new segment, cancelling
     the old window's event by its handle.
5. **Stepped craft: the trapezoid per step.** At `after_step` a Coarse or Fine step of h adds
   h (λ₀ + λ₁) ÷ 2, λ₀ the saved `rate_then` and λ₁ the `lag_rate` at the step's end: v_gal from
   the stepped velocity and `held.frame_velocity`, w the frame's point mass (`frame_gm`) at the
   stepped position plus `held.w_rest`, the rest of the system's masses and the galaxy's. Both held
   terms refresh at each point of G, moving by about 10⁻¹⁵ of c² in a second, far inside note 3's
   bound, and are saved with the column, so a reload mid-second steps on identically. The
   trapezoid's error sums to at most h² |Δλ̇| ÷ 12 over a span: under 10⁻¹¹ s at h = 1 s on any
   orbit, about 10⁻⁹ s a burn at 0.5 c. A promotion folds the Rails lag at the event's time and
   sets `rate_then` and `held` there; a demotion starts the new segment's window at the held
   lattice point, so τ is continuous bit for bit across a tier change.
6. **History pieces.** A craft's history is its pieces, oldest first, the open one last, so it
   stands alone once its craft is gone (note 12). A Rails segment, an integrated burn among them,
   enters as itself, exact, when `set_motion` or a spawn starts it. A stepped
   craft closes a cubic Hermite piece from its states at each point of G (a Coarse step is its own
   piece, error 0); a Fine craft's `HistoryBuilder` keeps its sub-step states since the last point
   of G, and the piece's carried error is its largest miss of them. `set_motion` closes the open
   piece at every new segment, tier or frame, and pieces never span frames; compaction never
   touches the open piece. Every piece start is an emission (note 11). `rebased` adapts the history
   to the sim's `SystemTrajectory` for a reading at time t_r: each position its offset from the
   barycentre plus b(t) − b(t_r) from the drift (body frames moved by `body_state`), `None` before
   the oldest piece, so `retarded_in_system` reads a craft's past in the galaxy's rest frame, with
   light time and aberration, and agrees with note 10 to a nanosecond (R6.6).
7. **The tolerance grows with the light's age.** Light that left a craft an age a ago is now on a
   sphere of radius c a about where it left, so every observer reading the history at age a is that
   far off, and a position error δ turns its bearing by δ ÷ (c a). The tolerance is therefore an
   angle: δ(a) = max(1 m, θ c a), θ = 10⁻⁹ rad, six times finer than the Rayleigh limit
   1.22 λ ÷ D of a 100 m aperture at 500 nm, 6.1 × 10⁻⁹ rad. That is 0.3 m at a second, 1.1 km at an
   hour, 9,500 km at a year: young history stays exact, and an orbit around a planet collapses
   within a year. Velocity is not bounded by it (Risks).
8. **Compaction.** When a piece is appended, a pass from the oldest end merges each adjacent pair
   in one frame into one Hermite piece through their outer states if its miss of them, sampled at
   their knots and three interior points each, plus the larger carried error, is at most half the
   tolerance at the newer end's age (the strictest point). The half covers the gaps between samples;
   T6 checks dense points against the full tolerance. The pass is a function of the pieces and
   `now`, so it is the same at every rate.
9. **The horizon** (R3.25). The history is kept back to `now − H`, H the longest light time across
   the occupied systems (spec:542-544): over every pair of occupied spheres, a system's frame a
   sphere of its tidal radius about its barycentre (a craft is in it only inside that radius,
   `galaxy/frame.rs:219-220`) and a galactic-frame craft a point,
   H = max (|b_i − b_j| + r_i + r_j) ÷ c, with i = j for one system. For a solar mass near the
   Sun's radius r ≈ 4.6 ly ((GM ÷ (4Ω² − κ²))^⅓, `tables.rs:637`), so H is some 9 years for one
   occupied system, which note 7 makes cheap. H is computed at each compaction pass, and pieces
   ending before `now − H` are dropped.
10. **The forward solve, in the galaxy's rest frame** (R6.6). Light moves at c in the frame whose
    coordinate time is `UniverseTime`, so every pair is solved there: a system-frame point at t is
    its barycentre at t plus its offset (body frames moved by `body_state`). Within one system both
    points are offsets from its barycentre at t_e, the barycentre's motion b(t) − b(t_e) taken from
    its drift, so metres stay metres; across systems or with the galactic frame they are
    `GalacticPosition`s, good to about 2 m (7 ns). f(t_r) = t_r − t_e − |x_e − x_o(t_r)| ÷ c
    increases with f′ ≥ 1 − β > 0, so it has one root for any receiver slower than light. Where the
    receiver's path is a line (a Rails line, or a stepped receiver's held state carried on
    linearly, note 11), the root is the quadratic (c² − v²) s² + 2 (D · v) s − |D|² = 0, D the
    separation x_e − x_o(t_e) and v the receiver's galactic velocity, its own plus
    `frame_velocity`, its root taken in the form that does not cancel for the sign of D · v
    (`retarded_exact_linear`'s own, `observe/retarded.rs:724-769`, is one of them); otherwise a
    secant step bracketed by bisection on whole nanoseconds from [t_e, t_e + 2ᵏ s], the bracket
    doubled until f > 0, which converges at any β < 1. Light times are the sim's `light_time`,
    rounded to the nanosecond. A reception after the clock window's end is refused, and nothing is
    scheduled for it.
11. **Contacts as events: the gap settled** (R1.9). Every piece start of a source is an emission.
    Each pair of a source and a `Receiver` other than it holds at most one scheduled `Reception`,
    for the earliest emission not yet received, owned by the receiver, its handle in the receiver's
    `PendingReceptions`; emissions from one subluminal source arrive in their order, so one
    suffices. A pop sets `ReceivedLight[source]`, then solves the source's next piece start after
    it (`next_start_after`), if any, and schedules that; a source with none schedules at its next
    emission for every receiver with nothing pending from it. A receiver's path changes at each
    `set_motion` on a Rails receiver and at each point of G on a stepped one (G08's held-segment
    rule for a sensor whose inputs vary); each change re-solves its pending receptions, one a
    source, cancelling each by its handle and scheduling anew with `solves + 1`. A re-solve that
    finds the light already arrived applies it at once, a step late at most, as a threshold crossing
    is (spec:497-499). A stepped source emits at each point of G for the same reason; compaction may
    merge an emission not yet received, which then arrives as part of its merged piece, within
    note 7's tolerance. A `Reception` concerns no craft's motion, so it splits no step (G08 note 4).
    At 100,000× nothing is stepped, so the solves are one per emission a receiver receives plus one
    per pending source at each of its segment changes, and none at the 1,562 points of G a tick
    spans (spec:523-524).
12. **Joining and leaving** (O1). `Attach` gives every craft of G03's `craft` set its
    `relativity` defaults (R7.3), and G03's sync wrapper calls `after_sync` after each sync, last,
    after `cancel_owned` and G10's content step (R7.4). Over `World::spawned()` it starts each
    new craft at the sync's time: its window and first `FoldProperTime`, its history's first piece,
    and the light it joins. A new receiver reads each source's history backwards at that time (one
    solve each, counted) and schedules its next emission's reception; a new source has its first
    piece's scheduled at every receiver. Over the `keep` columns' `take_despawned()`, at the sync
    that applies a despawn, cascades included, it closes each history's open piece there (a stepped
    craft's at its last sample) and calls `retire` with the history and lag, which schedules
    `PruneRetired` at the history's end plus H, rescheduled if H has grown when it pops. The same
    sync cancels the despawned receiver's own events (R2.7), so its pending receptions go, while
    light already in flight from a despawned source still arrives, read from `RetiredHistories`.
    G10.T8 rekeys the map by `DurableRef`, written through `map_as_pairs` (R6.3), passing
    `after_sync` the despawned `(EntityId, DurableRef)` pairs it filled in its `Scratch` in the
    same span (R7.4), and takes an entry back with `take`, which cancels its prune (R3.35); keyed
    by `EntityId`, a hex string, it is a JSON object until then.
13. **No stamps, no hooks.** Nothing here reads a stamp, summary or removal log (R2.4): pieces,
    folds and receptions follow `set_motion`, `after_step`, `after_sync` and the queue.
    `spawned()` and `take_despawned()` are play state the sync made, read in the same span, not
    stamps. The store has no observers or hooks (spec:459-460).
14. **Which generation.** From T2 every game reads a galaxy with its full grid (R4.16), and a
    scenario that wants none of it runs over `FixedField`, which T2 moves G03's and G08's scenarios
    onto; tests that need the real galaxy share one per run, as `sky::testing::shared` does.
15. **The developer clock** (R3.10, R6.4). G04's `Place` with a clock refuses one before `now`
    `ClockBackward` (added here if G09.T2 lands before G10.T4.a, cited otherwise), since τ and a
    history cannot be made exact backwards. Forward, a pending `Reception` before the new time is a
    happening and refuses it `ClockPastEvent`, the placed ship's own included, while cadences are
    re-anchored: every Rails craft's τ folds window by window to the new time, exact, and its next
    `FoldProperTime` is rescheduled; a `PruneRetired` before it runs at it. The placed ship's τ
    folds to `now` on its old segment and its new window opens at the clock's time, its lag
    unchanged; its history closes at `now` and resumes at the clock's time, the gap read as absent
    (`TraceInSystemError::NotPresentThen`). A stepped craft already refuses the clock (G08's
    `ClockWhileStepped`).

## Tasks

Order: T1 first; T2 after it; T3, T4, T5 and T7 after T2, side by side (T7 needs T1 only); T6
after T5; T8.a after T5 and T7; T8.b after T8.a and T4; T9 after T6 and T8.b; T10 after T8.a.
Each task passes `just ci` alone. Suites are unit modules under `src/` (R3.37): "on wasip1" is
`just _wasip1 nextest run --target wasm32-wasip1 -p hyperion-game -E 'test(/<filter>/)'`. Each task
that adds saved state adds its scenario to `scenarios()`, a step to `Migrations::CURRENT` and a kept
`format-<n>.json`, and each that adds a `relativity` column puts it in the group's `out_of_rows { }`
with a test that it is in no row (R6.2).

### G09.T1 The rate and the lag

Size S. `relativity/{mod,rate,lag}.rs`: `Potential`, `lag_rate`, `GL4_NODES`, `GL4_WEIGHTS`, `Lag`
(Design notes 1–3). Pure; nothing in the world changes.

- Tests: `a_clock_at_rest_lags_by_w_over_c_squared_to_second_order`,
  `a_clock_at_nine_tenths_of_c_runs_at_one_over_gamma` (1 ÷ 2.294 157 338 7 with w = 0),
  `the_lag_rate_does_not_cancel_at_one_part_in_ten_to_the_twelve`, `gl4_is_exact_to_degree_seven`,
  `gl4_nodes_and_weights_are_the_closed_forms` (±√(3/7 ∓ 2/7 √(6/5)), (18 ± √30) ÷ 36),
  `a_compensated_lag_keeps_a_nanosecond_after_ten_years_of_steps`.
- Accept: `cargo test -p hyperion-game relativity` passes natively and on wasip1; `just ci` passes.

### G09.T2 `ProperTime` on lines, the reads and `FixedField`

Size M. `proper_time.rs`: the column, attached at lag 0 to every kind with `Motion` (O1), and
`after_sync`'s start of a spawned craft; `FoldProperTime` and its handler; the fold in
`set_motion`, with note 1's speed check and `FasterThanLight`; the line and integrated-segment rule
by GL-4 and `fold_window` (Design notes 1, 2, 4); the developer clock (note 15), with
`ClockBackward` if G10.T4.a has not added it, each rejection's `convert/session.rs` arm in the same
commit (R6.7). `generated.rs`: `galactic_potential` and `frame_velocity`, in
`DirectGeneration` and G04's `CachedGeneration`, and `system_potential`; `testing.rs`:
`FixedField`, with G03's and G08's scenarios moved onto it and re-blessed (note 14). A migration
step adding `ProperTime` at lag 0 to every craft and its fold event at the snapshot's `now`,
numbered from the next `EventSeq`.

- Tests: `a_line_at_nine_tenths_of_c_lags_one_minus_one_over_gamma_a_year` (`FixedField` zeros, to
  10 ns), `a_clock_at_rest_at_the_suns_radius_loses_w_over_c_squared` (the shared galaxy; the
  figure recorded, R3.26), `a_clock_at_rest_in_a_drifting_system_loses_w_and_half_v_squared`,
  `folds_fall_on_the_window_from_the_segment_start`,
  `a_new_segment_folds_and_cancels_the_old_window`, `lag_is_the_same_at_1x_and_1000x_bit_for_bit`,
  `a_cut_tick_moves_no_lag`, `a_galaxy_without_its_grid_is_refused_by_name`,
  `a_plan_faster_than_light_in_the_galaxys_frame_is_rejected`, `a_clock_before_now_is_refused`
  (G04's `time_may_go_back_by_a_placement` becomes it, R6.4),
  `a_clock_placement_keeps_every_lag_and_history_in_order`, `proper_time_is_in_no_row`,
  `format_n_migrates_to_a_proper_time_per_craft`; the `proper_time` scenario in load identity, a
  fold between k and N.
- Accept: `cargo test -p hyperion-game proper_time` and `cargo test -p hyperion-game
load_identity` pass natively and on wasip1; `cargo test -p hyperion-server generated` passes;
  `just ci` passes.

### G09.T3 τ on a coasting conic

Size M. `relativity/conic.rs`: `conic_lag`, the remainder by GL-4, `fold_window`'s pericentre rule
(Design note 4). The spec's acceptance, first half: "τ on a coasting segment matches its closed
form". The tests' oracle integrates note 1's full rate on galactic-frame states by GL-8 on 4,096
panels.

- Tests: `a_gps_orbit_lags_21_64_microseconds_a_day` (`FixedField` zeros; a = 26,560 km,
  `GM_EARTH`, e = 0; with IAU 2000 B1.9's L_G = 6.969 290 134 × 10⁻¹⁰, the ground's 60.21 µs, the
  difference 38.6 µs a day), `an_eccentric_gps_orbit_swings_by_45_8_nanoseconds` (e = 0.02),
  `the_closed_form_matches_the_oracle_on_ellipse_parabola_and_hyperbola` (to 10⁻¹⁵ Δt + 1 ns),
  `a_conic_in_a_moving_frame_matches_the_oracle` (a low orbit of a planet at 1 au, the Sun's
  drift), `a_moon_of_a_hot_jupiter_keeps_a_microsecond_a_day` (and misses it with 2¹⁶ s windows),
  `an_eccentric_orbits_windows_resolve_its_periapsis`, `a_low_orbit_folds_every_1024_seconds`.
- Accept: `cargo test -p hyperion-game relativity::conic` passes natively and on wasip1; `just ci`
  passes.

### G09.T4 τ on stepped craft

Size M. The trapezoid in `after_step`, `rate_then` and `held` refreshed at each point of G; the
fold at promotion and the window at demotion (Design note 5).

- Tests: `a_fine_craft_coasting_an_hour_of_low_orbit_matches_the_closed_form_to_a_nanosecond`,
  `a_coarse_craft_lags_the_same_at_1x_and_1000x_bit_for_bit`,
  `promotion_and_demotion_keep_the_lag_continuous_bit_for_bit`,
  `a_thrusting_craft_lags_as_the_oracle_of_its_states`,
  `load_identity_holds_for_a_fine_craft_reloaded_mid_second`.
- Accept: `cargo test -p hyperion-game proper_time` passes natively and on wasip1; `just ci` passes.

### G09.T5 `TrajectoryHistory`

Size M. `history.rs`: pieces, the open one last, `HistoryBuilder`, appends in `set_motion`, at a
spawn and at each point of G for stepped craft, `next_start_after`, `rebased` and `HistoryTrack`
(Design note 6); the columns attached, marked `keep` and out of rows; the placed ship's history
gap (note 15); a migration step giving each craft a history of its current segment.

- Tests: `a_rails_history_is_its_segments_bit_for_bit`, `a_frame_change_splits_a_piece`,
  `a_fine_piece_carries_its_largest_miss_of_its_sub_steps`,
  `retarded_in_system_reads_a_coasting_history_as_the_lines_closed_form` (against
  `retarded_exact_linear`), `a_rebased_history_moves_with_its_barycentre`,
  `a_history_is_absent_before_its_oldest_piece`, `the_history_columns_are_in_no_row`,
  `format_n_migrates_to_a_history_per_craft`; T2's clock test extended to the history; load
  identity with a Fine craft mid-second.
- Accept: `cargo test -p hyperion-game history` and `cargo test -p hyperion-game load_identity`
  pass natively and on wasip1; `just ci` passes.

### G09.T6 Compaction and the horizon

Size M. `compact.rs`, `horizon.rs`: `history_tolerance`, the merge pass, `history_horizon` from
`sphere_of_influence` (the third required read, in both implementations), the drop at `now − H`
(Design notes 7–9). The spec's acceptance, second half: "compacted history stays within its
tolerance".

- Tests: `compacted_history_stays_within_its_tolerance` (an hour of Fine manoeuvres, then a month
  of hourly burns in a low orbit, each kept uncompacted beside it by the test and checked at 64
  points a piece, at every age), `an_orbit_collapses_once_the_tolerance_passes_its_radius`,
  `the_horizon_is_the_light_time_across_the_occupied_spheres`, `pieces_older_than_the_horizon_go`,
  `compaction_is_the_same_at_1x_and_1000x`, `a_years_history_is_measured` (pieces and saved bytes
  a craft after a year of coasts and burns, recorded under Risks, R3.25).
- Accept: `cargo test -p hyperion-game history` passes natively and on wasip1;
  `cargo test -p hyperion-server generated` passes; `just ci` passes.

### G09.T7 The forward solve

Size S. `light.rs`: `LightPoint`, `ObserverPath`, `reception_time`, `ReceptionSolve`,
`SolveReceptionError` (Design note 10). Pure.

- Tests: `reception_on_a_line_matches_the_quadratic` (to 1 ns),
  `an_observer_at_rest_receives_after_the_light_time`,
  `a_drifting_systems_light_arrives_as_the_galaxys_frame_has_it` (0.38 s an au from the
  barycentric answer at 230 km/s), `an_observer_at_nine_tenths_of_c_receives_on_the_light_cone` (a
  line and a conic), `the_bisection_brackets_a_receiver_on_a_conic`,
  `forward_then_backward_returns_the_emission_to_a_nanosecond` (through `rebased`; 10 ns across
  systems), `neighbours_in_two_frames_receive_together` (inside a tidal sphere, one in the galactic
  frame), `a_reception_after_the_clock_window_is_refused`.
- Accept: `cargo test -p hyperion-game relativity::light` passes natively and on wasip1; `just ci`
  passes.

### G09.T8 Contacts as events

#### G09.T8.a Rails receivers

Size M. `receiver.rs`: `Receiver`, `ReceivedLight`, `PendingReceptions`; `Reception` and its
handler; emissions at each piece start; one pending reception a pair; the re-solve in a receiver's
`set_motion` (Design note 11); `Place`'s refusal past a pending reception (note 15); the receiver
columns out of rows; a migration step for them.

- Tests: `a_reception_falls_at_the_light_cone_time_to_a_nanosecond`,
  `a_receivers_new_segment_re_solves_one_reception_a_source`,
  `receptions_from_one_source_arrive_in_emission_order`, `a_receiver_does_not_receive_itself`,
  `receptions_are_the_same_at_1x_and_1000x`, `a_clock_past_a_pending_reception_is_refused`,
  `the_receiver_columns_are_in_no_row`; the `light_in_flight` scenario joins `scenarios()`,
  so it gains a replay golden and load identity with light in flight.
- Accept: `cargo test -p hyperion-game receiver`, `cargo test -p hyperion-game replay` and
  `cargo test -p hyperion-game load_identity` pass natively and on wasip1; `just ci` passes.

#### G09.T8.b Stepped receivers and joining

Size M. The re-solve at each point of G for stepped receivers and stepped sources' emissions;
the join in `after_sync` over `World::spawned()`; the receiver's pending receptions cancelled at
its despawn (Design notes 11, 12).

- Tests: `a_fine_receiver_receives_within_one_step_of_the_light_cone`,
  `a_new_receiver_sees_each_source_as_its_light_shows_it`,
  `a_new_source_is_received_from_its_spawn`, `a_despawned_receivers_receptions_go`; the
  `light_join` scenario in `scenarios()`.
- Accept: `cargo test -p hyperion-game receiver` and `cargo test -p hyperion-game replay` pass
  natively and on wasip1; `just ci` passes.

### G09.T9 Retired histories

Size S. `retired.rs`: `RetiredHistories` in `SessionState`, hashed with it (R4.14); `after_sync`'s
retirement from the `keep` columns' `take_despawned()`, keyed by `EntityId` until G10.T8 adds
`after_sync`'s despawned pairs (R7.4), `retire`, `take`, `PruneRetired` and its reschedule, a clock
forward running it at the new time (Design notes 12, 15); receptions read from a retired history; a
migration step adding the empty map. G10.T8 consumes `retire` and `take`.

- Tests: `a_despawned_crafts_history_and_lag_are_handed_over_by_their_kept_columns`,
  `a_retired_history_is_kept_until_its_end_plus_the_horizon`,
  `a_grown_horizon_reschedules_the_prune`, `light_in_flight_from_a_despawned_source_still_arrives`,
  `a_new_receiver_reads_a_retired_history`, `take_cancels_the_prune`,
  `two_games_differing_in_one_retired_history_hash_apart`; the `retired` scenario in `scenarios()`:
  a source with light in flight despawned at tick N/2 + 1, so load identity's saves at k ∈ {1, N/2,
  N − 1} fall before and after its history and lag are handed over through the `keep` columns, the
  game's first (G05.T1 leaves them to this scenario), natively and on wasip1.
- Accept: `cargo test -p hyperion-game retired` and `cargo test -p hyperion-game load_identity`
  pass natively and on wasip1; `just ci` passes.

### G09.T10 The 100,000× case: solves counted

Size S. A new entry of `scenarios()` (R4.12), `compression_light`: G08's `compression` with a
test observer (a Rails craft with `Receiver`) and a source flying a plan whose segments change
every 600 s of game time, with a golden of its own, G08's untouched. A unit test in
`relativity/receiver.rs` runs it, taken from `scenarios()` by name, and reads the receiver's
totals (Design note 11); the tick bench gains `tick/compression_light_100000x` over it. Nothing in
play changes.

- Tests: `light_at_100000x_solves_once_per_contact_event_not_per_point_of_g` (64 ticks, 100,000 s
  of game time: the solves equal the receptions plus the re-solves, and number under a hundredth of
  the 100,000 points of G spanned; `points_visited` is 0), `light_at_1000x_counts_the_same`.
- Accept: `cargo test -p hyperion-game light_at_` passes natively and on wasip1;
  `cargo bench -p hyperion-game --features testing --bench tick -- tick/compression_light_100000x`
  runs on a pod, its figure and a fold's share recorded with the CPU (R1.10); `just ci` passes.

## Verification

Every task's acceptance passes. The spec's step 9 acceptance is T3's and T4's closed-form tests
and T6's tolerance test; R1.9's is T10's count. Load identity at k ∈ {1, N/2, N − 1} holds for this
plan's scenarios, natively and on wasip1, and each replays to its golden on both. The science
checker reviews T1–T4's and T6's figures and citations before they land.

## Generator and play versions

No task moves generated output: the sim is read, never changed, and `GENERATOR_VERSION` stays.
T2 to T6, T8.a, T8.b and T9 change play output (lags, pieces, receptions, saved state, and in T2
the scenarios' generation), so each bumps `PLAY_VERSION` once and re-blesses the game's goldens
with `just bless`; T10 adds a scenario and its golden, no rule, and bumps nothing. T2, T5, T8.a
and T9 change the snapshot's schema, so each adds a `SNAPSHOT_FORMAT` step and keeps the old form's
`format-<n>.json`. Of G09 and G10, which run side by side, the later to land renumbers its
steps and kept formats onto the earlier's and re-validates them against its schema (R4.31). T1 and
T7 change neither.

Reserved: the event kinds `FoldProperTime`, `Reception` and `PruneRetired`; the rejections
`FasterThanLight` and, if T2 lands first, `ClockBackward`; the `relativity` group's columns and
`SessionState`'s `retired_histories`; the four `GeneratedData` reads; the scenario names above.
No tag (nothing here draws), command or name in a universe's directory.

## Risks and open points

- **Brainstorm correction: a contact's time is solved along the observer's path.** Spec 544-545
  has a sensor solve the light cone "against" the source's history. The equation is solved both
  ways: a contact's reception time forwards, from the emission at a piece start along the
  receiver's path (Design note 10), and what is seen now backwards, against the history (note 6).
- **Decision 6: none found.** Nothing here is paid for exact replay alone: the history and τ are
  play state, and the compensated sums and fixed quadratures cost nanoseconds.
- **Strong fields.** Above w/c² of 10⁻⁵ (near a white dwarf or a neutron star) the weak-field
  metric itself fails note 3's bound; a later plan that flies there needs a stronger one.
- **The backward reading of fast sources.** `retarded_in_system`'s fixed point stops after 10
  corrections (`in_system.rs:58-70`), so it holds a source to about 0.01 c across a system; the
  sensors plan widens it where its contacts are faster.
- **The sim's body readings are barycentric** (R6.6). `retarded_in_system` over a body's track is
  Newtonian in the barycentre's frame (`in_system.rs:19-21`) and differs from the galaxy's rest
  frame by about β_C times the light time, some 0.4 s an au at 230 km/s; a craft read through
  `rebased` does not. Unifying the sim's `observe` is a later plan's, if one needs it.
- **Velocity in old light.** The tolerance bounds position only; a fitted piece's velocity, which
  a sensors plan's Doppler would read, can be worse. That plan states its own bound if it needs
  one.
- **A horizon that grows.** A system occupied after a compaction pass finds the older past pruned
  and the source absent then (`TraceInSystemError::NotPresentThen`), which is honest about what was
  kept.
- **Size and cost.** H of some 9 years (note 9) keeps every burn of a busy craft until note 7 merges
  it; T6 records a year's pieces and bytes a craft, and a size that weighs on G05's save or the tick
  budget is a finding (R3.25). Each fold sums `system_potential` at four nodes, over every star and
  body of the system; T10 records its share of the 100,000× tick, a miss of the budget a finding.

### Re-validate first

Decision 11 (2026-12-22) ended the first series with the ECS, G01 to G03. Before a task of this plan
starts, run the `revalidate-plan` skill over it against the ECS as built, and ask of each task
whether it belongs to the series then open, as the README's "What belongs in this series" asks it of
the ECS. Known already:

- **G08 first,** with its own "Re-validate first". `Consumes` above names `spawn.rs`,
  `SessionState`, `NoGeneration`, `serde_forms` and `sets { craft: [Ship] }` as G03's: the set comes
  with G08, the rest with the plans the README's "Shared names" gives.
- **After each sync.** G03's wrapper calls `World::sync` and then `cancel_owned` over `despawned()`,
  and nothing else. This plan adds the after-sync call and its argument (R7.4), and with it any rule
  on who may spawn or despawn (L12.9).
- **`out_of_rows { }`** is G02.T11's, not built (L12.2): the `relativity` group's columns need the
  mark only once G10 consumes rows.
- **The full potential.** `FixedField` and `DirectGeneration` over a galaxy built
  `with_full_potential` (R4.16) hold already for any replay or check of a cached reader that comes
  before T2 (G04 and G05, "Re-validate first").
