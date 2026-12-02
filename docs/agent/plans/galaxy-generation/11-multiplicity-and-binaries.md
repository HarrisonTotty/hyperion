# Plan 11: Multiplicity and Interacting Binaries

- **Milestone:** M4.
- **Depends on:** [06 Stars](06-stellar-stage.md),
  [09 Large features and catalogue classes](09-features-and-catalogue-classes.md),
  [15 Offline fitting](15-offline-fitting.md). It also reads what
  [08 Velocities, kicks and displaced objects](08-velocities-kicks-displaced.md) built, which plan
  09 already depends on.
- **Brainstorm sections covered** (by heading, in
  [the brainstorm](../../brainstorming/galaxy-generation.md)): the multiplicity bullet of "Systems
  and stars"; the "Interacting binaries" row and the closing paragraphs of "Covering every class of
  star"; the Type Ia bullets of "Supernova remnants: one route, not two" as far as they concern the
  grid's binaries (the explosion mark, "redraw on the same stream"); the rows "Stellar mergers",
  "Neutron-star mergers", "X-ray binaries" and "Accreting white dwarfs" of the class table in
  "Events in time", and the binary events of its two constructions; the binarity sentences of
  "Displaced objects: kicks and runaways" (stripped share, low mode keeps companions, released
  companions, "draw their class accordingly"); the "Recycled objects" bullet of "What is inside a
  cluster today" as far as the binary stage draws conditionally on a member's class; the all-stars
  test of "Sizing the layers" and "The scaling of Chabrier's high-mass branch" under "Open
  questions"; "multiplicity by mass" and "most double neutron stars at low eccentricity" under
  "Testing"; the first sentence of "Orbits and time" (Keplerian elements on rails) for stellar
  orbits; step 9 of "Suggested order of attack".

## Goal

When this plan is done, a system is no longer one star. Every system draws its multiplicity from the
observed fractions for its primary's mass, companions with observed mass ratios, periods and
eccentricities, and a hierarchy that is stable by construction. Each star has a position in the
system frame that is a pure function of time. A binary close enough to interact is run forward once
through the formulae of Hurley, Tout and Pols (2002) to a timeline from which its state at any age
is read, and the named classes fall out of that state: blue stragglers, hot subdwarfs, cataclysmic
variables, X-ray binaries, millisecond pulsars, symbiotic stars, Type Ia progenitors. The grid's
binaries are conditional on what the catalogue owns: explosion as a Type Ia is a thinning mark at
the observed rate, and a binary that comes out exploded, or inside one of the four binary catalogue
classes, redraws on the same stream. Those four classes (stellar mergers, neutron-star mergers,
X-ray binaries, accreting white dwarfs) are registered with plan 09's catalogue, each with a
conditional sampler whose table plan 15 fits, and their events (novae, dwarf novae, X-ray transients
and bursts, Be/X outbursts, luminous red novae, kilonovae) come from plan 06's two constructions.
Binarity agrees with plan 08's class table. The protocol's system summary and the `GALAXY` display
show every star of a system.

## Scope and non-goals

In scope:

- The multiplicity model (one source of truth for every quadrature that needs it), the hierarchy
  draw, stellar orbits as Keplerian elements, star positions in the system frame at any time.
- Brown-dwarf companions, which no other plan owns: plan 13 places the free-floating ones only. They
  are drawn on streams of their own from the same mass-ratio law continued below 0.08 M☉, take their
  state from plan 06's cooling fits, and stay out of every stellar quadrature (Design note 15).
- The binary evolution engine, its timeline, state at any age, and the derived binary classes.
- The Type Ia coupling on the grid side, and the grid's conditioning on the binary catalogue
  classes, with their shares entered in the share matrix.
- The four binary catalogue classes on the catalogue side, including their members on feature-level
  lists, and the conditional draws for cluster members marked as recycled objects.
- Binary events and their light curves.
- Agreement with plan 08: stripped share, low mode, released companions, runaways.
- The all-stars mass-function test, the quadrature that plan 15 fits Chabrier's scaling against, and
  the statistical tests the brainstorm names for binaries.
- Protocol and display: stars, hierarchy and orbits in the system summary.

Non-goals:

- The Type Ia _catalogue entries_ and their shells (delay first, then the binary). Plan 09 owns
  them. This plan supplies the functions that entry needs from the binary stage (Peters's inspiral,
  post-envelope separation) and nothing else.
- Fitting any table. This plan owns the shapes of `tables::binary` and ships scratch values in them;
  plan 15 fits the contents (Design note 13).
- The luminous blue variables' catalogue class. They are single stars, and plan 09 owns the class
  (`catalogue_classes::lbv::LbvProcess`, `ClassId` 4).
- Planets in binaries (stable zones after Holman and Wiegert). Plan 14. This plan exposes the orbit
  elements it needs.
- Observation at retarded time and alerts. Plan 12. Every function here takes a time and is
  symmetric in it, which is all plan 12 needs.
- A `SYSTEM` display. Plan 14. Here the `GALAXY` display's readout lists the stars.

## Provides

All Rust paths are under `hyperion_sim`. Signatures are sketches.

### Additions to plan 01's `units` and `coords`

`units::Days` (P11.T1.a). `units::GravitationalParameter`, μ = GM in m³ s⁻² (P11.T3.a, ruling 33 of
2026-09-22), beside plan 01's `units::consts::{GM_SUN, GM_JUPITER, GM_EARTH,
GRAVITATIONAL_CONSTANT}`, which are bare `f64`s. `coords::{SystemVector, SystemVelocity}`: a
displacement and a velocity in the system frame's axes, `f64` metres and metres per second, beside
plan 01's `SystemPosition` (a position from the barycentre, `[f64; 3]` metres). Plan 01 owns
`coords` and has no equivalent (its `GalacticDisplacement` and `GalacticVelocity` are in the
galactic frame). Plan 01 split the module into files, so P11.T3.a adds the two types to
`src/coords/frames.rs`, beside `SystemPosition` and `BodyPosition`, re-exports them from
`coords/mod.rs`, and keeps that file's frame guard: no conversion to a galactic or body vector
without an explicit origin, and a `compile_fail` doctest against mixing frames. Plan 14 uses all
three.

### `orbit`

```rust
/// Keplerian elements of a relative orbit at the epoch. Angles in the system frame of plan 01.
pub struct KeplerElements { /* semi_major_axis: Metres, eccentricity: Eccentricity,
    inclination, ascending_node, argument_of_periapsis: Radians,
    mean_anomaly_at_epoch: Radians, period: Seconds */ }
pub struct Eccentricity(/* f64 in [0, 1) */);
pub fn solve_kepler(mean_anomaly: Radians, e: Eccentricity) -> Radians;   // eccentric anomaly
impl KeplerElements {
    pub fn relative_state_at(&self, t: UniverseTime) -> (SystemVector, SystemVelocity);
    pub fn periapsis(&self) -> Metres;
    pub fn apoapsis(&self) -> Metres;
}
pub fn roche_lobe_radius(q_donor_over_accretor: f64, separation: Metres) -> Metres; // Eggleton 1983
pub fn peters_merger_time(m1: SolarMasses, m2: SolarMasses, a: Metres, e: Eccentricity) -> Years;
pub fn peters_separation_for(m1: SolarMasses, m2: SolarMasses, t: Years) -> Metres; // circular
```

The sketch carries the period; μ = 4π²a³ ÷ P² follows from it, and ruling 33's `OrbitDto` puts μ on
the wire (P11.T13). `relative_state_at` reduces the mean anomaly from `UniverseTime`'s integer
seconds (`seconds()`, an `i64`, and `subsec_nanos()`) modulo the period before any conversion to
`f64`, and `solve_kepler` runs a fixed number of Newton iterations from a fixed starter and never
exits on a tolerance, so that every platform agrees (P14.T2.a's requirements, taken here from the
start). Plan 14 reuses `orbit` for planets and extends it with open orbits. Plan 09's
`galaxy::motion::KeplerOrbit` is a different thing and stays as it is: a state vector about the
central black hole in the galactic frame, propagated by universal variables. The two share `math`
and nothing else.

### `stellar::multiplicity`

```rust
pub struct MultiplicityModel { /* anchors by primary mass; version default */ }
impl MultiplicityModel {
    pub const fn default_v1() -> Self;
    pub fn multiple_fraction(&self, m1: SolarMasses) -> f64;
    pub fn companion_frequency(&self, m1: SolarMasses) -> f64;
    pub fn companion_count_pmf(&self, m1: SolarMasses) -> [f64; MAX_COMPANIONS + 1];
    pub fn period_distribution(&self, m1: SolarMasses) -> PeriodDistribution;   // log10 days
    pub fn mass_ratio_distribution(&self, m1: SolarMasses, period: Days) -> MassRatioDistribution;
    pub fn eccentricity_distribution(&self, period: Days) -> EccentricityDistribution;
}
pub const MAX_COMPANIONS: usize = 5;                 // stellar companions
pub const MIN_COMPANION_MASS: SolarMasses;           // 0.08, the stellar floor
pub const MIN_SUBSTELLAR_COMPANION_MASS: SolarMasses; // 13 Jupiter masses (Design note 15)
pub const CIRCULARISATION_PERIOD: Days;              // 11.6 d, Raghavan et al. 2010

// Quadratures, deterministic, fixed nodes, stars only (no brown dwarfs). Plan 02's
// `fates::stars_below`, plan 08's `displaced::binarity::stripped_share` and plan 15's P15.T4.b
// call these.
pub fn all_stars_fraction_below(mf: &dyn MassFunction, model: &MultiplicityModel,
    m: SolarMasses) -> f64;
pub fn mean_companion_mass_per_system(mf: &dyn MassFunction, model: &MultiplicityModel)
    -> SolarMasses;
pub fn stripped_share(model: &MultiplicityModel, m1: SolarMasses, comp: &Composition,
    interacting_periastron: impl Fn(SolarMasses, f64, &Composition) -> Metres) -> f64;

pub struct SystemHierarchy { /* nodes: Vec<HierarchyNode>, stars: Vec<StarSlot> */ }
pub enum HierarchyNode { Star(StarIndex), Pair { inner: NodeIndex, outer: NodeIndex,
    orbit: KeplerElements } }
pub struct StarSlot { /* body: BodyId, initial_mass: SolarMasses, kind: Star | BrownDwarf */ }
pub enum MultiplicityContext { Free, ForcedSingle,
    ForcedMultiple { max_separation: Option<Metres> } }
pub fn draw_hierarchy(galaxy: &Galaxy, record: &SystemRecord, ctx: MultiplicityContext,
    attempt: RedrawAttempt) -> SystemHierarchy;
pub fn star_positions_at(h: &SystemHierarchy, t: UniverseTime,
    out: &mut Vec<(BodyId, SystemPosition)>);
pub const STAR_BODY_INDEX_END: u16 = 16;             // body indices 0..16: plan 14's slot 0x00
// The redraw attempt lives here, because P11.T2.a uses it before `stellar::binary` exists;
// `stellar::binary` re-exports all three.
pub struct RedrawAttempt(/* u8, 0..MAX_REDRAWS */);
pub const MAX_REDRAWS: u8 = 8;
pub const DRAWS_PER_ATTEMPT: u64 = 64;               // words; equals plan 06's `ATTEMPT_WORDS`
// R06's ask A (P11.T16; decision-r06-census-cost §7, decision-p11-t16-hierarchy-bound): the
// hierarchy of every attempt `SystemStars::generate` can keep, drawn by the generator's own draw,
// so exact by construction, for the sky census's bound star by star (rendering plan R06,
// R06.T8.g). Reads the draw's words only.
pub struct HierarchyBound { /* attempts: attempt 0 first, then each later attempt while the one
    before holds a star–star pair; the fallback, the primary alone */ }
pub struct AttemptBound { /* attempt; stars: index, body, kind and initial mass (bit for bit);
    pairs `run_pairs` may run: their two stars and drawn periastron (bit for bit); may_carve */ }
pub struct BoundPair { /* as built: node; two StarIndex, inner first; drawn periastron (m) */ }
pub fn hierarchy_bound(galaxy: &Galaxy, record: &SystemRecord, composition: &Composition)
    -> HierarchyBound;
```

### `stellar::binary`

```rust
pub struct BinaryInput { /* m1, m2: SolarMasses, comp: Composition, orbit: KeplerElements,
    draws: [StarDraws; 2] (plan 06, which hold each star's kick draws) */ }
pub fn can_interact(input: &BinaryInput, until_age: Years) -> bool;       // the cheap pre-test
pub fn evolve(input: &BinaryInput, until_age: Years) -> BinaryTimeline;   // "run forward once"
pub struct BinaryTimeline { /* segments: Vec<Segment>, pooled_ia: Option<PooledIaEvent> */ }
pub enum SegmentKind { Detached, StableTransfer { donor: Component }, CommonEnvelope,
    Merged, Disrupted { by: Component }, Contact }
impl BinaryTimeline {
    pub fn state_at(&self, age: Years) -> BinaryState;      // continuous within a segment
    pub fn merger_age(&self) -> Option<Years>;
    pub fn supernova_ages(&self) -> [Option<Years>; 2];
}
pub struct BinaryState { /* stars: [StarState; 2] (plan 06), orbit: Option<KeplerElements>,
    transfer_rate: Option<SolarMassesPerYear>, kind: SegmentKind */ }
pub enum BinaryClass { None, Algol, Contact, BlueStraggler, HotSubdwarf, RCoronaeBorealis,
    Symbiotic, CataclysmicVariable(CvKind), LowMassXrayBinary(XrbKind),
    HighMassXrayBinary(HmxbKind),
    MillisecondPulsar, DoubleNeutronStar, DoubleWhiteDwarf, TypeIaProgenitor }
pub fn classify(state: &BinaryState) -> BinaryClass;
pub enum CarvedClass { AccretingWdFast, AccretingWdSlow, XrayBinary, StellarMerger,
    NeutronStarMerger }
pub fn carved_class(timeline: &BinaryTimeline, age_at_epoch: Years) -> Option<CarvedClass>;
pub use crate::stellar::multiplicity::{RedrawAttempt, MAX_REDRAWS, DRAWS_PER_ATTEMPT};
pub enum MergedBinaryFate { StaysJudgedOnPairVelocity, StaysJudgedOnKick, Ejected }
pub const CLUSTER_MERGED_BINARY_FATE: MergedBinaryFate; // the default P15.T5.c reviewed
```

The census's bound on a pair's light (P11.T17, R06's ask B, `decision-r06-census-cost.md` §7;
interface ruled in `decision-p11-t16-hierarchy-bound.md` §5):
`PairLight { Detached, Unchanged, Remnants, Bright(Magnitudes) }` and
`pair_light_bound(a, b, periastron_min, composition, ages) -> Option<PairLight>`, over fitted
tables only (T17.a's `tables::binary_reach`, T17.b's pair-light tables), for rendering plan
R06.T8.g. T17.a also provides the reach table's reader,
`largest_radius_bound(masses, composition, age) -> Option<ReachBound>`.

### `stellar::system` (extends plan 06's `SystemStars`)

```rust
// Plan 06's type, now holding every star: hierarchy, one StarModel per star, a BinaryTimeline per
// interacting pair. Still state at the epoch, still cacheable. `generate` keeps its signature.
impl SystemStars {
    pub fn generate_in(galaxy: &Galaxy, record: &SystemRecord, ctx: MultiplicityContext) -> Self;
    pub fn hierarchy(&self) -> &SystemHierarchy;
    pub fn star_count(&self) -> u8;
    pub fn binary_state_at(&self, pair: NodeIndex, t: UniverseTime) -> Option<BinaryState>;
    pub fn system_mass_at(&self, t: UniverseTime) -> SolarMasses;
    pub fn recoil(&self) -> Option<SystemVelocity>;          // the pair's, after a low-mode kick
}
// `summary_at` and `brief_at` (plan 06) now cover all stars: `brief_at` is the primary's state as
// the system's summary gives it (P11.T11.a); `SystemSummary` gains
// `hierarchy: HierarchySummary`, and `StarSummary` gains `binary_class: BinaryClass`.
pub struct MultiplicityFates<F: StellarFates>(/* wraps plan 06's fates */); // plan 02's seam
```

### Catalogue classes and events

- In `galaxy::catalogue_classes::binary`: `StellarMergers`, `NeutronStarMergers`, `XrayBinaries`,
  `AccretingWdFast` and `AccretingWdSlow`, implementations of plan 09's `ClassProcess`. The first
  four take the `ClassId` values plan 09 reserved: `STELLAR_MERGER = 2`, `NEUTRON_STAR_MERGER = 3`,
  `XRAY_BINARY = 5`, `ACCRETING_WHITE_DWARF = 6` (the fast hosts). The fifth,
  `ACCRETING_WHITE_DWARF_SLOW = 8`, comes after plan 09's `TIDAL_DISRUPTION_VICTIM = 7` and is
  reserved in plan 09's registry with the other four (Design note 12); that registry, in
  `galaxy/catalogue_classes/mod.rs`, is the only place a value is allocated. Value 4 is plan 09's
  luminous blue variables.
- `stellar::binary::scan::{AwdScanMarks, XrbScanMarks, scan_marks}`: the cheap marks a galaxy-wide
  scan needs (epoch position, velocity, recurrence period, event key, and for a slow host its
  eruption times inside the source horizon), drawn without the rest of the system.
  `scan::engine_calls()` is a test-build counter of calls into `evolve`. Plan 12 consumes these.
- Event tags in plan 01's `event_tags!` registry (`id/event_tags.rs`), in the block 0x0300–0x03FF
  that plan 06 sets aside for this plan: `0x0300 NOVA`, `0x0301 DWARF_NOVA`,
  `0x0302 XRAY_TRANSIENT`, `0x0303 XRAY_BURST`, `0x0304 BEX_GIANT_OUTBURST`,
  `0x0305 LUMINOUS_RED_NOVA`, `0x0306 KILONOVA`. The last two are one-shot: bin 0, number 0, as plan
  09's `SUPERNOVA` is.
- `stellar::binary::events::{BinaryEventKind, BinaryEvent, events_in, active_at, light_curve}`, in
  the shape of plan 06's `stellar::events`, over its
  `events::{EventSeries, TimeWindow, PoissonBins, MonotonePhase, PhaseClock, LinearClock}`: every
  construction takes an `&EventSeries`, built by `EventSeries::new(seed, tag, subject)`.
  `light_curve(event, dt, band)` takes plan 07's `galaxy::gas::ccm::Band` (not re-exported from
  `gas`) and returns `Watts`; the X-ray
  luminosity of an X-ray event is a separate function, `xray_luminosity(event, dt) -> Watts`,
  because plan 07's `Band` has no X-ray value.

### Tables (`tables::binary`: shapes here, contents plan 15's)

```rust
pub enum IaPoolChannel { Merger, Accretion }                 // sub-Chandrasekhar cases included
pub struct IaYieldTable { /* eta: [[f64; 2]; 24], by delay bin of plan 15's
    `tables::type_ia_delay::DELAY_EDGES` and by IaPoolChannel; each in [0, 1] */ }
pub struct ClassSamplerTable { /* per mark of the class, conditional CDFs on 17-point grids, in
    the manner of plan 15's `PRIMARY_MASS_CDF`; the mark list is fixed per class in T8 */ }
pub struct ClassShareTable { /* per class and population: hosts per solar mass formed, and the
    share of them that each of layers A–E gives up */ }
pub const IA_YIELD: IaYieldTable;
pub const AWD_SAMPLER: ClassSamplerTable;   // likewise XRB_SAMPLER, MERGER_SAMPLER, NSM_SAMPLER
pub const CLASS_SHARES: ClassShareTable;
```

The reader types over them are `stellar::binary::ia::IaExplosionMark` and
`stellar::binary::sampler::ClassSampler`. `AWD_SAMPLER` serves both accreting white dwarf classes:
the recurrence period is one of its marks and the split is a test on it. Until P15.T9.b and
P15.T10.b land, the constants hold the scratch values of Design note 13. `tables::MANIFEST` exists
since plan 15's P15.T2, but it lists only the tables that `hyperion-fit` writes, so it does not list
`tables::binary`, whose values are written by hand: the file says it is provisional in its header
(`@provisional`, in plan 15's grammar) until plan 15's task for it exists.

### Domain tags (never renamed)

Entries of plan 01's single `domain_tags!` registry in `rng/tags.rs`, under a "Plan 11" heading,
each added by the task that first draws on it. Scope `System`: `system.multiplicity`,
`system.hierarchy`, `system.substellar`. Scope `Body`, keyed by the `BodyId` of the star an orbit
brings in (Design note 5): `binary.orbit`, `binary.orientation`, `binary.phase`, `binary.kick`,
`binary.ia_mark`, `binary.ce`. Scope `System`, under plan 09's reserved prefix `class.`, for the
catalogue side's candidates: `class.awd`, `class.xrb`, `class.merger`, `class.nsm`. Event keys: one
`DomainTag` of scope `Event` per event tag above, as plan 01's `event_tags!` requires. Streams are
opened with `Stream::open(seed, tag, ObjectKey::from(id))`. The "Plan 11" heading is appended at the
end of the `domain_tags!` list, whatever the plan number, because the macro's order fixes
`tags::ALL`, which `tests/golden/rng/tags.golden` pins; the task that adds a tag regenerates that
golden with `domain_tags_are_pinned` (in `tests/foundation_golden.rs`).

### Protocol and client

- `hyperion-protocol`: `BinaryClassDto`, `OrbitDto`, `HierarchyDto`; plan 06's `SystemSummaryDto`
  gains `hierarchy`, its `StarSummaryDto` gains `body_index` and `binary_class`, and its
  `StellarBriefDto` gains `star_count: u8`. All are additive fields on plan 06's `system_summary`
  request kind and on plan 04's `systems_in_range` rows; this plan adds no request kind. By ruling
  33 of 2026-09-22, `OrbitDto` carries the whole element set, so that the client can place a body
  and propagate it (plan 14's D18): the period, semi-major axis, eccentricity and inclination, the
  longitude of the ascending node, the argument of periapsis and the mean anomaly at the epoch (all
  angles in radians), and the gravitational parameter μ in m³ s⁻². `HierarchyDto` carries each
  component's mass, so that the client can place the stars about their barycentres. P11.T13 designs
  the exact fields.
- `apps/hyperion`: `StarList` component; `formatOrbit` helpers.

### Test helpers

`crates/hyperion-sim/tests/common/binaries.rs`: `sample_systems(galaxy, layer, n)`,
`sample_binaries_by_mass(..)`, `brute_force_class_members(galaxy, class, n)` (prior sampling with no
carve-out: every attempt-0 binary that `carved_class` puts in the class, for checking samplers; plan
15's P15.T10.b calls it, so it is also exported from `stellar::binary::testing` behind the `testing`
feature, as plan 06 does for its samplers).

## Consumes

Names are those of the owning plans' Provides as they stand; the owning plan is authoritative, and
where a name has changed by the time this plan runs only the call sites here change. Re-validated
against the code at `9d8e775` (see Risks): where an item is built, its real path or signature is
given; where it is not, the task that builds it is named.

- **Plan 01:** `math`; `rng::{Seed, Stream, DomainTag, ObjectKey, Mark, Threshold, Thresholds}`,
  `Stream::open(seed, tag, object)` with random access by `word_at(n)` and `seek(n)`, the
  `domain_tags!` registry in `rng/tags.rs`; the samplers, as `Stream` methods (`uniform`,
  `uniform_in`, `normal(mean, sigma)`, `log_normal(mu_ln, sigma_ln)`, `log_normal_dex`,
  `power_law(&PowerLaw)`) and types (`PowerLaw::new(exponent, lo, hi)`, a density ∝ x^−exponent with
  the exponent-1 case, returning a `Result`; `PiecewiseLinear::new`, also a `Result`, drawn with
  `.sample(&mut stream)`); integer-threshold decisions (`Stream::{mark, decide, pick}`,
  `Threshold::{from_probability, from_ratio}`, `Thresholds::from_weights(weights, bound)`,
  `Mark::{is_below, pick, pick_weighted}`); `rng::EventKey` (`EventKey::derive(seed, tag, subject)`)
  and the `event_tags!` registry in `id/event_tags.rs`; `units`; `time::{UniverseTime, Span}`,
  `CLOCK_WINDOW_H`, `LIGHT_CROSSING_L`, `SourceHorizon` and `ClockWindow`, where `UniverseTime` is
  an `i64` of seconds and a `u32` of nanoseconds (`seconds()`, `subsec_nanos()`,
  `since_epoch() -> Span`); `coords::SystemPosition` (in `coords/frames.rs`);
  `id::{SystemId, BodyId, EventId, EventTag}` (`BodyId::new`, `body_index()`); `GENERATOR_VERSION`
  (a `GeneratorVersion`, 11 at `9d8e775`); from `hyperion-testkit`, the `golden!` harness with
  `GoldenWriter`, through which a new golden is written so that it can be re-blessed, `stats`
  (`chi_square_gof`, `ks_one_sample`, `assert_poisson_count`), `order::assert_order_independent`;
  slow tests marked `#[ignore = "slow: …"]`, run by `just test-slow`; `just bench`.
- **Plan 02:** `imf::{MassFunction, Kroupa, Chabrier}` (with `Chabrier::high_mass_scale`, which
  returns the scale the value was built with: `Chabrier::provisional()`, the default, uses
  `Chabrier::PROVISIONAL_HIGH_MASS_SCALE` = 0.68 until plan 15's P15.T4.b fits
  `tables::chabrier::HIGH_MASS_BRANCH_SCALE`, which does not exist yet); the seam, the trait
  `galaxy::fates::StellarFates` (`lifetime`, `remnant_mass`, `mean_companions`, `breaks`) and the
  free functions over it, `fates::mean_present_mass(f, fates, ages)`,
  `fates::stars_below(f, fates, m)` and `fates::mean_stars_per_system(f, fates)`, with
  `ProvisionalFates` (Design note 1). `Galaxy` holds no fates: `galaxy/params/derive.rs` builds a
  `ProvisionalFates` in `mean_masses` and `build`, which plan 06's P06.T30.a turns into
  `fates_for(population)`. `galaxy::shares::ShareMatrix`;
  `potential::PotentialTables::tidal_radius(&self, m: SolarMasses, p: &PointLy) -> Metres`.
- **Plan 03:** `placement::{SystemRecord, resolve}` (`resolve(galaxy, id)`; the record's
  `epoch_position()`, `primary_initial_mass()`, `age_at_epoch()`, `age_at(t)`, `existence_at(t)`),
  `query::{RangeQuery, SystemSource}`, `check_index_headroom(galaxy)`, the test helper
  `sunlike_point(&Galaxy) -> GalacticPosition` in `crates/hyperion-sim/tests/common/mod.rs`.
- **Plan 06:** built at `9d8e775`: `StarState`, `Phase`, `ObjectKind` (in `stellar::state`,
  re-exported from `stellar`), `Composition`;
  `StarDraws::{for_star, for_attempt, from_parts, median}` (`for_attempt` takes an `attempt: u32`),
  whose attempt block is 64 words (`stellar::draws::ATTEMPT_WORDS`; a normal takes two), and the
  provisional companion-stripped mark on the permanent stream `star.stripped`, which
  `StarDraws::stripped()` returns as a `Mark`; `stellar::sse::{ZCoeffs, WindRecipe}`, `sse::zams`
  and `stellar::remnant::{CompactRemnant, RemnantKind, RemnantRecipe}` (whose `CompactRemnant::new`
  is `pub(crate)`); the generic `events` module (P06.T27): `events::{EventSeries, TimeWindow}` with
  the constructions `PoissonBins` and `MonotonePhase` and their `RateModel`, `PhaseClock` and
  `LinearClock`, where `RateModel::bound` takes the bin's `TimeWindow` and returns
  `events::EventsPerSecond`, and `events::testing::assert_partition_independent`; the rule that body
  index 0 is the primary and companions are numbered from 1; the event-tag block 0x0300–0x03FF. Not
  built yet, by the task that builds it: `stellar::sse::{Track, evolve, lifetime}` with
  `Track::max_radius_until` (P06.T10.c–e) and `turn_off_mass` (P06.T10.e); the helium-star entry
  point of P06.T9, which exists only as the crate-private phase evaluator
  `sse::helium::HeliumStar::new(m)` (ages in Myr from the helium zero-age main sequence, returning a
  `PhasePoint`), inside the private module `sse::helium`; by ruling 34, `Track` gains a constructor
  from a helium-star mass when T4 first needs it, and `HeliumStar` stays crate-private; `StarModel`
  (P06.T29.a); `SystemStars` with `generate`, `summary_at`, `brief_at`, `death_time` and
  `natal_kick`, and `ClockDeath` (P06.T29.b); from `stellar::remnant`, `KickLaw`, `StandardKickLaw`,
  `KickLawParams` (with its provisional `stripped_share`), `NatalKick`, `KickMode` (P06.T19),
  `Stripping`, `CollapseChannel`, `ProgenitorAtDeath` (P06.T10.e, T18), the pulsar spin-down closed
  form (P06.T21.b); `stellar::classify` (P06.T23); `substellar::cooling` (P06.T13);
  `stellar::fates::TrackFates` (P06.T30.b); the protocol's `system_summary` kind with
  `SystemSummaryDto`, `StarSummaryDto` and `StellarBriefDto` (P06.T33).
- **Plan 07:** `galaxy::gas::ccm::Band` (not re-exported from `gas`), for light curves.
- **Plan 08** (not built at `9d8e775`; until P08.T12.c the primary's draws are attempt 0, as the
  slice records in T2.c): on `SystemRecord`, `placement_class() -> PlacementClass` (`Alive`,
  `Retained`, `Displaced { class, kind }` with `DisplacedKind::{Remnant, Runaway, Walkaway}`),
  `mark_attempt()` and `kick_constraint()`, which plan 06's primary draws already honour; the seam
  `displaced::binarity::stripped_share(m, &Composition)` and `ClassTable::stripped_share_used`;
  `displaced::runaway::RunawayModel` (the runaway and walkaway shares this plan must reproduce);
  `kick_bins::speed_bin_shares` (the low-mode share).
- **Plan 09** (not built at `9d8e775`): from `catalogue_classes`, `ClassId`, `ClassProcess`,
  `CatalogueClassSource`, `CatalogueClassCell` and `CatalogueCellKey`, with the reserved values 2,
  3, 5 and 6 and `ClassId::cell_log2_ly()`; the `111` prefix encoding through plan 01's
  `CatalogueSystemId`; the catalogue grid walk;
  `features::members::{MemberRecord, FeatureLevelList}` and the rule that feature-level lists append
  later classes after its own (its design note 16); `features::interior::{MemberClass, ClassKind}`
  with the binary classes and the recycled-object marks of P09.T9.e;
  `features::cluster::ClusterModel` (`sigma(r)`, for the hard–soft boundary);
  `features::shares::FeatureShares::field_factor`; layer D gives up `type_ia::ancient_share`
  through `Galaxy::layer_d_kept` (P09.T35, from 26), not `field_factor`; the Type Ia entry (`type_ia::IaProgenitor`) and the requirement its
  P09.T35 records, that this plan's binaries redraw any explosion before +H (its debug hook
  `displaced::site::keeps_a_recent_type_ia`, asserted in `SystemStars::generate_with`, which P11.T6
  wires to `carved_class`);
  `catalogue_classes::testing::assert_complementary`.
- **Plan 15** (not built at `9d8e775`: `hyperion-fit` holds only plan 02's `mge` task, and neither
  `tables::type_ia_delay` nor `tables::MANIFEST` exists): `tables::type_ia_delay::DELAY_EDGES`;
  `tables::MANIFEST`; the tasks P15.T4.b, P15.T5.c, P15.T9.b and P15.T10.b, which call this plan's
  code and fill this plan's `tables::binary` (Design note 13).
- **Plans 04 and 05:** the request envelope (`RequestBody`, `ResponseBody`, `REQUEST_KINDS`);
  `SystemsInRange` rows (the wire `SystemRecord`); under `apps/hyperion/src/renderer/src/`,
  `displays/galaxy/{SystemList, SystemReadout}.tsx`, `lib/format.ts`, `components/SunGlyph.tsx`
  and `components/SolarMassUnit.tsx`.

## Design notes

1. **One multiplicity model, and the stripped mark stays the primary draw.** Three earlier stand-ins
   exist. Plan 02's `ProvisionalFates::mean_companions` (0.30, 0.60, 1.0 and 1.3 for primaries of
   0.08–0.5, 0.5–1.5, 1.5–16 and over 16 M☉, Duchêne and Kraus's bins as published; plan 02's R11)
   feeds `mean_present_mass` and `stars_below`, which average a companion over a mass ratio uniform
   on 0.1–1 inside the quadrature. Plan 06's `KickLawParams::stripped_share` is a constant 0.25.
   Plan 08's `displaced::binarity::stripped_share(m, comp)` returns that constant, and it is the one
   function both plan 08's class quadrature and plan 06's provisional mark read. `MultiplicityModel`
   becomes the single source for all of them: `MultiplicityFates` on plan 02's seam, which T1.d
   widens by one provided method for the mass ratio so that the uniform stand-in stays the default
   of `ProvisionalFates`; and this plan's `stripped_share` behind plan 08's seam. Plan 02 states the
   price: the system count N scales every density, so replacing the fates moves every star. That
   bump is taken once, in T1.d. Plan 06 reserved the stripped mark's stream (`star.stripped`) and
   meaning and asks this plan to draw binaries conditional on it. So for a primary of 8 M☉ or more
   the mark is drawn first, with probability `stripped_share(m₁, Z)`, and the innermost orbit is
   then drawn by inverse transform on the period distribution restricted to the interacting range
   when the mark is set, and to its complement when it is not. That is an exact conditional draw,
   needs no redraw, and keeps plan 08's class table, which is computed from the mark, valid.
2. **Anchors.** Multiple fraction and companion frequency are interpolated linearly in log mass
   between the anchors of Duchêne and Kraus (2013, their summary table): (0.09 M☉: 22%, 0.22),
   (0.25: 26%, 0.33), (1.0: 44%, 0.62), (2.7: 50%, 1.0), (11: 60%, 1.0), (30: 80%, 1.3), constant
   outside. The number of companions of a multiple is 1 plus a geometric variate of ratio 1 −
   fraction ÷ frequency, truncated at five companions. For Sun-like primaries that gives 56 : 31 : 9
   : 4, against Raghavan et al.'s 56 : 33 : 8 : 3.
3. **Periods, ratios, eccentricities.** Periods are log-normal in log₁₀(P ÷ day): mean 5.03 and σ
   2.28 for Sun-like primaries (Raghavan et al. 2010), mean 3.85 and σ 1.95 for M dwarfs, and for
   primaries above 2 M☉ a mixture with a close component whose weight rises to 0.7 for O stars
   (Duchêne and Kraus 2013, section 3; Sana et al. 2012). The M dwarf width is from memory and may
   be nearer 1.3 in their summary table. Mass ratios follow q^γ on [0.08 M☉ ÷ m₁, 1] with γ by
   primary mass (0.4 M dwarfs, 0.3 Sun-like, −0.5 for wide pairs of A and B stars, −0.1 for close
   pairs of O stars), plus a twin excess for periods under 100 days. Eccentricity is zero under 11.6
   days, thermal above 10³ days and flat between, capped so that periastron stays outside the
   circularisation separation. Every constant is re-checked against the two papers in P11.T1.
4. **Stable by construction.** A hierarchy is built inside out. Each outer orbit is drawn from the
   same period distribution conditioned on the Mardling and Aarseth (2001) criterion against the
   orbit inside it, by redraw on its own draw numbers, and on its apocentre lying inside half the
   system's tidal radius. The brainstorm asks only for "hierarchical"; a named criterion makes it a
   property test. The source is not in the brainstorm's list and is re-checked in P11.T2.
5. **Body indices and stream keys.** Stars take body indices 0 to 15, the primary at 0 as plan 06
   fixed, the rest depth-first through the hierarchy with a pair's inner member before its outer
   one, and a brown-dwarf companion last. Plan 14 fixes `body_index` as `slot << 8 | sub` with the
   stellar level in slot `0x00`, subs `0x00`–`0x0F`, which is exactly this range, so planets, moons
   and rings never collide with a star. A pair's streams (`binary.*`) are keyed by the `BodyId` of
   the lowest-indexed star of its outer member, "the star the orbit brings in"; with the numbering
   above no two pairs share a key. A system's ID, layer and census band stay those of its primary's
   initial mass, whatever mass transfer does later. _(Ruling 81: above the 1.5–3 M☉ blend, draws
   are keyed by draw slot and bodies numbered after sorting; later `binary.*` tags key by
   `pair_key`, still distinct per pair. See Risks, "Ruling 81 as built".)_
6. **"Run forward once" means a timeline.** `evolve` integrates a binary once, from zero age to its
   age at +H, and returns an ordered list of segments with their boundary ages and parameters. State
   at any age is a lookup plus closed forms inside the segment (single-star evolution of each
   component at its effective mass and age offset, Peters's decay, a constant mean transfer rate).
   That keeps state continuous in time, open to random access and free of replay, as "Events in
   time" demands. The timeline is derived data; the caller may cache it with the system.
7. **Only close pairs run.** `can_interact` compares periastron with the Roche-filling separation
   for each star's largest radius up to the age in question (Eggleton 1983; plan 06's radius bound).
   _(P11.T4.j, ruling p11-channels of 2026-10-06:)_ a pair can interact if it reaches that test on
   the drawn orbit, or after the decay the engine's sinks can make by then: magnetic braking at the
   tidal equilibrium spin, gravitational radiation and the spins' reservoir, bounded from above.
   Everything else is two single stars on an orbit that their core collapses change (BSE appendix
   A1; _P11.T4.l, ruling p11-supernova-pins of 2026-10-06:_ each collapse is applied once in closed
   form on the drawn orbit, widened by Jeans's mode for the winds, and the pre-test is asked again
   of a bound new orbit, from which the engine runs the pair if it can interact). Wind-fed
   symbiotics need no orbit change, so
   they are classified from the state of a wide pair. _(P11.T4.i, ruling p11-channels of
   2026-10-06:)_ the engine starts at the first arrival on the main sequence. A star that has not
   arrived by then is its own zero-age main-sequence star to the test and to the engine, its clock
   held at τ = 0 until its own arrival, and is shown on its own pre-main-sequence track until the
   pair touches it.
8. **The grid redraws; it does not veto.** "Events in time" says the cells draw conditional on not
   being in a class, the interacting-binaries row says the formulae run forward conditional on the
   system's class, and the Type Ia text says binaries that come out exploded redraw on the same
   stream. This plan reads all three the same way and applies the redraw to all five carved cases:
   exploded as a Type Ia by +H, and membership of the four binary classes. The class is one
   deterministic test on a binary's own marks, `carved_class`, evaluated identically on both sides:
   the grid rejects an attempt for which it is `Some`, which is rejection sampling and therefore an
   exact draw of the binary's marks conditional on not being in a class; the catalogue keeps only
   entries for which it is `Some(class)` (Design note 10). Nothing is counted twice, because no grid
   system can pass the test and every catalogue entry does. Two reasons rule out the supernova
   class's route, plan 03's `ClaimedByCatalogue`. First, cost: it would put the binary engine inside
   placement and `resolve`, whose budget is a microsecond or two a cell, and existence would be
   decided after placement. Second, counts: these classes' totals are observed, not what the
   formulae yield (Design note 11), and the formulae are known to be off several times over for Type
   Ia. A veto removes the engine's yield from the grid while the catalogue adds the observed count,
   so budgets would not close. With redraw the grid loses no system to the test, and each class's
   observed share is taken out of the share matrix instead (T7), so field plus catalogue equals the
   budget exactly in expectation. The price is that the primaries given up are not tilted towards
   the masses and ages that make the class: an error of the order of the class's share, 10⁻⁴ for the
   largest of the four, and the 2–4% of layer D that the brainstorm itself assigns to redraw.
9. **Redraw mechanics.** Attempt n uses draw numbers n × 64 to n × 64 + 63 on each `binary.*` stream
   and on `system.multiplicity` and `system.hierarchy`, and `StarDraws::for_attempt(seed, body, n)`
   for every companion, which is plan 06's block of 64 words (`stellar::draws::ATTEMPT_WORDS`). This
   redraw never touches the primary's own draws: they stay as plan 08 left them, the track draws at
   `record.mark_attempt()` and the remnant, stripped-mark and kick fields at whichever later attempt
   P08.T12.c's kick loop kept on that one track, because placement, the displaced classes and the
   supernova test have already read them. An attempt is a pure function of (ID, n). After eight
   attempts the last hierarchy is kept with its innermost period moved out of the interacting range;
   at a carve probability under 5% that happens less than once in 10¹⁰ systems.
10. **The catalogue side draws the present first.** Following the Type Ia entry, a binary class
    entry draws what defines it now (for an accreting white dwarf: the two masses, the period, the
    transfer rate; for a merger: its time T), then a history consistent with it from plan 15's
    table. It does not run the engine. It builds its `BinaryTimeline` directly from those marks
    (`BinaryTimeline::from_marks`: a detached history, the segment that holds now, and for a merger
    the inspiral to T and the merged star after), and the entry is kept only if `carved_class` of
    that timeline is its own class, which is how the test is the same function on both sides. The
    marks a galaxy-wide scan needs come first, on their own draws, because ten million hosts must be
    walked in seconds.
11. **Counts are observed.** As with Type Ia, the class totals come from measurement (Pala et al.
    2020; Corral-Santana et al. 2016; Kochanek et al. 2014; about ten neutron-star merger entries),
    through plan 15's share table, not from what the formulae yield. The grid redraws every binary
    that classifies into a class, so no host is outside the catalogue.
12. **Fast and slow accreting white dwarfs** are two class values, split where the nova recurrence
    period equals L. The brainstorm's class table has one row, "All, 6–12 × 10⁶"; the split comes
    from the research notes behind it and is kept for cost. About half the hosts recur more slowly
    than L and erupt at most once or twice inside the source horizon, so a slow host carries its
    eruption times there as its first cheap mark (one call of the monotone phase, made when the
    marks are drawn) and an alert scan skips every slow host that has none, while a fast host must
    be asked for its cycles in the retarded interval. Two class values let plan 12 give each its own
    reach, census and scan, and cost one registry entry. Both are "all hosts", as the class table
    says: every accreting white dwarf is in one of the two, and the 6–12 × 10⁶ is their sum.
13. **Scratch values until the fits land.** P15.T9.b (the explosion mark) and P15.T10.b (the four
    binary samplers) are fitted against this plan's engine, so they cannot exist before T4 and T5,
    while T6–T8 need tables to read. Plan 15 resolves the circle the way it does for every table but
    one: the consumer owns the shape and ships a scratch value. So this plan defines the shapes of
    `tables::binary` and commits scratch contents under a header that says so: η = 1 ÷ 6 in every
    bin of `IA_YIELD`; `CLASS_SHARES` scaled to the brainstorm's counts at Milky Way parameters
    (T7); and hand-made CDF blocks from the brainstorm's figures and T5's prior sample. The order
    is: T4–T5; then T6–T9 on scratch values, with P15.T9.b and P15.T10.b running beside them against
    the engine and `brute_force_class_members`, neither of which reads the tables; then T15 swaps
    the fitted file in, with a bump. Nothing in this plan waits on plan 15.
14. **Defaults of the generator version** set here: common-envelope efficiency α = 1 with the
    binding parameter of Hurley, Tout and Pols; their critical mass ratios; accretion
    Eddington-limited for white dwarfs, neutron stars and black holes (ruling 132.1). `CLUSTER_MERGED_BINARY_FATE` is the fourth of the kick law's defaults that the
    brainstorm's "Open questions" lists, and P15.T5.c reviewed it; its value is that a merged pair
    stays a member and is judged on the pair's velocity.
15. **Brown-dwarf companions.** The brainstorm counts brown dwarfs at "one for every four or five
    stars, companions included" and gives the free-floating ones a layer (plan 13, one for every
    five or six stars). The bound ones are the difference, a few per hundred stars, and belong here.
    After the stellar hierarchy is settled, one draw on `system.substellar` decides whether the
    system has a substellar companion, with a probability by primary mass; its mass ratio continues
    Design note 3's power law from 0.08 M☉ ÷ m₁ down to 13 Jupiter masses, its period comes from the
    same distribution thinned below 10³ days for the brown-dwarf desert (Grether and Lineweaver
    2006; re-check, not in the brainstorm's list), and it joins the hierarchy under the same
    stability test or is dropped. Its state is plan 06's `stellar::substellar::cooling`. It is on a
    stream of its own, so adding it moves no star; it never enters `can_interact`; and it is left
    out of every stellar quadrature (mean mass, all-stars fraction), as plan 02's stand-in left
    companions under 0.08 M☉ out. Brown-dwarf primaries stay single, as plan 13 says.
16. **A massive primary dies when plan 06 says.** Plan 08's placement class and plan 09's supernova
    test read the primary's single-star marks: its death time T, remnant and kick. Both were decided
    before this plan runs, so the engine may not move them. For a primary of 8 M☉ or more the engine
    takes the collapse at plan 06's death age, with plan 06's remnant and kick draws; the stripped
    mark has already told plan 06's kick law that a companion took the envelope. What the engine
    decides is the orbit, the companion and what the explosion does to them. A companion's own later
    death is evaluated freely: it is a death the catalogue does not list, found by going there, as
    the brainstorm allows for deaths beyond the clock window. See Risks.

## Tasks

T3.a lands first. T1.a–c, T2.a–b and T3.b are a chain. T4 depends on T1.a–c and T3.a only and can
run beside them. T1.d and T2.c follow T4.a, which supplies the interacting range that both need;
T2.d follows T2.c. T5 follows T4. T6, T7 and T10 follow T5 and T2 and are independent of each other.
T8 follows T5 and T7; its subtasks a to d are independent, and e precedes f. T9 follows T8. T11
needs T2, T5 and T6–T7. T12 runs last in the sim. T13 then T14 follow T11. T15 waits for plan 15 and
can land at any time after T12. Every task that changes generated output bumps `GENERATOR_VERSION`
and regenerates goldens in its own commit; those are T1.d, T2.c, T2.d, T6, T7, T8, T10 and T15.

**The vertical slice** (README, "The vertical slice to the `SYSTEM` display", ruling 33 of
2026-09-22) takes T3.a, T1.a–b (T1.c beside them), T2.a–c, T3.b and a subset of T13 ahead of the
rest, and changes the order above in one place: T2.c lands before T4.a, on two provisional seams
that T1.d and T4.a later replace with a bump (see T2.c). Each of those tasks is built as written
here; what a deferred task would supply is a plain argument, a named provisional constant or a
documented `None`, and the task says so where it applies.

All Rust files are under `crates/hyperion-sim/src/` unless a path says otherwise. Every task that
first draws on a domain tag adds its entry to `rng/tags.rs` under the "Plan 11" heading, so plan
01's collision test covers it. That heading goes at the end of the `domain_tags!` list, because the
macro's order fixes `tags::ALL`, which `tests/golden/rng/tags.golden` pins; the task regenerates
that golden with `domain_tags_are_pinned`. There is no interface-reconciliation task: the names
under Consumes were checked against the owning plans when this plan was validated, and plans this
late are re-validated against the code when their turn comes (README). The re-validation at
`9d8e775` is recorded in Risks.

### P11.T1 The multiplicity model

- **P11.T1.a Fractions and counts.** `units::Days`; `MultiplicityModel`, its anchors (Design note
  2), `multiple_fraction`, `companion_frequency`, `companion_count_pmf`. Doc comments cite Duchêne
  and Kraus (2013) and Raghavan et al. (2010), re-checked. Tests: anchors are reproduced; the PMF
  sums to 1 and its mean equals frequency ÷ fraction to 1% before truncation. Acceptance:
  `cargo test -p hyperion-sim multiplicity::model`. _As built after ruling 74 (round 8, `mult3`):_
  from 2 M☉ up the anchors are Moe and Di Stefano's (2017) Table 13 at 3.5, 7, 12 and 28 M☉,
  extended over the model's laws, and `MAX_COMPANIONS` is 3 (see Risks).
- **P11.T1.b Distributions.** `PeriodDistribution`, `MassRatioDistribution`,
  `EccentricityDistribution` with densities, CDFs and samplers on a supplied stream (Design note 3).
  Tests: Kolmogorov–Smirnov of 10⁵ samples against each CDF at five primary masses; the Sun-like
  period mode lies within 0.1 dex of 10⁵ days; no companion under 0.08 M☉. Acceptance:
  `cargo test -p hyperion-sim multiplicity::dist`. _As built after ruling 74:_ eccentricities are
  Moe and Di Stefano's `e^η` (eqs. 17–18), so `eccentricity_distribution` takes the primary's mass
  as well as the period (see Risks).
- **P11.T1.c Quadratures.** `all_stars_fraction_below`, `mean_companion_mass_per_system`,
  `stripped_share` (the share of primaries whose periastron passes the `can_interact` threshold
  before core collapse; it takes the threshold as a function so that T4.a can supply the real one,
  and until then a test-only closure of periastron under 10 au stands in). Fixed Gauss–Legendre
  nodes, no randomness, stars only. Nothing calls them yet, so no output changes. Tests: under
  Kroupa the fraction below 0.5 M☉ is 0.764 ± 0.005 and under unscaled Chabrier 0.67 ± 0.01, against
  the 20 pc census's 0.69 (Kirkpatrick et al. 2024; the 0.759 once quoted as observed is Kroupa's
  function itself); the gap between `stripped_share` and the provisional 0.25 that plan 06's
  `KickLawParams::stripped_share` and plan 08's `ClassTable::stripped_share_used` will read (neither
  is built at `9d8e775`) is printed per mass for T1.d. Acceptance:
  `cargo test -p hyperion-sim multiplicity::quadrature`.
- **P11.T1.d Replace the stand-ins (version bump; every star moves).** Four edits in one commit. (1)
  Plan 02's `StellarFates` gains a provided method
  `companion_mass_ratio_cdf(&self, m1: f64, q: f64) -> f64`, defaulting to the uniform 0.1–1 that
  `mean_present_mass` and `stars_below` hard-code today (the companion range
  `[max(0.1 m, 0.08 M☉), m]` of `galaxy/fates.rs`, with `MIN_MASS_RATIO` = 0.1), and both read it.
  (2) `MultiplicityFates` wraps plan 06's `TrackFates`, overrides `mean_companions` and that method
  from the model (the mass ratio marginalised over period), and is what plan 06's
  `fates_for(population)` (P06.T30.a, in `galaxy/params/derive.rs`) returns for every population:
  `Galaxy` holds no fates of its own. (3) `stars_below` and
  `all_stars_fraction_below` now agree, which a test pins. (4) Plan 08's seam
  `displaced::binarity::stripped_share` returns this plan's `stripped_share` with T4.a's threshold,
  so plan 06's provisional mark and plan 08's class table both follow; plan 06's constant
  `KickLawParams::stripped_share` stays only as the quadratures' fallback for tests. Bump the
  version and regenerate every golden: this is the one task of the plan that moves primaries. Tests:
  mean present mass per system is 0.55–0.59 M☉ under the default, Chabrier's with plan 15's scale,
  and 0.48 ± 0.03 M☉ under Kroupa (plan 02's bracket; plan 02 measures 0.498–0.503 with its stand-in
  fates, R11), within 3% across the old populations; stars per system 1.33–1.45; `stripped_share`
  averaged over layer E lies in 0.20–0.33, the two mixes of the brainstorm's scratch Monte Carlo,
  and a value outside is a finding against the period distribution, not a reason to move the window;
  plan 06's kick-law tests (P06.T19.d) and plan 08's class-table tests still pass. Acceptance:
  `just ci` and `just test-slow`. T1.d lands after T4.a, which supplies the real threshold.

Files: `units.rs`, `stellar/multiplicity/{mod,model,dist,quadrature,fates}.rs`, a `mod` line in
`stellar/mod.rs`; edits in `galaxy/fates.rs`, `galaxy/params/derive.rs`,
`galaxy/displaced/binarity.rs`, every golden.

### P11.T2 Hierarchies

- **P11.T2.a Types and the draw.** `SystemHierarchy`, `HierarchyNode`, `StarSlot`,
  `MultiplicityContext`, `RedrawAttempt` with `MAX_REDRAWS` and `DRAWS_PER_ATTEMPT` (here in
  `stellar::multiplicity`, because `stellar::binary` does not exist yet; T4.a re-exports them),
  `draw_hierarchy`: multiplicity decision by integer threshold on `system.multiplicity`; companion
  count; for each level, period, mass ratio against the mass of the node inside, eccentricity,
  orientation (isotropic) and mean anomaly at the epoch on `binary.orbit`, `binary.orientation`,
  `binary.phase`; which node a further companion joins on `system.hierarchy`. Register those five
  tags. Draw numbers follow Design note 9. Body indices and stream keys follow Design note 5.
  Orbits are T3.a's `KeplerElements`. Nothing calls it yet. Tests: the numbering rule gives every
  pair of 10⁴ hierarchies a distinct key; attempt n drawn alone equals attempt n drawn after
  attempts 0 to n − 1. _As built after ruling 74:_ a node inside a secondary component is weighted
  by Tokovinin's (2014) correlation of subsystems, 0.275 or 20 (see Risks). _As built after ruling
  81:_ from 3 M☉ up (blended across 1.5–3 M☉) the direct companions are drawn from Moe and Di
  Stefano's Table 13 laws, each newest companion redrawn until the whole test passes, and bodies
  are numbered after sorting; Design note 5's "companion k is body k" holds only below the blend
  (see Risks).
- **P11.T2.b Stability and the tidal cut.** The Mardling–Aarseth condition and the half-tidal-radius
  cut as redraws of the outer orbit only, at most 16 (each on the next draw numbers of the same
  attempt block, which 64 leaves room for), then the companion is dropped (counted by a test, under
  1%). The tidal radius is plan 02's `PotentialTables::tidal_radius`, in metres, at the record's
  `epoch_position()` converted with `PointLy::from`. `ForcedMultiple { max_separation }` truncates
  at a cluster's hard–soft boundary, the separation at which a pair's orbital speed equals plan 09's
  `ClusterModel::sigma(r)` at the member's radius; T8.f supplies it. _Slice:_ plan 09 is not built,
  so `ForcedMultiple` is defined and tested with an explicit `max_separation`, and no caller passes
  it until T8.f; grid systems use `Free`. _As built after ruling 81:_ direct companions from 1.5 M☉
  up (blended) get 42 tries rather than 17, 21 on their draw slot's key and 21 on slot + 8, three
  words each inside the same attempt block (Design note 9). A subsystem gets one try on slot 3 + k,
  and one that fails is truncated (Tokovinin 2014, §4.3), not counted as dropped (see Risks).
- **P11.T2.c Wire into the system stage (version bump).** `SystemStars::generate` calls
  `draw_hierarchy` with `Free` for grid systems (`generate_in` takes the context for everything
  else); each companion gets a `StarModel` from `StarDraws::for_attempt` on its own body index, with
  the system's composition and age. The primary's model is plan 06's, untouched, at plan 08's
  `record.mark_attempt()`. For primaries of 8 M☉ and up the innermost period is drawn conditional on
  plan 06's stripped mark (Design note 1). `summary_at` and `brief_at` cover all stars. Bump the
  version; regenerate goldens: no primary moves, and a golden test pins that the primaries of plan
  06's pinned IDs are bit-identical. _Slice:_ this lands after P06.T29.b and before T1.d and T4.a,
  so three things it reads do not exist yet, and each is a named seam in `stellar/system.rs`:
  - `record.mark_attempt()` is plan 08's; until P08.T12.c the primary's draws are attempt 0
    (`StarDraws::for_star`).
  - The stripped share is `PROVISIONAL_STRIPPED_SHARE` = 0.25 (plan 06, design note 11), and the
    mark it is read against is `StarDraws::stripped()`, a `Mark`, compared with
    `Threshold::from_probability`.
  - The interacting range is a provisional function, T1.c's test stand-in promoted and named: a
    periastron under 10 au.

  T1.d replaces the share with the model's `stripped_share` and T4.a the range with
  `can_interact`'s threshold, each with a bump. Until T4 the pair is two single stars on an orbit.

- **P11.T2.d Brown-dwarf companions (version bump).** Design note 15: the decision and marks on
  `system.substellar`, `MIN_SUBSTELLAR_COMPANION_MASS`, the desert factor, the stability test of
  T2.b, `StarSlot::kind`, state from `stellar::substellar::cooling`, `ObjectKind::Substellar` in
  summaries. The probability by primary mass is a short table whose source the task re-checks and
  cites (candidates: Metchev and Hillenbrand 2009 for Sun-like primaries; Grether and Lineweaver
  2006 for the desert). Tests: no star of any pinned system changes; bound brown dwarfs number
  0.02–0.06 per star over a weighted sample of all layers, which with plan 13's free-floating one
  per five or six gives the brainstorm's one per four or five; fewer than 1% of Sun-like primaries
  have one inside 10³ days; `all_stars_fraction_below` is unchanged to the last bit.
  _As built (round 9c, `bin5b`; output moves, its bump batched into version 16): see Risks,
  "Deviations in P11.T2.d, as built"._

Files: `stellar/multiplicity/{hierarchy,stability,substellar}.rs`, `stellar/system.rs`.

Tests: property tests over 10⁴ IDs: every pair satisfies the criterion, every apocentre is inside
the cut, masses never exceed the primary's, the primary's record is untouched; order independence
through `hyperion_testkit::order::assert_order_independent`; `ForcedSingle` yields one star; golden
hierarchies for six pinned IDs. Acceptance: `cargo test -p hyperion-sim multiplicity::hierarchy` and
the golden suite pass.

### P11.T3 Orbits on rails

- **P11.T3.a Elements, solver, Roche and Peters.** Needs only plan 01, and is the first task of the
  plan to land, because T2.a and T4.a use its types. It takes plan 14's P14.T2.a requirements from
  the start (ruling 33 of 2026-09-22), so that plan 14 inherits a solver at planetary precision
  rather than fixing one:
  - `units::GravitationalParameter` (m³ s⁻²), added here beside plan 01's `units::consts::GM_*`,
    which stay bare `f64`s;
  - `coords::{SystemVector, SystemVelocity}` in `coords/frames.rs`, re-exported from `coords`;
  - `orbit::{KeplerElements, Eccentricity, solve_kepler}`: Newton iteration from a fixed starter, a
    fixed iteration count and never an exit on a tolerance, so that results are bit-reproducible on
    every platform, through `math`; the starter and the count are chosen to meet the residual below
    and documented;
  - `relative_state_at`, which reduces the mean anomaly from `UniverseTime`'s integer seconds and
    nanoseconds modulo the period, in integer or exactly representable arithmetic, before any
    conversion to `f64`, so that a one-day orbit keeps its phase a thousand years out;
  - `periapsis`, `apoapsis`, `roche_lobe_radius` (Eggleton 1983), `peters_merger_time` (with
    Peters's eccentricity integral as a fixed quadrature) and `peters_separation_for`.

  Tests: `solve_kepler` residual |E − e sin E − M| under 10⁻¹³ for e up to 0.999 (P14.T2.a's bound,
  which supersedes 10⁻¹² to 0.99); period closure (state at t and t + P agree to 10⁻⁹ relative);
  symmetric in time; the brainstorm's figure is reproduced: two white dwarfs a thousand years
  before merging have a period of 80–100 s. With it, in the same round, P14.T2.a's constructors
  (`from_semi_major_axis`, `scaled`) and their tests, and the cross-language fixture that P14.T39's
  `orbit.ts` tests read: a golden of 32 orbits (elements, μ, a time, and the position and velocity
  then, at round-trip precision, e from 0 to 0.999, inclinations including 0 and near 180°, times
  on both sides of the epoch), written through `GoldenWriter` under
  `crates/hyperion-sim/tests/golden/orbit/`, its line format documented in its header.

- **P11.T3.b Star positions.** After T2.a. `star_positions_at` walks the hierarchy, places each pair
  about its barycentre and returns plan 01's `SystemPosition`s. Tests: the barycentre of every one
  of 10⁴ hierarchies stays at the origin at ±H to 1 m; a position is the same whatever was asked
  before.

Files: `coords/frames.rs` and `coords/mod.rs`, `units.rs`, `orbit/{mod,kepler,peters,roche}.rs`, a
`pub mod orbit` line in `lib.rs`, `stellar/multiplicity/positions.rs`. Acceptance:
`cargo test -p hyperion-sim orbit` and `multiplicity::positions`.

### P11.T4 The binary evolution engine

Source throughout: Hurley, Tout and Pols (2002), section and equation numbers in doc comments.

A star stripped to its helium core (T4.c, T4.d, T4.e) is a plan 06 `Track` like any other (ruling
34 of 2026-09-22): plan 06's `Track` gains a constructor from a helium-star mass, over P06.T9's
entry point, in the first subtask here that needs it, so that its winds, remnant and death stay in
plan 06's one place. `sse::helium::HeliumStar` stays crate-private, and this plan never wraps it.

- **P11.T4.a Types and the pre-test.** `BinaryInput`, `BinaryTimeline`, `Segment`, `SegmentKind`,
  `BinaryState`, `can_interact` (Design note 7, over plan 06's `Track::max_radius_until`), and
  `state_at` for a timeline of one `Detached` segment. Tests: a wide pair never interacts;
  `state_at` equals two calls of plan 06's single-star function.
- **P11.T4.b Detached evolution.** Orbital change from wind mass loss and wind accretion
  (Bondi–Hoyle, their section 2.1), circularisation and synchronisation reduced to closed forms on
  the segment (circular once the tidal timescale falls under the segment's length), magnetic braking
  (2.4), gravitational radiation by Peters's closed form. Each is a secular rate that `state_at`
  integrates in closed form or on fixed nodes. Tests: angular momentum is conserved without sinks to
  10⁻⁹; a 0.1-day double white dwarf merges at `peters_merger_time`.
- **P11.T4.c Roche-lobe overflow.** Onset search by bisection on the radius bound; dynamical
  stability from the critical mass ratios by donor type (2.6.1); stable transfer at the nuclear or
  thermal rate with their accretion limits, as one segment with a mean rate; rejuvenation of an
  accreting main-sequence star through an effective age; contact.
- **P11.T4.d Common envelope and mergers.** The α–λ energy balance (2.7.1), outcome a tight pair or
  a merger; the merger product by their collision matrix (their table 2), with the product's
  effective age. Draws, where a branch is probabilistic, on `binary.ce`.
- **P11.T4.e Supernovae in a binary.** For a primary of 8 M☉ or more, the collapse falls at plan
  06's death age with plan 06's remnant and kick (Design note 16): `BinaryInput` carries that age
  and the engine treats it as a fixed boundary. For a companion, remnant and kick from plan 06's law
  with `Stripping` and `CollapseChannel` set from the timeline so far. Either way the low mode
  applies as the brainstorm says (always for electron capture and accretion-induced collapse; with
  probability 1 under a 2 M☉ core falling to 0 at 3 for a stripped star). Kick direction on
  `binary.kick`. Post-explosion orbit from their appendix A1; `Disrupted` when unbound; system
  recoil velocity recorded. Accretion-induced collapse of an oxygen–neon white dwarf.
- **P11.T4.f The driver.** `evolve`: event-to-event stepping over the segments above until
  `until_age`, a hard cap of 64 segments (a broken invariant if hit, counted in tests), and
  `pooled_ia` filled when two white dwarfs merge or an accreting white dwarf reaches ignition,
  sub-Chandrasekhar cases included. `merger_age`, `supernova_ages`.

Files: `stellar/binary/{mod,timeline,detached,rlof,common_envelope,supernova,evolve}.rs`.

Tests: six reference binaries from the paper's worked examples reproduce their sequence of phases
(an Algol, a cataclysmic variable, a double neutron star, a common-envelope merger, a blue
straggler, a Type Ia candidate); `state_at` is continuous inside every segment for 10³ random
binaries (no jump above 1% between samples 10⁻⁶ of the segment apart); no main-sequence star is
older than its effective lifetime; total mass never rises; results are identical for any order of
calls. Bench `binary_evolve` under `just bench`: record the median and 99th percentile per
interacting binary; this plan's target is a median under 200 µs, so that a system stays inside the
brainstorm's millisecond. Acceptance: `cargo test -p hyperion-sim binary::` passes after each
subtask, and `just bench` reports the figure after T4.f.

_As built (round 9, `bin11`): T4.a–f, unwired; nothing generated moves. See Risks, "Deviations in
P11.T4, as built"._

- **P11.T4.g The stripped hold and the stop order** (ruling p11-stripped-core, 2026-10-03, its
  owner leans accepted: 129.4a amended, the detached stop order included, batched into the
  version-20 bump with P14 Phase J, `swell`'s core left open; output moves). Hurley, Pols and
  Tout (2000) §6 and Hurley, Tout and Pols (2002) §2.8: a star the binary carries whose mass is at
  or below its core mass is a naked helium star or a white dwarf from that step.
  - `supernova.rs` (`Engine::die`, the pinned hold): the held state is
    `members[0].evaluate(ctx, 0, last_living(age − offset) + offset, mass, τ)`, the binary's
    state and not the track's single-star state. If its envelope is ≤ 0, the member is first
    replaced through `stripped_member` at that age (a helium star lives on with the pin still
    waiting; a collapse is held at the core's state, as in 129.4c). `self.stripped[0]` is set.
    Ruling 129.4a's text gains: "the last living state is the member's, at the binary's mass".
  - `detached.rs` (`integrate`): the envelope ≤ 0 check on a `Shaped` member runs before any
    `stop` is returned, and returns `Stop::Stripped(i)` in its place.
  - `rlof.rs` (`transfer_phase`): after `accretor_events` and `donor_events`, a `Shaped` member
    (accretor or donor) with envelope ≤ 0 is stripped (`strip`), and the pair goes on as
    `quiet_kind` decides.
  - `star.rs`: `Member::Frozen { state, core_radius }`. `frozen_structure` uses the held
    structure's core radius (sse `core_radius`: R_ZHe(Mc), HPT eq. 78; the HeMS radius at τ in
    CHeB; 5 R_WD(Mc) for degenerate cores; BSE §2.7.1), and 0.1 R is removed. A frozen state
    built from `Remains::Collapse` takes the core track's structure.
  - Tests (`stellar/binary/tests.rs`):
    - **The example.** The record 0x81fd865fd000000f pair rebuilt as a `BinaryInput`. No segment
      has a living star with M ≤ Mc in a hydrogen giant phase (HG to TPAGB). The primary is a
      helium star (HeMS/HeHG/HeGB) from 15.457 Myr to its pinned collapse at 15.896 Myr, with
      R < 3 R☉ throughout. No collision or common envelope after 15.69 Myr.
    - **An invariant added to the 10³-pair suite.** At every segment's knots, no living member
      whose phase is HG, FGB, CHeB, EAGB or TPAGB has M ≤ Mc + 10⁻⁹. No `Frozen` member has
      R > R(track at its own mass) or Rc > R. Every `Frozen` member's Rc equals sse
      `core_radius` for its phase and Mc.
    - **Stop order.** A constructed pair where wind removes a `Shaped` star's envelope on the
      step that lands on its phase boundary, and one on its pin: the strip comes first (one
      segment fewer; the collapse's phase just before is HeMS/HeHG/HeGB).
    - Keep 129.4c's and b64352e's tests
      (`a_held_bare_core_beside_a_main_sequence_star_merges_without_recursing`
      becomes `…_stays_a_helium_star`, golden re-blessed; b64352e is now 03065252).
  - **Goldens to re-bless** (at version 19, "for the version 20 batch"):
    `stellar/binary_timelines` (expected to move broadly: segment counts from the stop order),
    `stellar/held_bare_core_merger` (renamed if the test is), and any of `stellar/summaries`,
    `stellar/hierarchies`, the planetary and server system goldens that move (expected to be few
    or none). Run `golden_diff.py`, and record the counts of moved digests by cause, as ruling
    129.4's note did.
  - **Statistical checks** (slow, report and assert):
    - `tests/binary_system.rs`: ruling 137's hydrogen-poor share (0.51 now) is re-measured. The
      "Pinned preempting" collapses now count as helium stars, so expect +0.1–0.3 points. Ruling
      123.5's marked-stripped 80% and merged 17% move by under 1 point. Ruling 140.9's ratios do
      not move.
    - `tests/binary_carve.rs`: redraw rates per layer within their current Poisson errors.
    - `binary::` invariants: no pair reaches the segment cap; total mass never rises; no MS
      star older than its lifetime.
    - The R06 census (`tests/stellar_system.rs`, `a_hundred_thousand_systems_live_and_die_in_order`):
      passes.
  - **Acceptance:** `cargo test -p hyperion-sim binary::` and the tests above pass;
    `cargo nextest run -p hyperion-sim --run-ignored only -E 'test(binary_system) | test(binary_carve)'`
    passes with the figures recorded in Risks; determinism-auditor and science-checker reviews
    clean; the version-20 commit (P14 Phase J's T46.f/T47.d) carries this task's goldens.
  - **Finding C2, ruled** (ruling p11-c2-swell, 2026-10-06): `swell` places the new giant with
    core = its whole mass after the step, and swells any fed helium star, so a helium star losing
    mass to its wind is made a giant whose envelope is the placement's miss, and is stripped back
    at once. BSE keeps the accretor's own core and gives it the step's net gain as envelope,
    behind a gate (`evolv2.f` 1480–1491). Built by P11.T4.m.

- **P11.T4.i Start at the first arrival** (ruling p11-channels, 2026-10-06; output moves;
  version-21 batch, re-blessed at 20, held out of integration like T4.h and 9a0950e). Hurley,
  Tout and Pols (2002, §2.8) start both stars on the zero-age main sequence, as COMPAS and SEVN
  do by default. A companion still contracting when its primary expands or explodes is carried
  as its own HPT zero-age main-sequence star.
  - `binary/evolve.rs`:
    - `arrival` is the **first** arrival: the least `main_sequence_arrival` of the members'
      tracks, no later than `until`.
    - `interacts` is false before it.
    - Each star's largest radius in the lobe test is
      `max_radius_until(max(until, arrival_i))`. That is a late star's ZAMS radius until it
      arrives.
    - `own_members_with` builds (or rebuilds a given track) to max(until, the star's own
      `sse::main_sequence_start`) + `reach_margin_years`.
    - Doc comments: `arrival`, `can_interact`, the module's.
  - `binary/star.rs`:
    - `Member::evaluate` and `Member::radius` read a `Member::Track` at a track age held to no
      less than its `main_sequence_arrival`. That is the proxy, at τ = 0, bit for bit
      `own_structure_at(arrival)`.
    - `Member::state_at` is unchanged: the untouched late star is shown on its own pre-MS
      track.
  - `binary/rlof.rs` `carry`: a `Track` member before its arrival becomes
    `Member::MainSequence { mass: its track's mass, tau: 0 }`, through the same held age.
  - Every other engine read of a `Track` member's phase or clock before its arrival is reviewed
    to read the proxy. The known one is `common_envelope.rs::main_sequence_left` through
    `phase_ahead`: a pre-arrival `Track` member has its whole main sequence left, not the time to
    its arrival. `phase_ahead`'s boundary at the arrival stays: a segment ends there, and the
    shown star switches from pre-MS to MS.
  - `galaxy/displaced/binarity.rs` `largest_radius`: the companion's radius is read no earlier
    than its arrival, as `can_interact` reads it. Re-run `hyperion-fit`'s `stripping` task and
    fit-check. Expected unchanged, since the primary's reach is the larger at every tabulated q.
    If it moves, it rides in the batch.
  - Plan 06's Risks pointer on P06.T15.b's convention, and plan 11's design note 7, are
    amended: "the engine starts at the first arrival".
  - **Tests** (`stellar/binary/tests.rs` unless said):
    - `a_late_companion_meets_its_primarys_envelope`. 15 + 1.0 M☉ ([Fe/H] 0, median draws) at
      an orbit the red supergiant fills: a common envelope or merger before plan 06's pinned
      death, `supernova_ages()[0]` equal to that death, and the companion shown as
      `PreMainSequence` until the interaction. Before T4.i: one detached segment and no
      supernova record.
    - `a_late_companions_supernova_is_applied`. 20 + 1.0 M☉ on a wide orbit the primary's
      giant reaches (so the pair passes the pre-test): the supernova is recorded, and the pair is
      bound or not as BSE appendix A1 gives. Before T4.i: no record, and bound on the drawn
      orbit.
    - `a_late_star_is_its_zero_age_self_to_the_engine` (unit): before its arrival
      `Member::evaluate` equals `own_structure_at(arrival)` bit for bit, and `state_at` equals
      the track's pre-MS state.
    - `the_engine_starts_at_the_first_arrival`. `arrival` is the minimum. A pair run to an age
      between the arrivals is tested with the late star's ZAMS radius. A pair whose late star's
      ZAMS radius overfills its drawn lobe interacts at the first arrival.
    - Kept, unchanged in form: `a_pair_run_short_of_the_main_sequence_stays_two_protostars`
      (0.4 Myr is before the first arrival); `stellar_system.rs`'s
      `young_pairs_whose_protostars_overfill_their_orbits_stay_protostars`; the BSE reference
      binaries' phase sequences.
    - Build-age suites (`a_timeline_is_the_same_whatever_age_it_is_run_to`; slow: the 10³ and
      100-pair suites): ages between two arrivals added to their age draws. Bit-for-bit agreement
      for every pair the pre-test passes.
    - `binarity.rs` `the_threshold_is_can_interacts_boundary`: unchanged by T4.i (T4.j amends
      it).
  - **Goldens.**
    - `stellar/binary_timelines` moves in nearly every digest of a run pair with two different
      arrivals. The engine now steps from the first arrival, braking and tides act on the proxy
      from then, and the knots move.
    - Count physical moves as P11.T4.h did, by segment kinds and boundaries with the tracks'
      `Debug` left out. Expected: only pairs whose interaction or supernova falls before the late
      arrival, a few per cent of the 1,000.
    - `stellar/summaries` and any system golden holding such a pair: check with `golden_diff`.
    - The galaxy chain, unless the stripping table moves (above).
  - **Statistics** (slow, record and assert as now). The expected moves are §1.1's, combined
    with T4.j:
    - `binary_system`: ruling 123.5's stripped 80.3% (no move); merged 17%; the merger band
      merged 80–83%; ruling 137's share 0.51.
    - `binary_classes`: double neutron stars 112 ± 11 in the 6–144 window, and the recycled
      pulsars' medians recorded.
    - `binary_carve` within Poisson.
    - The R06 census passes, with its time recorded.
  - **Acceptance:**
    - `cargo nextest run -p hyperion-sim -E 'test(binary::)'`;
    - the slow `binary_system`, `binary_carve` and `binary_classes` suites, the 10³-pair suites
      and the R06 census, with the figures recorded in plan 11's Risks;
    - determinism-auditor and science-checker reviews.

  _As built (Phase J lane, 2026-10-06): see Risks, "P11.T4.i as built"._

- **P11.T4.j A decay-aware pre-test** (ruling p11-channels, 2026-10-06; output moves;
  version-21 batch, after T4.i). Design note 7's lobe test misses pairs that braking (BSE
  eq. 50), gravitational radiation (eq. 48) or tidal spin-up (eq. 34–35, Hut 1981) bring into
  contact before the age asked. Those are the W UMa channel and giants' tidal captures. The
  pre-test now bounds that decay.
  - `binary/evolve.rs` `interacts`:
    - the drawn-orbit test first (unchanged, as `lobe_reached`);
    - otherwise `decay_reaches(input, members, start, until)` (`binary/detached.rs`, beside
      the rates it bounds), the bound of §3.1 items 1–7 with its constants named and cited;
    - each term is dropped when its `BinaryParams` switch is off.
  - `can_interact`'s doc and example: a 0.69-d 1.04 + 0.45 M☉ pair passes at 2 Gyr though its
    stars are inside their lobes.
  - Design note 7 is amended: "can interact … on the drawn orbit, or after the decay the engine's
    sinks can make by then".
  - The build-age contract in plan 11's Risks is strengthened: a pair the pre-test passes over
    at u₁ shows no interaction before u₁ in a run to any later age.
  - `galaxy/displaced/binarity.rs`: `interacting_periastron` and `interacting_share` stay the
    **drawn-orbit** threshold, documented as the lobe part of `can_interact`'s test.
    `the_threshold_is_can_interacts_boundary` keeps "just inside passes `can_interact`" and
    asserts "just outside fails the drawn-orbit test" (crate-private `lobe_reached`), since
    the reservoir passes giants up to about 1.1–1.6 × that threshold. The stripping band is
    unchanged: the captures are late, Case C, at the giants' largest radii, outside "stripped".
  - `binary/supernova.rs` and `binary/evolve.rs` (a fix the gate needs, Finding F1): an orbit
    unbound by a non-sudden death is `SegmentKind::Disrupted { by }`, not `Merged`.
    `Engine::die`'s non-sudden branch today sets `quiet_kind()`, which reads no orbit and no
    gone member as `Merged`. That gives false `merger_age`s, and so false stellar-merger carves,
    and T4.j runs more such pairs.
  - **Tests:**
    - `the_decay_bound_never_passes_over_an_interaction` (slow). The three samples of §1.2,
      6,000 pairs each, fixed seeds, on the T4.i engine, with a `#[cfg(test)]` hook that runs
      the engine past the pre-test.
      - For every pair `can_interact` rejects at u, the forced run holds no stable transfer,
        common envelope, contact or merger (one star left) starting before u and before the
        pair's first supernova. **None allowed.**
      - It records the passes without interaction.
    - `a_thousand_timelines_are_the_same_whatever_age_they_are_run_to`: its missed
      interactions' 2% allowance becomes **zero**.
    - `a_braked_pair_is_run_before_its_contact` (unit). The 1.04 + 0.45 M☉ pair at a = 3.75 R☉
      passes at 2.0 Gyr, reaches contact at about 2.25 Gyr, and a run to 2.0 Gyr equals a run to
      3 Gyr to 2.0 Gyr bit for bit.
    - `the_pre_test_only_widens_with_age` (unit, the 60-pair sample): `can_interact(u₁)`
      implies `can_interact(u₂)` for u₂ > u₁.
    - `a_wide_pair_is_still_passed_over` (unit): 1 + 0.8 M☉ at P = 10⁴ d fails at 13.8 Gyr. The
      bound's P₀ boundary for 1 + 0.8 M☉ at 1 and 10 Gyr is recorded against the science
      check's 0.64 and 1.22 d.
    - `binary_system`'s Rucinski check takes Rucinski's definition (Finding F4): contact pairs
      and main-sequence stars of +1.5 < M_V < +5.5, by the pair's combined M_V. It asserts
      1/1000–1/250 and records the figure against 1/500 per M_V bin.
  - **Goldens.**
    - `stellar/binary_timelines`: the pairs newly passed. About 2% of the lane's sample,
      ~20 digests: the 4 known braked contacts plus pairs now evolved without interacting.
    - The F1 relabel: a few, if any of the 1,000 meets it.
    - System goldens holding a pair under about 2 d, or a giant near its threshold: check with
      `golden_diff`.
    - No galaxy-chain move expected.
  - **Statistics** (expected, §1.2):
    - contact pairs per MS star of the same M_V over +1.5 < M_V < +5.5 ≈ 3 × 10⁻³ (asserted
      10⁻³–4 × 10⁻³), and over +1.5 to +7.5 ≈ 2.1 × 10⁻³ (recorded);
    - per MS star fainter than +1.5 ≈ 2.9 × 10⁻⁴ (recorded);
    - the R06 census time recorded against 234 s: the extra runs are a few per cent;
    - `binary_evolve` and `system_full` re-benched under the lock, recorded as provisional.
  - **Acceptance:** as T4.i, plus the zero-miss gate.

  _As built (Phase J lane, 2026-10-06): see Risks, "P11.T4.j as built"._

- **P11.T4.k Every collapse in a run pair is applied** (ruling p11-supernova-pins, 2026-10-06,
  amended by ruling p11-t4k-faults, 2026-10-06; findings F7 and F8 of P11.T4.i, and A and C of
  T4.k's own gate; output moves; version-21 batch, after T4.j, re-blessed at 20 and held out of
  integration like T4.h–T4.j).
  - **The rule.** A core collapse takes the dying star's last living mass, never its remnant's
    (ruling 129.4a). It is applied through BSE appendix A1, and recorded.
    - A star whose own clock has ended is a collapse now, or the pin's hold, never a living
      track (design note 16; ruling 129.4c).
    - Every phase that advances the engine's age acts on a death or the pin that it reaches.
  - **F7, `binary/supernova.rs` `Engine::pinned_collapse`:**
    - A member on the pin's own track whose track dies now, to the engine clock's resolution
      (`own_death_now`), is living by construction. The pin wins the tie with the track's own
      `Stop::Death`, and the track there already shows its remnant.
    - Its mass before:
      - a `Member::Track` takes the death's progenitor mass (helium core plus envelope);
      - a `Member::Shaped` takes its carried mass at its last living instant (`last_living`),
        read on its closed forms there;
      - both are the readings `Engine::die` takes.
    - The `Member::Track` stays its own track, placed with `offset_for` as `die` places it. It
      shows plan 06's remnant bit for bit (debug-assert `track.remnant() == pin remnant`).
    - Every other form keeps today's reading.
    - Update the docs of the module and of `pinned_collapse`.
    - Plan 11's ruling-129.4a text gains: "the pin's collapse takes the living mass, never the
      remnant's".
  - **F8, `sse/track/binary.rs` `Track::remains_at`:**
    - A strip whose helium star has no life left (its built track is a remnant from its own
      start, `Track::is_remnant_from_its_start`) is `Remains::Ended`, renamed from `Collapse`.
      That is "a bare core with no life left".
      - `track` is the helium track that is dead from its start, and holds its own end.
      - `core` is the helium star's last living state at the stripped mass (`LastLiving`): the
        helium giant at min(clock₀, t_end), or the light helium main-sequence star.
      - `core_radius` is that structure's.
    - Every helium-star arm goes through `stripped_to`. The arms found:
      - the early AGB: a massive core collapses as a neutron star or black hole, and a
        1–3 M☉ star stripped at the end of its early AGB leaves a carbon–oxygen white dwarf of
        its whole mass;
      - the HG and FGB of 2.0–2.5 M☉: a core below the lightest helium star is a helium white
        dwarf at once.
  - **The engine's handling** (`common_envelope.rs` `stripped_member_at`):
    - Any star but a pinned primary with its pin still to come dies at once through `die`.
    - A pinned primary is `Member::Frozen` at `core` until its pin.
    - Debug-assert that no helium star is placed alive when it is dead from its start.
  - **A, `binary/rlof.rs` `transfer_phase`:**
    - A step whose limit is a death (`Stop::Death`) or the pin (`Stop::Pinned`) is not ended
      by the detachment test. It goes through the step's acts, and its stop is acted on, T4.g's
      strip first.
    - Where the stop leaves the donor with nothing living, the transfer ends there, as
      `quiet_kind` decides. Debug-assert that no transfer step starts from a donor that is not
      living.
    - Before T4.k, the "transfer is over" return came first: the donor read inside its lobe as
      its remnant, so the death or the pin was never seen again. That lost the case BB helium
      donors' collapses (55 per 12,000 layer-E prior pairs) and the pinned transfer donors'.
  - **C, `binary/common_envelope.rs` `contact_phase`:**
    - The knots stop at the pin where it lies inside the contact, whatever the age asked.
    - The pin is acted on only where it lies before the pair's age. Otherwise the pair stays in
      contact, as a contact outlasting the age does.
    - `contact_until` is cleared after the collapse.
    - Before T4.k the contact ran to its coalescence past the pin, and the merger product died
      at its own later age (pairs 0223 and 0277 of the thousand).
  - **The backstop, `binary/evolve.rs` `Engine::run`:**
    - Before each phase, a pin still pending at the engine's age (to `own_death_now`'s
      resolution) is acted on.
    - Debug-assert that no pending pin lies behind the engine's age.
  - **Tests** (`stellar/binary/tests.rs`, unless said):
    - The pins ruling's tests, as built:
      - `an_untouched_pinned_primary_collapses_on_its_orbit`;
      - `a_wind_stripped_primary_collapses_in_place`;
      - `a_late_companions_supernova_is_applied`, at 0.9 of the drawn reach;
      - `a_core_stripped_past_its_end_is_held_until_its_pin`;
      - `a_core_stripped_past_its_end_dies_at_once` (pairs 0544 and 0145);
      - sse's `a_core_stripped_past_its_helium_stars_end_has_no_life_left`.
    - `a_carried_primary_collapses_at_its_pin` (the carried tie): one of 0134, 0156, 0446, 0554
      and 0677.
      - The record is at the pin.
      - Its mass before is the shaped member's carried mass at `last_living` of the death, to
        10⁻¹².
      - The remnant is plan 06's, capped at that mass.
    - `a_transfers_last_step_applies_the_pin` (A): pair 0004.
      - The pinned primary, a stable-transfer donor on its own track, has its record at its pin:
        a 14.13 M☉ black hole at 6.4576 Myr, bound.
      - Before T4.k there was no record.
    - `a_transfers_last_step_applies_the_death` (A): pair 0741.
      - The helium-star companion, transferring onto the black hole, has its record at its own
        death: a 1.411 M☉ neutron star at 18.6316 Myr, bound.
      - No merger follows.
      - Before T4.k there was no record, and the pair merged at 985.7 Myr.
    - `a_contact_stops_at_the_pin` (C): pair 0277. _(Restated by P11.T4.n as
      `a_contact_stops_at_its_primarys_own_main_sequence_end`: the contact now ends at the
      primary's own main-sequence end, before the pin.)_
      - The record is at 46.831 Myr, from the main-sequence primary in contact.
      - A run to 30 Myr, inside the contact and before the pin, records nothing, stays in
        contact, and equals the full run up to 30 Myr bit for bit.
    - Invariants in the 10³-pair suite (`check_collapses`, in `check_invariants` and
      `a_thousand_timelines_are_pinned`), on every timeline not capped:
      - no member goes from a living phase to a neutron star or black hole without a supernova
        record at that age (10⁻⁹ relative);
      - every pinned primary living just before its pin has a record at its pin;
      - no segment's member is a track that is a remnant from its own start, unless the engine
        placed it there by its death.
  - **Goldens:**
    - `stellar/binary_timelines`: about 55 of 1,000 digests (the prototype's).
      - By cause: 33 F7 (the pins ruling's 29, plus 0330, 0480, 0782 and 0886, wide pairs that
        T4.j now runs), 7 F8, 5 the carried tie, and 10 A and C.
      - Every one gains a record or moves one (0277: the collapse moves from 69.05 to 46.83 Myr).
      - Count the moves by cause, as T4.i did.
    - `stellar/summaries` and `stellar/hierarchies`: none expected. Run `golden_diff`.
  - **Statistics** (slow; record them, and assert where they are asserted now). The expected
    figures are ruling p11-t4k-faults' probe on layer E's 12,000 prior pairs, against 1e47d16:
    - primary records 5,457 → 6,755;
    - companion records 1,225 → 1,301;
    - bound BH + BH 386 → 460, NS + BH 94 → 119;
    - double neutron stars 112 → 115 (window 6–144);
    - the hydrogen-poor share of all records 0.587 → 0.538;
    - "nothing living left" 168 → 146, plus 2 capped timelines;
    - the shown bound share after the primary's collapse 73.6% → 66.8% (recorded 43.2% →
      42.2%);
    - `binary_system`: ruling 137's share recorded (about 0.48), and ruling 123.5's marks
      unchanged;
    - `binary_carve` within Poisson; the R06 census passes, with its time recorded.
  - **Acceptance:**
    - `cargo nextest run -p hyperion-sim -E 'test(binary::)'`;
    - the slow `binary_system`, `binary_carve` and `binary_classes` suites, the 10³-pair suites
      and the R06 census, with the figures recorded in Risks;
    - the scratch collapse census: 0 faults in the pinned thousand, and none in 22,000 prior
      pairs outside capped timelines;
    - determinism-auditor, science-checker and rust-reviewer reviews.

  _As built (Phase J lane, 2026-10-06): see Risks, "P11.T4.k as built"._

- **P11.T4.l A passed-over pair's collapses** (ruling p11-supernova-pins, 2026-10-06; finding
  F3, P11.T10's first half brought forward; output moves; its own bump, in a later bump batch,
  after plan 14's 23 → 24; after P11.T4.k and the version-21 refit).
  - **The rule.** A pair that `can_interact` passes over is two single stars on its drawn orbit
    (design note 7). If either star collapses (a sudden death) before the age asked, the drawn
    orbit stands to the collapse.
    - **The pinned primary:** plan 06's age, remnant and kick, with T4.k's living mass. Any other
      star: its own track's death, its remnant, and `companion_kick`.
    - At the collapse, BSE appendix A1 is applied once. Its input is the drawn orbit's relative
      position and velocity at the collapse's universe time (the rails' phase), widened for the
      mass both stars' winds have lost since zero age.
      - The widening is Jeans mode with no accretion (HTP02 §2.2): a M_total is constant, e and
        the true anomaly are kept, so r × f and v ÷ f, with f = M_total,0 ÷ M_total,before.
      - It is a closed form of the stars' own masses at the collapse, so it does not depend on
        the age asked.
      - The orbit shown before the collapse stays the drawn one (design note 7's convention).
        Showing it widened would make a pair's pre-collapse states depend on whether its run
        reaches the collapse.
    - **Bound:** the pair goes on, on the new orbit's fixed elements, with the recoil recorded.
    - **Unbound:** `Disrupted { by }`, both stars their own models.
    - A later collapse in a still-bound pair is applied the same way on the post-collapse orbit.
    - Every collapse writes its `SupernovaRecord`.
    - The stars stay their own tracks bit for bit; only the orbit and the records change.
  - **After a bound collapse,** the pre-test is asked again of the new orbit, from the collapse
    to the age asked: the lobe test at its periastron with each star's largest radius over that
    span, and T4.j's decay bound from the collapse.
    - If it passes, the engine runs from the collapse (`Engine::new` at the collapse's age with
      the members and the new orbit).
    - Otherwise the orbit stays fixed.
    - Measured: 0–3 of 5,607 such pairs interact after their collapse. That is 0 with the
      widened input, 1 with the unwidened drawn orbit, and 3 by the engine route.
    - In pair 6441 (unwidened) a neutron star born at 39 Myr is kicked onto an eccentric orbit
      and meets its companion's giant at periastron: a common envelope, then the helium star
      feeds the neutron star and is consumed.
    - A kick-free collapse cannot bring a periastron in. Instantaneous mass loss leaves the new
      periastron at least the old one (checked over 2 × 10⁵ random phases and eccentricities).
    - Two or three more pairs show `Merged` only as F1's label, for an orbit unbound later by the
      companion's white-dwarf birth. T4.j relabels it `Disrupted`.
  - **Files:**
    - `binary/evolve.rs`: `evolve_with_tracks`'s passed-over branch.
    - `binary/supernova.rs`: a driver for passed-over collapses, reusing `explode` and
      `lose_mass`.
    - `stellar/system.rs`: `run_pairs`' doc (a dead pair is run so that its collapses act on its
      orbit).
    - Plan 11:
      - design note 7 gains "…two single stars on an orbit that their core collapses change (BSE
        appendix A1)";
      - P11.T10 is amended as in this ruling's §7;
      - the version-21 limit in Risks is closed.
  - **Known departure, recorded.**
    - The orbit shown before the collapse is the drawn one, not the wind-widened one, as for
      every passed-over pair. The widening factor is M_total,0 ÷ M_total, for example 1.6 for
      25 + 20 M☉ and 2.5 for a 40 M☉ primary that winds strip to 10 M☉ beside 10 M☉.
    - A1 starts from the widened state, so the orbit after a bound collapse is the widened one,
      and the shown orbit steps there.
    - Measured: the widening moves the statistics by under 1% (the bound share 34.0% → 33.9%),
      and slows the wide pairs' walkaways by about 5%.
    - A white dwarf's birth in a passed-over pair still keeps the drawn orbit. That is F1's
      physics, under its own ruling.
  - **The build-age contract** holds bit for bit:
    - up to a collapse, the drawn orbit does not depend on the age asked;
    - past it, the closed form and any engine run start at the collapse;
    - T4.j's wording, that a pair the pre-test passes over at u₁ shows no interaction before u₁
      in a run to any later age, covers the post-collapse pre-test.
  - **Tests:**
    - `a_wide_pair_is_unbound_by_its_primarys_collapse`. 15 + 3 M☉ at P = 10⁵ d, circular,
      kicks off, so the pair is passed over.
      - The record is at plan 06's death; more than half the pair's mass is lost, so
        `Disrupted { by: Primary }`.
      - The companion's velocity is its orbital velocity in the barycentre frame to 10⁻⁹.
      - There is no recoil, and both stars are their own models.
    - `a_wide_black_hole_pair_stays_bound`. A direct-collapse primary (40 M☉) beside 10 M☉ at
      P = 10⁵ d: bound, with A1's a′ and e′ for the small mass lost, a record, and a recoil.
    - `a_kicked_wide_pair_that_closes_is_run_from_its_collapse`. Find one on the built engine:
      the probe found 0–3 per 5,607, so search 10⁵ layer-E prior pairs. If none appears, test
      the path with a constructed post-collapse orbit: the engine started at a collapse on a
      given eccentric orbit, whose periastron the companion's giant reaches.
    - `the_widening_is_jeans_mode`: for a kick-free collapse, A1's input separation is the drawn
      one × f, e is the drawn one, and the true anomaly is the rails', to 10⁻¹².
    - `a_passed_over_pair_is_the_same_whatever_age_it_is_run_to`: ages before and after its
      collapses, bit for bit to the earlier.
    - The build-age suites gain passed-over pairs with collapses in their age draws.
    - `binary_classes`: the shown double-neutron-star class agrees with the record count
      within 15 pairs (126 against 112).
  - **Goldens:**
    - `stellar/binary_timelines`: the 15 passed-over pairs with a collapse among the 1,000
      (0083, 0221, 0330, 0430, 0480, 0538, 0629, 0648, 0775, 0782, 0836, 0872, 0886, 0887,
      0998), each with its record and segments.
    - System goldens: none expected (checked with the prototype).
    - Run `golden_diff`.
  - **Statistics** (expected, §3; layer E, 12,000 prior pairs):
    - the shown bound share after the primary's collapse 70.3% → 34.0% (neutron stars 17.2%,
      black holes 61.2%);
    - ruling 137's share about 0.48 → about 0.32–0.38 in `binary_system`;
    - bound NS/BH + living star −86% in time;
    - the shown double-neutron-star class −64%;
    - symbiotic NS X-ray binaries −95%;
    - released companions of 2.5 M☉ or more 1,001 → 2,212, 99.7% of the new ones below
      30 km/s;
    - double neutron stars by record 112, no move;
    - Roche-lobe LMXBs and millisecond pulsars unchanged;
    - the R06 census time recorded.
    - Run `just fit-check`. The R06 sky tables are expected not to move: 1 pair in 5,607
      changes its light. If a table does move, refit it in this task.
  - **The wind-spin term** (orchestrator ruling on P11.T4.j's open question, 2026-10-06). T4.j's
    decay bound is kept as built in version 21. T4.l adds the term it lacks, so that the bound is
    provable: a locked star's wind takes 2/3 ṁ R² Ω (HPT eq. 110), which the tides refill from the
    orbit, so S gains (2/3 − k′₂) ΔMᵢ R_max,i² Ω_c for each star (the T4.j probe's wind-spin
    variant: 0 misses, up to 2.9 × the passes). Re-run the zero-miss gate
    (`the_decay_bound_never_passes_over_an_interaction`) and record the passes.
  - **Acceptance:** as T4.k's, plus the deferred batch's `GENERATOR_VERSION` bump (a later bump
    batch, after plan 14's 23 → 24: version 25, S1, by decision-bump-plan-after-22, 2026-10-14;
    updated 2026-10-15) with every golden re-blessed, and P11.T10's agreement test, if it then
    exists, re-baselined.

  _As built (lane p11-t4l, 2026-10-28; at version 23 on its lane branch, held for 25's train): see
  Risks, "P11.T4.l as built"._

- **P11.T4.m A fed helium star or white dwarf swells around its own core** (ruling p11-c2-swell,
  2026-10-06; finding C2 of P11.T4.g, and F15; output moves; an anchor of version 25 (S1), built
  after P11.T4.l on its lane branch and landed only with the train, by decision-bump-plan-after-22
  §2.2; the binary engine stays on lane branches, decision-galaxy-25-train §1.7). The ruling's
  figures below were measured on T4.k's prototype engine at version 21: T4.m re-measures them on
  the engine as T4.l leaves it, and records each one that moves.
  - **The rule** (Hurley, Tout and Pols 2002, §2.6.6, §2.7.4, eq. 82–84; BSE `evolv2.f`
    1471–1560, `gntage.f` 99–160, `hrdiag.f` 357–367):
    - A star the binary carries that accretes hydrogen-rich matter (a donor of `Surface::Hydrogen`)
      becomes a giant around its own core when the hydrogen accumulates:
      - a helium main-sequence star: core-helium-burning, core = its mass at the step's start,
        its fraction burnt kept;
      - a helium giant: thermally pulsing AGB around its CO core;
      - a white dwarf above 2.71 × 10⁻⁷ M☉/yr: first giant branch (He) or thermally pulsing
        AGB (CO, ONe) around its mass at the step's start.
    - Its mass is the mass after the step, so its envelope is the step's net gain.
    - The hydrogen accumulates when both gates pass:
      - (a) BSE's: the step's accretion exceeds 1.05 × the accretor's own net wind over it;
      - (b) the burn gate: the step's net gain exceeds the new giant's core growth over the same
        step. It replaces BSE's per-orbit 10⁻⁴ guard, whose threshold scales as 1 ÷ P.
    - Otherwise the star keeps its type and the step's mass change (BSE below its gate; COMPAS
      always).
    - A helium main-sequence accretor keeps its fraction burnt (BSE `evolv2.f` 1889–1900;
      COMPAS's `HURLEY` default): no m₀ ÷ m₁ factor.
  - **`binary/rlof.rs`:**
    - `accretor_events` receives the accretor's mass at the step's start and the step's dt, and
      passes them, with `gained`, to `swell`.
    - `swell`: the core and the gates above, in this order: the donor's surface, gate (a), the
      exact placement, gate (b), then the segment closed and the member set. A refusal closes no
      segment.
    - `accretion`: only a hydrogen-rich donor swells a helium star (BSE `kstar(j1).le.6`). Any
      other donor gives the thermally limited share.
    - `rejuvenated_tau`: `mixed` is `!helium && !(0.35..=1.25).contains(&m1)`.
    - Docs: the module's accretion paragraph, `swell`, `accretor_events` and `rejuvenated_tau`,
      citing the BSE lines and this ruling.
  - **`binary/common_envelope.rs`:** a placement for the swell whose built track's core at the
    placement equals the core asked for to 10⁻⁹ relative.
    - Bracket the asked core in [core, 1.1 core] among the asks that place a star, then use
      secant or bisection, at most 12 track builds.
    - Where none reproduces it, the swell is refused: the accretor keeps its type, as where no
      star of the kind has such a core. The ruling's probe refused 6 of 190 white-dwarf requests
      in layer D, about 3%. Record the count of refusals in Risks.
    - Every other caller of `placed_star` is unchanged. Finding F16, that every placed star
      misses its core by up to 8% (an exact placement for every caller moves 264 of the pinned
      thousand's digests), has its own task and bump (ruling p11-c2-swell §6).
  - **Not in it:** the engine fixes for finding F18, for a transfer donor that dies inside a step
    (the `transfer_phase` debug assertion) and for finding F17 are P11.T4.o's, after P11.T4.n
    (decision-galaxy-25-train §11, 2026-10-27).
  - **Tests** (`stellar/binary/tests.rs`, unless said):
    - `a_helium_star_fed_less_than_its_wind_stays_a_helium_star`: pairs 1723 and 8002 of
      `binary_classes`' prior sampler (band 4; in `tests/binary_classes.rs`, beside the sampler).
      - Neither is capped.
      - The helium star stays on its own track from its strip to its pin.
      - 1723: a 1.188 M☉ neutron star at 36.342 Myr, bound, in about 16 segments.
      - 8002: a 1.208 M☉ neutron star at 37.709 Myr, bound, in about 18.
      - Before T4.m both reached the 64-segment cap.
    - `a_fed_helium_star_swells_around_its_own_core`: pinned pair 0255 (or 0267).
      - At the swell (about 8.611 Myr) the primary is core-helium-burning.
      - Its core is its helium mass at the step's start (5.530251 M☉) to 10⁻⁹ relative.
      - M − Mc is the step's net gain (about 3.2 × 10⁻⁴ M☉) to 10⁻⁹ of M.
      - The fraction burnt is the helium star's τ, and R < 1 R☉.
      - Before T4.m: a 1,076 R☉ giant at 8.6095 Myr, with nothing accreted.
    - `a_fed_white_dwarf_swells_around_itself`: one pinned pair whose white dwarf swells (the
      ruling's probe found 20 in the thousand).
      - The giant's core is the dwarf's mass at the step's start to 10⁻⁹.
      - M − Mc is the step's net gain.
      - Pair 0305 shows no CO white dwarf above the Chandrasekhar mass.
    - `a_swell_the_shell_would_burn_is_refused` (unit, on `swell`): a helium main-sequence member
      whose net gain is below the placed giant's core growth over dt stays a helium star with the
      step's mass, and so does one whose wind beats its accretion.
    - `a_white_dwarf_donor_does_not_swell_a_helium_star` (unit, on `accretion`).
    - `a_helium_accretor_keeps_its_fraction_burnt` (unit, on `rejuvenated_tau`), and pair 6695 of
      band 3 is not capped (`tests/binary_classes.rs`).
    - `the_swells_placement_is_exact` (unit): CHeB at y = 0.1, 0.5, 0.9 for cores of 0.8–8 M☉, and
      TP-AGB for 0.55–1.3 M☉, at Z = 0.02 and 0.004. The built core equals the asked one to 10⁻⁹,
      or the placement is refused. Before T4.m the miss was up to −7% (CHeB, 8 M☉, Z = 0.02).
    - `tests/stellar_system.rs`, `a_held_bare_core_beside_a_main_sequence_star_stays_a_helium_star`:
      drop the allowance for "a core-helium-burning giant with a thin envelope again and again".
      - From 15.457 Myr to the collapse the primary is HeMS, HeHG or HeGB at every knot.
      - If a gate passes there, the swelled giant's M − Mc equals its step's net gain. Record
        which.
    - The 10³-pair suites: no capped timeline (as now). At the start of every segment that begins
      with a swelled giant, M − Mc > 0.
  - **Goldens** (blessed at header 24 in T4.m's own checkpoint on the lane branch, for the
    version-25 batch, by decision-bump-plan-after-22 §2.2's wiring):
    - `stellar/binary_timelines`: about 27 of 1,000 digests (the ruling's prototype).
      - By cause: 21 white-dwarf swells, 2 helium-star swells (0255, 0267), and 4 by the helium
        accretor's clock (0050, 0138, 0841, 0960, in their bits).
      - 5 change their outcomes (0080, 0255, 0267, 0305, 0487).
    - `stellar/held_bare_core_helium_star`, `stellar/summaries` and the system goldens: run
      `golden_diff`, and attribute any move.
  - **Statistics** (slow; record, and assert where they are asserted now). Expected, from the
    ruling's probe on 10,000 layer-D and 12,000 layer-E prior pairs:
    - capped timelines 1 + 2 → 0;
    - layer E: records 8,393 → 8,396, hydrogen-poor share 0.5376 → 0.5380;
    - layer D: accretion-induced collapses (bound NS after the primary's collapse) 158 → 140,
      persistent NS LMXBs 104 → 86, millisecond pulsars 43 → 29, hot-subdwarf time −30% (pair
      6695's capped segment);
    - swell requests, refusals by each gate, placements refused and swells made, recorded;
    - `binary_system`'s marks, `binary_carve` within Poisson, the R06 census with its time, and
      `just fit-check`, whose flagged tables are refitted in the train's wiring.
  - **Acceptance:**
    - `cargo nextest run -p hyperion-sim -E 'test(binary::)'`;
    - the slow `binary_system`, `binary_carve` and `binary_classes` suites, the 10³-pair suites
      and the R06 census, with the figures recorded in Risks;
    - `the_gate_is_conservative` (`stellar/brief.rs`) and P11.T17.a's agreement test,
      `detached_generated_pairs_are_passed_over` (`binary/light.rs`), re-run and passing
      (decision-observed-class-findings §A.5);
    - determinism-auditor, science-checker and rust-reviewer reviews.

  _As built (lane p11-t4mn, 2026-10-29; at version 23 on its lane branch, held for 25's train): see
  Risks, "P11.T4.m as built"._

- **P11.T4.n A pinned main sequence ends at its own** (decision-observed-class-findings §B,
  2026-10-21; a physically absurd collapse; output moves; an anchor of version 25 (S1), after
  P11.T4.l and T4.m on their lane branch and landed only with the train, by
  decision-bump-plan-after-22's addendum of 2026-10-21; decision-galaxy-25-train §1.7).
  - **The fault.** Record 822C72E00000008C's pinned case-A donor collapses on its hydrogen main
    sequence, at plan 06's death age.
    - A death age of 24.62 Myr means m₀ ≈ 10.5 M☉ at Z 0.02 (10.9 at 0.014, 11.2 at 0.008), with
      t_MS ≈ 22.3 Myr. Core collapse needs a degenerate iron (or ONe) core, which forms only after
      carbon, neon, oxygen and silicon burning; a main-sequence core is hot, non-degenerate
      hydrogen.
    - At 24.6 Myr a real case-A donor is at its terminal-age main sequence, in rapid case AB
      (about 0.3 Myr), or a young stripped helium star, and most likely ends as an ONe or CO white
      dwarf, or in an electron-capture supernova, after 30 Myr (Wellstein, Langer and Braun 2001,
      system 31). Real case-A main sequences extend only about 5–10%. BSE's τ-preserving rule
      (HPT §7.1, `aged_tau`) overstates the extension by an order of magnitude, because real
      donors are overluminous (Sen et al. 2022: about 7 times).
    - The pin stays (Design note 16; Risks, "Deaths the engine cannot move"): plan 08's placement
      class and plan 09's supernova test read the primary's single-star death in placement,
      before the engine runs, so moving the death age, or ending the timeline any other way, is
      rejected.
    - This supersedes ruling p11-t4k-faults' "recorded, not routed" (its §2.1 C and §7). A
      collapse from a post-main-sequence state that has not finished helium burning (a
      supergiant or a stripped helium star) is no blocker: a shift of about 10% of the life, from
      a real class of progenitor, recorded.
  - **The switch.**
    - The pinned primary's own track's main-sequence end age (from `PinnedTrack`'s track) becomes an
      engine stop. If, at that age, member 0 holds a hydrogen main sequence that outlasts the pin's
      own, carried (`Member::MainSequence { helium: false }`) or on a track of its own (a merger's
      product), the engine closes the segment there, a listed event. It then carries the star on the
      pin's own track: `Member::Shaped` at offset 0, at the binary's mass, the form a case-B donor
      already takes.
    - What follows is existing machinery: the radius at the star's mass (HPT §7.1), the
      small-envelope perturbation, a naked helium star once M ≤ Mc, and case AB. The pin falls at
      the own track's death through the existing carried tie. The core becomes Mc,TMS(10.5 M☉)
      ≈ 2.3 M☉, which can make plan 06's neutron star (BSE sends a helium star above 2.25 M☉ to
      core collapse).
    - Unchanged: the pin's age, remnant and kick; a star already off its main sequence at that
      age; a helium main sequence; a star that is not pinned; pairs whose run ends before that
      age. No draw, stream or tag changes.
    - A τ floor was rejected: it leaves a helium star of about 1.2 M☉, early in helium burning,
      which BSE itself would make a CO white dwarf, so plan 06's neutron star would come out of
      an explosion with no ejecta.
  - **Files** (the ruling names none): where the build puts the stop, about `binary/evolve.rs`
    (`PinnedTrack`, `pinned_death`), the engine's stops (`binary/detached.rs`'s `Stop`,
    `binary/rlof.rs`) and `binary/star.rs` (`Member`); the tests below.
  - **Tests:**
    - 822C72E00000008C, and pairs 0223 and 0277 of the pinned thousand: no pinned collapse from
      the hydrogen main sequence. The progenitor is a supergiant or a naked helium star, and the
      remnant is plan 06's bit for bit.
    - A new invariant in the 10³-pair suite and the slow invariant suites: pinned collapses from
      a hydrogen main-sequence state = 0.
    - `check_invariants`' continuity inside a segment lists the switch as an event: the step in
      L falls on a segment's edge.
  - **What moves** (the ruling's blast radius): the timelines of pinned primaries (m_cc − 1 M☉
    and up) whose binary main sequence outlasts their own, at ages past their own terminal-age
    main sequence: case-A donors; member-0 main-sequence accretors that were rejuvenated;
    main-sequence merger products that hold the pin; contact pairs (0223, 0277). The 2026-10-06
    rulings counted 2 of the pinned thousand collapsing on the main sequence, and 0 of 12,000
    layer-E prior pairs. The switch also moves case-A pairs that did not collapse on the main
    sequence: count every moved timeline.
  - **Goldens** (blessed at header 24 in T4.n's own checkpoint, for the version-25 batch):
    `stellar/binary_timelines` (some of the 10³ digests), and possibly `stellar/summaries`, the
    brief goldens and the server's goldens that hold such a system. Run `golden_diff`, and
    attribute every move.
  - **Tables and statistics:** `just fit-check`: `pair_light` (P11.T17.b), and R06's
    `sky_binary_light_c/d/e` if stale, refitted in the train's wiring. Re-measured and recorded:
    `binary_classes`, the stripped share, the double neutron stars, and the R06 census.
  - **Departures to record in Risks:**
    - L steps up about 0.75 dex at the switch, from log L 3.56 to 4.31. Real donors are
      overluminous, so the direction is right; easing it over a thermal time is deferred.
    - The core is case-B-like, about twice a real case-A core.
    - Real donors of this mass most likely end as white dwarfs or in an electron-capture
      supernova, later than the pin: Design note 16's departure.
    - A case-A-stripped remnant belongs to finding F13's stripped-mark remnant law (plan 06's
      deferred findings), not here.
  - **Acceptance:** as T4.m's: `cargo nextest run -p hyperion-sim -E 'test(binary::)'`; the slow
    suites above, with the figures recorded in Risks; `the_gate_is_conservative` and
    `detached_generated_pairs_are_passed_over` re-run and passing; determinism-auditor,
    science-checker and rust-reviewer reviews.

  _As built (lane p11-t4n, 2026-10-29; at version 23 on its lane branch beside T4.l's, held for
  25's train): see Risks, "P11.T4.n as built"._

- **P11.T4.o The transfer loop's steps: the boundary, a donor dead inside a step, and the step's
  size** (findings F18 and F17, and the engine finding of "P11.T17.b as built";
  decision-galaxy-25-train §11, 2026-10-27; output moves; an anchor of version 25 (S1), after
  P11.T4.n on the same lane branch and landed only with the train; the binary engine stays on lane
  branches, decision-galaxy-25-train §1.7).
  - **F18, the receding boundary.** A boundary stop closes a segment whether or not the boundary
    is reached, while `after_boundary` acts only at τ ≥ 1. A rejuvenated accretor's landings
    therefore fall short and close a segment each, until `MAX_SEGMENTS`.
    - The rule, in `detached_phase` and `transfer_phase`: a step limited by a member's
      main-sequence boundary takes that boundary at its end if the member aged over the step (τ
      at the end above τ at the start). Its τ is set to 1, and the segment closes and
      `after_boundary` acts.
    - A member that did not age over the step (its rejuvenation at or above its ageing) does not
      take the boundary: no segment closes, and the phase goes on.
    - The main sequence then ends early by at most the last step's rejuvenation, under one step's
      τ increment. Record the largest measured value in Risks.
    - BSE's least step of 10⁻⁷ Myr is not used: it still closes a segment at every short landing.
  - **A donor that dies inside a step** (the engine finding of "P11.T17.b as built"). At the top
    of `transfer_phase`'s loop, a donor whose structure is neither living nor a white dwarf has
    died inside the last step.
    - The engine acts on its death there as on `Stop::Death`: `die(d)`, BSE §2.5's collapse with
      its mass loss and kick, then `end_without_a_living_donor(d)`, at the step's end.
    - This replaces the debug assertion "a transfer step from a donor with nothing living".
    - The death is dated at the step's end, at most one step late (about 0.5% of the donor's
      mass), a departure recorded in Risks.
    - Find why that step's limit missed the death, and record it. If a limit fix makes the branch
      unreachable, keep it as the backstop.
  - **F17, the step's size** (ruling p11-c2-swell §4.4). A transfer step whose solved transfer
    moves more than 2 × `TRANSFER_STEP` (1%) of the donor's mass is repeated at half its dt, up to
    8 times, the same inputs giving the same halvings. `dt_hint` starts from the accepted dt.
  - **Tests:**
    - F18:
      - P11.T17.c's follow-up gainer in layer D (8.88 M☉, fed by a 0.97 M☉ helium giant) ends
        its main sequence in one boundary step and is not capped;
      - a fed mixed accretor that does not age over a step keeps its main sequence and closes no
        segment;
      - an unfed star's main sequence ends at the same age as before to 10⁻⁹ relative.
    - The dead donor:
      - E's cell 3579, sample 49 under `FIT_SEED` (32.75 + 31.83 M☉ at [Fe/H] −1.98, circular
        at 65.8 R☉), leaves a black-hole pair or a disrupted one at about 8.51 Myr, not one
        31.65 M☉ black hole;
      - no transfer step starts from a dead donor over the pinned thousand and the 10³-pair
        suites.
    - F17: pinned pair 0305's 1.57 Myr step moves at most 1% of its donor, and no accepted step
      over the pinned thousand moves more.
  - **The held floor.** Re-run P11.T17.c's follow-up probes, its capped timelines in C, D and E.
    - If none is capped, the held floor is dropped in version 25's wiring with the pair-light
      refits, which restores D's and E's `Remnants`.
    - Otherwise give main the count by pair.
  - **Goldens** (blessed at header 24 in T4.o's own checkpoint, for the version-25 batch):
    `stellar/binary_timelines` and what reads it. Run `golden_diff`, and attribute every move to
    F18, the dead donor or F17.
  - **Acceptance:** as T4.m's: `cargo nextest run -p hyperion-sim -E 'test(binary::)'`; the slow
    suites, with the figures recorded in Risks; `the_gate_is_conservative` and P11.T17.a's
    agreement test re-run and passing; determinism-auditor, science-checker and rust-reviewer
    reviews.

  _As built (lane p11-t4o, 2026-10-30; at version 23 on the train branch, held for 25's train): see
  Risks, "P11.T4.o as built"._

### P11.T5 Classes from state

Build `BinaryClass`, `classify`: Algol and contact pairs; blue straggler (a main-sequence star above
its population's turn-off mass at that age, from merger or accretion); hot subdwarf (a stripped
helium-burning core of about 0.5 M☉); R Coronae Borealis (a helium–carbon-oxygen white dwarf merger
product); cataclysmic variables by kind (dwarf nova or nova-like by the disc instability line in
transfer rate against period, magnetic by the white dwarf's field draw, AM CVn for helium donors);
symbiotics (a white dwarf or neutron star fed by a giant's wind above a luminosity threshold, for
wide pairs too); low- and high-mass X-ray binaries, Be/X when the donor is plan 06's Be star,
persistent or transient by the irradiated-disc line; millisecond pulsars (spin and field after
recycling as closed forms in accreted mass, composed with plan 06's spin-down; source re-checked and
cited); double neutron stars and double white dwarfs; Type Ia progenitor candidates. `carved_class`
maps these and the merger ages onto the carved classes: a stellar or neutron-star merger whose
`merger_age` falls inside the source horizon; an X-ray binary or accreting white dwarf at any age
inside it, the white dwarfs split by P_rec against L. Exploded as a Type Ia is the fifth carved case
and is T6's. Also `BinaryTimeline::from_marks` (Design note 10), with a test that a timeline built
from the marks read off an evolved timeline gives the same `carved_class` and the same `state_at`
now.

Files: `stellar/binary/{classify,recycling}.rs`.

Tests: each reference binary of T4 gets its expected class at its expected age; classification is a
pure function of state; every class is reached at least once in 10⁶ prior-sampled binaries of mixed
populations (slow). Acceptance: `cargo test -p hyperion-sim binary::classify`, and the slow test
under `just test-slow`.

### P11.T6 The Type Ia coupling

Build `tables/binary.rs` with `IaPoolChannel`, `IaYieldTable` and the scratch `IA_YIELD` (η = 1 ÷ 6
everywhere; Design note 13), marked provisional in its header and, once plan 15's P15.T2 has built
`tables::MANIFEST`, registered there as provisional; `IaExplosionMark`, the
reader; and the mark: a pooled event explodes when an integer draw on `binary.ia_mark` falls under
η's threshold for its delay bin and channel. An unexploded pooled event stays what the engine made
it. In `SystemStars::generate`, a binary whose marked explosion lies at or before +H redraws (Design
notes 8 and 9), which is the requirement P09.T35 records; wire that task's `debug_assert` hook to
`carved_class`. Expose `peters_separation_for` and the post-envelope helper to plan 09's Type Ia
entry, and add a test that the entry's binary, run through `evolve`, merges at its drawn delay to
1%. Bump the version.

Files: `tables/binary.rs`, `tables/mod.rs`, `stellar/binary/ia.rs`, `stellar/system.rs`.

Tests: no grid system has an exploded binary at any t ≤ +H over 10⁵ layer-D systems; the redraw rate
in layer D is recorded and asserted within 0.3–4.5% under Kroupa with the scratch table, and within
the brainstorm's 2–4% once T15 lands (slow); exploded ÷ pooled is η to Poisson accuracy; the pool's
merger rate over the Ia target rate is recorded against the observed five to seven (plan 15 accepts
4.5–7); attempt n is reproducible alone. Acceptance: `cargo test -p hyperion-sim binary::ia` and
`just test-slow`.

### P11.T7 The grid is conditional on the binary classes

Build the redraw on `carved_class` being `Some` in `SystemStars::generate`. Add `ClassShareTable`
and the scratch `CLASS_SHARES` to `tables/binary.rs`, scaled so that Milky Way parameters give 9 ×
10⁶ accreting white dwarfs, 10⁴ X-ray binaries, 9 × 10⁴ stellar mergers in the source horizon (0.35
a year × 264,144 years) and 10 neutron-star mergers. Plan 09's `FeatureShares` gains
`set_class_shares(&ClassShareTable)` (this plan's code in plan 09's file, as plan 09's Provides
records), folded into `field_factor(population, band)` beside `type_ia::ancient_share`, so each
population and layer gives up exactly what T8's classes will hold. Bump the version: about 10⁻⁴ of
grid systems go.

Files: `stellar/system.rs`, `tables/binary.rs`, `galaxy/features/shares.rs`.

Tests: over 10⁵ sampled grid systems none is in a carved class at any age in the source horizon (the
grid half of complementarity; T8 adds the catalogue half); the attempt histogram is recorded and no
system reaches `MAX_REDRAWS`; `field_factor` summed with the class shares returns each population's
budget to 10⁻⁹; `check_index_headroom` still passes. Acceptance:
`cargo test -p hyperion-sim binary::carve`.

_As built (round 9c, `bin5b`; output moves, its bump batched into version 16): see Risks,
"Deviations in P11.T7, as built"._

### P11.T8 The catalogue side

Each subtask implements plan 09's `ClassProcess`: a bound over a cell from the class's row of
`CLASS_SHARES` and the populations' budget densities, a cell size through `ClassId::cell_log2_ly()`
(512 ly for the accreting white dwarfs and X-ray binaries, 4,096 ly for the two merger classes, with
the low cell bits zero), a candidate draw through a `ClassSampler` over the class's scratch
`ClassSamplerTable`, scan marks first, a `BinaryTimeline::from_marks`, the class's test
(`carved_class` equal to the class, Design note 10), and `SystemStars` for the entry. Each registers
its `ClassId` with plan 09's `CatalogueClassSource`, its candidate tag under `class.`, bumps the
version and adds goldens. A candidate that fails the test is thinned like any other, and the scratch
tables must keep that under one in ten, which a test counts.

- **P11.T8.a Accreting white dwarfs.** `ClassSampler`, shared by the subtasks. Two class values,
  `ACCRETING_WHITE_DWARF = 6` for the fast hosts and the new `ACCRETING_WHITE_DWARF_SLOW = 8`
  (Design note 12). Marks: white dwarf mass, donor mass and kind, period, transfer rate, magnetic or
  not; recurrence P_rec = ignition mass ÷ transfer rate, with the ignition mass a fit in white dwarf
  mass and rate whose source T8.a re-checks and cites (candidates: Townsley and Bildsten 2004; Yaron
  et al. 2005). A history (initial masses, age) drawn from the table given the present state. A slow
  host's eruption times inside the source horizon are part of its scan marks. Test: the local
  density at `sunlike_point` for Milky Way parameters is within 30% of 4.8 × 10⁻⁶ per cubic parsec
  (Pala et al. 2020); the expected galaxy total is 6–12 × 10⁶ over ten seeds; the two classes
  partition the hosts, and no slow host has more than two eruptions in the horizon.
  _As built (lane `p11-t8a`, 2026-10-31; at version 24, no bump): see Risks, "P11.T8.a as
  built"._
- **P11.T8.b X-ray binaries.** Low-mass (neutron-star and black-hole, persistent and transient),
  high-mass (Be/X, supergiant). Hosts follow the old populations for low-mass and the young disc,
  displaced by the pair's recoil, for high-mass. Test: about 10⁴ in total (0.7–1.5 × 10⁴) and 1,300
  ± 400 black-hole transients at Milky Way parameters (Corral-Santana et al. 2016).
  _As built (lane `p11-t8b`, 2026-10-31; at version 24, no bump): see Risks, "P11.T8.b as
  built"._
- **P11.T8.c Stellar mergers.** One-shot entries with the merger time T as a mark, uniform over the
  source horizon; the pair before T, a luminous red nova from T, the merged star after. One ID on
  both sides of T. Test: an expected 0.2–0.5 a year (Kochanek et al. 2014); evaluated before T the
  entry is a contact or inspiralling pair whose `merger_age` is T, and after T a single merged star
  under the same ID.
  _As built (lane `p11-t8cd`, 2026-10-31; at version 24, no bump): see Risks, "P11.T8.c as
  built"._
- **P11.T8.d Neutron-star mergers.** As T8.c with Peters's inspiral before T and a kilonova after;
  the remnant by total mass. Test: the expected count at Milky Way parameters is 8–12, the
  brainstorm's "about 10", and the realised counts of ten seeds pass
  `hyperion_testkit::stats::assert_poisson_count` against it.
  _As built (lane `p11-t8cd`, 2026-10-31; at version 24, no bump): see Risks, "P11.T8.d as
  built"._
- **P11.T8.e The centre's feature-level index.** Plan 09 flags it and the arithmetic bears it out:
  the index under the spare band value is 13 bits, 8,192 members, and a nuclear cluster of 4–6 × 10⁷
  systems at the galaxy-wide share of 10⁻⁴ expects 2,400–6,000 accreting white dwarfs before any
  allowance for its density or for thinning. Add `check_feature_list_headroom(galaxy)`, called
  beside plan 03's `check_index_headroom`: the expected candidates of all classes on a feature's
  list, plus five standard deviations, must fit. Run it over plan 02's seed sweep, before T8.f puts
  anything on the centre's list. If it fails, this task stops and reports; it does not choose. The
  two ways out both belong to the brainstorm's owner: widen the index into the level and cell bits,
  which are zero under the spare band value (every existing ID keeps its value, but it contradicts
  the brainstorm's "under it the level and cell are zero" and plan 01's canonical rule); or plan
  09's alternative, list at the centre only hosts above a brightness floor, which leaves the dim
  hosts as ordinary members that alerts cannot find from afar. Acceptance: the check passes for
  every seed of the sweep, or the finding is recorded in this plan's Risks with the figures.
  - **P11.T8.e.b The centre's list index widened to 16 bits** (new, 2026-10-26; no output moves, no
    bump; before T8.f). Under band 7 the centre's index is `[15:0]` and `[31:16]` must be zero
    (`FeatureLevelFieldsSet`), so its list holds 65,536 entries, while catalogue features, dwarf
    cores and every index in a cell keep 13 bits, and every existing ID keeps its value. The shared
    bound, `c + 8√c + 1` under the list's own limit, moves with it, so `FeatureLevelList` and
    `check_feature_list_headroom` hold the centre up to 63,519 expected candidates, 3.47 times
    plan 02's worst seed. Tests cover the layout's rule, `cell_word` and designations at the new
    limit, two added lines of `id/layouts.golden`, the re-pinned headroom figures, a tripwire at
    twice either cap, and the sweep with no failing seed; the record is "P11.T8.e.b as built", in
    Risks.
- **P11.T8.f Inside features.** The same classes on plan 09's `FeatureLevelList`, appended after
  plan 09's own in the order `ACCRETING_WHITE_DWARF`, `ACCRETING_WHITE_DWARF_SLOW`, `XRAY_BINARY`,
  `STELLAR_MERGER`, `NEUTRON_STAR_MERGER` (plan 09's design note 16 and `FEATURE_LEVEL_LIST_ORDER`,
  as P11.T8.e found), with counts from
  the feature's own parameters: the feature's budget times the class's row of `CLASS_SHARES`, and
  for globulars the encounter-rate scaling of P09.T9.e in its place. `draw_hierarchy` and a
  conditional binary draw for members that plan 09 marks millisecond pulsar, X-ray binary or blue
  straggler; members of plan 09's binary classes get `ForcedMultiple { max_separation }` at the
  hard–soft boundary (T2.b), single classes `ForcedSingle`. Plan 09 leaves the clusters' binary
  fractions as scratch numbers "that plan 11 replaces": open clusters take the model's multiple
  fraction restricted to pairs inside the hard–soft boundary, and globulars keep plan 09's observed
  first- and second-population values, re-checked and cited (Milone et al. 2012). Test: a 47
  Tucanae-like cluster (`features::testing::named_cluster`) shows its marked pulsars as recycled
  binaries or isolated recycled pulsars, none as young pulsars; registering these classes leaves
  every supernova entry's index unchanged. At the centre the list's index is 16 bits (T8.e.b), so
  T8.f lists the classes there at that limit and wires `check_feature_list_headroom` beside
  `check_index_headroom` in `crates/hyperion-server/src/compute/galaxies.rs`.
  _As built (lane `p11-t8f`, 2026-11-01; at version 24, held at 27): see Risks, "Deviations in
  P11.T8.f, as built"._

Files: `galaxy/catalogue_classes/binary/{mod,awd,xrb,merger,nsm,feature}.rs`,
`galaxy/catalogue_classes/mod.rs` (the new `ClassId`), `stellar/binary/scan.rs`,
`stellar/binary/sampler.rs`, `tables/binary.rs` (scratch sampler blocks),
`galaxy/features/members.rs` (T8.e's check).

Shared tests: the catalogue half of complementarity, through plan 09's
`catalogue_classes::testing::assert_complementary`: every entry of every class passes `carved_class`
with its own class at every age in the source horizon, on both sides of a merger's T; each sampler
against `brute_force_class_members` on the marks both define, by chi-square, with the scratch
tables' tolerance stated (slow), which is what gives complementarity its meaning here: the catalogue
holds the same kind of binary that the grid refuses; budgets: field plus features plus catalogue
equals each population's budget in expectation to 10⁻⁶, and plan 09's sampled budget test (P09.T38)
still passes; `scan_marks` for 10⁶ hosts runs with no call into `evolve` (`scan::engine_calls()` is
zero). Acceptance: `cargo test -p hyperion-sim catalogue_classes::binary` and `just test-slow`.

### P11.T9 Binary events and light curves

Register the seven event tags of Provides in `id/event_tags.rs`, numbers explicit, with their
`DomainTag`s of scope `Event`. Build `events_in(system, window)`, `active_at(system, t)` and
`light_curve(event, dt, band)` over plan 06's `events` module, with no construction of this plan's
own. Each tag's series is an `events::EventSeries::new(seed, tag, subject)` (the subject a
`BodyId` or `SystemId` as `EventSubject`), which derives the `EventKey`; a series goes to one
construction only, and a `RateModel`'s `bound` takes the bin's `TimeWindow` and returns
`EventsPerSecond` (P06.T27 as built):

- `MonotonePhase` with a `LinearClock`: classical and recurrent novae with P = P_rec; dwarf novae
  with a period from the transfer rate against the disc-instability rate, skip mark on; X-ray
  transients; Type I X-ray bursts on neutron-star accretors.
- `PoissonBins` with a `RateModel`: Be/X giant (Type II) outbursts. Type I outbursts at periastron
  are a continuous function of orbital phase, not events, and are part of `state_at`.
- One-shot: luminous red nova and kilonova at the entry's T, bin 0 and number 0 of their tags, as
  plan 09's `SUPERNOVA` is.
- Light curves as closed forms per tag: peak, rise, decline (nova decline time from white dwarf
  mass; dwarf nova plateau and decay; fast rise and exponential decay for X-ray transients; a
  plateau of 100–200 days scaled by merger mass for red novae; a power-law fade over days for
  kilonovae), in plan 07's `Band`s, and `xray_luminosity` for the X-ray kinds.

Files: `stellar/binary/events.rs`, `stellar/binary/light_curves.rs`.

Tests: both constructions return the same events in any order of asking and for split intervals
(plan 06's `events::testing::assert_partition_independent`); events are strictly ordered; no event
leaves state that needs replay (state after n eruptions is a closed form in n); the galaxy's nova
rate at Milky Way parameters is the brainstorm's 30–50 a year (slow, from a 1% sample of the
catalogue; a miss is a finding against the scratch sampler's transfer rates and is re-run in T15).
Acceptance: `cargo test -p hyperion-sim binary::events`.

- **P11.T9.a Light curves and the X-ray luminosity, pure.** `stellar/binary/light_curves.rs`: the
  closed forms above, one per kind, each a value built from the event's physical parameters, with
  its bolometric light, its light in plan 07's `Band`s and, for the X-ray kinds, its X-ray
  luminosity. Nothing calls it, so no output moves. Tests: each curve is finite, non-negative, zero
  before onset and continuous after it, and peaks where its form says; a heavier white dwarf
  declines faster; a neutron star's bursts stay under its Eddington luminosity; in-band light never
  exceeds the bolometric; each kind's peak and radiated energy against its source's ranges (a miss
  is a finding). Acceptance: `cargo test -p hyperion-sim binary::light_curves`.
- **P11.T9.b The event tags, `events_in` and `active_at` (after P11.T8.a).** The seven tags, the
  two constructions and the one-shots above in `stellar/binary/events.rs`, and Provides'
  `light_curve(event, dt, band)` and `xray_luminosity(event, dt)` over T9.a's curves, with the
  task's tests and acceptance.
  _As built (lane `p11-t8b`, 2026-10-31; at version 24, no bump): see Risks, "P11.T9.b as
  built"._

### P11.T10 Agreement with kicks, displaced objects and runaways

Build the conditional multiplicity of layer-D and -E systems on plan 08's `record.placement_class()`
and plan 06's stripped mark (Design note 1): `Displaced { kind: Remnant, .. }` with an ordinary-mode
kick is `ForcedSingle`; `Retained` and low-mode remnants keep their companion where the engine's
collapse leaves the pair bound (P11.T4.k–l), and move at its recoil (`SystemStars::recoil`; 10–30
km/s, checked against the velocity plan 08 drew and its `kick_constraint()`), and where it unbinds
them, for example when more than half the pair's mass is lost, the remnant is alone; `Displaced`
with kind `Runaway` or `Walkaway` is `ForcedSingle`; a grid binary whose supernova unbinds it, the
engine's `Disrupted`, shows the remnant alone, because the released companion is plan 08's
independent object. That applies to every pair, since every collapse is applied (P11.T4.l).
Low-mass released companions are left out, as the brainstorm says. Bump the version.

_Amended by P11.T4.l (ruling p11-supernova-pins §7, 2026-10-06; written 2026-10-28):_ the
agreement test runs after T4.l. Without it the engine released 1,001 companions of 2.5 M☉ or more
per 12,000 layer-E prior pairs, 40% of them faster than 30 km/s; with it, 2,212 and 18% (the
ruling's probe). Its walkaway figure is likely to miss (the ruling's §8, F11: the record holds
speeds at the explosion, Renzo et al. speeds at infinity). A system this task moves at its recoil
must stay below its layer's `pad_speed`, through P08.T17's check: layer D's neutron-star recoils
measure at most 76 km/s, and T4.l's new bound pairs recoil at most 22 km/s.

Files: `stellar/system.rs`, `stellar/binary/supernova.rs`.

Tests (slow, prior-sampled massive binaries): the stripped share equals `stripped_share` to 0.02;
the low mode is 20 ± 10% of neutron stars and nearly all of its members keep a companion; more than
half of double neutron stars have e < 0.3; the rate of released companions above 2.5 M☉ matches the
supernova-release part of plan 08's `RunawayModel` (walkaways, and the half of runaways not ejected
by encounters, amended to the tenth by design note 24 as ruling 128.2–3 amended it) to 25%, most
of them under 30 km/s; retention in a cluster with a 50 km/s birth
escape speed is at least a tenth with pairs judged on system velocity; at least half of black holes
are unkicked; and, for Design note 16, `SystemStars::death_time` and `natal_kick` of 10⁴ layer-E
systems equal what plan 06 alone gives. Acceptance: `just test-slow` passes these by name
(`binary_kick_*`).

_As built (lane `p11-t10`, 2026-11-01), held at 27: see Risks, "P11.T10, as built"._

### P11.T11 System assembly

Build `SystemStars::state_at`: every star's state (from a timeline where one exists, else plan 06),
`BinaryClass` per pair, orbits at t, combined luminosity, system mass now. The tidal radius and any
census field that used the primary's mass alone now use the system's. Measure the rare bright
exception: the share of layer A and B systems whose combined luminosity exceeds that of a 0.75 M☉
star at the same age by a factor of ten, by population, recorded in the doc comment of plan 03's
mass floor and asserted under 10⁻³.

Files: `stellar/system.rs`, doc edits in `galaxy/query`.

Tests: `state_at` continuous in t across ±H except at listed events; a full `SystemStars::generate`
call stays under the brainstorm's millisecond in the `system_full` bench (finding, not failure).
Acceptance: `cargo test -p hyperion-sim stellar::system`.

_As built (round 9c, `bin5b`; output moves, its bump batched into version 16): see Risks,
"Deviations in P11.T11, as built"._

- **P11.T11.a The range rows read the pair** (ruling `decision-observed-class-findings.md` §A,
  2026-10-21; a blocker: in now mode a primary its pair has changed read one class in its range
  row and another in the summary, on one screen; no version of its own). Plan 06's brief model
  first decides, by a gate, whether the system's primary is certainly its own single-star model
  through the whole clock window: a single system, or one whose first redraw attempt holds no pair
  of two stars that the binary engine can run so as to change its stars or carve it
  (`pair_light_bound` `Detached`, and no second star off its main sequence). A certified system
  keeps plan 06's routes bit for bit; every other takes a new `BriefRoute::Paired`, which holds the
  system's `SystemStars` and reads their brief. `SystemStars::brief_at` takes the body of plan 12's
  `summary_brief_at`, which goes, so that one public brief remains; the row keeps the first
  attempt's star count (P11.T7).
  - **Files:** `stellar/brief.rs`, `stellar/system.rs`, `stellar/binary/light.rs`,
    `stellar/multiplicity/bound.rs` and `hierarchy.rs`, the callers in `observe/`, the server's
    cache docs (`compute/systems.rs`, `config.rs`), the tests and benches named in the as-built,
    and `stellar/briefs.golden` and the server's `systems_in_range_briefs.golden` re-blessed at
    version 22 with no bump (the ruling's §A.4).
  - **Tests:** a now row is the summary's primary for stripped, merged and fed primaries before,
    during and after their change, and for LOOK72's 820E6EE00000008D and 822C72E00000008C; every
    row the gate certifies is its primary's own model at the times sampled; a certified row is its
    single-star brief bit for bit; the retargeted tests of §A.2.4.
  - **Acceptance:** §A.3: the gate at most 5 µs a row on average, the 50 ly Sun-like query's briefs
    cold at most 300 ms on one thread (ceiling 500 ms), warm at most 1.5 µs a row; the commands
    are in the as-built.
  - _As built: see Risks, "P11.T11.a as built"._
- **P11.T11.b A paired helium star's surface** (`decision-stripped-star-class.md` §3,
  2026-10-21; a wrong class, so a blocker). `PairedStar::class_extras` gave a helium star its
  pair had made no `HeliumSurface`, so every paired Wolf-Rayet helium star read WN for life, where
  a single one turns WC once it has lost, as a helium star, more than f of its entry mass
  (P06.T24.a). Binary-stripped helium stars do turn WC from about 9–11 M☉ of initial helium mass
  (Woosley 2019, ApJ 878, 49, §4.1; Yoon 2017, MNRAS 470, 3970, §3.2).
  - Build: `PairedStar` carries the star's helium-star entry mass, its mass when its pair's
    timeline made it a naked helium star in its current, unbroken helium-star life (HeMS, HeHG or
    HeGB): a helium star's track's `helium_star_entry_mass` where the member is on one, otherwise
    the start of the earliest segment in that life. Mass lost by case BB transfer counts as lost.
    For those phases `class_extras` returns
    `ClassExtras::helium_star(HeliumSurface::of(entry, M))`; the neutron star's branch is
    unchanged. No draw, stream or tag changes.
  - Tests (failing before the fix): a paired stripped primary above the floor, of about 30 M☉ or
    more, is WN early and WC once entry − M > f × entry, and its class is `classify`'s with
    `HeliumSurface::of` on the same state; a single helium star of the same entry mass turns WC
    at the same mass.
  - _As built (lane `stripped-class`, 2026-10-21; at version 22, no bump): see Risks,
    "Deviations in P11.T11.b, as built"._

### P11.T12 Statistical suite

Slow tests, fixed seeds, Milky Way parameters unless stated: multiplicity by primary mass in six
bins against the anchors (chi-square); companion count ratios for Sun-like primaries; period and
mass-ratio Kolmogorov–Smirnov from generated systems, not from the samplers; the all-stars test on
generated systems of all five layers weighted by share, brown dwarfs left out, against the 20 pc
census's 69% below 0.5 M☉ (68.8%; Kirkpatrick et al. 2024): under the default, Chabrier's with plan
15's scale (provisionally 0.68, which gives about 71% with plan 02's stand-in companions; P15.T4.b
fits it together with this plan's companions), 69 ± 1%; under Chabrier with `high_mass_scale` 1
about 67%, and under Kroupa 76.4 ± 0.5%, both recorded; a miss under the default is a finding
against the companions or the scale, not a reason to widen the window; blue straggler and hot
subdwarf fractions in an old population against the figures plan 06 uses for its class-fraction
tests; a Hertzsprung–Russell dump of a cluster with binaries for the check by eye.

Files: `crates/hyperion-sim/tests/binaries_statistical.rs`.

Acceptance: `just test-slow` passes; `just ci` stays green.

_As built (lane `p11-t12`, 2026-11-01; tests only, nothing generated moves): see Risks, "P11.T12,
as built". Its fix, the wide pairs' wind held at 27: see Risks, "P11.T12's fix"; the pair bound's
wind reach, held at 29: see Risks, "P11.T12's wind reach"._

### P11.T13 Protocol and server

Extend plan 06's `StarSummaryDto` with `body_index` and `binary_class: BinaryClassDto`; add
`OrbitDto` and `HierarchyDto`; `SystemSummaryDto` gains `hierarchy`, evaluated at the request's
time; `StellarBriefDto` gains `star_count`. By ruling 33 of 2026-09-22 the two new types carry what
the client needs to place and propagate every star itself (plan 14's D18), and plan 14's
`BodyOrbitDto` wraps the same `OrbitDto`, so the shape is fixed here, before any client code is
written:

- `OrbitDto`: the whole element set, not only the period, semi-major axis, eccentricity and
  inclination: also the longitude of the ascending node, the argument of periapsis and the mean
  anomaly at the epoch, all in radians, and the gravitational parameter μ in m³ s⁻². Every field
  name carries its unit (`period_s`, `semi_major_axis_m`, `mu_m3_s2`, …), as plan 06's DTOs do.
- `HierarchyDto`: a flat list of nodes, each star's node with its body index and its mass, and each
  pair's with its two children and its `OrbitDto`. The masses are those `star_positions_at` uses, so
  that the client places the stars about each barycentre exactly as the server does.

This task designs the exact fields. Every change is an additive field under plan 04's convention,
on plan 06's `system_summary` kind (P06.T33) and on the `systems_in_range` rows; no request kind is
added. As in P06.T33, an optional field takes `#[serde(default)]`, `skip_serializing_if` and ts-rs's
`optional`, so plan 04's and plan 06's pinned wire forms stay valid byte for byte. The server caches
`SystemStars` in the byte-bounded system cache that plan 06's P06.T34 builds, a `SharedByteLru`
keyed by `(GalaxyKey, SystemId)`, with `HeapBytes` extended to hierarchies and timelines. Run
`just gen-protocol`.

_Slice:_ the vertical slice (README) takes `OrbitDto`, `HierarchyDto` and `body_index` first, since
the `SYSTEM` display needs them and nothing else here. `binary_class`, which needs T5's classes,
and `star_count` come with the rest of this task, each an additive field.

Files: `crates/hyperion-protocol/src/*.rs`, `crates/hyperion-server/src/*` (summary handler, cache
sizing), `packages/protocol/src/generated/*`, `packages/protocol/src/index.ts`.

Tests: wire-form tests for each type; a server integration test requests the summary of a pinned
triple and gets three stars and two orbits, with the elements and μ of each and the stars' masses.
Acceptance: `just ci`.

### P11.T14 Display

The `GALAXY` display's readout lists every star of the selected system (designator suffix A, B, C in
hierarchy order, class, mass in M☉ with the drawn `☉`, state) and each orbit (period and semi-major
axis in the guide's units, eccentricity); the system list gains a star-count column; binary class is
shown in words. The chart symbol is unchanged: shape still encodes type, taken from the brightest
star. No new colour.

Files: `apps/hyperion/src/renderer/src/displays/galaxy/{SystemReadout,SystemList}.tsx` (plan 05's),
`components/StarList.tsx` and its test, `lib/format.ts` (`formatOrbit`).

Tests: Vitest renders a triple and a single; units and digit grouping follow the guide; the list is
keyboard-reachable. Acceptance: `pnpm test`, `just ci`, and a check by eye against a known triple.

### P11.T15 Swap in plan 15's tables (version bump)

_Built; `just test-slow` pending (lane `p11-t15-close`, 2026-12-02, at `GENERATOR_VERSION` 36, no
bump); see "P11.T15 as built" in Risks._

When P15.T9.b and P15.T10.b have landed `tables/binary.rs`: clear the `provisional` flags, bump the
version, regenerate goldens, and re-run T6's redraw rate (now 2–4%), T8's counts and sampler
chi-squares at the fitted tolerance, and T9's nova rate. Likewise note P15.T4.b's scale in T12's
Chabrier window and P15.T5.c's verdict on `CLUSTER_MERGED_BINARY_FATE`: the default passes its four
retention bands (2026-10-26), and T5.c's guard in `retention.rs` fails the build if it changes, so
changing the default needs a reader of the other branches first. Acceptance: `just ci` and
`just test-slow` green with no provisional entry for `binary` in `tables::MANIFEST`.

### P11.T16 The census's hierarchy bound (R06's ask A)

Decided 2026-10-05 (`decision-r06-census-cost.md`, §7, "Ask A"), for rendering plan R06's
R06.T8.g, the sky census's bound star by star. Its form and cost were ruled on 2026-10-07
(`decision-p11-t16-hierarchy-bound.md`), after the lane's measurement (Risks, "P11.T16's cost,
measured"). It is built at `GENERATOR_VERSION` 21, beside P11.T17 (ask B), while the deferred
bump batch (T4.l, T4.m) waits (owner, 2026-10-07: features first).

`stellar::multiplicity::hierarchy_bound(galaxy, record, composition) -> HierarchyBound` is exact
by construction. For every redraw attempt that `SystemStars::generate` can keep, it is the
hierarchy that the generator's own draw gives: `draw_hierarchy_with` at `composition` and the
record's `grid_multiplicity`, then `substellar::with_companion`. For each attempt it lists:

- each star, with its `StarIndex`, body, `SlotKind` and initial mass, bit for bit, so that the
  census can read its η from its `StarDraws` at that attempt (the primary's at attempt 0, since
  the primary is never redrawn);
- each star–star pair that `run_pairs` may send to the engine (both members stars, neither a
  brown dwarf), with its two stars and its drawn periastron, bit for bit;
- whether it may carve: whether it holds such a pair.

The attempts listed are attempt 0, then attempt n + 1 for as long as attempt n may carve, through
attempt 7. Then comes the single star that `after_last_attempt` keeps: the primary, attempt 0's
star 0. A record that `carve::grid_redraws` does not redraw lists attempt 0 alone. So the bound
lists every attempt the generator can keep, and it may list attempts the generator does not keep,
never fewer. Within an attempt, the stability test's tries are the draw's own, so the bound lists
the try that the draw keeps.

An interval bound in place of the exact draw was weighed and rejected on measurement
(`decision-p11-t16-hierarchy-bound.md`):

- Without the period, a companion's q is known only to a factor of about 2: 1.7 in C's direct
  construction and 2.1–2.2 in D and E.
- Without the stability test, the kept try is unknown. Every companion keeps its first try in 75%
  of D's multiples and 25% of E's, at 1.7 and 3.5 tries a companion.
- So over the tries, q reaches 0.95 in 99–100% of records, which is today's running maximum.
- Without the periastron, P11.T17 can bound no pair.

It reads the generator's existing words only. It opens no stream that `draw_hierarchy` does not,
and it adds no tag and draws no new word; tests pin this. Generated output does not move, so there
is no bump. Speed-ups are allowed only through a seam in `hierarchy.rs` that the draw and the bound
share, and only if `SystemStars::generate` and every golden stay bit for bit unchanged. Examples
are one `DirectPeriods` a record across the attempts listed, and the tidal radius's denominator
once a record.

Cost: the ruling's 3 µs is retired. An exact bound costs about the draws it repeats. Before it was
built, it was measured at C 8.5–13, D 45 and E 180 µs a record with the cover, and 7.6, 34 and
62 µs at attempt 0 alone. Gate: in every layer near the Sun, the bound costs at most 1.25 times the
sum of `draw_hierarchy_of_composition` over the attempts it lists, measured in the same bench.
Record each layer's cost (provisional under shared load).

Tests:

- (slow) `the_hierarchy_bound_holds_for_generated_systems`: for 10⁵ records of each of layers A, B
  and C, and 2 × 10⁴ of each of D and E, near the Sun and in the bulge:
  - the attempt that `SystemStars::generate` keeps is listed;
  - its hierarchy's stars and star–star pairs are the bound's for that attempt, each mass and each
    periastron bit for bit;
  - record the share of records listing each number of attempts, and the redrawn systems found
    (at least 50 in all are expected).
- Fast tests:
  - the same over 10³ records of each layer near the Sun;
  - `carve.rs`'s `CARVED` record (a 12 M☉ primary 30 Myr old whose first attempt holds an X-ray
    binary), whose kept attempt is listed;
  - a record whose eight attempts all may carve lists all eight, then the fallback.
- The bound adds no tag (`tests/golden/rng/tags.golden` unchanged) and reads no word the draw
  does not read.
- The bound is a pure function: twice the same, in any order.
- A bench, `hierarchy_bound`, per layer near the Sun, beside `draw_hierarchy_of_composition` over
  the same attempts.

Files: `stellar/multiplicity/bound.rs` (new), `stellar/multiplicity/{mod,hierarchy,substellar}.rs`,
`benches/stellar.rs`, and the slow test. Acceptance:

- `cargo nextest run -p hyperion-sim stellar::multiplicity`;
- the slow test by name;
- the bench (provisional under shared load);
- `just ci`.

See Risks, "P11.T16's cost, measured".

### P11.T17 The census's pair-light bound (R06's ask B)

Asked by rendering plan R06 (`decision-r06-census-cost.md` §7, ask B, 2026-10-05) for R06.T8.g,
the census's bound star by star. Before a system is generated, the census must know whether a
pair of two stars can hold a listable star. Its interface and standard were ruled on 2026-10-07
(`decision-p11-t16-hierarchy-bound.md` §§5 and 8):

> The interface is fixed in T17.a and is unchanged by T17.b and T17.c (decided 2026-10-07,
> `decision-p11-t16-hierarchy-bound.md`).
> `pair_light_bound(a, b, periastron_min, composition, ages) -> Option<PairLight>` takes the two
> stars' initial masses as P11.T16 lists them, bit for bit, and the pair's drawn periastron.
> `None` means the pair cannot be bounded, and R06.T8.g generates its record.
>
> - `Detached`: the pair cannot have interacted by the window's end, by a closed-form, conservative
>   test. Each star is its own single-star model. A pair with a star that explodes by the window's
>   end is `Detached` only if the test also bounds its periastron after the kick.
> - `Unchanged`: each star of the pair living in the window is its own single-star model, and no
>   product of the pair lives in it. The census treats it as `Detached`.
> - `Remnants`: no star or product of the pair lives in the window.
> - `Bright(M)`: a living star may depart from its own single-star model, or a product may live.
>   Each such star and product is no brighter than M, margin included. The census bounds each
>   living star of the pair by the brighter of its own bound and M.
>
> T17.a returns `Detached` or `None`. T17.c adds `Unchanged`, `Remnants` and `Bright` from T17.b's
> tables.
>
> A table's verdict covers its cell's whole interval, with a margin. An undersampled cell, or one
> with a departing star or a product within the margin of its verdict's boundary, returns `None`.
> The slow test samples pairs from realised systems (P11.T16's lists at the attempts kept), on a
> seed independent of the fit's. A violation widens the table, never the test. T17.b's sampling
> (2–7 CPU-h) is approved, and its tables are refitted with the 21 → 22 batch.

The products `Bright` bounds include mergers, mass gainers, rejuvenated stars, stripped stars and
core mergers, such as R06.T5.d's helium giant. The function reads fitted tables only, costs at most
1 µs, and adds no stream, tag, word or bump.

**Scope check (2026-10-07).** The tables the ask names did not exist:

- No certified radius maxima existed. Plan 08's `stripping` table holds three stage radii of
  5.5–150 M☉ primaries at the median draws, with no age axis.
- No table of products' masses or alive windows existed.
- `FittedFates::lifetime_bracket` (P06.T38.d) exists, from 0.741 M☉.

Lifetimes alone cannot certify `Unchanged`, `Remnants` or `Bright` at version 21, because the
engine can make a living star long after both stars' own deaths:

- A main-sequence donor is eroded by stable transfer onto a remnant (BSE's critical ratio 3 for
  such donors, so a black hole takes almost any companion) into a long-lived lighter star.
- Two white dwarfs merge by gravitational radiation at any later age into a helium star or helium
  giant (two helium dwarfs into a helium star; a helium and a carbon–oxygen or oxygen–neon dwarf
  into a helium giant, R06.T5.d's M<sub>V</sub> −6 to −7).
- A stripped helium star outlives its progenitor by up to some 10⁸–10⁹ years.

So the products' alive windows are measured on `evolve` itself, as sampled tables, and the slow
test against `evolve` is the guarantee. The task is three subtasks, a → b → c, one agent each.

Order: after P11.T4.k, at version 21. It is independent of P11.T16, and R06.T8.g consumes both.
`Detached` agrees with the generator as built at 21, including P11.T4.j's decay bound without
P11.T4.l's wind-spin term.

**The deferred bump batch** (P11.T4.l, T4.m: a later bump batch, after plan 14's 23 → 24, since
plan 14's batches take versions 22, 23 and 24; the ruling's "21 → 22 batch" above). T4.l adds the
wind-spin term to the decay bound (its sample 2's passes rise from 2,761 to 5,047), changes
`decay_reaches` to take a `TestedOrbit`, and lets a passed-over pair's collapse hand the pair to the
engine, with its kick. Then:

- `Detached` must still bound the periastron after a kick, or return `None` for every pair a star
  of which can explode by the window's end. T17.a does the latter at 21 already.
- T17.a's test `a_passed_over_pairs_collapse_keeps_its_drawn_orbit_at_version_21` pins today's
  behaviour and fails when T4.l lands, so the rule is looked at again then. _(Looked at again by
  P11.T4.l, 2026-10-28: the collapse rule, `None` for every pair a star of which may have
  collapsed, stands, and the test is restated as
  `a_passed_over_pairs_collapse_is_applied_and_the_bound_does_not_lean_on_it`. T17.a's closed
  form gains T4.l's wind-spin term, so that `Detached` still implies the pre-test fails. See
  Risks, "P11.T4.l as built".)_
- Re-run T17.a's and T17.c's slow tests, and refit T17.b's tables, in the batch.

- **P11.T17.a The reach table, the interface and `Detached`.**
  - **The table.** `hyperion-fit` task `binary_reach` (class Fast, fit-check, sim fingerprint)
    writes `tables::binary_reach`. Its cells are:
    - 96 mass intervals even in ln m over 0.08–150 M☉;
    - 7 intervals of log₁₀(Z_fit ÷ 0.02) between the nodes −2.301 (the tracks' clamp), −2, −1.5,
      −1, −0.5, −0.25, 0 and +0.176 (the other clamp);
    - age bins: one from 0 to 10⁵ years, then 104 even in log age of 0.05 dex, to 10^10.2 years.
  - **Its values.** Each cell takes the largest `Track::max_radius_until` of the stars sampled in
    it, read at the bin's upper age × a spread factor and held to no earlier than the star's
    arrival on the main sequence, as `can_interact` reads it (P11.T4.i).
    - The cell's stars are sampled at its edges and points between: 9 masses, 7 metallicities,
      and 11 Reimers η draws from η = 0 to +7σ.
    - Inside plan 06's companion-stripped window (`fates::STRIPPED_WINDOW`) they are sampled with
      the mark both set and not, since the mark moves a track's last phases there.
    - Below 0.1 M☉ the value is P06.T13's cooling radius at age 0.
    - Where two neighbouring mass samples fall, the cell also allows the rise into the larger
      from its own neighbour, capped. The largest radius climbs steeply with mass up to a
      discontinuity and drops there, so the sample short of a drop lies below the peak.
    - Each row is made non-decreasing in age, as `max_radius_until` is.
    - Values are in integer hundredths of a dex, rounded up, with a radius margin.
    - Each cell also keeps two ages, each divided by the spread:
      - its samples' earliest main-sequence end, from which a star may hold a core (k′₃ in the
        reservoir);
      - their earliest sudden death (a core's collapse, an electron capture, a pair instability).
    - The sampling, the spread and the margin are set so that the dense slow test passes, and the
      test records them.
  - **`Detached`.** A conservative copy of `can_interact`'s test, with each star's largest radius
    R̂ᵢ read from the table at the window's end. It holds for every orbit of periastron at least
    `periastron_min`, every eccentricity and every η:
    - The lobe test fails at `periastron_min`: R̂ᵢ < f_L(qᵢ) `periastron_min` for both stars.
    - Then T4.j's coarse decay test fails there, its terms bounded over e:
      - It is taken in r_p: p₀ = r_p (1 + e) and p_c = r_c (1 + e).
      - The reservoir's share is at most cᵢ ÷ √r_p, with cᵢ = k mᵢ √R̂ᵢ f_L^{3/2} ÷ μ, since
        Φ ÷ (1 + e)² ≤ 1 and r_c ≥ Rᵢ ÷ fᵢ. That bounds it whichever star sets r_c.
      - Braking is taken at e = 0 times sup_e Φ³ ÷ (1 + e)⁵ = 3.3³ ÷ 32 = 1.1230 (its value at
        e → 1).
      - Gravitational radiation is taken at e = 0, since (1 + 7e²/8) ÷ (1 + e)⁴ ≤ 1.
      - The span is the whole window's end, from zero age.
    - The test also checks that its left side only grows with r_p from `periastron_min` (its
      derivative there is non-negative, and increasing). Otherwise the pair is not `Detached`.
    - **No star can have died suddenly by the window's end.** A kick can leave an eccentric orbit
      whose periastron the drawn one does not bound, and the engine runs such a pair, kick and
      all, whenever it can interact by +H or holds a remnant then. The pre-test's build-age
      contract and T4.j's zero-miss gate cover interactions before the first supernova only. So a
      pair a star of which may have collapsed by then is `None` (§5's "or to `None`").
    - A white dwarf's birth only widens the orbit, so it is no bar.
  - **The interface**, fixed for T17.b and T17.c:
    `PairLight { Detached, Unchanged, Remnants, Bright(Magnitudes) }` and `pair_light_bound`,
    answering `Some(Detached)` or `None` until T17.c.
  - **Tests.**
    - Fast:
      - a wide pair is `Detached` and a close one is not;
      - `Detached` only shrinks with the age and grows with the periastron and narrower mass
        intervals;
      - the eccentricity factors are their suprema on a fine grid of e;
      - a pair whose star may have exploded is `None`;
      - out-of-domain input is `None`, non-finite masses included;
      - the answer is the same bit for bit whichever star comes first, over 10⁴ queries;
      - `assemble`'s errors, and a raised sample raising exactly the cells that hold it;
      - the golden `stellar/pair_light`: the reader's bits on a grid of node edges, and 256
        verdicts;
      - 2,000 generated pairs agree with `can_interact`: no `Detached` pair passes the pre-test;
      - version 21's passed-over collapse keeps the drawn orbit (the pin above).
    - (slow) `the_reach_table_bounds_dense_tracks`:
      - over 10⁵ random pairs, 2 × 10⁵ stars (mass log-uniform over 0.08–150 M☉, [Fe/H] past
        both clamps, η from the normal law and its extremes, a random stripped mark, ages log-
        and linear-uniform to 1.5 × 10¹⁰ years), a fifth of them in a stratum at the old turnoff
        (0.8–2.2 M☉, [Fe/H] −1.2 to −0.1, within 10% of the star's main-sequence end);
      - no radius the engine's pre-test reads (`largest_radii_rsun` of `own_members`) exceeds the
        table, no core is missed, and no sudden death is missed;
      - record the least ratio, which is the margin used.
    - (slow) `no_detached_pair_is_passed_by_the_pre_test`:
      - over 10⁵ star–star pairs of each layer A–E, from the generator's own hierarchies near
        the Sun, each at its record's age (old cells) and at a young age (10⁵–10⁸ years);
      - no `Detached` pair passes `can_interact` at its window's end;
      - record the share of `Detached` per layer and age class, against the pre-test's own.
  - **Bench.** `binary/pair_light_bound` in `benches/binary.rs`: at most 1 µs a call, recorded
    as provisional under load.
  - **Files.**
    - `stellar/binary/{light,reach}.rs` and `tables/binary_reach.rs`;
    - `crates/hyperion-fit/src/tasks/binary_reach.rs`, its manifest and `tables.lock`.
  - **Acceptance.**
    - `cargo nextest run -p hyperion-sim -E 'test(binary::)'`, and
      `cargo nextest run -p hyperion-fit -E 'test(binary_reach)'`;
    - `cargo test -p hyperion-sim --doc` for `largest_radius_bound` and `pair_light_bound`;
    - both slow tests by name;
    - `just fit-check`;
    - the science checker on the reduction over e, the radius margin and the collapse rule.

  _As built (2026-10-07): see Risks, "P11.T17.a as built"._

- **P11.T17.b The pair-light tables** (approved 2026-10-07, about 2–7 CPU-hours, for a fresh
  agent; the run plan is in `.git/rm23-orchestration/handoff/handoff-p11-bounds.md`).
  - **Probe first** (at most 0.5 CPU-hours, scratch, not committed). Over 10⁴ pairs of each of
    layers C, D and E, from realised systems' hierarchies, run `evolve` to 1.5 × 10¹⁰ years. For
    each pair, record:
    - the latest age at which a living star exists;
    - the latest age at which a departing star or a product is alive: a state other than the
      star's own single-star model at that age;
    - which channel holds it: an unchanged star, an eroded donor, a gainer or merger, a stripped
      helium star, a white-dwarf merger product, or a common-envelope survivor.

    The probe fixes the tables' axes and resolution, and the share each channel puts past the
    stars' own lifetimes.

  - **The tables.** `hyperion-fit` tasks `binary_pair_light_c`, `_d` and `_e`, one file a layer
    under 500 kB, each with fit-check and a sim fingerprint.
    - Proposed axes: the primary's initial mass in the layer, the companion's (or q), the
      metallicity at about four cells, and the drawn periastron in log bins from 1 R☉ to past
      T17.a's widest reach at 1.5 × 10¹⁰ years.
    - Per log-age bin, each cell stores the brightest V of any departing star or product, DARK
      where none lives, and the share of its samples that hold one, so that T17.c can tell an
      undersampled or borderline cell.
    - The values are from pairs sampled through `evolve` across the cell, edges included, at
      eccentricities, η, kick and common-envelope draws from the generator's laws and their
      extremes. They are dilated by one cell on each axis and brightened by a margin.
    - Cost at about 10 ms a pair, with the age bins' brightness read on each segment's knots and
      sampled phases: 64–128 pairs a cell, about 6–12 × 10⁵ pairs, so 2–7 CPU-hours.
  - **An open option: a core-inertia column** (the orchestrator, 2026-10-07: not built in
    T17.a).
    - T17.a's `Detached` uses T4.j's coarse reservoir, k′₃ m R̂² for a star that may hold a core.
      T4.j's refined test reads k′₂ M_env R² + k′₃ Mc Rc².
    - A reach-table column of each cell's largest core term would recover part of D's lost
      `Detached` share (26% of D's old pairs against the pre-test's 32%) and C's (77% against
      84%). The tables here cover those pairs anyway.
    - Build it only if T17.c's measured shares show the loss matters.
  - **The run.** A long CPU-only run:
    - a capped scope with `-p CPUQuota=400%` and a timeout of about 3× its expected time;
    - started at a 1-minute load of 16 or less;
    - built through `build-slot`, and run outside the heavy lock (§5);
    - its RSS watched past 10 minutes.
  - **Tests.** The fit validates on held-out pairs per cell. Fast: the readers' shapes.
  - **Acceptance.** `just fit-check`; the probe's figures and the fit's cost are recorded in the
    Risks.

  _As built (2026-10-08): see Risks, "P11.T17.b as built"._

- **P11.T17.c `Unchanged`, `Remnants` and `Bright`, against `evolve`.**
  - **The function** (the order as built, confirmed 2026-10-08, `decision-p11-t17c-bright.md` §1).
    T17.b's cell is read over the window's age bins:
    - first `Remnants`, where neither star's own model nor any departing star or product lives in
      any of them. It is asked before `Detached`, so that a wider window never answers tighter;
    - then `Detached` (T17.a);
    - then `Unchanged`, where no departing star or product lives in any of them;
    - `None` for a bin whose changed value is not DARK and whose cell's own samples hold one to
      three departing stars or products there (count class at most 2, `THIN_DEPARTING_CLASS`): a
      rare channel, poorly sampled, within the margin of `Unchanged`'s boundary. Every cell holds
      72 samples, so none is undersampled;
    - otherwise `Bright(M)`, with M the brightest of the departing stars and products over them. A
      bin whose changed value comes from the cell's neighbours alone is as consistent with
      `Unchanged` as with `Bright`, and reads `Bright`.
  - **The sub-0.1 M☉ `Detached` rule** (R06.T8.g's science check, adopted 2026-10-08; its reading
    confirmed the same day, `decision-p11-t17c-bright.md` §1).
    - T17.a's `Detached` takes each star as its own single-star model. But a member below 0.1 M☉
      is a cooling-fit member that carries mass. In a pair the engine steps, it accretes its
      companion's wind (BSE equation 6): about 10⁻³ M☉. At 0.08–0.1 M☉ that is some 0.15–0.2 mag
      in V (Baraffe et al. 2015 at 5 Gyr, with Pecaut and Mamajek 2013's BC<sub>V</sub>), and
      more just above the hydrogen-burning limit.
    - The engine steps a pair only if it can interact by +H. `run_pair`'s pre-test gate leaves a
      pair that `run_pairs` sends for its remnant alone as one detached segment of its own models.
    - So a pair with a member below 0.1 M☉ is `Detached` only if T17.a's items 1–3 also hold
      `RUN_HORIZON_PAST_WINDOW_YEARS` (2H + L) past the window's end, the latest its +H can lie.
      Such a pair is never stepped, and its member accretes nothing.
    - Otherwise the tables answer. Their walk counts the accretion as a departure. Their cooling
      floor bounds the member's V, since the engine evaluates a cooling member at no more than
      0.1 M☉.
    - The ruling's other branch, the brightening bounded inside the margin, is withdrawn. 0.15–0.2
      mag leaves at most 0.1–0.15 mag of the 0.3 mag margin, unproven.
    - `light.rs`'s "its stars accrete no wind on their own tracks" (module docs, item 3) is
      corrected to say so of stars of at least 0.1 M☉.
    - The slow test takes such pairs too. T17.b's slow test counted these, with those holding a
      changed star at some age in brackets:
      - sampled: C 927 (610), D 429 (392), E 419 (402);
      - realised near the Sun: C 155 (43), D 6 (2), E 0.
  - **T17.b's read-side widenings stand at version 21** (the orchestrator, 2026-10-08): the
    cooling floor below 0.1 M☉, E's 0.7 mag margin and E's ±0.3 dex age smear. They satisfy "a
    violation widens the table", and are stored at the deferred bump batch's refit. A pair is read
    through the floor-applying accessors `living_cmag_for` and `changed_cmag_for`, never the plain
    `living_cmag` and `changed_cmag`.
  - **The held floor** (P11.T17.c's follow-up, 2026-10-08, after R06.T8.g's slow test found a
    star shining where its pair's bound read `Remnants`).
    - A timeline that reaches the engine's cap on segments (`MAX_SEGMENTS`) is left as it stands,
      its last segment stretched to the age asked. A star the binary carries on its main sequence
      there (`Member::MainSequence`, hydrogen or helium) is held at its last mass and fractional
      age for ever. About 3 × 10⁻⁵ of the census's pairs are capped (Risks, "P11.T17.c's
      follow-up"), too few for T17.b's 72 samples a cell to catch.
    - So wherever T17.a's closed form does not call the pair `Detached` at the window's end, every
      bin from the floor's first one reads its living and changed values as no fainter than the
      floor: the brightest hydrogen or helium main-sequence star of at most the pair's total mass,
      from the engine's own models (`sse::main_sequence_structure`, plan 06's photometry), margin
      included. Its first bin is that of the least main-sequence lifetime of such a star.
    - A pair the closed form calls `Detached` at the window's end has not been stepped by then, so
      it reads the tables as they are. Inclusion monotonicity holds (the floor is per bin, and is
      read only past the age where the closed form first fails).
    - It is a read-side widening at version 21, with no refit. It goes when the deferred bump
      batch's engine work removes the cap's causes.
  - **Inclusion monotonicity** (R06.T8.h's ruling, `decision-r06-t8h-warm.md` §5). T8.h's warm
    cache serves a window from an entry over a wider one, and its bit-identical reply rests on
    each verdict only loosening as the window widens: for windows A ⊆ A′, the verdict over A′ is
    no tighter than over A, in the census's order `Remnants` < `Detached` = `Unchanged` <
    `Bright(M)` (looser as M brightens) < `None`. A fast test beside T17.a's `Detached` test holds
    it over random nested windows. T8.n runs T8.h's test again on T17.c's verdicts; a violation
    is fixed at the verdict's source, never in the test.
  - **Tests** (slow, against `evolve`, over ≥ 10⁵ pairs of each layer drawn from realised
    systems, P11.T16's lists at the attempts kept, near the Sun and in the bulge, at random ages
    in the window, on a seed independent of the fit's):
    - no `Detached` pair interacts before the window's end;
    - no `Unchanged` pair holds a departing living star or a living product in the window;
    - no `Remnants` pair holds a living star or product in the window;
    - every star is no brighter than the brighter of its own bound and M.

    Record each case's share per layer, the `None` share, and the margin used. A violation widens
    the table, never the test.

  - **Bench.** At most 1 µs.
  - **Reviews.** The science checker on the margins, the products list and the remnant windows.
  - **Acceptance.**
    - `cargo nextest run -p hyperion-sim -E 'test(binary::)'`;
    - the slow test by name;
    - `just fit-check`;
    - the bench, recorded.

  _As built (2026-10-08): see Risks, "P11.T17.c as built"._

## Verification

- `just ci` green after every task; `just test-slow` green after T12.
- The brainstorm's tests owned here: multiplicity by mass; the all-stars mass function under both
  functions; most double neutron stars at low eccentricity; the low-mode share with companions kept;
  complementarity for the binary classes across the source horizon; budgets; both event
  constructions in any order; state continuous in time.
- Rates at Milky Way parameters, each the brainstorm's figure: novae 30–50 a year, red novae 0.2–0.5
  a year, about 10⁴ X-ray binaries with about 1,300 black-hole transients, 6–12 × 10⁶ accreting
  white dwarfs, about ten neutron-star merger entries, 2–4% of layer D redrawn for Type Ia, about
  one pooled event in six exploding, from a merger rate five to seven times the Type Ia rate.
- Multiplicity: about a quarter of M dwarfs, nearly half of Sun-like stars and most O and B stars
  have companions; Sun-like periods peak within 0.1 dex of 10⁵ days; 69% of all stars below 0.5 M☉
  under the default against the 20 pc census's 68.8% (76.4% under Kroupa, 67% under unscaled
  Chabrier); bound brown dwarfs at a few per hundred stars.
- Benches: `binary_evolve`, `system_full`, `awd_scan_marks` (per host; the target that makes a
  galaxy-wide scan "seconds" is under 300 ns).
- By eye: a cluster's Hertzsprung–Russell diagram shows a binary sequence and blue stragglers; the
  readout of a known cataclysmic variable reads sensibly.

## Generator version

This plan changes generated output in T1.d, T2.c, T2.d, T6, T7, T8, T10 and T15, each with its own
bump and regenerated goldens. T11 moves output too, as built: a paired star's summary is its pair's
state (round 9c, `bin5b`, whose T2.d, T7 and T11 take one bump in the orchestrator's version 16
batch). T4.g and T4.h move output too, as built: T4.g in P14 Phase J's version 20 batch. T4.h
(the early AGB's core radius and remnant at SSE's τ), 9a0950e's protostar and build-age fixes
(landed as ff65e543), T4.i, T4.j and T4.k (rulings p11-channels, p11-supernova-pins and
p11-t4k-faults) took version 21 together, with P14.T47.e and P14.T13.c's Bond albedo, in one bump
(Phase J lane, 2026-10-06; Risks, "The 20 → 21 bump, as built"). Each was committed with its goldens
blessed at 20, and the bump re-blessed them at 21 without moving a value. The batch also staled four
fitted tables, which were refitted at `--since 21` on the same branch and land with it, so that
(seed, 21) names one output:

- plan 06's `stellar_fates_low` and `_mid`, which T4.h left stale by rerun, by a unit in about the
  eighth significant digit (plan 06's Risks), with every golden re-blessed at 21 after them;
- R06's `sky_binary_light_c`, `_d` and `_e`, whose probes run pair evolution, refitted on the new
  fates (R06's Risks, "Generator version 21").

T4.l moves output in a later bump batch, after plan 14's 23 → 24, with its own bump, and T4.m
rides it (ruling p11-c2-swell): version 25 (S1), the first galaxy train after plan 14's 23 → 24
(decision-bump-plan-after-22, 2026-10-14; updated 2026-10-15). T4.n rides it too, after T4.m, and
T4.o after T4.n (decision-observed-class-findings §B.4, 2026-10-21; decision-galaxy-25-train
§11, 2026-10-27). T1.d moves every star once,
because the mean mass per system changes the system count (plan 02 lists it among its known
future bumps). After that no primary
moves: IDs, positions, primary masses, ages, primary draws, death times and kicks are untouched,
except that T7 redraws about 10⁻⁴ of grid systems (as built it removes none). It reserves: body
indices 0–15 for the stellar level, which is
plan 14's slot `0x00`; the domain tags and the event tags 0x0300–0x0306 listed under Provides, with
the rest of 0x0300–0x03FF free for later binary kinds; 64 draw numbers per redraw attempt; the five
`ClassId` values plan 09's registry holds for this plan (2, 3, 5, 6 and 8); `system.substellar`, so
that brown-dwarf companions can be retuned without touching a star; the shapes of `tables::binary`;
`MergedBinaryFate`'s discriminants. Plan 14 can add planets without moving a star.

## Risks and open points

- **Updated for the 2026-09-21 density rulings.** Chabrier's system function is now the default, and
  the all-stars test's target is the 20 pc census's 69% below 0.5 M☉, not the 75.9% that was
  Kroupa's function itself (T1.c, T1.d, T12, Verification). This plan's companions and plan 15's
  scale are fitted together to that figure, the census's primary band shares (66.5, 12.9, 17.8 and
  2.9%) and a local mean mass of 0.55–0.59 M☉ per system. The census counts 0.32–0.38 stellar
  companions per system, about 0.29 per M primary and 0.6 per FGK primary. Close companions are
  probably incomplete there, so a model above it is a finding to weigh, not an automatic failure.
- **Redraw against veto** (Design note 8). The brainstorm's wording for the non-Ia classes ("the
  cells draw conditional on not being in the class") is read as a conditional draw of the binary's
  marks, with the class's observed share leaving through the share matrix. Plan 09 agrees: it carves
  nothing for these classes and its P09.T35 relies on the redraw for Type Ia. The error is of the
  order of a class's share and is stated in the note.
- **Deaths the engine cannot move** (Design note 16). Holding a massive primary's death at plan 06's
  time ignores the few per cent by which stripping or a merger would shift it. The alternative,
  letting the engine move T, would make plan 08's placement class and plan 09's supernova test
  depend on the binary engine, inside placement. A companion that dies within the supernova interval
  is not a catalogue entry, because the brainstorm's test is on "its primary's death"; it explodes
  in place with its shell and is found only by going there. If that proves visible (a second
  supernova class for companions), it is a change to plan 09's `DeathMarks`. P11.T4.n keeps the pin
  where a pair prolongs the primary's main sequence past it, by ending that main sequence at the
  primary's own; such a donor would really end later, and as a white dwarf or in an
  electron-capture supernova, a larger departure than a few per cent ("P11.T4.n as built").
- **The centre's feature-level index** (T8.e). Scratch arithmetic says 13 bits are tight for the
  centre's accreting white dwarfs, and plan 09 has reported it to the brainstorm's owner. Neither
  way out is this plan's to choose. P11.T8.e measured it: the Milky Way fixture's centre fits, but
  a cluster 5% heavier does not, nor do 393 of the first 10³ of plan 02's seeds ("The centre's
  feature-level index, as measured (P11.T8.e)", at the end of this section). Ruled 2026-10-26: the
  centre's index alone is widened to 16 bits, built by P11.T8.e.b ("The centre's feature-level
  index, ruled", at the end of this section).
- **Engine size.** Hurley, Tout and Pols's algorithm is large. T4 is six days as written and may be
  ten. Its subtasks each leave `just ci` green, so it can be paused.
- **Circular dependency with plan 15**, resolved by scratch values in shapes this plan owns (Design
  note 13) and closed by T15. Until then class marks are right in count and rough in distribution.
- **Multiplicity before this plan.** Plans 02, 06 and 08 each carry a stand-in (Design note 1). T1.d
  replaces all three at once and moves every star, as plan 02 foresaw. Plan 02's stand-in counts
  0.30 companions per M dwarf against 0.33 here, so the shift in N is a few per cent.
- **Brown-dwarf companions** (Design note 15) were owned by no plan; plan 13 names this plan for
  them. Their frequency table is from sources outside the brainstorm's list. Brown-dwarf primaries
  stay single, although a tenth to a fifth of free-floating brown dwarfs are binaries (plan 13's
  risk); `MultiplicityContext` is where that would enter.
- **Sources outside the brainstorm's list** (Mardling and Aarseth 2001; Eggleton 1983; Sana et al.
  2012; Grether and Lineweaver 2006; Metchev and Hillenbrand 2009; Milone et al. 2012; the nova
  ignition-mass fit; the recycling closed form) are cited from memory and must be re-checked when
  coded.
- **Feature-level counts** of recycled objects are plan 09's (P09.T9.e); this plan only draws
  conditionally on them.
- **The fast and slow split** (Design note 12) is this plan's, not the brainstorm's. If plan 12's
  scan proves fast enough without it, the two class values can merge before the first release.
- **Re-validated at `9d8e775` for the vertical slice** (round 7, the `doc` lane). Plans 01–05 and 07
  are built, plan 06 in part (T1, T2, T4–T9, T10.a–b, T11, T27), plans 08, 09 and 15 not at all. The
  plan text now follows the code in these places:
  - `coords` is split into files, so the two vectors go in `coords/frames.rs`.
  - `units::GravitationalParameter` is T3.a's, which also takes P14.T2.a's integer-seconds
    reduction, fixed iteration count and 10⁻¹³ residual to e = 0.999 (ruling 33).
  - `RedrawAttempt`, `MAX_REDRAWS` and `DRAWS_PER_ATTEMPT` move to `stellar::multiplicity`, because
    T2.a builds them before `stellar::binary` exists.
  - Plan 06's attempt block is 64 words (`ATTEMPT_WORDS`), not draws, and the stripped mark is a
    `Mark`.
  - The samplers are `Stream` methods, and `PowerLaw::new` and `PiecewiseLinear::new` return
    `Result`s.
  - Chabrier's scale is `Chabrier::PROVISIONAL_HIGH_MASS_SCALE`; there is no `tables::chabrier`.
  - `mean_present_mass`, `stars_below` and `mean_stars_per_system` are free functions of
    `galaxy::fates`, and `Galaxy` holds no fates, so T1.d goes through P06.T30.a's `fates_for`.
  - Plan 07's band is `galaxy::gas::ccm::Band`, and plan 06's `events` take an `EventSeries`.
  - `tables::MANIFEST` does not exist, so a provisional table says so in its header until P15.T2.
  - New tags go at the end of `domain_tags!`, which `tags.golden` pins in order.
  - T13's `OrbitDto` carries the whole element set and μ, and `HierarchyDto` the stars' masses
    (ruling 33).

  Pending re-validation, because what they read is not built:
  - T1.d (plan 08's seam, P06.T30);
  - T2.b's `ForcedMultiple` (plan 09);
  - T4 (P06.T10.c–e, T18, T19);
  - T6–T8 (plans 09 and 15);
  - T10 (plan 08);
  - the server half of T13 (P06.T33–T34).

- **For the orchestrator to rule: how T4 reaches a helium star.** Consumes asks for "a track from a
  helium-star mass". What exists is `sse::helium::HeliumStar::new(m)`, a crate-private phase
  evaluator in a private module, which counts in Myr from the helium zero-age main sequence and
  returns a `PhasePoint`. Plan 11's stripped companions (T4.c, T4.d) need it as a star with a state
  at any age. The options:
  - (a) P06.T10.c–e's `Track` gains a constructor from a helium-star mass, so plan 11 sees only
    `Track`. This is a change to plan 06's Provides, made while `starA` builds `Track`.
  - (b) `sse` re-exports `HeliumStar` `pub(crate)` and plan 11 wraps it in a segment of its own
    timeline. This duplicates the hand-over logic that `Track` will hold.

  Ruled (ruling 34): option (a), plan 06's `Track` gains a constructor from a helium-star mass when
  P11.T4 first needs it, and `HeliumStar` stays crate-private.

- **The vertical slice** (README, "The vertical slice to the `SYSTEM` display (2026-09-23)"). This
  plan's tasks in it are T3.a (with P14.T2.a), T1.a–b (T1.c beside them), T2.a, T2.b, T3.b, T2.c on
  its provisional seams, and the `OrbitDto`, `HierarchyDto` and `body_index` of T13. Everything else
  waits. Until T4–T11 every pair is two single stars on an orbit, and until T1.d the companions the
  budget counts differ from those drawn by a few per cent.
- **Deviations in P11.T1, as built** (T1.a–c, round 7; T1.d not started, it waits on T4.a).
  - **Names against the code.** The mass functions are `galaxy::imf::{MassFunction, Kroupa,
Chabrier}`, whose masses are bare `f64` M☉; "unscaled Chabrier" is `Chabrier::new(1.0)` and
    the default `Chabrier::provisional()` (scale 0.68; plan 15's table does not exist).
    `Composition` is `stellar::Composition`. `rng::PowerLaw` is a density x^−α, so `q^γ` is
    `PowerLaw::new(−γ, …)`. The quadratures use `galaxy::quad::{gl16, gl32_log}`. Plan 08's
    `ClassTable::stripped_share_used`, plan 06's `KickLawParams` and `orbit::Eccentricity` do not
    exist in this tree, so eccentricities are `f64` in [0, 1) for T2.a to wrap.
  - **Added to Provides.** `units::Days` (an edge unit of the time dimension,
    `consts::SECONDS_PER_DAY`); `LOG_PERIOD_MIN`/`MAX` (log-normals truncated to log₁₀ P of −1 to
    11); `PeriodDistribution::sample_in(stream, lo, hi)`, Design note 1's restricted inverse
    transform; `MultiplicityModel::{companion_mass_ratio_cdf, mean_companion_mass_ratio}`, the law
    marginalised over period that T1.d's `StellarFates` method forwards to. Every sampler draws
    one word. `stripped_share` takes a fourth argument, `interacting_periastron: impl
Fn(SolarMasses, f64, &Composition) -> Metres`, as T1.c's text asks and the sketch omitted.
  - **Count distribution.** The geometric ratio is solved so that the mean _after_ the cap at five
    is CF ÷ MF exactly; the plan's 1 − MF ÷ CF loses up to 4.1% of CF (at 11 M☉). Sun-like
    systems still split 56 : 31 : 9 : 4.
  - **Figures the papers do not support, corrected.** Circularisation at 12 d, Raghavan et al.'s
    "about 12 days" (§5.3.4), not 11.6. The M-dwarf σ(log P) is 1.3 (Duchêne and Kraus, Table 1
    and §3.2.3), not 1.95; the mean 3.85 is their a ≈ 5.3 au. Eccentricities are flat on
    [0, e_max] above P_circ: both papers find the distribution flat and Duchêne and Kraus (§5.1.4)
    "inconsistent with the so-called thermal distribution", so the thermal law above 10³ d is
    dropped. "A close component whose weight rises to 0.7" is Sana et al.'s 0.69 companions of
    q ≥ 0.1 per O star inside 10^3.5 d. The solar-type CF of 62% is Duchêne and Kraus's §3.1.2
    (Raghavan et al.'s split gives 58%), and both counts include brown-dwarf companions.
  - **Massive stars' counts are for q ≥ 0.1.** Duchêne and Kraus's B and O frequencies (1.0 and
    1.3) and Sana et al.'s 0.69 count companions down to q ≈ 0.1 only, while Design note 3 draws
    q down to 0.08 M☉ ÷ m₁. The 11 and 30 M☉ anchors therefore hold the counts extended over the
    model's own mass-ratio law (after ruling 41, 1.40 and 1.81 companions per star, O-star period
    weights 0.44 and 0.56), so that counted above q = 0.1, twins included, the model gives the
    surveys' figures exactly. **Ruled (ruling 37, item 1): stands as built.**
  - **Choices the papers left open, and their rulings.**
    - (1) Between anchors the period distribution is the two anchors' mixture, not interpolated
      parameters, so that bimodal and power-law anchors can mix; (2) a very-low-mass anchor,
      log-normal (3.92, 0.5) from a ≈ 4.5 au, and γ = 4.2 there, both Duchêne and Kraus's Table 1;
      (4) the O-star anchor, Sana et al.'s x^−0.55 on log P 0.15–3.5 plus Öpik's law to 10⁴ au
      (7.76), which counted at q ≥ 0.1 gives 0.30 of O stars a companion inside 10 d (their 30%)
      and 0.43 one over two decades of separation (45 ± 5%). **Ruled (ruling 37, item 2): stand as
      built.** The doc comment now says that a mixture of two unimodal anchors is bimodal between
      them.
    - (3) The A-star anchor. **Ruled (ruling 37, item 3): refitted to measurements.** Its visual
      companions are De Rosa et al.'s VAST log-normal (2014, MNRAS 437, 1216, §6.2: peak 387 au
      projected, σ 0.79 dex), deprojected by +0.13 dex (Duquennoy and Mayor 1991, as Raghavan et al.
      do) and truncated inside a projected 30 au, 0.352 per star; its spectroscopic ones are their
      §6.4 weighted frequency, 0.351 per star (Abt 1965; Carquillat and Prieur 2007; Carrier et al.
      2002), with the shape of Moe and Di Stefano's (2017, ApJS 230, 15) companion frequency per
      decade at 2.7 M☉ (their eqs. 20–23) from log P = 0.2 to the 30 au boundary (log P 4.68).
      The weights are 0.499 and 0.501. It reproduces the survey's 35.1%, 21.9 ± 2.6% (30–800 au;
      model 22.0%) and 33.8 ± 2.6% (30–10⁴ au; model 33.8%). The 1–10 au share becomes 0.19 per
      star at the anchor's companion frequency of 1 (0.14 in the survey's own count, whose total
      is 0.70), against the old 0.06. The 10–15% is sourced: it is Duchêne and Kraus's §5.1.2
      ("the frequency of companions in the 1–10 AU range (10–15%) does not vary significantly
      with stellar mass for M ≤ 1.5 M☉", and among intermediate-mass stars "in reasonable
      agreement"), a figure for primaries up to 1.5 M☉ that the model does not use as a target.
    - (5) and (6), the mass-ratio law and its twins. **Ruled (ruling 37, item 5; ruling 41,
      amending item 4): one source for the law and its excess.** From 0.8 M☉ up, the lower edge
      of Moe and Di Stefano's solar-type interval, the model takes their whole mass-ratio set,
      re-checked against the paper: the broken power law, γ_smallq on q = 0.1–0.3 (eqs. 13–15)
      and γ_largeq on 0.3–1 (eqs. 9–11), each by period and interpolated linearly in M₁ across
      1.2–3.5 and 3.5–6 M☉, and their excess twin fraction on q = 0.95–1 (eqs. 5–7: 0.30 −
      0.15 log₁₀ M₁ below log P = 1, falling linearly to zero at log P = 8 − M₁, 1.5 above
      6.5 M☉), counted among companions of q > 0.3 and weighed into the mixture as
      `F S ÷ (1 − F + F S)`. Below 0.8 M☉ Duchêne and Kraus's single slope stands (4.2, 0.4, 0.3
      at 0.09, 0.25, 1 M☉) with no excess. The close/wide split at log P = 3.5 now shapes only the
      O stars' period anchor. Raghavan et al.'s like-mass check is back at 2σ and passes: 11.4%
      of Sun-like pairs are like-mass, against 10.9 ± 2.1%; 1.8% of binaries under 10⁴ d are
      q ≥ 0.98 twins inside 43 d (Duchêne and Kraus §5.3: 2–3%). **For the orchestrator to
      rule:** their laws are measured down to q = 0.1, and below it the model continues with
      `max(γ_smallq, 0)`, flat where their small-q slope is negative. Extending the negative
      slopes themselves, as ruling 37 item 1 reads for Duchêne and Kraus's gentler ones, would
      put 77% of an O star's wide companions under q = 0.1 and, with the surveyed counts above
      0.1 held, 3.5 companions per O star, most multiples at the cap of five; Duchêne and Kraus
      (§5.1.3, §5.4) find a deficit of extreme mass ratios, not an excess.
    - (7) The eccentricity envelope. **Ruled (ruling 37, item 6): Moe and Di Stefano's, as they
      give it.** Their eq. 3, re-checked: `e_max = 1 − (P ÷ 2 d)^(−2/3)` for P > 2 d, which keeps
      the Roche-lobe fill factors under about 70% at periastron; P₀ = 2 d
      (`ECCENTRICITY_ENVELOPE_PERIOD`, public). Orbits under 12 d stay circular. At 12 d the
      envelope already allows 0.70, and e > 0.6 is open from 7.9 d (so from 12 d), where the
      lane's scaling had barred it below 47 d. `stripped_share`'s eccentricity integral follows:
      the periastron floor of an orbit above 12 d is now the separation of a 2-day orbit.
  - **Measured for T1.d** (after rulings 37 and 41). All stars below 0.5 M☉: 0.7702 under Kroupa,
    0.6810 under Chabrier as published, 0.7177 under the default (census 0.69). **A finding for
    the orchestrator:** the first two now fall just outside the plan's T1.c brackets,
    0.764 ± 0.005 and 0.67 ± 0.01, which are the brainstorm's figures for plan 02's provisional
    companions; Moe and Di Stefano's solar-type law puts more companions at low q. The two still
    bracket the census, which is what the figures are for, and the test asserts that and prints
    the values. Stars per system 1.398, 1.450 and 1.427, inside T1.d's 1.33–1.45. Companions'
    initial mass per system 0.207, 0.296 and 0.238 M☉, against plan 02's stand-in's 0.250, 0.368
    and 0.288, so T1.d's mean present mass will fall by up to 0.05 M☉ at the default.
    `stripped_share` under the 10 au stand-in is 0.28 at 8 M☉, 0.36 at 20, 0.40 at 30 and 0.37
    at 150, against plan 06's provisional 0.25.
- **Deviations in P11.T3.a, as built** (round 7, with plan 14's P14.T2 in the same module). Plan
  01's code differs from the sketch in three places, and the code was followed. `UniverseTime` is
  `i64` seconds plus `u32` nanoseconds, and the phase reduction uses both. `units` had no
  gravitational parameter, so `units::GravitationalParameter` (m³ s⁻²) was added here, with
  `from_solar_masses`, `from_jupiter_masses`, `from_earth_masses` and `from_kilograms`.
  `coords` is split, so `SystemVector` and `SystemVelocity` are in `coords/frames.rs`, with
  `SystemPosition::translated` and `displacement_to` beside them, which P11.T3.b's barycentre
  placement needs. The module is `orbit/{mod, kepler, orientation, phase, peters, roche}.rs`, plus
  plan 14's `open.rs` and `state.rs`. Its changes to the sketch:
  - The three angles are one type, `Orientation::new(i, Ω, ω)`. It returns `Result`, requires i in
    [0, π], reduces Ω and ω into [0, 2π), and precomputes the perifocal basis.
  - `KeplerElements` has no all-fields constructor. It is built by
    `from_period(P, μ, e, orientation, M₀)`, the form for T2's companions, which are drawn by
    period, or by plan 14's `from_semi_major_axis(a, μ, e, orientation, M₀)`. Both return
    `Result<_, BuildOrbitError>` and reduce M₀ into [0, 2π).
  - `KeplerElements` stores μ as well as a and P, because ruling 33 puts μ on the wire. Each
    constructor derives one of a and P from the other.
  - `mean_anomaly_at(t)` is public, since plan 14's D11 reads a planet's phase at a death time.
  - `solve_kepler` returns E in [−π, π] for any M. It uses the cubic starter of Mikkola (1987,
    Celestial Mechanics 40, page 329), then exactly `KEPLER_HALLEY_ITERATIONS` = 2 Halley
    iterations, never stopping on a tolerance. It evaluates f as (1 − e)E + e(E − sin E), with
    E − sin E from the Stumpff series, so that E keeps its relative precision near periapsis at
    high e.
  - The measured worst residual is 8.9 × 10⁻¹⁶ rad for e ≤ 0.999 and 1.3 × 10⁻¹⁵ rad up to
    0.999 999, over 10⁵ grid values and 2 × 10⁷ random ones, and E is within two units in its
    last place of the converged root. The test asks for P14.T2.a's 10⁻¹³ up to 0.999, which
    covers this task's 10⁻¹² up to 0.99.
  - The mean anomaly is reduced exactly modulo the period from the clock's integer seconds, by the
    truncated remainder `math::fmod`, a wrapper of the pinned `libm` added to plan 01's `math`.
    The fraction of a period is centred in [−½, ½), so a phase keeps its relative precision on
    both sides of a whole period, and an anomaly already in [−π, π] is never lifted through 2π.
    The first build did lift it, and a near-parabolic orbit a century before periapsis came out
    7.7 km off.
  - `peters_merger_time(m₁, m₂, a, e) -> Years` computes Peters's eq. 5.14 as Tc × F(e). F comes
    from fixed Gauss–Legendre panels in t = e ÷ √(1 − e²). It agrees with a direct Runge–Kutta
    integration of da/dt and de/dt to 10⁻⁹ (the test's bound; about 10⁻¹⁴ measured), and it is
    within 3% of Mandel's (2021) fit for e up to 0.999 99. It approaches Peters's asymptote
    (768/425)(1 − e²)^(7/2) only slowly: the gap is about 2.06 √(1 − e).
  - `peters_merger_time`, `peters_separation_for` and `roche_lobe_radius` panic, with the panic
    documented, on masses, axes, times or mass ratios that are not finite and positive. A caller
    that passes one has a bug.
  - Eggleton's formula agrees with Paczyński's (1971) to within 3% for q from 0.05 to 0.8. Its
    use at periapsis (Design note 7) is the usual approximation for an eccentric binary, and the
    doc comment says it is an extrapolation.
  - The brainstorm's 80–100 s for two white dwarfs a thousand years before merging holds for
    pairs of 0.6–0.9 M☉ each, whose totals are near or above the Chandrasekhar mass: 83 s at
    0.8 + 0.6 and 98 s at 0.9 + 0.9. A 0.6 + 0.6 M☉ pair gives 76 s.
  - `orbit/functions.golden` pins by bits Peters's time over all its panel counts, its inverse
    and the Roche lobe, beside plan 14's fixture `orbit/states.golden`. Both are new at 11.
- **Deviations in P11.T2.a–b and T3.b, as built** (round 7, the `hier` lane; T2.c and T2.d not
  started). The code is `stellar/multiplicity/{hierarchy,stability,positions}.rs`, with
  `PeriodDistribution::quantile_in` and `share_in` added to `dist.rs` (`sample_in` now calls
  `quantile_in`, bit for bit), four tags in `rng/tags.rs`, and the new golden
  `stellar/hierarchies` (six IDs, blessed at 11). Nothing generated calls `draw_hierarchy`, so no
  existing golden moves.
  - **Where a companion goes.** Companions are added one at a time, each to a node of the
    hierarchy's outer spine: the whole system (a new outermost orbit) or the outer member at any
    level down to its last star (a new orbit inside it). Strictly inside out, as Design note 4
    has it, no outer member could hold a subsystem, and Tokovinin (2014, AJ 147, 87) finds those
    "almost as frequent as in the primary components", with 2 + 2 quadruples at 4%. Only the new
    orbit is ever redrawn, which is what "the outer orbit only" protects, but it may be the inner
    orbit of an existing pair. Joining only the spine puts each new star last in depth-first
    order, so companion k is body k when its orbit is drawn and Design note 5's keys need no
    renumbering. Every shape is reachable in some order of drawing.
  - **The node is drawn with the period, on `binary.orbit`, not on `system.hierarchy`.** A node
    picked once per companion and kept through its redraws dropped 2.2% of companions: a node with
    no real room fails all seventeen tries. Instead each try's first `binary.orbit` word picks the
    node, by integer thresholds on the weights of the nodes' period windows, and the period, by
    inverse transform of the mark's residual inside the node's window. The windows come from the
    criterion's necessary conditions (its smallest axis ratio 2.8 × 0.7 = 1.96, the enclosing
    orbit's known eccentricity, the tidal cut). That is rejection sampling of (node, orbit), so
    it is exact: a companion joins a node in proportion to the chance that an orbit drawn for it
    passes the test. `system.hierarchy` is not opened and is not registered, so four tags were
    added and `tags.golden` gained four lines, not five; the name stays reserved in the heading.
    **For the orchestrator to rule.**
  - **The laws a companion is drawn from.** Its period and mass-ratio laws are the model's at the
    mass of the first star of the node it joins (the system's primary for the whole system), and
    its mass is that star's times q. Moe and Di Stefano (2017, §2 and §5), whose law it is, define
    a tertiary's q "with respect to the … primary" and not "M_B ÷ (M_Aa + M_Ab)"; Tokovinin (2014,
    §4.3) draws inner and outer periods "from the same log-normal distribution". The plan's "mass
    ratio against the mass of the node inside" would let a tertiary outweigh the primary. No star
    outweighs the primary, by construction.
  - **Semi-major axes follow the final masses.** A pair's period, eccentricity, orientation and
    phase are drawn when it forms; its `KeplerElements` are built `from_period` with the pair's
    μ, the total initial mass of its members as the hierarchy finally stands, so a later companion
    that joins a member widens the pair's orbit at the same period. Every test is therefore run on
    the whole hierarchy after each try.
  - **Mardling and Aarseth, re-checked** against the paper (2001, MNRAS 321, 398, §4.1 eq. 90 and
    §4.2): `R_p,out ÷ a_in > 2.8 [(1 + q_out)(1 + e_out) ÷ (1 − e_out)^½]^⅖`, `q_out = m₃ ÷ (m₁ +
m₂)`, C = 2.8 "determined empirically", "holds for q_out ≤ 5"; their reduction factor `f = 1 −
0.3 i ÷ 180°` on the right for inclined and retrograde orbits; a 3 + 1 tests its inner
    triple's outer orbit as the inner binary; a 2 + 2 takes the member of larger semi-major axis
    as the binary and the other as the third body, with `f₁ = 1 + 0.1 min(a ÷ a₂, a₂ ÷ a)`. It is
    applied beyond q_out = 5 too (a light pair about a heavy star), where it grows as q^⅖ against
    the Hill radius's q^⅓, so it errs towards stability.
  - **The tidal cut** is plan 02's radius at the record's epoch position and at the sum of the
    stars' initial masses, the mass the orbits are bound to, not the primary's alone as the frame
    rule reads it; half of it is at most 0.91 of the frame rule's radius, so every star lies in
    its system's frame.
  - **`ForcedMultiple { max_separation }` bounds every semi-major axis**, since a hard–soft
    boundary is a binding energy. A forced multiple whose every companion is dropped comes out
    single (none of 5,000 measured with 1,000 au); P11.T8.f may redraw it at its next attempt.
    **For the orchestrator to rule** whether it should.
  - **Design note 1 is built into `draw_hierarchy`**, so that P11.T2.c calls it unchanged:
    `draw_hierarchy(galaxy, record, MultiplicityContext::Free, RedrawAttempt::FIRST)`. For a
    primary of 8 M☉ or more (`STRIPPED_MARK_MIN_MASS`; since ruling 93.3,
    `stripped_mark_min_mass(&Composition)`, m_cc(Z) − 1 M☉) the mark `StarDraws::for_star(..)
.stripped()`, attempt 0 until plan 08's `mark_attempt`, is read against
    `PROVISIONAL_STRIPPED_SHARE` = 0.25. A set mark makes the system multiple with the primary's
    own orbit's periastron under `PROVISIONAL_INTERACTING_PERIASTRON` = 10 au; an unset one makes
    it multiple with probability (MF − s) ÷ (1 − s) and that periastron at least 10 au. The seams
    are therefore in `stellar::multiplicity`, not `stellar/system.rs` as T2.c says. **For the
    orchestrator to rule.** The primary's initial mass is the record's `primary_initial_mass()`
    (placement's `system.primary_mass`); plan 06's `StarDraws` hold no mass.
  - **Smaller choices.** An orbit with e ≥ 0.9999 is redrawn, since ruling 39 carries such
    orbits as open ones. A dropped companion drops every later one, so body indices have no gap.
    Mark picks on `system.multiplicity`: word 64n decides multiple, word 64n + 1 the count from
    the model's PMF given a multiple, which `ForcedMultiple` reads alone. The node-and-period
    mark's residual counts a window wider than 2⁵² marks in pairs, as `Stream::uniform_open`
    counts 52 bits, so that the share inside the window stays strictly below 1.
  - **Measured.** Companions dropped after sixteen redraws: 0 of 4,239 over the mass function at
    the Sun-like point, 0 of 4,266 in the inner disc at 6,000 ly, 10 of 10,305 (0.10%) for
    primaries log-uniform on 0.08–150 M☉, 9 of 6,333 (0.14%) of them above 8 M☉, against the
    plan's 1%; under `ForcedMultiple` inside 1,000 au, 13 of 6,526. Multiple share and companions
    asked for match the model within 3.29σ at 0.3, 1 and 3 M☉ (0.4405 against 0.44 at 1 M☉).
    Stripped marks: 982 of 4,000 massive primaries (0.2455). The barycentre of 10⁴ hierarchies at
    ±H and the epoch: worst 0.95 m, measured with exact products, with stars up to 2.0 × 10¹⁶ m
    out. The spacing of an `f64` there is 4 m, so the plan's 1 m is met because the heavy stars
    sit near the origin, not guaranteed. The test also asserts the bound that holds at any
    separation, one `f64` epsilon (2.2 × 10⁻¹⁶) of the farthest star's distance. **For the
    orchestrator:** whether the plan's figure should read so. **A finding against Tokovinin (2014, Table 3):** Sun-like triples put their inner
    pair about the primary 1,316 times and in the outer member 1,379 times (his corrected
    simulation 282 : 152), and 2 + 2 are 41% of quadruples (his 74%). He reproduces those only by
    correlating the subsystems of the two components (his ε₊ and ε₋), which independent draws do
    not do.
- **Deviations in T13's slice, as built (round 7, `wire`).** In a new private module `orbit.rs` of
  `hyperion-protocol`, its types re-exported at the crate root, built with P06.T33.
  - `OrbitDto` is `period_s`, `semi_major_axis_m`, `eccentricity`, `inclination_rad`,
    `ascending_node_rad`, `argument_of_periapsis_rad`, `mean_anomaly_at_epoch_rad` and `mu_m3_s2`,
    named after `KeplerElements`'s accessors and matching the client's `KeplerOrbit` (P14.T39). Its
    eccentricity is documented below 0.9999, since ruling 39 carries bound orbits from there up in
    open form; the client's solver stops at the same bound.
  - `HierarchyDto { nodes }` lists `HierarchyNodeDto`s depth first, as `SystemHierarchy::nodes`
    does, tagged by `type`: `star { body_index, mass_msun }` and `pair { inner, outer, orbit }`,
    the children as indices into the list. `mass_msun` is the mass the server places the star by,
    its initial mass, as `star_positions_at` uses. A client sums a member's stars, where the server
    reads `node_mass`, which can differ in the last bit; that is drawing only (plan 14, D18).
  - A system not yet formed has no nodes, as it has no stars.
  - `body_index` and `SystemSummaryDto.hierarchy` are required fields, since they land with the
    `system_summary` kind itself; `binary_class` and `star_count` wait for the rest of T13.
- **Two constructors for plan 14's synthetic hosts (`context`, round 7, P14.T1.d).**
  `stellar/multiplicity/hierarchy.rs` gains the crate-private `SystemHierarchy::single` (an ID, a
  mass and a slot kind) and `SystemHierarchy::binary` (an ID, two masses, the companion's kind, a
  and e), next to the test-only `hand_built`, so that `planetary::context`'s builder can make a
  star or a binary under a chosen ID. Nodes, stars and node masses are laid out as the draw lays
  out a single star and a binary, and the orbit lies in the reference plane at periapsis at the
  epoch. A pair with no third body passes Mardling and Aarseth whatever its orbit. The builder
  checks the draw's other conditions before calling `binary`: the companion no heavier than the
  primary, a period of 0.1–10¹¹ days, an eccentricity inside the envelope at that period (circular
  below 12 days) and under 0.9999, and the apocentre inside `TIDAL_CUT_SHARE` of its sphere of
  influence. So `SystemHierarchy` stays stable by construction outside tests. It departs from the
  draw in one place: a companion under `MIN_COMPANION_MASS` is a `SlotKind::BrownDwarf` slot,
  which the draw makes only from P11.T2.d. Nothing drawn changes.
- **Deviations in P11.T2.c, as built** (round 7, the `srvstars` lane, with P06.T34). The code is
  `stellar/system.rs`; `multiplicity/{mod,hierarchy}.rs` gain only doc lines and a crate-private
  `SystemHierarchy::heap_bytes`, and `sse/track.rs` a crate-private `Track::heap_bytes`.
  - _Built._ `SystemStars::{generate, generate_in, hierarchy, star_count, heap_bytes}`. `generate`
    is `generate_in(.., MultiplicityContext::Free)`. The hierarchy is
    `draw_hierarchy(galaxy, record, ctx, GRID_ATTEMPT)`, and each companion is
    `StarModel::new(slot.initial_mass(), composition, StarDraws::for_attempt(seed, slot.body(), 0),
record.age_at_epoch())`. The primary is built as plan 06 built it, through a named private seam
    `primary_draws` (`for_star`, attempt 0, until P08.T12.c's `mark_attempt`). `GRID_ATTEMPT`
    (`RedrawAttempt::FIRST`) is the second named seam, for T6–T8's redraws. The stripped share and
    the interacting range stay where T2.a–b put them, in `stellar::multiplicity` (ruling 51.2).
  - _Summaries._ `StarSummary` gains `body()`. `SystemSummary` gains `hierarchy()`, an
    `Option<&SystemHierarchy>` that is `None` before birth. The Provides' `HierarchySummary` is
    therefore the drawn hierarchy until T4 gives a pair a state at each time. **For the
    orchestrator to rule** whether T4 adds a type of its own or evolves this one. `StellarBrief`
    gains `star_count()`, and the rest of the brief stays the primary's. `binary_class` waits for
    T5, and `binary_state_at`, `system_mass_at` and `recoil` wait for T4.
  - **The version stays 11** (the orchestrator's brief), although the task asks for a bump. Nothing
    generated that anything reads changes: range rows carry no brief, and `system_summary` is first
    answered in the same change. Only `stellar/summaries` moved. It is rewritten so that the
    primaries come first exactly as before, followed by a new part for the companions of the 6 of
    its 12 systems that are multiple. `golden_diff.py`: "Extended only (1): new values pinned, every
    existing value unchanged … 399 new".
  - _Tests._ `companions_move_no_primary` covers the 12 pinned IDs. Each primary equals plan 06's
    `StarModel` built from the record alone, and its summaries match `ForcedSingle`'s bit for bit.
    `every_companion_is_its_slots_star_with_the_systems_composition_and_age` checks each companion.
    The property test of life and death now holds every star, companions included. The multiple
    share is checked against Σ `multiple_fraction` of the sampled primaries within 3.29σ, on 400
    systems (fast) and 10⁴ (slow), sampled five layers in turn rather than by the mass function.
    Measured: 5,118 multiple of 10,000 against 5,102.0 (z = 0.33), and 203 of 400 against 204.5.
    Over the 10⁴, systems of one to six stars number 4,882 : 2,569 : 1,206 : 647 : 328 : 368. The
    model's PMF sums are 4,898 : 2,629 : 1,180 : 587 : 311 : 395, and the difference is the dropped
    companions. Layer E (8–150 M☉) has 8% sextuples (227 of 2,805). That follows from the capped geometric
    count with a mean near 2.2 for O stars, a property of the model, not of this wiring.
    _Superseded (noted round 9b, `ui13`):_ since rulings 74 and 81 a primary has at most three
    companions (`MAX_COMPANIONS = 3`), so no system has more than four stars. The counts above
    predate that cap. `stellar_system.rs`'s `star_counts_run_from_one_to_four_even_in_layer_e`
    pins the range, and `StellarBriefDto.star_count`'s doc (1 to 4) cites the cap.
  - _A pinned triple_ (superseded: since rulings 74 and 81 `…0009` draws as a binary, and the
    server's test pins `0x4200_2cb2_0000_000d`, three main-sequence dwarfs; the paragraph below
    is the answer as it was), `42002cb200000009` of seed `0x4d2` at the epoch, answered as follows. An
    F3 IV subgiant of 1.681 M☉ (11.3 L☉, 6,743 K) and a K7.5 V star of 0.628 M☉ orbit each other in
    3.96 d (a = 0.0648 au, e = 0, circularised). An F8.5 V star of 1.149 M☉ orbits that pair in
    274.6 d (a = 1.250 au, e = 0.525). The system is 1.516 Gyr old with [Fe/H] −0.014, and its
    cached `SystemStars` is charged 16.2 KB. Until T4 the inner pair is two single stars on an
    orbit (ruling 33).
- **Validated as built (round 8, `val11`: T1.a–c, T2.a–c, T3.a–b, T13's slice, P06.T33–T34).** An
  independent sample of 140,000 hierarchies (seven mass bins at the Sun-like point) and independent
  solutions for the orbits. Nothing generated moved; four tests were added where a constant could
  change unnoticed, and the server's summary test now holds the wire to the sim bit for bit.
  - _Stability._ No pair of 162,000 fails Mardling and Aarseth's eq. 90 written out afresh, and no
    apocentre leaves the half tidal radius; the smallest margin is 1.000 005. The criterion is
    applied beyond its stated q_out ≤ 5 for 0.4% of Sun-like pairs and 10% of O-star pairs.
  - _Orbits._ Against 70-digit decimal solutions, bound states agree to 1.1 × 10⁻¹⁴ (e = 0.9998,
    10⁹ periods out) and open ones to 6 × 10⁻¹⁶ (e from 1 − 10⁻⁷ through the parabola to 3); the
    mean anomaly 10⁹ periods out is within one unit in the last place of the exact rational.
    Eggleton's lobe is within 0.81% of lobes integrated from the equipotential (worst at q = 0.05).
    `tests/orbit_reference.rs` and the Roche test pin these.
  - **For the orchestrator to rule (each moves output):** (1) the massive stars' fractions are
    Duchêne and Kraus's lower limits; counted as Moe and Di Stefano (2017, Table 13) count, their
    single fraction is 0.53 at 9–16 M☉ and 0.44 above 16 against 0.16 and 0.06, and their
    companion frequency 0.59 and 0.70 against 1.6 and 2.1 (Offner et al. 2023, Table 1: MF 93% and
    96%). (2) Sextuples are 8–9% of systems above 8 M☉ because the count is geometric capped at
    five; Moe and Di Stefano's own model stops at quadruples. (3) Tokovinin's (2014) correlated
    subsystems: Sun-like triples split 1,005 : 943 against 282 : 152, and 42% of quadruples are
    2 + 2 against 74%. (4) Eccentricities are flat on [0, e_max] (mean e ÷ e_max 0.46–0.50) against
    Moe and Di Stefano's e^η with η ≈ 0.4 for solar-type and 0.8 for early-type pairs (their eqs.
    17–18). (5) The provisional stripped share, 0.25, removes a third of O stars' close
    companions (0.22 per star inside 10^3.7 d against 0.33 without the mark), until T1.d.
- **Ruling 74 as built (round 8, `mult3`; moves output, version still 11, for the batch of 12).**
  Every decision draws the words it drew before: the weights and laws change, the draws do not.
  - _Massive anchors._ `FRACTION_ANCHORS` keeps Duchêne and Kraus below 2 M☉ and takes Moe and Di
    Stefano's (2017) Table 13 at 3.5, 7, 12 and 28 M☉ (their §9.1 masses): f_mult;q>0.1 0.84, 1.3,
    1.6, 2.1 and F_n=0 0.41, 0.24, 0.16, 0.06. Each is extended over the model's own laws by the
    share s they would count (q > 0.1, log P < 8: 0.785, 0.698, 0.703, 0.718), MF and CF solved so
    that, thinned by s, the counts are Table 13's: MF 0.688, 0.874, 0.919, 0.961 and CF 1.070,
    1.861, 2.275, 2.884. At 28 M☉ the cap binds: every multiple has three companions, the single
    fraction is met and the counted frequency is 2.07. The 2.7, 11 and 30 M☉ anchors and the B
    star's surveyed share are gone; the O-star period anchor keeps its shape.
  - _Cap._ `MAX_COMPANIONS` is 3, so the count PMF has four entries and a hierarchy at most four
    stars and seven nodes. Sun-like systems split 56 : 30.3 : 9.4 : 4.3 (Raghavan 56 : 33 : 8 : 3,
    all within 2σ; Tokovinin's 4.3% quadruples).
  - _Tokovinin's correlation._ A new orbit inside a secondary component weighs 0.275 when the
    primary component is a star and 20 when it is a pair. The first gives Sun-like triples 1.86 :
    1 (1,294 : 696). **For the orchestrator to rule:** the 2 + 2 share cannot reach 74%, because
    companions join the outer spine only, so a 2 + 2 forms only from an L11 triple, 65% of them.
    The second weight takes the share to that reach (65.1%; 1.2 gives 59%, 1,000 gives 66%).
    Reaching 74% needs a third, count-aware weight on the second companion.
  - _Eccentricities._ `p(e) ∝ e^η` under the envelope, η from eqs. 17–18, interpolated linearly
    across 3–7 M☉, held beyond log P = 6 (late) and 5 (early) and at 12 d below it, eq. 17 below
    0.8 M☉. `eccentricity_distribution(m1, period)` takes the primary mass: a change to the
    Provides sketch. `stripped_share`'s eccentricity integral follows.
  - _Measured (`val11`'s sampler, 20,000 per bin)._ Mardling and Aarseth hold for every pair, and
    no apocentre leaves the cut. Dropped companions are at most 0.19% (O stars). No quintuples or
    sextuples. **A finding for the orchestrator:** counted as Moe and Di Stefano count, directly
    about the primary, the massive stars' frequencies are 0.68, 0.81, 0.85 and 0.98 against 0.84,
    1.3, 1.6 and 2.1. The fit assumes every companion orbits the primary directly, but the draw
    puts about half of a massive star's companions in subsystems of its companions (L12 in 75% of
    O systems), where the stability windows leave the most room. Closing it needs the placement,
    not the anchors. Mean e ÷ e_max is 0.55–0.60, against (1 + η) ÷ (2 + η), because stability
    rejects eccentric outer orbits.
  - _Consequences._ Chabrier's function as published gives 1.463 stars per system, just above
    T1.d's 1.33–1.45; the default gives 1.436 and Kroupa 1.406. At plan 15's fitted Chabrier
    scale 0.92 (ruling 138) the default's spine construction gives 1.457, also just above the
    bracket; `quadrature.rs` prints it and asserts only Kroupa's, and T1.d's bracket holds on the
    drawn companions, 1.437 (ruling 140.8). The barycentre test's 1 m is
    exceeded at the positions' resolution (1.48 m with a star 1.5 × 10¹⁶ m out). The P11.T13
    triple is now `0x4200_2cb2_0000_000d`, because `…0009` draws as a binary.
- **Ruling 79's placement weight was built and taken out again (ruling 81.1).** A factor
  `(1.5 M☉ ÷ m₀)^k` on subsystem weights moved O stars' counted frequency only from 0.98 to 1.03
  at k = 0.5, and to 1.18 with subsystems barred, while dropping 16% of companions: the spine
  construction left too few companions near log P = 3 and piled them up at 7.
- **Ruling 81 as built (round 8, `mult3`; moves output, version still 11, for the batch of 12).**
  From 3 M☉ up, and for a share of 1.5–3 M☉ primaries rising linearly in ln M₁ (one mark, word
  64n + 2 of `system.multiplicity`), a system's direct companions are drawn as Moe and Di Stefano
  count them (`stellar/multiplicity/direct.rs`).
  - _Count._ n = 0–3 from Table 13's F_n=0 and f_mult at 1, 3.5, 7, 12 and 28 M☉, interpolated in
    ln M₁: F_n=0 for none, and a capped geometric of mean f_mult ÷ (1 − F_n=0) for a multiple.
    The unset stripped mark still gives the multiple decision (MF − s) ÷ (1 − s).
  - _Each companion._ Its period is drawn from their `f_logP;q>0.1` (eqs. 20–23, converted from
    q > 0.3 by their mass-ratio law) on log P = 0.2–8, times a fitted correction, and its mass
    ratio from their laws on q = 0.1–1 (eqs. 5–7, 9–15), with eccentricity e^η. The flat
    extension below q = 0.1 does not apply to direct companions.
  - _Rejection (as amended)._ Slot by slot, the newest companion is inserted by period and the
    whole hierarchy must pass the whole test. A failure redraws that companion alone, up to 42
    tries: 21 on its slot's key and 21 on slot + 8, since an attempt's block holds 21 tries of
    three words. Tries rejected: 29%, 50%, 59% and 64% at 3.5, 7, 12 and 28 M☉. Direct
    companions dropped: 0.04%, 0.20%, 0.31% and 0.49%. Seventeen tries dropped 1.8% at 28 M☉.
  - _Blend._ Ruling 81.2's "M₁ ≥ 2 M☉" is read through 81.5's blend: at 2 M☉ 41% of systems use
    the direct construction.
  - _Correction._ The fit targets the bin shares of Moe and Di Stefano's own eqs. 20–23 law,
    normalised, not the research's per-decade figures directly; the absolute frequencies follow
    from the count law. `PERIOD_CORRECTION`, 4 masses × 8 decade bins, is solved by the ignored test
    `fit_the_direct_period_correction` (c ← c × target ÷ measured, twelve iterations, every bin
    within 0.2%). It absorbs the provisional stripped mark's set branch above 8 M☉, and is to be
    refitted when P11.T1.d replaces the seam.
  - _Subsystems._ Each direct companion is offered one at its own mass's rate (Table 13 from
    2 M☉, Duchêne and Kraus below) times Tokovinin's ε₋ = 0.5 (innermost) or ε₊ = 1.2. One draw
    from its own laws, kept only if the whole hierarchy passes: Tokovinin's dynamical truncation,
    not a dropped companion. Subsystems never count, and they are only offered while the system
    holds fewer than four stars. This rests on solar-type evidence; the subsystem rate of O and B
    stars is unconstrained.
  - _The cap (ruling 81 as amended): four stars in total, a game-side departure._ An O system
    with three direct companions (about 38%) holds no subsystem, one with two may take one.
    Ruling 81 says one with one may take two; this build offers each direct companion at most one
    subsystem, so it takes at most one. Real sextuples exist (ν Sco, AR Cas; Offner et al. 2023
    §2.1), and the cap is revisited if subsystem statistics are ever measured.
  - _Draw order and numbering (Design note 5)._ Draws are keyed by draw slot (direct 1–3, their
    overflow tries 9–11, subsystems 4–6), and body indices are given after sorting, depth first.
    Slot keys are distinct by construction and never body 0. `system.multiplicity` reads word
    64n + 2 for the blend and words 64n + 4 to 64n + 6 for the subsystem decisions of slots 1–3;
    word 64n + 3 is unused, and `system.hierarchy` is still not read. A subsystem's one try uses
    words 0–2 of slot 3 + k's block. A companion's own star draws (`StarDraws::for_attempt`) are
    keyed by its body index after sorting, not its draw slot: deterministic, but two companions
    can swap star draws if one's period changes.
    So above the blend "companion k is body k when its orbit is drawn" no longer holds, and
    `SystemHierarchy::pair_key` is a distinct body of each pair, not its stream key.
  - _Measured (ruling 81.8; `direct_companions_meet_table_13_counted_as_moe_and_di_stefano_count`,
    10⁴ systems at each of 3.5, 7, 12 and 28 M☉)._ F0 / F1 / F≥2 / f_mult: 0.412/0.403/0.184/0.830,
    0.243/0.399/0.358/1.284, 0.161/0.366/0.472/1.577, 0.059/0.272/0.668/2.079. Per decade at log P
    = 1, 3, 5, 7: 0.080/0.113/0.128/0.101, 0.132/0.198/0.199/0.121, 0.190/0.243/0.230/0.136,
    0.293/0.321/0.292/0.171. Close frequency 0.336, 0.579, 0.754 and 1.039. All are within 2σ of
    Table 13 and most within 1σ. Direct companions dropped: 0.07%, 0.22%, 0.32%, 0.46%. **Compact
    triples are 25% of O stars, against the ruling's 10–20% check**, and 3–13% below: a finding.
    Sun-like targets are unchanged, and the 1 M☉ cross-check passes against Table 13, but F1 is 2.1σ
    above §9.4's 0.27 ± 0.03 (0.33).
  - _After the merge onto `abf2a54`._ Plan 14's supernova-overlap test samples 360 massive
    systems rather than 120, since only 18 of 120 are now single and 120 held 33 surviving pairs
    about exploded hosts (it asks for more than 60). No orbits crossed. P14.T32's
    `fallback_black_hole` is re-pinned to `0x8201_b2e0_0000_0010`, and the server's unbound-body
    system to `0x81fa_b2e0_0000_0002`.
  - **For the orchestrator to rule:** an unset stripped mark no longer holds a direct
    construction's orbits outside 10 au. Under Table 13 nearly every O star has a close
    companion, which the provisional share of 0.25 contradicts. Holding every companion of three
    quarters of the primaries above 8 M☉ outside 10 au rejected most sets and dropped 18–27% of
    their companions. A set mark still asks for an interacting innermost orbit. P11.T1.d's stripped
    share, computed from this model, closes the gap.
  - _Also._ Ruling 74's extended anchors (`FRACTION_ANCHORS` above 2 M☉) now serve only the
    quadratures (T1.c), the blend's spine share and subsystem rates below 2 M☉. P11.T1.d must
    re-derive the quadratures from the direct construction above 1.5 M☉.
- **P11.T14, as built in part (round 9, `ui9`).** `components/StarList.tsx` is in the `GALAXY`
  readout, under the primary's readings, and is built from `lib/system/starList.ts`'s
  `starListRows`.
  - _Stars._ A `STARS` table lists each star under its letter, `A` then `B`, `C` in the hierarchy's
    depth-first order, which is body-index order. Each row reads `CLASS`, `MASS` in `M☉` (the mass
    now; the em dash where no remnant is left) and `STATE`, the kind in words.
  - _Orbits._ An `ORBITS` table lists each pair's orbit, outermost first, named by the letters it
    joins (`AB–C`, `A–B`). Each reads `PERIOD`, `SMA` and `ECC` through the new `formatOrbit`. That
    is `formatPeriod`, then `formatBodyDistance` with no held unit, then four decimals,
    `ECCENTRICITY_DECIMALS`.
  - _Designator._ The `STAR` column holds the letter alone, since the system's designation stands in
    `DESIG` above the list.
  - **For the owner:** `STARS`, `ORBITS`, `STAR`, `STATE`, `ORBIT`, `PERIOD` and the new
    abbreviation `ECC` join the draft nomenclature (`SMA` was proposed with P14.T43).
  - _Not built:_ the system list's star-count column, which needs `StellarBriefDto.star_count` on
    the range rows (P06.T34's blocked briefs), and the binary class in words, which is not on the
    wire (T5, T13). The chart symbol is unchanged.
  - The round's brief placed the star list "in the `SYSTEM` display". This task puts it in the
    `GALAXY` readout, and the `SYSTEM` display's body list already lists the hosts (P14.T43.a), so
    it was built here.
  - _Built (round 9b, `ui13`, ruling 115.5):_ the system list's `STARS` column, which supersedes the
    first half of "Not built" above. It shows the star count, primary included, as one
    right-aligned digit after `CLASS`, or the em dash where the row has no brief. The row's
    accessible name gains `1 star` / `3 stars`, and `DRIVE RANGE` reads `IN` / `OUT` under its
    header. _Deviation:_ that column is 6.5ch, not the ruling's 4ch, because its header word
    `RANGE` is 57 px against 36 px. At list widths up to 30 rem (the `SYSTEMS` column at 1280 × 720)
    the designation takes its own line across each 2 rem row, and the other five columns share the
    second line, set in 1 rem. At 1280 the designation was otherwise cut to `9G…`; this follows the
    UX reviewer's should-fix, ruled by the orchestrator. The binary class in words still waits for
    the wire, and the by-eye check against a known triple is still to be made.
- **Ruling 93.3, as built (round 9, `kick` follow-up).** The primary mass from which the
  companion-stripped mark is read is `stripped_mark_min_mass(&Composition)`, m_cc(Z) − 1 M☉ at
  the system's drawn metallicity (7.20 M☉ at Z = 0.02, never below 5.72), in place of 8 M☉, so
  that plans 06 and 11 mark the same stars. It compares the initial mass, while the track tests
  its window in the mass its early AGB's `m_c_bagb` reads, about 0.1 M☉ lower. `PERIOD_CORRECTION`
  was fitted with the 8 M☉ floor at rows of 3.5, 7, 12 and 28 M☉; at solar metallicity the 7 M☉
  row stays below the new 7.20 M☉ floor, so the table is not refitted now, and it is refitted
  when P11.T1.d replaces the seam.
- **The period correction's fit, as built (slow-test audit, 2026-09-27; no output moves).** The
  ignored test `fit_the_direct_period_correction`, which fitted the table and asserted nothing, is
  gone from the slow suite. The fit is `hyperion-fit`'s `period_correction` task
  (`tasks/period_correction.rs`, Slow, with `manifests/period_correction.toml` and a smoke
  manifest): the same twelve iterations over the same 20,000 systems a row, drawn in chunks on any
  number of threads with integer bin counts, so it gives the old test's table bit for bit. Its
  sample and measurements are the sim's new public `stellar::multiplicity::period_fit` module,
  which the hierarchy tests' samples now share. The task is not in the registry yet, since
  registering commits its table: rerun at version 13 it reproduces the 3.5, 12 and 28 M☉ rows bit
  for bit but moves the 7 M☉ row (its factors from 0.655, 0.903, 1.125, 1.265, 1.243, 1.092, 0.880
  and 0.655 to 0.648, 0.881, 1.116, 1.228, 1.274, 1.103, 0.906 and 0.663), which moves the
  generator's output. The ruling 93.3 note's reading, that the 7 M☉ row stays below the floor, does
  not hold at the fixture's Sun-like point. The refit, in the version 14 batch, registers
  the task, writes `tables/period_correction.rs` and has `direct.rs` read it.
  - _Its replacement_ is the slow test `period_fit::the_period_correction_gives_its_bin_shares`
    (about 10 s): the committed table's bin shares over the fit's own sample, each within the
    plan's 0.2% of Moe and Di Stefano's. The 3.5, 12 and 28 M☉ rows miss by 0.15%, 0.06% and
    0.11%; the 7 M☉ row misses by 1.51% and is held to an interim 0.2–2% (accepted by the
    coordinator) until the refit in the version 14 batch, which must narrow it to 0.2%. _Done in
    P11.T1.d_ (see its entry below).
- **Two pieces of plan 11 landed with plan 06's range briefs (round 9, `briefs`; ruling 90).**
  - `multiplicity::draw_star_count(galaxy, record, ctx, attempt) -> u8` joins the Provides. It equals
    `draw_hierarchy(..).star_count()` for every record, context and attempt (tested over 4,500
    records). It reads the draw's count words, and returns 1 without the tidal limit, the period
    laws or an orbit for a system drawn single; otherwise it draws in full.
    `Draw::companion_count` and `Draw::is_direct` now delegate to free functions they share with it,
    and `draw_hierarchy` is unchanged. P11.T4's binary engine must keep the two equal.
  - P11.T13's `StellarBriefDto.star_count: u8` landed early, with P06.T34, and required rather than
    optional, since no brief had been sent before.
- **Deviations in P11.T4, as built** (round 9, `bin11`; T4.a–f, T5 not started). The engine is
  `stellar/binary/{mod,params,star,timeline,detached,rlof,common_envelope,supernova,evolve}.rs`
  with its tests in `tests.rs`, and ruling 34.1's helium star is `Track::helium_star`,
  `helium_star_full` and `helium_star_from` in a new `sse/track/binary.rs` over P06.T9's entry
  (`Builder::run_from`), with a `mod` line and crate-private re-exports in `sse/track.rs` and
  `sse/mod.rs`. `HeliumStar` stays crate-private. Nothing in `generate` calls the engine.
  - _The primary's fixed death_ (T4.e, design note 16) applies from `stripped_mark_min_mass`,
    m_cc(Z) − 1 M☉ (ruling 93.3), not 8 M☉. `BinaryInput` does not carry the death age: the
    engine reads it from plan 06's full track with the primary's own draws (`evolve.rs`), so the
    two cannot disagree.
  - _`BinaryInput`_ also carries `age_at_epoch`, which places the stars on their orbit at a
    supernova (BSE appendix A1), and a `BinaryParams` (BSE table 3). It is built through `new`,
    which returns a `Result` (`BuildBinaryInputError`).
  - _No draws on `binary.ce` or `binary.kick`._ The kick direction comes from each star's plan 06
    `StarDraws`, so the primary's kick stays plan 06's. The common-envelope code has no
    probabilistic branch. Neither tag is registered yet; both stay reserved.
  - _The secular rates are stepped, not closed forms_ (T4.b). Winds, tides, magnetic braking and
    gravitational radiation are integrated by midpoint steps under BSE section 2.8's limits (BSE
    steps by Euler's rule). Each step is a knot, and `state_at` joins the knots linearly, so
    circularisation and Peters's decay are on nodes. The 0.1-d double white dwarf merges within
    1% of `peters_merger_time` (about 0.4% as measured). Stable transfer is taken implicitly,
    with the rate found by bisection on the step's end overfill.
  - _A star on its own track accretes no wind._ Only a star the binary has touched carries a mass
    path.
  - _Contact._ Two main-sequence stars in contact stay so for the lighter star's thermal
    timescale before they coalesce, where BSE merges them at once. This is HYPERION's choice, so
    that contact pairs exist to be classified.
  - _Figures from the published code where the paper gives none_: a critical q of 3 for a type-1
    main-sequence donor and a core-helium-burning donor (the code's 2001 revision); the square
    root in Zahn's damping (BSE equation 42 as printed lost it); Peters's coefficient from G and
    c rather than BSE's rounded 8.315 × 10⁻¹⁰.
  - _Parameters._ `α_CE` = 1, λ = 0.5 (design note 14, provisional; BSE's table 3 and Model A
    take 3). BSE's own examples run with `with_alpha_ce(3.0)`. `β_W` = 0.5 is table 3's default;
    the published code's input file takes 1/8.
  - _Tests._ Five of the six reference binaries are their own tests. The blue straggler is
    checked inside BSE section 3.1's Algol. The 10³-pair invariant suite is `#[ignore]` and runs
    under `just test-slow`, and the default suite runs 60 pairs.
  - _Bench, and a finding: the target is missed by about 37 times._ `benches/binary.rs` times BSE's
    Algol and cataclysmic variable (`binary/binary_evolve/*`, 36 and 26 ms) and a fixed sample of
    182 pairs that pass `can_interact` (`binary/distribution`), each normalised by `math::exp`.
    On 2026-09-25, under the heavy-test lock at 4.1 GHz and a load average of 2.6, the median was
    7.4 ms (7.4 × 10⁵ calls of `exp`) and the 99th percentile 27 ms (2.7 × 10⁶), against the
    plan's median under 200 µs. The cost is not profiled yet. The likely cause is the midpoint
    steps under BSE section 2.8's limits, each of which evaluates both stars' structures. Plan 11 can't reach the brainstorm's millisecond
    per system until the engine is sped up. Options include coarser step limits, caching each
    segment's structures, or running the engine only for the systems a view asks for.
  - _Open, for the owner._ T2.c says T4.a replaces `PROVISIONAL_INTERACTING_PERIASTRON` with
    `can_interact`'s threshold, with a bump, but "Generator version" lists no bump for T4, and T4
    is built unwired. The seam stays in `multiplicity/hierarchy.rs`. The task that replaces it
    (T6 or T11, where the engine is wired) should be named, with its bump.
- **The engine's speed, as optimised** (round 9, `binspeed`; P11.T4.f's bench). Nothing moved:
  a new golden, `stellar/binary_timelines`, pins the full timeline of 10³ pairs (every segment,
  member, path and distinct track, and 257 states each) and was blessed before the first change;
  the optimised engine matched it bit for bit. It was blessed again after ruling 108 below, which
  moves results by design (499 of the 10³ digests), so it now pins the engine after that ruling.
  The profile (`pprof` sampling `benches/binary.rs`'s sample) had stable transfer at 51% of the
  time, 44% in the bisection for its rate, where each of about 38 trials a step built the donor's
  whole structure; Roche lobes 13%; track builds 16%; and a detached step evaluating each star's
  structure four times, twice over for a star on its own track. Now a trial reads only the
  donor's radius (`Track::radius_at`, `main_sequence_radius`) and shares everything that does not
  depend on the amount tried; a star on its own track is evaluated once (`own_structure_at`,
  `mass_at`); a detached step's end structures are the next step's start's; a transfer step
  reuses its structures for the stability test. Over the bench's 182 pairs, run interleaved with
  the engine as it was under the heavy-test lock (4.2 GHz, load 2.3, `exp` 7.8–8.3 ns), the median
  fell from 6.7 ms (8.1–8.5 × 10⁵ calls of `exp`) to 4.3 ms (5.5 × 10⁵) and the 99th percentile
  from 22 ms (2.7–2.8 × 10⁶) to 15 ms (2.0 × 10⁶). After ruling 108 below it is 4.5 ms (5.7 ×
  10⁵) and 15 ms, about 22 times the plan's 200 µs. Track builds alone (the two stars' tracks, and a massive primary's full
  one) cost about 1 ms per pair, and each stellar evaluation is a few µs of `powf`, so the target
  cannot be met bit for bit. P11.T11 can save the builds by handing the engine the tracks its
  `StarModel`s already hold, which moves nothing. Faster than that needs a result-moving change
  (a secant root for the transfer rate, coarser transfer or detached steps); those are the
  owner's call. Found on the way: `new_star_mass` recursed without end for a merger's core at or
  above the giant branch's base at `M_FGB` (a 13.7 + 3.7 M☉ pair); it now places no star there.
- **Ruling 108 as built** (round 9, `binspeed`; points 1–4, point 5 is P11.T11's). It supersedes
  the _Contact_ and _Parameters_ points of "Deviations in P11.T4, as built" above. Contact
  (`Engine::contact`): a main-sequence pair reached by transfer at the donor's thermal rate
  M ÷ `τ_KH` or faster coalesces on the lighter star's thermal timescale (the old `min` took the
  heavier's); reached more slowly it stays in contact until either star leaves the main
  sequence, then coalesces, or until the pair's age; below q = 0.09 (Rasio 1995) it coalesces at
  once. The masses are held in contact, so q does not fall there. The thermal-rate threshold is
  the lane's reading of "fast (thermal) transfer": a geometric-mean threshold between the thermal
  and nuclear rates called the ruling's own 1.0 + 0.5 M☉, 0.35 d pair fast (its rate over the
  last step was 3.5 × 10⁻⁹ M☉ yr⁻¹, a seventh of its thermal rate), and it stays in contact to the
  horizon under the rule built. `α_CE` = 1 with λ = 0.5 is settled (Claeys et al. 2014), with
  BSE's code default (α 3 with `celamf`'s structure λ) and the later refinement (that λ with α =
  0.25, Zorotovic et al. 2010) recorded in `params.rs`. `β_W` is `WindSpeedFactor::StarTrack`,
  the ruling's continuous form: COSMIC's code adds its rises to the floor, reaching 7.5 and 7.125
  at 120 M☉ and stepping to 7 above. The code's critical ratios differ in two places the engine
  does not follow: it uses Hjellming and Webbink's (1987) q_c = 0.362 + 1 ÷ (3 (1 − Mc ÷ M)) for
  giants (types 3, 5 and 6) where the engine uses BSE equation 57, and Claeys et al. (2014, their
  table 2, after de Mink et al. 2007) put the contact-driven threshold of a main-sequence pair at
  q = 1.6, against the engine's 3 (which `evolv2.f` confirms, with equation 42's square root).
  _The post-common-envelope test_ (108.2) runs 1.0–1.5 M☉ first-giant-branch progenitors with
  0.3 M☉ companions from 70, 100, 300 and 450 d: of the 23 helium white dwarf and main-sequence
  pairs, none lies under 1.9 h (the shortest is 2.7 h) and 21 lie under Nebot Gómez-Morán et
  al.'s (2011) 4.3 d. The two above come from 450 d, where the giant is met at the tip of its
  branch: 7.5 d from 1.0 M☉ and 4.35 d from 1.1 M☉. The test allows at most two, both from the
  widest orbit. A finding for research: with `α_CE` λ = 0.5 the widest first-giant-branch
  progenitors land above the observed range.
- **Ruling 111 as built** (lane `win111`, 2026-09-26, at `GENERATOR_VERSION` 12). _The
  post-common-envelope test_ (point 4) takes its top edge at **4.36 d**, SDSS J1434+5335's 4.357 d
  (Zorotovic et al. 2010, Table A.1), in place of Nebot Gómez-Morán et al.'s 4.3 d, and allows **at
  most one** pair above it, from the widest orbit, in place of two: 4.35 d from 1.1 M☉ at 450 d now
  lies inside, and 7.5 d from 1.0 M☉ at 450 d is the recorded exception, α = 1's known excess
  (Zorotovic et al. fit α 0.2–0.3). _Speed_ (point 6): the bit-exact floor of 4.5 ms is accepted;
  **P11.T11 passes the tracks in** (the `StarModel`s' own, saving about 1 ms a pair, moving
  nothing), and a result-moving solver change is allowed later if final masses and periods move by
  under 1%, with its own bump.
- **Ruling 114 as built** (lane `win111`, 2026-09-26; settles ruling 111.5). It supersedes the
  fast/slow rule of "Ruling 108 as built" above for main-sequence contact during transfer, by
  Nelson and Eggleton's (2001) cases. `Engine::contact` classifies (`ContactRegime`): **AD**, a
  donor rate above 10 M ÷ `τ_KH` (their eq. 8), calls `merge_dynamically` at once, as a q above
  q_crit does in `stability_of`; **AR**, at the thermal rate or faster **and** with
  `t_contact − t_RLOF < 0.1 t_MS`, coalesces on the lighter star's `τ_KH`; anything else is
  **slow**, the W Ursae Majoris channel of ruling 108.1, unchanged; below q = 0.09 it coalesces at
  once. A shallow AR contact, the accretor over its lobe by at most 10%
  (`TEMPORARY_CONTACT_OVERFILL`; de Mink, Pols and Hilditch 2007, §3.2), is temporary:
  `Engine::accretor_contact`, through `Engine::contact_relaxes`, lets `transfer_phase` go on in
  semi-detached transfer, unmarked, and each later step re-tests it, so it merges if the overfill
  passes 10% and turns slow if the rate drops. `t_RLOF` is the age at `roche_onset` and `t_MS` the donor's main-sequence lifetime at its
  mass there (`Engine::overflow_onset`, 0 for a donor off the main sequence); `t_contact` is the
  first step of the transfer at which the accretor filled its lobe (`Engine::first_contact`). The
  lane's readings: "t_MS" as the donor's, at its mass at the onset; AD as `merge_dynamically`
  rather than the thermal-timescale coalescence; a relaxed contact whose rate later falls under
  the thermal rate becomes a slow contact, on which the ruling is silent. Tests:
  `a_shallow_rapid_contact_returns_to_semi_detached_transfer` (5% and 9% overfill relax; slow and
  late contacts do not) and `a_deep_rapid_contact_merges` (20% lasts the lighter star's `τ_KH`,
  then merges; 20 times the thermal rate merges at once). `stellar/binary_timelines` did not move:
  no outcome among its 10³ pairs changes. A departure from BSE, which merges every contact.
  Rucinski's (2002) contact-binary share (1/1000–1/250 of main-sequence stars with M_V > +1.5) is
  P11.T11's check.
- **P11.T4.a's threshold behind plan 08's seam (ruling 120.1; lane `disp08`, 2026-09-27; no output
  moves).** `galaxy::displaced::binarity::interacting_periastron(m1, q, comp)` is `can_interact`'s
  boundary as a periastron, `max_i R_max,i ÷ f(m_i ÷ m_j)` (each star's `Track::max_radius_until`
  the primary's death at the median draws, Eggleton's lobe fraction `f`), and
  `binarity::stripped_share` passes it to this plan's `stripped_share`, building the primary's track
  once. Plan 11's hierarchy still reads `PROVISIONAL_INTERACTING_PERIASTRON`: moving it is T1.d's
  and T2.c's, with their bump. **Finding:** averaged over layer E the share is 0.485 (10 au gave
  0.46–0.51), against ruling 120.1's 0.25–0.33 over neutron-star progenitors, since the pre-test
  counts every interacting pair and Sana et al. (2012) find 20–30% of O stars merge rather than
  being stripped. T1.d's acceptance window (0.20–0.33) will miss by the same amount unless mergers
  are taken out of the share.
- **Ruling 123 behind plan 08's seam (lane `disp08`, 2026-09-27; no output moves).** Stripped is not
  interacting: `galaxy::displaced::binarity::stripped_share` is this plan's `stripped_share` at the
  stripping band's outer edge less at its inner one, `S(a_B) − S(a_merge)` (Case A or B before
  helium exhaustion, mergers out, by the engine's `GAP_Q` and `CODE_Q`), and
  `binarity::stripping_band(m1, q, comp)` returns the band. It is 0.287 over neutron-star
  progenitors, 0.295 over layer E (T1.d's 0.20–0.33 holds) and 0.619 of the interacting share.
  **Design note 1 as amended by ruling 123.5: T1.d and T2.c draw a marked innermost orbit from the
  stripping band and an unmarked one from its complement** (the merger band, Case C and wide pairs),
  instead of the interacting range; when the engine is wired (T6 or T11) about 10³ marked systems
  are checked to be stripped, not merged, before the primary's death, and the merger band to merge.
- **Deviations in P11.T5, as built** (round 9b, `bin5a`, 2026-09-27; unwired, nothing generated
  moves, no tag added). The code is `stellar/binary/{classify,recycling}.rs` and a new `marks.rs`
  for `from_marks`; `rlof::NOVA_RATE` becomes `pub(crate)` (the steady-burning line, shared), and
  `timeline.rs` gains `Context::from_parts` (which `Context::of` now calls) and
  `BinaryTimeline::context`. Every figure was re-checked by a research agent against its source.
  - _`classify(state, &ClassContext)`._ A class also reads the pair's composition (the turn-off),
    the stars' draws (a white dwarf's magnetism mark, a Be star's rotation), `BinaryParams` (the
    wind's speed and focusing), each neutron star's recycled pulsar and, after a merger, the phases
    it merged from. `BinaryTimeline::class_context(age)` builds the context and `class_at(age)`
    classifies. The rules are tried in a fixed order (contact; Roche-lobe overflow by accretor; a
    bound pair; one star), and the first match wins, so a hot subdwarf beside a blue straggler is
    a hot subdwarf, and a neutron star beside a supergiant is an X-ray binary, not symbiotic.
  - _Kinds._ `CvKind {DwarfNova, NovaLike, Magnetic, AmCvn}`, `XrbKind {Persistent, Transient}`
    for low-mass X-ray binaries only, and `HmxbKind {BeX, Supergiant}`, P11.T8.b's split: transfer
    from a donor of 8 M☉ or more (Fortin et al. 2023; intermediate-mass donors are low-mass, as
    Avakyan et al. 2023 count them) runs on the thermal timescale, far above the irradiated line,
    so a transient kind would be empty. `BinaryClass::ALL` lists the 19 values.
  - _Lines and figures._ Dwarf nova against nova-like by Lasota, Dubus and Kruk's (2008) eq. A.1
    and persistent against transient by their eq. A.2 (C = 10⁻³, α = 0.1), at Paczyński's (1977)
    disc radius 0.60 a ÷ (1 + q), or 0.9 of the accretor's lobe for a donor at least as heavy. A
    test holds both lines to Coriat, Fender and Dubus's (2012) power laws in period within 35%.
    Magnetic CVs: 15 of 42 (Pala et al. 2020) by the white dwarf's own `star.magnetism` mark,
    since plan 06 draws no white-dwarf field; a fossil-field progenitor's dwarf is always
    magnetic. Hot subdwarfs 0.32–0.8 M☉ (Han et al. 2002; Heber 2016). Symbiotics include a giant
    filling its lobe onto a white dwarf. R Coronae Borealis stars are the helium giants under
    M_Ch that a helium and a carbon–oxygen or oxygen–neon white dwarf merge into. Plan 06's Be
    star excludes a fossil field, as its `rotation_class` does.
  - _Recycling_ (`recycling.rs`): B = B₀ ÷ (1 + ΔM ÷ 10⁻⁴ M☉), floored at 10⁸ G (Shibazaki et al.
    1989 through Kiel et al. 2008, eq. 9, the primary not re-read; Zhang and Kojima 2006); the
    period is Tauris, Langer and Kramer's (2012) eq. 14 inverted in ΔM, held above their eq. 7's
    equilibrium period at the episode's mean rate and never slower than before. The recycled
    star is plan 06's `NeutronStar::new` again from the end of accretion, so it spins down on
    P06.T21's closed forms; a millisecond pulsar is under 30 ms (Lorimer 2008) and above the
    death line.
  - _Type Ia progenitor._ Double-degenerate: two white dwarfs, not both of helium, that merge
    within the age of the universe by Peters's formula, sub-Chandrasekhar pairs included as the
    brainstorm's pool and the engine include them. Single-degenerate: a carbon–oxygen dwarf fed
    hydrogen at 1.03 × 10⁻⁷ M☉ yr⁻¹ or more. `DoubleWhiteDwarf` is every other bound pair of
    white dwarfs.
  - _`carved_class`_ reads "any age of the horizon" at each segment's first age there, its
    midpoint there, the epoch's age and the horizon's end. The accreting white dwarfs split by
    P_rec at the epoch's age, or at the first accreting age; P_rec uses `nova_ignition_mass`, the
    research's least-squares fit to Yaron et al.'s (2005) table 2 at a 10⁷ K core (0.13 dex rms),
    since no published closed form covers 0.6–1.4 M☉ and 10⁻¹¹–10⁻⁷ M☉ yr⁻¹; P11.T8.a still
    re-checks it. A merger ends the stars' state as a pair; a star destroyed by its own explosion
    (also a `Merged` segment in the engine) is no merger.
  - _`from_marks`_ takes `BinaryMarks::{phase, merger}` (`MarkedPhase`, `MarkedMerger`), each star
    held at its marked state (`Member::Frozen`) on the marked orbit, so `state_at` the marked age
    is the marked state exactly. Until P15.T10.b the history before the phase holds the same
    stars, so the round-trip test takes phases that span the horizon, and mergers.
  - _Provisional, for review:_ `XRB_MIN_LUMINOSITY` 10³⁵ erg s⁻¹, for wind-fed systems only (no
    class definition cuts on luminosity; Lutovinov et al. 2013's survey completeness);
    `SYMBIOTIC_MIN_LUMINOSITY` 10 L☉ (Mikołajewska 2011); `DISC_RADIUS_SHARE` 0.9 (a research
    choice); the nova fit.
  - _The slow test_ (`tests/binary_classes.rs`) draws 360,000 prior pairs stratified by layer
    (200,000 / 100,000 / 20,000 / 10,000 / 30,000, [Fe/H] −1.5 to +0.4), not 10⁶ in the mass
    function's proportions. An interacting layer-E pair costs about 28 ms in the slow-test profile
    under load and a 10⁶ mixed sample about 20 CPU-minutes; the rarest class, the double neutron
    star, comes about twice per 12,000 layer-E pairs, which a mixed 10⁶ holds only 3,000 of. It
    runs on every core, about three minutes. **A finding for research:** 1,560 of 12,000 layer-E
    pairs had two supernovae, 422 stayed bound through both and 585 left two neutron stars, but
    only 2 were bound double neutron stars.
  - **For the orchestrator:** (1) the Type Ia double-degenerate reading, sub-Chandrasekhar
    included (the brainstorm's pool) against the surveys' total above M_Ch (Napiwotzki et al.
    2020); (2) Be/X needs no orbit or accretion condition, so a Be star with a neutron star at any
    separation is carved as an X-ray binary; (3) a neutron star fed by a low-mass giant's wind is
    `Symbiotic`, not carved, where Avakyan et al. (2023) list such systems (GX 1+4) as X-ray
    binaries.
- **P11.T13's `binary_class`, as built** (round 9b, `bin5a`). `StarSummaryDto.binary_class` is a
  `Modelled<BinaryClassDto>`, optional under P06.T33's convention, tagged by `type` with a `kind`
  for cataclysmic variables (`CataclysmicKindDto`) and X-ray binaries (`XrayBinaryKindDto`,
  `HighMassXrayBinaryKindDto`); `BinaryClass::None` is `null`. The server sends it absent until
  P11.T11 evolves each pair; `convert/stellar.rs`'s `binary_class_dto` is `expect(dead_code)`
  outside tests until T11 calls it.
- **P11.T14's class words, as built** (round 9b, `bin5a`). A `BINARY CLASSES` table (`STAR`,
  `BINARY CLASS`) follows `ORBITS` and reads `NONE` when no star is in a class; while the server
  computes none the list says `BINARY CLASSES: NOT YET MODELLED` once, the guide's section state.
  A `BINARY` column in `STARS` was built first and overflowed the readout at 1280 (377 px in 351).
  The words are `lib/galaxy/binaryClass.ts`'s. Checked by eye on seed `4d2` at (0, 26,000, 0) ly
  against the triple `GPF 005JFZ A-3` (M1.5 V, M4 V, M2 V; `AB–C` 24.3 yr at 7.51 AU and `A–B`
  82.5 d at 0.286 AU, both Kepler-consistent), 1920 and 1280, no sideways scroll. **For the
  owner:** `BINARY CLASSES`, `BINARY CLASS` and the class words join the draft nomenclature;
  `TRANSIENT` already names a detected event, so the X-ray binary's `· TRANSIENT` may want another
  word; `BE` and `TYPE IA` could keep the astronomers' case; `HOT SUBDWARF` is both a kind and a
  class; the longest word, `LOW-MASS X-RAY BINARY · TRANSIENT`, wraps at 1280 and is not yet seen
  on screen, since no class reaches the wire before T11.
- **Rulings 129 and 130 as built** (round 9b, `bin5a` follow-up, 2026-09-28; unwired, nothing
  generated moves). 129.4 (the engine's double-neutron-star losses) is another lane's.
  - _129.1:_ `TypeIaProgenitor` (double-degenerate) now also asks for a total above M_Ch or a
    heavier carbon–oxygen or oxygen–neon dwarf of at least `MIN_DETONATABLE_MASS` = 0.85 M☉ (Shen
    et al. 2018); any other bound pair of white dwarfs is `DoubleWhiteDwarf`. The engine's pool
    is unchanged. Tout et al.'s Algol leaves 0.49 + 0.66 M☉ and is now a double white dwarf; its
    test checks the masses and that the merger is still pooled, and a marks test holds the rule's
    four cases.
  - _129.2:_ Be/X asks for a Be star of at least 8 M☉ on an orbit of at most `BEX_MAX_PERIOD` =
    1,000 d (provisional); a pair that fails falls through to the wind rules.
  - _129.3:_ `XrbKind::Symbiotic`, a neutron star or black hole fed by a giant lighter than 8 M☉
    at `SYMBIOTIC_XRB_MIN_LUMINOSITY` = 10³² erg s⁻¹ or more (Yungelson et al. 2019), carved as an
    X-ray binary; `Symbiotic` is white dwarfs only. `BinaryClass::ALL` has 20 values, and
    `XrayBinaryKindDto` gains `symbiotic`.
  - _129.5:_ the re-citations (Lutovinov et al. 2013 section 4.1; Mikołajewska 2011 section 4),
    and `nova_ignition_mass` holds the rate to the fit's 10⁻¹¹–10⁻⁷.
  - _The marks round-trip test_ now takes a phase only where its class holds at the marked age: a
    wind-fed class that crosses its luminosity line later in the horizon cannot come from marks
    that hold the state then.
  - _Ruling 130 in the client._ `lib/galaxy/binaryClass.ts`'s `binaryClassRows` gives one row to
    an innermost pair whose two stars share a class (`A–B`) and one to a star that carries a class
    alone (`A`), in star order, under the key column `STARS`. The words are 130.3–4's and 130.x's.
    Hyphenated words are nowrap spans, and the star list's last column has no trailing padding.
    The guide gains 130's typography bullet, the `BINARY CLASS` row and the amended `STARS` and
    `TRANSIENT` rows. `CV` was not needed (see the width check in the round's report).
- **Deviations in P11.T1.d, as built (round 9b, `fates`, with P06.T30 and the period refit;
  version left at 14 for the orchestrator's batch of 15).**
  - _Edit 1._ `StellarFates::companion_mass_ratio_cdf(m1, q)` defaults to the uniform stand-in.
    Plan 02's quadratures now take a companion's part of any quantity as `∫ g dH` over
    `galaxy::fates::CompanionMasses`, `H(c)` the companions per system below mass c on 240 even
    intervals of ln c, each interval's mean of g from the primaries' running integral. `H` reads
    no age, so `derive.rs` builds it once for all seven populations through the new `_with`
    functions (`mean_present_mass_with`, `mean_formed_mass_with`, `mean_stars_per_system_with`).
    The brute-force test still agrees to 10⁻⁴.
  - _Edit 2._ `stellar::multiplicity::MultiplicityFates` (new `fates.rs`) wraps `TrackFates` with
    `MultiplicityModel::drawn_companion_frequency` and `CompanionLaw`, a table of
    `drawn_companion_mass_ratio_cdfs` at the `TrackFates` grid's masses, split at 0.8 M☉ where
    the law changes (below it the columns are the companion's place in its own range of ln q,
    above it ln q every 1/16 with 0.1, 0.3 and 0.95 among them), within 1.6 × 10⁻³ of the model.
    **Ruling 81's queued item is done here:** the `drawn_*` laws re-derive the quadratures from
    the direct construction above 1.5 M☉, blended in ln M₁ to 3 M☉ as the draw blends: Table 13's
    `f_mult` and Moe and Di Stefano's mass-ratio law over their uncorrected period law, which the
    fitted correction makes the drawn periods follow. The direct companions' subsystems are not
    counted (no closed form gives the survivors of the stability test).
  - _Edit 3._ `stars_below` under `fates_for` equals the new
    `all_stars_fraction_below_as_drawn` to 2.4 × 10⁻⁵ (test tolerance 5 × 10⁻⁴). The T1.c spine
    forms (`all_stars_fraction_below`, `stripped_share`) stay for T1.c's sampler tests.
  - _Edit 4 and ruling 123.5._ `binarity::stripped_share` is `band_share_as_drawn` over the
    stripping band (`direct_band_share` from 3 M☉: the innermost of n independent direct
    companions, density `n f (1 − F)^(n−1)`), and plan 06's mark is read against it everywhere
    through `binarity::is_stripped(mark, m, comp)`: the track, only inside `STRIPPED_WINDOW`
    (`is_companion_stripped(m0, comp, draws)`), the kick law (`with_stripped_mark` gains `m0` and
    `comp`) and the hierarchy. The exact share costs 12 ms a star, so `hyperion-fit`'s new
    `stripping` task tabulates it with the three stage radii (`tables::stripping`, 34 masses over
    5.5–150 M☉ by 11 [Fe/H] over the fitted Z; `StrippingTable`), and `stripped_share`,
    `stripping_band` and `StageRadii::of` read the table inside its domain. At the cells' centres
    the share is within 6 × 10⁻⁴ in the median and 0.073 at worst, across a blue-to-red change of
    the giant branch. `binarity::NEVER_STRIPPED` (the largest mark) keeps the radii's own tracks
    and the fate table's nodes unstripped without asking for the share. The hierarchy's
    `Innermost` is `Stripped(StageRadii)` or `Unstripped { radii, share }`: a marked innermost
    orbit's periastron lies in `(a_merge, a_B]` for its mass ratio, an unmarked one's outside, for
    the direct construction too (`without_wide_innermost` is gone). `PROVISIONAL_STRIPPED_SHARE`
    and `PROVISIONAL_INTERACTING_PERIASTRON` are removed; `KickLawParams::stripped_share` stays for
    the tests' quadratures only. Over 4,000 massive primaries, 1,952 are marked against 1,966
    expected, none loses its companion.
  - _The period correction._ `hyperion-fit`'s `period_correction` task is registered and writes
    `tables::period_correction`, which `direct.rs` and `period_fit::COMMITTED` read. Refit under
    the band: worst bin misses 0.12%, 0.07%, 0.08% and 0.10% at 3.5, 7, 12 and 28 M☉ (the 3.5 M☉
    row, below the mark, is bit-identical); tries rejected 28.9%, 53.7%, 70.9% and 72.8%; direct
    companions dropped 0.04%, 0.22%, 0.40% and 0.57%. The slow test's 7 M☉ interim band is back
    to 0.2%.
  - **Findings for the orchestrator.** (1) The stripped share re-derived from the direct
    construction is 0.455 over layer E and 0.433 over neutron-star progenitors, against
    0.20–0.33 and 0.25–0.33 (stripped ÷ interacting 0.700, inside 0.5–0.75); 0.35 at 8 M☉, 0.42
    at 12, 0.53 at 16.6, 0.50 at 150. Table 13 gives B stars nearly the O stars' close
    companions, and every q ≥ 1/3 pair inside `a_B` counts as stripped. The test holds the
    measured shares provisionally. (2) Consequences of (1), each test holding its measured value
    provisionally: the low-mode share `w` 0.2675 against 1/6–1/4 and the thin disc's retained
    neutron stars 0.271 against 1/6–1/4 (plan 08); cluster retention 0.314 at 100 km/s and 0.286
    at 50 km/s against 18–26% and 15–25% (plan 09's T9.b, ruling 126.3; the doctest reads a fifth
    to a third); under ruling 123.5's band 1.14% of 28 M☉ systems lose a companion (0.57% of
    companions), so the Table 13 test's per-system limit is 1.5% above 20 M☉ and 1% below. (3)
    The fixture's nuclear-disc centre is 19.23 per ly³ against plan 02's 12–19 (held at 19.3):
    the real fates lower its mean mass per system to 0.548 M☉.
  - _Types._ `MultiplicityFates` is concrete over `TrackFates`, not the sketch's
    `MultiplicityFates<F>`: one set of fates is ever wrapped. `StellarFates` also gains a provided
    batch method, `companion_mass_ratio_cdfs(m1, qs, out)`, value for value the single one, which
    `CompanionLaw` overrides with a sweep of its columns (the companions' integral asks for 241
    ratios at some 1,700 primaries; 124 ms a build before it, 27 ms after).
- **Ruling 137, as applied (round 9b, `fates`; tests and windows only, no golden moves).** The
  stripped share is per primary, and finding (1) above is answered: the lane's 0.433 stands.
  `the_band_averaged_stripped_share` asserts 0.33–0.47 over neutron-star progenitors (measured
  0.4329) and 0.35–0.52 over layer E (0.4550), stripped ÷ interacting 0.5–0.75 (0.7001); the
  provisional holds are gone. **Future check (P11.T6/T11, not built):** once the engine adds the
  companions' remnants, the share per exploding star lies in 0.28–0.40 (about 0.32–0.35 expected;
  Sana et al.'s 37% of hydrogen-poor core collapses). Ruling 81.8's 1% is per direct companion:
  the Table 13 test asserts under 1% of companions dropped per bin (0.07%, 0.42% and 0.56% at 3.5,
  12 and 28 M☉) and reports the systems losing one, held under 2% (0.06%, 0.64%, 1.14%); the
  per-system 1.5% above 20 M☉ is gone. The downstream windows of finding (2) follow in plans 08
  and 09, and the nuclear disc's of (3) in plan 02 (11.8–19.6 per ly³, measured 19.23).
- **Ruling 138's consequence for T1.d's figures (round 9b, `fates`).** At the fitted Chabrier scale
  (0.920) the drawn companions give 1.437 stars per system (T1.d's 1.33–1.45 holds); the spine
  construction's count gives 1.457 under the default, which `stars_per_system_lie_in_the_fates_bracket`
  now prints (it asserts Kroupa's 1.406). All stars below 0.5 M☉ over primaries below 8 M☉:
  69.84% (the census check of P15.T4.b, 67.8–71.0%).
- **Findings held for P11.T6/T11 by rulings 140 and 141 (no output moves now).** The model counts
  massive stars, core collapses and Type Ia progenitors on primaries only, per M☉ formed with the
  companions' mass included. (1) Ruling 140.9: once massive companions are counted as O stars and
  core collapses, massive stars per M☉ formed may rise ×1.3–1.5; re-check there the tracer-terms
  star formation rate (then about 2.4–2.7 M☉ a year against Licquia and Newman's 1.65 ± 0.19 and
  Chomiuk and Povich's 1.9 ± 0.4) and the core-collapse rate (about 2.5–2.8 a century against
  Rozwadowska et al.'s 1.63 ± 0.46). (2) Ruling 140.5: M4's 396 neutron stars against Ye et al.
  2019's 150–225, a tension on w per primary-born neutron star, re-checked with the companions'
  neutron stars. (3) Ruling 141.7: the model has 0.76 times Kroupa's 2.5–8 M☉ primaries per M☉
  formed (0.0312 against 0.0409). If the counted 2.5–8 M☉ stars, companions included, differ from
  Kroupa's 0.0409 by more than 10%, the Type Ia delay-time distribution is normalised per
  progenitor formed rather than per M☉ formed, which moves the Type Ia rate, the ancient share and
  the Type Ia entry count.
- **Ruling 129.4 as built** (round 9b, `bin4f`, 2026-09-28; unwired, nothing generated moves; the
  `stellar/binary_timelines` golden moves, re-blessed at version 14 for the version 15 batch).
  - _129.4a, the pinned hold._ `Engine::die` holds a pinned primary whose own track dies first at
    its last living state with the mass it has then (amended by P11.T4.g, 2026-10-03: the last
    living state is the member's, at the binary's mass, and a bare core is stripped to its helium
    star or white dwarf before any hold; amended by P11.T4.k, 2026-10-06: the pin's collapse takes
    the living mass, never the remnant's) (a star on its own track takes its track's
    living mass; the track's mass at the death is its remnant's, which the hold took before), and
    leaves the orbit as it is. Two more faults of the same kind were found and fixed: a detached
    step that lands on a star's own death took the remnant's mass at the step's end, so the orbit
    kept its angular momentum through the mass the death then took again (every companion death
    and white dwarf's birth on its own track); and a dead track re-set at an offset an ulp short of
    its death still gave the living mass at the death's instant, so the next step did the same
    (`die` now places the track at its death or past it, through `offset_for`). The invariant
    suite gains the ruling's test: no detached segment widens its orbit past M_start ÷ M_end,
    within `WIDENING_TOLERANCE` = 0.5. Tides that hand an accretor's spin to the orbit widen by up
    to 23% more over the 10³ pairs (a carbon–oxygen dwarf beside a spun-up main-sequence accretor),
    so the ruling's bare ratio cannot hold; before the fix the suite had segments at ×2–25. A
    regression test runs two of those pairs.
  - _129.4b:_ a helium Hertzsprung-gap or giant donor onto a neutron star or black hole is stable
    at any ratio (Tauris et al. 2015, section 6; Vigna-Gómez et al. 2018, section 2.2.5). A lobe
    inside the donor's core is still a common envelope, as for every donor. BSE's 0.784 stays for
    the other accretors.
  - _129.4c:_ `Track::remains_at` gives `Remains::Collapse` for a helium giant whose carbon–oxygen
    core is at or above M_Ch: a helium-star track entered where the star is at the core's mass,
    which dies at once with plan 06's remnant, and the core's state. The engine explodes it at
    once, companion-stripped (after a common envelope, on the orbit it left; after a Roche lobe
    strips it); a pinned primary whose collapse is still to come is held at the core's state.
    Below M_Ch the white dwarf stays, unclamped. A held core has no envelope, so a common
    envelope it meets again (touching its companion) merges the pair (`common_envelope`), where
    it would otherwise repeat to the segment cap (pair 0911 of the pinned thousand did; a test
    holds it).
  - _The golden_ (ruling 129.4 alone). `stellar/binary_timelines` moves in 278 of its 1,000 digests (24 of them with a
    new segment count). Run with one fix at a time on the old engine, 259 move by 129.4a alone
    (185 with primaries of 8 M☉ or more, 19 below 2 M☉, the white dwarfs born on their own
    tracks), 15 by 129.4b and 17 by 129.4c, 11 of those by both: 280 in all, of which the 278
    are a subset (two came back to the old digests when the death's track age was taken from the
    track itself, an ulp's difference). A
    pre-existing cap stays: pair 0077 (2.23 + 1.16 M☉ at 0.56 d) fills its 64 segments with
    zero-length stable-transfer segments at 1,052.655 Myr, which is not this ruling's.
  - _129.4d:_ `tests/binary_classes.rs` gives a primary of `stripped_mark_min_mass` or more its
    mark exactly where the periastron is in `binarity::stripping_band`, taking the primary's
    draws at the first attempt (`StarDraws::for_attempt`) whose mark agrees.
  - _129.4e, as first built:_ 5 bound double neutron stars in the 12,000 layer-E prior pairs,
    against 6–120, with 132 more whose first neutron star accreted about 1 M☉ in the now stable
    Case BB transfer and became a black hole before the second supernova (the engine before these
    fixes left 1, the census as it was none). Ruling 132 answered it.
- **Ruling 132 as built** (round 9b, `bin4f`, 2026-09-28; unwired, nothing generated moves;
  `stellar/binary_timelines` moves again, re-blessed at version 14 for the version 15 batch).
  - _132.1:_ `BinaryParams::GENERATOR.eddington_limit` is on. `rlof::eddington_rate` takes X from
    the transferred matter (0 for a helium or carbon surface, about 2.9 × 10⁻⁸ M☉ yr⁻¹ onto a
    neutron star in Case BB). The limit also holds a degenerate accretor's wind accretion
    (`detached.rs`), since it is the accretor's: it moves 88 of the golden's digests, and
    nothing measurable in the recycling census below. The X-ray kinds still read the donor's rate. **For P11.T9:** its X-ray
    luminosity must use the accreted rate, never above L_Edd.
  - _132.2:_ the census window is 6–144, and 50–90% of them at e < 0.3. It measures 112 bound
    double neutron stars, 71 (63%) at e < 0.3, none lost to a neutron star grown into a black
    hole. **Finding for P11.T12:** 25 of them merge within the age of the universe (Peters). Scaled
    by VG18's yield (24.04 per Myr from 0.24% of ≥ 8 M☉ binaries, 73% merging), that is about 29
    per Myr in the Galaxy, against Pol et al. (2019)'s 42 (+30 −14). The test fails only above
    twice Pol's upper limit (144 per Myr).
  - _132.3:_ a carried main sequence whose end, (1 − τ) times its lifetime, falls within 10⁻⁹ of
    the age is handed on at τ = 1 exactly (`Engine::main_sequence_tau`, in both the detached and
    the transfer steps). Pair 0077 now ends in 17 segments, its rejuvenated accretor leaving the
    main sequence at 1,052.655 Myr (a test). The invariant suite forbids a segment of no length
    that repeats the kind before it, except a common envelope: two at one instant are two
    envelopes (a giant's hydrogen, then the helium giant it leaves filling the lobe the first
    left; a 5.26 + 5.23 M☉ pair at 902 d does it). A repeated envelope reaches the cap, which the
    suite asserts no pair does.
  - _Recycling_ (a new slow test over layer D and the census's layer-E pairs, read where the
    companion first is a remnant): the median period of pulsars beside a carbon–oxygen or
    oxygen–neon white dwarf or a neutron star is asserted in TLK12's 10–50 ms. **Finding for
    P11.T12**, quartiles (25 / 50 / 75%):
    - beside a CO/ONe white dwarf (241): field 9.1 × 10⁸ / 5.7 × 10⁹ / 1.0 × 10¹⁰ G, period
      5.0 / 24.7 / 66 ms;
    - beside a neutron star (178): field 1.1 / 2.1 / 4.7 × 10¹⁰ G, period 34 / 65 / 126 ms;
    - beside a helium white dwarf (39): field 8.3 × 10⁸ / 1.6 × 10⁹ / 2.3 × 10⁹ G, period
      3.6 / 7.1 / 14 ms.

    The periods are mildly recycled as TLK12 has it. The fields beside heavy companions lie below
    the ruling's computed 3 × 10¹⁰–10¹² G, by about 5 times for the white dwarfs (about 0.1 M☉
    accreted under m_B = 10⁻⁴ M☉, against TLK12's "a few 10⁻² M☉"). P11.T12's field check takes it.

  - _The golden, both rulings._ Against HEAD, 401 of the 1,000 digests move and no pair reaches
    the cap (0077 and 0911 did). Over ruling 129.4's golden, 132.3's end of the main sequence
    alone moves 248 (every carried main sequence that ends is handed on at τ = 1 exactly), the
    limit on transfer 83 more, and on wind accretion 88.
- **The centre's members gain companions here, and their count must be re-derived (ruling 144.4;
  lane `centre09b`, 2026-09-29; nothing moves now).** Plan 09's centre counts its members by the
  class device at their own present mass with no companions (P09.T26–T27): about 5.8 × 10⁷
  systems at a mean of 0.42 M☉ for the Milky Way's 2.5 × 10⁷ M☉, against 4.2 × 10⁷ at the nuclear
  disc's 0.585 M☉, which counts companions. That is right while members have none. When this plan
  gives centre members companions, it must re-derive the count from the cluster's mass with the
  companions included, or the cluster's mass grows by the companions' (×1.38 at the field's
  multiplicity). The field's multiplicity is wrong there anyway: the hard–soft boundary is
  `G m ÷ σ²` ≈ 0.1 au at σ ≈ 100 km/s, so nearly every binary is soft, and at 10⁵ M☉ pc⁻³ (about
  1 pc) evaporation (Binney and Tremaine 2008, §7.5.7, eq. 7.173) takes about 3 Gyr at 1 au, 0.3
  Gyr at 10 au and 30 Myr at 100 au, while at 10 pc a 10 au pair lasts a Hubble time. So inside
  about 2 pc companions wider than about 10 au are ionised, and outside most survive; the eventual
  count lies between 4.2 and 5.8 × 10⁷, nearer the lower by mass. The brainstorm's figure is now
  "4–6 × 10⁷" to cover both.
- **Re-test the kick law on the isolated neutron stars once this plan decides bound and unbound
  (ruling 147.2's risk; lane `kick147`, 2026-09-29; recorded, nothing changed).** Since ruling
  147.2 the kick law's rank table is built on every ordinary-mode neutron star with the
  companion-stripped mark applied (`ReferencePopulation::score`), and test 1 of
  `tests/stellar_kick.rs` asserts Disberg and Mandel's (2025) log-normal on the same set, because
  their young isolated pulsars are the single, merged and widely bound neutron stars and the
  stripped ones whose ordinary kick unbound the pair. The stripped ordinary-mode stars sit high (ln
  v about 6.0 against the whole mode's 5.56) only because the low mode's ramp takes the light
  stripped cores, and Müller et al. (2018) and Willcox et al. (2021), as Disberg and Mandel's §6
  reports them, argue that stripping may itself lower kicks. **At P11.T6 and T11**, when the
  engine decides which pairs a kick unbinds, re-test the log-normal on the unbound and single
  neutron stars only, and rule on the table's population again if they miss it.
- **Deviations in P11.T2.d, as built** (round 9c, `bin5b`, 2026-09-29; output moves, the bump
  batched into version 16). The code is a new `stellar/multiplicity/substellar.rs`, with
  `SystemHierarchy::with_outer_brown_dwarf` in `hierarchy.rs`,
  `MultiplicityModel::substellar_mass_ratio_slope` in `dist.rs` and the tag `system.substellar`
  (scope `System`) appended at the end of `domain_tags!`. `draw_hierarchy` draws the stars as
  before (`draw_hierarchy_with`, which the period correction's fit keeps reading, stars only) and
  then the companion.
  - _Where it goes._ Design note 15 says it "joins the hierarchy under the same stability test".
    It joins only as a new outermost orbit about the whole system: for a single primary, an orbit
    about the primary. Joining an outer member would raise that member's pair's μ, and so move a
    stellar orbit's semi-major axis at its drawn period, and joining inside the primary's pair
    would break the depth-first numbering (Design note 5's "a brown-dwarf companion last"). As
    built, every star, node mass and stellar orbit is the stellar draw's bit for bit, one node
    further on (a test over 10⁴ systems). The price is that a brown dwarf of a multiple system is
    circum-multiple, never about one component. **For the orchestrator to rule** whether it
    should also join an outer member.
  - _The decision_ is one mark at word 64n of attempt n against `substellar_companion_probability`
    (`SUBSTELLAR_ANCHORS`, linear in ln m, constant outside): 0.035 at 0.3 M☉ (Dieterich et al.
    2012, AJ 144, 64), 0.06 at 1 M☉ (Metchev and Hillenbrand 2009, ApJS 181, 62; Kiefer et al.
    2019, A&A 631, A125), 0.03 at 2.5 M☉ (Nielsen et al. 2019, AJ 158, 13) and 0.02 at 8 M☉ (no
    measurement). A research agent read the surveys; only the Sun-like anchor is measured over
    most separations, and the others are extrapolated. **Provisional.**
  - _The desert._ `SUBSTELLAR_DESERT_FACTOR` = 0.3 below `SUBSTELLAR_DESERT_PERIOD` = 10³ d, derived
    against the Sun-like period law from Grether and Lineweaver's (2006) < 1% inside five years
    (f < 0.75), Sahlmann et al.'s (2011, A&A 525, A95) 0.6% (f ≲ 0.45) and Kiefer et al.'s ≥ 2%
    inside 10 au (f ≈ 1 beyond 10³ d); defensible 0.2–0.5. **Provisional.** The thinning is a
    conditional draw, not a rejection: one mark picks the window below or above 10³ d by weights
    `f × share` and `share` of the period law inside the necessary conditions (outside the stellar
    root orbit by the criterion's smallest axis ratio, inside the tidal cut), and the period inside
    it by the mark's residual, so the decision's probability is the companion frequency.
  - _Tries._ Nine tries of seven words (the mark, the mass ratio, the eccentricity, three angles,
    the mean anomaly) on `system.substellar`, then the companion is dropped. The mass ratio is the
    stellar law's lowest segment, `q^γ` with Duchêne and Kraus's γ below 0.8 M☉ and
    `max(γ_smallq, 0)` above, on 13 M_J ÷ m₁ to 0.08 M☉ ÷ m₁; the eccentricity is the stellar law's at the period.
    The stripped mark does not bind it (`Innermost::Free`), and `ForcedMultiple`'s widest
    separation does.
  - _Counted as a star._ `SystemHierarchy::star_count`, `SystemStars::star_count` and the wire's
    `star_count` include the brown dwarf, so every body at the stellar level is counted and the
    summary's list of stars keeps its length: 1 to 5. `draw_star_count` reads the decision word for
    a system with no stellar companion, so a single star stays one word. The protocol's and the
    client's doc comments say 1 to 5. **For the owner:** the `GALAXY` list's `3 stars` and the
    `SYSTEM` readout then count a brown dwarf with the stars.
  - _Measured_ (10⁴ systems over the mass function at the Sun-like point): 404 brown dwarfs over
    14,400 stars, 0.0281 per star (the test's 0.02–0.06); of 10⁴ Sun-like primaries 570 have one
    (5.7%, against the anchor's 6%, the rest dropped by the test), 12 of them inside 10³ d (0.12%,
    under 1%). `all_stars_fraction_below` and its as-drawn form are pinned to the last bit at 0.5
    and 1 M☉ under Kroupa's function (0.766 322 810 095 879 and 0.767 809 616 117 806 below
    0.5 M☉).
  - _Tests._ `hierarchy.rs`'s T2.a–b property tests keep to the stars (`draw_hierarchy_with`);
    `substellar.rs`'s run the whole draw: the companion moves no star, the counts, the desert,
    the whole stability test and order independence with the companion, and the count-only draw.
    Acceptance also takes `cargo test -p hyperion-sim multiplicity::substellar`.
- **Deviations in P11.T7, as built** (round 9c, `bin5b`, 2026-09-29; output moves, the bump batched
  into version 16).
  - _The redraw_ is in `SystemStars::generate_with`: for a grid record under `Free`
    (`stellar::binary::carve::grid_redraws`; a feature member's binaries are plan 09's and
    P11.T8.f's), attempt n draws the hierarchy and each companion's `StarDraws::for_attempt(n)`
    (`SystemStars::at_attempt`), runs its pairs (P11.T11), and the first attempt whose pairs all
    pass `carved_class` is kept. `SystemStars::attempt` and `carved_pair` expose it. The primary's
    model is built once and never redrawn. The Type Ia carve (P11.T6) is not built, so only the
    four binary classes redraw.
  - _After eight carved attempts_ the system keeps its primary alone, at attempt 7, where Design
    note 9 keeps the last hierarchy with its innermost period moved out of the interacting range. A
    single star is never in a class, so the grid half of complementarity stays exact, and moving
    one period would need the engine run again with no guarantee. Unreachable in expectation
    (below 10⁻²⁸ a system at the measured carve rates).
  - _The brief's count._ The range brief (`draw_star_count`, P06.T38.e) ran no engine and read
    attempt 0, and `SystemStars::brief_at` reported the same first attempt's count, so that a row
    was the same whichever built it. For a redrawn system whose kept attempt has another star count
    the row then disagrees with the summary and `SystemStars::star_count`, about half of the
    redrawn systems. **Ruled 2026-10-21** (`decision-observed-class-findings.md` §A.2, item 2;
    P11.T11.a): the row keeps the first attempt's count, the engine runs only for the rows whose
    pair can have changed their primary, and every redrawn system is among them, so its row reads
    the kept system's primary with attempt 0's count. `SystemStars::brief_at`, the one brief, now
    counts the kept attempt's stars.
  - _`tables/binary.rs`_ holds `ClassShareTable`, `ClassShareRow` and the scratch `CLASS_SHARES`
    (Design note 13): the same hosts per solar mass formed in every population, scaled to the Milky
    Way fixture's formed mass, `MILKY_WAY_FORMED_MASS` = 9.376 × 10¹⁰ M☉ (its components' born
    systems times 1.0961 M☉, corrected from 0.957 by P11.T8.e's deferred findings), for 4.5 × 10⁶
    fast and 4.5 × 10⁶ slow accreting white dwarfs, 10⁴
    X-ray binaries, 9 × 10⁴ stellar mergers in the source horizon and 10 neutron-star mergers.
    Layer shares are a guess from the stars that make each class: accreting white dwarfs C 0.75, D
    0.25; X-ray binaries and neutron-star mergers E; stellar mergers A 0.1, B 0.2, C 0.5, D 0.15, E
    0.05. The header says provisional; it is not in `tables::MANIFEST`, which `hyperion-fit` writes
    from its lock file, until plan 15 has a task for it.
  - _The share matrix._ `FeatureShares::set_class_shares` stores, per population and stellar band,
    `Σ r m̄_f w_b ÷ S_b` (`class_share`), and `field_factor` is `1 − φ − class_share`; `Galaxy` sets
    `CLASS_SHARES` when it builds. The shares are about 4 × 10⁻⁴ of band C and 7 × 10⁻⁴ of band D,
    the largest (the accreting white dwarfs). Nothing reads `field_factor` into the fields until
    P09.T2.c, so the share matrix moves no output yet; the bump is the redraw's.
  - _Tests._ `binary::carve` holds a pinned carved system (candidate 21 of the test cell, 12 M☉ at
    30 Myr, an X-ray binary at attempt 0) and the forced contexts. The budget and the table are
    `galaxy::features::shares` and `tables::binary`, and the slow grid half is
    `tests/binary_carve.rs` (`--run-ignored`), so the acceptance takes those filters too.
  - _Measured_ (slow, `tests/binary_carve.rs`, 10⁵ grid systems stratified by layer; 2026-09-30):
    no kept system is carved, and none needs more than 3 attempts (attempts kept 99,756 / 238 / 6).
    Redrawn: A 0 of 30,000, B 0 of 20,000, C 22 of 20,000 (1.1 × 10⁻³), D 186 of 20,000 (9.3 ×
    10⁻³), E 36 of 10,000 (3.6 × 10⁻³). **A finding (provisional; ruling deferred):** the engine
    carves layers C–E some 3–13 times the scratch `CLASS_SHARES` give up (4 × 10⁻⁴ of C, 7 × 10⁻⁴
    of D), and about 5 × 10⁻⁴ of all systems against Design note 8's 10⁻⁴, nearly all of it X-ray
    binaries and accreting white dwarfs. The redraw is exact whatever the rate, but the budgets
    close only when the shares match what the grid refuses (P15.T10.b's fit, or P11.T8's counts).
- **Deviations in P11.T11, as built** (round 9c, `bin5b`, 2026-09-29; output moves, the bump
  batched into version 16).
  - _Which pairs run._ A pair of two stars (a `Pair` of two `Star` nodes, neither a brown dwarf) is
    run through the engine, from zero age to the pair's age at +H, and kept as a `PairTimeline`
    (`SystemStars::pairs`), only if it can interact by +H (`can_interact`, on the models' tracks)
    or a member has a remnant by then. Any other pair is two single stars on their orbit (Design
    note 7) in no class, whose timeline would be one detached segment of its models (a test holds
    that `evolve` gives it that): it keeps its drawn orbit, and skipping it keeps the engine off the
    great majority of pairs. A pair with a member that is itself a pair (a triple's outer orbit) is
    not run: its drawn orbit stands and its members follow their own timelines.
    The inner star is the engine's primary, so design note 16's pinned death also holds a massive
    inner star of a companion's subsystem at its single-star death, not only the system's primary.
  - _Tracks passed in_ (ruling 111.5). `StarModel` now holds its track as an `Arc<Track>`, and
    `evolve_with_tracks` (crate-private) takes the models' tracks; a pinned primary's full track is
    taken from its model only when that is built in full. A test holds every timeline equal to
    `evolve`'s, bit for bit. `stellar/binary_timelines` does not move.
  - _`SystemStars::state_at`_ returns a `SystemState`: each star's state from its pair's timeline
    or its own model, each pair's `PairState` (the engine's orbit, `None` once merged or unbound,
    or the drawn orbit; the pair's `BinaryClass`), the combined luminosity and the system's mass,
    summed in body order. Also `binary_state_at`, `system_mass_at` and `recoil` (the primary's
    pair's). A time past a timeline's end reads the star's own model.
  - _The summary._ `StarSummary::binary_class` is the pair's class, `None` for a star merged into
    its companion. A star its pair has changed is summarised from the pair's state: its remnant
    from its phase and mass, a neutron star's recycled pulsar from the timeline, its rotation
    without the terminal main-sequence state (the model's track is not the star's), and no
    `death_in_window` unless the timeline explodes it at its model's death age (a pinned primary's, design note 16), since the engine records a death without its kind. A merged-away star stays
    in the list as plan 06's `NoRemnant`, so the list keeps its length. The hierarchy in the
    summary is the drawn one; `state_at` has the orbits then. The server sends `binary_class`
    (`null` for none); the client's `BINARY CLASSES: NOT YET MODELLED` state gives way to `NONE`.
  - _The brief_ (`brief_at`, and the range brief) kept the primary's single-star state, so that a
    range row was the same whichever built it and the range brief stayed free of the engine. A
    primary that its pair has changed (an Algol's donor, a merger product) read so in the summary
    only. **Ruled 2026-10-21** (`decision-observed-class-findings.md` §A, a blocker: a row and the
    summary showed different classes on one screen): the brief must read the pair. P11.T11.a
    certifies the rows whose primary is certainly its own model, which keep plan 06's routes bit for
    bit, and runs the engine for every other (`BriefRoute::Paired`); `SystemStars::brief_at` is the
    summary's primary. See "P11.T11.a as built".
  - _The tidal radius and census fields._ `planetary::context` already reads the tidal radius at
    the hierarchy's system mass; plan 03's frame rule keeps the primary's mass, as it must before
    any hierarchy is drawn, which the tidal cut's half share covers. The bright exception is
    recorded in `MassFloor`'s doc (`galaxy/query/request.rs`).
  - _Plan 12's lens mass_ (`lensing::lens_mass_at`) reads a grid system's first-attempt single-star
    models (`stellar::system::first_attempt_models`), the range row's cost, not `SystemStars`: with
    the engine a lensing test that sums thousands of lenses ran for minutes. Its layer bound adds a
    brown dwarf's 0.08 M☉. **For the orchestrator to rule** whether lenses should take the engine's
    masses.
  - _Bench._ `benches/stellar.rs` gains `stellar/system_full`: `generate` over every system of the
    50 ly query about the Sun-like point, and over one system with an interacting pair. Not run in
    this lane (the machine is shared; `just bench` takes the heavy-test lock), so the figure is
    open.
  - _An engine case found here_ (`stellar/binary/star.rs`, `shaped_track_age`): a mass-changed
    (`Shaped`) accretor, 7.9 M☉ and 21.7 Myr younger than its pair, was read 46,000 years past its
    own track's death, which tripped the track's range check in debug builds. Release builds held it
    at the track's last age already; the hold is now explicit for `Shaped` members, so debug and
    release agree and no golden moves. **A finding (provisional; ruling deferred):** the engine's
    detached step does not always end a segment at a shaped star's own death. One more instance
    (ruling p11-t4k-faults, 2026-10-06): a capped timeline's last segment, stretched to the age
    asked, reads its shaped member past that member's death (layer-E prior pair 8002 of
    `binary_classes`' sampler; see "P11.T4.g's finding C2" below).
  - _Measured_ (slow, `tests/binary_system.rs`, 2026-09-30; every figure provisional, rulings
    deferred):
    - The bright exception: 4 of 86,185 old-thin-disc layer-A and -B systems (4.6 × 10⁻⁵), none of
      the young disc's 310, the thick disc's 3,403 or the halo's 102: under 10⁻³ (asserted).
    - Rucinski's contact binaries (ruling 114): 1.1 × 10⁻⁴ contact pairs per main-sequence star
      fainter than M_V = +1.5, against 1/1,000–1/250, **ten times low** (0 in layer A, 5 in B, 23 in
      C, 16 in D).
    - Massive stars with their companions (ruling 140.9): 8 M☉ and up rise ×1.52 (0.00866 → 0.0132
      per M☉ formed), 15 M☉ and up ×1.52 (0.00371 → 0.00565), at the top of the ruling's ×1.3–1.5:
      the tracer-terms star formation rate and the core-collapse rate it re-checks are then about
      ×1.5 their primaries-only values.
    - 2.5–8 M☉ stars with their companions (ruling 141.7): 0.0447 per M☉ formed against Kroupa's
      0.0409, +9.2%, inside the ruling's 10%: the delay-time distribution stays per M☉ formed.
    - The stripped mark (ruling 123.5), 4,000 primaries of 8 M☉ and up at 60 Myr: of 1,753 marked,
      1,408 (80%) are stripped by transfer or an envelope and not merged before their deaths, and
      294 (17%) merge; of 986 unmarked with the innermost orbit in the merger band, 783 (79%) merge.
    - The stripped share per exploding star (ruling 137), companions' collapses included: 2,595 of
      5,071 hydrogen-poor (0.51, counted as a naked helium star just before the supernova or an
      envelope under 0.1 M☉), against 0.28–0.40.
    - Not measured here: ruling 140.5's M4 (a cluster's members, P11.T8.f) and ruling 147.2's
      re-test on unbound and single neutron stars (the kick law's reference population, not the
      system stage).
- **Status of `bin5b` at the 2026-09-30 wrap-up (uncommitted, in `target/lanes/integ` on 872704e).**
  - P11.T2.d, T7 and T11: code and tests built; the new slow tests (`tests/binary_carve.rs`,
    `tests/binary_system.rs`) pass on the current code. `GENERATOR_VERSION` not bumped (the v16
    batch). Goldens partly blessed at 15: `rng/tags`, `stellar/hierarchies`, `stellar/summaries`,
    `planetary/systems/hierarchical_triple` and the server's `systems_in_range_briefs` moved; the
    second bless pass (`every_golden_file_carries_the_current_version`) was not re-run.
  - P14.T32's `hierarchical_triple` (`0x4200_2cb2_0000_0003`) now has a bound brown dwarf (4
    bodies), which failed `pinned_ids_satisfy_their_own_predicates`. Resolved at the version-16
    integration: the golden systems' predicates count only `SlotKind::Star` slots as stars, and a
    brown dwarf's orbit about the system is no stellar pair in their separations.
  - Open: the `system_full` bench is written but not run; `just ci` not run (single combined gate).
- **Added by rendering plan R03's R03.T3, by agreement (R03 Design note 8).**
  `stellar::multiplicity::star_states_at(h, t, out: &mut Vec<(BodyId, SystemPosition,
SystemVelocity)>)` in `stellar/multiplicity/positions.rs`: `star_positions_at`'s walk with each
  star's velocity relative to the barycentre beside its position, the positions bit for bit
  `star_positions_at`'s (tested), the velocities the time derivative of the positions (tested by
  central differences). `star_positions_at` is untouched and no golden moved.
- **Fixed after P11.T11 (2026-10-03, found by rendering plan R06.T5.c): the common envelope and
  the merger recursed without end on a held bare core.** Ruling 129.4c's guard in
  `Engine::common_envelope` sends a Frozen donor with no binding energy to a merger
  (`coalesce(None)` → `mix`), but `mix`'s fallback sends any collision involving a giant-like star
  back to a common envelope, with the same state, so a held EarlyAgb bare core (M = M_c = 4.88 M☉)
  touching a 12.65 M☉ main-sequence star (record 0x81fd865fd000000f of seed 0x0926_0000, bulge,
  layer E) recursed until the stack overflowed, in `SystemStars::generate` and so in every path
  that generates a system's stars (scene, system summary, observed range queries, planetary
  context, the sky's census). The existing 129.4c test passed only because its companion was a
  neutron star, whose arm of `mix` comes first. Fix: the guard calls `mix_with(Envelope::Spent)`,
  which merges by the collision matrix (BSE §2.7.3, M₃ = M₁ + M₂; Table 2 gives (5, 1) → 5), and an
  engine flag `in_common_envelope`, set while a common envelope resolves, keeps any merger reached
  from inside one from entering another, as BSE's `comenv` never calls itself (`debug_assert` on
  re-entry). **No generator-version bump**: output moves only for inputs that aborted before (the
  determinism audit traced every path into `mix` and `common_envelope`; no golden moved), and the
  new golden `stellar/held_bare_core_merger` pins the record's stars at the epoch. **Open,
  upstream, routed to the orchestrator:** the science check finds the held state itself
  inconsistent: `die`'s pinned hold (`supernova.rs`) takes the phase and the 1,054 R☉ radius from
  the single-star track and the mass from the binary, so a star stripped to its core is held as an
  EarlyAgb supergiant with no envelope, where Hurley, Pols and Tout (2000, §6) make it a naked
  helium giant of 0.6–3 R☉; `integrate` returns a death stop before its `Stop::Stripped` check on
  the same step; and `frozen_structure` takes the core radius as 0.1 R (105 R☉ here, against
  R_HeGB's 0.6–3 R☉, uncited). With a correct state the pair would stay detached and the main-
  sequence star would overflow its lobe instead. Fixing it moves generated timelines (a bump) and
  touches ruling 129.4a/c, so it waits on the owner.
- **P11.T4.g as built** (Phase J lane, 2026-10-03; ruling p11-stripped-core with the owner's leans;
  goldens blessed at version 19 for the version-20 batch, which P14 Phase J's T46.f/T47.d commit
  bumps).
  - _The hold_ is `Engine::hold` (`supernova.rs`): a carried star's state is
    `Track::structure_at(last_living, M)`, which is `Member::evaluate`'s for a `Shaped` member read
    at the track's age itself (adding and removing the offset could land an ulp on the death); a
    star on its own track keeps `Track::state_at` bit for bit, its core radius from
    `own_structure_at`. A structure with no envelope goes through the new
    `Engine::stripped_member_at(i, track_age)` (`stripped_member` at the engine's age is that at
    `age − offset`), which returns `None` where there is no envelope to lose; then the member is
    frozen as before. `Remains::Collapse` gains `core_radius`, its core's structure's.
  - _Marked stars_ (`marks.rs`) are frozen with a core radius of zero: they are never evolved, and
    nothing reads it.
  - _The golden._ `stellar/binary_timelines` moves in 225 of its 1,000 digests (118 with a new
    segment count). With one change at a time on the new engine: 107 by the hold (R and L at the
    binary's mass for the enveloped holds the ruling found slightly wrong), 6 more by the transfer
    strip, 113 more by the detached stop order, 0 by the core radius. No other golden moved:
    `stellar/held_bare_core_merger` is renamed `stellar/held_bare_core_helium_star` with its test.
    The record's epoch is now two runaway neutron stars (1.485 and 1.372 M☉): the primary's
    supernova at 15.896 Myr disrupts the pair, where the old engine merged it into one.
  - _The example_ runs through `SystemStars::generate` in `tests/stellar_system.rs`, where the
    regression already was, rather than as a rebuilt `BinaryInput`. Between 15.69 Myr and the
    collapse `swell` turns the fed helium star into a core-helium-burning giant with a thin
    envelope again and again (about every 0.03 Myr), each stripped back at once by the transfer
    strip, so the test allows such a giant with M > Mc at each segment's start beside the helium
    phases. R stays under 3 R☉ throughout. `swell`'s core is the finding left open (its measured
    consequence, ruling p11-t4k-faults: "P11.T4.g's finding C2" below).
  - _The invariant_ (`check_no_bare_giant`, in the 60-pair and 10³-pair suites) checks M > Mc,
    the engine's own test, not M > Mc + 10⁻⁹: a donor's wind or transfer can leave an envelope of
    10⁻¹² M☉ at a step. It checks at each segment's start and at the knots of a carried star's mass
    path, not between them: inside a step the core may outgrow the mass until the next step strips
    it, as in BSE. It checks only stars the binary carries (`Shaped`): plan 06's own track ends its
    thermally pulsing AGB at M = Mc. A held member's Rc is checked against sse's values (0,
    R_ZHe(Mc), 5 R_WD(Mc), each held to R; core-helium burning skipped, its τ not being kept); the
    ruling's "R ≤ R(track at its own mass)" is not checked, since `Frozen` holds no track.
  - _The stop order test_ (`a_bare_star_at_its_phase_boundary_is_stripped_first`) builds the
    boundary case: a 5 M☉ star carried 10⁻⁷ M☉ above its core 10 yr before the end of its gap,
    whose core grows 4 × 10⁻⁷ M☉ in those 10 yr while the wind takes 10⁻¹⁰, so no strip is
    predicted; it fails with the old order. The pin case is not built: it is the same branch.
  - _Statistical checks_ (slow, all pass): ruling 137's hydrogen-poor share of core collapses
    0.511 (0.51 before; the expected rise of 0.1–0.3 points did not show at this precision);
    123.5's marked-stripped 1,407 of 1,753 (80.3%) and merged 295 (16.8%); `binary_carve` passes;
    the 10³-pair invariants pass; the R06 census (`a_hundred_thousand_systems_live_and_die_in_order`)
    passes.
  - _Science check findings._ Citations corrected: the core-radius rule is HPT §6.3 (after
    eq. 105) and SSE/BSE `hrdiag`, not BSE §2.7.1; the M ≤ Mc rule is HPT §6 and `hrdiag` as
    `evolv2` calls it, not BSE §2.8. **Open, for the owner:** on the early AGB the sources give
    Rc = min(R_HeHG(Mc, Lx, R_ZHe(Mc), L_THe), R_HeGB(Lx)) (HPT §6.3 after eq. 105; `hrdiag`
    kw = 5), not R_ZHe(Mc) as sse's `core_radius` and the ruling's item 3 say: it grows with L to
    2.4 R_ZHe at 10⁵ L☉ for a 4.88 M☉ core. It feeds the held EAGB stars' Rc (the common
    envelope's core test and tides), though it moved no golden digest here. Also open: the strip
    runs after `contact_check` in a detached step, where `evolv2` strips before its Roche and
    collision tests (small: a bare carried star's radius is near its helium star's).
  - _Version 20's early-AGB core radius_ (ruling p11-stripped-core, amendments 1 and 2,
    2026-10-04). Version 20 ships with Rc = R_ZHe(Mc) on the early AGB, a known departure. P11.T4.h
    (below) builds the sources' rule for version 21.
- **P11.T4.h as built** (Phase J lane, 2026-10-04; ruling p11-stripped-core, amendments 1 and 2).
  The early AGB's core radius and its small-envelope remnant at SSE's τ. **Built for version 21,
  committed with its goldens re-blessed at version 20 and held out of integration** until the 20 →
  21 bump lands with it (with P14.T47.e, `decision-r07-earth-albedo.md`; P11.T4.g's precedent).
  - _The rule_ (HPT §6.3 after eq. 105, eqs 84–88; SSE `hrdiag` kw = 5, lines 728–736; `star`).
    The remnant is the naked helium star of the helium core, `Mc,He`, at Lx = L_THe (L_rel ÷
    L_THe)^τ while τ < 1, then L_rel. L_rel is equation 84's relation at the carbon–oxygen core.
    Its radius is R_HeGB = min(R₁, R₂). τ = 3 (t − t_BAGB) ÷ (t_n − t_BAGB), with t_n SSE's nuclear
    end at the current mass (`EarlyAgb::nuclear_end`). That is when the thermally pulsing AGB's
    relation (A_H,He, from `tscls(13)` and L_DU; for type 5 SSE takes Mt itself, without
    third dredge-up) would bring the core to Mt, capped at `tscls(14)`. `tscls(14)` is when the core
    reaches `Mc,SN`: on the early AGB's relation if `Mc,SN` ≤ `Mc,DU`, otherwise on the pulses'
    at (`Mc,SN` − λ `Mc,DU`) ÷ (1 − λ), and no earlier than t_BAGB. τ is 0 from 100 M☉, where
    SSE's t_n is helium ignition.
    - **Deviation from `star.f` as written:** Mt is held to at least `Mc,BAGB`. SSE's type 5
      never sees Mt ≤ `Mc,BAGB` (`hrdiag` 393–396 makes the star a naked helium star first). The
      track evaluates such a star on its way to the envelope's loss, and there the literal rule
      (t_n ≤ t_BAGB below `Mc,DU`, so τ = 0) stepped τ from ≥ 1 to 0, and the wind with it.
    - That step hung the R06 census and filled the machine's memory: plan 06's envelope
      integrator has no knot cap past its grid (plan 06's Risks; the record is
      0x61f85aa800000001, a 0.84 M☉ companion stripped by its wind on the early AGB). With the
      hold, the census passes in 183 s at about 8 MiB peak.
    - `stellar_system.rs` `a_companion_stripped_by_its_wind_on_the_early_agb_has_a_fate` pins the
      record, and `the_nuclear_end_is_sses` checks that t_n and τ have no step at `Mc,BAGB`.
    - `EarlyAgb` gains `pulse_times` and `t_mc_max`.
    - `track/model.rs` has `early_agb_core(phase, helium, clock, mt)` (and `…_at_tau`). It is
      shared by `early_agb`'s remnant and by `binary::core_radius`'s EAGB arm, unconditionally.
    - `EARLY_AGB_REMNANT_BLEND` is removed. It was the first third of the engine's own EAGB span,
      and SSE's t_n spans the thermally pulsing AGB too.
    - Against SSE's published landmarks, t_n at constant mass is `tscls(14)` to 10⁻¹².
    - At the base of the AGB, Rc = R_ZHe(Mc), where core helium burning leaves it. It rises across
      the phase, to 150 R☉ for 5 M☉ and 3.3 R☉ for 8 M☉ by the phase's end.
    - The science check (against `star.f`, `hrdiag.f`, `zfuncs.f`, `evolv1/2.f` and `comenv.f`)
      found no departures.
  - _The gate, BSE §3.2's cataclysmic variable._ Both tests pass
    (`binary::tests::the_papers_cataclysmic_variable_reproduces_its_sequence`, `classify`'s
    `the_papers_cataclysmic_variable_is_one`). **At the first common envelope (78.914 Myr) τ =
    0.5579.** The giant's Rc is 0.942 R☉ against the core's lobe of 1.904 R☉ on the orbit the
    envelope leaves (a_f = 4.868 R☉), and the core would fill the lobe from τ = 0.6742. The margin
    is thin: 0.12 in τ. A primary that entered the envelope later on its early AGB would coalesce
    (a single 6 M☉ star's early AGB ends at τ = 0.76). The test logs these figures and asserts Rc <
    lobe. With the engine's own blend (the parked WIP), Rc was 69.5 R☉ there.
  - _Goldens_ (`golden_diff.py --base 97c969c`: 28 with changed values, one new, header at 20).
    - New: `stellar/early_agb_remnant`
      (`track::binary::tests::the_early_agb_remnant_at_sses_tau_is_pinned`). It pins t_n, τ, Lc and
      Rc bit for bit at three masses and metallicities, at two masses each, at five points of the
      phase. No older golden samples a thin early AGB.
    - `stellar/binary_timelines`: 961 of 1,000 digests (23 with a new segment count). Most of
      that is the digest hashing each track's full `Debug`, which now prints the two new
      `EarlyAgb` fields. With the tracks' `Debug` left out, 299 pairs move:
      - 115 by the remnant blend alone, none with a new segment count;
      - 251 by the core radius alone, all 23 segment-count changes (tides read R − Rc, the
        common envelope's coalescence test reads Rc);
      - 67 by both.
    - `stellar/summaries`: one death time, 3 × 10⁻¹⁴ relative (a star with a thin envelope on its
      early AGB), from the remnant blend.
    - The galaxy chain, at the last bits, from the remnant blend alone (measured: the core radius
      alone moves none of it). `fates::mean_present_mass` reads plan 06's tracks, so the mean
      system mass moves by about 8 × 10⁻¹⁴, and with it the system count and the population, gas,
      black-hole and cluster masses (≤ 5.5 × 10⁻¹²). Downstream steps amplify that continuously:
      up to 3.5 × 10⁻¹⁰ in `global_list/orbit` after 9,114 steps, 10⁻¹⁰ in `global_list/dwarfs`
      and 2–3 × 10⁻¹¹ in the server's expected counts and the fields' deep tails. Before the
      `Mc,BAGB` hold, τ's step had moved `galaxy_class_table` by up to 3.4 × 10⁻⁹; it is 5.5 ×
      10⁻¹² now. No line count changed outside `binary_timelines`. Moved:
      - `galaxy_params`, `galaxy_fields`, `galaxy_bounds`, `galaxy_map`, `galaxy_potential`,
        `galaxy_handle`, `galaxy_class_table`, `galaxy_velocity`;
      - `galaxy/features/{cells,centre,centre_members,members}`,
        `galaxy/global_list/{dwarfs,orbit}`;
      - `gas/{extinction,field,map,params,sightlines}`;
      - `catalogue_classes/supernova`, `placement/substellar`, `planetary/context`, `query/range`;
      - the server's `galaxy_parameters`, `systems_in_range` and `systems_in_range_briefs`.
    - So T4.h also moves plan 06's single-star output, not only the binary engine's.
  - _Two other plans' tests at their rounding floor_ (orchestrator's rulings, 2026-10-04). The
    galaxy's last-bit change tipped them; their safety checks and the code they test are unchanged:
    - `galaxy::potential::monopole::tests::the_table_holds_the_gaussians_mass_and_density`
      (plan 09). At 2 × 10⁵ ly ΔM ÷ M ≈ 3 × 10⁻¹⁰ over h = 10⁻⁴, so one ulp of ln M is about
      2 × 10⁻⁵ of noise, and the check went from 1.7 × 10⁻⁶ to 1.16 × 10⁻⁵ against 10⁻⁵. Beyond
      10⁵ ly it now takes the Richardson-extrapolated difference at h = 4 × 10⁻³ (6 × 10⁻⁷ at base
      and here), with the tolerance kept.
    - `tests/galaxy_bounds.rs` `envelopes_never_exceed_their_bounds` (plan 02's P02.T8.a).
      Changes are in the tightness half only:
      - The normal range allows 4 |ln corner| ε beyond 10⁻¹²: a k-ulp disagreement in the exponent
        is k |x| ε relative, and `BOUND_MARGIN` leaves 0.9 × 10⁻¹³. It reached 1.08 × 10⁻¹² at
        ln corner = −634.
      - The subnormal range allows a disc 2⌈n0⌉ units beyond its 64: each path rounds the
        subnormal factor once before × n0. It reached 81 units for the nuclear disc, n0 = 105, at
        3.5 × 10⁻³¹¹. Since 2026-10-12 it applies in both halves (plan 02's Risks, "P02.T8.a's
        subnormal check, either way").
      - Pointers are in plans 02's and 09's Risks.
  - _Tests added_ (`agb.rs`):
    - `the_nuclear_end_is_sses`: SSE's landmarks; t_n falls with the mass; the pulses' relation
      reaches max(Mt, `Mc,BAGB`) at t_n; no step at `Mc,BAGB`.
    - `a_supernova_early_agb_ends_at_its_nuclear_end`: 10–25 M☉ reach τ = 3 at the end; for the
      floored 60 M☉ at Z ≤ 10⁻³, t_n comes after the end; from 100 M☉, τ ≡ 0.
  - _Tests added_ (`track/binary.rs`): `the_early_agb_core_radius_is_the_helium_stars_at_sses_tau`.
    The remnant a hair above the core has Rc's radius, Rc = R_ZHe at the base, Rc rises, and it
    stays under the bound.
  - _Invariant._ `check_no_bare_giant` brackets a frozen EAGB member's Rc by the helium giant's at
    its brightest (`early_agb_core_radius_bound`). The held state keeps no τ to check exactly. The
    bound assumes the carbon–oxygen core inside the helium core, which the 1.05 floor breaks at
    60 M☉ and Z ≤ 10⁻³ at constant mass. No held star has met that case.
  - _Slow suites_ (run capped, all pass):
    - `binary_system`: ruling 137's hydrogen-poor share of core collapses 0.511 (0.511 at T4.g);
      123.5's marked-stripped 1,408 of 1,753 (80.3%) and merged 294 (16.8%).
    - `binary_carve` passes, and so do the 10³-pair invariants.
    - The R06 census passes in 197 s.
- **P11's protostar mergers and build-age dependence, fixed** (Phase J lane, 2026-10-05; rendering
  plan R06's tables, `decision-r06-tables.md`, "For plan 11"). Built for version 21, committed with
  its goldens re-blessed at version 20 and held out of integration until the 20 → 21 bump lands
  with it, P11.T4.h and P14.T47.e.
  - _The protostar mergers._ `evolve.rs`'s `arrival`, where the engine starts stepping, read each
    star's main-sequence start from its track's built segments only. A pair run to an age before a
    star's arrival had none for that star and was stepped from age zero, where the protostars
    (about 10⁻³ M☉ each at the onset) overfill a close orbit: it merged them at once into a
    0.01 M☉ star on the cooling fits (their floor), M_V 17.53, beside a `NoRemnant`. Run to a later
    age, the same pair read back as two protostars.
    - The fix keeps the convention (no star interacts before both have arrived) and makes the
      arrival independent of the build: `Track::main_sequence_arrival` (`sse/track.rs`) is
      `main_sequence_start` where the main sequence is built, and otherwise the same age from the
      build's own law (`phases::main_sequence_start_age`), bit for bit
      (`a_track_built_short_of_its_main_sequence_knows_its_arrival`).
    - The pre-test (`can_interact`) is now false before both stars have arrived, where a star's
      largest radius is its contracting one, so such a pair is not run at all.
    - _Physics._ A convention, as in the codes plan 11 follows. BSE starts both stars on the
      zero-age main sequence (Hurley, Tout and Pols 2002, §2.8), as COMPAS does, and the drawn
      orbits are those observed about main-sequence primaries, a zero-age population (Raghavan et
      al. 2010; Duchêne and Kraus 2013; Sana et al. 2012; Moe and Di Stefano 2017, §2). What the
      pre-main sequence does to a pair is already in them: close pairs form wider and are brought
      in then (Bate, Bonnell and Bromm 2002; Moe and Kratter 2018), and those that merge while
      embedded (Stahler 2010; Tokovinin and Moe 2020) are counted as single stars, so merging the
      drawn pairs whose contracting stars overfill their orbits would count those mergers twice.
      Before the arrival the stars are shown on the drawn orbit, overlapping it where they
      overfill it, and the drawn orbit holds their final masses while they accrete.
    - _Rates_ ([Fe/H] −0.5, the fit's sampler, 2,000 systems a bin; systems holding a 0.010 M☉
      star): before, C bins 0–8: 6, 15, 25, 23, 14, 9, 3, 8, 4; D bins 0–6: 13, 29, 43, 28, 7, 3,
      2; E bins 0, 2, 4: 0, 6, 2. After: none. The repro systems (D cell 80, [Fe/H] 0:
      0x621459680000005c, …90, …91) are protostars, each its own model's.
  - _The build-age dependence._ `evolve(input, u₁)` and `evolve(input, u₂ > u₁)` now agree bit
    for bit at every age to u₁ for every pair the pre-test passes at u₁. _(Strengthened by
    P11.T4.j:)_ a pair the pre-test passes over at u₁ shows no interaction before u₁ in a run to
    any later age (stable transfer, a common envelope, contact or a merger, before the pair's
    first supernova; a passed-over pair's supernova is P11.T10's, finding F3). Four causes, all
    fixed:
    1. The arrival above. It also made whole histories differ for massive primaries whose
       companion's main sequence was built in one run and not the other.
    2. The last step was cut at the run-to age and joined to its knot linearly, where a later
       run's whole step was. Now no step depends on the run-to age (`StepLimit::new` takes none):
       the step that reaches or passes it is the last, and what it lands on lies beyond the
       timeline (`integrate`, `transfer_phase`); the contact phase's knots run to its
       coalescence. Every step is held to `LONGEST_STEP_YEARS`, 10⁹ yr, which the run-to age
       once bounded (two white dwarfs 1 au apart would otherwise step 10¹⁷ yr).
    3. The orbit before the engine's start lay on a path from age zero to the first step, and a
       star below 0.1 M☉'s mass path likewise. Now the drawn orbit stands to the start
       (`OrbitPath::fixed_until`) and the engine's paths begin there.
    4. A track the engine rebuilds (`after_boundary`'s gap, `main_sequence_star`) was built to a
       reach guessed from `main_sequence_start` + `main_sequence_lifetime`, which at 3–8 M☉ falls
       short of the track's own gap by 1.6 × 10⁴–1.8 × 10⁵ yr (0.15% of the main sequence; a
       finding for plan 06). A run whose age fell in that shortfall either stopped on the track's
       last boundary 4,096 times, to its cap, its stars frozen, or, where the gap was not built at
       all, placed the star at its track's age zero, a protostar beside its companion's remnant
       (the determinism audit's sweep: 42 of 2,317 runs to just past an event, in 8 of 60 pairs).
       A later run went on. Now `track_reaching` builds again, past the track's end while the
       phase sought is not in it, then from the placement.
    5. A track built to end within the look-ahead resolution of `phase_ahead` (4 ε of the age)
       past the run-to age had no next segment for a step starting there, and would stall to the
       cap at a handful of representable ages, which the cut at the run-to age had masked. Every
       track the engine reads is now built 16 ε of the age past it (`reach_margin_years`,
       `Engine::reach_span_years`), which moves no state.
    - _Measured after events_ (`a_hundred_timelines_run_to_just_past_their_events_are_the_same`):
      100 pinned-sample pairs, each run to 10⁻³, 1, 10², 10⁴ and 10⁶ yr past every segment start
      of its run to 1.5 × 10¹⁰ yr: all 3,461 runs the pre-test passes agree with it bit for bit.
    - _Measured_ (4,000 sampled close pairs, each run to an age log-uniform in 10⁵–1.6 × 10¹⁰
      yr and to up to four times it): before, 1,335 pairs had stars that differed before the
      earlier age and 1,461 differed among those the pre-test passes there; after, none of the
      latter. 15 with differing stars and 259 with differing orbits remain, all passed over by
      the pre-test at the earlier age (below).
    - _At the system level_ (the R06 probe, `probe_v20.rs::causality`: a fit system rebuilt
      with its bin's upper age and read back; [Fe/H] −0.5, 400 systems a bin): before, C bin 4
      3, C bin 19 0, C bin 10 0, D bin 3 3, D bin 16 5, E bin 10 30; after 0, 0, 0, 0, 4, 14.
      What remains is not build-age dependence: a record rebuilt with another age at the epoch
      is another system. Its carve (design note 8) is judged at its epoch age, so it may take
      another attempt and other companions (E bin 10: 11), and a supernova places its stars on
      their orbit through the epoch age (BSE appendix A1; D bin 16: 4, E bin 10: 1). Two in E
      bin 10 are the pre-test's blind spot. Further bins: C 15, 22, 24: 0, 1, 0; D 10, 20, 23:
      0, 6, 5; E 6, 12, 14: 0, 24, 45, all carve or supernova phase.
  - _Ruled (decision-p11-channels, 2026-10-06): T4.i and T4.j._ The two items it ruled on:
    - **The pre-test's blind spot** (design note 7). `can_interact` reads the drawn orbit, so a
      pair whose orbit magnetic braking (BSE eq. 50), tides or gravitational radiation shrink into
      contact before the run-to age, without its stars reaching the drawn orbit's lobes, is passed
      over: two single stars on the drawn orbit. A run to a later age, which the pre-test passes,
      shows the contact before the earlier age. 4 of 10³ pinned-sample pairs
      (`a_thousand_timelines_are_the_same_whatever_age_they_are_run_to`), e.g. 1.04 + 0.45 M☉ at
      a = 3.75 R☉ (P = 0.69 d), in contact by braking at 2.25 Gyr; the sample is weighted against
      this channel (11% of its primaries are Sun-like, 14% of its periods under 1.3 d, 21% of its
      ages over 1 Gyr). In the field it is BSE's whole W UMa channel (Stępień 2006): every
      convective-envelope pair under P ≈ 1.2–1.5 d reaches contact in the engine within 10 Gyr
      (science check, from eq. 50 at locked spin), and while its primary is on its main sequence
      the pre-test skips it. A likely, perhaps the main, cause of the contact binaries' tenfold
      deficit against Rucinski (P11.T11's Risks). Pairs passed over also keep the drawn orbit
      where the engine would widen it by wind or circularise it (to Δa/a ≈ 1 and Δe ≈ 0.08 in the
      sample). Options:
      - (a) A decay-aware pre-test (the science check's): a_min(t) = [a₀⁵ − 5 (C_mb + C_gw a₀)
        t]^⅕ from eq. 50 at locked spin with R = R_max(until) and the zero-age envelope, braking
        only above 0.35 M☉, eq. 48 for gravitational radiation, a (1 − 3 J_spin ÷ J_orb)⁻¹ spin
        reservoir and a tidal spin-up allowance; the pair interacts if a_min (1 − e) is within
        the lobe test. For 1 + 0.8 M☉ it passes P₀ ≤ 0.64 d at 1 Gyr and ≤ 1.22 d at 10 Gyr, a
        small extra cost. My lean.
      - (b) Run every pair under a fixed period (about 2 d), at any age: simpler, costlier.
      - (c) Keep it and record it.
    - **Both arrivals** (P06.T15.b's convention, kept here). The engine waits for the later
      star's arrival, so a massive primary whose low-mass companion arrives after the primary's
      main sequence never interacts: no common envelope on its giant branch, and its supernova
      leaves the pair on the drawn orbit. A companion arrives too late below 0.29, 0.62, 0.99,
      1.19, 1.58, 1.81 and 2.25 M☉ for primaries of 4, 5, 8, 10, 15, 20 and 40 M☉ (Z = 0.02;
      science check). That is the classic progenitor space of neutron-star and black-hole
      low-mass X-ray binaries through a common envelope (Kalogera and Webbink 1998), and of
      post-common-envelope white dwarfs with M dwarfs from 4–7 M☉ primaries, so the channel's
      yield is zero; and such a pair is carried bound through a supernova that should unbind it.
      Measured: 42 of 1,846 sampled pairs that can interact in their primary's life (26 of 777
      from 8 M☉) have a companion arriving after 90% of it. The science check rates it must-fix,
      pending the owner. Its recommendation, BSE-faithful: start at the first arrival, and carry
      a star that has not arrived as HPT's zero-age main-sequence star of its mass, its clock held
      at τ = 0 until its own arrival, for every interaction test (Roche lobe, collision, common
      envelope, the supernova's orbit, tides, braking), shown on its own pre-main-sequence track
      until the pair touches it (Hurley, Tout and Pols 2002, §2.8; Kalogera and Webbink 1998,
      §1; Moe and Di Stefano 2015 observe B stars with pre-main-sequence companions at 3–8.5 d).
      It moves many massive pairs' histories, the carve and the classes.
  - _Tests added._ `binary::tests`:
    - `a_pair_run_short_of_the_main_sequence_stays_two_protostars` (2.27 + 2.21 M☉ at 1 d, to
      0.4 Myr: one detached segment, two protostars, each its own track's, the drawn orbit,
      equal to a run to 10⁸ yr; it failed before with the merger at zero age);
    - `a_track_built_short_of_the_pairs_age_is_built_again` (8.26 + 7.92 M☉ at 2.31 d to
      37.085 Myr: no cap, equal to a run to 90 Myr, and so are runs to just past each of its
      events to 40 Myr; it capped before, and placed the primary at its track's age zero just
      past its main sequence's end);
    - `a_rebuilt_track_reaches_the_pairs_age` (`track_reaching` at both call sites' placements,
      for a 5 M☉ track whose gap the guess falls short of);
    - `a_timeline_is_the_same_whatever_age_it_is_run_to` (60 pairs) and, slow,
      `a_thousand_timelines_are_the_same_whatever_age_they_are_run_to` (10³: 372 run at both
      ages, bit for bit; 624 passed over, whose stars on their own tracks agree to the later
      run's first event; 4 missed interactions, under the 2% the test allows in this sample);
    - `a_timeline_run_to_just_past_an_event_is_the_same` (8 pairs) and, slow,
      `a_hundred_timelines_run_to_just_past_their_events_are_the_same` (above).
    - `sse::track::tests::a_track_built_short_of_its_main_sequence_knows_its_arrival`.
    - `tests/stellar_system.rs` `young_pairs_whose_protostars_overfill_their_orbits_stay_protostars`
      (the three repro systems).
  - _Goldens_ (`golden_diff.py --base 1845d20`: two moved, none new, header at 20).
    - `stellar/binary_timelines`: all 1,000 digests, no segment count. The digest hashes each
      segment's paths' `Debug`, which now carries the drawn orbit's `FixedOrbit` and paths that
      begin at the engine's start, not at zero, and run past the run-to age. Compared by their
      states alone at the digest's 257 even ages (698 pairs' stars move there):
      - before both arrivals the orbit is the drawn one (it was reconstructed from the axis at
        the protostars' masses: up to the whole period at age zero);
      - in the first engine step the orbit is interpolated from the start (about 10⁻¹² of a);
      - at 1.2 × 10¹⁰ yr, in the last step, uncut, stars move by up to 2 × 10⁻⁴ (the
        interpolation across the step), and elsewhere mostly by units in the last place, where
        the 10⁹-yr cap or the uncut step moved the knots of a long segment (224 sampled states by
        more than 10⁻⁶);
      - two double black holes (pairs 309 and 604) merge by gravitational radiation 0.05–0.95%
        earlier, their only moved segment boundaries: the cap gives their long inspirals more
        steps, nearer Peters's time (309: 8.977 → 8.892 Gyr, Peters 8.76–8.78 Gyr; 604: 9.067 →
        9.062 Gyr, Peters 9.026 Gyr). No supernova moved.
    - `stellar/summaries`: two black holes of one system (mass, core, R and remnant mass) by one
      unit in the last place, from the uncut last step.
    - Nothing else moved: plan 06's single stars, the galaxy chain and the planetary and server
      goldens read no engine state these changes touch.
  - _Slow suites_ (run capped, all pass): `binary_system` (ruling 137's hydrogen-poor share
    0.511; 123.5's marked-stripped 1,408 of 1,753, merged 294; contact pairs 1.13 × 10⁻⁴ per
    faint main-sequence star, unchanged); `binary_carve`; the 10³-pair invariants; the two new
    slow tests; the R06 census (`a_hundred_thousand_systems_live_and_die_in_order`, 234 s).
  - _Reviews._ Science check: the citations hold (HTP 2002 §2.8; Moe and Di Stefano 2017 §2;
    Bate, Bonnell and Bromm 2002; Moe and Kratter 2018), the convention is the defensible choice
    against merging, worded as a convention; fixed: the test's arrival times (5.1 and 5.5 Myr,
    not 7) and the step cap's doc; the two findings above are its. Determinism audit: the
    fallback placement at track age zero and the look-ahead stall (both fixed above), and a test
    of the windows after events (added); no streams, draws, caches or summation orders. Rust
    review: units in the new names (`Years` for the arrival and the fixed orbit's age), one
    `FixedOrbit` for the drawn orbit and its age, the fallback placement, summaries, and the
    contact phase's end for a contact that never coalesces; all fixed.
- **P11.T4.i as built** (Phase J lane, 2026-10-06; ruling p11-channels, §2). The engine starts at
  the first arrival on the main sequence. **Built for version 21, committed with its goldens
  re-blessed at version 20 and held out of integration** until the 20 → 21 bump lands with it,
  P11.T4.h, 9a0950e's fixes and P14.T47.e.
  - _The rule, as built._
    - `evolve.rs`: `arrival` is the least of the members' `Track::main_sequence_arrival`, no later
      than `until`. `interacts` reads each star's largest radius at the held age below, which is a
      late star's zero-age radius. `own_members_with` builds a track (or rebuilds a given one) to
      max(until, `sse::main_sequence_start`) plus `reach_margin_years` of that.
    - `star.rs`: `arrival_ahead_years` and `engine_track_age_years`, the track age held to no less
      than the arrival. `Member::evaluate` reads at that age, and so does `Member::radius` through
      it, so the proxy is bit for bit `own_structure_at(arrival)` at τ = 0. `Member::state_at` is
      unchanged.
    - `rlof.rs` `carry` reads the held age: a `Track` member before its arrival becomes
      `MainSequence { mass, tau: 0 }`.
    - `common_envelope.rs` `main_sequence_left`: a `Track` member before its arrival has its
      whole main-sequence segment left, from its arrival, not the time to it. A contact reads it,
      but every interaction `carry`s its members first, so no run reaches this arm; a unit test
      pins it.
    - Reviewed and unchanged:
      - `phase_ahead`'s boundary at the arrival: a segment ends there, and the shown star switches
        to its main sequence;
      - the detached step's phase share, which is the proxy's kind over the contraction's span;
      - `Engine::new`'s spins, which read the proxy's structure at the start, so a late star
        starts at HPT's zero-age spin (eqs. 107–108) at its zero-age radius;
      - `supernova.rs`, which reads the pair's masses only;
      - `stripped_member`, which no pre-arrival member reaches.
    - **Deviation (beyond the ruling's list):** `Member::mass_at` reads the held age too. The
      contraction keeps the final mass, so the bits are the same as before. It is held so that the
      engine's masses and a carried star's mass agree by construction.
    - **Known, negligible:** a held member's zero-age wind (`detached.rs` `rates`) still takes
      orbital and spin angular momentum while its mass is held. It is ≲ 10⁻¹⁰ M☉ yr⁻¹, over at
      most the companion's arrival.
    - `galaxy/displaced/binarity.rs` `largest_radius` reads a companion at max(age, its arrival),
      on a track built to its main sequence's start. Only `interacting_periastron` and
      `interacting_share` read it. The stripping table reads the primary's radii only:
      `just fit stripping` writes "body unchanged", and `just fit-check` passes (12 fresh, 0
      failures).
    - `sse::main_sequence_start` equals `Track::main_sequence_arrival` bit for bit (now asserted in
      `a_track_built_short_of_its_main_sequence_knows_its_arrival`): a late star's track is always
      built past the age the proxy reads.
  - _Tests_ (`stellar/binary/tests.rs`; the first five fail on the old engine):
    - `a_late_star_is_its_zero_age_self_to_the_engine`: a 1 M☉ star from 0.5 Myr to its arrival.
      `evaluate`, `radius` and `mass_at` are its structure at the arrival, bit for bit, and
      `state_at` is the track's pre-main-sequence state.
    - `a_late_star_is_carried_at_zero_age`, split from the above for Clippy's line limit.
      `main_sequence_left` is the whole main-sequence segment. `carry` at 13.5 Myr gives a
      `MainSequence` at τ = 0 of the track's mass. The start is the 15 M☉ primary's arrival.
    - `the_engine_starts_at_the_first_arrival`: 5 + 1 M☉, arrivals 0.81 and 37.1 Myr.
      - `arrival` is the minimum.
      - At 1.6 Myr the companion is 2.09 R☉ contracting, against 0.89 R☉ at zero age. At 7.6 R☉,
        which only its contracting radius would reach, the pair is passed over.
      - At 0.95 of the companion's zero-age reach (3.35 R☉), inside the primary's reach too, the
        pair is stepped from the first arrival and merges in its first steps.
    - `a_late_companion_meets_its_primarys_envelope`: 15 + 1 M☉ at 1,200 R☉.
      - A common envelope comes before plan 06's pinned death at 14.32 Myr, and the collapse is
        recorded there.
      - The companion, arriving at 37 Myr, is shown before the main sequence until the envelope.
      - From the age the pre-test first passes to the envelope, runs to three ages between the
        arrivals equal the run to 50 Myr, bit for bit (the determinism audit's direct case).
    - `a_late_companions_supernova_is_applied`: 20 + 1 M☉ at 1,200 R☉, with and without kicks.
      - The envelope ejects at 8.89 Myr, to 4.0 R☉.
      - The collapse at 9.87 Myr, to a 4.61 M☉ black hole, is recorded and applied.
      - Without a kick, Blaauw's criterion (BSE A1 with v_k = 0, r = a) gives bound, and the
        collapse does lose mass.
      - **Deviation:** the ruling's "wide orbit the primary's giant reaches" is taken at an orbit
        the giant does fill, about half its drawn reach. At 0.9 of that reach the wind widens the
        orbit faster than the star grows, the pair is never touched, and the engine records no
        collapse at all (finding F7 below). So the test cannot hold there.
    - Build-age suites:
      - `any_age_over` adds an age uniform between the arrivals for every pair with two, drawn on
        a stream of its own, so the samples are unchanged. It counts the first ages and the
        between-arrivals runs apart, and keeps the 2% bound over the first ages.
      - `check_after_events` adds the first arrival plus 10⁻³, 1, 10², 10⁴ and 10⁶ yr, and
        halfway.
      - None of the fast suites' pairs passes the pre-test between its arrivals; the slow ones do
        (below).
    - `a_rejuvenated_accretor_leaves_its_main_sequence_once`: pair 0077 now leaves at 1,052.889
      Myr (1,052.655 before). It is stepped from the primary's arrival, 7 Myr before the
      companion's, and its knots move. Re-pinned.
    - Kept, unchanged in form:
      - `a_pair_run_short_of_the_main_sequence_stays_two_protostars`;
      - `young_pairs_whose_protostars_overfill_their_orbits_stay_protostars` (doc reworded);
      - the BSE reference binaries;
      - `the_threshold_is_can_interacts_boundary`.
  - _Goldens_ (`golden_diff.py --base 3a52ca8`: two moved, none new, header at 20).
    - `stellar/binary_timelines`: 655 of 1,000 digests, every run pair with two different
      arrivals. 595 have one more segment, the detached boundary at the later arrival.
    - Compared by segment kinds, boundaries and supernovae, with the later arrival's split merged
      back (`.git/rm23-scratch/p14j/t4i/compare_phys3.py`):
      - 345 identical, and no passed-over pair moved.
      - 59 pairs (5.9%) whose first interaction or supernova now comes before the later arrival,
        the channel T4.i opens: 15 with a new sequence of kinds, 4 with a new segment count, and
        40 with their boundaries moved (39 by more than 1%).
      - 596 others move through the earlier start alone: tides, winds and braking act on the
        proxy from the first arrival. Massive pairs' arrivals are 0.1–3 Myr apart; a low-mass
        companion's are up to 500 Myr. Of these:
        - 22 change their kinds, mostly a supernova's bound or unbound outcome flipping with the
          orbital phase at the explosion, which a 10⁻⁶ change in the orbit moves (pairs 0010 and
          0031);
        - 28 change their segment count and 2 their supernova outcome;
        - boundaries move by ≥ 1% in 40 (e.g. pair 0036: transfer at 77.1 Myr, not 81.2),
          10⁻⁴–10⁻² in 121, 10⁻⁶–10⁻⁴ in 184, and less in 199.
      - **Against the ruling.** It expected "only pairs whose interaction or supernova falls
        before the late arrival, a few per cent". Those are the 59. The rest's moves come from the
        earlier start's evolution: larger than expected, but none is a new channel.
    - `stellar/summaries`: one system, C 0x42002cb200000000. Its 1.56 M☉ primary is a
      carbon–oxygen white dwarf at the epoch, whose mass moved by 2.5 × 10⁻⁶ through its pair's
      earlier start.
    - Nothing else moved: not the galaxy chain, nor the planetary or server goldens.
  - _Statistics._ Slow and capped.
    - The channels probe is the ruling's `zz_p11ch.rs` `channels`, adapted to the committed
      engine and given a counter of each late pair's primary supernova
      (`.git/rm23-scratch/p14j/t4i/zz_p11ch_t4i.rs`). It was run on 3a52ca8's engine and on
      T4.i's. It reproduces the ruling's T4.i column (`channels_q2.log`) class for class in
      layers C, D and E. Against the ruling's expectations:
      - **Fake LMXBs.** Layer-E late pairs reaching a Roche-lobe LMXB with no primary supernova
        applied: 137 → 6. Symbiotic: 264 → 34. The rest are F7 and F8.
      - **Real common-envelope LMXBs.** Late pairs reaching one with the supernova applied:
        Roche-lobe 10 → 45, symbiotic 10 → 23. By class, the late pairs' Roche-lobe LMXBs are
        NS/BH 16/67 and the symbiotic ones 12/46 (the ruling's 83 and 58).
      - **The bound share after the primary's supernova:** 2,300 of 4,764 (48.3%) → 2,360 of
        5,457 (43.2%), as ruled. For late pairs, 46 supernovae (11 bound) → 741 (53).
      - **Layer D:** dwarf novae 365 → 394 (+8%), nova-likes 11 → 23 (×2.1), magnetic 165 → 177,
        AM CVn 134 → 138. Of its 391 late run pairs, 79 → 349 interact. Layer C does not move.
      - **Double neutron stars:** `binary_classes` has 112 bound in 12,000 (114 before; the
        window is 6–144), 64% at e < 0.3, and 23 merging, about 26 Myr⁻¹ by VG18's yield against
        Pol et al.'s 28–72.
    - Recycled pulsars' medians (`binary_classes`):
      - beside a carbon–oxygen or oxygen–neon white dwarf: 242, at 27.7 ms and 6.70 × 10⁹ G;
      - beside a neutron star: 176, at 70.3 ms and 1.99 × 10¹⁰ G;
      - beside a helium white dwarf: 42, at 8.7 ms and 1.64 × 10⁹ G.
    - `binary_system`:
      - ruling 123.5's marked primaries: stripped 1,407 of 1,752 (80.3%), merged 300 (17.1%);
      - the merger band merged 815 of 986 (82.7%);
      - ruling 137's hydrogen-poor share 0.506 of 5,116 core collapses;
      - contact pairs 1.13 × 10⁻⁴ per faint main-sequence star, unchanged (that move is T4.j's).
    - `binary_carve`:
      - redrawn: C 20, D 137, E 41 (19, 149, 37 before), within Poisson;
      - pairs through the engine: C 3,268, D 11,749, E 8,554.
    - The 10³-pair invariants pass.
    - `a_thousand_timelines_are_the_same_whatever_age_they_are_run_to`:
      - first ages: 376 run at both ages, 620 passed over, 4 missed (372, 624 and 4 before);
      - between the arrivals: 34 run at both ages, 678 passed over, 9 missed. All 9 are pairs
        under 1.4 d that braking or tides now bring into contact or a merger from the first
        arrival: the drawn-orbit pre-test's blind spot, which T4.j removes.
    - `a_hundred_timelines_run_to_just_past_their_events_are_the_same`: 3,504 runs compared just
      past events, and 13 between the arrivals.
    - The late thresholds (`late_thresholds`) are the ruling's table to three figures.
    - The R06 census passes in 188 s under the heavy lock (234 s at 9a0950e, unlocked).
  - _Gate._
    - fmt and Clippy pass, over the workspace.
    - The capped workspace bless under `just _locked` passes (3,651 tests), and so does the
      non-bless gate (3,651 passed, 704 s).
    - `cargo nextest run -p hyperion-sim -E 'test(binary::)'` passes, as do the slow binary
      suites above.
  - _Reviews._
    - Determinism audit: no must-fix. Applied:
      - the direct between-arrivals comparison;
      - the separate counts, with the 2% bound kept over the first ages;
      - `sse::main_sequence_start` pinned to the arrival;
      - the stale "both arrivals" comments.
    - Rust review: applied the units in the helpers' names (`_years`), the stale comments, the
      `main_sequence_left` test, intra-doc links, `lobe_fraction`'s unit, and the tests' messages
      and claims.
    - Science check:
      - It confirmed the citations (HTP 2002 §2.8; COMPAS, Riley et al. 2022 §3.2; SEVN, Iorio et
        al. 2023 §2.1; Dunham et al. 2014), the thresholds, and the Blaauw test's criterion and
        mass accounting.
      - Fixed: `arrival`'s doc wrongly said only a late star's zero-age overfill interacts between
        the arrivals. The thresholds' metallicity, [Fe/H] 0, is now given, and the 20 M☉ one is
        marked as resting on the arrival law's Kelvin–Helmholtz extension (nearer 2 M☉ in MIST).
      - **The late companion's true radius** as its primary leaves the main sequence is 1.0–4.5
        times its zero-age radius (Baraffe et al. 2015 against Tout et al. 1996): 1.2–2 for the
        0.5–1.4 M☉ companions of 10–20 M☉ primaries, and up to 3.4 for 0.1–0.4 M☉ beside 15–20 M☉.
        The ruling's "1.3–2" holds only for the LMXB progenitors. The doc carries the measured
        range: the proxy understates coalescence at a common envelope's exit most for the
        lightest companions. For the orchestrator.
  - _Findings, not this task's (for the orchestrator; the science check confirms both readings;
    both fixed by P11.T4.k, rulings p11-supernova-pins and p11-t4k-faults):_
    - **F7. An untouched pinned primary collapses without a record.**
      - A primary pinned to plan 06's collapse (design note 16) that is still on its own track at
        its death gets no supernova record, and its collapse does not act on the orbit.
      - The step lands on the death exactly, and `Stop::Pinned` wins there. `pinned_collapse` then
        reads the member's structure at the pin, which is the track's remnant, and takes it as
        nothing living. `current(0)` is the remnant's mass there too.
      - E.g. 17 + 12 M☉ at 3,300 R☉ and 25 + 20 M☉ at 3,500 R☉, circular at [Fe/H] 0 and median
        draws, ride their primary's collapse on the pre-collapse orbit. Kick-free, A1 would widen
        the first ×7 or unbind it, and a kick nearly always disrupts it.
      - It affects every run pair whose primary is untouched at its death, late or not.
      - Likely fix: read the living check and the mass from the last living state, as `die`
        does. It moves output: the bound shares, the HMXBs, "bound NS/BH + MS".
    - **F8. A pinned primary stripped just before its pin is held as its remnant.** At 20 + 1 M☉
      and 1,680 R☉, the common envelope at 9.8665 Myr (the pin is at 9.8701 Myr) leaves a
      `Frozen` member shown as a 3.93 M☉ black hole. No collapse is recorded.
      `Remains::Collapse`'s core is documented as the last living state. The hold or the strip
      reads a remnant there.
- **P11.T4.j as built** (Phase J lane, 2026-10-06; ruling p11-channels, §3). The pre-test bounds
  the engine's own orbital decay. **Built for version 21, committed with its goldens re-blessed at
  version 20 and held out of integration** until the 20 → 21 bump lands with it, P11.T4.h,
  9a0950e's fixes, P14.T47.e and P11.T4.i.
  - _The rule, as built._
    - `evolve.rs` `interacts`: nothing before the first arrival; then the lobe test on the drawn
      orbit (`reaches_lobe`, over `largest_radii_rsun`; the same bits as before), and otherwise
      `detached.rs` `decay_reaches(input, members, start_years, until_years, radii_rsun)`, the
      ruling's items 1–7. The constants: `DECAY_PIECES` = 4 and `DECAY_SAFETY` = 1.25 (the
      ruling), with the engine's own `MAGNETIC_BRAKING`, `MAGNETIC_BRAKING_FLOOR`,
      `GRAVITATIONAL_WAVE_RATE`, k′₂ and k′₃. Hut's f₂ and f₅ are now shared with the tide
      (`hut_f2`, `hut_f5`, the same expressions, the same bits).
    - The switches: braking needs `magnetic_braking` and `tides` (the orbit feels braking only
      through the tides), the spins' reservoir `tides`, W `gravitational_radiation`.
    - F1's label (`supernova.rs` `Engine::die`): an orbit a non-sudden death's `lose_mass` unbinds,
      both stars left, is `Disrupted { by }`. The docs of `SegmentKind::Disrupted` and
      `quiet_kind` say so. The physics (instantaneous loss at a white dwarf's birth, ruling
      129.4a) is unchanged, for its own ruling.
    - `binarity.rs`: `interacting_periastron` and `interacting_share` are documented as the lobe
      part of `can_interact`'s test; `the_threshold_is_can_interacts_boundary` asserts "just
      inside passes `can_interact` and the lobe test", "just outside fails the lobe test"
      (`lobe_reached`, `#[cfg(test)] pub(crate)`). The stripping table does not move (it reads
      the primary's radii only).
    - The test hook: `evolve_past_the_pre_test` (`#[cfg(test)]`), through `run_pair`'s
      `PreTest::Past`.
    - The build-age suites' "missed interaction" is now the ruling's (`interaction_before`): a
      stable transfer, common envelope, contact or merger leaving one star, before the age and
      before the pair's first supernova (F3). Their allowances are zero.
  - _Deviations from the ruling's text and its prototype (`probe-engine.patch`)._
    - **The pieces are fixed to the track's segments.** Each segment is cut into 4 equal pieces
      whatever the span, then clipped to it, where the prototype cut [t₀, u] at the segment
      starts. So the braking integral only grows with u. The passes differ by 4 of 18,000
      (sample 0: 2,262 against 2,258); samples 1 and 2 are the probe's to the pair.
    - **The core term.** The ruling's "k′₃ Mc Rc² at their largest" is read where each segment
      opens in the span and at u (`largest_core`), and the total is capped at k′₃ m R² (Rc ≤ R).
      Reading it so needs no more: I ≤ k′₂ m R² + Mc (k′₃ Rc² − k′₂ R²), so the core adds nothing
      while Rc ≤ √(k′₂ ÷ k′₃) R ≈ 0.69 R, a giant's whole life (science check: holds). The
      prototype left the term out.
    - **The coarse filter in two steps**, for its cost on giants: first with I ≤ k′₃ m R² for a
      star past its main sequence (no structure read), then with the core read, then the braking
      integral. Off the main sequence a piece reads no structure (share 1); on it, the structure
      at its start. Built at first with the core read before any coarse step, and with a
      structure read on every piece, the giants' sample cost about three times more (unlocked);
      now 12.5 µs a pair under the lock (below).
    - `decay_reaches` takes the lobe test's radii, computed once.
  - _Tests_ (`stellar/binary/tests.rs` unless said):
    - `the_decay_bound_never_passes_over_an_interaction` (slow): the ruling's three samples
      (`bound_conservative`'s, rebuilt as `decay_sample`), 6,000 pairs each, against
      `evolve_past_the_pre_test`. No miss. Also asserted: no `Merged` segment with both stars
      present, and every pass at the pair's age passes at 1.6 × 10¹⁰ yr.

      | Sample                       | lobe test passes | engine interacts | lobe test misses | pre-test passes | misses | passes without interaction |
      | ---------------------------- | ---------------- | ---------------- | ---------------- | --------------- | ------ | -------------------------- |
      | 0, braking-enriched          | 1,190            | 1,613            | 530              | 2,262           | **0**  | 542                        |
      | 1, the lane's sampler        | 2,449            | 2,347            | 36               | 2,576           | **0**  | 91                         |
      | 2, giants near the threshold | 1,152            | 501              | 160              | 2,761           | **0**  | 1,449                      |

      The ruling's figures (first-arrival column) to the pair, but for sample 0's 4 extra passes.

    - `a_thousand_timelines_are_the_same_whatever_age_they_are_run_to` (slow): first ages 392 run
      at both, 608 passed over, **0 missed** (376, 620, 4 at T4.i); between the arrivals 60, 661,
      **0** (34, 678, 9). The 13 misses are gone.
      `a_timeline_is_the_same_whatever_age_it_is_run_to` (60 pairs) asserts zero too.
    - `a_hundred_timelines_run_to_just_past_their_events_are_the_same` (slow): 3,763 runs just
      past events and 30 between the arrivals agree.
    - `a_braked_pair_is_run_before_its_contact`: 1.04 + 0.45 M☉ at a = 3.75 R☉ (P = 0.689 d),
      [Fe/H] −0.7 (Z = 0.004), median draws: inside its lobes on the drawn orbit, passed at
      2.0 Gyr; transfer from the primary at 2.158 Gyr, contact at 2.216 Gyr, a ≈ 2.3 R☉ before
      it; a run to 2.0 Gyr is the run to 3 Gyr there, bit for bit. (At Z = 0.02: 2.631 and
      2.719 Gyr.)
    - `the_pre_test_only_widens_with_age`: the 60 pairs and four pinned massive wide pairs at 48
      ages and their own: a pass stays a pass; `can_interact` equals `can_interact_with_tracks` on
      full tracks and on tracks built to 1.5 × 10¹⁰ yr (the determinism audit's check).
    - `a_wide_pair_is_still_passed_over`: 1 + 0.8 M☉ at 10⁴ d fails at 13.8 Gyr. The bound's P₀
      boundary for a circular 1 + 0.8 M☉ pair ([Fe/H] 0, median draws) is **0.732 d at 1 Gyr and
      1.537 d at 10 Gyr**, against the science check's 0.64 and 1.22 d at locked spin alone (its
      own closed form with the reservoir and 1.25: 0.71 and 1.40 d); the lobe test alone, 0.295
      and 0.544 d.
    - `the_bound_follows_the_engines_switches`: the braked pair fails without braking or tides; a
      0.3 + 0.3 M☉ pair at 0.2 d (below the braking floor) passes at 13.8 Gyr by gravitational
      radiation alone, merges at about 3.6 Gyr in the engine, and fails without it.
    - `a_giants_tidal_capture_is_run`: 2 + 0.2 M☉ at 1.2 × `interacting_periastron`, circular
      (P ≈ 2,000 d): a common envelope on the thermally pulsing AGB at 1.502 Gyr, the orbit shrunk
      by tides before it; a run to 1.5 Gyr agrees.
    - `a_white_dwarfs_birth_that_unbinds_the_orbit_disrupts_it`: the ruling's F1 trace (10.2 +
      7.88 M☉, 9,373 d, e 0.45, median draws), past the pre-test: `Disrupted { by: Secondary }`
      at 43.87 Myr, both stars present, no merger age. It fails on the old label.
    - `binary_system`'s Rucinski check (below).
  - _Goldens_ (`golden_diff.py --base ce69992`: one moved, none new, header at 20).
    - `stellar/binary_timelines`: **21 of 1,000 digests**, every one a pair the bound now passes
      that the lobe test did not (each from one segment to 2–15); 979 identical, so no run pair
      moved:
      - 3 braked into transfer: 0240 (0.87 + 0.60 M☉, 0.72 d: transfer at 1.131 Gyr, contact at
        1.165), 0349 (0.82 + 0.39, 0.51 d: transfer at 334 Myr, merger at 354 Myr) and 0873
        (0.93 + 0.52, 0.99 d: transfer at 5.970 Gyr, contact at 6.027);
      - 14 evolved without interacting: wide pairs with a giant (11, P 1,188–9,582 d) and three
        short ones braking short of contact by 12 Gyr (0730, 5.81 d; 0790, 1.57 d; 0961, 2.18 d);
      - 3 wide massive pairs (0330, 0480, 0782) unbound by the secondary's supernova. Their
        pinned primary's untouched collapse leaves no record (F7);
      - 1 (0030, 8.18 + 2.36 M☉, 3,657 d) unbound at 40.67 Myr by the primary's oxygen–neon white
        dwarf's birth: F1's new label, `Disrupted { by: Primary }`.
    - The ruling expected about 20 digests: the braked contacts plus pairs now evolved without
      interacting, and F1 "a few, if any". As expected.
    - Nothing else moved: not `stellar/summaries`, the galaxy chain, nor the planetary or server
      goldens.
  - _Statistics_ (slow, capped; against the ruling's §1.2 and §3.3).
    - `binary_system`, Rucinski (Finding F4's definition, asserted 10⁻³–4 × 10⁻³): contact pairs
      per main-sequence star of the same M_V over +1.5 < M_V < +5.5, the pair by its combined
      M_V, **2.84 × 10⁻³ (1/352)**, against the ruling's estimate of 3 × 10⁻³ and Rucinski's
      about 1/500. By bin (+1.5–2.5, 2.5–3.5, 3.5–4.5, 4.5–5.5): 0, 3.15, 2.48 and 3.41 × 10⁻³
      against his 1/662, 1/892, none and 1/425. All contact pairs per main-sequence star of
      +1.5 to +7.5: 2.12 × 10⁻³ (the ruling's 2.1 × 10⁻³); per one fainter than +1.5: 2.85 × 10⁻⁴
      (1.13 × 10⁻⁴ before, ×2.5; the ruling's 2.9 × 10⁻⁴). Contact pairs in layers A–D: 0, 10,
      65, 21 (0, 5, 23, 16), the ruling's to the pair.
    - `binary_system`, marks: stripped 1,407 of 1,752 (80.3%), merged 300 (17.1%), the merger band
      815 of 986 (82.7%), ruling 137's share 0.506 of 5,120 collapses: the ruling's T4.i + T4.j
      figures. The F1 relabel moves none of them.
    - `binary_carve`: redrawn C 20, D 137, E 41; pairs through the engine A 12, B 90, C 3,326,
      D 11,757, E 8,556 (T4.i: 1, 8, 3,268, 11,749, 8,554; the ruling's 12, 89, 3,324, 11,757,
      8,556).
    - `binary_classes`: DNS 112 (in 6–144), 64% at e < 0.3; recycled pulsars' medians unmoved.
    - The R06 census (`a_hundred_thousand_systems_live_and_die_in_order`) passes in **195 s**
      under the heavy lock (188 s at T4.i under the lock; 234 s at 9a0950e, unlocked): +4%, the
      ruling's "a few per cent".
    - **The pre-test's cost**, its tracks built (an uncommitted scratch copy of the gate's
      samples, one thread, best of 3, under the heavy lock; provisional): **1.24, 1.16 and
      12.5 µs a pair** in samples 0, 1 and 2, of which the lobe test alone takes 0.58, 0.83 and
      0.98 µs: the bound adds 0.66, 0.33 and 11.5 µs. The ruling measured 0.7–2 µs on
      main-sequence samples and 15–16 µs on giants.
    - **Benches** under the heavy lock, against ce69992's binaries (provisional):
      `binary/binary_evolve/algol` 26.05 → 26.01 ms and `…/cataclysmic_variable` 12.29 →
      12.30 ms; `binary/distribution` 183 → 191 sample pairs passing the pre-test, median 4,289 →
      4,067 µs, 99th percentile 17.95 → 17.83 ms; `stellar/system_full` over the 50 ly query's 917
      systems 346.8 → 350.0 ms (+0.9%, 382 µs a system), and the interacting pair 4.07–4.14 →
      4.08 ms.
  - _Gate._
    - fmt and workspace Clippy pass.
    - The capped workspace bless under `just _locked` (a nested `--unit` scope, 10G): 3,656 of
      3,657 pass, the one failure the known bless-mode race
      (`every_golden_file_carries_the_current_version`). Then the non-bless run: **3,657 passed**,
      745 s.
    - The slow binary suites (`binary::`, `binary_system`, `binary_carve`, `binary_classes`),
      capped: 11 passed, 305 s. The census as above.
  - _Reviews._
    - Rust review: must-fix applied (units in the new names: `start_years`, `until_years`,
      `offset_years`, `radii_rsun`, `largest_radii_rsun`, `p_c5`); should-fix applied
      (`can_interact`'s one-sentence summary, `own_members_with` private again, tests of the
      switches and of a giant's capture, the clock taken out of the gate test, which the rules
      forbid in tests: the timing above came from an uncommitted scratch copy under the lock);
      considered and applied: no `Vec` in `largest_core`, readability renames, a test doc's
      comparison.
    - Determinism audit: no must-fix. Applied: the equality of `can_interact` across track builds
      (should-fix), "widens with age: tested, not proven", the widening check in the slow gate,
      the capture test's run to an earlier age, `Disrupted`'s doc. Noted: the braking floor read
      on the drawn mass (a star keeps its track's mass before the first interaction).
    - Science check: the algebra, units, constants, HPT §7.2, Rucinski's bins and order, and the
      P₀ boundaries confirmed. Applied: the eccentricity wording (e can grow under tides for a
      star above about 1.3 Ω_eq; the bound still holds for the engine's Roche test at a, but not
      provably in Φ or for a periastron collision), the winds' wording (below), "A3–K5" for the
      +1.5 to +7.5 range, Rucinski's citation and pooled figure, the F1 test's wording.
  - _Findings, for the orchestrator (not this task's):_
    - **The wind's spin is not bounded** (science check, should-fix pending a ruling). A locked
      star's wind carries off 2/3 ṁ R² Ω (HPT eq. 110), which the tides restore from the orbit:
      for a giant heavier than its companion near its lobe, the drain beats the Jeans widening
      (the lobe shrinks 0.09–1.9% per 1% of mass lost at q = 3–10). The ruling's "winds only widen
      the orbit" is therefore not a proof; the bound holds through the reservoir's slack (k′₂ m
      R_max² against k′₂ (M − Mc) R²) and the zero-miss gate. Options: add (2/3 − k′₂) ΔMᵢ
      R_max,i² Ω_c to S (the probe's wind-spin variant: 0 misses, up to 2.9× the passes), or keep
      the doc's statement. Built as ruled, with the doc saying so. The reservoir is also counted
      once, where a star whose I falls and rises (the flash, a blue loop) could draw it twice.
      _Ruled (orchestrator, 2026-10-06):_ T4.j's bound is kept as built in version 21, and the
      missing wind-spin term goes into P11.T4.l, the deferred bump batch's task, so that the bound
      becomes provable (T4.l's block, "The wind-spin term").
    - **The ruling's "F0–K" for +1.5 < M_V < +7.5** is A3–K5 (Pecaut and Mamajek 2013, ApJS 208,
      9, extended in Mamajek's online dwarf table, v2022.04.16: A3V M_V 1.70 to K5V 7.28; the
      paper's own table has no M_V).
      _Ruled (orchestrator, 2026-10-06):_ the label is corrected to A3–K5; the channels ruling's
      table carried "F0–K".
    - **Rucinski's shape.** His 1/500 is the scaling his bins are consistent with; pooled over his
      tables the four bins give about 1/750, and the engine's 2.84 × 10⁻³ is 1.4× and 2× those.
      The engine has no contact pair in +1.5 to +2.5, his best-populated bin (18 of his 26
      systems). For the braking law or the contact lifetime (ruling §3.2), not the pre-test.
      _Ruled (orchestrator, 2026-10-06):_ the empty +1.5 to +2.5 bin points at the braking law or
      the contact lifetime, and is an input to the queued binary-population calibration
      investigation (P06, P08, P11, after the 20 → 21 bump), beside F1's physics, F9–F12, F14 and
      the wind-spin term.
    - **F7 reaches more pairs.** The bound runs wide massive pairs whose giants' reservoir reaches
      their threshold; three of the 21 golden moves are such pairs whose pinned primary's
      untouched collapse is not recorded (F7). T4.j runs +6–10% of prior pairs in C–E (ruling
      §3.1), so F7's fix matters more after it.
- **P11.T4.k as built** (Phase J lane, 2026-10-06; rulings p11-supernova-pins and p11-t4k-faults).
  Every collapse in a run pair is applied once, from the star's last living mass. **Built for
  version 21, committed with its goldens re-blessed at version 20 and held out of integration**
  until the 20 → 21 bump lands with it, P11.T4.h, 9a0950e's fixes, P14.T47.e, P11.T4.i, T4.j and
  the Bond albedo.
  - _The rule, as built._
    - F7 and the carried tie (`supernova.rs`): `Engine::pinned_collapse` reads member 0 through
      `own_death_now(pin age)`, which finds the pin's own track at its death: a track (own or
      carried) whose death's age on the track is the pin's and falls at the engine's age, both to
      the clock's resolution (`evolve.rs` `clock_resolution_years`, 4 ε of the age, which
      `phase_ahead` now shares). A `Member::Track` there explodes from the death's progenitor mass
      and stays its own track, placed with `offset_for`; a `Member::Shaped` is read on its closed
      forms at `last_living` at its carried mass. Plan 06's remnant is capped at the mass before
      (`held_to`).
    - F8 (`sse/track/binary.rs`): `Remains::Collapse` is renamed `Remains::Ended`; every
      helium-star arm of `remains_at` goes through `stripped_to`, which returns `Ended` for a
      track dead from its start (`Track::is_remnant_from_its_start`), with `LastLiving`'s state and
      core radius. `common_envelope.rs` `stripped_member_at`: `Ended` dies at once through `die`,
      or is the pinned primary's `Frozen` hold; a debug assertion keeps a dead helium star from
      being placed alive.
    - A (`rlof.rs` `transfer_phase`): a step whose limit is `Stop::Death` or `Stop::Pinned` skips
      the detachment test; after its stop, `end_without_a_living_donor` ends a transfer whose
      donor has nothing living. A debug assertion: no transfer step starts from a donor that is
      neither living nor a white dwarf.
    - C (`common_envelope.rs` `contact_phase`): the knots stop at a pin inside the contact; the pin
      is acted on only before the pair's age, with `contact_until` cleared.
    - The backstop (`evolve.rs` `Engine::run`, `pin_due_now`): before each phase a pin due at the
      engine's age is acted on; a pin behind the engine's age is debug-asserted against, naming the
      pair's composition and draws.
  - _Deviations from the ruling's text._
    - **The carried tie's mass before** is the landing step's carried mass (`mass.last()` of the
      restarted path, the path's at the pin), as `Engine::die` reads a carried star's, not the
      path's at `last_living`. The two differ by the wind over 10⁻¹² of the age (pair 0446: within
      10⁻¹²; up to about 3 × 10⁻¹¹ relative for the other carried pins). The living test is read at
      `last_living` on the closed forms, as ruled.
    - **`own_death_now` checks that the track is the pin's**: its death's age on the track equals
      the pin's (review: determinism audit and plan conformance), so a track dead from its start
      placed at a strip on the pin's age is never taken for the pin's own.
    - **A strip or a death landing on the pin is held, not applied** (review): the hold guards in
      `die` and `stripped_member_at` take a pin at or after the engine's age, to the clock's
      resolution (`>=`, where they read `>`), so that the backstop collapses the primary once with
      plan 06's remnant. Without it such a tie would collapse the primary twice. No sampled pair
      meets it; no digest moves.
    - **The donor debug assertion** allows a white-dwarf donor, which gives mass as a remnant (BSE
      §2.6.5).
    - **The backstop also ends a transfer** whose donor its collapse leaves with nothing living,
      as A does at a step's stop; and the contact phase goes on as `quiet_kind` decides where the
      pin finds nothing living.
    - **`check_collapses`** also skips the pairs the pre-test passes over (the version-21 limit,
      below); its first invariant exempts a compact star a merger leaves inside its companion (a
      Thorne–Żytkow object, BSE §2.7.3); its third checks the neutron-star and black-hole tracks,
      a white dwarf's birth leaving no record (the placement's debug assertion covers it in debug
      builds). Test hooks: `evolve::pinned_death_age_years` and `pinned_track_and_pin`.
    - **Tests.** `a_core_stripped_past_its_end_dies_at_once` takes pairs 0544 and 0145: 0703, the
      pins ruling's choice, now records its primary's carried collapse at 12.51 Myr and no longer
      strips its companion past its end. The carried tie's test takes 0446 and checks the orbit
      after against A1 for that mass before. `a_contact_stops_at_the_pin` checks the build-age
      contract at 30, 46 and 46.9 Myr (determinism audit). Three more (rust review):
      `a_pin_due_at_the_engines_age_is_applied`, `a_pin_left_behind_is_a_fault` (debug builds)
      and `a_transfer_without_a_living_donor_ends`. `a_white_dwarfs_birth_that_unbinds_the_orbit_disrupts_it` (P11.T4.j's F1
      label) moves from the channels ruling's 10.2 + 7.88 M☉ trace, which F7 now unbinds at its
      primary's collapse, to pinned pair 0030 (the primary's oxygen–neon white dwarf at 40.67 Myr).
      The sse test covers the early AGB at 20 and 1.2 M☉ and the Hertzsprung gap at 2.2 M☉, not the
      first giant branch.
    - Earlier entries keep `Remains::Collapse`, the name they were written with. T4.l's golden list
      (measured at ce69992) names 0330, 0480, 0782 and 0886, which T4.j now runs and which moved
      here as F7 pairs: re-measure it in T4.l.
  - _Goldens_ (`golden_diff.py --base 1e47d16`: one file moved, none new, the header at 20).
    - `stellar/binary_timelines`: **55 of 1,000 digests**, the ruling's prototype to the digest:
      - 33 F7: 0076, 0082, 0084, 0086, 0088, 0112, 0191, 0243, 0258, 0268, 0311, 0330, 0346, 0408,
        0429, 0460, 0480, 0490, 0548, 0616, 0761, 0782, 0805, 0831, 0844, 0845, 0886, 0904, 0915,
        0936, 0950, 0985, 0994;
      - 7 F8: 0257, 0539, 0544, 0572, 0701, 0703, 0739;
      - 5 the carried tie: 0134, 0156, 0446, 0554, 0677;
      - 10 A and C: 0004, 0326, 0741, 0829, 0880 (A's records), 0223, 0277 (C), and 0170, 0835,
        0862, which keep their records and segment counts and move in their bits (A acts on a
        death in the landing step rather than after it).
      - Every pair but those three gains a record or moves one (0277: 69.05 → 46.83 Myr); 0257 and
        0703 gain two. 9 change their segment counts (0134, 0223, 0257, 0277, 0326, 0554, 0677,
        0741, 0829).
    - Nothing else moved: not `stellar/summaries`, `stellar/hierarchies`,
      `stellar/held_bare_core_helium_star`, the galaxy chain, nor the planetary or server goldens.
  - _Statistics._
    - The scratch population probe (the channels ruling's sampler, 12,000 layer-E and 10,000
      layer-D prior pairs to 13.8 Gyr), against 1e47d16:
      - layer E: primary records 5,457 → 6,755; companion records 1,225 → 1,301; bound BH + BH
        386 → 460, NS + BH 94 → 119, NS + NS 112 → 115; the hydrogen-poor share of all records
        0.587 → 0.538; "nothing living left" 168 → 148 (146 two-strip white dwarfs and the 2 capped
        pairs); the bound share after the primary's collapse 73.6% → 66.8% shown (43.2% → 42.2%
        recorded);
      - layer D: primary records 208 → 232, "nothing living left" 39 unchanged;
      - the ruling's figures, to the pair.
    - The scratch collapse census (`check_collapses`' invariants, counted): **0 faults in the
      pinned thousand** (103 at 1e47d16), and none in the 22,000 prior pairs outside the capped
      timelines, 1723 and 8002 of layer E (P11.T4.g's C2) and 6695 of layer D (F15), reported
      apart.
    - `binary_system`: ruling 137's hydrogen-poor share **0.500** of 5,323 collapses (0.506 of
      5,120 before; the ruling's estimate about 0.48); ruling 123.5's marks unchanged (1,407 of
      1,752 stripped, 300 merged, the merger band 815 of 986); Rucinski unchanged (2.84 × 10⁻³).
    - `binary_carve`: identical to T4.j's counts.
    - `binary_classes`: bound double neutron stars **115** (in 6–144), 63% at e < 0.3, 26 merging
      (about 30 per Myr by VG18's yield); the recycled pulsars' medians unchanged.
    - The 10³-pair suites pass; the decay bound's zero-miss gate passes (0 misses; passes
      unchanged; the engine interacts in 2,335 and 312 pairs of samples 1 and 2, against 2,347 and
      501, since the collapses it now applies unbind pairs first).
    - The R06 census passes in **188 s** under the heavy lock (195 s at T4.j).
  - _Gate._ fmt and `cargo clippy -p hyperion-sim --all-targets -D warnings`; the targeted
    `binary::` and sse suites (86 tests); the workspace bless under `just _locked` (3,668 of 3,669,
    the one failure the known bless-mode race) and then the non-bless gate (**3,669 passed**,
    729 s); the slow binary suites (11 passed) and the census, all capped.
  - _Reviews._ Determinism audit: no must-fix; applied: the hold guards for a strip on the pin,
    `own_death_now`'s check of the pin's own track, the contact's build-age checks. Rust review:
    applied the must-fix (`LastLiving::helium_giant` takes its star), units in names and types
    (`SolarMasses` in `LastLiving`, `OwnDeath`'s `offset_years`, the test helpers' suffixes),
    intra-doc links and summaries, assertion messages, the shared clock resolution, the merged
    test helpers and the three tests above; not applied: a debug assertion for a death (not the
    pin) left behind, which would fire on the member `die` has just placed at its death. Plan
    conformance: no must-fix; the carried test checks A1, and the deviations above are recorded.
    Science check: fixed the white-dwarf donor's section (BSE §2.6.5), the F8 windows by arm,
    A3–K5's source (Mamajek's dwarf table), the progenitor-mass wording, F13's metallicity and
    island, F14's merging yield against Pol et al.'s intervals, and Tauris et al.'s 39 of 47 for A.
- **Version 21 limit: a passed-over pair's collapses** (ruling p11-supernova-pins, 2026-10-06,
  figures re-measured by ruling p11-t4k-faults; fixed by P11.T4.l in the deferred bump batch).
  _Closed by P11.T4.l (lane p11-t4l, 2026-10-28), on its lane branch for version 25's train: the
  limit holds at versions 21 to 24. See "P11.T4.l as built"._
  - A pair that the pre-test passes over keeps its drawn orbit through its stars' core collapses,
    with no record, mass loss or kick.
  - These are 42% of layer-E primaries' collapses (5,012 of 11,915 in the 12,000 prior pairs,
    after T4.j's bound) and 36% of layer D's (150 of 421).
  - So version 21 shows:
    - the bound share after the primary's collapse at 66.8%, against about 34% with T4.l;
    - bound NS/BH beside a living star for 26.4 × 10⁶ pair-Myr per 12,000 pairs (T4.l: about
      4.5 × 10⁶, measured at ce69992);
    - double-neutron-star states in 282 pairs, against 115 by record;
    - symbiotic neutron-star X-ray binaries for 25,600 pair-Myr (T4.l: about 1,900);
    - ruling 137's hydrogen-poor share of recorded collapses at 0.54, against about 0.38.
  - Positions are unaffected (the drawn hierarchy). Pair light moves in 1 of 5,607 such pairs.
- **P11.T4.k's known departures** (ruling p11-t4k-faults, 2026-10-06).
  - **A transfer's last step** reads the dying donor's overfill at its death, a remnant's radius,
    so it moves no mass. The donor keeps about one step's transfer (BSE eq. 92's target of 0.5% of
    its mass) in its mass before. Case BB donors mostly do collapse during their transfer (Tauris,
    Langer and Podsiadlowski 2015, MNRAS 451, 2123, Table 1: 39 of 47).
  - **A pinned primary that the binary keeps on its main sequence** (a Case A donor whose binary
    main sequence outlasts plan 06's death) explodes from it at plan 06's age (design note 16).
    - In the detached and transfer phases this was so before T4.k; T4.k extends it to contact.
    - Pairs 0223 and 0277 of the thousand collapse at τ 0.999 and 0.987, 18.5 kyr and 0.68 Myr
      before their binary main sequences would end. Their merger products would have died 10
      and 22 Myr later.
    - _Closed by P11.T4.n (lane p11-t4n, 2026-10-29), on its lane branch for version 25's train
      (decision-observed-class-findings §B): no pinned primary collapses from its main sequence.
      See "P11.T4.n as built"._
  - **Pinned primaries stripped by the binary keep plan 06's single-star remnant**, capped at
    their mass (design note 16).
    - Binary-stripped stars have smaller carbon–oxygen cores. For case B strips, Schneider,
      Podsiadlowski and Müller (2021, A&A 645, A5, Table 1) move black-hole formation from
      ≳ 34 M☉ to ≳ 67.5 M☉ (the complements of Table 1's neutron-star ranges, at Z = 0.0142; case
      B also has a black-hole island at about 31.5–34 M☉, where the trend runs the other way).
    - Finding F13: plan 06's remnant law should read the stripped mark, as its kick law does.
      Recorded as a deferred correction in plan 06's Risks, with no task and no bump
      (decision-p15-revalidation Q5, 2026-10-23); P15.T5.c does not wait on it.
- **Finding F14 (ruling p11-t4k-faults): wide bound double neutron stars.**
  - 115 bound per 12,000 layer-E prior pairs (7.2 × 10⁻⁵ per M☉ formed) is about 4.4 times
    COMPAS's (Vigna-Gómez et al. 2018).
  - Only 21% of them merge, against VG18's 73%. The merging yield, about 26 per Myr, is at the
    low edge of Pol et al.'s 90% intervals (2019, 2020) and inside Colom i Bernadich et al.'s
    (2023).
  - Routed to the binary-population calibration investigation with F9–F12.
- **P11.T4.g's finding C2 (`swell`'s core) has a measured consequence** (ruling p11-t4k-faults;
  ruled by ruling p11-c2-swell, 2026-10-06, and fixed by P11.T4.m in the deferred bump batch).
  _Closed by P11.T4.m (lane p11-t4mn, 2026-10-29), with F15, on its lane branch for version 25's
  train: the caps hold at versions 21 to 24. See "P11.T4.m as built"._
  - A helium main-sequence accretor fed hydrogen by a main-sequence donor:
    - is swelled at any positive rate, even while its wind outweighs what it is fed, into a
      core-helium-burning giant whose envelope is the placement's miss (−0.2 to −0.6% of its
      core);
    - T4.g's strip, or a common envelope, makes it a helium star again at once;
    - transfer resumes.
  - The cycle repeats, every 1–66 kyr, until the timeline's 64 segments (`MAX_SEGMENTS`) cap it.
    Its later deaths, pins included, are never reached, and its stretched last segment reads its
    shaped member past that member's death.
  - How often: 2 of 12,000 layer-E prior pairs (1723 and 8002 of `binary_classes`' sampler).
  - The layer-D capped pair, 6695 of 10,000 (4.29 + 2.91 M☉, P 4.19 d, Z 0.0024), is not C2 but
    **finding F15** (ruling p11-c2-swell; fixed by P11.T4.m): `rejuvenated_tau` counts a helium
    star as convectively mixed (τ × m₀ ÷ m₁), where BSE (`evolv2.f` 1889–1900) and COMPAS's
    default keep its fraction burnt. Fed near its end, its steps land short of it and the
    segments shrink to the cap, at 183.1 Myr, its stretched segment showing a hot subdwarf to
    13.8 Gyr.
  - T4.k's collapse invariants skip capped timelines, as the 10³ suites assert none.
  - BSE keeps the accretor's own core and gives it the step's net gain as envelope, behind a gate
    (`evolv2.f` 1480–1491): P11.T4.m's rule, which removes both caps.
- **Finding F16: a placed star misses its core** (ruling p11-c2-swell, 2026-10-06; not fixed;
  recorded and deferred under the 2026-10-13 rule; P11.T4.p reserved for it,
  decision-galaxy-25-train §11, 2026-10-27).
  - `placed_star` builds the new star's track from zero age with its winds, so it enters the
    placed phase at a wind-reduced effective initial mass (HPT §7.1). Its core there falls short of
    the one asked for:
    - core-helium-burning at Z = 0.02: −0.07% at 0.8 M☉, −0.7% at 1.5, −2.5% at 2.5, −7% at 8;
    - thermally pulsing AGB: up to −0.6%;
    - a fifth to a third as much at Z = 0.004.
  - BSE's `gntage` starts the star at the placement, exact (`gntage.f` 159).
  - It touches every merger and common-envelope product (BSE §2.7.4's Mc3). An exact placement
    for every caller moves 264 of the 1,000 digests. It is a figure, not a wrong state.
  - P11.T4.m makes the swell's placement exact by its own solve.
  - The general fix, P11.T4.p when a ruling schedules it: a plan 06 track that starts at the
    placed phase with the solved M₀, beside P06.T9's helium-star entry point, then `placed_star`
    for every caller, with its own bump.
- **Finding F17: a transfer step can move far more than BSE eq. 92's 0.5% of its donor** (ruling
  p11-c2-swell, 2026-10-06; fixed by P11.T4.o at version 25, decision-galaxy-25-train §11).
  - In pinned pair 0305, one 1.57 Myr step moved 0.49 M☉, about 25% of its donor, onto a white
    dwarf, after a slower step had lengthened `dt_hint`.
  - So the accretion regime (nova, steady, giant) and the swell are decided once for that mass.
  - P11.T4.o repeats a step that moves more than 2 × `TRANSFER_STEP` of the donor at half its dt.
- **The local V light is low, and the pair light (a pointer from rendering plan R06, 2026-10-06,
  `decision-r06-t9b-band.md`; for this plan's owner, not a ruling on this plan).** Near the Sun
  the fixture's V light is 26% under Flynn et al. 2006's 0.056 ± 10% L☉ pc⁻³ (plan 02's Risks,
  "The local V light is low"). A calibration finding for plans 02 and 06, and for this plan through
  the pair light: R06's luminosity function is the generator's own quadrature of IMF × SFH ×
  tracks, with R06.T5.d's pair correction drawn by this plan's laws. A fix is a
  `GENERATOR_VERSION` change.
- **The 20 → 21 bump, as built** (Phase J lane, 2026-10-06; decision-p11-t4k-faults §4). P14.T13.c's
  Bond albedo (`p14-albedo`'s two commits, cherry-picked after T4.k) and three merges of
  `rendering-and-planets` (to 33f609c4) come first. Then one `feat(sim)` commit bumps
  `GENERATOR_VERSION` to 21, with its `assert_eq!`, and re-blesses every golden at 21
  (`HYPERION_BLESS=1 cargo nextest run --workspace` under the heavy lock).
  - _The bump moves no value itself._ Against the merge before it, `golden_diff` shows 102
    header-only files and `galaxy_parameters`' own `generator_version` field. The six surface
    goldens keep `TEST_PLANET_VERSION`.
  - _Against 97c969c_, the branch's last version 20, whose goldens integration still holds bit for
    bit: 35 files moved, 1 new, 67 header-only. Only the held commits touch a golden; no merge
    does.

    | Commit              | Goldens moved                                                                                                                                                                                                                                          |
    | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
    | ee47311, P11.T4.h   | 26 galaxy, gas, feature, catalogue, query, placement, planetary-context and server goldens (the galaxy chain at the last bits, through `fates::mean_present_mass`); `stellar/early_agb_remnant` (new); its share of `binary_timelines` and `summaries` |
    | 9a0950e             | `binary_timelines` (all 1,000 digests); `summaries` (two black holes by an ulp)                                                                                                                                                                        |
    | 3a52ca8, P14.T47.e  | `photometry/templates` (528 values); the Earth photometry of `close_binary`, `filler_c`, `solar_like` and `wide_binary`                                                                                                                                |
    | ce69992, P11.T4.i   | `binary_timelines` (655 digests); `summaries` (one white dwarf)                                                                                                                                                                                        |
    | 1e47d16, P11.T4.j   | `binary_timelines` (21 digests)                                                                                                                                                                                                                        |
    | 3b55013d, P11.T4.k  | `binary_timelines` (55 digests)                                                                                                                                                                                                                        |
    | f7b6b4eb, P14.T13.c | 56 values: `derive_body` and five planetary systems                                                                                                                                                                                                    |
    | 1845d20, cdebae44   | none                                                                                                                                                                                                                                                   |
    | fates refit at 21   | none: the refit commit re-blesses every golden after refitting `stellar_fates_low` and `_mid` (P11.T4.h's early-AGB core, through the fates), and no golden moves                                                                                      |

    The hashes in this table, in the Phase J records above and in the T4.i and T4.k entries are
    the lane's. Each landed with a hash of its own: ee47311 as c07edb86, 9a0950e as ff65e543,
    3a52ca8 as 156a75fb, ce69992 as 0dd535f7, 1e47d16 as 0c115993, 3b55013d as 809235d6, f7b6b4eb
    as 0eeb6fca, 1845d20 as 5babf55b and cdebae44 as 6804c059. The bump below, 2ecdeb4a, landed as
    a1110def.

    In all, `binary_timelines` moves all 1,000 digests: 372 in place, and 628 with a new segment
    count in their label. `summaries` moves 29 values and one relabelled death. T47.e and the
    albedo share 8 of `close_binary`'s 72 moved values and 2 of each other system's 18.

  - _Two of R06's pins outside the goldens move too._ Integration's tests hold them, and this
    branch's commits had been blessed without those tests. Each was bisected on integration
    (a50d8a73) with each held commit's code applied in turn, then re-pinned in the bump:
    - `sky::luminosity`'s three build fingerprints move with T4.h alone;
    - `sky_census`'s pinned merger 0x4204_6c99_ff00_000a moves with T4.i alone. Its pair merges at
      58.4 Myr, not 144.2 Myr, and is now a 1.12 M☉ core-helium-burning giant. Census and oracle
      still agree.

    R06's Risks, "Generator version 21", has the detail.

  - _Fitted tables._ At 21, `just fit-check` reported `sky_binary_light_c`, `_d` and `_e` stale,
    since their probes read the binary engine. `hyperion-fit`'s `the_committed_tables_are_fresh`
    failed with them, so integration's `just ci` could not pass at 21 without a refit. Every other
    table was fresh by its probes.
  - _The refit, in 21 (ruled 2026-10-07 on the determinism auditor's must-fix)._ The refit moves the
    sky's output: R06's luminosity tables, and so the three fingerprints again. So that (seed, 21)
    names one output, it was made at `--since 21` on this branch, in one commit after the bump,
    and lands with the batch rather than taking a bump of its own. R06's Risks, "Generator version
    21", has the refit as built.
  - _Stale by rerun: the fates, refitted in 21 too._ `hyperion-fit check --rerun-fast` at 21 also
    found plan 06's `stellar_fates_low` and `_mid` stale by rerun, moved by T4.h alone. The
    orchestrator first kept them for 21 with a refit in the version-22 batch (as the deferred bump
    batch was numbered then, before plan 14's batches took versions 22–24). The same day
    (`status.md`, 2026-10-07) it ruled them refitted at 21 instead:
    - no version-21 output is published;
    - kept, they would leave `just test-slow` and `just ci-slow` red at 21 and could hide a third
      `RerunDiffers`;
    - a later `just fit` at 21 would have moved every `FittedFates` reader without a bump.

    So the refit commit refits both at `--since 21`, then the binary-light tables again on them,
    and re-blesses every golden at 21. Plan 06's Risks has the fates' detail. The row
    "fates refit at 21" of the table above attributes its golden moves.

  - _Landing._ The bump (2ecdeb4a) and the refit land in the same push. The bump alone fails
    `the_committed_tables_are_fresh`, and neither its sky nor its fates are version 21's.
  - _The bump's gate_ (the refit's is in R06's Risks, "Generator version 21": 3,808 of 3,808, and
    `--rerun-fast` with 0 failures). fmt; workspace clippy, natively and on wasm32-wasip1 (base,
    surface, sim, testkit); `just cross-clippy`. Under the heavy lock: the non-bless workspace run,
    3,807 of 3,808 (the fit test above fails); the doctests; the slow binary suites, 11 of 11; the
    R06 census, 187 s.
    The determinism auditor finds the bump itself clean.
- **P11.T16's cost, measured (2026-10-07; ruled the same day).** Before building, the
  lane measured whether ask A can be exact at 3 µs. The probe ran on one thread in release, at a load
  of 7–14, so every timing is provisional. It used the Milky Way fixture (seed `0x0926_0000`) and
  4,000 records a layer from the cells nearest (0, 26,000, 68) ly, at attempt 0 and each record's
  own `draw_metallicity`. The probe is `.git/rm23-scratch/p11-bounds/t16/probe_t16.rs` and its logs
  are `probe1.log` and `probe2.log` there. It is not committed.

  | Near the Sun                                      | A     | B     | C     | D     | E     |
  | ------------------------------------------------- | ----- | ----- | ----- | ----- | ----- |
  | Single at attempt 0                               | 69.5% | 60.5% | 50.2% | 37.2% | 12.7% |
  | A single's count-only words, µs                   | 0.23  | 0.20  | 0.21  | 1.09  | 8.69  |
  | A multiple's whole draw, µs                       | 11.8  | 10.5  | 15.1  | 53.3  | 69.6  |
  | `draw_hierarchy_of_composition`, every record, µs | 3.6   | 4.3   | 11.3  | 48.1  | 68.7  |
  | All eight attempts, µs                            | 22.9  | 43.9  | 85.5  | 385   | 540   |
  | Attempt 0 holds a pair (brown dwarfs included)    | 31.8% | 37.8% | 48.0% | 62.0% | 90.8% |
  | Attempt 0 runs a pair through the engine          | 0     | 0     | 13.5% | 58.8% | 90.5% |
  | Redrawn, of 400 generated                         | 0     | 0     | 1     | 2     | 2     |

  The bulge, at (0, 2,000, 300) ly, gives the same figures within 10% (C runs 24.8%).

  The pieces:
  - `DirectPeriods::new` takes 36–42 µs. It is 79 knots of Moe and Di Stefano's law, built once in
    every draw of the direct construction, even with no companion.
  - A spine companion's windowed `PeriodDistribution::quantile_in` takes 3.0–4.7 µs a try: 32 fixed
    Newton–bisection steps on an erfc mixture.
  - `tidal_radius` takes 0.70–0.85 µs a call. It is called for every host window and every `admits`.

  Why an exact bound cannot cost 3 µs at version 21:
  1. A companion's mass is its host's mass times q. q's law varies continuously with log P (γ_small,
     γ_large and the twin share, Moe and Di Stefano's eqs. 9–23) from a host of 0.8 M☉ up. So the
     mass's bits need the period's bits:
     - for the direct construction, the 79-knot table, per primary mass;
     - for the spine, a windowed quantile whose window holds the exact tidal cut and the orbits
       already placed.
  2. The kept try is the one the whole stability test admits (Mardling and Aarseth, the tidal cut,
     the stripped band). Listing every try instead lists up to 42 masses a slot and costs more.
  3. The carve cover. Attempt n + 1 can be kept only if attempt n carves, and that is known only from
     the engine. Without the engine, the only exact exclusion is that attempt n holds no star–star
     pair, and one that cannot interact and holds no remnant by +H is the next sharpest. The
     expected count of further attempts is then p + p² + … + p⁷, with p 0.13–0.48 in C, about 0.6
     in D and 0.9 in E. So an exact bound draws about 1.4–1.6 more attempts for D and 4.7–4.8 for E. Only
     `DirectPeriods` is shared between attempts.

  An exact bound with today's arithmetic therefore costs about:

  | Per record                    | C      | D   | E   |
  | ----------------------------- | ------ | --- | --- |
  | Attempt 0 alone (a floor), µs | 7.6    | 34  | 62  |
  | With the carve cover, µs      | 8.5–13 | 45  | 180 |

  Bit-exact speed-ups might save up to half: the tidal radius once a record, `DirectPeriods`' knots
  that repeat a law computed once, and the count's words alone for a system single at attempt 0.

  Near the Sun the census has C 1.93 × 10⁸, D 6.44 × 10⁷ and E 1.42 × 10⁸ records past the floor.
  The bound alone would cost about 1.2 × 10⁴ CPU-s at attempt 0 and 3 × 10⁴ with the cover. That is
  against R06.T8.g's cold gate of 10,000 CPU-s and T17's budget of 4,000. With T7.b's caps by
  direction (E at 25%), the bound with its cover would cost about 10⁴ CPU-s.

  Options, for the orchestrator to rule:
  - (a) Build it exact at the draw's cost. The bound is the union of the hierarchies that the
    generator's own draw gives at each attempt it may keep. The cover stops at the first attempt that
    holds no star–star pair, and bit-exact speed-ups are applied. The 3 µs target, R06.T8.g's gate
    and T17's budget are re-ruled.
  - (b) As (a), with the cover cut by a sharper exact exclusion built on P11.T17's pair bound. The
    exclusion is for no merger, no transfer and no compact accretor beside a living star in the
    source horizon. The cost then approaches attempt 0's.
  - (c) A generator change in the deferred bump batch:
    - the direct period law tabulated by mass node;
    - a closed-form windowed period quantile;
    - companions' masses kept across carve redraws, or a redraw of the carved pair alone.

    An exact bound could then cost a few µs. It moves output and changes how the carve conditions.

  - (d) An `Unbounded` verdict for every multiple. The bound is exact and cheap for systems single at
    attempt 0: 0.2–1.1 µs in A–D and 8.7 µs in E. But the census would still generate 50–87% of
    C–E's records, which fails R06.T8.g's gate of 1%.

  The lane's lean: (a) now, and (b) once P11.T17 lands. The bound stays exact and its cost is
  recorded. (c) belongs with lever 13 if T17's budget is missed.

  _Ruled 2026-10-07 (`decision-p11-t16-hierarchy-bound.md`):_
  - _(a), exact by construction, with bit-exact speed-ups only. The 3 µs is retired, and the gate
    is 1.25 times the draws the bound repeats._
  - _(b) and (c) are deferred levers (`deferred-corrections.md`), and (d) is rejected._
  - _An interval bound was measured and rejected:_
    - _Without the period, q is known to a factor of about 2._
    - _Without the stability test, the kept try is unknown: D keeps every companion's first try in
      75% of its multiples, and E in 25%._
    - _So over the tries, q reaches 0.95 in 99–100% of records._
    - _Without the periastron, P11.T17 can bound no pair._
  - _R06.T8.g's gates and R06.T17's budget are re-ruled in R06's plan._

- **Deviations in P11.T16, as built (2026-10-07; at version 21, nothing generated moves, so no
  bump and no golden changes).**
  - _The API._ `stellar::multiplicity::{hierarchy_bound, HierarchyBound, AttemptBound, BoundPair}`
    are in `stellar/multiplicity/bound.rs`, with the ruled signature.
    - `AttemptBound` holds its attempt's whole `SystemHierarchy`, orbits included
      (`hierarchy()`). `stars()` is its slots: a star's `StarIndex` is its position, which is
      also its body index.
    - A pair is a `BoundPair`, added to Provides. It holds its node, its two stars (the inner
      member first, the engine's primary, as in `PairTimeline::stars`) and the drawn periastron,
      `KeplerElements::periapsis`, bit for bit. P11.T17 reads the two masses through `stars()`.
    - `may_carve()` is a method: whether the attempt holds a `BoundPair`.
    - `fallback()` gives the primary only after a listed attempt 7 that may carve, the one case in
      which `after_last_attempt` can run. It adds no star.
    - `primary()` and `attempt(n)` are added.
  - _The seam._ `RecordDraw`, in `hierarchy.rs`. `draw_hierarchy_with` is now
    `RecordDraw::new(..).stars_at(attempt)`, so the draw and the bound share one path. Once a
    record it builds:
    - the limits: the tidal cut's place, a forced context's widest separation, and the primary's
      stripped mark, which `innermost` reads at the record's own attempt;
    - `DirectPeriods`, at the first attempt that draws the direct construction.

    `Draw` loses its `correction` field. `SystemStars::generate` still draws each attempt afresh.
    A test checks that one `RecordDraw` gives every attempt alone, bit for bit, in any order of
    attempts.

  - _Not kept._ The tidal radius's denominator once a record was timed in a scratch build. It
    gained nothing within load noise: 6.06 against 5.95 ms for 400 C records, 54.0 against 57.2
    for E. `substellar.rs` is unchanged.
  - _Files beyond the plan's list, all for tests._
    - `binary/carve.rs`: its `CARVED` record, galaxy and record builder move into a
      `#[cfg(test)] pub(crate) mod testing`.
    - `multiplicity/testing.rs`: `records_near`, the first n records of the cells nearest a
      point, shell by shell (the probe's sample). The bench keeps its own copy.
    - `.config/nextest.toml`: the bound's four-thread tests take four slots.
  - _Tests._ All are in `bound.rs`, so `cargo nextest run -p hyperion-sim stellar::multiplicity`
    runs the fast ones. They use the probe's fixture (seed `0x0926_0000`), near the Sun at
    (0, 26,000, 68) ly and in the bulge at (0, 2,000, 300) ly.
    - The fast tests:
      - 10³ records a layer near the Sun, one test a layer;
      - `CARVED`, and the same record under a forced context, which lists attempt 0 alone;
      - eight attempts that may carve, found among 400 E records by a pair test written apart
        from the bound's, and records that stop at attempts 0 and 1;
      - brown dwarfs, which list attempt 0 alone;
      - each attempt listed equals `draw_hierarchy_of_composition` at that attempt alone, bit for
        bit;
      - order independence;
      - a scan of the bound's own code, comments left out, for any stream, tag, word, mark or
        star's draws. With `tags.golden` unchanged, this pins "no word the draw does not read".
    - The slow test, `the_hierarchy_bound_holds_for_generated_systems`, takes 10⁵ records of each
      of A–C and 2 × 10⁴ of each of D–E at each place: 6.8 × 10⁵ systems. Every one passed. It
      took 247 s on four threads, at a load of 9–22.
  - _The slow test's counts._ Records by the number of attempts listed, %:

    | Layer, place | 1    | 2    | 3    | 4   | 5   | 6   | 7   | 8    | Mean | Fallback listed | Redrawn |
    | ------------ | ---- | ---- | ---- | --- | --- | --- | --- | ---- | ---- | --------------- | ------- |
    | A, Sun       | 73.7 | 19.3 | 5.1  | 1.4 | 0.4 | 0.1 | 0.0 | 0.0  | 1.36 | 5               | 0       |
    | B, Sun       | 62.7 | 23.4 | 8.7  | 3.2 | 1.3 | 0.5 | 0.2 | 0.1  | 1.60 | 32              | 0       |
    | C, Sun       | 53.0 | 24.7 | 11.4 | 5.6 | 2.8 | 1.3 | 0.6 | 0.6  | 1.90 | 328             | 84      |
    | D, Sun       | 37.6 | 22.7 | 14.0 | 8.8 | 5.7 | 3.4 | 2.1 | 5.7  | 2.70 | 852             | 144     |
    | E, Sun       | 14.1 | 9.9  | 7.4  | 5.4 | 3.8 | 2.9 | 2.3 | 54.2 | 5.64 | 10,513          | 55      |
    | A, bulge     | 73.6 | 19.5 | 5.0  | 1.4 | 0.4 | 0.1 | 0.0 | 0.0  | 1.36 | 4               | 0       |
    | B, bulge     | 62.1 | 23.6 | 8.9  | 3.4 | 1.3 | 0.5 | 0.2 | 0.1  | 1.61 | 39              | 0       |
    | C, bulge     | 53.0 | 24.6 | 11.7 | 5.6 | 2.7 | 1.3 | 0.6 | 0.6  | 1.90 | 315             | 79      |
    | D, bulge     | 36.8 | 22.8 | 14.2 | 9.0 | 5.7 | 3.3 | 2.1 | 6.0  | 2.72 | 909             | 132     |
    | E, bulge     | 14.2 | 10.3 | 7.4  | 5.5 | 4.1 | 3.0 | 2.3 | 53.0 | 5.58 | 10,229          | 53      |
    - 547 redrawn systems were found in all, against the 50 expected. None was kept at the
      fallback.
    - The means match the ruling's estimates: C about 1.2–1.9, D about 2.5 and E about 5.8.
    - A and B list 1.4–1.6 attempts, though their pairs almost never reach the engine (none of
      the probe's 400 generated a layer did): the ruled cover stops only at an attempt with no
      star–star pair. The deferred lever (b) would cut it.

  - _The cost._ The `stellar/hierarchy_bound` bench ran under the heavy-test lock, at a load of
    8–13 on the shared machine, so it is provisional. It used 400 records a layer nearest the
    bench file's Sun-like point (seed `0x0311_1000_0000_0000`, (0, 26,000, 0) ly), not the
    probe's sample. Per record:

    | Layer | Attempts listed | `draw_hierarchy_of_composition` over them, µs | The bound, µs | Ratio (gate ≤ 1.25) | First measure with the cover, µs |
    | ----- | --------------- | --------------------------------------------- | ------------- | ------------------- | -------------------------------- |
    | A     | 1.43            | 4.5                                           | 4.7           | 1.04                | —                                |
    | B     | 1.57            | 7.0                                           | 7.1           | 1.02                | —                                |
    | C     | 1.90            | 15.9                                          | 14.8          | 0.93                | 8.5–13                           |
    | D     | 2.56            | 103.6                                         | 50.2          | 0.49                | 45                               |
    | E     | 5.82            | 337.8                                         | 142.9         | 0.42                | 180                              |
    - The gate holds in every layer. A and B take the spine construction, so the bound is their
      draws plus its lists. D and E save `DirectPeriods` at every attempt after their first.
    - C and D lie above the first measure and E below it. The ruling's estimate with speed-ups
      (C 7, D 30, E 110) is not reached. Of the two speed-ups it names, `DirectPeriods` once a
      record is kept, and the tidal denominator once a record gave nothing.
    - For R06 (a finding, not a fix). On these figures and the ruling's records past the floor,
      the bound costs about 2.5 × 10⁴ CPU-s near the Sun at the spherical caps, and 9,700 at
      T7.b's caps. That is the ruling's "as measured" row, not its "with speed-ups" row. So
      R06.T8.g's expected totals become about 3.6–4.4 × 10⁴ and 1.5–1.8 × 10⁴ CPU-s, still inside
      its gates of 6 × 10⁴ and 2.5 × 10⁴.
- **P11.T17.a as built** (2026-10-07, at version 21; `decision-r06-census-cost.md` §7, ask B;
  `decision-p11-t16-hierarchy-bound.md` §§5 and 8). No generated output moves, and there is no
  bump: nothing generated reads the new table.
  - **Built:**
    - `stellar/binary/reach.rs`: the grid, `reach_node`, `assemble` and the drop allowance for
      `hyperion-fit`; the reader `ReachTable`; and the public
      `largest_radius_bound(masses, composition, age) -> Option<ReachBound>`, with `radius_rsun`,
      `may_hold_core` and `may_have_collapsed`.
    - `stellar/binary/light.rs`: `PairLight` with all four of §5's variants, and
      `pair_light_bound`, which returns `Detached` or `None`.
    - `tables::binary_reach` (297 kB), `hyperion-fit`'s Fast task `binary_reach` and its
      manifest, `benches/binary.rs`'s `binary/pair_light_bound`, and the golden
      `stellar/pair_light` (new, at 21).
    - In `detached.rs`, `MAGNETIC_BRAKING`, `MAGNETIC_BRAKING_FLOOR`, `DECAY_SAFETY`, `hut_f2`
      and `hut_f5` became `pub(super)`, and the last two cite Hut (1981). Nothing else in the
      engine changed.
  - **Public surface beyond Provides:** `stellar::binary::reach` is public for `hyperion-fit`:
    - the grid's constants;
    - `ReachNode`, `ReachCells`, `AssembleReachError` and `assemble`;
    - `reach_node`, `mass_node_msun`, `fe_h_node` and `centidex_to_rsun`.

    `pair_light_bound_over` (mass intervals) is crate-private, used by the width test only; the
    ruling makes the census's inputs exact.

  - **The supernova rule** (ruling §5, "or to `None`").
    - A pair one of whose stars may have died suddenly by the window's end is `None`, read from
      each cell's earliest sudden death ÷ 1.1.
    - At 21 a pair that the pre-test passes over at +H keeps its drawn orbit through its
      collapses (the T4.l agent: finding F3).
    - But a pair passed over only at the window's end, and run to +H (because it can interact by
      then, or holds a remnant), goes through the engine from zero age, kick and all. T4.j's
      zero-miss gate covers interactions before the first supernova only.
    - So the rule is needed at 21 as well as after the deferred bump batch. The test
      `a_passed_over_pairs_collapse_keeps_its_drawn_orbit_at_version_21` pins the F3 behaviour and
      fails when T4.l lands, by design. _(P11.T4.l, 2026-10-28: it did, and is restated as
      `a_passed_over_pairs_collapse_is_applied_and_the_bound_does_not_lean_on_it`; the rule
      stands. See "P11.T4.l as built".)_
  - **The sampling, set by the dense test and the science check:**
    - each cell's stars at 9 masses, 7 metallicities (0.083 dex apart at most) and 11 η draws (η =
      0, then −3.5σ to +3.5σ in nine steps, then +7σ);
    - inside `fates::STRIPPED_WINDOW` (5.5–11 M☉), each with the companion-stripped mark both set
      and not. In 6.5–8.4 M☉ the mark moves a track's last phases: an 8.26 M☉ star at
      [Fe/H] +0.26 reached 2,289 R☉, against the median mark's 871 R☉;
    - the margin is 0.02 dex and the spread 1.1.
  - **The spread's basis** (science check). Hurley, Pols and Tout's (2000) t_BGB changes by up to
    4% across a mass sub-interval, and by up to 10.5% across 0.167 dex of metallicity at
    0.8–0.9 M☉. The first plan's three metallicity sub-intervals left about 15% corner to
    corner, which 1.1 did not cover. Six give about 9.5%.
  - **The drop allowance.**
    - The largest radius climbs with mass up to a discontinuity and drops there. At the
      metal-poor clamp it goes from 1,308 R☉ at 41.60 M☉ through 1,440 R☉ at the sample at
      41.89 M☉ to 1,531 R☉ at 42.19 M☉, about 0.06 dex a sample, and falls 25% by 42.20 M☉. At
      [Fe/H] −1.55 it steps down near 36.9 M☉.
    - Where two neighbouring mass samples fall, the cell also takes the larger sample plus the
      rise into it from its own neighbour. The rise is capped at `DROP_ALLOWANCE_MAX_DEX` =
      0.1 dex: without the cap, a sample pair straddling a phase's onset doubled its jump, and
      the largest stored radius went from 6,607 to 25,119 R☉.
    - Each row is then a running maximum in age. The plan-conformance review found 36 values
      falling with age, where the allowance switched sides between bins, all past their cells'
      earliest collapse.
    - It covers the mass axis only. Metallicity and η rely on the margin and the dense test.
  - **The fit:**
    - 672 cells × 105 age bins, from 33,067 samples and 385,968 tracks;
    - 66 s wall on 4 threads, about 4.4 CPU-minutes;
    - stored radii 0.148–6,607 R☉;
    - 214 cells may all still be on their main sequence at 10¹⁰ years;
    - 286 cells hold a sudden death, the lightest from 5.548 M☉ (the stripped electron-capture
      window at low Z).
  - **The dense slow test** (`the_reach_table_bounds_dense_tracks`; 2 × 10⁵ stars, a fifth of
    them at the old turnoff; 45 s):
    - 0 failures; least ratio 0.0203 dex, so none of the 0.02 dex margin is used;
    - three other seeds, not committed (`0x1111_2222_3333_4445`, `0x5eed_0b17_dead_beef`,
      `0x7a1e_0017_0000_0003`), give 0.0202, 0.0202 and 0.0201 dex, with 0 failures in
      6 × 10⁵ more stars;
    - while the sampling was set, it found 137 failures, by up to 0.45 dex (the stripped mark,
      and η between draws), then 24 (the spikes at 37 and 42 M☉), then 3, then none.
  - **`Detached` against the pre-test** (`no_detached_pair_is_passed_by_the_pre_test`):
    - 10⁵ pairs a layer, from the generator's hierarchies near the Sun, at attempts 0–7 in turn
      (P11.T16's lists are not in this tree); 151 s on 4 cores;
    - **no `Detached` pair passes `can_interact`.**

    | Layer, ages     | Pre-test passes over | `Detached` | Of those passed over | A star may have collapsed |
    | --------------- | -------------------- | ---------- | -------------------- | ------------------------- |
    | A, the record's | 99.78%               | 99.69%     | 99.91%               | 0                         |
    | A, 10⁵–10⁸ yr   | 100%                 | 99.93%     | 99.93%               | 0                         |
    | B, the record's | 98.92%               | 98.20%     | 99.27%               | 0                         |
    | B, young        | 99.99%               | 99.63%     | 99.64%               | 0                         |
    | C, the record's | 83.67%               | 77.46%     | 92.59%               | 0                         |
    | C, young        | 99.92%               | 99.38%     | 99.46%               | 0                         |
    | D, the record's | 31.64%               | 25.96%     | 82.03%               | 8.21%                     |
    | D, young        | 98.66%               | 97.35%     | 98.67%               | 0.99%                     |
    | E, the record's | 11.02%               | 0.95%      | 8.57%                | 94.09%                    |
    | E, young        | 73.16%               | 66.16%     | 90.43%               | 28.52%                    |
    - C's and D's other losses come from three things: the coarse reservoir (k′₃ m R̂² where a
      star may hold a core, T4.j's coarse test, not its refined k′₂ M_env R² + k′₃ Mc Rc²), the
      cells' width, and the margins.
    - A core-inertia column would recover part of them. It is left as an open option in T17.b.

  - **Reviews.**
    - rust-reviewer: the must-fixes applied. Units are in the names, helium excess is read by
      `has_helium_excess`, and `let _ = writeln!` carries a comment.
    - determinism-auditor: no must-fix. Applied:
      - the masses are sorted before the bound, so it is the same bit for bit in either order
        (it differed by one ulp in 28% of swaps), with a test;
      - the golden `stellar/pair_light`;
      - probes at 5.5, 11 and 150 M☉ and the metal-rich clamp.
    - plan-conformance-reviewer: this entry, the running maximum, the drop allowance recorded,
      the doc example, and the acceptance commands.
    - science-checker: no must-fix.
      - It confirmed the reduction over e end to end: 82,673 random and 4,000 edge cases against
        the engine's coarse test, with no violation.
      - Its should-fixes are applied: the spread's basis above, the white dwarf's reason (Veras et
        al. 2011, MNRAS 417, 2104, eq. 21, which also notes real white dwarfs' small kicks), and
        the probe figures.
    - Left as considered:
      - the generated item docs keep their grid numbers as text;
      - the drop allowance does not cover metallicity or η.
  - **Cost** (`binary/pair_light_bound/queries`, run under the heavy lock at a 1-minute load of
    8.7; provisional, since the machine was shared):
    - 404 µs for 1,024 census-like queries: 0.39 µs a call, 2.5 × 10⁶ a second, against the
      1 µs target;
    - 519 of the 1,024 queries are `Detached`.
  - **At the deferred bump batch:**
    - re-run both slow tests;
    - refit `binary_reach` if fit-check finds it stale;
    - revisit the supernova rule when the pin fails (the task text's note on the deferred batch).
- **P11.T17.b as built** (2026-10-08, at version 21; `decision-p11-t16-hierarchy-bound.md` §§5, 6
  and 10). No generated output moves, and there is no bump: nothing generated reads the tables.
  - **Built:**
    - `stellar/binary/pair_light.rs`, public for `hyperion-fit` and T17.c:
      - the grid `PairGrid`;
      - the sampler `sample_input`;
      - the walk `pair_rows`, which takes the caller's photometry;
      - `CellRows`, `assemble` and the packed format 1;
      - the reader `PairLightTable`, decoded once a layer by `PairLightTable::generator`. Its
        `living_cmag_for` and `changed_cmag_for` apply the cooling floor themselves;
      - E's reading and the cooling floor (below).
    - Its tests are in `pair_light/tests.rs`. The new golden `stellar/pair_light_tables`, at 21,
      pins the floor and a digest of each layer's decoded values.
    - `stellar/binary/testing.rs` (test-only) holds `generated_pairs` and `Mix`, moved from
      `light.rs`'s tests. The code is the same apart from visibility and its seed argument (the
      caller now passes `SEED ^ salt`), so what they draw is unchanged.
    - `Segment::members` lost its `cfg(test)`.
    - `tables::binary_pair_light_c`, `_d` and `_e`, fitted.
    - `hyperion-fit`'s Slow tasks `binary_pair_light_c`, `_d` and `_e`, with their manifests,
      smoke manifests and `tables.lock` entries.
    - Each of the three table modules carries one `#[allow(clippy::unreadable_literal)]`, for
      D's and E's six-digit counts in `DIMENSIONS`. An `expect` would go unfulfilled on C. Writing
      the counts with separators would change the committed bytes, so that waits for the
      deferred bump batch's refit.
  - **The probe** (scratch, not committed: `.git/rm23-scratch/p11-bounds/t17b/probe_t17b.rs` and
    `probe_full.log`):
    - It took 10⁴ generated star–star pairs a layer near the Sun, each run through `evolve` to
      1.5 × 10¹⁰ years and walked.
    - Cost: 647 CPU-s (0.18 CPU-h), 173 s wall on 4 threads.

    |                                                | C                  | D                  | E                  |
    | ---------------------------------------------- | ------------------ | ------------------ | ------------------ |
    | `evolve`, ms a pair                            | 2.0                | 7.7                | 11.1               |
    | The walk, ms a pair                            | 6.7                | 17.4               | 19.7               |
    | A departing living star or product at some age | 22.6%              | 63.4%              | 82.1%              |
    | One in the record's own 0.2-dex age bin        | 7.1%               | 6.7%               | 1.1%               |
    | One alive past both stars' own deaths          | 29                 | 208                | 1,428              |
    | Pairs with a supernova                         | 0                  | 998                | 8,314              |
    | Widest departing periastron, R☉                | 2,068              | 3,079              | 13,656             |
    | Heavier star below the layer's band            | 12.5%              | 7.5%               | 6.5%               |
    | q below 0.1                                    | 2.5%               | 0.8%               | 1.1%               |
    | The brightest departing V, and when            | −7.6 at 0.63–1 Gyr | −7.9 at 63–100 Myr | −11.6 at 2.5–4 Myr |
    - Channels: pairs holding each at some age (alive past both own deaths, latest age alive).

    | Channel                                          | C                     | D                       | E                       |
    | ------------------------------------------------ | --------------------- | ----------------------- | ----------------------- |
    | Mergers                                          | 1,530 (3; 1.5 × 10¹⁰) | 5,046 (46; 1.5 × 10¹⁰)  | 3,490 (10; 1.44 × 10¹⁰) |
    | Common-envelope survivors                        | 996 (5; 1.5 × 10¹⁰)   | 1,600 (90; 1.5 × 10¹⁰)  | 1,444 (319; 1.5 × 10¹⁰) |
    | Stripped helium stars                            | 284 (4; 1.5 × 10¹⁰)   | 2,013 (86; 1.49 × 10¹⁰) | 5,020 (993; 9.75 × 10⁹) |
    | Eroded donors                                    | 188 (0; 1.5 × 10¹⁰)   | 1,857 (0; 1.5 × 10¹⁰)   | 4,508 (0; 5.87 × 10⁹)   |
    | Gainers                                          | 189 (0; 1.5 × 10¹⁰)   | 1,858 (30; 1.5 × 10¹⁰)  | 4,544 (615; 1.5 × 10¹⁰) |
    | White-dwarf mergers' products                    | 31 (17; 1.45 × 10¹⁰)  | 58 (16; 1.46 × 10¹⁰)    | 11 (5; 1.04 × 10¹⁰)     |
    | Other (a departing star of its own model's mass) | 132 (0; 1.5 × 10¹⁰)   | 1,825 (0; 1.43 × 10¹⁰)  | 4,450 (0; 5.67 × 10⁹)   |
    - 19% of C's departing pairs depart by less than 1 mmag only (wind accretion).
    - 97% of the pairs have [Fe/H] of −0.5 or more, and 87% of −0.25 or more.

  - **T17.a's closed form has no finite reach at 1.5 × 10¹⁰ years for extreme mass ratios.**
    - The coarse spin reservoir, k′₃ √R̂ f_L^{3/2} (1 + q), grows with m₁ ÷ m₂.
    - The least periastron at which every pair passes over:
      - C: 1.7 × 10⁴ R☉ (2.5 + 0.08 M☉);
      - D: 5.9 × 10⁵ R☉ (8 + 0.08 M☉);
      - E: 1,673 grid points never pass over below 10⁷ R☉, from about 38 M☉ with a 0.08–0.09 M☉
        companion up to 150 M☉ with one of up to 0.53 M☉.
    - So the open periastron bin is sampled out to 10⁷ R☉, not taken as empty.
  - **The grid**, set from the probe:
    - the heavier star's mass, not the hierarchy's primary, so that `cell_of` reads either order:
      12 intervals even in ln m over each band;
    - q (≤ 1): [0.08 M☉ ÷ the band's top, 0.1, 0.2, 0.3, 0.45, 0.6, 0.75, 0.9, 1];
    - log₁₀(Z_fit ÷ 0.02): [−2.301, −1, −0.5, −0.15, +0.176];
    - the periastron: 0.25-dex bins from 1 R☉ (15 in C, 16 in D and 18 in E), then the open bin.
      The generator's 0.1-day period floor puts its closest pairs at 0.49–0.85 R☉, in contact at
      birth; those read `None`;
    - age: 53 bins (one to 10⁵ years, then 0.1 dex to 10^10.1, then one to 1.5 × 10¹⁰);
    - cells: C 6,144, D 6,528 and E 7,296.
  - **The sampling**, 72 pairs a cell:
    - its 16 corners, then R₄ points;
    - eccentricities from Moe and Di Stefano's law at each pair's period, with every fourth
      circular and every eighth at 0.9;
    - the generator's `StarDraws::for_star` under the fit's seed, with η at ±3.5σ for two in
      eight, and the stripped mark and low kick mode set for one in eight;
    - isotropic orientations and uniform phases.
  - **The walk:**
    - Each star's own model, and every member that is not its own track at no offset, is cut at
      its phases (32 parts each, and its knots), its paths' steps, 8 log-even parts of a segment
      and the age bins' edges, and read at 5 points a part.
    - A departure is a state not equal to the star's own model's at the same age, by
      `StarState`'s derived, field-by-field equality. So wind accretion counts, a cooling-fit
      member's included, and a near miss only brightens the bound.
    - The living column also takes each star's own model (the orchestrator's column, for T17.c's
      `Remnants`). So a pair the generator passes over at its +H is bounded even where the
      1.5 × 10¹⁰-year run departs earlier.
  - **The values:**
    - The margin is 0.3 mag, the brightness envelope's.
    - Each value is made cumulative over every wider periastron, then dilated by one cell on each
      of the four axes and by one age bin. The dilation is clipped at a band's edges, not carried
      across layers.
    - Runs are merged at their brightest:
      - the changed column within 0.2 mag (T8.m's rule, which grows past +10);
      - the living column within 1 mag in C and D and 2 mag in E, since T17.c reads it only where
        it is DARK.
    - After the merge, which only brightens, the order is restored:
      - a closer orbit is no fainter than a wider one;
      - the living value is no fainter than the changed one.
    - Values are hundredths of a magnitude, rounded brighter. DARK is 2047 and UNSEEN (alive, no
      V) is 2046.
    - Each cell's own departing samples are stored as a log₂ class. Every cell holds 72 samples,
      stored once a table (`SAMPLES_PER_CELL`).
  - **Storage, format 1:**
    - each segment is 3 base64 characters: a 6-bit run and a 12-bit value;
    - each cell's three row indices take 9 characters;
    - as plain decimals a table would have been some 2 MB, and four-character segments with
      mmag values projected 790 kB for E.
  - **The fits:** each ran under `just _locked` at 8 threads, once the 1-minute load was under 16.

    |                                                       | C                       | D                       | E                       |
    | ----------------------------------------------------- | ----------------------- | ----------------------- | ----------------------- |
    | Samples (64 + 8 held out a cell)                      | 442,368                 | 470,016                 | 525,312                 |
    | Holding a changed star                                | 268,829                 | 347,005                 | 372,716                 |
    | Held-out bins the 64-sample table does not bound      | 0                       | 0                       | 58                      |
    | Held-out changed bins beyond their own cell's samples | 3,064 of 242,662 (1.3%) | 6,166 of 307,398 (2.0%) | 7,856 of 335,340 (2.3%) |
    | Least room before the 0.3 mag margin, mag             | −0.095                  | −0.032                  | −0.688                  |
    | Cells with a changed star                             | 5,168                   | 6,040                   | 6,558                   |
    | Brightest changed value, mag                          | −8.05                   | −8.86                   | −12.85                  |
    | Distinct rows, segments                               | 9,360, 74,933           | 13,389, 117,756         | 11,004, 109,585         |
    | File                                                  | 287 kB                  | 420 kB                  | 402 kB                  |
    | CPU, s                                                | 4,217                   | 6,509                   | 6,519                   |
    | Wall                                                  | 9 min 38 s              | 14 min 50 s             | 15 min 3 s              |
    | Peak RSS                                              | 46 MB                   | 65 MB                   | 70 MB                   |
    | 1-minute load during the run                          | 4–16                    | 7–10                    | 8–11                    |
    - In all: 1.44 × 10⁶ pairs at about 12 ms a pair (the plan said 6–12 × 10⁵ at 10 ms), and
      17,245 CPU-s (4.8 CPU-h), inside the approved 2–7.
    - The probe and the scratch cost, size and reach checks added about 1 CPU-h.
    - All three ran before the owner's shutdown on 2026-10-07 at 21:20. None needed a rerun.
    - The validation compares the held-out samples with the 64-sample table as stored, without the
      reader's widenings below. The committed tables take the held-out samples too.

  - **Three widenings at read time, from the slow test.** "A violation widens the table, never the
    test."
    - **The cooling floor.**
      - The first run of the slow test found 41 bins past their tables in D and E. 40 of them were
        held by pairs whose lighter star was a cooling-fit star of 0.096–0.099 M☉, up to 0.2 mag
        past their stored values. The 41st was the 57.1 M☉ pair below.
      - The cause: the cooling fits are brightest just below 0.1 M☉, where they meet the tracks,
        and the sampler holds the companion at no less than 0.08 M☉. So most of q's first
        interval at low m₁ samples 0.08 M☉ exactly.
      - The engine evaluates a cooling member at its own age (every offset is 0) and at no more
        than 0.1 M☉, whatever wind it accretes.
      - So for a pair whose lighter star lies below 0.1 M☉, the reader (`living_cmag_for`,
        `changed_cmag_for`) takes each value that is not DARK as the brighter of it and the
        cooling fits' brightest at that age bin, 0.3 mag included.
      - The floor is computed once, at its first call: about 10⁶ evaluations of the cooling fits,
        about 0.5 s in a dev build.
    - **E's read margin.**
      - One bin in E remained after the floor: a 57.1 + 3.77 M☉ pair at a periastron of 891 R☉,
        e 0.947, at about 2 × 10⁸ years, 0.53 mag past its widened neighbourhood.
      - E's held-out samples had reached 0.69 mag, against C's 0.10 and D's 0.03.
      - So E's reader brightens every finite value by a further 0.4 mag, 0.7 mag in all
        (`E_READ_MARGIN_CMAG`).
    - **E's read smear.**
      - A first fresh seed (`0x1111_2222_3333_4445`) then found a realised pair of 8.38 + 1.27 M☉,
        at [Fe/H] past the clamp, periastron 1,012 R☉ and e 0.773. At 5–6 Gyr it is at
        M_V −7.57 against its table's −3.16.
      - The channel:
        - the primary's common envelope at 38 Myr leaves a 1.44 M☉ ONe white dwarf;
        - at 5.4 Gyr the companion leaves its main sequence, and its transfer becomes a common
          envelope and a merger;
        - the product, a giant on the white dwarf's core, crosses its helium giant branch at
          −7.6 for about 0.12 Myr.
      - The cell's neighbourhood holds the channel at −8.33 in bins 39–47 (0.63–5 Gyr): its
        samples' companions are shorter-lived, so their bright phases come earlier.
      - The product's age is set by the companion's lifetime, which spans about a dex across E's
        low-q cells. So 72 samples hit its brief phases at scattered bins.
      - E's reader therefore takes each bin's brightest over 3 more bins either way, ±0.3 dex
        (`E_READ_SMEAR_BINS`).
    - Why read-side: all three are applied by the reader, not stored, so the 4.8 CPU-h fit stands.
      A refit at 21 was possible (the placeholder trick, 1.2–1.8 CPU-h a layer), but would have
      taken the CPU past the approved 7 h. The floor also needs the lighter star's exact mass,
      which no cell holds.
    - The deferred bump batch's refit should store E's margin and smear. This is to be added to
      that batch's entry in `deferred-corrections.md` (headed there "The 21 → 22 batch", its number
      before plan 14's batches took versions 22–24; it now follows plan 14's 23 → 24), which
      today says only "refit the tables".
  - **The slow test** (`the_pair_light_tables_bound_evolved_pairs`):
    - It takes 10⁴ pairs a layer sampled as the fit samples them, on a seed of the test's own,
      and about 9,300–9,650 generated pairs a layer near the Sun whose heavier star lies in the
      layer's band: 5.8 × 10⁴ pairs in all.
    - Result: 0 violations and 0 engine panics. It fails past 5 panics a set.
    - Cost: 157 s wall at 8 threads, about 1,250 CPU-s.

    | Least room before the margin, mag | C     | D     | E              |
    | --------------------------------- | ----- | ----- | -------------- |
    | Sampled pairs                     | +0.12 | −0.04 | −0.30 (of 0.7) |
    | Realised pairs                    | +0.10 | +0.06 | −0.04          |
    - Five seeds in all: the committed one, and four more, not committed (`0x1111_2222_3333_4445`,
      `0x5eed_0b17_dead_beef`, `0x7a1e_0017_0000_0003`, `0x2468_ace0_1357_9bdf`).
      - With the three widenings: 0 violations in about 2.9 × 10⁵ pairs.
      - E's least room is −0.26 to −0.33 mag of its 0.7 on sampled pairs, and −0.06 or better
        on realised ones.
      - C's and D's least room is no worse than −0.10 and −0.04 mag of 0.3.
    - The widenings were set on the first three seeds. The last two, which were never looked at
      before, also show no violation.
    - One engine panic, on `0x7a1e_…`, was caught and counted: the same twin channel, 33.0 +
      31.9 M☉ at [Fe/H] −2.23.
    - Pairs with a star below 0.1 M☉ (R06.T8.g's science check, for T17.c's `Detached`), with
      those holding a changed star at some age in the 1.5 × 10¹⁰-year run:
      - sampled: C 927 (610 changed), D 429 (392), E 419 (402);
      - realised: C 155 (43), D 6 (2), E 0.

      The walk counts such a member's wind accretion as a departure, so the tables include it.

  - **The engine finding** (deferred, not fixed; `deferred-corrections.md`, the deferred bump
    batch's engine work):
    - `rlof.rs`'s debug assertion, "a transfer step from a donor with nothing living", fires
      for 1 in 3.9 × 10⁴ of E's samples.
    - The pair: E's cell 3579, sample 49 under `FIT_SEED`, a 32.75 + 31.83 M☉ twin at
      [Fe/H] −1.98, circular at 65.8 R☉.
    - A release build (the fit's and the game's) goes on:
      - stable transfer from the primary at 6.15 Myr;
      - the primary's black hole at 6.74 Myr;
      - the secondary's common envelope at 8.08 Myr, which leaves a 19.9 M☉ helium star;
      - that star gives mass to the black hole until it dies mid-transfer at 8.5057 Myr;
      - the engine then merges the pair into one 31.65 M☉ black hole.
    - Nothing lives after 8.5 Myr. The table holds the changed stars to about 10⁷ years and
      nothing after, as the release generator gives them. The light is the same however the
      death is handled.
    - Physically, BSE (Hurley, Tout and Pols 2002, §2.5 and appendix A1) collapses the helium
      star with its mass loss and kick, leaving a black-hole pair or a disrupted one, not an
      instant merger.
    - The slow test catches such panics and counts them apart.
  - **Deviations:**
    - The runs went under `just _locked` at 8 threads (the orchestrator, 2026-10-07), not outside
      the heavy lock at `CPUQuota=400%` as the task text has it.
    - The orchestrator added a living column, beside the changed one.
    - A cell's departing count is stored as a log₂ class, not as the share itself: class c ≥ 1
      holds 2^(c−1) to 2^c − 1 of `SAMPLES_PER_CELL`.
    - The committed tables take the held-out samples too. The validation is of the 64-sample
      table.
    - E's living column merges within 2 mag.
    - The cooling floor and E's margin and smear are applied in the reader, not in the fit.
  - **What the sampling leaves out, to fix at the deferred bump batch's refit** (the science check):
    - **Eccentricities.** The law's are clamped at 0.95, and the high extreme is 0.9.
      - At a fixed periastron the generator's law reaches e → 1, held at 0.9999
        (`stability.rs`).
      - A Monte Carlo of its own laws puts 9–10% of interacting pairs above 0.95.
      - Covered today only by the slow test's realised pairs, at the generator's own e.
      - At the refit: e = w(1 − c) ÷ (1 − wc), with w = u^(1/(1+η)) and c = (P(r_p) ÷
        2 d)^(−2/3), capped at 0.9999.
    - **η.** The extremes stop at ±3.5σ.
      - The η = 0 tail (z = −0.5 ÷ 0.07), where a giant's tip is brightest, is unsampled. R06's
        `ETA_DRAWS` and T8.m's phase envelope both sample it.
      - It affects one star in 4,300, and T17.c's interface takes no draws.
    - **Kicks.** The only kick extreme is the low mode, which reaches only companion-stripped
      progenitors below the ramp. Complete fallback is never forced.
    - **Common envelopes.** There is no common-envelope draw: `BinaryParams` fixes α_CE = 1 and
      λ = 0.5.
    - **The smear's case also applies to C and D**, whose low-q cells span a similar spread in
      companion lifetimes. No seed found a violation there.
    - **E's 0.7 mag sits at the observed maximum.** At the refit, re-measure the held-out room
      with the smear in place, and set the margin with headroom.
  - **White dwarfs are dark** (R06's ask A4 interim).
    - The tables hold no remnant rows. `Remnants` (living DARK) and `Unchanged` are sound only
      while white dwarfs have no V.
    - A white dwarf the binary makes can be far younger and hotter than either star's own at the
      same age.
    - When A4 lands, the tables must be refitted with a white-dwarf column, walking the
      `Member::Remnant` white dwarfs through the new photometry.
  - **Reviews:**
    - **rust-reviewer.** Its must-fixes are applied:
      - the sampling counts are checked against overflow (`Sampling::new`, with a test);
      - `generator` names its errors: a placeholder is `None`, and a malformed table panics;
      - the float comparisons and the state comparison's comment are corrected;
      - `widened` takes its rows by value;
      - the comments say why.
        Its should-fixes are applied too:
      - `# Panics` notes the engine's debug assertion;
      - `unpack` refuses count classes outside 0–32;
      - private fields with getters (`PairRows`, `PackedPairLight`, `Sampling`);
      - units in names;
      - tests for the error paths;
      - narrower visibility (`unit_point`, `rows_of`, and `light::passed_over` back to private);
      - three doctests and `#[must_use]`.
        Left as they are:
      - `count_class` and `to_cmag` stay public, since the reader's public docs define the stored
        format through them;
      - the separators in `DIMENSIONS` wait for the refit (above);
      - the photometry callback stays `&dyn`.
    - **determinism-auditor.** No must-fix. The floor and the decoded readers are now pinned by
      the golden `stellar/pair_light_tables` and a fresh-build test. Fingerprint probes of the
      sampler's extreme branches would make the committed tables stale, so they wait for the
      refit.
    - **plan-conformance-reviewer.** No must-fix. This entry's figures are corrected to the logs,
      and the deviations above added.
    - **science-checker.** No must-fix. Its should-fixes are the sampling gaps and the white-dwarf
      note above, and the periastron edge's comment, corrected.
  - **Not built:** the core-inertia column (the open option), and T17.c's verdicts.
  - **At the deferred bump batch:**
    - refit the three tables, storing E's read margin and smear and the cooling floor, and
      sampling the gaps above;
    - re-run the slow test.
- **P11.T17.c as built** (2026-10-08, at version 21; `decision-p11-t16-hierarchy-bound.md` §5;
  the orchestrator's rulings of 2026-10-08; `decision-r06-t8h-warm.md` §5). No generated output
  moves, and there is no bump: only the census reads the bound.
  - **Built:**
    - `stellar/binary/light.rs`: `pair_light_bound` answers all four verdicts.
      - New public, re-exported from `stellar::binary`: `RUN_HORIZON_PAST_WINDOW_YEARS`,
        2H + L = 264,144 years, which states the bound's input contract.
      - Crate-private: `THIN_DEPARTING_CLASS` (2); `detached` (T17.a's items 1–3 and the new item
        4); `tabled` (the tables' reading, which refuses an empty range of bins); `bound_with`
        with `Tables`, so that T17.a's tests and tallies still read the closed form alone.
      - `pair_light_bound` documents its verdicts' order, its `None` cases and a `# Panics` (a
        committed table that cannot be read, as `PairLightTable::generator`).
    - `stellar/binary/pair_light.rs`:
      - `PairLightTable::cell_of`: `PairGrid::cell_of` bit for bit, from edges cached at decode,
        through a shared `PairGrid::cell_with`. Computing the edges cost some 60 `exp` calls a
        query, most of the 1 µs budget.
      - `is_own_track`, `member_cuts` and `part_points` widened to `pub(super)`, for the slow
        test's walk.
    - `benches/binary.rs` prints each verdict's count. `.config/nextest.toml` gives the slow test
      eight slots.
    - The golden `stellar/pair_light`, re-blessed at 21. 103 of its 256 verdicts moved, all from
      `None`: 89 to `Bright`, 11 to `Unchanged` and 3 to `Remnants`. Each `Bright` gained a line
      pinning its magnitude's bits. None of its reach-table lines and no `Detached` moved. It
      passes on wasm32-wasip1.
    - Fast tests:
      - `each_verdict_only_loosens_as_the_window_widens`, beside T17.a's `Detached` test;
      - `the_bound_does_not_depend_on_what_was_asked_before`, `assert_order_independent` over 150
        queries of C, D and E, a third with a star below 0.1 M☉;
      - `the_tables_answer_remnants_unchanged_and_bright`, its `Bright` held to the engine's own
        Algol-like pair;
      - `a_thin_bin_is_not_bounded`;
      - `a_light_members_pair_is_detached_only_if_it_cannot_interact_by_plus_h`;
      - `the_table_reads_a_pairs_cell_as_its_grid_does`.

      T17.a's tests read the closed form alone (`closed`, `Tables::Skip`) wherever they test
      `Detached`. `a_pair_whose_star_may_have_exploded_is_not_bounded` became `…_is_not_detached`,
      since the tables now answer such pairs.
  - **The reading** (the module docs):
    - The table is the layer's whose band holds the heavier star's initial mass, C's at 2.5 M☉.
    - Every age bin from the window's start to its end is read through `living_cmag_for` and
      `changed_cmag_for`, so the cooling floor and E's margin and smear apply.
    - `Remnants` where the living value is DARK in every bin; `Unchanged` where the changed value
      is; `None` for a thin bin; otherwise `Bright(M)`, M the brightest changed value.
    - An UNSEEN changed value (a departing star with no V) gives M = +20.45, the faintest stored.
    - `None` outside the tables: a heavier star outside 0.75–150 M☉, a periastron below 1 R☉, a
      window ending past 1.5 × 10¹⁰ years.
  - **Deviations:**
    - **`Remnants` is asked before `Detached`**, not after as the task text has it.
      - Otherwise a narrow window's `Detached`, whose stars take their own bounds (possibly not
        dark), could be followed by a wider window's `Remnants`, which gives nothing: a tighter
        answer over a wider window, against inclusion monotonicity.
      - Asked first, `Remnants` over a window holds over every window inside it.
      - The cost is none: pairs the closed form calls `Detached` read `Remnants` where the tables
        find nothing living, which is tighter.
      - Confirmed 2026-10-08 (`decision-p11-t17c-bright.md` §1).
    - **The thin rule** (the task's "undersampled or borderline"). Every cell holds 72 samples, so
      none is undersampled. A bin whose changed value is not DARK and whose cell's own samples
      hold one to three departing stars or products there (count class ≤ 2) is within the margin
      of `Unchanged`'s boundary: `None`. A bin whose changed value comes from the neighbours alone
      (own count 0) is as consistent with `Unchanged` as with `Bright`, and reads `Bright`.
    - **The sub-0.1 M☉ rule, as built.** The ruling's "cannot be run by +H" is read as "cannot
      interact by +H". Confirmed 2026-10-08 (`decision-p11-t17c-bright.md` §1).
      - A pair that `run_pairs` runs only because it holds a remnant is still one detached
        segment of its own models (`run_pair`'s pre-test gate), so its cooling member accretes
        nothing. The engine steps a pair, and the member accretes, only if it can interact by +H.
      - The window's ages are light-time ages, so the age at +H is at most 2H + L past the
        window's end. Such a pair is `Detached` only if the closed form's items 1–3 also hold
        there; otherwise the tables answer.
      - The ruling's other branch, the accretion's brightening bounded inside the margin, is not
        built.
      - `light.rs`'s "accrete no wind on their own tracks" now says it of stars of at least
        0.1 M☉.
    - **The tables are read for exact masses only.** `pair_light_bound_over` over mass intervals
      stays `Detached` or `None`, as T17.a's width test needs.
    - **The slow test's pairs:**
      - every star–star pair of every attempt `hierarchy_bound` lists, as the census asks them, not
        only the attempt kept. Which attempt is kept is known only by generating the system, and
        every attempt's draw follows the same laws;
      - its light-member pairs are the near-Sun pairs with the lighter star put at 0.08–0.1 M☉ on
        the same drawn orbit. Realised ones are too few: T17.b counted 155, 6 and 0 in C, D and E.
    - **`Bright` is checked against M alone**, stricter than "the brighter of its own bound and
      M": the stars that do not depart are their own models, which R06's tests bound.
    - **The slow test ran under `just _locked` at eight threads**, on the orchestrator's
      instruction for T17.c.
    - **The census's counts move.** R06.T8.g's `StarBounds` reads the bound, so its pair tallies
      and `candidates_opened` fall where the tables now answer. The stars the census lists do not
      move.
  - **The slow test** (`the_pair_verdicts_hold_against_the_engine`, seed `0x7e57_0017_c0c0_a11e`,
    its own galaxy):
    - Per layer C, D and E: 10⁵ pairs near the Sun, 2.5 × 10⁴ in the bulge and 10⁴ with a star
      below 0.1 M☉, so 4.05 × 10⁵ pairs, 3 × 10⁴ of them not realised. Each is checked in an old
      window, which ends up to 2H + L before the record's age at +H, and in a young one, whose +H
      age is log-uniform over 10⁵–10⁸ years. The windows are a point, up to 1,000 years, up to
      3 × 10⁵ years (the census's), or up to 0.5 dex (wide).
    - The truth is `evolve` run to the +H age, whose gate is `run_pairs'`. Each state in the
      window, read at T17.b's walk's cuts, is compared with its own model's. A `Detached` pair is
      also held to `can_interact` at its window's end.
    - **0 violations and 0 engine panics** in 8.1 × 10⁵ checks, in each of two runs at eight
      threads under the heavy lock: 498 s at a 1-minute load of 2–8, and, after the reviews (with
      the like-for-like count below), 597 s at about 10. Both gave the same verdicts.
    - Verdicts over the census's windows near the Sun, %:

    | Layer, ages | `Detached` | `Unchanged` | `Remnants` | `Bright` | `None` (of it thin) |
    | ----------- | ---------- | ----------- | ---------- | -------- | ------------------- |
    | C, old      | 75.17      | 0.01        | 0.34       | 22.39    | 2.10 (1.88)         |
    | C, young    | 99.38      | 0.33        | 0          | 0.23     | 0.07 (0.02)         |
    | D, old      | 21.75      | 0.58        | 14.44      | 59.14    | 4.08 (4.02)         |
    | D, young    | 96.42      | 0.10        | 0          | 3.32     | 0.15 (0.14)         |
    | E, old      | 0.68       | 1.20        | 29.65      | 65.72    | 2.76 (2.76)         |
    | E, young    | 65.43      | 1.00        | 0.24       | 31.18    | 2.15 (2.15)         |
    - In the bulge, old: C 66.80 / 0.02 / 0.81 / 29.40 / 2.97, D 20.14 / 0.36 / 18.50 / 57.72 /
      3.27, E 0.39 / 0.77 / 36.51 / 60.75 / 1.58. Young, as near the Sun to within 0.6.
    - With a star below 0.1 M☉, old: C 70.35 / 0.03 / 0 / 27.69 / 1.93, D 11.02 / 0 / 0 / 84.63 /
      4.34, E 0.53 / 0 / 0 / 91.62 / 7.85.
    - **The margin used.** The least room, a held departing star's V less M (margin included):
      - C 0.61 mag and D 0.44, of their 0.3: none used;
      - E 0.40, of its 0.7: 0.30 used;
      - with a star below 0.1 M☉, where the cooling floor (margin 0.3) sets M: C 0.67, D 0.31 and
        E 0.34.
    - **The thin rule's cost and its case.** It makes 1.9%, 4.0% and 2.8% of C's, D's and E's old
      pairs near the Sun `None`. Without it their `Bright` would have held, but nearer M. In E's
      old pairs near the Sun there was 0.25 mag of room (0.45 of the 0.7 used), against 0.68 for
      their other `Bright` pairs.

  - **Inclusion monotonicity** (`each_verdict_only_loosens_as_the_window_widens`): over 10⁴ random
    pairs, a fifth with a star below 0.1 M☉, and 600 generated pairs of C, D and E, each verdict
    over a window is no tighter than over a window inside it. Every verdict occurs.
  - **Cost** (`binary/pair_light_bound/queries`, under the heavy lock at a 1-minute load of 5;
    provisional): 561 µs for 1,024 queries, 0.55 µs a call, against the 1 µs target. The queries
    give 518 `Detached`, 17 `Unchanged`, 26 `Remnants`, 410 `Bright` and 53 `None`.
  - **`just fit-check`:** 26 fresh, 6 provisional warnings (as before), 0 failures.
  - **Findings, for R06.T8.g and the deferred bump batch's refit** (reported to main, not fixed):
    - **`Bright`'s M is loose.** Over the census's windows its median is M<sub>V</sub> −6.4 in C,
      −7.3 in D and −5.0 in E (old, near the Sun; 90% brighter than −3.6, −0.8 and −0.5). So nearly
      every `Bright` pair's record stays listable and is generated. Only 21%, 8% and 1% of C's, D's
      and E's old `Bright` pairs hold a departing star in their window.
      - Most of it is the walk's. Every state of a pair the engine steps counts as a departure,
        from its first arrival, wind accretion included, and every sample is run to
        1.5 × 10¹⁰ years. The generator runs a pair only to its +H, and its gate leaves the pair
        its own models until it can interact. This is also why `Unchanged` is near 0 in C.
      - The lever, for the refit: drop each sample's departures before its pre-test's
        interaction age less 2H + L, which the gate makes exact. Most of these `Bright` pairs
        would become `Unchanged`. The rest is the dilation over each cell's neighbours.

        _Ruled 2026-10-08 (`decision-p11-t17c-bright.md` §3.1): by the code, only members below
        0.1 M☉ depart before an interaction. A star of at least 0.1 M☉ stays on its own track,
        keeping plan 06's mass and accreting no wind, until Roche-lobe overflow or a common
        envelope. So the lever acts on the light-member cells alone, and is folded, narrowed, into
        the deferred bump batch's refit after a probe. `Bright`'s looseness is the tables'
        aggregation: each value is cumulative over every wider periastron, dilated, merged, and
        smeared in E. Its levers are deferred (`deferred-corrections.md`, "Census cost")._
    - **The core-inertia column** (T17.b's open option), like for like. Over the census's old
      windows near the Sun, the pre-test passes over 81.7%, 29.0% and 7.0% of C's, D's and E's
      pairs, and `Detached` takes 75.2%, 21.8% and 0.7%. Of the pairs it misses, these go to
      `Bright` or `None`, where nearly all are generated:
      - C: 6.4% of all its pairs (5.5 `Bright` and 0.8 `None`);
      - D: 4.5% (4.2 and 0.2);
      - E: 3.5% (3.4 and 0.1).

      The rest of those it misses are `Remnants` or `Unchanged`, and lose nothing: D 2.8%, E 2.8%.
      The young windows lose under 1.5% in C and D. So the loss matters most in C, where it is
      some 6% of pairs, and the column would recover part of it. It is not built: the
      orchestrator decides.

      _Ruled 2026-10-08: not built in RM3. It is at most 1–2% of the cold census
      (`decision-p11-t17c-bright.md` §3.2)._

    - **The accretion's brightening** (the science check). 10⁻³ M☉ moves V by about 0.15–0.2 mag
      at 0.08–0.1 M☉ (Baraffe et al. 2015 at 5 Gyr, with Pecaut and Mamajek 2013's BC<sub>V</sub>),
      not R06.T8.g's 0.05–0.1, and by more just above the hydrogen-burning limit. The rule does not
      change: such pairs are already kept out of `Detached`. `light.rs` states the figure; the task
      text quotes the ruling's.
    - **White dwarfs are dark** for all three tabled verdicts, not only `Remnants`. The tables
      hold no remnant's light, and a binary-made white dwarf can be younger and hotter than either
      star's own, or exist where the star's own model is still a star. The docs say so; the A4
      refit adds the white-dwarf column (T17.b's note).
    - **White-dwarf mergers in C and D** (the science check). A periastron bin of 0.25 dex spans
      about a dex of merger ages (Peters 1964), so in C and D a verdict can fall in an empty bin
      between sampled merger products, the case E's smear covers. The slow test bounds the miss
      rate at 95% to about 2 × 10⁻⁴ per D `Remnants` verdict and 10⁻⁴ per E verdict, but C had
      only 430 `Remnants`. At the refit: smear C's and D's cells that hold a product after both
      stars' own deaths.
    - **The truth's sampling is the fit's**: the slow test reads states at T17.b's walk's cuts and
      five points a part, so a phase briefer than a part escapes both.
  - **Reviews:**
    - **rust-reviewer.** No must-fix. Applied: `THIN_DEPARTING_CLASS` crate-private;
      `pair_light_bound`'s `# Panics`, and its docs summarising the verdicts and `None` cases;
      the edge cache's measurement in its doc; H read from `CLOCK_WINDOW_H`; a test doc narrowed.
    - **determinism-auditor.** No must-fix or should-fix. Applied: `tabled` refuses an empty range
      of bins (else `Remnants`); the order-independence test; `Bright`'s magnitude pinned as bits.
      Noted: on wasm32-wasip1 a panic aborts, so the slow tests' `catch_unwind` counts nothing
      there (T17.b's has the same exposure).
    - **plan-conformance-reviewer.** No must-fix. Its should-fixes: this entry's counts and
      figures corrected, the like-for-like loss measured, the census's counts noted, and the
      deviations above. Applied too: T17.a's tallies on the closed form, and the Algol test held
      to the engine.
    - **science-checker.** One must-fix, applied: `RUN_HORIZON_PAST_WINDOW_YEARS`'s doc derived
      2H + L wrongly (the value was right). Its should-fixes are the accretion figure and the
      white-dwarf note above; its considers, the C and D merger gaps and the cooling floor's DARK
      bins, are recorded here and in item 4's docs.
  - **At the deferred bump batch:** re-run the slow test and the monotonicity test after the tables'
    refit. Item 4 already checks for sudden deaths by +H, which T4.l's passed-over collapses will
    hand to the engine.
- **P11.T17.c's follow-up: capped timelines, and the held floor** (2026-10-08, at version 21;
  R06.T8.g's final gates). No generated system moves, and there is no bump: only the census reads
  the bound. The census generates more records, and where a capped pair's held star is listable
  it now lists it, as its brute-force oracle always did; elsewhere it lists the same stars.
  - **The failure.** R06.T8.g's slow test `the_star_bound_holds_for_realised_systems` found one
    system in 1.2 × 10⁶ whose star shone where its pair's bound was dark: `SystemId(0x61fec2d802000037)`,
    a bulge grid record of layer D (primary 6.286 M☉, 8.704 Gyr, [Fe/H] +0.556, attempt 0). At the
    epoch and 900 years before it, both stars are on the helium main sequence, at M<sub>V</sub>
    2.52 and 1.30, where the tables read `Remnants`.
  - **The diagnosis** (`evolve` on its pair, 6.286 + 5.588 M☉, periastron 15.7 R☉): a known
    deferred engine defect, **finding F15**, in a capped timeline.
    - 61.9–62.1 Myr: the primary, in its Hertzsprung gap, transfers stably onto the secondary
      (5.59 → 10.65 M☉), and is stripped at 62.27 Myr to a 1.17 M☉ helium star.
    - 74.73 Myr: the rejuvenated gainer leaves its main sequence, engulfs the helium star, and the
      common envelope strips it to a 2.20 M☉ helium star.
    - From 75.35 Myr that helium star fills its lobe and feeds the 1.14 M☉ helium star, then at
      τ = 0.996. Each step aims at the accretor's main-sequence end and lands short, since
      `rejuvenated_tau` lowers a helium accretor's τ by m₀ ÷ m₁. The segments shrink
      geometrically (2.15 Myr, 52 kyr, … 794 years) to the 64-segment cap at 77.95 Myr.
    - The stretched last segment holds both helium stars, 1.218 M☉ at τ 0.99994 and 2.008 M☉ at
      τ 0.78, to the age asked. Their own lives are 13 and 5 Myr (HPT equation 79).
    - The tables did nothing wrong. Their cell (D 5359: 5.98–6.59 M☉, q 0.75–0.9, the top
      metallicity interval, periastron 10–18 R☉) is DARK from 4 Gyr, since none of its
      neighbourhood's samples was capped. It is neither the thin rule nor E's smear, which D does
      not read: a rare engine state that 72 samples a cell do not reach.
  - **How common** (scratch probes, every timeline run as `run_pairs` runs it):
    - realised pairs, as `hierarchy_bound` lists them, 10⁵ a layer near the Sun and in the bulge
      (a seed of the probe's own): 18 capped of 6 × 10⁵ (3.0 × 10⁻⁵), 6 in each of C, D and E;
    - D's table cells of 5–8 M☉, q 0.45–1, the top metallicity interval and periastra of
      1–316 R☉, 300 samples each: 6 capped of 6 × 10⁴ (10⁻⁴). Wider samples of the tables' cells
      (`sample_input`, a seed of the probe's own): E's twins (q 0.75–1, periastra 32–3,162 R☉,
      every metallicity) 41 of 38,400 (1.1 × 10⁻³); C's (1.4–2.5 M☉, q 0.75–1, 10–1,000 R☉) 3 of
      38,400; D's (q 0.3–1, 3–1,000 R☉) 19 of 6 × 10⁴. None was capped during a pinned hold;
    - three ways in, all with an accretor the binary carries on its main sequence (P11.T4.g's
      `Member::MainSequence`), which the stretched segment holds at its last mass and τ for ever:
      F15's helium accretor fed by a helium star; **the same for a hydrogen accretor above
      1.25 M☉** (below); and P11.T4.g's finding C2, a helium accretor beside a hydrogen-rich or
      white-dwarf donor, whose swell and strip repeat (now seen in C and D, not only E).
    - What the held stars are: helium stars of 0.74–2.63 M☉ (M<sub>V</sub> 1.0–3.8);
      main-sequence donors of 2.3–4.8 M☉ (−0.6 to +1.4); and main-sequence gainers at τ = 1, of
      8.9 M☉ in D (−3.48) and of 16–56 M☉ in E (−4.9 to −7.6), the last four in near-Sun twins
      of q 0.95–0.98 and periastra of 1,000–1,650 R☉.
    - Against T17.c's verdicts, besides the bulge record: a near-Sun E pair (17.20 + 16.32 M☉)
      whose 15.96 M☉ gainer at M<sub>V</sub> −4.94 lives from 10.8 Myr on read `Remnants` at
      0.1–8 Gyr, and another (8.14 + 4.76 M☉) read `Bright(−0.49)` beside its held donor at
      −0.499. T17.c's slow test and T8.g's met none of them by chance.
  - **A new engine finding (proposed F18): F15's stall catches hydrogen accretors too.**
    - `rejuvenated_tau` lowers τ by m₀ ÷ m₁ for any mixed accretor: a helium star, or a hydrogen
      star outside 0.35–1.25 M☉. Fed slowly at its main sequence's end, its boundary step lands
      short, closes a segment, and the next step is shorter: in D's sample a gainer of 8.88 M☉
      fed by a 0.97 M☉ helium giant took steps of 2.6 years down to 0.47 years.
    - P11.T4.m's item C drops the factor for helium accretors only, since BSE's code keeps it for
      hydrogen ones (`evolv2.f` 1895–1897; Hurley, Tout and Pols 2002, §2.6.6, say a helium
      accretor is rejuvenated the same way, but the code excludes kw 7). So this stall outlives
      T4.m.
    - BSE aims its steps at the main sequence's end too (`evolv2.f` 1458, 1957–1960). It escapes
      the shrinking steps through its least step of 10⁻⁷ Myr, the aim's release after 1,000
      iterations, and having no cap on segments. The engine's shortfall shrinks each step by a
      factor of about τ Ṁ t_MS ÷ m, so its steps converge without end wherever that is below 1.
    - The lever, for the deferred bump batch: a least step, as BSE's, or a boundary step that falls
      short only by the rejuvenation taking the boundary. With T4.m's C2 and F15 work, it should
      leave no capped timeline. Re-run this follow-up's probes then, and drop the held floor if
      none is capped.
  - **The widening: the held floor**, read-side, as T17.b's widenings are. Built:
    - `pair_light::held_floor(fe_cell, total_msun)`: for 57 nodes of the pair's total mass, even
      in ln m from 0.1 to 300 M☉, and each metallicity interval, the brightest V of a hydrogen or
      helium main-sequence star of at most the node's mass (`sse::main_sequence_structure`, the
      state the engine gives such a member, through plan 06's photometry), at 33 values of τ, 5
      masses an interval and 5 metallicities, edges included, less 0.3 mag; and the first age bin,
      that of the least main-sequence lifetime of such a star. No star of the pair can end its main
      sequence, or be stripped, sooner, since accretion only lowers τ. Built once (about 0.3 s).
    - Values in the top metallicity interval, M<sub>V</sub>: +0.35 at 2 M☉ (from 1 Gyr), −2.68 at
      5, −4.78 at 11.9 (the bulge pair's), −6.14 at 20, −7.53 at 40, −11.64 at 150 (HPT's terminal
      main sequence, extrapolated).
    - `light.rs`: where the closed form does not call the pair `Detached` at the window's end,
      `tabled` reads each bin from the floor's first one as the brighter of its value and the
      floor, DARK included. A pair the closed form calls `Detached` there has not been stepped,
      and reads the tables as they are.
    - So `Remnants` is answered only by pairs that cannot have interacted by the window's end, and
      `Unchanged` only before any star of the pair can have ended its main sequence. Inclusion
      monotonicity holds: the floor is per bin, and if the closed form fails at a wider window's
      end and holds at a narrower one's, the narrower reads `Remnants` or `Detached`.
    - **Narrower ones were rejected as unsafe.** Every pair that may interact can be capped, in
      any layer, at any mass ratio seen (0.27–0.98), and a held gainer can carry nearly the pair's
      whole mass. A helium-only floor would leave the E gainers dark; restricting it by mass ratio
      or periastron rests on 24 capped pairs, not on the engine.
  - **Its cost** (R06.T8.g's sampled cold bench near the Sun, `census_near_sun/cold`, T7.b's caps
    by ray, `HYPERION_SKY_BENCH_SAMPLE` 1,000, 3 workers, unlocked, so provisional; the same tree
    without the floor run beside it):

    | Generated records, % | C     | D     | E     | C–E   |
    | -------------------- | ----- | ----- | ----- | ----- |
    | without the floor    | 19.66 | 48.98 | 69.37 | 35.34 |
    | with it              | 19.67 | 52.55 | 84.06 | 39.27 |
    - Pairs, without → with (%): C `Remnants` 0.44 → 0.22; D `Remnants` 15.94 → 2.14,
      `Unchanged` 0.58 → 0, `Bright` 58.95 → 73.32; E `Remnants` 31.85 → 0.02, `Unchanged`
      1.13 → 0, `Bright` 64.06 → 97.03. The listed stars are the same 51.
    - The cold estimate rose 18% in back-to-back runs (7.5 → 8.9 × 10⁵ CPU-s, both under shared
      load), nearly all of it E. **Not negligible**: E's `Remnants` pairs were what kept a sixth
      of its records from being generated, and its floor, a terminal-main-sequence star of
      8–300 M☉, is listable across E's reach.
    - `binary/pair_light_bound` (under the heavy lock): 570 µs for 1,024 queries, 0.56 µs a call
      (+1.5%), against the 1 µs target. The queries give 518 `Detached`, 4 `Unchanged`, 1
      `Remnants`, 448 `Bright` and 53 `None` (17, 26 and 410 of the middle three before).

  - **Tests:**
    - `a_capped_timelines_held_stars_are_bounded` (fast): D's two capped samples, a hydrogen
      gainer at τ = 1 (M<sub>V</sub> −3.48, cell 4817) and F15's helium pair (cell 4273), each at
      18 windows from its cap to 1.5 × 10¹⁰ years, held to the engine as T17.c's slow test holds
      it; never `Remnants` or `Unchanged`.
    - `the_capped_bulge_record_is_bounded_star_by_star` (fast, `sky::census::cell`): the bulge
      record, both stars at both of T8.g's times.
    - `the_held_floor_bounds_a_held_main_sequence` (fast): 2,000 random stars off the grid, both
      kinds, against the floor and its first bin; monotone in mass; `None` past 300 M☉.
    - T17.c's verdict tests: the neutron star and white dwarf 1,000 au apart is now `Bright` at the
      floor, not `Remnants`; `Unchanged` is shown by two B stars 0.03 au apart at 0.24 Myr. The
      order-independence test gained four fixed queries that answer `Remnants` and `Unchanged`.
    - The goldens, re-blessed at 21 (no output moves): `stellar/pair_light`, 35 of 256 verdicts
      (29 `Bright` brightened to the floor, 3 `Unchanged` and 3 `Remnants` to `Bright`), no
      `Detached` or `None` moved, no reach-table line; `stellar/pair_light_tables`, 8 lines added
      (the floor's first bins and values per metallicity interval).
    - The probes, with the floor: every one of 69 capped samples (D's 6, and E's 41, C's 3 and
      D's 19 of the wider samples) holds against the engine at 14 windows from its cap to
      1.5 × 10¹⁰ years: 0 violations.
    - **T17.c's slow test** (`the_pair_verdicts_hold_against_the_engine`, under the heavy lock):
      0 violations and 0 engine panics in 8.1 × 10⁵ checks, 742 s. Old near-Sun shares now
      (`Detached` / `Unchanged` / `Remnants` / `Bright` / `None`, %): C 75.17 / 0 / 0.17 / 22.56 /
      2.10; D 21.75 / 0 / 1.86 / 72.31 / 4.08; E 0.68 / 0 / 0.03 / 96.54 / 2.76. Least room: C
      0.61, D 0.44, E 0.68 mag.
    - **R06.T8.g's slow test** (`the_star_bound_holds_for_realised_systems`, in the same hold):
      passes, the bulge record included, 998 s. 1.2 × 10⁶ systems; 1,817,014 stars checked star
      by star, least margin 0.305 mag; 45,040 against the widened envelope; pairs 837,564
      `Detached`, 6 `Unchanged`, 17,366 `Remnants`, 2,778,748 `Bright`, 90,958 `None`.
    - Gates: fmt; clippy `-D warnings` native and wasm32-wasip1 (hyperion-sim, all targets);
      `stellar::binary::` and `sky::census::` (182); the binary doctests (10); the fast tests of
      `--test sky_census` (6); the changed tests on wasm32-wasip1 (38), goldens included.
  - **Residual risk.** The floor's first bin rests on the cap's causes seen, each of which needs a
    star at its main sequence's end or stripped. A cap of another cause before then, in a young
    window, would not be covered; none of the 87 capped pairs found was. The floor's value covers
    any carried main-sequence member. A pinned primary held (`Member::Frozen`) when its timeline
    is capped would be held for ever too, brighter than the floor; none of the 87 was.
  - **For `deferred-corrections.md`** (reported to main): the proposed F18 and the C2 caps in C and
    D, with T4.m, in the deferred bump batch's engine work; then the follow-up's probes again, and
    the floor dropped if no timeline is capped, which restores D's and E's `Remnants` and the 18%.
- **The cooling floor as a fitted table** (lane perf-native-tests, 2026-10-11, at version 21;
  `decision-test-coverage.md` §3.2, N7, adopted). No generated output moves.
  - The floor of P11.T17.b's first widening was built lazily, once a process: about 1.1 × 10⁶
    evaluations of the cooling fits, 2.6 s in a test build, paid again by every test process that
    read a pair whose lighter star lies below 0.1 M☉ (some ten fast tests, and every census's
    first sky).
  - It is now the fitted table `tables::binary_cooling_floor` (`COOLING_FLOOR_CMAG`, 4 metallicity
    intervals × 53 age bins of `i16`), written by `hyperion-fit`'s fast task
    `binary_cooling_floor` from the sim's `pair_light::build_cooling_floor_cmag`, the old lazy
    build's code. `cooling_floor_cmag` reads the constant.
  - Freshness: the fast test `the_lazy_values_are_fresh_builds` holds every committed value to a
    fresh build on every run, natively and on wasm32-wasip1, both to its own copy of the formula
    and to `build_cooling_floor_cmag`; `just fit-check` checks the table's inputs hash, its body's
    hash and a fingerprint of 34 probes (the grid's two counts, and at 16 cells the fits'
    brightest V and the stored value); the slow pass's `--rerun-fast` reruns the task and compares
    bytes. The golden `stellar/pair_light_tables`,
    which pins the floor's values, is unchanged.
  - Written with `cargo run -p hyperion-fit -- run binary_cooling_floor --since 21`, the dev
    profile, whose sim is at opt-level 2 (not `just fit`'s release build, to spare it): the
    output is the same bits in any profile, and a rerun on one thread wrote the same bytes.
    The run wrote the table, its lock entry and its `MANIFEST` row but not its `pub mod` line in
    `tables/mod.rs`, added by hand, against `task.rs`'s "Adding a task" step 4 (reported to main).
  - Gates: `just fit-check` (27 fresh, 0 failures); fmt and Clippy `-D warnings` (sim and fit,
    all targets, and the workspace's); `stellar::binary::pair_light` and `light` tests and the
    tables' manifest test, natively and on wasm32-wasip1 (38 each); the fit task's tests, the
    registry's, the toolchain's and `list_prints_registered_tasks`; `golden_diff.py`: no golden
    changed. The review's fixes renamed `cooling_brightest` to `cooling_brightest_mag` and added
    the stored values to the fingerprint (the table's body unchanged).
- **P11.T2.c's multiplicity test counts stellar slots (lane slow-fix-tests, 2026-10-12, at version
  21; the slow-pass triage's T4).** Test-only: no generated output moves.
  - `multiple_systems_follow_the_model_over_ten_thousand_systems` (`tests/stellar_system.rs`)
    failed in slow passes 1A and 2A, as it had since ad16be12 (on `origin/galaxy-generation`:
    bin5b's P11.T2.d, "Counted as a star" in "Deviations in P11.T2.d, as built"). It counted
    `star_count() > 1`, which includes the brown-dwarf slot, against `drawn_multiple_fraction`,
    which is stellar: 6,230 of 10,002 systems against 6,037.3 ± 44.8, z = 4.30.
  - `check_multiple_share`, which the 400-system fast twin `multiple_systems_follow_the_model`
    shares, now counts a system multiple when more than one of its slots is a `SlotKind::Star`, or
    the stability test dropped a companion. A brown dwarf never counts there: a dropped one leaves
    the stellar hierarchy as drawn (`substellar.rs`'s draw falls back to it), and a placed one keeps
    the stellar draw's dropped count (`with_outer_brown_dwarf`). Measured: 6,084, z = 1.04. The 146
    systems between the two counts are single stars whose only companion is a brown dwarf.
  - The expectation is unchanged; the triage's science-checker found no model defect. Adding the
    brown-dwarf rate to it was rejected: its survival of the stability test has no closed form,
    and `substellar.rs` tests the rate. The expectation also leaves out P11.T7's redraw, which
    keeps only systems with no carved pair: at the measured redraw rate that moves the count by
    about 0.2σ at most (this lane's science-checker).
  - The slow test passes by name (`--cargo-profile slow-test --run-ignored only`).
- **P11.T11.a as built** (lane p11-rows, 2026-10-21, at version 22 with no bump;
  `decision-observed-class-findings.md` §A). Range rows in now mode read the pair: a row's class
  is the summary's. The record, the summaries and the timelines do not move; only the brief's read
  path and its two goldens do (§A.4's exception, named in the commit).
  - **Built:**
    - `stellar/brief.rs`: the gate (`gate`, private, returning the first attempt's star count
      and whether the primary is certified) runs first in every constructor (`new`, `with_fates`,
      `of_member`, and so `of_record` and `range_brief`). A certified system keeps
      `MainSequence`, `Table` and `Exact` unchanged; every other takes `BriefRoute::Paired`,
      which holds `Box<SystemStars>` (`generate_with` at the model's composition and context:
      `SystemStars::generate` for a grid record, `MemberRecord::stars` for a member) and answers
      its `brief_at` with the model's star count (`StellarBrief::with_star_count`,
      crate-private). `heap_bytes` counts `SystemStars::heap_bytes`, which the server's
      `SharedBriefCache` charges as before. `BriefModel::certifies(galaxy, record)` (public) is
      the gate alone, for its bench. Plan 06's `stellar::brief` Provides gains `BriefRoute::Paired`
      and `BriefModel::certifies`.
    - `stellar/multiplicity/hierarchy.rs`: `drawn_single` (crate-private), the count words'
      test with which `draw_star_count` already began, now shared. A system drawn single is
      certified with a count of 1 and no hierarchy; any other has its first attempt drawn once,
      by `first_attempt`, for its count (`draw_star_count`'s, which the tests compare) and its
      pairs at once, where the first build drew it twice.
    - `stellar/multiplicity/bound.rs`: `first_attempt` (crate-private), the bound's own attempt 0
      (a shared `attempt_at`, so its draw is `hierarchy_bound`'s first, bit for bit; tested).
    - `stellar/binary/light.rs`: `pair_keeps_own_models` (crate-private), the gate's test of one
      pair: `pair_light_bound` is `Detached` over the system's ages from the window's start to its
      end, and the reach table's cores column says at most one of the two stars may have left its
      main sequence by then. The ages end at the age at +H, to which `run_pairs` runs, so the
      bound's `RUN_HORIZON_PAST_WINDOW_YEARS` contract (the age at +H at most 2H + L past their
      end) holds at zero, with its whole margin to spare.
    - `stellar/system.rs`: `SystemStars::brief_at` has the body of plan 12's `summary_brief_at`
      (the summary's primary, the kept attempt's count), which goes; its callers in `observe/`
      read `brief_at`. The `first_star_count` field goes with it, since nothing reads it now, and
      so does its test, `the_summary_brief_counts_the_kept_stars`: the one brief counts the kept
      stars by construction.
  - **The gate, and two deviations from §A.2's item 1.**
    - _"`hierarchy_bound` lists attempt 0 alone" is read as its stated meaning, "the system cannot
      be redrawn"._ `hierarchy_bound` lists attempt 1 whenever attempt 0 holds any pair of two
      stars (`AttemptBound::may_carve` is that coarse), so the literal test certifies no grid
      system with a pair of two stars, only those whose companions are brown dwarfs, and of the
      ruling's examples a triple's outer star never: of the gate test's 400 systems a layer near
      the Sun, 29% (A) to 88% (E) are multiple. The gate shows instead that attempt 0 cannot be
      carved. A pair `run_pairs` does not run cannot be carved; a `Detached` pair it runs only for
      a remnant is one detached segment of its two models (`evolve`'s pre-test), with no merger,
      no transfer and, `Detached` ruling out a sudden death, no neutron star or black hole, so the
      only carved class it could show is a white dwarf fed by its companion's wind
      (`CarvedClass::AccretingWd*`), which the classifier finds only for a giant's wind
      (`pair_class`), and so only once both stars have left their main sequences. Hence the
      clause "at most one star may have left its main sequence by the window's end", which the
      ruling does not have. For a grid system every pair of attempt 0 must pass, since a carved
      one has the system redrawn and the primary may sit in another pair at the attempt kept;
      then attempt 0 is kept and its count is the kept one. Only attempt 0 is drawn, not
      `hierarchy_bound`'s later attempts.
    - _A system the grid does not redraw_ (a feature member) is certified when the primary's own
      pair passes the same test, where the ruling takes `Detached` alone: one rule for both, and
      stricter, which costs time only.
    - Every redrawn system is paired, since its attempt 0 is carved and so holds a pair the gate
      refuses. The row keeps the first attempt's count on every route (§A.2, item 2), which
      differs from the summary's only for those systems (plan 11's P11.T7 deviation, now ruled):
      the server's FPG 0Z0B00 E-55 (`systems_in_range.rs`) counts 2 in its row and 3 in its
      summary. `carve.rs`'s CARVED record counts 2 at both attempts, so its test cannot tell the
      two counts apart.
  - **Shares** (`stellar::brief`'s `the_gate_is_conservative`, the Milky Way fixture): paired
    rows near the Sun, of 400 systems a layer, A 0, B 2, C 61, D 221, E 349; in the bulge, of 150,
    A 0, B 2, C 30, D 79, E 131. Certified multiples near the Sun: A 117 of 117, B 170 of 172, C
    152 of 213, D 48 of 269, E 1 of 350. Paired rows of the benches' queries: the 50 ly Sun-like
    query 45 of 917 (4.9%), the thick disc's 200 ly 211 of 3,704 (5.7%), the bulge's 50 ly 1,380
    of 2,206 (62.6%; at the default census limit only layers D and E are admitted there) and the
    bulge at the 20,000-row cap 3,043 of 16,746 (18.2%).
  - **Tests.**
    - New: `stellar_briefs.rs`'s `now_rows_read_the_pair_before_during_and_after_it_changes_the_primary`
      (two stripped and two merged primaries of layer E near the solar circle, and the only two
      primaries of 4,000 layer-E systems that their companions feed on the main sequence,
      `REJUVENATED`, after a case-A mass-ratio reversal, each re-aged so that the epoch falls
      5,000 years before the change, in its middle and 20,000 years after it; at both ends of the
      window and the epoch each row is its summary's primary, bit for bit, and paired during and
      after; _P11.T4.n moved the second, restated: see "P11.T4.n as built"_) and
      `certified_rows_are_their_single_star_briefs` (every certified row of 300 random
      systems is the brief of its primary alone, bit for bit, the table's its kind and class);
      `observe_brief.rs`'s `look72_now_rows_read_the_pair`, run by its
      `observed_rows_and_summaries_read_one_state` (820E6EE00000008D and 822C72E00000008C of
      LOOK72 at full potential, re-aged to the first age at which the pair has made the primary
      another class, or changed it at all: a paired model whose rows at both ends of the window and
      the epoch are the summary's, the stripped one no longer its single-star class);
      `brief.rs`'s `the_gate_is_conservative` (400 systems of each layer near the Sun and 150 in
      the bulge: every certified system keeps attempt 0 and its primary is its own model at the
      window's ends, the epoch, a random time and 200,000 years before, and its row is its full
      brief and its single-star brief bit for bit; `certifies` is the route's); `light.rs`'s
      `the_gate_keeps_a_pair_only_while_it_can_neither_change_nor_be_carved`; `bound.rs`'s
      `the_first_attempt_is_the_bounds_attempt_0`.
    - Retargeted to the pair-aware brief (§A.2, item 4): `briefs_are_the_full_systems_over_random_systems`
      and the 3 × 10⁴ slow test (now also at ±H; the count against `draw_star_count`), which
      passes by name in 246 s with 24,940 table rows inside their stated error; `briefs_are_pinned`;
      `BriefModel`'s and `SystemStars::brief_at`'s doc examples; `members.rs`'s route test (a
      binary neutron-star member takes the paired route); `carve.rs`'s redrawn record (paired, its
      row counting attempt 0's stars and its brief the kept attempt's); the server's
      `a_range_request_with_include_stellar_returns_a_brief_on_every_row` and
      `systems_in_range.rs`'s `assert_briefs_are_the_sims`, which now check the count against
      attempt 0's. `stellar_system.rs`'s `companions_move_no_primary` compares a primary's brief
      with its lone self only where no pair holds it.
    - _Departures from §A.2's item 4._ Only `check_briefs` (300 systems and the slow test), the
      gate test and the new tests sample both ends of the window, the epoch and random times:
      `briefs_are_pinned` keeps its golden's −500, 0 and +500 years, `members.rs`'s test and the
      doc examples the epoch, and the server's tests their query's time, since goldens and wire
      tests are pinned at fixed times and `check_briefs` covers ±H. The order and cache tests are
      extended where the ruling kept them unchanged: `a_model_does_not_depend_on_what_was_asked_before`
      runs all 180 of its records rather than 40 and requires every route, the server's
      `a_brief_model_is_built_once_and_every_cache_answers_the_same` adds a paired system of
      layer C, and their assertions are unchanged.
    - **Acceptance** (all green on the gated tree), with `cargo nextest run`:
      - `-p hyperion-sim --lib`, filtered to `stellar::brief`, `stellar::binary::light`,
        `stellar::multiplicity::bound`, `stellar::binary::carve` and `galaxy::features::members`;
      - `-p hyperion-sim --test stellar_briefs --test observe_brief --test stellar_system`;
      - `-p hyperion-server --lib`, filtered to `compute::systems` and `convert`, and
        `-p hyperion-server --test systems_in_range`;
      - the slow test by name: `--test stellar_briefs --run-ignored only`, filtered to
        `briefs_are_the_full_systems_over_thirty_thousand_systems`.
  - **Goldens** (blessed by name, main's go, 2026-10-21; `golden_diff.py`: only these two move,
    and its "not bumped" verdict is §A.4's exception):
    - `stellar/briefs`: three pinned systems go from `Table` to `Paired`: layer C's DA9.2 white
      dwarf and layer E's NS neutron star, both of two stars, whose log L and `T_eff` move within
      the table's stated error (the paired route is exact, and their pairs have not changed them),
      and layer E's black hole of four stars, which does not move. Classes and counts unchanged.
    - `systems_in_range_briefs`: 19 of 51 rows, all paired (checked with a probe), each now its
      summary's primary: FPF 1Z0P1Z D-35 DA9.7, FPG 1Z0P00 D-27 DQ7.1 → DQ6.0, GPF 000P1Z D-2
      DC7.5, FPG 1Z0P00 D-6 DB2.4 → DB2.2, FPF 1Z0N1Z D-4 DA8.6, GPF 000P1Z D-12 DC9.4,
      GPF 000N1Z D-38 DA7.9, FPG 1Z0P00 D-12 DC10.1, GPF 000N1Z D-6 DC33.7 → NS (an ONe white
      dwarf of 1.36 M☉ alone, a 1.20 M☉ neutron star in its pair), GPG 000N00 D-30 DA7.0,
      FPG 1Z0P00 D-29 DC35.1 → NS (an ONe white dwarf of 1.19 M☉ alone), FPG 1Z0P00 D-22 DA3.8,
      FPG 1Z0P00 D-3 DA9.0 → DA8.9, GPG 000P00 D-24 DC10.5 → DC10.4, GPF 000N1Z D-36 DA2.9 → NS
      (a CO white dwarf of 1.12 M☉ alone, a 1.45 M☉ neutron star in its pair), FPF 0Z0B0Z E-23
      NS, FPG 1Z0P00 D-19 DC7.8, GPG 000P00 D-19 DC9.7 → DC8.5, GPF 000P1Z D-19 DC11.2 →
      DC11.0. Thirteen are primaries the pair changed; six are unchanged primaries that move
      from the table's approximation to the exact state. Every star count is unchanged.
  - **Cost** (§A.3; `benches/stellar.rs`, its groups `stellar/briefs` and
    `stellar/briefs_elsewhere`, one thread under the heavy lock in main's quiet window 9, load 2,
    2026-10-21; the Milky Way fixture's 50 ly query about the Sun-like point, 917 rows):
    - _The gate:_ **0.28 µs a row** over what every row read before it (the gate alone 4.93 ms
      for the query, its metallicity and first attempt's count alone 4.67 ms), against the bound of
      5 µs. The first build drew a multiple's hierarchy twice and cost 9.9 µs a row in all (window
      8); drawing it once (`drawn_single`, then `first_attempt` for the count and the pairs) is what
      brought it under.
    - _Cold:_ **304.6 ms**, against the target of 300 ms (missed by 1.5%) and the ceiling of 500 ms
      (held). Every row's `SystemStars` with the engine, as observed mode builds them, is 350.9 ms
      on the same run: the 45 paired rows (4.9%) carry most of it, as §A.3 expected. Recorded, not
      a hold (the 2026-10-20 rule).
    - _Warm:_ **0.89 µs a row** (818.6 µs for the query), against the bound of 1.5 µs.
    - _Heap bytes of a paired model_ (`size_of::<BriefModel>()` + `heap_bytes`), on average: 94.6 kB
      in the 50 ly query, 90.9 kB in the thick disc's, 109.5 kB in the bulge's and 87.2 kB at the
      cap; the server's 64 MiB brief cache holds some 700 of them.
    - _Recorded, not bounded_ (`stellar/briefs_elsewhere`): the thick disc's 200 ly query (3,000 ly
      above the Sun-like point, 3,704 rows, 5.7% paired) 1.17 s cold, 505 ms per 1,600 rows
      against P06.T38.e's 29 ms; the bulge's 50 ly query (2,000 ly out, 300 ly above the plane, at
      the default census limit, which admits only layers D and E there: 2,206 rows, 62.6% paired)
      **9.75 s cold, 7.07 s per 1,600 rows against P06.T38.e's 148 ms, past the 3 times §A.3 asks
      to be told of (main was told, 2026-10-21)**; the bulge at the 20,000-row cap (16,746 rows,
      18.2% paired) 15.0 s on one thread, about 2.1 s over the pool's seven workers, against
      1.8 s before on one thread. A paired bulge row costs some 7 ms: its dead primary's full
      track to its death, its companions' and the engine, where the table route needed none.
  - **Not done:** the cost levers of §A.3 item 5 (narrowing the paired build to the primary's
    pair; sharing `SharedSystemCache`), since the 50 ly query's ceiling holds; they are the levers
    for the bulge (below). The lens-mass ruling (`first_attempt_models`) stays open, as §A.2
    item 5 says. Stale text outside this lane's files, reported to main: `sky/census/cell.rs`'s
    module doc and R06's plan (`06-the-sky.md`) still call the brief the primary's single-star
    model, which it now is only where the gate certifies it.
  - **Deferred findings (2026-10-20 rule).**
    - The three white dwarfs the server's golden now shows as neutron stars are the engine's: an
      ONe white dwarf grown to its collapse by accretion is a known channel (accretion-induced
      collapse); a 1.12 M☉ CO white dwarf ending as a neutron star rather than a Type Ia is less
      usual, and is the summary's already. For P15's review of the engine's white-dwarf channels.
    - A main-sequence primary fed by its companion is rare in the engine: two of 4,000 layer-E
      systems near the solar circle, both after a case-A reversal; the primary's accretion is
      otherwise onto a remnant or a helium star.
- **Recorded with galaxy plan 06's P06.T24.c (lane `stripped-class`, 2026-10-21;
  `decision-stripped-star-class.md`, "Recorded, not blockers").** Neither moves a class, so both are
  deferred under the 2026-10-20 rule.
  - _R1: the stripped mass is some 30% low._ look-72's 10.96 M☉ primary (LOOK72's
    `820E6EE00000008D`, plan 12's Risks) is stripped to 2.37 M☉, against 3.32 M☉ in Götberg et al.
    (2018, A&A 615, A78, Table 1, 11.01 M☉) and 3.43 M☉ in Laplace et al. (2020, A&A 637, A6).
    Hurley et al.'s M_c,BGB ≈ 0.098 M^1.35 (2000, eq. 44) gives 2.48 M☉: a model difference, not a
    code error. Both masses are stripped helium stars since P06.T24.c, so no class depends on it.
  - _R3: the pair window is narrower than the kind's edge._ `HOT_SUBDWARF_MASSES` (0.32–0.8 M☉) is
    the ~0.5 M☉ channel, and P06.T24.c's kind edge is 1.7 M☉, so a 0.8–1.7 M☉ helium star in a
    pair is a hot subdwarf by kind with no pair class. That names nothing wrongly. Aligning the two
    would move pair classes and the `binary_classes` census: a candidate rider for version 25 (S1),
    if main wants it.
- **Deviations in P11.T11.b, as built (lane `stripped-class`, 2026-10-21; at version 22, no
  bump).** The ruling is `decision-stripped-star-class.md` §3.
  - _API._ `BinaryTimeline::helium_star_entry_mass(component, age)` (crate): the mass the member
    had when it became a naked helium star in the unbroken helium-star life it is in at `age`, or
    `None` outside one. `PairedStar` gains `helium_entry`, which `SystemStars::paired_state` fills
    from the pair's timeline; `PairedStar::class_extras` matches the phase exhaustively, as
    `StarModel::class_extras_at` does, and gives a helium star
    `ClassExtras::helium_star(HeliumSurface::of(entry, M))`. So the summary's star and the
    system's one brief, `SystemStars::brief_at` (P11.T11.a), which the now and observed rows
    read, all take the paired surface.
  - _The entry mass, as built._ The member is walked back over the segments its helium-star life
    spans, to the earliest, and its mass at that segment's start is taken: there its pair made it
    a helium star (the engine places a star its companion strips on a helium star's track built
    from its mass then, `Track::remains_at`, so this is the track's `helium_star_entry_mass`).
    The walk asks whether the member was a helium star at the end of the segment before, or at its
    start where the star's own state at the boundary is past its life (a bare core held as
    `Member::Frozen` after its track died), so a hold keeps its life's entry. A rise of the mass
    across a boundary by more than 10⁻⁶ of it marks a merger's new star, whose life starts there.
    A member that becomes a helium star inside a segment takes its own track's entry mass
    (`Member::Track`, the single star's rule), or, where the binary sets its mass on that track,
    its mass where the track's phase turns, found by bisection (64 halvings).
  - _Deviation: the walk comes first._ The ruling takes "the track's `helium_star_entry_mass`
    where the member is a helium-star track". The engine also builds a helium star's track from
    the star's mass at the end of a carried helium main sequence, after case BA or BB transfer
    (`after_boundary`), whose entry would be the star's mass after that transfer; the walk keeps
    the mass at its stripping, so that the transfer's loss counts as lost, as the ruling asks.
    Where the member's first segment is a helium star's track placed at its stripping, both give
    the same mass.
  - _Deviation: a merger's product._ A member whose mass the binary sets on a hydrogen star's own
    track (`Member::Shaped`, a merger's product) becomes a helium star inside a segment.
    "The start of the earliest segment in that life" would there be its giant's mass, and that
    track's own entry mass the unshaped star's (9.80 against the product's 11.17 M☉ for reference
    system 44's 30 M☉ product), with which it could never turn WC; so the entry is its mass where
    the track's phase turns.
  - _Measured (reference systems 40–63, `record_of`'s young thin disc, 2.0 × 10⁷ yr)._ Of the 14
    60 M☉ primaries that become helium stars, 11 of them made so by their pair, 12 turn WC before
    their pinned collapse (9 of the 11), at entry masses of 15.7–27.6 M☉ (f = 0.22–0.31); those of
    12.8 and 15.3 M☉ do not. No 25, 30 or 40 M☉ primary does (entries 4.3–14.9 M☉): 40 M☉ system
    41's 11.41 M☉ helium star ends at 7.24 M☉ at its pinned collapse, against the 7.12 M☉ at
    which its carbon would show (Woosley 2019's 11 M☉ helium star ends at 7 M☉).
  - _Tests._ `stellar::system`'s `a_paired_helium_star_turns_wc_as_a_single_one_does`: among the
    60 M☉ primaries of reference systems 40–63, each one its pair has changed into a helium star is
    classified in its summary as `classify` gives its state with `HeliumSurface::of` its entry
    mass, one entry for its life; one at least is WN and then WC, at the mass at which a single
    helium star of the same entry mass on its own track turns WC. It fails before the fix (paired
    helium stars read WN). `a_merger_products_helium_entry_is_its_mass_where_its_track_strips_it`:
    a 30 or 60 M☉ merger's product's entry is its mass at the turn, to ten years, and holds to its
    collapse, its hold included; none before.
  - _Files._ Also `stellar/binary/timeline.rs` (`helium_star_entry_mass`, the private
    `is_helium_star`, `HELIUM_ONSET_STEPS`, `MERGER_MASS_RISE`); its tests are in
    `stellar::system`, which T11's acceptance selects.
  - _Cost._ `SystemStars::paired_state` walks back for every paired naked helium star, its
    `state_at` callers included, which discard the entry: a few member states per segment, and
    64 more for a merger's product. Only helium stars pay; not benched.
  - _Declined: a golden of the entry mass._ The determinism audit asked for a golden pinning a
    paired helium star's entry mass as bits and its class, and for `classify.golden` rows of a
    stripped helium star and a hot subdwarf. Main asked for no golden to move at 22, and a new one
    would need version 23's bless to carry it; the tests pin the rule (the class against
    `HeliumSurface::of` and a single star's onset) and the merger's entry against its masses either
    side of the turn. Recorded for the 23 bless (S1), if main wants it.
  - _No golden moved._ No golden pins a paired Wolf-Rayet star's class; the bless of every golden
    that reads a class or a kind left every file as it was (`golden_diff.py`).
  - _Deferred finding (2026-10-20 rule)._ No 40 M☉ primary's helium star turns WC before its
    pinned collapse, where Woosley (2019, §4.1) and Yoon (2017, §3.2) have binary-stripped helium
    stars from about 9–11 M☉ turn WC. Two causes, the science check's: the pin's early collapse
    costs about 0.1 M☉ (11.41 → 7.24 M☉, against about 7.14 M☉ interpolated in Woosley's table 4;
    plan 12's Risks, finding 5, ruled not a blocker in `decision-observed-class-findings.md`
    §B.1), and `carbon_shows_after`'s f sits 0.02–0.03 above the loss at which carbon shows in
    Woosley's table 4 (≤ 0.359 at 11 M☉) and Yoon's table 1 (≤ 0.334 at 12 M☉, f_WR = 1), so the
    fit reads even Woosley's star as WN. At 40 M☉ the entries are 0–19% below Woosley's eq. 5
    (14.1 M☉), so the low stripped masses (R1 above) are not what keeps it WN. Not a blocker: the
    rule is right, and a figure is short.
  - _The merger's convention._ A merger's product (HeMS + HeMS, HeWD + HeMS) re-forms its
    convective core at the merged mass, so its life's entry is that mass: sound to first order
    (the science check). The CO or ONe white dwarf + HeMS → HeGB row is the exception, whose only
    carbon is the white dwarf's core, and which would turn WC too early; it needs a white dwarf
    beside a helium star in the Wolf-Rayet range, which is rare. Recorded, not a blocker.
- **P11.T8.e as built** (lane `lane/106-p11-t8e`, 2026-10-26; at version 23, nothing generated
  moves).
  - _The forecast._ `galaxy/features/members/headroom.rs` (new; `members.rs` re-exports it):
    `centre_list_forecast(params) -> Result<CentreListForecast, BuildCentreError>` builds the
    centre's classes as `CentreModel::from_params` does (`CentreProfile::from_params`, the
    parameters' mass function, `CentreClasses::new`; no distribution function) and takes the
    formed mass as `primaries_formed()` × `GalaxyParams::mean_formed_mass()`, each carved class's
    hosts as the formed mass × its `CLASS_SHARES` row's largest `hosts_per_formed_mass` over
    `POPULATIONS`, and the candidates as each class's hosts ÷ `CLASS_ACCEPTANCE_FLOOR` (0.9),
    summed in the rows' order. `CentreListForecast` has getters for each figure, `fits()` and
    `margin(sigmas)`. `check_feature_list_headroom(galaxy) -> Result<(), ExceedFeatureListError>`
    refuses a centre whose candidates do not fit, with
    `ExceedFeatureListError::CentreListTooFull { candidates }`.
  - _Deviation: the formed mass is the share matrix's_ (`r m̄_f` of every system born, P11.T7).
    `m̄_f` counts companions, which the centre's members do not have (ruling 144.4), so the
    forecast errs high.
  - _Deviation: the largest rate over the seven populations._ The centre is none of them. While
    the scratch rows are equal this is exact; after P15.T10.b it is an upper bound.
  - _Deviation: the thinning allowance_ is T8's floor on a class's acceptance, "under one in ten",
    as the constant `CLASS_ACCEPTANCE_FLOOR` = 0.9.
  - _Deviation: eight standard deviations, not five._ The bound is the list's own,
    `c + 8√c + 1 < 8,192`, index 0 spared: a centre that passed at five and failed at eight would
    panic in `FeatureLevelList::with_classes` as soon as T8.f built its list. The predicate moved
    out of `with_classes` into `level_list::fits_list_index` (with `list_index_margin` and
    `LIST_HEADROOM_SIGMAS`, all crate-private), which both call; the assertion's expression,
    message and behaviour are unchanged. The five-sigma margin is reported beside the eight.
  - _Deviation: the galaxy's own mass model._ The check builds the centre's profile from the
    built galaxy's mass model and held mass function, as `CentreModel::new` does, not by
    rebuilding them from `galaxy.params()`; a test holds the two paths equal bit for bit in every
    figure, for the fixture and two drawn seeds (`0x1108_e100`, which overflows, and
    `0x1108_e101`, which fits).
  - _Deviation: no `BuildCentreError` variant._ A built galaxy's black hole and cluster have
    finite, non-negative masses (its parameters' builder sees to it), so the check `expect`s the
    profile with that reason.
  - _Deviation: only the centre._ Plan 09's classes on its list (P09.T30.b's victims, T36's
    supernovae, T43's variables) register nothing yet and add nothing; each must join the
    candidates when it registers. Catalogue features are not walked: a nursery or open cluster
    forms at most `NURSERY_MASS_MAX`, 10⁵ M☉, about 11 candidates at these rates; a globular's
    count is P09.T9.e's encounter law under T8.f, which T8.f brings into the check;
    `with_classes` asserts the bound on every list it builds.
  - _Deviation: not called by the server._ No list holds these classes until T8.f, and a refusal
    now would refuse galaxies over members that no list holds. T8.f wires it beside plan 03's
    `check_index_headroom` in `hyperion-server`'s `compute/galaxies.rs`, or the owner's ruling
    changes what it checks.
  - _Deviation: the file._ `members/headroom.rs`, since `members.rs` became a module with
    children; the plan's Files names `members.rs`.
  - _Measured at the Milky Way fixture_ (default mass function, cluster 2.4747 × 10⁷ M☉):
    `primaries_formed()` 6.0454 × 10⁷, `systems()` 6.0173 × 10⁷ (ruling 144.4's "about 5.8 ×
    10⁷"), `m̄_f` 1.0961 M☉, formed mass 6.6261 × 10⁷ M☉. Hosts: 3,179.9 fast and 3,179.9 slow
    accreting white dwarfs, 7.07 X-ray binaries, 63.60 stellar mergers, 0.0071 neutron-star
    mergers. Candidates 7,145.0; plus eight σ and 1, 7,822.2 (369.8 to spare); plus five σ and 1,
    7,568.6 (623.4). Under Kroupa's function (cluster 2.4843 × 10⁷ M☉, `m̄_f` 0.8215 M☉):
    candidates 6,468.0, 1,079.6 to spare at eight σ.
  - _Measured at the cap_: Chabrier's 6.4 × 10⁷ M☉ expects 18,311.6 (19,395.1 with eight σ, 11,203
    over; 1.5493 × 10⁸ primaries formed); Kroupa's 4.7 × 10⁷ M☉ expects 12,174.9 (13,058.6, 4,867
    over). The check first fails at 2.597 × 10⁷ M☉ under the default function, 1.0494 times the
    fixture's cluster, and at 2.880 × 10⁷ M☉ under Kroupa's, 1.1593 times. The candidates are
    linear in the cluster's mass to 0.7% over a factor of two (the deeper cluster keeps more
    remnants).
  - _How high the formed mass errs._ The primaries alone form 0.70348 of `m̄_f` under the default
    function and 0.71327 under Kroupa's, so the companions are 30% of it. Counted with the
    primaries' mass alone, the fixture's centre expects 5,026.3 (4,613.5 under Kroupa's) and first
    fails near 1.49 times its cluster (1.63), and the caps still overflow, at 12,881.7 and 8,684.0
    candidates.
  - _The sweep._ `tests/galaxy_sweeps.rs`'s `the_centre_s_feature_level_list_over_a_thousand_seeds`
    (slow), over the first 10³ of plan 02's seeds, not the 10⁴: 100 seeds took 27.4 s in the
    slow-test profile, so the 10⁴ would have taken over half an hour against the brief's 5
    minutes. The 10³ took 205.9 s on an 8-thread laptop, the test on one thread, at a 1-minute
    load of 1.4–2.8 with no other build running. 393 of the 10³ fail at eight σ and 378 at five;
    344 expect 8,191 candidates or more outright, so their lists would clamp; 207 fail with the
    primaries' mass alone; 41 clusters sit at plan 02's cap. The least failing cluster holds
    2.603 × 10⁷ M☉. The worst seed, `0x02005ee900000339`, a cluster at the cap of 6.4 × 10⁷ M☉,
    expects 18,321.3. The test prints every failing seed and pins the counts as regression bounds.
  - _Main's arithmetic, replaced._ The brief's rough figures (about 6,000 candidates at the
    fixture, failing from about 1.25 times its cluster) took `m̄_f` as 0.957 M☉ and the centre as
    5.8 × 10⁷ primaries; at version 23 they are 1.0961 M☉ and 6.045 × 10⁷, which give 7,145
    candidates and a failure from 1.049 times.
  - _Verdict: a finding_ (the next bullet). The task stops there: it lands the check, its tests
    and these figures, and changes neither the ID layout, nor the list, nor any count.
  - _Tests_ (`galaxy::features::members::headroom`): the fixture's arithmetic to 10⁻¹² and its
    hosts in the rows' proportion; linearity within 1%; the fixture's check `Ok(())` with its
    candidates and margins pinned; the first failing mass under each function, pinned to 10⁻⁵ and
    confirmed a part in 500 to either side; the caps' `CentreListTooFull` with their candidates
    pinned to 10⁻⁵; the shared bound, just under it the check passes and the list builds, just
    over it the check fails and the list panics; the two paths bit for bit; the error's text.
    The pins hold until the owner rules on the centre's index (below).
  - _Acceptance_, since the shared `catalogue_classes::binary` filter selects none of this task's
    tests: `cargo test -p hyperion-sim galaxy::features::members`, and the sweep by nextest with
    `--cargo-profile slow-test --profile slow --run-ignored only --test galaxy_sweeps`, which
    `just test-slow` runs.
  - **Deferred findings (2026-10-13 rule)**, from P11.T8.e:
    - `Galaxy::mean_formed_mass`'s doc gives 0.957 M☉ under the default mass function and
      0.836 M☉ under Kroupa's, and "Deviations in P11.T7, as built" above quotes 0.957 M☉ for
      `MILKY_WAY_FORMED_MASS`. At version 23 the value is 1.0961 and 0.8215 M☉ (ruling 141.6's
      1.096), and `MILKY_WAY_FORMED_MASS` holds at 1.0961 M☉ times about 8.55 × 10¹⁰ born
      systems. The doc is outside this task's files; a one-line fix for whoever next edits
      `galaxy/mod.rs`.
    - P11.T8.f's text lists plan 11's classes on the list as `STELLAR_MERGER`,
      `NEUTRON_STAR_MERGER`, `XRAY_BINARY`, `ACCRETING_WHITE_DWARF`, `ACCRETING_WHITE_DWARF_SLOW`
      and cites plan 09's design note 16, which (as `FEATURE_LEVEL_LIST_ORDER` and its golden do)
      lists them the other way round, the accreting white dwarfs first. Under the clamp the later
      classes lose members first, so the order decides which class a full list shortens. For
      T8.f to reconcile.
- **The centre's feature-level index, as measured (P11.T8.e)** (lane `lane/106-p11-t8e`,
  2026-10-26; for the brainstorm's owner; nothing changed). The centre's feature-level list cannot
  hold plan 11's carved classes for a large share of galaxies.
  - _Failing:_ 393 of the first 10³ of plan 02's seeds at eight standard deviations (378 at five,
    344 expecting 8,191 candidates or more outright), 207 even with the primaries' mass alone.
  - _The worst:_ seed `0x02005ee900000339`, a cluster at the cap of 6.4 × 10⁷ M☉, expects
    18,321.3 candidates, 2.2 times the index.
  - _Where it first fails:_ at 2.597 × 10⁷ M☉ under the default mass function, 1.049 times the
    fixture's 2.4747 × 10⁷ M☉ (the Milky Way's 2.5 × 10⁷ M☉), against a cap of 6.4 × 10⁷; at
    2.880 × 10⁷ M☉ under Kroupa's, against its cap of 4.7 × 10⁷. The capped clusters overflow by
    11,203 and 4,867 indices at eight σ. With the primaries' mass alone it first fails near 1.49
    times the fixture's cluster, and both caps still overflow.
  - _The two ways out_, neither chosen: widen the index into the level and cell bits, which are
    zero under the spare band value (every existing ID keeps its value, but it contradicts the
    brainstorm's "under it the level and cell are zero" and plan 01's canonical rule); or list at
    the centre only the hosts above a brightness floor, leaving the dim hosts as ordinary members
    that alerts cannot find from afar.
  - T8.f waits on the ruling. Whichever way it goes, T8.f also decides whether the centre's
    budget counts companions (ruling 144.4), which sets how far this forecast's 30% allowance for
    them overstates.
- **The centre's feature-level index, ruled** (2026-10-26, main's ruling
  `decision-p11-centre-index`; built by P11.T8.e.b; no output moves, no bump). The finding above
  is closed by widening the galactic centre's list index alone, from 13 bits to 16.
  - **The rule.** Under band 7 at the centre, the index is `[15:0]` and `[31:16]` must be zero, so
    the list holds 65,536 entries, with index 0 the black hole. Catalogue features and dwarf cores
    keep 13 bits, with level and cell zero.
  - **The contract.** It is an extension of the layout. Every existing ID keeps its value and
    meaning, and the only centre list ID in use is M0. The wire's 16 hexadecimal digits and the
    designation `CENTRE M<index>` keep their form, and `PROTOCOL_VERSION` is unchanged.
  - **The bound.** It stays eight standard deviations plus index 0, now at the list's own limit.
    At 16 bits it holds up to 63,519 expected candidates. That is 3.47 times the worst seed
    (`0x02005ee900000339`, 18,321) and the capped cluster (18,312), so no seed of plan 02 can fail
    while the cap holds. The brainstorm's ID sketch, plan 01's Design note 17 and plan 09's P09.T22
    are revised to match.
  - **Rejected:**
    - a brightness floor or a weighted sample, which would drop real accreting white dwarfs (the
      Galactic Centre's thousands of X-ray point sources) and the novae alerts must find;
    - moving them to the nested cells, where alerts could not find them from the list and the
      cells refuse the carved classes;
    - splitting the list, which is the same layout change with more machinery;
    - a cap of about 2.6 × 10⁷ M☉, which would truncate 39% of seeds' clusters at the Milky Way's
      own.
  - **T8.f** lists the classes at the 16-bit limit and wires `check_feature_list_headroom` in the
    server.
- **P11.T8.e.b as built** (lane `lane/109-p11-t8eb`, 2026-10-26; at version 23, nothing generated
  moves, no bump).
  - _The tripwire fired at 31 (train 31):_ the fitted merger rows (P15.T10.b) take Chabrier's
    capped centre to 34,309 candidates; twice that leaves −5,179 at eight standard deviations, so
    the ruling's 32-bit fallback is due. Lean (2026-11-08, pending main's ruling): the index stays
    16 bits; `twice_either_cap_s_candidates_fit_the_centre_s_index` asserts the cap's own fit.
  - _The layout_ (`id/nested.rs`). `NestedSlotLayout` gains `list_index_bits`, 13 in
    `FEATURE_SLOT` and 16 in `CENTRE_SLOT`, with `list_index()` (`[12:0]`, `[15:0]`),
    `list_padding()` (the bits between it and the band, `[27:13]`, `[31:16]`) and
    `list_index_limit()`. `validate` tests band 7 first and rejects any bit of `list_padding` with
    `FeatureLevelFieldsSet`; `slot` reads a band-7 index through `list_index`; `with_slot` writes
    the zero bits and refuses a feature-level index at or past the list's limit with
    `IndexTooLarge`, which only `FEATURE_SLOT` can reach. `CentreMemberId::LIST_INDEX_LIMIT` is
    tied to `CENTRE_SLOT.list_index_limit()` by a compile-time assertion beside a second tiling,
    band 7's view of the centre. `MemberSlot::INDEX_LIMIT` stays 8,192 and `FeatureLevel`'s index
    `u16`. `DecodeSystemIdError::FeatureLevelFieldsSet` keeps its name; its doc and its `Display`
    now say "a bit set between its index and its band".
  - _The names._ The brief's leans are all kept: `CentreMemberId::LIST_INDEX_LIMIT: u32 = 1 << 16`,
    `fits_list_index(expected, limit: u32)`, `list_index_margin(expected, sigmas, limit: u32)`,
    `pub enum ListIndex { Feature, Centre }` with `limit()`, re-exported from `members`. Added, all
    private to `id`: `NestedSlotLayout::{list_index, list_padding, list_index_limit}` and
    `CentreMemberId::index_field`.
  - _`cell_word`_, through `CentreMemberId::index_field()`: a centre list member's `[15:0]` is
    zeroed, so every entry shares the black hole's word, `0xF000_0007_0000_0000`; a member of a
    centre cell has `[12:0]` zeroed only, since `[15:13]` are its cell's z, which a test checks
    with z at 31. Every other kind is unchanged.
  - _Designations._ `parse_slot` takes the list's limit from its caller: `CENTRE M<index>` below
    65,536, a catalogue feature's or a dwarf core's `M<index>` and every in-cell index below 8,192.
    The formatter is unchanged.
  - _Deviation: `FeatureLevelList::with_classes` gains `index: ListIndex` after `member_zero`._
    Plan 09's "Phase 5 as built" names five arguments; T8.f calls it with six. The Rust review
    asked for one enum in place of `MemberZero` and `ListIndex`, which move together at every call
    today; they are kept apart, as the brief's lean, since a dwarf core's list could have a member
    zero under the 13-bit index. The assertion's message keeps "eight standard deviations" and names
    the limit ("under its 8192 index", "under its 65536 index"); the clamp's room is the limit less
    one.
  - _The `entries()` fix._ A centre list's `len()` can reach 65,536, which is no `u16`, so
    `entries()` iterates the indices as `u32` and converts each, at most 65,535. A test fills a
    centre list by hand (65,535 counted) and walks its entries to 65,535.
  - _The brief's correction to the ruling's tests._ `with_slot` cannot be handed 65,536 at the
    centre, since the index is a `u16`: `u16::MAX` builds and round-trips there, and 65,536 is
    tested where it can be written, as bit 16 of a raw ID (`FeatureLevelFieldsSet`) and as
    `CENTRE M65536` (`NumberOutOfRange`).
  - _The fuzz test_ (`every_raw_is_rejected_or_decodes_to_the_one_kind_that_rebuilds_it`) gains a
    seventh zero region, `[31:16]`, and counts the centre list entries past 8,191 it accepts: 40 of
    the 200,000, against a floor of 20. Its expected errors are unchanged. `random_valid_id`'s
    centre-list recipe now leaves `[15:0]` random.
  - _Re-pinned at 65,536_ (to 10⁻⁵, measured at version 23): the default fixture's 7,144.99
    candidates leave 57,713.79 indices at eight σ and 57,967.37 at five, Kroupa's 6,468.04 leave
    58,423.57 and 58,664.84, and the caps' 18,311.57 and 12,174.90 leave 46,140.86 and 52,477.38.
    The bound holds up to (√65,551 − 4)² = 63,518.77 candidates, and (√8,207 − 4)² = 7,498.26 at
    8,192. The primaries' shares of `m̄_f`, 0.70348 and 0.71327, are pinned in the fixture's test.
  - _Tests turned._ `the_check_first_fails_just_above_the_milky_way_s_cluster` is removed: nothing
    fails below either cap. `the_cap_s_centre_list_overflows_under_either_mass_function` becomes
    `the_cap_s_centre_list_fits_under_either_mass_function`, without its "fits without companions"
    assertion (the caps expect 12,881.7 and 8,684.0 with the primaries' mass alone, printed).
    `the_milky_way_s_centre_list_fits` becomes `…_under_either_mass_function`, Kroupa's fixture
    pinned too. In `a_galaxy_s_check_reads_what_its_parameters_forecast` both drawn seeds fit; the
    first, at 11,350.8 candidates, would not fit 13 bits. The list's tests add each limit's root
    from either side, a centre list of 9,000 numbering its entries past 8,191, and, from the
    determinism review, `the_index_s_width_moves_no_draw`: below the clamp both widths draw the same
    counts and entries, bit for bit.
  - _The tripwire_, `twice_either_cap_s_candidates_fit_the_centre_s_index` in headroom: twice the
    caps' candidates, 36,623.1 and 24,349.8, leave 27,380.9 and 39,936.8 indices at eight σ. It
    marks the ruling's fallback, which `decision-p11-centre-index` states and the record above does
    not: widening all 32 bits now was rejected as an M task of about 30 call sites and kept as the
    fallback, so if a refit or new centre classes bring the capped forecast within a factor of two
    of 63,519, the next step is the same rule at `[31:0]`. The ruling also rejected a sub-kind of
    the centre's list's own, which would move M0's ID.
  - _The sweep._ `the_centre_s_feature_level_list_over_a_thousand_seeds` (slow) asserts that no seed
    fails at eight σ or five and that none expects 65,535 candidates or more. Over the first 10³
    of plan 02's seeds none fails at either and none expects 65,535; 41 clusters sit at the cap,
    and the worst seed, `0x02005ee900000339`, a cluster of 6.4 × 10⁷ M☉, expects 18,321.3
    candidates and leaves 46,130.90 indices at eight σ (46,536.97 at five). This meets T8.e's
    acceptance, "the check passes for every seed of the sweep". It took 204.5 s in the slow-test
    profile on an 8-thread laptop, the test on one thread, at a 1-minute load of 3.5 falling to
    1.1. The primaries-only count, its helper and the worst seed's regression bound are dropped:
    nothing fails either way, and the caps' pins and the tripwire watch the forecast.
  - _Goldens._ `id/layouts.golden` alone gains two lines, blessed by its own test at 23:
    `centre FeatureLevel { index: 8192 } -> 0xf000000700002000 -> CENTRE M8192` and
    `centre FeatureLevel { index: 65535 } -> 0xf00000070000ffff -> CENTRE M65535`. No other golden
    changes. `golden_diff.py --base origin/rendering-and-planets`, after the lane's last merge
    (`f39782da`), reports version 23 to 23 and `id/layouts.golden` "extended only", two new labels
    and every pinned value unchanged. Its check, whether a new label's value existed at the base,
    holds: there both indices were refused with `IndexTooLarge`.
  - _Acceptance:_ `cargo test -p hyperion-sim id::`, `cargo test -p hyperion-sim
galaxy::features::members`, `cargo test -p hyperion-sim --test foundation_golden`, and the
    sweep by nextest with `--cargo-profile slow-test --profile slow --run-ignored only --test
galaxy_sweeps`.
  - **Deferred findings (2026-10-13 rule)**, from P11.T8.e.b:
    - `FeatureLevelList::with_classes` takes its `ListIndex` from the caller and the list does not
      keep it, so two call paths that built the centre's list with different widths would agree
      only below the 8,191 clamp (the determinism review). T8.f, which builds the centre's list,
      should take the width from the feature in one place, or assert it.
    - Plan 09's "Phase 5 as built" keeps `with_classes`'s five arguments, as records keep their
      text; this record names the sixth.
- **P11.T9.a as built** (2026-10-31, at version 24; nothing generated moves, no bump, no tag):
  `stellar::binary::light_curves`, public, which nothing calls yet.
  - _The shape (lean, 2026-10-31)._ Each kind is a value checked by its `of`
    (`BuildLightCurveError`), each `Into` the enum `BinaryLightCurve`: `NovaCurve::of(wd)`,
    `DwarfNovaCurve::of(wd, period, accreted)`,
    `XrayTransientCurve::of(XrayAccretor, mass, accreted, hydrogen)`,
    `XrayBurstCurve::of(ns, BurstFuel)`, `BeXOutburstCurve::of(ns, hydrogen)`,
    `LuminousRedNovaCurve::of(merger)` and `KilonovaCurve::of(ejecta)`.
  - `BinaryLightCurve::{bolometric(dt), in_band(dt, Band), xray_luminosity(dt)}` return `Watts`,
    with dt a `Span` since the onset; `xray_luminosity` is 2–10 keV, zero for the non-X-ray kinds.
    Also `peak`, `peak_luminosity`, `radiated_joules`, `fades_below(share)` and
    `eddington_luminosity(mass, hydrogen)`. T9.b wraps Provides' `light_curve(event, dt, band)` and
    `xray_luminosity(event, dt)` around them.
  - _T9.b supplies:_ masses in each kind's range (a white dwarf under 1.44 M☉, a neutron star to
    3.2, a black hole or merger to 300, at most 1 M☉ gathered or ejected); the gathered mass at the
    accreted rate times the cycle, and the accreted matter's X (ruling 132.1); the burst fuel; the
    merger's total mass; and the ejecta, `GW170817_EJECTA_MASS` when it has none.
  - _For P12.T5.c:_ every fade is asymptotic, so a row's `LongestDuration` takes `fades_below` at a
    share it chooses, and its `PeakBound` the peak at the top of the kind's mass range.
  - _Leans (2026-10-31):_ a linear rise; t₃ held at U Sco's 2.6 d; the dwarf nova's period held to
    Warner's 1.3–10 h; the red nova's plateau 100 (M ÷ M☉)^½ d within 100–200; one colour
    temperature per kind and a 2% reprocessed share; no optical light of a Be/X outburst's own. The
    figures were recalled, not read at source: the literature was unreachable in this build.
- **P11.T8.a as built** (lane `p11-t8a`, 2026-10-31; at version 24, no bump: registering a class
  moves no existing value, as P09.T33.a's record rules; `golden_diff.py` "extended only").
  - _Files._ `galaxy/catalogue_classes/binary/{mod,awd}.rs` (`AwdProcess`, shared by the
    newtypes `AccretingWdFast` and `AccretingWdSlow`, `AwdSide`, `AwdEntry`);
    `stellar/binary/{sampler,scan}.rs`, `stellar/binary/testing/members.rs`; arms for classes 6
    and 8 in `ProductionClasses`.
  - _`ClassSampler<M, P>`_ over `ClassSamplerTable<M, P>`, keyed by each class's mark and choice
    enums (`SamplerKey`; `AwdMark`, `AwdPick`), one word a draw; `draw_in_ranks` is the exact
    conditional draw. A mark is one residual (17 ranks) about a median on 17 nodes of its
    condition: narrower than a law per node, which P15.T10.b may widen (lean, 2026-10-31).
  - _Marks (lean, 2026-10-31)._ The recurrence is drawn first, on the class's side of L by rank;
    the white dwarf's mass given it; the rate is P11.T5's ignition-mass fit inverted
    (`scan::transfer_rate_for`), and P_rec is recomputed by `nova_recurrence_period`
    (re-checked against Yaron et al. 2005). Donor kind (main sequence, helium, giant), period and
    donor mass follow; magnetism is the white dwarf's own `star.magnetism` draw, as `classify`
    reads it. The history's age is the table's, raised to 1.05 × plan 06's lifetime, not the
    component's age law.
  - _Scan marks_: `scan_marks(galaxy, &AwdProcess, cell, id, bound)` and `scan_cell`, accreting
    white dwarfs only (T8.b adds its own); `Some` exactly for an entry. Novae: `0x0300 NOVA` on
    body 0, `nova_clock` (origin drawn in one period), `nova_phase` (0.08 cycles, one-cycle
    lattice); a slow host carries at most two eruptions, a fast host has `eruptions_in`.
    `engine_calls()` counts this thread's `run_pair` calls (`cfg(test)` or `testing`).
  - _Stars._ `ClassProcess::stars` (default `None`) with `CatalogueSystem::with_class_stars`; an
    entry's `SystemStars::of_marked_pair` holds its two models, `SystemHierarchy::binary_on` the
    marked orbit and its `from_marks` timeline. The range brief (`BriefModel::of_record`) still
    answers `KindNotGenerated` for class stars, until P09.T37.
  - _Tags._ `class.awd.{site,recurrence,velocity,binary,history,metallicity}` and the Event tag
    `binary.ev.nova`; 0x0301–0x0306 stay P11.T9's.
  - _Not built._ Plan 09's `assert_complementary` (the class's own every-age test stands in). The
    hosts' primaries fall 88% in layer D against `CLASS_SHARES`' C 0.75 / D 0.25, so the budgets
    close by population, not band by band (pinned; for main's ruling). `brute_force_class_members`
    takes each layer's share of members from `CLASS_SHARES` near the solar circle, not the prior
    over all systems (lean, 2026-10-31).
  - _Acceptance:_ `cargo test -p hyperion-sim catalogue_classes::binary`, `stellar::binary::scan`,
    `stellar::binary::sampler`, `id::event_tags`; slow, `tests/binary_awd.rs` (with the `testing`
    feature, as the workspace's slow run builds it) and `tests/source_horizon.rs`'s new row.
  - _Totals._ The total over ten Milky Way seeds (research-leans-10), 9 × 10⁶ each; plan 02's
    sweep (5.39–15.43 × 10⁶) is printed.
- **P11.T8.b as built** (lane `p11-t8b`, 2026-10-31; at version 24, no bump: registering a class
  moves no existing value; `golden_diff.py` "extended only").
  - _Files._ `binary/xrb.rs` (`XrayBinaries`, `XrbSide`, `XrbEntry`); `XRB_SAMPLER`, `XrbMark`,
    `XrbPick`, `XrbHostKind` in `tables/binary.rs`; class 5's arm in `ProductionClasses`.
  - _Tests moved (lean, 2026-10-31)._ On P11.T8.c–d no placed class lacks a process, so those
    that took `XRAY_BINARY` as one change: the core collapses' and the luminous blue variables'
    order tests resolve the first X-ray binary about the centre as their stray, its record pinned;
    the production lookup's test asserts no placed class waits; and the server's
    `compute/systems.rs` refuses an ID of the never-placed tidal-disruption class as naming no
    system, unstored.
  - _Scan marks._ `scan_marks`/`scan_cell` are generic over `scan::ScanProcess`. `XrbScanMarks`:
    kind, site, position, velocity, `XrbRecoil`, a transient's recurrence, the compact star's mass,
    the period and the mean transfer rate (for P11.T9.b).
  - _Sides (lean, 2026-10-31; for main's ruling)._ The row's total, the high-mass side the table's
    0.16 of it over the young thin disc, the low-mass side the rest; the row alone would give
    the young disc about 25.
  - _For P11.T8.f._ Per-component rates are `XrbComponent::hosts_per_system`: the young disc's are
    about 65 times the row's, so a feature counted from the row alone holds too few high-mass hosts.
  - _Recoil (lean, 2026-10-31)._ A Maxwellian systemic speed and the years since move a high-mass
    host from its site on a straight line; no P08.T12 field. σ 12 (Be/X, plan 09's) and 33.5 km/s,
    from van den Heuvel et al.'s (2000) tangential means; the supergiants' pass the brainstorm's
    10–30 km/s (for main's ruling).
  - _Low-mass marks._ Donors on M₂ ≈ 0.11 P_h to 0.8 M☉, evolved beyond 1.3 × their ZAMS radius
    (Rappaport et al. 1995's core); the rate is `xrb_line` × 10^excess, 10⁻⁶ dex off the line,
    held to the Eddington rate (a persistent host whose line passes it stays just above the line).
  - _High-mass marks._ Be/X: detached, its donor plan 06's track at half its life (later if O
    type), its draws the first of 4,096 attempts that make it a Be star (about 1 in 36).
    Supergiant: Roche-lobe overflow, a Hertzsprung-gap donor at its own track's luminosity.
  - _History (lean)._ Low-mass ages from the component's law, raised to 1.05 × the progenitor's
    life; high-mass ages are life plus the years since. Donors' initial masses held under 0.95 of
    the turn-off at that age, so their own models live; progenitors' models leave the marked
    remnant in 100 of 112 sample hosts (not conditioned).
  - _Figures._ The table's are recalled, not read at source in this build.
  - _Tags._ `class.xrb.{site,kind,binary,recoil,velocity,orbit,history,metallicity}`; no Event
    tag. `ClassMember::xray()` (`classify::xray_binary_reading`) gives an X-ray member's marks.
  - _Not built._ Plan 09's `assert_complementary` and the per-population budget test, which the
    sides lean fails by design (young disc 1,600 against the row's 25); P09.T38 not re-run.
  - _Sampler test._ Accretor mass, period, donor mass and rate at T8.a's tolerance (0.97 of the
    members per dof); the engine gives no high-mass member near the solar circle, so the recoil's
    marks are not compared (findings).
  - _Acceptance._ `cargo test -p hyperion-sim -- catalogue_classes stellar::binary rng::tags`,
    `cargo test -p hyperion-sim --test foundation_golden`, the server's `compute::systems`; slow,
    `just test-slow` (`tests/binary_xrb.rs`, ten Milky Way seeds, research-leans-10, and
    `tests/source_horizon.rs`'s new rows).
- **P11.T8.c as built** (lane `p11-t8cd`, 2026-10-31; at version 24, no bump: registering a class
  moves no existing value; `golden_diff.py` "extended only").
  - _Files._ `galaxy/catalogue_classes/binary/{hosts,merger}.rs` (`ClassHosts`, the share row's
    intensity both merger classes thin on; `StellarMergers`, `ContactPair`, `MergerEntry`);
    `stellar/binary/scan/merger.rs` (`MergerScanMarks`, `merger_scan_marks`, `scan_merger_cell`,
    `horizon_time`); `stellar/binary/testing/mergers.rs`; `tables::binary::MERGER_SAMPLER`
    (`MergerMark`, `MergerPick`); the arm for class 2 in `ProductionClasses`; tags
    `class.merger.{site,time,metallicity,mass,velocity,binary}`.
  - _What T9.b and P12.T5.b read_ (`MergerScanMarks`): `merger_time()` (T, uniform over the source
    horizon; bin 0 and number 0 of `0x0305`), `total_mass()` (the red nova's merger mass, the pair's
    initial masses' sum), `position_at(T)`, `velocity()`, `id()`. No event tag is registered.
  - _The merged star (lean, 2026-10-31; main's lean)._ P11.T4.d's rule for two main-sequence stars
    (BSE eq. 80): a main-sequence star of the pair's mass at τ = 0.1 Σ Mᵢτᵢ ÷ M on its own track
    (`main_sequence_product`), held from T.
  - _The pair (lean, 2026-10-31)._ Every entry is two main-sequence stars in contact before T,
    each at its own track's state at T, radius its Roche lobe, the period from the primary filling
    its lobe. The age at the epoch is drawn first, from the component's own law; the layer by the
    share row's weights restricted to layers with main-sequence stars at T; the primary from the
    galaxy's mass function below the turn-off then; q from the table. So old components give no
    D or E primary, and the realised layers do not follow the row (pinned).
  - _The sampler's test_ is against `brute_force_merger_members`: the engine's first-attempt pairs
    that merged at any age, kept by `carved_class(timeline, T)` and weighted by the component's age
    hazard f(T) ÷ (1 − F(T)), since about one grid system in 10⁶ merges inside the horizon.
  - _Not built._ Plan 09's `assert_complementary`, as for T8.a; the classes' own every-age tests
    stand in.
  - _Acceptance:_ `cargo test -p hyperion-sim catalogue_classes::binary::merger`, `rng::tags`,
    `tables::binary`; slow, `tests/binary_mergers.rs` (with `testing`) and
    `tests/source_horizon.rs`'s new row.
- **P11.T8.d as built** (lane `p11-t8cd`, 2026-10-31; at version 24, no bump; `golden_diff.py`
  "extended only").
  - _Files._ `galaxy/catalogue_classes/binary/nsm.rs` (`NeutronStarMergers`, `Inspiral`,
    `NsmEntry`, on T8.c's `ClassHosts`); `stellar/binary/scan/nsm.rs` (`NsmScanMarks`,
    `nsm_scan_marks`, `scan_nsm_cell`); `tables::binary::NSM_SAMPLER` (`NsmMark`, `NsmPick`,
    `NsmPairKind`); the arm for class 3; tags `class.nsm.{site,time,metallicity,mass,velocity,binary}`.
  - _What T9.b and P12.T5.b read_ (`NsmScanMarks`): `merger_time()` (bin 0 and number 0 of
    `0x0306`), `ejecta_mass()` (`GW170817_EJECTA_MASS`: no ejecta model), `total_mass()`,
    `remnant_phase()` and `remnant_mass()`, `position_at(T)`, `velocity()`, `id()`.
  - _The pair (lean, 2026-10-31)._ Two neutron stars (0.8) or a black hole and a neutron star
    (0.2); the primary is the heavier progenitor (8–20 M☉ for a neutron star, 25–60 for a black
    hole); kept only if both progenitors' plan 06 lifetimes end before T. Before T: detached, the
    circular orbit whose Peters merger time is T − (start of the source horizon), held fixed
    (`from_marks` holds orbits), each compact star at its state at T.
  - _The remnant (lean, 2026-10-31)._ The engine's rule (P11.T4.d's `mix`): a black hole of the
    total mass above `MAX_NEUTRON_STAR_MASS` (2.0 M☉), so every merger leaves a black hole.
  - _Acceptance:_ `cargo test -p hyperion-sim catalogue_classes::binary::nsm`; slow,
    `tests/binary_mergers.rs`'s `ten_milky_way_seeds_realise_their_neutron_star_mergers` and
    `the_nsm_sampler_against_the_engine_s_mergers` (with `testing`), and `tests/source_horizon.rs`.
- **P11.T9.b as built** (lane `p11-t8b`, 2026-10-31; at version 24, no bump: nothing in
  generation calls it; `golden_diff.py` "extended only").
  - _Files._ `stellar/binary/events.rs`; tags 0x0301–0x0306 in `id/event_tags.rs` and their
    `binary.ev.*` keys in `rng/tags.rs`; `classify::cv_line` beside `xrb_line`.
  - _Shape (lean, 2026-10-31)._ A `BinarySystem` is a seed and a host's scan marks or entry:
    `accreting_white_dwarf_scan`, `accreting_white_dwarf` (dwarf novae need the entry's orbit),
    `xray_binary`, `stellar_merger` and `neutron_star_merger`. `events_in` and `active_at` append to
    an `out` vector in time order, ties by ID.
  - _Clocks._ Novae run on T8.a's `nova_clock` and `nova_phase`. The other phases take the novae's
    noise and a `LinearClock` whose origin is event stream 255 of bin 0 of their own series.
  - _Dwarf novae and transients (leans)._ A dwarf nova's cycle is 30 d × line ÷ rate on 10 d–33
    yr, with a skip of 0.2. A transient recurs at the scan's recurrence, gathering the rate over it,
    with X 0.7.
  - _Bursts and Be/X (leans)._ Bursts on persistent neutron stars only: a 10⁸ g cm⁻² ignition
    column, helium at 0.01–0.1 of Eddington, none at or above it. Be/X giant outbursts 0.1 a year
    in yearly bins. Persistent black holes and supergiants list none.
  - _One-shots (on T8.c–d, main's note of 2026-10-31)._ A merger host lists one event at its
    `merger_time()`, bin 0 and number 0 of its tag on its system: a red nova of `total_mass()`, a
    kilonova of `ejecta_mass()` (GW170817's). The free builders `luminous_red_nova` and `kilonova`
    are gone: a caller builds the host with `BinarySystem::stellar_merger` or `neutron_star_merger`
    (an entry by its `scan()`). _Lean (2026-10-31):_ `remnant_phase()` and `remnant_mass()` set
    nothing, since T9.a's kilonova has no remnant term and every T8.d merger leaves a black hole of
    the pair's mass (T8.d's own tests pin it); P12.T5.b may read them.
  - _Active._ An event is active from its onset until its light stays under 1% of its peak.
  - _Measured._ The galaxy's novae at Milky Way parameters, each class's novae a sampled host over
    1,000 years times its expected hosts: 46.0 a year (52.3 by the sampled cells' share alone).
  - _Acceptance._ `cargo test -p hyperion-sim -- binary::events id::event_tags rng::tags`; slow,
    `just test-slow` (`tests/binary_events.rs`).
- **P11.T1.d's helium axis (lane `galaxy-centre-core`, 2026-10-31, at 24, behind
  `STRIPPING_HELIUM_VERSION` = 26).** `StellarRules::stripping`, of `binarity::StrippingRules`
  (`HeliumExact`, `HeliumTabulated`). Under `HeliumTabulated` a star with a helium excess up to
  0.18 reads `binarity::HeliumStrippingTable` (`tables::stripping_helium`, `hyperion-fit`'s
  `stripping_helium` task: 3 slices of ΔY over the stripping grid, each
  `StrippingNode::of_fitted_helium`) through `tabulated_node`, which `stripped_share_under` and
  `stripping_node_under` read; at no helium excess it is `StrippingTable::at`, bit for bit.
  `stripped_share_on` (the kick bins) is unchanged. The bump refits both tables under 26's rules.
- **P11.T9.b's black-hole ejecta (fix, lane `p12-t5b-classes`, 2026-10-31, at 24, no bump: nothing
  in generation reads the ejecta).** `NsmScanMarks::ejecta_mass()` is no longer `const`: GW170817's
  for two neutron stars; for a black hole `scan::NsbhOutflow::of(hole, star).ejecta()` (Foucart et
  al. 2018's remnant, Krüger and Foucart 2020's dynamical part, 0.15 of the disc; χ = 0, lean). A
  merger that ejects nothing lists no kilonova: 8.9% of the class's black holes eject, at most
  0.026 M☉. `stellar/binary_events.golden`'s kilonova fixture is now the first double neutron
  star (one line, its subject and onset). `remnant_mass()` is still the total.
- **P11.T4.l as built** (lane p11-t4l, 2026-10-28; ruling p11-supernova-pins, finding F3, and the
  orchestrator's wind-spin ruling of 2026-10-06). A pair the pre-test passes over has each of its
  stars' core collapses applied once, in closed form, on its drawn orbit. **Built as version 25's
  behaviour at version 23, on its lane branch, with no hold and no bump**: an anchor of version
  25's train (decision-bump-plan-after-22 §2.2; decision-galaxy-25-train §1.7), its goldens
  re-blessed by name at header 23, which the train's bump re-blesses at 25. `golden_diff.py`
  therefore reports "changed values, not bumped", as the lane's brief expects.
  - _The rule, as built._
    - `evolve.rs` `run_pair`'s passed-over branch calls `Engine::passed_over` (`supernova.rs`).
      A pair with no collapse before the age asked is the one detached segment it was, bit for
      bit.
    - `collapses_before` lists the sudden deaths before the age asked, in age order, the
      primary's first at a tie (`total_cmp`). The pinned primary takes the pin's age and kick and
      `held_to(pin.remnant, living mass)`, the living mass its own track's death's progenitor
      mass (T4.k). Any other star takes its own track's death and remnant, and `own_kick` with
      its progenitor's own stripping: `own_kick` is `companion_kick`'s body, which now calls it
      with `Stripping::Companion` where the binary took the envelope.
    - A1's arithmetic is `appendix_a1`, taken out of `lose_mass` and shared with it bit for bit
      (with `universe_time_at` and `alone`; its bound flag is now whether an orbit follows). The
      closed form has no engine, so it calls neither `explode` nor `lose_mass` but writes the
      record as `explode` does. Its input is `jeans_widened_state`: the rails' relative state at
      the collapse's universe time, r × f and v ÷ f with f = M on the rails ÷ M now (the drawn
      masses' sum for the first collapse, the mass after it for a later one).
    - Bound: the orbit after is A1's, shown on fixed elements (`rails_elements`, e held to
      0.9998 as the engine reports it), and a later collapse is applied on it the same way.
      Unbound: `Disrupted { by }`, no orbit; a later collapse is recorded with its kick alone.
    - After each bound collapse `interacts_after_collapse` asks the pre-test again of A1's orbit
      (its own eccentricity, unclamped), from the collapse to the age asked: the lobe test
      (`evolve.rs` `reaches_lobe_on`) and the decay bound, on a `TestedOrbit`. If it passes,
      `Engine::new` at the collapse with the members (restarted there), A1's orbit and any pin
      still ahead, then `take_over` (the segments and records so far) and `run`.
    - `detached.rs`: `decay_reaches(params, &TestedOrbit, members, start, until, radii)`;
      `TestedOrbit { elements, masses_msun, lobe_ratios, wind_loss_msun }` (`TestedOrbit::drawn`
      reproduces the drawn test bit for bit: the same ratios m₁ ÷ m₂ and the same Eggleton
      fraction, now `lobe_fraction`, which `light.rs` shares); the wind-spin term
      `WIND_SPIN_SHARE` (2/3 − k′₂) Σᵢ ΔMᵢ Rᵢ², with tides and the wind's spin switch on, added to
      the reservoir's inertia in the coarse test and the fine one. ΔMᵢ (`wind_loss_msun`) is the
      star's mass at the span's start less its least living mass by the age asked: its track's
      mass then, or its death's progenitor mass if it dies first.
    - `light.rs` (P11.T17.a's closed form) gains the same term, bounded by ΔMᵢ ≤ mᵢ: each kᵢ in
      its c gains 2/3 − k′₂. Without it the engine's pre-test would pass pairs that `Detached`
      certifies, against "`Detached` ⇒ the pre-test fails" (decision-observed-class-findings
      §A.5's forward condition for T4.l).
    - `stellar/system.rs`: `run_pairs`' doc (a dead pair is run so that its collapses act on its
      orbit), and `SystemStars::recoil`'s (a passed-over pair's collapses' recoils count).
  - _Deviations from the ruling's text, and the lane's choices (lean, 2026-10-28)._
    - **The pre-test asked again**: each living star at its own track's `max_radius_until` the
      age asked, which bounds the span's largest from above; a star dead by the collapse at its
      remnant's radius; each star's lobe at its least living mass by the age asked against the
      other's mass at the collapse (the earlier port's science must-fix).
    - **The engine's spins at a takeover** (not in the ruling, which says `Engine::new`): each
      living star on its own track carries the angular momentum it arrived on its main sequence
      with (`Engine::zero_age_spin`, the engine's own start there: HPT equations 107 and 108, BSE
      equation 35), held at most at its break-up now, √(G M ÷ R³). A single star only loses spin,
      so this bounds its spin from above. `Engine::new`'s start, the zero-age velocity at the
      star's radius then, spins a red supergiant past break-up (a 10 M☉ star at 500 R☉: 232 km/s
      against 62 km/s). The remnant keeps `Engine::new`'s.
      - _The train's fix (2026-10-30):_ the zero-age J is multiplied by the wind's factor
        (M ÷ M₀)^{2/(3k′₃)} before the cap, a tighter upper bound. The cap's source is Hurley's
        published `evolv2.f` (break-up on every step). It moves `stellar/passed_over_collapses`.
      - The published code's k₂ is `hrdiag`'s per star (`mrenv.f`, up to 0.4 on giants), not HPT's
        fixed 0.1; HYPERION keeps the paper's (`sse::ENVELOPE_GYRATION`'s doc).
    - **A later collapse in an unbound pair** keeps the label `Disrupted { by: <the first> }`,
      the star whose collapse unbound the pair. _The train's fix (2026-10-30):_ the engine's
      `explode` keeps it too (`a_disrupted_pair_keeps_the_label_of_the_death_that_unbound_it`).
    - **A collapse at the age asked itself** is not reached, as the engine's own deaths at its
      age are not: the build-age comparisons skip that instant.
    - **The build-age contract** holds bit for bit where the pre-test, and the pre-test asked
      again after each bound collapse, pass a pair over at both ages. Where the second passes it
      over at an age and not at a later one, the later run's engine evolves the orbit from the
      collapse where the earlier keeps it fixed; the history to the collapse is the same and the
      later run shows no interaction before the earlier age (T4.j's wording, which the plan says
      covers it). `check_any_age` checks exactly that. _(The review of T4.l's questions,
      2026-10-29: the weaker form is accepted. `can_interact`'s doc, which claimed "no interaction
      before it" outright, before T4.l as after, now has T4.j's wording: none before that age and
      before the pair's first supernova; a later run may take the pair over after a collapse.
      `check_any_age` now compares the supernova records too (`assert_same_records`): before the
      earlier age, or to the collapse, its record included, where the later run's engine takes
      over.)_
    - **`a_wide_black_hole_pair_stays_bound`**: at version 23 the 40 M☉ primary, stripped by its
      own winds to a 9.83 M☉ helium star, collapses at 5.51 Myr into a black hole of its whole
      mass with no kick: no mass is lost, so A1's a′ is the widened 84,263 R☉ (f = 2.52) and e′ =
      0, with a recoil of about 0 (the plan's "small mass lost" was the prototype's). The test
      adds the kick-free case of the companion's collapse at 27.82 Myr, which loses a quarter to
      a half of the pair's mass on the circular orbit the first left: Blaauw's a′ and e′ from the
      orbit widened by the companion's wind since, and the recoil v m_BH ΔM ÷ (M M′), to 10⁻⁹.
    - **`a_kicked_wide_pair_that_closes_is_run_from_its_collapse`** (in `tests/binary_classes.rs`,
      beside the prior sampler): layer-E prior pair 35928, 8.30 + 5.88 M☉ at 56,573 d, e 0.47,
      whose neutron star (38.92 Myr) is kicked onto e 0.994; the engine takes over and the
      companion's first giant branch meets it in a common envelope at 72.33 Myr, after which its
      helium star feeds the neutron star (the ruling's pair 6441, at version 21, went the same
      way). A search of 10⁵ layer-E prior pairs found seven such pairs (17367, 29814, 35423,
      35928, 57273, 68325, 80075) among 38,847 passed over, 38,368 with a collapse and 7,702 bound
      after their first.
    - **`the_widening_is_jeans_mode`** tests `jeans_widened_state` on three constructed orbits:
      the separation × f exactly, and a × f, e, the orientation and the rails' phase (so the true
      anomaly) to 10⁻¹²; `a_wide_pair_is_unbound_by_its_primarys_collapse` checks the engine-level
      input through the record's velocities to 10⁻⁹.
    - **T17.a's version-21 test**,
      `a_passed_over_pairs_collapse_keeps_its_drawn_orbit_at_version_21`, failed as planned and is
      restated as
      `a_passed_over_pairs_collapse_is_applied_and_the_bound_does_not_lean_on_it`: the collapse rule
      (item 3, `None` for a pair a star of which may have collapsed by the window's end) stands.
    - **More tests** (the reviews): `the_second_pre_test_never_passes_over_an_interaction` (slow;
      `evolve_past_the_second_pre_test` runs every pair a bound collapse leaves through the engine);
      `a_taken_over_star_keeps_its_zero_age_spin`; `passed_over_collapses_are_pinned`, a new
      golden; the build-age suites' wide massive pairs (`wide_massive_pair`, beside every tenth
      pinned pair: 6 in the fast suite, 100 in the slow one); `check_collapses` on passed-over
      pairs; two wide pairs in `a_timeline_is_the_same_in_any_order`; and a 1.5 + 0.45 M☉ pair at
      2,300 d in `the_bound_follows_the_engines_switches`, which passes by 13.8 Gyr only with the
      wind's spin.
  - _Known departures_ (the plan's, as built): the shown orbit before a collapse is the drawn one,
    and steps to A1's orbit from the widened state at the collapse; a white dwarf's birth keeps
    the orbit (F1). The widening assumes the stars' mass-loss times far exceed the period, which
    beyond periods of about 10⁷ d it extrapolates, as BSE's orbit-averaged rates do (science
    check, recorded). `SystemStars`: a passed-over pair's star now has its collapse's record, and
    `recoil()` is `Some` for a pair bound after its collapses.
  - _Goldens_ (blessed by name at header 23, `uname -m` x86_64; `golden_diff.py --base` the lane's
    base: three files, no header change, "changed values, not bumped"):
    - `stellar/binary_timelines`: **29 of 1,000 digests**, each a single segment at the base.
      - 10 by the closed form: 0083, 0221, 0430, 0629, 0648, 0775, 0836, 0872, 0887, 0998. Six
        are disrupted by the primary's collapse (0221, 0430, 0648, 0775, 0872, 0998, four of them
        recording the companion's collapse later); four stay bound on A1's orbit (0083, 0629,
        0836, 0887), of which three are disrupted by the companion's collapse and 0836 stays bound
        through both. None is taken over by the engine.
      - 19 by the wind-spin term, which now passes them, so that the engine runs them from the
        first arrival; none interacts: 0018, 0218, 0290, 0350, 0414, 0440, 0511, 0532, 0538, 0573,
        0575, 0620, 0628, 0801, 0817, 0837, 0920, 0925, 0978 (0538, 26.9 + 19.6 M☉ at 5,653 d,
        collapses on the engine's orbit; the plan's list had it as a closed-form pair).
      - Of the plan's fifteen, 0330, 0480, 0782 and 0886 do not move: T4.j's bound runs them
        since T4.k (as T4.k's record said).
    - `stellar/pair_light`: **13 of its 256 verdict queries**, all `Detached` at the base, by
      T17.a's wind-spin term: 8 to `Bright` (026, 055, 061, 077, 150, 213, 221, 248), 2 to
      `Unchanged` (179, 253), 3 to `None` (131, 156, 199); 8 `M_V` lines are new, for the new
      `Bright` verdicts. `Detached` falls from 143 to 130 of the queries.
    - `sky/census_near_sun` (`the_census_near_the_sun_is_pinned`): the systems the census
      generates in full rise, as T17.a's `Detached` certifies fewer pairs (A 559 → 570, B 437 →
      453, C 3,311 → 3,334, D 782 → 797; C's and D's without photometry 828 → 858 and 916 → 941);
      every accepted and listed count is unchanged, so the census's stars do not move.
    - `stellar/passed_over_collapses`: new (an extension), from `passed_over_collapses_are_pinned`.
    - No other golden moves: all 357 golden tests the change reaches, in the sim and the server,
      run without stopping at a failure, and the gate's fast suite.
  - _Statistics_ (layer E, the 12,000 prior pairs of `binary_classes`' sampler, all run to
    13.8 Gyr as `run_pairs` runs them; the lane's probe against the base, x86_64, pod 4 vCPU):
    - the bound share after the primary's collapse **66.8% → 33.9%** (neutron stars 62.1% →
      17.0%, black holes 74.4% → 61.1%; the plan expected 34.0%, 17.2% and 61.2%);
    - the hydrogen-poor share of the recorded collapses 0.538 → **0.376** (8,393 → 14,084
      records);
    - bound NS/BH beside a living star 26.4 × 10⁶ → **4.26 × 10⁶** pair-Myr (−84%; the plan −86%),
      on a log grid of 400 ages;
    - the double-neutron-star class shown in 282 → **115** pairs, against 115 by record before and
      after (the plan expected 126 against 112);
    - symbiotic neutron-star X-ray binaries 24,600 → **1,870** pair-Myr (−92%; the plan −95%);
    - released companions of 2.5 M☉ or more 1,039 → **2,234**, 61% → 82% of them below 30 km/s
      (the plan: 2,212, the new ones nearly all slow);
    - pairs the pre-test passes over by 13.8 Gyr 5,068 → 4,625: the wind-spin term passes 443
      more (+8.7% engine runs in this sample);
    - **the zero-miss gate** (`the_decay_bound_never_passes_over_an_interaction`, 3 × 6,000
      pairs): **0 misses** in each sample; the pre-test passes 2,262, 2,611 and 5,041 (at version
      21, before the term: 2,262, 2,576 and 2,761; the probe's 2,761 → 5,047), of which 542, 126
      and 3,730 do not interact;
    - **the pre-test asked again** (`the_second_pre_test_never_passes_over_an_interaction`, 3,000
      wide massive pairs): 1,071 bound after a collapse, 2 taken over by the engine, 1
      interaction when the engine is forced from every bound collapse, **0 missed** (the plan's
      probe: 0–3 of 5,607);
    - the build-age suites: 3,803 runs just past events and 30 between arrivals; at any age 397
      run, 598 passed over, 5 through collapses, 0 missed; between arrivals 60 run, 661 passed
      over, 0 missed; the 100 wide massive pairs 10 passed over and 90 through collapses, 0
      missed. The 10³ close pairs keep the engine's invariants, `check_collapses` now on
      passed-over pairs too;
    - `binary_classes` (4 of 4): every class reached; 115 bound double neutron stars in the
      window test, 72 (63%) at e < 0.3, 26 merging, about 30 a Myr by VG18's yield (Pol et al.
      28–72); **the shown class 115 against 115 by record** (the new test; within 15); recycled
      pulsars' median periods 27.7 ms beside CO/ONe white dwarfs and 70.3 ms beside neutron stars;
    - `binary_system` (3 of 3): ruling 137's share per exploding star **0.472** (2,723 of 5,765
      collapses; 0.500 at version 21 before T4.l, by the earlier port's run), not asserted (but
      see Findings: the share over the collapses that leave a neutron star is now asserted);
      Rucinski's contact pairs 2.84 × 10⁻³ a star; the bright exception 4 of 86,184 thin-disc
      systems;
    - `binary_carve` (1 of 1): redrawn A 0, B 0, C 1.0 × 10⁻³, D 6.85 × 10⁻³, E 4.0 × 10⁻³; no
      system uses every attempt;
    - P11.T17.a's agreement (`detached_generated_pairs_are_passed_over`, and the slow
      `no_detached_pair_is_passed_by_the_pre_test` over 10⁵ pairs a layer): **no `Detached` pair
      passes the pre-test.** The term's ΔMᵢ ≤ mᵢ costs `Detached` most where a heavy star has a
      light companion (its (1 + q) factor): against "P11.T17.a as built"'s table, A 99.69% →
      99.38% (young 99.93% → 99.79%), B 98.20% → 96.76% (99.63% → 99.11%), C 77.46% → 72.87%
      (99.38% → 97.74%), D 25.96% → 19.92% (97.35% → 90.55%), E 0.95% → 0.72% (66.16% →
      49.93%); the pre-test passes over C 81.98%, D 26.67% and E 9.77% at the records' ages;
    - P11.T17.c's `the_pair_verdicts_hold_against_the_engine`: 0 violations and 0 engine panics
      over its 4.05 × 10⁵ pairs (1,141 s);
    - `the_gate_is_conservative` (P11.T11.a; decision-observed-class-findings §A.5) passes, run by
      name, and `briefs_are_the_full_systems_over_thirty_thousand_systems` passes (23,888
      table-routed rows inside their stated error, 514 s);
    - R06's census oracles: within 1,000 ly of the Sun
      (`the_census_is_its_oracle_1000_ly_from_the_sun`, 1,400 s) the census generates 476,140 of
      1,411,018 systems in full, against R06's last record of 453,260 (+5.0%: C 251,630 →
      270,421, D 137,060 → 141,147, E 64,570 → 64,572), from T17.a's smaller `Detached`; the
      150 ly and dwarfs' oracles pass; the four nuclear-disc ones were not run (stopped to give
      the gate the pod's cores);
    - **the R06 census** (`a_hundred_thousand_systems_live_and_die_in_order`) passes in **381 s**
      (pod, 4 vCPU, alone: not comparable with T4.k's 188 s on the old machine under the heavy
      lock), and `multiple_systems_follow_the_model_over_ten_thousand_systems` passes;
    - `just fit-check`: 45 fresh, 5 provisional as at the base (`displaced_forms`, `helium`,
      `kick_rank`, `mge`, `streams`), **0 stale**: no table moves, so no refit here. T17.b's
      tables' refit (P11.T17's note on the deferred batch) stays with the train's wiring, at
      `--since 25`.
  - _Findings_ (recorded; not this task's):
    - **Ruling 137's share in `binary_system` is 0.472**, against the ruling's expected 0.32–0.38
      (scaled from the prior sample, where it is 0.376): for the binary-population calibration,
      as the earlier port recorded. _Restated (the review of T4.l's questions, 2026-10-29): not a
      defect._ T4.l adds only 393 collapses (6.8%) to `binary_system`'s, and the test's share
      counts the direct collapses to black holes, where Sana et al.'s (2012) 37% counts
      supernovae. Over the collapses that leave a neutron star the share is 0.354 (the review's
      figure), inside the ruling's 0.28–0.40.
      `binary_system_stripped_marks_and_the_share_per_exploding_star` now prints both shares and
      asserts that one in 0.28–0.40.
    - **T17.a's `Detached` shrinks** under ΔMᵢ ≤ mᵢ (above): a tighter bound per cell, such as
      the least living mass the reach table could store, would recover much of it, in T17.b's
      refit for the train (lean, 2026-10-28). It costs the census more table reads and the brief
      gate fewer certified rows; no verdict is wrong.
    - **The engine's `explode` relabels `Disrupted { by }`** by a later collapse in an unbound
      pair (the closed form keeps the first). Fixed in the train (above).
    - **Citations not re-read in the pod** (no web access): HTP02 §2.2 for Jeans's mode (the
      plan's), HPT equations 107–110 and BSE equation 35. The science check derived every formula
      (all ok) and leaves the section and equation numbers to a check against the sources.
- **P11.T4.m as built** (lane p11-t4mn, 2026-10-29; ruling p11-c2-swell, findings C2 and F15). A
  fed helium star or white dwarf swells into a giant around its own core only where the hydrogen
  accumulates, on an exact placement, and a helium main-sequence accretor keeps its fraction
  burnt. **Built as version 25's behaviour at version 23, on its lane branch, with no hold and no
  bump**, as P11.T4.l is (the lane's brief; decision-bump-plan-after-22 §2.2;
  decision-galaxy-25-train §1.7): its goldens are re-blessed by name at header 23, not at the
  task's header 24, and the train's bump re-blesses them at 25. `golden_diff.py` reports "changed
  values, not bumped". P11.T4.n, split off to a lane of its own, is not in it.
  - _The rule, as built._
    - `rlof.rs`: `transfer_phase` builds a `Fed` (the accretor's type, mass and core at the step's
      start, what it accreted, `accretion.share × rate × dt`, and the step's dt) and passes it
      through `accretor_events` to `swell`. `swell`: the type at the step's end against the
      type at its start; the target and the core (a helium main-sequence star's or a dwarf's mass
      at the step's start, a helium giant's carbon–oxygen core then); gate (a),
      `SWELL_WIND_FACTOR` = 1.05 (the accretion beats 1.05 × its net wind, the accretion less its
      net gain, and m is above the core); the placement, `Engine::swelled_star`; gate (b); then
      the segment closed and the member set. The mass is m, never raised to the core; y is the
      helium star's τ at the step's end. A refusal leaves the member as it is and closes no
      segment.
    - `accretion`: a helium star takes the whole transfer, and may swell, only from a donor of
      `Surface::Hydrogen`; any other, a white dwarf among them, gives the thermally limited share.
      `rejuvenated_tau`: `mixed` is `!helium && !(0.35..=1.25).contains(&m1)`.
    - `common_envelope.rs`: `placed_star`'s body is `placed_by(i, target, m, ask)`, the carried
      mass apart from the core asked of `sse::new_star_mass`; `placed_star` calls it with
      `(m.max(core), core)`, so every other caller is bit for bit as before (F16).
      `swelled_star(i, target, m, core)` solves for the ask: the core itself first (kept within
      `SWELL_CORE_TOLERANCE`, 10⁻⁹; refused if it places no star or overshoots); then the
      fixed-point step core − miss, then the secant through the last two trials, or bisection
      where it leaves the bracket [core, `SWELL_BRACKET` core = 1.1 core]; an ask that places no
      star or overshoots closes the bracket from above; at most `SWELL_BUILDS` (12) track builds,
      a fixed sequence of the inputs, with no cache.
    - `accretion`, `swell`, `rejuvenated_tau`, `Accretion` (and its fields) and `Fed` are
      `pub(super)` for `binary/tests.rs`.
  - _Deviations from the task's text, and the lane's choices (lean, 2026-10-29)._
    - **Gate (b) also asks that the giant keep its envelope to the step's end.** Read at m, a core
      that would outgrow the mass is held at it, so the growth test alone (later − now below
      m − pre) passes such a core wherever the placement's built core lies a hair above the
      asked one. Both are asked: the growth below the net gain, and the core at age + dt below m.
      That is the gate's own purpose: the next step does not strip the giant (P11.T4.g's strip).
    - **A step over which the accretor's type changes swells nothing** (the review). BSE reads the
      type at the step's start (`kstar(j2)`, `evolv2.f` 1482); a helium giant whose step lands on
      its death reads as a dwarf at the step's end, and would otherwise be placed around its whole
      mass just before the death acts. Counted with scratch counters: it never fires in the
      pinned thousand or in 22,000 prior pairs, and moves nothing.
    - **Gate (a) applies to white dwarfs too**, as the task's rule is written; BSE has neither gate
      for a dwarf (`evolv2.f` 1513–1547, the science check). A dwarf has no wind, so it refuses
      none (0 of layer D's 190 requests).
    - **The bracket's top is not built first**: an ask outside (lo, top) bisects instead. **The 1.1
      bracket refuses one corner of `the_swells_placement_is_exact`'s grid**, core helium burning
      at y = 0.1 with an 8 M☉ core at Z = 0.02, where `placed_star` misses by −8.4% and the placed
      core rises at about 0.78 of the ask, so that the exact ask lies at about 1.108 × the core.
      37 of the 38 cases are placed exactly. No swell in the samples meets it (no placement of a
      helium star is refused in them). The ruling's bracket is kept; widening it to about 1.15
      would move nothing now.
    - **`a_swell_the_shell_would_burn_is_refused`'s wind case** feeds 100 × the core growth and loses
      41/42 of it to the wind: the star gains mass and would pass the burn gate, so the case tests
      BSE's 1.05 alone. Pairs 1723 and 8002 cover a star whose wind beats its accretion.
    - **`a_held_bare_core_beside_a_main_sequence_star_stays_a_helium_star`** reads 65 even samples
      a segment, its edges included, not every knot; a swell closes a segment, so it would fall on
      a sampled edge. No gate passes there: BSE's gate (a) refuses all 133 requests (counted).
    - **`a_fed_white_dwarf_swells_around_itself`** reads pinned pairs 0118 (a 0.715027 M☉ CO dwarf
      becomes a TP-AGB star, Z = 0.004) and 0305 (it swells around its 1.274548 M☉ dwarf), and
      for both looks for a CO dwarf above the Chandrasekhar mass at every segment edge and every
      knot of a remnant's mass.
    - **More tests** (the reviews): `a_fed_helium_giant_swells_around_its_carbon_oxygen_core` (unit:
      a 1.45 M☉ helium Hertzsprung-gap star becomes a TP-AGB star around its CO core at the step's
      start to 10⁻⁹, and the same step read as a change of type is refused);
      `a_swell_is_the_same_in_any_order_and_at_any_age` (pinned pairs 0255, 0305 and 0487 in both
      orders, and run to just past each event); `check_swells` in `check_invariants`, which besides
      the plan's M − Mc > 0 checks each swelled giant's core against the ruling's to 10⁻⁹; and
      `the_follow_ups_fed_helium_star_is_not_capped` (below).
    - **Two other tests restated, no golden:** `light.rs`'s `a_capped_timelines_held_stars_are_bounded`
      (P11.T17.c's follow-up) keeps the held floor's check on its F18 sample (cell 4817 of D's
      table, P11.T4.o's) alone, and the F15 sample (cell 4273, sample 10253) gets its own test,
      asserting it is no longer capped. R06's
      `sky::census::cell::tests::the_capped_bulge_record_is_bounded_star_by_star`: record
      `0x61fec2d802000037`'s pair (R06's record of it in `06-the-sky.md`) is no longer capped,
      and both its stars are dead by 8.7 Gyr, so no star is checked at T8.g's times
      ((systems, own + widened, unbounded) = (1, 0, 0), against (1, 4) before); the held floor
      keeps its coverage in `light.rs` and its own tests. The held floor's docs (`light.rs`,
      `pair_light::held_floor`) say T4.m removed the rules behind F15 and C2, and label their
      rates as before T4.m.
    - **Citations corrected by the science check:** the "reverse of the process" sentence is HTP02
      §2.6.4, not §2.6.6; BSE's `gntage` never refuses a placement (it re-types the star,
      `gntage.f` 34–49, 132–137, 281–294), so the refusal is the ruling's (item 7); and the burn
      gate now cites Nomoto, Saio, Kato and Hachisu (2007, ApJ 663, 1269, §3). **The ruling's
      "COMPAS's `HURLEY` default" is wrong**: COMPAS's default rejuvenation is `STARTRACK`
      (`m_prev` ÷ m), and HTP02 §2.6.6 rejuvenates a helium main-sequence accretor as a
      convective-core star; only BSE's code (`evolv2.f` 1889–1900) and COMPAS's `HURLEY` option
      keep its fraction burnt. Item C stands as ruled; the docs say so (lean: keep it, since the
      paper's rule is F15's stall).
  - _Re-measured on T4.l's engine_ (the ruling measured on T4.k's prototype; every figure below
    matches it unless said):
    - 1723: 16 segments, a 1.188 M☉ neutron star at 36.342 Myr, bound; 8002: 18 segments, 1.208 M☉
      at 37.709 Myr, bound (both capped at 64 segments before).
    - 6695: 18 segments, not capped; its fed helium star collapses to a neutron star at
      183.85 Myr (capped at 183.1 Myr before).
    - 0255 swells at 8.611390 Myr around 5.530250928 M☉ (net gain 1.96 × 10⁻⁶ M☉ yr⁻¹ over a
      163 yr step), envelope 3.1896 × 10⁻⁴ M☉, y = τ to 10⁻¹⁵, R 0.667 R☉; its black holes are of
      2.880 and 4.179 M☉ (2.941 before), and **the pair stays bound through both** (the ruling's
      prototype had it disrupted).
    - 0267: a real swell at 14.1815 Myr (0.546 R☉), one more transfer segment (11 → 12), the same
      merger. 0305: no 1.77 M☉ CO dwarf nor collapse at 526.2 Myr; a TP-AGB star around its
      1.2745 M☉ dwarf, then a merger to a 1.284 M☉ ONe dwarf (21 → 15 segments). 0487: the exact
      placement refused, an accretion-induced collapse at 454.18 Myr (15 → 18 segments). 0080:
      21 → 19 segments, its neutron star at 366.708 Myr (366.572 before).
  - _Swells_ (scratch counters in a probe, never committed; requests repeat at every step):
    - layer E (12,000 prior pairs): 396 helium-star requests, all refused by gate (a); 2
      white-dwarf requests, both made;
    - layer D (10,000): 187 helium-star requests, 162 refused by gate (a) and 25 by gate (b), none
      made; 190 white-dwarf requests, **6 placements refused**, 184 made;
    - the pinned thousand: 49 helium-star requests (41 by (a), 6 by (b), 2 made) and 25
      white-dwarf ones (5 placements refused, 20 made).
  - _Goldens_ (blessed by name at header 23, `uname -m` x86_64; `golden_diff.py --base ef9b605`,
    T4.l's commit: two files, "changed values, not bumped"):
    - `stellar/binary_timelines`: **27 of 1,000 digests**, as the task listed: 21 by white dwarfs
      (20 swells: 0059, 0080, 0118, 0248, 0264, 0284, 0305, 0319, 0332, 0417, 0524, 0528, 0562,
      0590, 0698, 0769, 0787, 0934, 0977, 0983; and 0487, whose placement is refused), 2 by helium
      stars' swells (0255, 0267) and 4 by the helium accretor's clock, in their bits (0050, 0138,
      0841, 0960). Segment counts change in the task's five: 0080, 0255 (15 → 14), 0267, 0305 and 0487.
    - `stellar/held_bare_core_helium_star` (**the ruling expected none**): star 1, the 12.66 M☉
      companion that fed the helium star, leaves a neutron star at 20.31 Myr of 1.3716645444
      M☉, not 1.3716643345 (+1.5 × 10⁻⁷), and its luminosity with it: with no swell and strip
      between 15.69 Myr and the primary's collapse, the transfer it gave differs.
    - No other golden moves: the 2,902 tests the gate selects, run without stopping at a failure
      (3,938 s, pod, 4 vCPU), failed only on these two goldens, the two restated tests above and
      the fitted tables' freshness.
  - _Statistics_ (the probe on `binary_classes`' prior sampler, every pair run to 13.8 Gyr as
    `run_pairs` runs it; T4.l's engine before, this task's after):
    - capped timelines: layer E 2 → **0**, layer D 1 → **0**;
    - layer E: records 14,084 → 14,087, hydrogen-poor 5,300 → 5,305 (0.3763 → 0.3766; the ruling's
      8,393 → 8,396 and 0.5376 → 0.5380 were before T4.l), blue-straggler time −39% (34,912 →
      21,230 pair-Myr on 400 log ages, all of it 1723's and 8002's stretched segments);
    - layer D: records 914 → 891; accretion-induced collapses 41 → 23; bound neutron stars after
      the primary's collapse 160 → 142 (the ruling 158 → 140); low-mass X-ray binaries, persistent
      NS 104 → 86, persistent BH 17 → 6, transient NS 98 → 85, transient BH 21 → 8, symbiotic BH
      20 → 8 (the ruling's figures exactly); millisecond pulsars 39 → 28 (the ruling 43 → 29);
      CVs 684 → 682, symbiotics 150 → 149, double white dwarfs 2,170 → 2,168, Type Ia progenitors
      137 → 136; pairs ever holding a bound NS or BH beside a living star 159 → 141; hot-subdwarf
      time **−30%** (45,204 → 31,519 pair-Myr, 6695's stretched segment).
    - `just fit-check` (the gate's step): **`binary_pair_light_c`, `binary_pair_light_d` and R06's
      `sky_binary_light_d` are stale** by their fingerprint probes (0 stale at T4.l). The task
      leaves them to the train's wiring, and P11.T4.n's lane stales the same tables, so they are
      not refitted here (lean, 2026-10-29); the gate's freshness step fails by design until then.
  - _The acceptance runs_ (over T4.m's commit, with T4.l's fix below it; pod, 4 vCPU; the slow
    ones in the `slow-test` profile, by name, one at a time, none beside the gate):
    - `cargo nextest run -p hyperion-sim -E 'test(binary::)'` (150 tests, among them the new unit
      tests and `the_capped_bulge_record_is_bounded_star_by_star`), and the tests that filter
      leaves out: `binary_classes`' fast ones (`a_helium_star_fed_less_than_its_wind_stays_a_helium_star`,
      `a_helium_accretor_fed_to_its_end_is_not_capped`) and `stellar_system`'s
      `a_held_bare_core_beside_a_main_sequence_star_stays_a_helium_star`: all pass.
    - decision-observed-class-findings §A.5: `the_gate_is_conservative` and
      `detached_generated_pairs_are_passed_over` pass; the slow
      `no_detached_pair_is_passed_by_the_pre_test` passes with `Detached` as at T4.l (old A
      0.9938, B 0.9676, C 0.7287, D 0.1992, E 0.0072; young 0.9979, 0.9911, 0.9774, 0.9055,
      0.4993; the closed form reads no engine); P11.T17.c's `the_pair_verdicts_hold_against_the_engine`:
      **0 violations and 0 engine panics** in its 18 sets (1,218 s), so the three stale tables'
      verdicts still hold against the changed engine.
    - The 10³-pair suites: `a_thousand_close_pairs_keep_the_engines_invariants` (`check_swells`
      now in it), no capped timeline; `a_thousand_timelines_are_the_same_whatever_age_they_are_run_to`
      (with T4.l's fix's record comparison): 397 run at both ages, 598 passed over, 5 through
      collapses, 0 missed; between arrivals 60, 661, 0; the 100 wide massive pairs 10 passed over
      and 90 through collapses, 0 missed; `a_hundred_timelines_run_to_just_past_their_events_are_the_same`:
      3,773 runs just past events, 30 between arrivals.
    - The pre-test's gates: `the_decay_bound_never_passes_over_an_interaction`, 0 misses (passes
      2,262, 2,611, 5,041, as at T4.l); `the_second_pre_test_never_passes_over_an_interaction`,
      1,071 bound after a collapse, 2 taken over, 1 interacting when forced, 0 missed.
    - `binary_system` (3 of 3): ruling 137's share 0.472 over every collapse (2,723 of 5,765) and
      **0.354 over the collapses that leave a neutron star** (1,291 of 3,651; asserted in
      0.28–0.40 since T4.l's fix), as at T4.l; the marks: 1,407 of 1,752 marked primaries
      stripped, 300 merged, the merger band 813 of 984 merged; Rucinski's contact pairs
      2.84 × 10⁻³ a star; the bright exception 4 of 86,184 thin-disc systems.
    - `binary_carve` (1 of 1): redrawn A 0, B 0, C 9.5 × 10⁻⁴ (19), D 6.35 × 10⁻³ (127), E
      4.0 × 10⁻³ (40), against T4.l's 1.0 × 10⁻³, 6.85 × 10⁻³ and 4.0 × 10⁻³: within Poisson; no
      system uses every attempt.
    - `binary_classes` (4 of 4 slow): every class reached; 115 bound double neutron stars, 72
      (63%) at e < 0.3, 26 merging, about 30 a Myr by VG18's yield; the shown class 115 against
      115 by record; recycled pulsars' median periods 27.7 ms beside CO/ONe dwarfs (239) and
      70.3 ms beside neutron stars (176).
    - The R06 census (`a_hundred_thousand_systems_live_and_die_in_order`) passes in **387 s**
      (T4.l 381 s, the same pod class); `multiple_systems_follow_the_model_over_ten_thousand_systems`
      passes; `briefs_are_the_full_systems_over_thirty_thousand_systems` passes (23,888
      table-routed rows inside their stated error, 515 s).
    - R06's census oracles (`sky_census`, all seven): within 1,000 ly of the Sun, 476,140 of
      1,411,018 systems generated in full, as at T4.l (1,348 s); 150 ly in motion 13,959 of 42,076
      (24 s); the dwarfs 3,769 of 249,096 (7 s); and the four nuclear-disc ones, which T4.l's
      lane did not run (D and E within 20 ly, at −x above the plane 165,297 of 220,301 generated,
      2,408 s; −x below, 2,410 s; +x above, 2,392 s; +x below, 2,373 s, run alone after a
      lost pod): all pass.
  - _Findings_ (recorded; not this task's):
    - **F16's miss is larger early in core helium burning**: −8.4% at y = 0.1, 8 M☉, Z = 0.02,
      beyond "up to 8%"; the swell's 1.1 bracket refuses that corner (above).
    - **Gate (b) on the thermally pulsing AGB** compares the net gain with the core's growth, which
      third dredge-up cuts (HPT eq. 73, λ up to 0.9), not with the shell's burning rate: so for a
      dwarf or helium giant swelled to the TP-AGB it passes gains down to (1 − λ) of that rate.
      As ruled (gate (b) is the core's growth); for the binary-population calibration (the
      science check).
    - **The rejuvenation of a helium accretor** (item C; above): the paper and COMPAS's default
      rejuvenate it, BSE's code does not. Kept as ruled.
- **P11.T4.n as built** (lane p11-t4n, 2026-10-29; decision-observed-class-findings §B, which
  supersedes ruling p11-t4k-faults' "recorded, not routed", its §2.1 C and §7). A pinned primary's
  own track's main-sequence end is an engine stop, where a hydrogen main sequence the pair has
  prolonged goes on along the pin's own track. **Built as version 25's behaviour at version 23, on
  its lane branch beside T4.l's patch, with no hold and no bump**: an anchor of version 25's train
  (decision-bump-plan-after-22 §2.2 and its 2026-10-21 addendum; decision-galaxy-25-train §1.7;
  §B.4's "a held patch on T4.l's patches"). T4.m was built in parallel on the same base, so the
  patch is re-cut onto T4.l and T4.m before the 25 wiring. Its goldens are re-blessed by name at
  header 23 (not the task text's 24), which the train's bump re-blesses at 25: `golden_diff.py`
  reports "changed values, not bumped", as the ruling expects.
  - _The rule, as built._
    - `evolve.rs`: `PinnedTrack::main_sequence_end` reads the pin's own full track's
      `Track::main_sequence_end` (the start of the segment after its last main-sequence one) into
      `OwnMainSequenceEnd { track, age_years }`. `run_pair` gives it to the engine
      (`Engine::with_own_main_sequence_end`, kept only if it lies after the engine's start) and to
      `Engine::passed_over`, which gives it to an engine that takes a pair over after a collapse.
    - The stop is `detached.rs`'s `Stop::PinnedMainSequenceEnd`. `step_limit` and `rlof.rs`'s
      `transfer_limit` register it just after the pin while member 0, of its phase at the step's
      start, holds a hydrogen main sequence that outlasts it (`own_main_sequence_end_after`,
      `outlasts_its_own`): a carried `Member::MainSequence { helium: false }`, or a star on a track
      whose main-sequence segment (`phase_ahead`'s, which a track holds whole however far it is
      built) ends later, a merger's product. A primary on its own track ends there by itself, at its own
      boundary, and never registers it, so no other pair's steps move. The first registered wins
      a tie (`StepLimit`): the pin, always later, then the stop, then the members' events.
    - `contact_phase` (`common_envelope.rs`) stops its knots at it as at the pin, whatever the age
      asked.
    - `Engine::end_pinned_main_sequence` acts on it. The segment closes, an event, and member 0
      becomes a `Member::Shaped` on the pin's own track, at `offset_for(age, end)` and its own
      mass, the form `carry` gives a case-B donor. Every step lands on the end exactly (the step
      is `end − age`, exact by Sterbenz), so the offset is 0.0. A contact pair then coalesces
      (below).
    - `Engine::run` acts on one due at the engine's age (to `clock_resolution_years`) before each
      phase, as on the pin (`own_main_sequence_end_due_now`): a step that lands on it and leaves
      its phase by another exit (a transfer that detaches on it, a strip or an onset found inside
      it). One the engine has passed is dropped, debug-asserted to leave no main sequence that
      outlasts it.
    - Unchanged: the pin's age, remnant and kick; a star off its main sequence then; a helium main
      sequence; an unpinned member 0; a run that ends before the end (the stop does not depend on
      the age asked, as the pin's does not). No draw, stream or tag.
  - _Deviations from the ruling's text, and the lane's choices (lean, 2026-10-29)._
    - **Merger products are switched too.** The ruling's test names the carried form,
      `Member::MainSequence { helium: false }`, "or the merger product that holds the pin". The
      engine's main-sequence merger product is a `Member::Track` on a track of its own mass,
      young by BSE's equation 80 (`main_sequence_star`), not a carried main sequence, and 34 of the
      pinned thousand's 53 main-sequence collapses were such products. The build reads the
      ruling's intent: any hydrogen main sequence of member 0 that outlasts the pin's own. The
      product goes on along the pin's own track at its own mass.
    - **A contact pair coalesces at the switch**, as the engine's contact does when a star leaves
      its main sequence (Nelson and Eggleton 2001's slow case, `Engine::contact`; L2 overflow, HTP
      2002 §2.6.6, which coalesces every contact; Menon et al. 2021, MNRAS 507, 5013, §2.2.3, whose
      massive contact pairs merge as a star leaves its main sequence): `mix` of the Hertzsprung-gap
      star and its main-sequence companion is a common envelope, which in every sampled pair ends in
      a coalesced Hertzsprung-gap product of the pair's mass on its own full track (`new_star`). In
      0223 and 0277 that product's own track dies before the pin (16.56 and 44.24 Myr), and it is
      held there (`Engine::hold`), an early-AGB supergiant, until the pin collapses it.
    - **The stop is registered only while member 0 holds such a main sequence**, so that it moves
      no step of any other pair.
    - **T4.k's pin inside a contact** is now a backstop that no pinned contact reaches: a contact
      needs both stars on their main sequences, and member 0's ends at the switch, before its pin.
      `a_contact_stops_at_the_pin` (T4.k's finding C) is restated as
      `a_contact_stops_at_its_primarys_own_main_sequence_end`.
  - _Tests_ (`stellar/binary/tests.rs`):
    - `a_pinned_case_a_donor_leaves_its_main_sequence_at_its_own_end`: record 822C72E00000008C of
      LOOK72 (seed 0xa49f_649b_ef43_4b20, the full potential; 10.486 M☉, Z = 0.03). Its own main
      sequence ends at 21.8206 Myr inside its case-A transfer; the 6.674 M☉ carried donor goes on
      along the pin's own track, a Hertzsprung-gap star with a 2.196 M☉ core, L up 0.766 dex (log
      L 3.517 → 4.282); case AB strips it to a 2.24 M☉ helium star by 21.866 Myr, which collapses
      at its pin, 24.6187 Myr, into plan 06's 1.1927 M☉ neutron star with plan 06's kick, bit for
      bit. Before: it collapsed from its main sequence, 5.80 M☉ at log L 3.31. The build-age
      contract either side of the end.
    - `pinned_contact_pairs_collapse_from_past_their_main_sequences`: pairs 0223 and 0277. Their
      contacts end at 15.5205 and 41.9137 Myr in a common envelope and Hertzsprung-gap products of
      20.00 and 11.50 M☉; at their pins (17.195 and 46.831 Myr) they are early-AGB supergiants,
      held, and leave plan 06's 1.4222 and 1.1881 M☉ neutron stars with plan 06's kicks.
    - `a_pinned_merger_product_leaves_its_main_sequence_at_the_primarys_end`: pair 0040 (14.77 +
      2.93 M☉, 2.23 d, Z = 0.004), the detached route and the merger-product branch. The 17.656 M☉
      product's step lands on the primary's own end, 14.637 Myr; it goes on along the pin's own
      track (log L 4.522 → 4.734, a 3.62 M☉ core) and collapses at its pin, 16.210 Myr, an
      early-AGB supergiant, into plan 06's remnant. The build-age contract either side of the end.
    - `a_main_sequence_end_due_at_the_engines_age_is_applied`: the backstop, on the 17 + 12 M☉
      pair with its primary set to a carried main sequence at the end.
    - `a_contact_stops_at_its_primarys_own_main_sequence_end` (restated, above): pair 0277's runs
      to 30, 41, 41.95 and 46.9 Myr are the full run's bit for bit.
    - **A fixture moved, restated** (`tests/stellar_briefs.rs`, P11.T11.a's `REJUVENATED`):
      `0x826c_b2e0_0000_0013`, a primary its companion fed on its main sequence after a case-A
      transfer (19.3 M☉ then), now leaves that main sequence at its own end, just before its
      companion's overflow returns (8.8257 Myr). It is replaced by `0x821e_b320_0000_001b` (26.0
      M☉ then), found in the row of 150 layer-E cells above the original row: among the 7,900
      systems of the two rows the engine feeds a hydrogen main-sequence primary in only these two,
      each for under 120 years before its own end. T11.a's "the only two of 4,000" no longer
      holds.
    - **Untested now:** T4.k's pin inside a contact (`contact_phase`'s pin branch), which no
      pinned contact reaches (above); it stays as the backstop.
    - **The new invariant**, `check_no_main_sequence_collapse` (no recorded pin from a hydrogen
      main-sequence state), in `check_invariants` (the 60 close pairs, the slow 10³ close pairs,
      the two widening pairs) and in `a_thousand_timelines_are_pinned` (the pinned thousand).
      `check_invariants`' doc lists the switch among the continuity's events: its step in L and R
      falls on a segment's edge.
  - _What moves_ (the lane's census against its base, T4.l at version 23; pod, 4 vCPU, x86_64).
    Every moved timeline is one whose member 0 is on a hydrogen main sequence at its own end, and
    every such timeline moves. By kind, at the switch (case-A donors, rejuvenated member-0
    accretors, main-sequence merger products, contact pairs):
    - **the pinned thousand: 66** = 17 + 0 + 35 (19 merged directly, 16 after a contact) + 14
      (0223 and 0277 among them);
    - the 10³ close pairs (`sample_pairs(1_000, 0x5eed_0002)`): 80 = 32 + 0 + 41 (23 + 18) + 7;
    - the 60 close pairs (`0x5eed_0001`): 5 = 4 + 0 + 1 (after a contact) + 0.
    - Every case-A donor is in its transfer at the switch, so every one goes through case AB.
      None of the samples has a rejuvenated member-0 accretor still on its main sequence at the
      end. The 12 contact pairs other than 0223 and 0277 merged at their binary main sequence's
      end before T4.n, after their primary's own, and their products collapsed from it.
    - **Main-sequence collapses, before → after:** the pinned thousand **53 → 0** (34 merger
      products, 14 contact pairs, 5 case-A donors), the 10³ close pairs 57 → 0 (40, 7, 10), the 60
      close pairs 3 → 0. The rulings of 2026-10-06 counted 2 in the pinned thousand (0223 and
      0277, the carried contact stars): the merger products, `Member::Track`s on tracks of their
      own, were not counted.
    - **Progenitors at the pin** (the pinned thousand's 66): case-A donors 15 helium
      main-sequence and 2 helium Hertzsprung-gap stars; merger products 31 early-AGB, 1
      thermally pulsing AGB and 3 helium Hertzsprung-gap stars; contact pairs 9 early-AGB, 3 helium
      Hertzsprung-gap and 2 helium main-sequence stars. None is on a main sequence.
    - **Remnants:** plan 06's bit for bit in 60. In 6 case-A donors, pairs 0097, 0192, 0533,
      0535, 0551 and 0681, plan 06's black hole is capped at the helium star's living mass
      (`held_to`, T4.k), as it was before; their helium stars are heavier now (0192: 4.50 → 7.67
      M☉).
  - _The ruling's departures, as measured_ (recorded, not routed):
    - **L steps at the switch**, on a segment's edge. Record 822C72E00000008C's donor: +0.766 dex,
      log L 3.517 → 4.282 (the ruling's 3.56 → 4.31). Case-A donors in the pinned thousand +0.006
      to +1.009 dex (median +0.54), and to +1.31 in the close pairs. Real donors are overluminous,
      so the direction is right; easing the step over a thermal time is deferred. **New:** a merger
      product heavier than the pin's track steps by −0.46 to +0.35 dex (median +0.02), since the
      gap's L reads the track's initial mass, as BSE does for a mass-losing star but not for a
      heavier one below M_FGB (HPT section 7.1; `evolv2.f`), so a heavy product
      dims at the switch.
    - **The core is the own track's at its end**, case-B-like, about twice a real case-A core:
      822C72E00000008C 2.196 M☉, Mc,TMS of the track at its own mass there, 10.15 M☉ after its
      main-sequence wind (the ruling's 2.3 M☉ is HPT's Mc,TMS at 10.49 M☉ with no main-sequence
      wind; on the track, as in SSE, the star reaches its TAMS at 10.15 M☉); the pinned thousand's
      case-A donors 1.40–13.2 M☉ (median 2.94).
    - **Real donors of this mass most likely end as white dwarfs or in an electron-capture
      supernova, later than the pin** (Wellstein, Langer and Braun 2001, system 31): design note
      16's departure. 822C72E00000008C's helium star is 2.24 M☉, in BSE's oxygen–neon band (HPT
      §6.1), where BSE also makes a neutron star (1.30 M☉; about 1.26 M☉ and a low kick in
      COSMIC's electron-capture branch). The pin's 1.1927 M☉ neutron star at 12 km s⁻¹ agrees in
      class and kick; the collapse comes during the helium main sequence (§B.1). No ruling is
      needed (the review of T4.n's leans, 2026-10-30).
    - **A case-A-stripped remnant** belongs to finding F13's stripped-mark remnant law (P15.T5.c;
      plan 06's deferred findings), not here.
  - _Goldens_ (blessed by name at header 23, `uname -m` x86_64; `golden_diff.py` against the base:
    changed values, not bumped, as the ruling expects):
    - `stellar/binary_timelines`: **66 of 1,000 digests**, the pinned thousand's moved set above
      (63 change their segment count; 0533, 0535 and 0724 keep it).
    - `stellar/summaries`: system 8200B2E000000002 (layer E, Z = 0.03), both of whose pairs are
      case-A donors switched at their own ends (4.151 and 4.495 Myr). Its 52.36 M☉ primary's black
      hole is 7.5372 M☉, capped at its stripped helium star's living mass, where it was 9.2749 M☉
      after collapsing from its main sequence and accreting; star 2's black hole is 6.0091 M☉
      (5.9660), fed by star 3's helium star, which a common envelope now leaves; and star 3 is a
      1.6017 M☉ neutron star (a pulsar), where it was swallowed before.
    - Not moved (run by name, or in a targeted run of 1,043 sim and server tests): `stellar/briefs`,
      `classify`, `hierarchies`, `kicks`, `passed_over_collapses`, `held_bare_core_helium_star`,
      `pair_light`, and the server's `systems_in_range`, `systems_in_range_briefs` and
      `scene_systems`. The gate ran every test the change reaches.
  - _Statistics_ (the slow suites, run by name in the test profile, four at a time; pod, 4 vCPU):
    - **The layer-E prior pairs** (`binary_classes`' sampler, the 12,000 of band 4, run to 13.8
      Gyr; a lane probe): of 7,375 pairs the pre-test runs, 7,204 record their primary's collapse,
      and **737 of those collapsed from a hydrogen main sequence at the base, 0 now**. The
      rulings of 2026-10-06 counted 0 of these 12,000.
    - `binary_classes` (4 of 4): every class reached; **108 bound double neutron stars** in the
      window test (T4.l: 115), 66 (61%) at e < 0.3, 25 merging, about 29 a Myr by VG18's yield
      (Pol et al. 28–72); the shown class 108 against 108 by record; recycled pulsars' median
      periods 27.7 ms beside CO/ONe white dwarfs (T4.l 27.7) and 71.4 ms beside neutron stars
      (70.3).
    - `binary_system` (3 of 3): **ruling 137's hydrogen-poor share per exploding star 0.509**
      (2,920 of 5,737 collapses; T4.l 0.472, 2,723 of 5,765), not asserted, as the switched donors
      now collapse stripped; marked primaries stripped and not merged 1,408 of 1,752, merged 299;
      Rucinski's contact pairs 2.84 × 10⁻³ a star and the bright exception 4 of 86,184, as at
      T4.l.
    - `binary_carve` (1 of 1): redrawn A 0, B 0, C 1.0 × 10⁻³, D 6.85 × 10⁻³, E 4.0 × 10⁻³, as
      at T4.l.
    - **The R06 census** (`a_hundred_thousand_systems_live_and_die_in_order`) passes, in 424 s
      beside three other tests (T4.l: 381 s alone), and
      `multiple_systems_follow_the_model_over_ten_thousand_systems` passes.
    - The 10³ close pairs keep the engine's invariants, the new one included; the build-age
      suites: 3,873 runs just past events (T4.l: 3,803, the switch's edges added) and 30 between
      arrivals; at any age 397 run, 598 passed over, 5 through collapses, 0 missed; between
      arrivals 60 run, 661 passed over, 0 missed; the 100 wide massive pairs 10 passed over and 90
      through collapses, 0 missed.
    - `the_gate_is_conservative` (P11.T11.a; decision-observed-class-findings §A.5) and P11.T17.a's
      `detached_generated_pairs_are_passed_over` re-run and pass. The acceptance's
      `test(binary::)` does not select `tests/stellar_briefs.rs` or `tests/observe_brief.rs`,
      which were run beside it.
    - **`just fit-check`: 45 fresh, 5 provisional as at the base, 1 stale, P11.T17.b's
      `binary_pair_light_d`** (its sim fingerprint probe `cell([11, 2, 2, 3]).living` moved). R06's
      `sky_binary_light_c`, `_d` and `_e` stay fresh. Not refitted here: the train's wiring refits
      the pair-light tables once, at `--since 25` (the task's "Tables and statistics"; a lean,
      2026-10-29, for main to confirm).
  - _Findings_ (recorded; not this task's):
    - **The blast radius is larger than the rulings' census:** 53 main-sequence collapses in the
      pinned thousand (the ruling's 2) and 737 in the 12,000 layer-E prior pairs (the ruling's
      0), most of them main-sequence merger products.
    - **822C72E00000008C's helium star is in BSE's oxygen–neon band**, where BSE also makes a
      neutron star (above, the third departure).
    - **A merger product heavier than the pin's track dims at the switch** (above, the first
      departure).
- **P11.T4.e's label for a pinned pair instability** (the train's fix, 2026-10-30). A pinned
  primary off its own track whose plan 06 death leaves nothing becomes `Member::Gone` at its pin,
  and the pair read `Merged` (a false `merger_age`). Now `explode` reads only the other member gone
  as a merger, and `quiet_kind` keeps `Disrupted` whatever dies after, as the closed form does
  (`a_pinned_pair_instability_disrupts_the_pair`). A `NoRemnant` star's summary class is `None`
  whatever its pair (`paired_state`; lean, 2026-10-30). It needs a primary of 145–150 M☉ at
  Z ≤ 2 × 10⁻⁴: none in an R06-style census of 10⁵ systems, and no golden moves.
- **P11.T4.o as built** (lane p11-t4o, 2026-10-30; findings F18 and F17, and the engine finding of
  "P11.T17.b as built"). Version 25's behaviour at version 23 on the train branch, no bump and no
  hold; its goldens are re-blessed by name at header 23 (the task's text says 24).
  - _F18:_ `detached::Stop::MainSequenceEnd(i)` replaces `Stop::Boundary` for a carried main
    sequence's end in `step_limit` and `transfer_limit`; both phases act on it as a boundary.
    `detached::main_sequence_end_landed(stop, start, &mut end)` takes the end, τ = 1 in `end`,
    where τ reached 1 or where the member was fed (its mass rose) and aged; otherwise no segment
    closes.
  - _F18's rule (lean, 2026-10-30, for main):_ the task takes the end wherever the member aged, but
    an unfed main sequence lands short too, as its own loss of mass lengthens t_MS. That rule moved
    351 of the pinned thousand's 447 unfed ends by up to 10⁻⁴, against the task's own 10⁻⁹ test;
    fed-only keeps every unfed end that F17 does not touch bit for bit.
  - _F18's early end:_ at most Δτ = 1.1 × 10⁻³, 0.993 of the step's own τ increment, and
    3 × 10⁵ yr, over the lane's probes; pair 0077's accretor 0.50 Myr (its 17.4 Myr in all,
    1,052.889 → 1,035.446 Myr, is mostly F17's finer accretion).
  - _The dead donor's cause_ was no step limit: `Engine::after_boundary` placed a carried helium
    main sequence whose plan 06 track has no Hertzsprung gap (above about 18.7 M☉) at its death
    and acted on nothing, in either phase. It now calls `die(i)` there, and the transfer's boundary
    arm then `end_without_a_living_donor(d)`. The backstop at the top of `transfer_phase` is built
    and unreached; the tests count it (`rlof::DEAD_DONOR_STEPS`, test builds only).
  - _F17:_ `rlof::TRANSFER_HALVINGS` = 8; a halved step lands on no event, and `dt_hint` reads the
    accepted dt. Over 1% after eight halvings: pinned pair 0171's first step from a new helium
    white dwarf (4.3%, pinned so in `a_thousand_timelines_are_pinned`), and a few of the lane's
    prior pairs and table samples (up to 9.5%).
  - _The held floor:_ the rebuilt follow-up probes leave one capped timeline, sample 11 of D's cell
    2027 under `FIT_SEED ^ 0x0d`, a helium donor's detach-and-refill cycle capped at its merged
    neutron star, which holds no star. Dropping the floor in 25's wiring is main's call.
  - _Tests restated:_ `light.rs`'s capped test is `the_follow_ups_hydrogen_gainer_is_not_capped`;
    T4.k's `a_transfers_last_step_applies_the_death` reads pair 0318 (0741 no longer fills its
    lobe); `a_fed_white_dwarf_swells_around_itself` reads 0305's dwarf at 0.8036 M☉; BSE §3.4's
    double neutron star is carved an X-ray binary until its last 480 years, case BB, leave the
    horizon.
  - _For the 25 wiring:_ `binary_timelines` moves 370 of 1,000 digests (F18 233, F17 72, both
    65), its segments 11,421 → 11,096; F17 alone moves `passed_over_collapses`, R06's
    `census_near_sun` and `band_face_row`, and the server's `systems_in_range_briefs`.
    `binary_pair_light_c`, `_d` and `sky_binary_light_d` stay stale until the `--since 25` refit;
    P11.T17.b's slow `the_pair_light_tables_bound_evolved_pairs` fails on them in C and E at the
    train's base and after T4.o alike (158 bins, the same).
- **The held floor, dropped in version 25's wiring** (2026-10-31, at header 24): `held_floor` and
  `light.rs`'s `HeldStars` are gone; `binary::tests`'s
  `the_last_capped_sample_ends_as_it_does_with_the_cap_raised` checks D's cell 2027 sample 11 with
  the cap raised (test-only `evolve::evolve_with_segment_cap`). At the bump: refit
  `binary_pair_light_c`, `_d` and `sky_binary_light_d` `--since 25`, then run the slow
  `the_pair_light_tables_bound_evolved_pairs` and `the_pair_verdicts_hold_against_the_engine`.
- **P11.T9.a's red novae above 30 M☉ (fix, lane `p12-t5b-classes`, 2026-11-01, at 24, no bump or
  hold: nothing generated reads the curve, and no pinned value moves).** `LuminousRedNovaCurve`
  keeps V1309 Sco's 3 × 10⁴ L☉ × (M ÷ 1.5)^2.5 to 30 M☉, bit for bit, the heaviest progenitors in
  MacLeod, De and Loeb's (2022) compilation of eight red novae, which it meets within 4.1× (0.29
  dex high on average). Above, M^⅔ (lean, Matsumoto and Metzger 2022): 300 M☉ peaks at 2.5 × 10⁸
  L☉, 21× its Eddington luminosity, not 1,464×. The plateau's length is unchanged.
- **P11.T4.d's merger mass, held at 26** (lane `p11-t8cd`, step 2, 2026-10-31; at version 24 no
  golden moves). P11.T8.c's finding: `Engine::merge_dynamically` (BSE §2.6.4) gave a
  main-sequence accretor only √(`τ_KH` `τ_dyn`) ÷ `τ_KH,2` of a low-mass donor, so the product was
  the accretor's mass (0.454 + 0.138 → 0.1375 M☉; 719 of 803 main-sequence mergers among 3,000
  engine mergers under 99% of the pair). From `MERGER_MASS_VERSION` = 26
  (`stellar/binary/merger_mass.rs`, `StellarRules::merger_mass`) it takes the collision rule, T4.d's
  table 2: M_d + M_a at eq. 80's age of both stars, no mass lost (lean, 2026-10-31). BSE's own
  dynamical branch (`evolv2.f`, read in COSMIC v3.4.0 by research-leans-16) keeps only the thermal
  share for a main-sequence accretor; its `mix.f` merges two main-sequence stars with M₁ + M₂, and
  COSMIC moved that accretor to full accretion on 2023-07-20. The same branch gives an accretor of
  k 2–6 the whole donor, so from 26 the Hertzsprung-gap accretor does too (amendment,
  2026-11-01): `mo + md` through the same `new_star`, which places the star at the accretor's
  place in the gap on its new mass's track and takes that track's core (it reads no core for a
  gap star); 1.3 + 0.6 M☉ leaves 1.29981 M☉ held and 1.89978 under the arm. No grid pair reaches
  that branch (none of 6,000 engine mergers), so its pin is a pair built for it and run through
  the engine's own dynamical merger (`class_merger::secondary_dynamical_merger`, test-only). The
  brief's gate refuses the pair-light and reach tables under the new arm. Movers:
  `stellar/binary_timelines`, `sky/census_near_sun`, `sky/band_face_row`, all the main-sequence
  accretor's (the gap accretor's arm, forced on alone at 24, moves no test or slow census); the
  bump re-blesses them and refits those tables.
  - _Acceptance:_ `cargo test -p hyperion-sim stellar::rules::merger_mass_hold` (with the pinned
    gap accretor, the held figure and the pair less its stars' winds under the arm); slow, its two
    ignored tests (the same 3,000 records re-run under the arm alone and under every 26 hold, each
    main-sequence merger keeping the pair less the product's own wind, at least 0.99893).
- **P11.T8.c's channels, held at 26** (lane `p11-t8cd`, step 3, 2026-10-31; research-leans-13
  §2(c) overturned the all-contact lean; at version 24 no golden moves).
  - _The hold._ `MERGER_CLASS_VERSION` = 26, `GalaxyRules::merger_class`
    (`MergerClassRules::{ContactOnly, Channels}`); the held arm is the class verbatim.
  - _From 26_ the scan draws `MERGER_SAMPLER`'s new choice `Channel` first on `class.merger.mass`:
    `MergerChannel::Contact` or `MergerChannel::EvolvedDonor`, scratch 0.15 / 0.85. The contact
    pair's q takes `ContactMassRatio` (0.06–0.15, median 0.09), its primary at least 0.1 ÷ 0.15
    M☉. An evolved donor's mass is drawn between the turn-off at T and the heaviest mass whose
    death (plan 06's fate) comes after T (`EvolvedPrimaryRank`); its companion by
    `EvolvedMassRatio` on its main sequence and inside the ratio the engine's stability test finds
    unstable (`class_merger::unstable_companion_ratio`, from `rlof::giant_critical_ratio`, `GAP_Q`,
    `CODE_Q`); it fills its lobe on a circular orbit, `SegmentKind::Detached` before T.
  - _The engine decides._ `stellar::binary::class_merger` builds the engine at T and runs its
    `roche_onset` alone (stability, then the common envelope through `envelope_outcome`,
    `coalesced_product` and `Engine::product_member`, extracted from `resolve_common_envelope` and
    `coalesce`, moving nothing); a candidate is kept only if that leaves one star. The scan asks
    `evolved_donor_merges`, the candidate builds the star (`scan::evolved_product`).
    `ContactPair` is now `MergerPair`.
  - _Deviation: the scan builds an engine._ For an evolved donor the scan builds the pair's two
    tracks and an `Engine` at T and runs about 6–12 plan 06 fates for the living-mass bracket; it
    never steps the engine (`run_pair`), so `engine_calls()` stays zero.
  - _Movers under the hold:_ goldens `catalogue_classes/stellar_mergers` and
    `catalogue_classes/neutron_star_mergers`; the version-arm tests of `merger/tests.rs` and
    `nsm/tests.rs`; the galaxy-wide scan's pin in `tests/binary_mergers.rs`.
  - _Acceptance:_ `cargo test -p hyperion-sim catalogue_classes::binary::merger`,
    `stellar::binary::class_merger`; slow, `channels_hold`'s sampler test (with `--ignored`).
- **P11.T8.d's rider, held at 26** (lane `p11-t8cd`, step 3, 2026-10-31; research-leans-13 §2(b)).
  Under `MERGER_CLASS_VERSION` `NsmScanMarks::remnant_mass` is the pair's mass less its own ejecta,
  `ejecta_mass()` (`scan::remnant_mass_under`): GW170817's for two neutron stars (2.74 → 2.69 M☉),
  P11.T9.b's `NsbhOutflow` for a black hole, nothing where the hole swallows its star whole. The
  marks carry the rule and compute the remnant from the same ejecta; the remnant's state takes it;
  `remnant_phase` stays the engine's rule on the total. Under the version's rules it is still the
  total, as T9.b's record has it. _Finding:_ the energy radiated in
  gravitational waves is not taken off; its source was not read, and the values recalled
  (≥ 0.04 M☉c², GWTC-1) are lower bounds. _Movers:_ `catalogue_classes/neutron_star_mergers` (its
  remnant masses). _Acceptance:_ `cargo test -p hyperion-sim catalogue_classes::binary::nsm`.
- **P11.T8.c's missing channel, held at 27** (lane `p11-t8cd`, 2026-11-01; research-leans-16 §1.1;
  at versions 24–26 nothing moves).
  - _The hold._ `MERGER_CHANNELS_VERSION` = 27 (`binary/merger.rs`), `GalaxyRules::merger_channels`
    (`MergerChannelRules::{ContactAndEvolved, WithDynamical}`), read only under the 26 arm's
    channels; the held arm is version 26's draw verbatim (`MergerPick::Channel`,
    `MergerChannel::HELD`). `GalaxyRules::every_27_hold` opens the galaxy's 27 arm; the planetary
    27 holds stay on the thread (`with_every_27_hold`).
  - _From 27_ the channel is one of three, `MergerPick::EngineChannel`, scratch 0.15 contact, 0.50
    evolved donor, 0.35 dynamical main sequence (the rest split as the engine's evolved donors and
    its main-sequence pairs, not fitted). A dynamical main-sequence merger is a low-mass (k = 0)
    donor, the primary, by `DynamicalPrimaryMass` (0.1–0.7 M☉, median 0.6), beside a lighter
    companion by `DynamicalMassRatio` (0.15–1, median 0.73), at the donor's lobe on a circular
    orbit, the companion inside its own; the engine at T (`class_merger::donor_onset_merges`, the
    helpers renamed from `evolved_donor_*`) finds it past 0.695 and merges it in
    `merge_dynamically`, and the entry's star is the engine's. An evolved donor's companion takes
    its kind's mark: `GapMassRatio` (0.05–0.25), `HeliumBurningMassRatio` (0.05–0.33),
    `AgbMassRatio` (median 0.49), the giant branch keeping `EvolvedMassRatio`. The compact-companion
    channel is left out (the engine's "others", 0.29, mostly a star beside a white dwarf).
  - _Measured_ (48,000 engine members, an effective 1,259, 17 times P11.T8.c's 73; 10,000 entries
    a side in the reference's own cells), χ²/dof of log total mass, mass ratio, log primary mass:
    27, 215, 63, 310; the 26 arm, 183, 172, 291 (at an effective 73 it read 14.2, 12.1, 16.0).
    Re-pinned once every 27 hold took P15.T11.b's orphan streams, whose galaxy draws the reference
    (an effective 1,233): 27, 214, 62, 305; the 26 arm, 182, 166, 286.
    The engine holds 13% of its primaries in layers D–E against the class's 1.3%, its giant-branch
    donors are heavier (median 1.69 M☉) than the class's at the turn-off, and its evolved donors
    are 8% gap, 78% giant branch, 14% AGB and no helium burning against the class's 31%, 47%, 0%
    and 22%: a donor fills its lobe where its radius first reaches it, the class's kind follows
    its time in each phase. For P15.T10.b's fit; not chased.
  - _Acceptance:_ `cargo test -p hyperion-sim catalogue_classes::binary::merger`; slow,
    `engine_channels_hold`'s measurement (with `--ignored`).
- **Deviations in P11.T6, as built** (lane `p11-t6`, 2026-11-01; held at 27, so nothing generated
  moves at 24–26). The tags golden gains `binary.ia_mark`, and a new golden,
  `stellar/ia_marks`, pins eight pairs' marks at every attempt.
  - _The hold replaces the bump._ `StellarRules::ia_explosion` (`IaExplosionRules::Pooled` to 26,
    `Marked` from `IA_EXPLOSION_VERSION` = 27), `StellarRules::every_27_hold` and
    `GalaxyRules::every_27_hold` (added here; no galaxy-side hold turns on at 27 yet). The tripwire
    and the tests are in `stellar/rules/ia_hold.rs`.
  - _The table (P15.T9.b's shape)._ In `tables::binary`: `IaYieldTable`, `IA_YIELD`,
    `IA_DELAY_BINS` and `ia_delay_bin`. `IaYieldTable::new([[f64; 2]; IA_DELAY_BINS])` is const,
    each share in [0, 1], with `eta_in(bin, channel)` and `eta(delay, channel)`, the merger
    first. A delay outside `DELAY_EDGES` falls in the end bin on its side. `IaPoolChannel` stays
    the engine's type in `stellar::binary` and is re-exported from `tables::binary`. There is no
    `tables::MANIFEST` row, as Provides § Tables says (the manifest lists only what hyperion-fit
    writes); the header says provisional.
  - _The mark and the carve._ `IaExplosionMark::of(seed, pair_key, attempt)` is word 64n of the
    pair's `binary.ia_mark` stream (`SystemHierarchy::pair_key`); `marked_explosion` is
    `pub(crate)`. `SystemStars::exploded_pair` sits beside `carved_pair`, and the redraw loop keeps
    the first attempt with neither.
    - P09.T35's `keeps_a_recent_type_ia` is `exploded_pair().is_some()`, not `carved_class`.
      `carved_class(timeline, age)` is also the catalogue's test (P11.T8), and the mark needs the
      seed, the key and the attempt, which it does not take.
    - The hierarchy bound's cover holds, since only an engine-run pair pools a candidate.
    - A feature member is not redrawn and may keep a marked candidate (P11.T8.f's and plan 09's).
  - _Plan 09's entry._ `orbit::peters_separation_for` was public already. `type_ia.rs` keeps its
    private `peters_separation`, the separation after the envelope: the two differ in the last bit
    or two for 324,702 of 10⁶ inputs, and sharing would move the entry's pinned separations.
    The test runs the `Engine` on the entry's two white dwarfs from the second dwarf's birth, not
    `evolve`, which starts from zero-age stars. Over 60 entries the merger falls at the drawn delay
    within 1%, and the inspiral within 0.43% of the entry's.
  - _Measured_ (slow; a drawn Kroupa galaxy, every 27 hold, the scratch η):
    - The galaxy's layer D: 333 of 10⁵ redrawn, 0.333%. The band 0.3–4.5% is asserted on this
      sample: records built from parts, each component by its share of the galaxy's systems, at its
      population's reference position. The task's figure is a galaxy-wide rate.
    - Near the Sun (placed records): 280 of 99,904, 0.280%, below the band; printed only.
    - Exploded ÷ pooled: 344 of 1,940, against a sixth.
    - The pool to date is 0.25 times the delay-time distribution's Type Ia for the mergers, and
      0.66 for every candidate, against the observed five to seven (findings). No η of at most 1
      reaches the observed rate, so P15.T9.b's acceptance cannot pass against this pool. P11.T15's
      2–4% needs η near 1 (layer D pools 1.9%).
  - _At the bump._ No golden moves. `sky_binary_light_c`'s fingerprint probe moves, so the bump
    refits `sky_binary_light_c`, `_d` and `_e`. "Generator version" should name P11.T6's redraw of
    about 0.3% of layer D beside T7's.
  - _Acceptance:_ `cargo test -p hyperion-sim binary::ia`, `stellar::rules::ia_hold` and
    `tables::binary`; slow, the two `ia_hold::slow` tests (`just test-slow`).
  - _Only a detonatable candidate explodes (lane `fix-p11-t6-ia-eligible`, 2026-11-01, main's
    lean; still held at 27)._ `IaExplosionMark::explodes` also asks `ia::is_detonatable`
    (ruling 129.1's rule by masses; an accretion by its dwarf's mass at ignition), `IA_YIELD` is 1
    everywhere, and layer D redraws 1.4%. `PINNED` is `[2, 406, 0]` record 4; the old pin is
    `TOO_LIGHT`, kept. _At the bump_ the movers are now the golden `sky/census_near_sun` and
    `sky_binary_light_d`'s probe (refit `_c` to `_e`), not those above (`ia_hold.rs`'s header).
- **Deviations in P11.T8.f, as built** (lane `p11-t8f`, 2026-11-01; at version 24 behind
  `FEATURE_BINARIES_VERSION` = 27; `golden_diff.py` extended only, `rng/tags.golden` gaining
  `member.recycled`).
  - _The hold._ `GalaxyRules::feature_binaries` (`FeatureBinariesRules`), `every_27_hold()`, the
    tripwire `the_feature_binaries_are_held_only_until_the_27_bump`. At 27 the goldens
    `accreting_white_dwarf_golden`, `xray_binary_golden`, `stellar_merger_golden`,
    `neutron_star_merger_golden` and `binary_events_golden` move (the catalogue's give-up).
  - _Hosts._ `catalogue_classes::binary::{BinaryHost, HostPlace, ListedHost, ListedBinary}`. Every
    class's scan marks carry `host()`; `id()` is now a `SystemId` and `component()` an `Option`.
    `candidate_of(galaxy, &scan)` and `{awd,xrb,merger,nsm}_marks_at` draw at either host; the
    catalogue's draws are unchanged.
  - _Counts (lean, 2026-11-01)._ A feature's hosts are its member systems × m̄_f × the class's
    rate in its population, a globular's systems its present mass ÷ its population's mean system
    mass, weighted by its bands. The X-ray binaries use `XrayBinaries::hosts_per_formed_mass`
    (T8.b's sides), and a globular's are `ClusterModel::xray_binaries`, the only class P09.T9.e's
    law covers. The catalogue keeps `catalogue_share`, all but `features_share`, which leaves out
    the halo's discrete share.
  - _Members._ The API is `FeatureLevelList::{binary_entry, binary_entries}` and
    `MemberRecord::{listed_class, recycled, marked_attempt, max_separation}`. A listed or marked
    member's stars and brief come from its own pair.
  - _Multiplicity (lean)._ `members::hard_soft_separation` is G M ÷ σ(r)², the plan's words; that is
    4× Heggie's kT boundary, for the owner. From 27, `carve::redraws` (was `grid_redraws`) redraws
    a feature member's carved pair. A forced multiple left single is not redrawn (T2.b's point).
  - _Fractions._ An open cluster's are `counts::open_cluster_binary_fraction`, MF × the period law
    inside the boundary at r_h; a globular's stay 5% and 1%.
  - _Recycled marks (lean)._ `member.recycled` marks millisecond pulsars and blue stragglers; a
    marked member takes the first of `RedrawAttempt::marked` 8–255 (`SystemStars::generate_at`)
    that bears its mark out (`BLUE_STRAGGLER_SEPARATION` 0.03 au, ours), else is unmarked. The X-ray
    binaries' mark is the list's `XRAY_BINARY` class.
  - _Centre._ `centre::binaries::CentreBinaries` follows the recent classes: primaries formed × m̄_f
    × the nuclear disc's rate (companions counted, ruling 144.4's lean). Its members'
    `CentreMemberRecord` class is the episode's: P09.T37 reads the entry for their stars.
  - _Server._ `check_feature_list_headroom` runs at every version (`ComputeError::UnplayableCentre`),
    some 65 ms a galaxy build.
  - _Not built._ P09.T38 (not on the tip); the neutron-star mergers' χ² (the lists expect under
    one); ruling 140.5's M4 re-check.
  - _For P15.T10.b._ Listed candidates are thinned by their members' ages: the nurseries keep none,
    the young open clusters about half. The lists read the galaxy's share table and samplers
    (`GalaxyRules::binary_tables`), independently of `feature_binaries`.
- **P11.T4's neutron-star accretion, held at 27** (lane `fix-p11-t4-ns-accretion`, 2026-11-01;
  at version 24 no golden moves). From `NS_ACCRETION_VERSION` = 27 (`stellar/binary/ns_accretion.rs`,
  `StellarRules::ns_accretion`; `StellarRules::every_27_hold` is new) a neutron star fed by stable
  transfer keeps `NS_ACCRETION_EFFICIENCY` = 0.1 of it, up to the Eddington rate (lean,
  2026-11-01); the brief's gate refuses the pair-light and reach tables under it. Test helpers:
  `testing::census::slab_census` (10⁷ slab records in 64 parts) and
  `testing::remnant_pair::donor_onto_remnant`. Left: `Accretion::from_accretor` is set but
  `transfer_trial` never reads it, so every loss leaves with the donor's angular momentum.
- **P11.T4's heavy donors and the transfer's angular momentum, held at 27** (lane
  `fix-p11-t4-heavy-donor-cvs`, 2026-11-01; at version 24 no golden moves). The cause is the
  engine's: `transfer_trial` never read `Accretion::from_accretor`, and returned the donor's
  transferred spin to the orbit while `corotate_donor` restored the donor's spin with nothing drawn
  from it, so a heavier donor's orbit widened and it transferred at a nuclear rate. From
  `HEAVY_DONOR_VERSION` = 27 (`stellar/binary/heavy_donor.rs`, `StellarRules::heavy_donor`) the
  marked loss takes the accretor's specific angular momentum, the corotation onto a compact
  accretor is `synchronise`'s (the pair's total kept; onto any other the held book stays, lean,
  2026-11-01), and a main-sequence donor heavier than its compact accretor is held to
  M ÷ `τ_KH` and transfers at it wherever a step at it leaves it overfilling (lean, 2026-11-01: a
  cap alone never binds on the engine's equilibrium radii). Test helper:
  `testing::remnant_pair::thermal_rate`.
- **P11.T4's black-hole low-mass X-ray binaries, diagnosed, not yet fixed** (lane
  `fix-p11-t4-bh-lmxb-masses`, 2026-11-01). Of 10⁷ slab records under every 27 hold, no black-hole
  primary beside a companion born under 1.5 M☉ becomes an X-ray binary: the common envelope merges
  70 of 136 before the collapse, a main-sequence primary over its critical ratio 35, and 17 stay
  detached (`testing::census::tests::the_black_holes_low_mass_companions_end_by_fallback`). The
  envelope is not what holds the median under 5 M☉: with λ raised to 2 or 10 for donors over
  8 M☉ the genuine black-hole LMXBs rise from 14 to 58 or 94, but their median stays at 3.0–3.1
  M☉, since most are plan 06's partial-fallback holes, 0.8 `M_CO` ≈ 2–3.5 M☉. Open: the remnant
  recipe (lean: Fryer et al. 2012's rapid model, held at 27, which decides the type too). Test
  helper: `testing::census::slab_pairs`.
- **P11.T10, as built** (lane `p11-t10`, 2026-11-01; held at 27, nothing moves at 24–26).
  - _The rule._ `BINARY_KICKS_VERSION` = 27 (`stellar/system.rs`, `StellarRules::binary_kicks`,
    `BinaryKicksRules::{Paired, Alone}`). From the first supernova whose next segment is `Disrupted`
    (`disrupting_supernova`), a system shows its primary alone if that pair holds the primary. If
    another pair's leaves only stars 0 and 1, it shows that pair on its drawn orbit, and otherwise
    the primary alone (lean, 2026-11-01). One choke point, `SystemStars::shown_at`, read by
    `summary_at`, `state_at` (its pairs numbered in the shown hierarchy), `brief_at` and the range
    brief's paired route; under the arm the brief's gate checks every pair. The sky census walks
    `SystemStars::hierarchy_at(t)` (crate-private).
  - _Kept as drawn (lean, 2026-11-01)._ `hierarchy()`, `stars()`, `star_count()` and so plan 14's
    context and star positions.
  - _Already built._ `grid_multiplicity` makes `Displaced` single. Low-mode kicks (σ 5 km/s) all
    fall in speed bin 0, so they stay `Retained` with their companions.
  - _Step 1's count._ Under the held arm, every system a supernova has unbound by the epoch shows
    the star it released: 1,899 of 10⁴ prior-sampled massive systems (1,851 by the primary's pair)
    and 628 of 10⁴ layer-E records near the Sun (570). Under the arm none does. This tree lacks
    P11.T4.l; on it, the passed-over disruptions fall under the rule and the slow figures move.
  - _Tests._ Fast: `stellar/rules/binary_kicks_hold.rs` (seven). Slow:
    `stellar::binary::supernova::agreement::binary_kick_*` (nine, 16 slots; the sampler is
    `binary::testing::massive_records`). Three figures miss and are pinned as measured (findings):
    - the stripped share: 0.428 against 0.452;
    - the released companions: 0.20 of `RunawayModel`'s rate;
    - 9 of 5,134 pinned primaries not collapsing at their pin: about 8 M☉ electron-capture
      primaries stripped by a common envelope, whose merger collapses later. An engine fault of
      P11.T4's pin.
  - _Recoil._ 97% of retained remnants kept bound recoil within their kick bin; the fastest is
    115 km/s, against layer E's 3,000 km/s pad.
  - _For the bump to 27._ It moves the goldens `sky/census_near_sun`, `sky/band_face_row` and
    `stellar/briefs`, and the server's `systems_in_range` response, and stales `sky_binary_light_e`
    (refit). It must also restate tests:
    - three compare the range brief with the first attempt's count:
      `stellar::brief::tests::every_route_is_the_full_systems_brief`,
      `marks_hold::every_reader_of_a_constrained_primary_sees_the_kept_attempt` and
      `stellar_briefs::briefs_are_the_full_systems_over_random_systems`;
    - two expect every companion shown:
      `stellar_system::{every_companion_is_its_slots_star_with_the_systems_composition_and_age,
a_held_bare_core_beside_a_main_sequence_star_stays_a_helium_star}`.
- **P11.T5's helium donors, held at 27** (lane `fix-p11-t5-awd-helium`, 2026-11-01;
  research-p15-t10b-rates; at versions 24–26 nothing moves).
  - _The hold._ `AWD_DONORS_VERSION` = 27 (`stellar/binary/awd_donors.rs`),
    `StellarRules::awd_donors` (`AwdDonorRules::{EveryDonor, HydrogenDonors}`), in
    `StellarRules::every_27_hold` and so `GalaxyRules::every_27_hold`. Its one `match` is
    `AwdDonorRules::has_novae`; the held arm is the code verbatim.
  - _From 27_ a white dwarf fed helium (a donor of HeMS, HeHG, HeGB or HeWD, BSE's types 7–10, as
    `AccretingMarks::donor_kind` reads it) has no nova: `classify::nova_recurrence_under` gives it
    an infinite recurrence through the timeline's rules, read by `carved_class` and the census's
    marks, so it is a slow host. No helium-flash law (the brief's lean): the class's novae are
    hydrogen's; V445 Pup's helium nova is left out, far under 1% of the Galaxy's novae.
  - _The catalogue._ Its timelines, built from marks, take the version's rules, so under every 27
    hold its test keeps every donor's novae. The fast side's scan reads the donor's kind, the
    binary's first draw (`AwdProcess::donor_draw`), under the galaxy's rules and refuses one fed
    helium (`has_no_nova`), so the scan keeps exactly the entries at the bump as well.
    _Finding, pinned:_ a slow host fed helium keeps the hydrogen nova clock its scan draws from
    the sampler's recurrence before its kind (17 of 129 slow sample entries under the arm, 5 of
    them erupting in the source horizon). Giving it none needs scan marks without a nova (here) or
    a recurrence drawn after the kind (the refit's).
  - _Measured_ (10⁶ slab records, every 27 hold against every 27 hold but this one): 182 fast
    hosts, 8 fed helium (4.4%), which made 59.2% of their novae; under the arm 174, and the novae a
    year a fast host fall from 1.53 × 10⁻⁴ to 6.52 × 10⁻⁵.
  - _Movers_ (the arm forced on at 24): the golden `catalogue_classes/accreting_white_dwarfs`,
    `awd::tests::the_hosts_layers_against_the_share_rows` and, slow,
    `tables_hold::the_accreting_white_dwarf_samplers_against_the_engine`'s pinned misses (the fast
    hosts fed helium leave the class); the hold's own version-arm tests. The bump re-blesses them.
  - _Acceptance:_ `cargo test -p hyperion-sim awd_donors` (the hold's tests and
    `stellar::binary::awd_donors`'); slow, `the_helium_fed_hosts_leave_the_fast_class_in_a_census`.
- **P11.T12, as built** (lane `p11-t12`, 2026-11-01; tests only, no golden, no fault found). The
  suite is `tests/binaries_statistical.rs` (feature `testing`, every 27 hold through
  `Galaxy::from_params_at_version`, eight slots in `.config/nextest.toml`), seven slow tests:
  - model only: `multiplicity_by_primary_mass_follows_the_model_and_the_surveys`,
    `sun_like_companion_counts_follow_the_model_and_raghavan`,
    `first_companions_periods_and_mass_ratios_pass_kolmogorov_smirnov`,
    `all_stars_below_half_a_solar_mass_match_the_census`;
  - the engine's, to re-run by name after the BH LMXB and binary-rows fixes:
    `old_populations_hold_blue_stragglers_and_hot_subdwarfs`,
    `recycled_fields_and_the_double_neutron_star_merger_rate`,
    `an_old_open_cluster_s_hertzsprung_russell_table` (its table goes where `HYPERION_HR_DUMP`
    names).
  - _Leans (2026-11-01):_ seven mass bins, one per anchor as ruling 74 left them, not the plan's
    six; the model's χ² reads placement class `Alive` only, since the stripped mark selects which
    remnants plan 08 retains; the surveys are compared on living `Alive` primaries, without the
    displaced runaways (73–81% of the grid's living primaries above 9 M☉) and the features' cluster
    stars; plan 06's 0.3–3% window is asserted on primaries, like for like; the recycling and
    double-neutron-star yields draw every layer-D/E record `Free`.
  - _Sources:_ the blue-straggler, hot-subdwarf and recycled-field windows are recalled. The pod
    reads no web, so they go unchecked against their papers, and a miss of any of them is a
    finding, not a failure.
  - _The halo's window, like for like_ (research's ruling of 2026-11-02). Preston and Sneden's
    about 4 blue stragglers per horizontal-branch star is the local halo's; at |Z| ≈ 5 kpc, where
    the halo's records are sought, the inner halo gives 1.5–2.0 per blue horizontal-branch star,
    both classes A-type stars at T_eff ≥ 7,650 K (Santucci et al. 2015, ApJ 801, 116).
    `old_populations_hold_blue_stragglers_and_hot_subdwarfs` counts the halo's so (`BlueCount`),
    against 0.6–5.5; the bulge keeps all its stragglers per horizontal-branch star. Measured
    (2026-11-02, each straggler matched to its pair by node): the halo's A-type stragglers are
    0.169 per blue horizontal-branch star, a finding (all of them per horizontal-branch star
    0.563); the bulge's 0.405, inside its 0.10–1.11; the thick disc's 0.496.
- **P11.T5's and P11.T8.b's X-ray binaries, held at 27** (lane `fix-p11-t5-awd-helium`'s pod,
  brief `fix-p11-t8b-xrb-carving`, 2026-11-01; research-p15-t10b-rates; at 24–26 nothing moves).
  - _The hold._ `XRB_CLASS_VERSION` = 27 (`stellar/binary/xrb_class.rs`),
    `StellarRules::xrb_class` (`XrbClassRules::{Held, Carved}`, one `match` in `carves`), read
    through each timeline's rules by `classify`'s three rules and through the galaxy's by the X-ray
    binaries' scan.
  - _From 27_ (each recalled, provisional): Roche-lobe overflow onto a compact star is an X-ray
    binary only at `XRB_MIN_TRANSFER_RATE` = 10⁻¹² M☉ yr⁻¹ or more (about 10³⁴ erg s⁻¹
    time-averaged; King and Wijnands 2006; research-leans-30 §4, over 10⁻¹³ as first built); a main-sequence B star without a fossil field that gained
    `SPUN_UP_GAINED_SHARE` = 0.1 of its mass in stable transfer is a Be star (Packet 1981); a
    wind-fed black hole beside a massive star needs it to fill `WIND_DISC_ROCHE_FILLING` = 0.9 of
    its lobe (Hirai and Mandel 2021). Wind-fed neutron stars keep no disc rule (deviation: their
    field takes a wind). The scan refuses a candidate fed under the floor, so it keeps exactly the
    entries at the bump.
  - _Kinds_ (`fix-p11-t8b-new-kinds`, 2026-11-02). `XrbHostKind` holds the nine kinds the census
    counts, the held six (`LOW_MASS_HELD`, `HIGH_MASS_HELD`) then `Ultracompact`, `Symbiotic` and
    `BlackHoleHighMass`, and `XrayMarks::member_kind` returns one (`XrbMemberKind` is gone).
    Before the fix the row counted the three, s₃ = 0.388 of the galaxy's hosts at 27 in
    `binary_xrb`'s censuses, and the catalogue drew their hosts as the six, over-weighted by
    1 ÷ (1 − s₃) = 1.63. From 27 under the fitted tables (`BinaryTableRules::xrb_sampler` keyed on
    `XrbClassRules`) the class draws from `XRB_SAMPLER_27`: `XRB_SAMPLER_26`'s marks, each kind
    weighted by its galaxy share in those censuses (`XRB_LOW_MASS_KINDS_27`,
    `XRB_HIGH_MASS_KINDS_27`; black holes 0.0017 of the high-mass hosts). Below 27 the tables
    weigh the six alone and nothing moves; the fit at 26 keeps `XrbMark::HELD`'s twenty marks.
    From P15.T10.b's refit at 27 (plan 15's "T10.b's refit at 27"), `xrb_sampler` takes no
    carving rule: the fitted tables draw from `XRB_SAMPLER_27`, its marks and kinds fitted at 27.
  - _Marks_ (`XRB_SAMPLER`'s ten new ones, `@provisional`, for the refit at 27). Ultracompact: a
    period of 10^(1.5 ± 0.16) min on 10–80, a helium white dwarf filling its lobe on Eggleton's
    cold mass–radius relation (0.057 M☉ at 11.4 min), fed by gravitational radiation (ζ the
    relation's own slope, −0.275 at 0.057 M☉, after van Haaften et al. 2012; 10⁻¹² M☉ yr⁻¹ near
    60 min, so the floor takes about 4% of the draws), a transient below the irradiated line
    taking a recurrence of 10^(1.0 ± 0.4) yr, its progenitor 10^(0.15 ± 0.08) M☉ unheld by the
    turn-off. Symbiotic: detached, 10^(3.0 ± 0.25) d on 150–5,000, a 1–3 M☉ giant at 0.45 ± 0.12
    of its lobe; the scan refuses it under `SYMBIOTIC_XRB_MIN_LUMINOSITY`
    (`classify::wind_fed_luminosity`). Black-hole high-mass: the supergiant shape with Cyg X-1's
    black hole, period and donor, and the supergiants' recoil.
  - _Deviations._ The symbiotic giant is not on its own track: a first-giant-branch state at the
    accreting white dwarfs' 3,600 K and 0.35 M☉ core, its radius held under the red giant tip's
    129 R☉, its luminosity by Stefan–Boltzmann and its Reimers wind (η = 0.5) feeding the neutron
    star. Black-hole high-mass hosts are always in Roche-lobe overflow at 10^(−8.5 ± 0.4) M☉ yr⁻¹,
    with no filling mark and no wind-fed case, and their donors lie on 20–60 M☉, not the brief's
    20–40, to hold Cyg X-1's 40.6 (Miller-Jones et al. 2021). From 27 the held six are re-weighted
    from the 27 censuses too. The catalogue's ultracompacts are neutron stars beside helium white
    dwarfs and its symbiotic hosts neutron stars beside first-giant-branch giants; the census's
    hold black holes, helium stars and carbon–oxygen white dwarfs too (ultracompact, median 65
    min against the marks' 32), and black holes (88%), core-helium-burning giants of a median
    5.4 M☉ and periods of a median 7.3 × 10⁴ d (symbiotic): findings for a ruling. The three have
    no events (P11.T9's); the wire takes them as `Persistent`/`Transient`, `Symbiotic` and
    `Supergiant` (`convert/stellar.rs`), no new member. New API: `XrbHostKind::LOW_MASS_HELD`
    and `HIGH_MASS_HELD`, `XrbMark::HELD`, `XrbScanMarks::{class, is_transient}`,
    `XrayBinaries::of_table` (crate), `classify::wind_fed_luminosity` (crate).
  - _Findings_ (2026-11-02). At 27 the census's black-hole transients fall from the fit's 0.663 to
    0.0196, about 190 hosts against P11.T8.b's 1,300 ± 400 (P11.T4's NS accretion grows none from
    neutron stars), and the high-mass side rises from 0.0032 to 0.0078. Against the census, the
    scratch marks miss widely, chi-square per degree of freedom 78 (ultracompact periods), 29
    (rates), 86 (accretor masses), 22 (symbiotic periods) and 29 (symbiotic accretor masses), all
    inside the shared test's scratch tolerance; the refit fits them. The ultracompacts' Eddington
    rate takes hydrogen's 0.7 (it never binds).
  - _Movers at 27_: `xrb_class_hold::the_scan_refuses_a_host_fed_under_the_floor_under_the_arm`
    now scans version 27's table under both arms. New tests: `xrb::kinds_tests` and the slow
    `xrb_class_hold::the_catalogue_draws_the_census_s_kinds`. At 24–26 `golden_diff.py` reports
    "No golden files changed".
  - _Symbiotic X-ray binaries bounded_ (research's ruling of 2026-11-02, `fix-p11-syxb-bounds`).
    From 27 the wind-fed giant arm of `classify` makes a symbiotic X-ray binary only of a neutron
    star, never a black hole (none is known; Deng and Li 2024, ApJ 977, 95, predict at most one
    in six), beside a K–M giant at `SYMBIOTIC_XRB_MAX_TEFF` = 5,000 K or cooler, under 8 M☉,
    inside `SYMBIOTIC_XRB_MAX_FILLING` = 0.8 of its lobe (`fills_lobe_share`, the wind disc's test
    generalised), on an orbit of `SYMBIOTIC_XRB_MAX_PERIOD` = 10⁴ d or less. The floor stays at
    10³² erg s⁻¹, its source corrected to Yungelson, Kuranov and Postnov 2019 (MNRAS 485, 851).
    The sampler's periods widen to 150–5,000 d (IGR J16194−2810's 192.7 d to 4U 1700+24's
    4,391 d, Hinkle et al. 2019) and its giants' filling to 0.15–0.75, inside the bound.
    _Finding_ (measured after the chain's items 1–4): the 10⁶-record censuses keep one symbiotic
    X-ray binary of the slab's five and one of the young disc's thirty, and `binary_xrb`'s four,
    0.0010 of the galaxy's hosts, about 10 in the Galaxy, against the models' 240 (Yungelson et
    al. 2019) or 100–1,000 (Lü et al. 2012); research foresaw about a dozen and 15.
  - _A helium disc's line_ (research's ruling of 2026-11-02). From 27 a low-mass X-ray binary fed
    by a white dwarf, of helium or of carbon and oxygen, splits on its irradiated helium disc's
    line, `helium_disc_line` = 2.4 × 10⁻¹² (P ÷ 1 min)^1.67 M☉ yr⁻¹ (Lasota, Dubus and Kruk 2008,
    equation 6 in its period form, equation 12), some 22–24 times the hydrogen disc's beside a 1.4
    M☉ neutron star and taken as a lower bound for a carbon–oxygen disc
    (`classify::low_mass_xrb_line`). _Deviation_ (the science check of 2026-11-02): a helium star
    keeps the hydrogen line, since the period form builds in an ultracompact disc and would stand
    50–80 times the hydrogen line at a helium star's periods of hours to days. A cold ultracompact
    host turns transient from about 20 minutes, where the hydrogen line turned it at about 32.
    The catalogue's scan reads the line its class's test reads, the version's; under every 27
    hold the catalogue's ultracompact transients, and their recurrences, still follow the
    hydrogen line until the bump (movers then, `kinds_tests` checks both arms).
  - _The black-hole transients pinned_ (research's ruling of 2026-11-02, plan 11's design note
    11: counts are observed). `XRB_LOW_MASS_KINDS_27` takes the census's shares at 27 after the
    symbiotic bounds and the helium line (s₃ = 0.381), but the black-hole transients' at
    `BLACK_HOLE_TRANSIENT_SHARE` = 0.13, the 1,300 of the row's 10⁴ (Corral-Santana et al. 2016:
    1,280 ± 120, a lower limit), the other kinds keeping the census's ratios in the rest. The
    census's 0.0196, about 190, is a finding: likely the common envelopes that survive at
    `α_CE λ` = 0.5 (Podsiadlowski et al. 2003), which is not touched, nor are the kicks.
  - _Ultracompact hosts under the refit_ (P15.T10.b's refit at 27, 2026-11-03; a finding). The
    refit draws the engine's ultracompact periods, median 65 minutes (q10 41, q90 77). The scan
    takes its donor's mass from the cold white dwarfs' relation at the drawn period (0.0063 M☉ at
    65 minutes, against the engine's semi-degenerate 0.012). Above about an hour that donor's
    gravitational-wave rate falls under the 10⁻¹² M☉ yr⁻¹ floor (1.7 × 10⁻¹² at 55 minutes, 6.6 ×
    10⁻¹³ at 65, beside 1.4 M☉). The scan and the test refuse 63 of 93 ultracompact candidates,
    against P11.T8's bound of one in ten, and the kinds tests' cells keep 50 entries against the
    88.8 their weight gives. Pinned in `xrb::kinds_tests` and `feature::tests`. A remedy is
    P11.T8.b's to choose: draw the donor's mass from a mark conditional on the period, as the
    engine's members give it, or keep the cold relation and refit the period to it.
  - _An engine pin behind the engine_ (P15.T10.b's refit at 27, 2026-11-03; a finding for
    P11.T4). Under the slow profile's debug assertions, `evolve.rs`'s pin assertion fires: "the
    primary's pin at 4,237,647 yr lies behind the engine at 8,397,062 yr", detached, the primary
    a black hole at Z 0.0063. It fires on system `0x81c9b51fc0000001` in layer E's cell (−55,
    212, −4), a thick-disc primary of 75.6 M☉ at 11.45 Gyr, in the census galaxy at 27 (every 27
    hold with the scratch binary tables, seed `0x0b17_15a0_0000_0001`). That record is the
    7,448th of `class_census_in` over the solar circle's slab, part 19 of 64. Both of
    `tables_hold`'s K–S tests stop on it. Their verdicts were taken with
    `CARGO_PROFILE_SLOW_TEST_DEBUG_ASSERTIONS=false`; release builds, the fits', run through it.
  - _The pin's clock, fixed_ (lane `fix-p11-pin-clock`, 2026-11-03; folded at 27 with P11.T10's
    `collapses`, its switch gone).
    - Cause: the pair is about 1,800 au wide (75.6 and 23.0 M☉, e = 0.55). The collapses fix
      runs it for its primary's collapse. The primary is stripped by its mark, and its pin falls
      at 4,237,646.62 yr.
    - Near the pin the rates limit the detached step below its floor, max(10⁻⁹ age, 10⁻³ yr).
      The floored step, 0.0042 yr, passed the pin 0.0029 yr ahead.
    - Nothing acts on a pin passed: the primary died on its own track with no supernova, and the
      assertion fired at the next phase, at 8.4 Myr.
    - Fix: a step held at its floor stops at a pin inside it (`detached.rs`'s `step_limit`).
    - Test: `collapses_hold::a_floored_step_stops_at_the_pin`. It builds the system as the census
      does and finds the primary's supernova at the pin. On round 11's head the system draws 69.0
      and 21.0 M☉ at Z 0.024, no step near its pin is floored, and the test passes without the
      fix: it needs a re-pin there.
    - A floored step could pass a non-pinned star's death in the same way (`Stop::Death`, which
      has no backstop). None was found; not changed.
  - _Deviation._ A timeline from marks has no history, so a Be star spun up by transfer is one in
    the engine's timeline alone; `classify`'s marks round trip skips such pairs.
  - _A Be star feeds a neutron star alone_ (main's ruling of 2026-11-01: the black holes' 0.145 of
    the young disc's high-mass hosts a wrong state). 62 of the 64 were beside Be stars, most spun
    up by transfer, and no wind-fed black hole filled 0.9 of its lobe (0.03–0.3). From 27 a Be star
    beside a black hole makes no X-ray binary (Zhang, Li and Wang 2004; MWC 656's 10³¹ erg s⁻¹):
    black holes 2 of 379, 0.005. Be/X stay 0.989 of the neutron stars' against 0.65, pinned: the
    census counts quiescent Be/X too, which the catalogued share under-sees (the share's
    denominator; the Be/X phase outlasts the supergiant one 10–100 times, recalled). Its movers at
    the bump add `carve::tests::a_carved_first_attempt_is_redrawn` and
    `bound::tests::the_carved_record_lists_the_attempt_it_keeps`, whose pinned carved record is no
    X-ray binary under the arm.
  - _Measured_ (10⁶ slab and 10⁶ young thin disc records, every 27 hold with P11.T4's NS
    accretion, heavy donors and pinned white dwarfs, and from 2026-11-02 the symbiotic bounds and
    the helium disc's line): slab members 567 → 180, its ultracompacts 456 → 76, all under 80 min
    (at 10⁻¹³ they were 456, fed 1.6 × 10⁻¹³ to 3 × 10⁻¹¹ M☉ yr⁻¹, 38–119 min); research-leans-30
    expected 75 and 181 (a finding). The floor takes three substellar-donor transients of the slab
    and two main-sequence-donor ones of the young disc (findings), and ten young-disc
    ultracompacts, helium stars of 0.8–4.4 M☉ feeding neutron stars and black holes 81 min to 3.1
    d out, are longer (a finding). Young disc 209 → 473, Be/X 19 → 373, supergiant neutron stars
    11 → 4, black holes 56 → 2 (64 before the Be stars' rule), symbiotic 30 → 1.
    `ns_accretion_hold`'s census: members 1,159 → 378; `heavy_donor_hold`'s 4,103. Before P11.T4's
    fixes the slab's ultracompacts were 145 → 14.
  - _Movers_ (the arm forced on at 24): the golden `sky/census_near_sun`, the slow
    `tables_hold::the_x_ray_binary_sampler_against_the_engine`'s and
    `channels_hold::the_channel_sampler_against_the_engine_under_every_26_hold`'s pins, and the
    hold's own version-arm tests. Under every 27 hold `engine_channels_hold`'s pins are re-measured
    (the grid redraws other systems).
  - _Acceptance:_ `cargo test -p hyperion-sim xrb_class_hold` and `every_x_ray_binary_member`;
    slow, `no_census_member_is_fed_under_the_floor_and_every_member_has_a_kind`.
- **P11.T10's fix: every collapse acts on the orbits it unbinds, held at 27** (lane
  `fix-p11-t10-released`, 2026-11-01; nothing moves at 24–26).
  - _The hold._ `COLLAPSES_VERSION` = 27 (`stellar/binary/collapses.rs`), `StellarRules::collapses`
    (`CollapseRules::{Gated, Applied}`), read by `run_pair`'s pre-test and `system::outer_releases`;
    the brief's gate adds `CollapseRules::fitted_tables_hold`. Tests: `rules/collapses_hold.rs`.
  - _The gate._ A pair the pre-test passes over runs through the engine if a star of it dies
    suddenly by its age (`evolve::first_sudden_death`, the pin's age for a pinned primary); a white
    dwarf's birth runs none. Lean (2026-11-01): its pre-collapse orbit is the engine's,
    wind-widened, so it depends on the age asked (P11.T4.l's closed form, not on this tree, keeps
    the drawn one); the build-age suite passes under the arm.
  - _The outer orbits._ `OuterRelease` (`SystemStars::releases`): each run pair's supernova acts
    on its parent's orbit by A1, the pair a point mass, and up while bound; the primary's member of
    an unbound orbit goes on as a point mass at its velocity, which may unbind the orbit above.
    `shown_at` shows the largest drawn part on the primary's chain that is all held: new
    `Shown::Part { node, stars }`, `SystemHierarchy::part`, `NodeIndex::in_part`. Leans
    (2026-11-01): Jeans-mode widening of the drawn state; a bound outer orbit keeps its drawn
    elements; a star still bound beyond a gap in the shown bodies is left out (0.002 per massive
    system); a star in no run pair collapses without touching its orbit.
  - _The closure._ The agreement test counts every star a supernova releases and the system hides
    (pair, outer orbit, left behind by the primary's pair): 0.875 of `RunawayModel`'s rate, inside
    the plan's 25%, so W stays.
  - _Not on this tree._ P11.T4.l and `fix-p11-t4-pin-white-dwarfs`: `PIN_MISSES` is 63, 55 of them
    white dwarfs at their pin, now counted.
  - _For the bump to 27._ Movers (the arm forced on at 24): the golden `stellar/binary_timelines`;
    `light::tests::a_passed_over_pairs_collapse_keeps_its_drawn_orbit_at_version_21` (to restate);
    `binary_kicks_hold::a_quadruple_whose_outer_pair_is_unbound_shows_its_inner_pair` (its primary's
    pair now records its collapse); the hold's own tests. The bump refits the pair-light and reach
    tables, and adds a golden of the releases under both arms (`collapses_hold`'s pinned systems:
    each release's node, age and velocities, and the shown hierarchy): no golden reads them yet.
- **P11.T4's pinned white dwarfs, held at 27** (lane `fix-p11-t4-pin-white-dwarfs`, 2026-11-01;
  research-leans-26's item 2; at versions 24–26 nothing moves).
  - _The hold._ `PINNED_WHITE_DWARFS_VERSION` = 27 (`stellar/binary/pinned_white_dwarfs.rs`),
    `StellarRules::pinned_white_dwarfs` (`PinnedWhiteDwarfRules::{Born, Frozen}`, one `match`,
    `holds`). From 27 a pinned primary whose pin is pending (`Engine::pin_pending`) is never a white
    dwarf: `stripped_member_at`'s white-dwarf arm holds it `Frozen` as the `Ended` arm does, from
    `Remains::WhiteDwarf`'s new `core` and `core_radius`, and the pin collapses it from that mass.
  - _Lean (2026-11-01)._ A bare TPAGB or post-AGB core is held at its white dwarf's L and R at
    formation (HPT §6.3's µ = 0 limit, `Track::bare_agb_core`): their closed forms gave 1,158 and
    476 R☉ at M = Mc.
  - _Lean (2026-11-01)._ A merger's product that no star of its kind can hold (`new_star`'s
    fallback to its core's white dwarf) is held by `Engine::held_product`: the kind's phase at the
    core's mass, with that white dwarf's L and R. Like the held arm's dwarf, it drops the envelope.
  - _Lean (2026-11-01)._ A held core at or above M_Ch, where HPT eq. 91 has no white dwarf (the
    12 km floor), shows the helium ZAMS star of its mass (HPT eqs. 77–78, `sse::bare_core_light`).
  - _Measured_ (layer E's 10⁴ under every 27 hold, on P11.T10's fix): of 5,421 pinned primaries
    63 miss without the arm (55 white dwarfs at their pin, 8 later collapses; 59 systems), none
    with it. `PIN_MISSES` is 0 (was 63).
  - _For the bump to 27._ It moves the goldens `stellar/binary_timelines` (pairs 0252, 0438, 0902)
    and `sky/census_near_sun` (layers D and E without photometry, 916 → 914 and 571 → 560). Under
    every 27 hold it re-pins `engine_channels_hold`'s χ², `heavy_donor_hold`'s census (accreting
    white dwarfs 4,116 → 4,106: pinned primaries now neutron stars) and `ns_accretion_hold`'s (its
    neutron stars 1,132 → 1,143; members 1,159, the pin's 1,154 already stale on P11.T10's fix).
- **P11.T12's fix: a wide pair's main-sequence star takes its partner's wind, held at 27** (lanes
  `fix-wide-wind-accretion` and `fix-wide-wind-accretion-2`, 2026-11-02; research-leans-29 §2 and
  research-leans-30 §2; nothing moves at 24–26).
  - _The hold._ `WIND_ACCRETION_VERSION` = 27 (`stellar/binary/wind_accretion.rs`),
    `StellarRules::wind_accretion` (`WindAccretionRules::{OwnTracks, WindRocheLobe}`, and a
    test-only `BondiHoyle`), read at `wind_accretion::onset` by `can_interact`,
    `can_interact_with_tracks` and `run_pair`'s pass-over; the brief's gate adds `fitted_tables_hold`.
  - _From 27._ A pair the lobe and decay tests pass over is walked over its partner's own track
    (two midpoint steps between mass knots): its main-sequence star takes BSE eq. 6's share, or,
    beside an AGB partner, the larger WRLOF share (Abate et al. 2013, at most 0.5; recalled). From
    10⁻⁴ M☉ the pair is wind-fed: the accretor carried and rejuvenated, then a track of its mass.
  - _Leans (2026-11-01/02)._ One accretor, on its main sequence only; the drawn orbit shown; the
    grown accretor's lobe not tested; WRLOF held at its peak past R_d ÷ R_L ≈ 1.62 and read at the
    semi-major axis; no pair fed whose lobe and decay tests send it to the engine, or a star of
    which dies suddenly, by the universe's age (`evolve::runs_or_collapses_by`).
  - _Movers_ (the arm forced on at 24): the goldens `sky/census_near_sun`, `sky/band_face_row`,
    `stellar/binary_timelines` and `stellar/summaries`; the fitted `sky_binary_light_c` and `_d`;
    `cell::tests::the_star_bound_holds_for_some_realised_systems` (until those refit),
    `light::tests::detached_generated_pairs_are_passed_over`, and, to restate on a pair still
    passed over, `a_wide_pair_is_still_passed_over`, `the_pre_test_reads_the_periastron` and
    `classify::tests::a_wide_white_dwarf_beside_a_giant_is_symbiotic`; the hold's own tests.
  - _For the bump to 27._ Delete `OwnTracks`, the field, `onset`'s and the gate's reads and the
    tripwire; keep `BondiHoyle` only for the engine comparison. Refit the pair-light and reach
    tables, and give `pair_light_bound`'s `Detached` the wind's reach.
  - _Acceptance:_ the lib tests `wind_accretion` and `whatever_age_it_is_run_to`; slow,
    `old_populations_hold_blue_stragglers_and_hot_subdwarfs` (the halo still short of its window:
    a finding).
- **P11.T4's dwarf limit, held at 27** (lane `fix-swollen-he-wd-and-merger-dwarf`, 2026-11-02;
  nothing moves at 24–26). From `DWARF_LIMIT_VERSION` = 27 (`stellar/binary/dwarf_limit.rs`,
  `StellarRules::dwarf_limit`) no engine white dwarf passes the Chandrasekhar mass:
  `Engine::finish_merger` collapses a merged dwarf at it as an accreting one, and a dwarf fed helium
  past the edge-lit mark, or by a wind in a detached phase (`detached::Stop::Chandrasekhar`),
  collapses there too. `Engine::new_star`'s unplaced product is oxygen–neon
  where its carbon–oxygen core's `sse::pulsing_agb_helium_core` is 1.6 M☉ or more or it merged
  from one (lean, 2026-11-02), and a helium core at or above the Chandrasekhar mass is its naked
  helium star, not a collapse (lean, 2026-11-02). The brief's gate refuses the fitted tables
  under it. Test helper: `binary::testing::shows_a_dwarf_above_the_limit`.
- **P11.T10's kicks at version 25** (lane `fix-p11-t10-kicks-25`, 2026-11-02; held at 27, nothing
  moves at 25–26).
  - _Cause._ P11.T4.o's halved transfer steps (F17) let a case BB helium giant swell step by step
    far past its lobe, and `HEAVY_DONOR_VERSION`'s arm drew its corotation from the orbit at its
    own radius: the orbit drained to nothing and the pair merged, or the spin came back and widened
    it past the supernova (39 double neutron stars, against 175 under 25's rules).
  - _Fix, the 27 arm only._ The donor's corotation reads BSE's `radx`, its radius held to its
    lobe (`star::moment_of_inertia_within`, `Engine::synchronise_donor`). Test:
    `heavy_donor_hold::a_case_bb_helium_star_beside_a_neutron_star_leaves_a_double_neutron_star`,
    on `testing::remnant_pair::helium_star_beside_remnant`.
  - _Re-pinned._ `binary_kick_the_stripped_share_is_stripped_share` at 0.05 (0.496 against 0.452):
    P11.T4.n's pinned main-sequence end and P11.T4.l's passed-over collapses strip more, as they
    should (the fix takes 0.001 off it).
  - _The fix's movers, every 27 hold's only._ `census_of_the_heavy_donors` (4,120 → 4,546 accreting
    white dwarfs), `census_of_the_neutron_star_accretion` (411 → 1,854 X-ray binaries, the neutron
    stars' with a main-sequence or substellar donor; 1 of the 13 black holes not fed by a dwarf born
    a neutron star, against the brief's 5%, a finding), the engine channels' chi-squares and
    `the_pinned_neutron_star_keeps_a_tenth_under_the_arm`'s every-27-hold row, re-pinned.
- **P11.T4's heavy-donor wind, under `HEAVY_DONOR_VERSION` = 27** (lane
  `fix-p11-t4-heavy-donor-wind`, 2026-11-04; no new hold, nothing moves at 26; folded at 27 with
  the heavy-donor hold, `HeavyDonorRules` gone). `Engine::accretion` now takes the donor's mass: a
  white dwarf fed hydrogen at `GIANT_RATE` or more by a donor `heavy_donor::thermal_rate` holds
  keeps max(`critical_rate`, `GIANT_RATE`) ÷ rate and blows the rest off from itself
  (`Engine::optically_thick_wind`), with no swell; every other accretion keeps BSE's swell.
  `heavy_donor_hold::while_heavier` stops at a merger, at an accretor no longer a white dwarf, and
  at q ≤ `REVERSED_BELOW` = 1.02 (lean, 2026-11-04: the pinned pair falls inside its lobe at
  q = 1.012). Open: the paper's cataclysmic variable
  (donor τ ≈ 0.75) falls inside its lobe at q = 1.36 after 10 kyr and transfers on its nuclear
  timescale while the heavier for 2.3 Gyr; its restated tests read it after the reversal.
- **P11.T4's neutron-star accretion census re-pinned at 27** (lane `fix-p11-ns-accretion-census`,
  2026-11-05; test only; lean, 2026-11-05: a real effect). The census is 413 → 1,816: the `radx` fix
  above is +1,350 in landing order (its lane's 1,854 was lost). Causes: on `CENSUS_FIGURES`.
- **P11.T4's swollen helium dwarf, held at 29** (lane `p11-wd-union`, first built at 27 by
  `fix-swollen-he-wd-and-merger-dwarf` on 2026-11-02; rebased onto land/next on 2026-11-05 and held
  at 29 as train 28 froze; nothing moves at 24–28). From `SWOLLEN_DWARF_VERSION` = 29
  (`stellar/binary/swollen_dwarf.rs`, `StellarRules::swollen_dwarf`) a helium dwarf above
  `Mc,BGB`(`M_HeF`) fed hydrogen swells onto the first giant branch of a 0.7 `M_HeF` star where its
  core is the dwarf's (`Engine::degenerate_giant`, `sse::degenerate_giant_mass`; lean, 2026-11-02),
  so a strip leaves a helium dwarf. It does not swell while its donor is held to
  `heavy_donor::thermal_rate`, which stops once it is a giant, so it would be stripped back and
  swell again to the segment cap (lean, 2026-11-02). The brief's gate refuses the fitted tables
  under it.
- **P11.T4's dwarf limit made whole, held at 29** (lane `p11-wd-union`; rebased onto land/next on
  2026-11-05, nothing moves at 24–28). From `DWARF_LIMIT_VERSION` = 29 (`DwarfLimitRules::Whole`;
  the held arm is v27's code): a pinned primary whose pin is pending is left to its pin
  (`Engine::pin_pending`, now one predicate with the member's index), its unplaced product typed by
  the held arm and held by `held_product` (research-leans-34 §1(b)); a helium-giant product is
  typed by its mass (HPT §6.1); a helium core of 0.5 M☉ or more is its helium star (HPT §6); only
  CO and ONe dwarfs stop at M_Ch in a detached phase.
  - From fix-p11-wd-iron-core (same hold): an unplaced TPAGB product of no dwarf with a CO core of
    1.438 M☉ or more (`Mc,BAGB` ≥ 2.25 M☉, HPT §6) is `Unplaced::IronCore`, collapsed at once by
    plan 06's iron-core fate (`sse::iron_core_fate`, `Engine::iron_core_collapse`) with the
    ordinary kick and no Ia; the held arm's ONe AIC stays. Merger callers pass
    `common_envelope::Product`. The census counts the unplaced products by kind.
  - From fix-p11-swollen-dwarf-kind (under `SWOLLEN_DWARF_VERSION` 29): a CO or ONe dwarf's swell
    records its kind (`Engine::swollen_cores`, `CoreSource::CarbonOxygenDwarf` added), and every
    exit of the giant takes it: its strip, a merger it survives as itself, an unplaced product made
    from it, and its own death (`SwollenDeath`). Pinned pair 0080's ONe dwarf no longer strips back
    to CO.
  - From fix-p11-placed-product-kind (dwarf limit at 29): a placed merger product of a CO or ONe
    dwarf parent keeps the dwarf's kind (`DwarfLimitRules::placed`, `CoreSource::with`; ONe if
    either parent's core is); `swollen_cores` is now `Engine::dwarf_cores`, and
    `common_envelope::Product::Member` carries the `CoreSource`. A kept CO core whose track would
    collapse disrupts at the track's death and leaves nothing (research-leans-35 §7).
  - A giant's own ONe-typing track counts for a product's core only where no dwarf's core is
    recorded for it: as first built, a swollen CO dwarf placed on an ONe-typing track (a 0.774 M☉
    core on a 6.54 M☉ track, pinned pair 0417) came back ONe through a merger. No placed product
    changes kind in the census now (4 in layer D at 25, 109 at 27 before the fix).
  - From fix-p11-helium-product-core (dwarf limit at 29): an unplaced helium giant of no dwarf
    with a CO core of 1.438 M☉ or more is `Unplaced::IronCore` (now with `helium_core`). A kept core
    stops at its limit (`detached::Stop::CoreLimit`, `Engine::core_limit_age`,
    `Track::carbon_oxygen_core_at`): ONe at `OXYGEN_NEON_CAPTURE_MASS` under MandelMuller2020,
    M_Ch under Hurley2000, CO at M_Ch.
- From fix-p11-kept-core-endings (2026-11-03; rebased onto v27 2026-11-05), held at
  `CORE_ENDINGS_VERSION` 29 (`stellar/binary/core_endings.rs`, `StellarRules::core_endings`):
  - A kept core ends as its track does: the track's iron collapse, the kept kind setting only what
    is left. `SwollenDeath::of` takes the core's mass; a CO core below M_Ch at an electron capture
    is left as its dwarf. No core limit for CO cores.
  - Under MandelMuller2020 every ONe core collapses at `OXYGEN_NEON_CAPTURE_MASS`
    (`CoreEndingRules::collapse_mass`): fed (wind, RLOF), merged and stripped ONe dwarfs, helium
    stars (`helium_star_end`, `remains_at`) and the window's pulses (`Builder::pulses_cap`).
  - The window keeps its early-AGB cap (lean): single stars at Z = 5 × 10⁻⁴–0.02 are unchanged;
    a companion-stripped 7.7 M☉ star now collapses at 1.37 M☉, not 1.378.
  - Mid-engine helium-star tracks take the pair's `core_endings` (`Track::helium_star_under`).
  - A core within 10⁻⁹ of M_Ch has reached it (`CoreEndingRules::below_the_chandrasekhar_mass`,
    `CORE_ROUNDING`): the ONe helium stars of 1.74–2.24 M☉ all collapse an iron core, where the held
    arm alternates with a dwarf at 1.44 M☉ by the core's last bits (science check).
  - An unplaced helium giant ends by its mass: `Unplaced::Disruption`, `Product::Disruption`.
  - Census under every 29: layer D's no-star pairs 400 → 22; ONe dwarfs above 1.37 M☉ 0 in every
    layer, pinned or not (225 and 89 in D and E under every 27 hold). Movers at 29 are listed in
    `core_endings_hold.rs`.
- From fix-p11-helium-star-capture (2026-11-04), on the same hold (research-leans-40):
  - A helium star of 1.6–2.25 M☉ whose core reaches M_Ch collapses by electron capture
    (`oxygen_neon_capture_fate`: MM20's 1.26 M☉ neutron star, or HPT eq. 92 under Hurley2000), and
    from 2.25 M☉ an iron core (HPT §§6 and 6.1). The held arm keeps the iron core from 1.6 M☉.
  - An unplaced helium giant of 1.6–2.25 M☉ captures electrons too (`Unplaced::ElectronCapture`,
    `Engine::capture_collapse`, with Mc,SN at least M_Ch under Hurley2000). None reaches it in the
    census.
  - Census under every 29: layer D's no-star pairs 22 → 56 (E 10 → 12): kept CO cores disrupting
    at M_Ch, with no Ia, on those helium stars' tracks.
- The union on land/next (2026-11-05, held at 29):
  - A coalescence and a collision read a white-dwarf parent's own kind only under the whole dwarf
    limit (`Engine::merged_dwarf_core`, `Engine::coalesced_source`); under the held arm only a
    swollen dwarf's record, as v27 read none there (review). As first ported, an ONe-typing helium
    giant coalescing with a CO dwarf could type its unplaced product ONe under every 27 hold; no
    census met one.
  - Rebased onto land/next at v28 (85c7ba1c): train 28's helpers gone, the held arms and every pin
    unchanged at 28.
  - Movers, the three holds turned on at the version together (at 27, and the same at 28): the
    goldens `sky/census_near_sun` and `sky/band_face_row` (one glaring star fewer within 100 ly),
    the sky's phase fit, three engine pins and the kick tables (listed in `core_endings_hold.rs`),
    beside the holds' own tests.
  - `census_of_the_neutron_star_accretion_under_every_29_hold`: 1,816 → 1,834 members (neutron
    stars 1,800 → 1,818). Added in turn (the galaxy's holds at 29, swollen dwarf, dwarf limit,
    core endings), all but `core_endings` move it by 0, and it by +18. The black holes and the most
    gained are unchanged.
- **P11.T12's wind reach: the pair bound's `Detached` takes the partner's wind, held at 29** (lane
  `p11-t12-wind-reach`, 2026-11-05; nothing moves at 28).
  - _The hold._ `WIND_REACH_VERSION` = 29 (`stellar/binary/wind_reach.rs`), `StellarRules::wind_reach`
    (`WindReachRules::{LobeAndDecay, Wind}`), read at `light::detached` (its item 5). The census
    (`StarBounds`) and the brief's gate (`pair_keeps_own_models`) pass the galaxy's rules through
    `pair_light_bound_under`; `pair_light_bound` stays the version's.
  - _The screen._ New fitted `binary_wind_reach` (fast, since 28) on the reach table's grid: per
    cell and bin the walk's Bondi–Hoyle sum S = Σ ΔM (R ÷ β_W M)², per cell the AGB's start, loss,
    least mass and dust radius. A star of at most m takes at most α m² S ÷ (8 r_p²) plus the AGB
    overflow at its worst q and x. Pair-light, reach and sky binary-light read no `Detached`: unchanged.
  - _Leans (2026-11-05)._ The accretor at its initial mass, as the walk feeds it on its own track
    (not the engine screen's m + 0.8 ΔM); S rather than the product of each factor's worst; S's
    margin 0.1 dex, the AGB's 10%; e = 0, the bound knowing only the periastron.
  - _Tests._ `the_star_bound_holds_for_realised_systems` runs under 29 only, since 28's `Detached`
    fails it on a wind-fed star (a layer C companion at M_V 0.79 against 2.55).
  - _For the bump to 29._ Delete `LobeAndDecay`, the field, the `match`, the tallies' held column
    and the tripwire; the census tests' 29 galaxy becomes the fixture.
- **P11.T4.d's 150 M☉ bound (2026-11-05).** A merger's product over 150 M☉ is placed at 150 M☉
  (`track_mass`), the excess lost at the merger (lean, 2026-11-05). The slow check reads
  min(M₁ + M₂, 150 M☉); `LEAST_KEPT_UNDER_THE_ARM` is re-pinned at 28.
- **P11.T4: a carbon–oxygen dwarf or core at M_Ch ends one way, held at 30** (lane
  `p15-t9b-ia-yield`, 2026-11-05; nothing moves at 28–29).
  - _The hold._ `CO_CHANDRASEKHAR_VERSION` = 30, `StellarRules::co_chandrasekhar`, and new
    `StellarRules`/`GalaxyRules::every_30_hold`. One choke point, `Engine::end_at_the_chandrasekhar_mass`
    by `ChandrasekharPath` (seven paths); the brief's gate reads its `fitted_tables_hold`.
  - _From 30._ Every path disrupts, leaves nothing and pools one `Accretion` candidate: the dwarf
    or core at ignition, beside its companion (none after a merger). ONe keeps its AIC.
  - _Leans (2026-11-05)._ A helium dwarf at its collapse mass disrupts too (BSE's `evolv2.f`). A
    track's own carbon ignition in a core that is no dwarf's pools none (plan 09's single-star rule).
  - _Lean (2026-11-05): research-leans-38 kept._ A kept core whose track collapses an iron core still
    collapses. That is P15.T9.b's 1.12 M☉ dwarf (golden `0x62005957fe000024`, galaxy 1234): a CO
    dwarf merged with a helium star. It is a neutron star at 28 and 29 by that collapse, and at 30
    by `merged_capture`'s electron capture at the merger (1.26 M☉; record below).
  - _Lean (2026-11-06): a pair's first candidate wins._ P11.T6's pool keeps a pair's first event,
    so most endings at M_Ch at 30 pool none of their own (layer D: 40 of 194). Of those, 11 could
    detonate behind one that cannot (D 9, E 2; `chandrasekhar_endings`' last column).
  - _P11.T6's slow tests._ None remain (`ia_hold.rs` went with the 27 fold). The by-path census's
    candidate column stands in at 30; layer D's redraw share is not re-measured.
  - _Tests._ `PinnedMerger` and `KeptCoreIgnition` have constructed cases only; no census pair
    takes either path.
  - _For the bump to 30._ Delete `Held`, `ChandrasekharPath::held_ending`, the field, the brief's
    read and the tripwire; refit the pair-light and reach tables. The census figures are in
    `co_chandrasekhar_hold.rs` and `ns_accretion_hold.rs` (members 1,834 → 1,658 at 30).
  - _Landed over 29's folds (land-pod-r2, 2026-11-06)._ No `KeptCoreAtLimit` path: since the 29
    folds a kept carbon–oxygen core has no limit of its own, so seven paths; the tests' "every 29
    hold" is the version's rules.
- **P11.T4: an ONe dwarf's coalescence past the capture mass collapses at once, held at 30** (lane
  `p15-t9b-ia-yield`, 2026-11-06; research-leans-45 item 1; nothing moves at 28–29).
  - _The hold._ `MERGED_CAPTURE_VERSION` = 30, `StellarRules::merged_capture`, read by
    `Engine::product_member` (`merged_capture`): a coalescence whose `coalesced_source` is ONe and
    whose core holds `supernova::core_limit` becomes `Product::ElectronCapture`; a pinned primary's
    product is left to its pin.
  - _Measured._ Layer E's probe (`the_merged_channel_s_pairs_against_e_s_table`, against 28's
    table): 164 pairs past under every 29 hold, none under every 30 hold, so no ONe slice is
    needed. The dwarf-limit census's new arm collapses 261 coalescences in D and 24 in E; the NS
    accretion census at 30 is unchanged.
  - _Lean (2026-11-06): its reach._ The source is ONe where either parent's core is, a partner's
    own ONe-typing track included (research-leans-35 §7). So a CO dwarf that coalesces with such a
    star collapses too: the golden pair above, a bump mover. Movers were not surveyed.
  - _For the bump to 30._ Delete `Held`, the field, the brief's read and the tripwire; the 30
    refit of the pair-light tables then takes the channel (P11.T17.b's two slow tests at 30).
- **P11.T8.b: the high-mass side pinned to its observed count, held at 32** (lane
  `fix-p11-hmxb-hosts`, 2026-11-10; nothing moves at 31). The cause: `binary_xrb` scaled the whole
  class to 10⁴ by the engine's kind shares, 1,158 low-mass members per high-mass one, which left
  7.56 high-mass hosts, 3.03 in the catalogue and the rest in the young features' lists.
  - _The hold._ `HIGH_MASS_SIDE_VERSION` = 32 (`catalogue_classes/binary/hmxb_hold.rs`),
    `GalaxyRules::xrb_tables` (`XrbTableRules::{Joint, Sided}`), read by `XrayBinaries::new`;
    `every_32_hold()`.
  - _The table._ A second task, `binary_xrb_32` (`manifests/binary_xrb_32{,.smoke}.toml`,
    `high_mass_hosts = 152.0`, `sided_kind_weights`), since 31 reads `binary_xrb`'s block: the
    sampler alone, block `binary_xrb_32`, read as `tables::binary::XRB_SAMPLER_32`; the row stays
    `binary_xrb`'s. Its marks are refitted too: the pooled low-mass marks move by up to 0.01.
  - _At 32._ The 152 is expected, before the class's test and the young lists' age thinning
    (the class's part 60.8); the low-mass kinds but the transients fall 1.7%.
  - _Lean (2026-11-10): the count is Fortin et al.'s 152 catalogued_, class and young features'
    lists together, uncorrected for completeness, so a lower limit; no intrinsic total was read.
  - _For the bump to 32._ Delete the hold, the field, `every_32_hold`, `XRB_SAMPLER_32` and task `binary_xrb_32` with its manifests, block and lock entry; add
    `high_mass_hosts = 152.0` to `binary_xrb.toml` and refit it `--since 32`; drop the slow counts
    test's 31 arm; re-pin `tests/binary_xrb.rs`' `HIGH_MASS_HOSTS` and the class's pins. Movers
    were not surveyed: expect the X-ray binaries' and the alerts' X-ray goldens and
    `tests/binary_xrb.rs`' scanned counts.
- **P11.T8.b: the high-mass side at its intrinsic 3,000, held at 32** (lane
  `fix-p11-hmxb-hosts-2`, 2026-11-13; research-leans-51's ruling; nothing moves at 31). It
  supersedes the 152 above: same hold, field and tripwire.
  - _The table._ `binary_xrb_32` revision 1, its manifests `high_mass_hosts = 3000.0`,
    `supergiant_hosts = 40.0` and `black_hole_high_mass_hosts = 2.0`
    (`XrbParams::high_mass: Option<HighMassPins>`, `sided_kind_weights(census, share, pinned)`);
    the Be/X hosts take the rest, 2,958. Re-emitted at since 31 as a new block, since the 152
    block never landed and `--since 32` is refused at version 31.
  - _At 32._ The other low-mass kinds fall 33% (8,548 → 5,700); the slow counts test holds the
    class and the young lists inside 10³–10⁴ (`INTRINSIC_HIGH_MASS_HOSTS`), with 152
    (`CATALOGUED_HIGH_MASS`) kept as plan 15's T10.b floor. Both counts are expected, before the
    class's test and the lists' age thinning: the catalogue's part is 1,200.78. The pooled marks
    move more than at 152, since Be/X hosts now weigh on the neutron star's mass.
  - _Be/X giant outbursts (P11.T9.b, P12.T5.c)._ From 32 only an active host has them:
    `XrbScanMarks::is_bex_active`, word 0 of the new tag `class.xrb.active`
    (`scan::bex_active_mark`) below `events::BEX_ACTIVE_SHARE` = 0.01, switched by
    `XrbTableRules::marks_active_bex`; 0.1 a year kept on them: 1.18–2.96 a year galaxy-wide,
    the catalogue's Be/X hosts alone to the lists' added before their thinning.
  - _Lean (2026-11-13): 40 and 2 as ruled._ Fortin et al.'s split by type was not read (the pod's
    web is refused).
  - _For the bump to 32._ As above, but `binary_xrb.toml` takes the three keys, and the scan
    draws every Be/X host's mark (delete `marks_active_bex`); give `stellar/binary_events` an
    active Be/X host and pin `bex_active_mark` for a few keys in a golden.
- **P11.T8.b's high-mass side folded at the 32 bump (train 32).** `hmxb_hold`, `XrbTableRules`,
  `GalaxyRules::xrb_tables` and `every_32_hold` are gone; the class reads `XRB_SAMPLER`, which
  task `binary_xrb` (revision 1, the three keys; `binary_xrb_32` deleted) refits `--since 32`, and
  every Be/X host draws its active mark. The tests are `high_mass_side_tests`. Leans as recorded:
  the outburst rate is counted before the young lists' age thinning. The binary classes' and the
  Type Ia yield's manifests and fingerprint galaxies are at 32 (their census is 31's).
- **P11.T8.b's giant outbursts as drawn (train 33, 2026-11-18; a measurement, not a gate;
  research-leans-53 item 1):** every feature's list walked at 33 (`FeatureLevelList`'s X-ray
  binary entries, each read by `XrbScanMarks::kind` and `is_bex_active` as the alert walk reads
  it) draws 834 Be/X hosts, 9 active, all in nurseries (849 of their 1,790.42 expected high-mass
  hosts kept after the age thinning): (1,184.0 + 834) × 0.01 × 0.1 = 2.02 a year, or 2.08 with the
  lists' drawn active hosts, inside 1.18–2.96; 2,049.8 high-mass hosts drawn of the 3,000.
- **P11.T15 as built (lane `p11-t15-close`, 2026-12-02, at 36; no output moves, so no bump).**
  - _The header._ `tables/binary.rs`'s module doc is plain prose, with no line starting `@`, so
    `hyperion-fit list` shows no `binary` row. The counts' citations are on `SCRATCH_CLASS_SHARES`
    and `CLASS_SHARES`.
  - _The redraw, re-scoped_ (research-galaxy-close-out §2: the 2–4% struck, T6's 0.3–4.5% kept).
    The slow test is `stellar::binary::ia::slow::layer_d_redraws_its_detonatable_pool`, on 8
    threads. 910 of 10⁵ layer-D records redraw (0.910%), and 0.823% near the Sun. Exploded ÷
    detonatable pooled is exactly 1.
  - _P15.T4.b's scale_ s = 0.9201 kept: the generated A–E share below 0.5 M☉ is 69.33%, inside
    68–70% (measured at 27).
  - _`CLUSTER_MERGED_BINARY_FATE`_ reviewed and kept at `StaysJudgedOnPairVelocity`: its guard in
    `retention.rs` and its four retention bands pass.
  - _The slow re-run_ of T8's counts and K–S tests and T9's nova rate belongs to `slow-tests-36`,
    under `p11-t15-slow`'s miss rules: a miss is re-pinned by name and logged.
