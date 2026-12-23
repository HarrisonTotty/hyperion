//! The sim's registry of domain tags: every stage's, beside the foundation's and the surface
//! crate's.
//!
//! Every domain tag the sim opens is declared here and nowhere else, except the few the layers
//! beneath it open themselves: `hyperion_base::rng::tags` (`selftest.stream`, re-exported here as
//! [`SELFTEST_STREAM`] so that every old path holds) and, from the rendering plans' R09,
//! `hyperion_surface::tags` (the `surface.*` tags). Each registry asserts its own names at compile
//! time, and this module asserts the registries disjoint (plan R04, Design note 4), so the
//! collision check still covers every tag in the workspace. The rules:
//!
//! - A tag is never renamed or removed. Its name is hashed into the key of every stream it opens,
//!   so a rename moves every value drawn under it.
//! - A new property group gets a new tag, so that adding it moves nothing already generated.
//! - Each plan adds its tags under its own heading, as `CONST_NAME: Scope = "tag.name";`, in the
//!   task that first opens a stream under them. Names match
//!   `[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+`.
//! - The tag behind each event tag is an ordinary entry of scope `Event`, which the event-tag
//!   registry in `id/event_tags.rs` names by constant.

use hyperion_base::domain_tags;
use hyperion_base::rng::DomainTag;

pub use hyperion_base::rng::tags::SELFTEST_STREAM;

domain_tags! {
    // Plan 01: the determinism foundation. Its `selftest.stream` is the foundation's own, in
    // `hyperion_base::rng::tags`, since base's tests open it.

    /// The key derivation of event tag `0x0001`,
    /// [`SELF_TEST`](crate::id::event_tags::SELF_TEST), which no generator emits.
    EVENT_SELFTEST: Event = "event.selftest";

    // Plan 02: the galaxy model. Every tag has scope `Galaxy` and draws one parameter of
    // `galaxy::params`. Progenitor numbers: the dominant merger 0, the lesser progenitors 1–5,
    // the recent ones from 6.

    // Scalar parameters, each opened with `ObjectKey::galaxy()`.

    /// The galaxy's stellar mass, log-uniform on 3–10 × 10¹⁰ M☉.
    GALAXY_PARAMS_STELLAR_MASS: Galaxy = "galaxy.params.stellar_mass";

    /// The thick disc's share of systems.
    GALAXY_PARAMS_SHARE_THICK: Galaxy = "galaxy.params.share.thick";

    /// The combined share of the bulge and the long bar.
    GALAXY_PARAMS_SHARE_BULGE_BAR: Galaxy = "galaxy.params.share.bulge_bar";

    /// The long bar's part of the bulge-and-bar share.
    GALAXY_PARAMS_SHARE_BAR_OF_BULGE: Galaxy = "galaxy.params.share.bar_of_bulge";

    /// The nuclear disc's share of systems.
    GALAXY_PARAMS_SHARE_NUCLEAR_DISC: Galaxy = "galaxy.params.share.nuclear_disc";

    /// The halo's share of systems.
    GALAXY_PARAMS_SHARE_HALO: Galaxy = "galaxy.params.share.halo";

    /// The timescale of the thin disc's declining formation rate.
    GALAXY_PARAMS_SFH_TIMESCALE: Galaxy = "galaxy.params.sfh.timescale";

    /// The scatter of the thin disc's scale length about its mass coupling, dex.
    GALAXY_PARAMS_THIN_LENGTH_SCATTER: Galaxy = "galaxy.params.thin.length.scatter";

    /// The old thin disc's mean scale height.
    GALAXY_PARAMS_THIN_MEAN_HEIGHT: Galaxy = "galaxy.params.thin.mean_height";

    /// The young thin disc's scale height.
    GALAXY_PARAMS_YOUNG_HEIGHT: Galaxy = "galaxy.params.young.height";

    /// The thick disc's scale length over the thin disc's.
    GALAXY_PARAMS_THICK_LENGTH_RATIO: Galaxy = "galaxy.params.thick.length_ratio";

    /// The thick disc's scale height over the thin disc's mean.
    GALAXY_PARAMS_THICK_HEIGHT_RATIO: Galaxy = "galaxy.params.thick.height_ratio";

    /// The scatter of the bulge's long scale length about its mass coupling, dex.
    GALAXY_PARAMS_BULGE_LENGTH_SCATTER: Galaxy = "galaxy.params.bulge.length.scatter";

    /// The bulge's middle axis over its long axis.
    GALAXY_PARAMS_BULGE_B_OVER_A: Galaxy = "galaxy.params.bulge.b_over_a";

    /// The bulge's short axis over its long axis.
    GALAXY_PARAMS_BULGE_C_OVER_A: Galaxy = "galaxy.params.bulge.c_over_a";

    /// The bulge's vertical exponent.
    GALAXY_PARAMS_BULGE_BOXINESS: Galaxy = "galaxy.params.bulge.boxiness";

    /// The scatter of the long bar's half-length about its mass coupling, dex.
    GALAXY_PARAMS_BAR_LENGTH_SCATTER: Galaxy = "galaxy.params.bar.length.scatter";

    /// The long bar's width over its half-length.
    GALAXY_PARAMS_BAR_WIDTH_RATIO: Galaxy = "galaxy.params.bar.width_ratio";

    /// The long bar's scale height.
    GALAXY_PARAMS_BAR_HEIGHT: Galaxy = "galaxy.params.bar.height";

    /// The bar's corotation radius over its half-length.
    GALAXY_PARAMS_BAR_COROTATION_RATIO: Galaxy = "galaxy.params.bar.corotation_ratio";

    /// The scatter of the nuclear disc's scale length about its mass coupling, dex.
    GALAXY_PARAMS_NUCLEAR_LENGTH_SCATTER: Galaxy = "galaxy.params.nuclear.length.scatter";

    /// The nuclear disc's scale height over its scale length.
    GALAXY_PARAMS_NUCLEAR_HEIGHT_RATIO: Galaxy = "galaxy.params.nuclear.height_ratio";

    /// The scatter of the nuclear cluster's mass, dex.
    GALAXY_PARAMS_NUCLEAR_CLUSTER_MASS_SCATTER: Galaxy = "galaxy.params.nuclear_cluster.mass.scatter";

    /// The number of spiral arms, two or four.
    GALAXY_PARAMS_ARMS_COUNT: Galaxy = "galaxy.params.arms.count";

    /// The arms' pitch angle.
    GALAXY_PARAMS_ARMS_PITCH: Galaxy = "galaxy.params.arms.pitch";

    /// The young disc's arm width `σ_w`.
    GALAXY_PARAMS_ARMS_YOUNG_WIDTH: Galaxy = "galaxy.params.arms.young_width";

    /// The young disc's arm amplitude A.
    GALAXY_PARAMS_ARMS_YOUNG_FRACTION: Galaxy = "galaxy.params.arms.young_fraction";

    /// The old discs' arm amplitude a.
    GALAXY_PARAMS_ARMS_OLD_AMPLITUDE: Galaxy = "galaxy.params.arms.old_amplitude";

    /// The gas disc's mass over the thin disc's stellar mass.
    GALAXY_PARAMS_GAS_MASS_FRACTION: Galaxy = "galaxy.params.gas.mass_fraction";

    /// The gas disc's scale length over the thin disc's.
    GALAXY_PARAMS_GAS_LENGTH_RATIO: Galaxy = "galaxy.params.gas.length_ratio";

    /// The stellar-to-halo mass factor f★, log-uniform.
    GALAXY_PARAMS_DARK_F_STAR: Galaxy = "galaxy.params.dark.f_star";

    /// The scatter of the dark halo's concentration, dex.
    GALAXY_PARAMS_DARK_CONCENTRATION_SCATTER: Galaxy = "galaxy.params.dark.concentration.scatter";

    /// The scatter of the black hole's mass about the M–σ relation, dex.
    GALAXY_PARAMS_BH_SCATTER: Galaxy = "galaxy.params.bh.scatter";

    /// The discs' radial metallicity gradient.
    GALAXY_PARAMS_METALLICITY_GRADIENT: Galaxy = "galaxy.params.metallicity.gradient";

    /// The in-situ halo's share of the halo, before renormalising.
    GALAXY_PARAMS_HALO_IN_SITU_SHARE: Galaxy = "galaxy.params.halo.in_situ.share";

    /// The in-situ halo's axis ratio.
    GALAXY_PARAMS_HALO_IN_SITU_FLATTENING: Galaxy = "galaxy.params.halo.in_situ.flattening";

    /// The in-situ halo's core radius.
    GALAXY_PARAMS_HALO_IN_SITU_CORE: Galaxy = "galaxy.params.halo.in_situ.core";

    /// The dominant merger's share of the halo, before renormalising.
    GALAXY_PARAMS_HALO_DOMINANT_SHARE: Galaxy = "galaxy.params.halo.dominant.share";

    /// The dominant merger's axis ratio.
    GALAXY_PARAMS_HALO_DOMINANT_FLATTENING: Galaxy = "galaxy.params.halo.dominant.flattening";

    /// The dominant merger's core radius.
    GALAXY_PARAMS_HALO_DOMINANT_CORE: Galaxy = "galaxy.params.halo.dominant.core";

    /// The dominant merger's break radius.
    GALAXY_PARAMS_HALO_DOMINANT_BREAK_RADIUS: Galaxy = "galaxy.params.halo.dominant.break_radius";

    /// How much the dominant merger's slope steepens beyond its break.
    GALAXY_PARAMS_HALO_DOMINANT_BREAK_STEEPENING: Galaxy = "galaxy.params.halo.dominant.break_steepening";

    /// The number of lesser old progenitors, 2–5.
    GALAXY_PARAMS_HALO_LESSER_COUNT: Galaxy = "galaxy.params.halo.lesser.count";

    /// The lesser progenitors' share of the halo together, before renormalising.
    GALAXY_PARAMS_HALO_LESSER_SHARE_TOTAL: Galaxy = "galaxy.params.halo.lesser.share_total";

    /// The globular-born debris' share of the halo, before renormalising.
    GALAXY_PARAMS_HALO_DEBRIS_SHARE: Galaxy = "galaxy.params.halo.debris.share";

    /// The globular-born debris' power-law slope.
    GALAXY_PARAMS_HALO_DEBRIS_SLOPE: Galaxy = "galaxy.params.halo.debris.slope";

    /// The globular-born debris' core radius.
    GALAXY_PARAMS_HALO_DEBRIS_CORE: Galaxy = "galaxy.params.halo.debris.core";

    /// The halo's discrete share: streams and dwarf cores.
    GALAXY_PARAMS_HALO_DISCRETE_SHARE: Galaxy = "galaxy.params.halo.discrete_share";

    /// The time of the last major merger.
    GALAXY_PARAMS_ACCRETION_LAST_MAJOR_MERGER: Galaxy = "galaxy.params.accretion.last_major_merger";

    /// The number of recent progenitors, Poisson.
    GALAXY_PARAMS_ACCRETION_RECENT_COUNT: Galaxy = "galaxy.params.accretion.recent.count";

    /// The scatter of the globular cluster count, dex.
    GALAXY_PARAMS_ACCRETION_GLOBULAR_COUNT_SCATTER: Galaxy = "galaxy.params.accretion.globular_count.scatter";

    // List parameters, each opened with `ObjectKey::galaxy_item(n)`.

    /// A halo component's slope; n is its place: in situ 0, dominant 1, lesser 2–6.
    GALAXY_PARAMS_HALO_COMPONENT_SLOPE: Galaxy = "galaxy.params.halo.component.slope";

    /// A halo component's age range; n as above, debris 7.
    GALAXY_PARAMS_HALO_COMPONENT_AGE: Galaxy = "galaxy.params.halo.component.age";

    /// A lesser halo component's \[Fe/H\]; n as above.
    GALAXY_PARAMS_HALO_COMPONENT_FEH: Galaxy = "galaxy.params.halo.component.feh";

    /// A lesser progenitor's stick-breaking fraction; n is its number, 1–5.
    GALAXY_PARAMS_HALO_LESSER_SPLIT: Galaxy = "galaxy.params.halo.lesser.split";

    /// A lesser progenitor's axis ratio; n is its number, 1–5.
    GALAXY_PARAMS_HALO_LESSER_FLATTENING: Galaxy = "galaxy.params.halo.lesser.flattening";

    /// A recent progenitor's stellar mass; n is its progenitor number.
    GALAXY_PARAMS_ACCRETION_PROGENITOR_MASS: Galaxy = "galaxy.params.accretion.progenitor.mass";

    /// A progenitor's accretion time; n is its progenitor number.
    GALAXY_PARAMS_ACCRETION_PROGENITOR_TIME: Galaxy = "galaxy.params.accretion.progenitor.time";

    /// A progenitor's orbit: apocentre, pericentre, inclination, node, phase.
    GALAXY_PARAMS_ACCRETION_PROGENITOR_ORBIT: Galaxy = "galaxy.params.accretion.progenitor.orbit";

    // Plan 03: placement. The cell's tag is keyed by the cell's word (`SystemId::cell_word`), every
    // other tag by the candidate's or the system's ID.

    /// A generation cell's candidate count, one Poisson draw.
    GALAXY_CELL_CANDIDATES: Cell = "galaxy.cell.candidates";

    /// A candidate's position in its cell: words 0–2, one per axis.
    GALAXY_CANDIDATE_POSITION: System = "galaxy.candidate.position";

    /// A candidate's acceptance mark, word 0, which thins it or picks its component.
    GALAXY_CANDIDATE_ACCEPT: System = "galaxy.candidate.accept";

    /// An accepted system's primary initial mass, within its layer's band.
    SYSTEM_PRIMARY_MASS: System = "system.primary_mass";

    /// An accepted system's signed age at the epoch.
    SYSTEM_AGE: System = "system.age";

    /// A system's velocity at the epoch: the escape cut's attempts at words 4k (P08.T5), for a
    /// member of a displaced class in a first-excursion bin its outbound marks at words 64 + k
    /// (P08.T12.d), and for a hypervelocity survivor its launch's tries at words 4k to 4k + 3
    /// (P09.T34.b).
    SYSTEM_VELOCITY: System = "system.velocity";

    // Plan 06: the stars. Every `star.*` draw tag has scope `Body`, is opened with
    // `ObjectKey::from(BodyId)` (body 0 is a system's primary) and holds one fixed draw of
    // `stellar::draws::StarDraws`; attempt k of a redraw starts at word 64k.

    /// The Reimers mass-loss efficiency η: one standard normal.
    STAR_ETA: Body = "star.eta";

    /// The rotation rank: one uniform.
    STAR_ROTATION: Body = "star.rotation";

    /// Whether a fossil magnetic field is present, and its strength: one mark.
    STAR_MAGNETISM: Body = "star.magnetism";

    /// The spin axis: one isotropic direction (two words).
    STAR_SPIN_AXIS: Body = "star.spin_axis";

    /// The lifetime of the protostellar disc: one uniform.
    STAR_DISC_LIFETIME: Body = "star.disc_lifetime";

    /// The provisional companion-stripped mark (plan 11 conditions its binaries on it): one mark.
    STAR_STRIPPED: Body = "star.stripped";

    /// Neutron star or black hole after core collapse: one mark.
    STAR_REMNANT_TYPE: Body = "star.remnant.type";

    /// Whether a black hole forms by complete fallback: one mark.
    STAR_REMNANT_FALLBACK: Body = "star.remnant.fallback";

    /// The scatter of the remnant's mass: one standard normal.
    STAR_REMNANT_MASS: Body = "star.remnant.mass";

    /// The ordinary kick's score factor: successive standard normals, the first acceptable used.
    STAR_KICK_SCORE: Body = "star.kick.score";

    /// Whether a companion-stripped progenitor takes the low kick mode: one mark.
    STAR_KICK_MODE: Body = "star.kick.mode";

    /// The low kick mode's three Maxwellian components: three standard normals.
    STAR_KICK_LOW: Body = "star.kick.low";

    /// The kick's direction: one isotropic direction (two words).
    STAR_KICK_DIRECTION: Body = "star.kick.direction";

    /// A white dwarf's atmosphere, hydrogen or helium: one mark.
    STAR_WD_ATMOSPHERE: Body = "star.wd.atmosphere";

    /// Whether a cool helium-atmosphere white dwarf shows carbon (DQ): one mark.
    STAR_WD_CARBON: Body = "star.wd.carbon";

    /// Whether a white dwarf is polluted by metals: one mark.
    STAR_WD_METALS: Body = "star.wd.metals";

    /// A neutron star's birth spin period: successive standard normals, the first acceptable used.
    STAR_NS_SPIN: Body = "star.ns.spin";

    /// A neutron star's birth dipole field: one standard normal.
    STAR_NS_FIELD: Body = "star.ns.field";

    /// A neutron star's spin axis (two words) and magnetic inclination (one uniform).
    STAR_NS_GEOMETRY: Body = "star.ns.geometry";

    /// A pulsar's rotational phase at the epoch: one uniform.
    STAR_NS_PHASE: Body = "star.ns.phase";

    /// A black hole's spin: one standard normal.
    STAR_BH_SPIN: Body = "star.bh.spin";

    /// A planetary nebula's expansion speed: one uniform.
    STAR_NEBULA: Body = "star.nebula";

    // Plan 06, the system's own draws (P06.T3): scope `System`, opened with
    // `ObjectKey::from(SystemId)`, one stream per system shared by all its stars.

    /// A grid system's iron abundance \[Fe/H\]: one standard normal (two words) scaling its
    /// density component's scatter about its mean (`stellar::system::draw_metallicity`).
    SYSTEM_METALLICITY: System = "system.metallicity";

    // Plan 06, event tags (P06.T27.a): each backs an entry of `id/event_tags.rs` in the block
    // 0x0100–0x01FF, numbered in this order. An event's marks come from its own event stream, so
    // no kind has a second tag.

    /// Flares of stars with convective envelopes (Poisson bins), event tag `0x0100`.
    STAR_EV_FLARE: Event = "star.ev.flare";

    /// Glitches of Crab-like pulsars (Poisson bins), event tag `0x0101`.
    STAR_EV_GLITCH: Event = "star.ev.glitch";

    /// Glitches of Vela-like pulsars (monotone phase), event tag `0x0102`.
    STAR_EV_GLITCH_CYCLE: Event = "star.ev.glitch_cycle";

    /// A magnetar's active episodes (Poisson bins), event tag `0x0103`.
    STAR_EV_MAGNETAR_EPISODE: Event = "star.ev.magnetar_episode";

    /// A magnetar's short bursts within an episode (Poisson bins), event tag `0x0104`.
    STAR_EV_MAGNETAR_BURST: Event = "star.ev.magnetar_burst";

    /// A magnetar's giant flares (Poisson bins), event tag `0x0105`.
    STAR_EV_MAGNETAR_GIANT: Event = "star.ev.magnetar_giant";

    /// FU Orionis outbursts of young stars (Poisson bins), event tag `0x0106`.
    STAR_EV_FU_ORIONIS: Event = "star.ev.fu_orionis";

    /// Giant eruptions of luminous blue variables (Poisson bins), event tag `0x0107`.
    STAR_EV_LBV_ERUPTION: Event = "star.ev.lbv_eruption";

    /// Thermal pulses on the asymptotic giant branch (monotone phase), event tag `0x0108`.
    STAR_EV_THERMAL_PULSE: Event = "star.ev.thermal_pulse";

    /// The cycle-keyed irregularity of pulsating variables, S Doradus cycles included (monotone
    /// phase), event tag `0x0109`.
    STAR_VAR_CYCLE: Event = "star.var.cycle";

    // Plan 07: the gas and dust field. Both tags have scope `Galaxy`. This heading is appended
    // after plan 06's event tags because the macro's order fixes `ALL`, which
    // `tests/golden/rng/tags.golden` pins.

    /// The gas parameters plan 02 does not draw, one uniform per word at the parameter's fixed
    /// index in plan 07's Design note 3 table, keyed by `ObjectKey::galaxy()`.
    GAS_PARAMS: Galaxy = "gas.params";

    /// The gas's lattice noise, one standard normal per lattice point of each octave, each on its
    /// own `ObjectKey::galaxy_item` of the point's packed lattice word (plan 07, Design note 8).
    GAS_NOISE: Galaxy = "gas.noise";

    // Plan 14: planetary systems. Every name the plan uses is fixed here, so that no later task
    // picks another; each entry arrives with the task that first opens a stream under it.
    //
    // Scope `System`, opened with `ObjectKey::from(SystemId)`, the orbit host and the planet's
    // slot in the draw number (plan 14, design note 4): `planet.disc`, `planet.plane`,
    // `planet.class`, `planet.count`, `planet.spacing`, `planet.mass`, `planet.secondgen`,
    // `belt.population`, `cometary.population`, and, opened with `ObjectKey::from(SystemId)`
    // alone, `system.abundances` (P14.T50.a).
    //
    // Scope `Body`, opened with `ObjectKey::from(BodyId)`: `planet.orbit`, `planet.radius`,
    // `planet.volatiles`, `planet.spin`, `planet.origin`, `planet.scatter` (ruling 80),
    // `moon.count`, `moon.mass`, `moon.orbit`, `moon.impact`, `moon.capture`, `ring.system`,
    // `belt.member`, `body.surface`, `body.resources`, `body.continents` (P14.T48.a),
    // `body.formation` (P14.T51.c), `body.cold_traps` (P14.T51.f), `body.envelope_formation`
    // (P14.T50.d).
    //
    // Scope `Event`, each behind an event tag of plan 06's block 0x0400–0x04FF: `body.impact`
    // (0x0400), `body.eruption` (0x0401), `body.storm` (0x0402), `body.duststorm` (0x0403),
    // `system.comet` (0x0404).

    /// A host's protoplanetary disc (P14.T3): its gas mass, corotation period and characteristic
    /// radius, three standard normals, then the rank of a circumbinary disc's lifetime, one
    /// uniform; orbit host h reads words 16h onwards (`planetary::disc::DISC_WORDS_PER_HOST`).
    PLANET_DISC: System = "planet.disc";

    /// Planet spacings in mutual Hill radii (P14.T6.b): orbit host h's mean spacings, three
    /// standard normals from word 8h, and the spacing of the pair whose outer planet is in slot s,
    /// up to seventeen standard normals from word 2,048 + 64s
    /// (`planetary::placement::spacing`).
    PLANET_SPACING: System = "planet.spacing";

    /// An orbit host's architecture class (P14.T4.c): one mark, picked against the class weights;
    /// orbit host h reads word 4h (`planetary::architecture::CLASS_WORDS_PER_HOST`), and words
    /// 4h + 1 to 4h + 3 are reserved.
    PLANET_CLASS: System = "planet.class";

    /// Planet masses (P14.T7): the planet in slot s reads words 8s onwards
    /// (`planetary::placement::masses::MASS_WORDS_PER_SLOT`), its own within-system scatter and
    /// its group's between-system scatter, two standard normals, then the rank of a group's mass
    /// law, one uniform.
    PLANET_MASS: System = "planet.mass";

    /// The group-level draws of a host's class placer (P14.T8): whether each group of its class
    /// template is present, how many bodies it places and where its first body goes, the chain's
    /// dynamically hot variant and resonance, and a flanking group's side; orbit host h reads words
    /// 64h onwards, and the pair whose outer planet is in slot s its resonance offset at word
    /// 16,384 + 4s (`planetary::placement::classes`).
    PLANET_COUNT: System = "planet.count";

    /// An orbit host's planetary plane (P14.T8.d): its normal, isotropic, from two uniforms; orbit
    /// host h reads words 4h and 4h + 1 (`planetary::placement::classes::orbits`).
    PLANET_PLANE: System = "planet.plane";

    /// A planet's own orbit (P14.T8.d): the ranks of its eccentricity and of its inclination to its
    /// host's plane, and the uniform angles of its node on that plane, its periapsis and its mean
    /// anomaly at the epoch, words 0–4 (`planetary::placement::classes::orbits`).
    PLANET_ORBIT: Body = "planet.orbit";

    /// A planet's formation (P14.T28.a): the rank of a giant's formation age between 0.5 Myr and
    /// its disc's lifetime, word 0, and the rank of the host age at which a terrestrial planet's
    /// magma ocean ends, word 1, one uniform each, drawn for every planet; words 2–7 are reserved
    /// (`planetary::hosts::young::FormationDraws`). On a rogue planet's object, body `0x0000`,
    /// which no planet is, words 2–4 are its birth orbit (P14.T27.b): its semi-major axis's rank,
    /// and its plane's cos i and node, one uniform each (`planetary::hosts::substellar::BirthOrbit`).
    PLANET_ORIGIN: Body = "planet.origin";

    /// A planet's radius rank (P14.T30.a, design note 8): the one uniform that places it within
    /// Chen and Kipping's scatter at its mass, or for a rocky outcome within the observed spread of
    /// core fractions, word 0; words 1–7 are reserved (`planetary::system::RADIUS_WORDS`).
    PLANET_RADIUS: Body = "planet.radius";

    /// What a planet takes from each ejection it survives after a supernova (P14.T28.c, ruling
    /// 80): its k-th such ejection reads words 4k to 4k + 3, the rank of its new eccentricity in
    /// Ford and Rasio's (2008) truncated normal, word 4k, and its mean anomaly at the death as a
    /// share of a turn, word 4k + 1, one open uniform each; words 4k + 2 and 4k + 3 are reserved
    /// (`planetary::fate::ScatterDraws`).
    PLANET_SCATTER: Body = "planet.scatter";
    /// A giant's regular satellite system (P14.T17.a), on the planet's own key: the standard
    /// normal of its total mass, words 0–1; the rank of its count of major moons, word 2; the
    /// count of its small inner moonlets, a Poisson draw from word 3; whether it is Titan-like and
    /// its outermost moon's share if so, one uniform each at words 4 and 5; words 6–7 are reserved
    /// (`planetary::moons::regular`).
    MOON_COUNT: Body = "moon.count";

    /// The masses of a giant's regular moons (P14.T17.a): moon k, counted from 1 inside out,
    /// reads its within-system scatter, a standard normal, at words 2(k − 1) and 2(k − 1) + 1
    /// (`planetary::moons::regular`).
    MOON_MASS: Body = "moon.mass";

    /// The orbits of a giant's regular moons (P14.T17.a): the innermost moon's place, one uniform
    /// at word 0, words 1–15 reserved; then moon k, from 1 inside out, at words 16 + 64(k − 1)
    /// onwards: its spacing from its inner neighbour, seventeen attempts of two words each, the
    /// rank of that pair's resonance, its free and forced eccentricities, its inclination, and
    /// its node, periapsis and mean anomaly, one uniform each at offsets 34–40
    /// (`planetary::moons::regular`).
    MOON_ORBIT: Body = "moon.orbit";

    /// A planet's or dwarf planet's giant-impact moon (P14.T18): whether it has one, the rank of
    /// its mass ratio, its mean anomaly at the epoch, the rank of its formation distance and, for
    /// a dwarf planet, its class, one uniform each at words 0–4; words 5–7 are reserved
    /// (`planetary::moons::impact`).
    MOON_IMPACT: Body = "moon.impact";

    /// A planet's captured moons (P14.T19): a giant's population count, a standard normal at
    /// words 0–1, and the rank of its largest member's diameter, word 2; whether a large capture (an ice giant's) or small ones (a rocky planet's)
    /// happened, and how many, words 8 and 9; a large capture's mass ratio, axis, inclination and
    /// angles, words 16–21; and captured body k, from 1, at words 32 + 16(k − 1) onwards: its size
    /// (a giant's body 1 is its largest member and reads none), sense, inclination, axis, eccentricity, node, periapsis and mean anomaly, one uniform each
    /// (`planetary::moons::irregular`).
    MOON_CAPTURE: Body = "moon.capture";

    // Plan 11: multiplicity and binaries. Every name the plan uses is fixed in its Provides; each
    // entry arrives with the task that first opens a stream under it. Attempt n of a redraw
    // (`stellar::multiplicity::RedrawAttempt`) reads words 64n to 64n + 63 of every stream here.
    //
    // Scope `System`, opened with `ObjectKey::from(SystemId)`: `system.multiplicity`,
    // `system.hierarchy` (reserved: the hierarchy draw picks each companion's node with its
    // period, on `binary.orbit`), `system.substellar`.
    //
    // Scope `Body`, opened with `ObjectKey::from(BodyId)` of the star an orbit brings in, the
    // lowest-indexed star of the pair's outer member (plan 11, design note 5): `binary.orbit`,
    // `binary.orientation`, `binary.phase`, `binary.kick`, `binary.ia_mark`, `binary.ce`.
    //
    // Scope `System`, under plan 09's prefix `class.`: `class.awd`, `class.xrb`, `class.merger`,
    // `class.nsm`.

    /// Whether a system is multiple and how many stellar companions it has: one mark each, words
    /// 64n and 64n + 1 of attempt n (`stellar::multiplicity::draw_hierarchy`).
    SYSTEM_MULTIPLICITY: System = "system.multiplicity";

    /// A companion's node and period (one mark, picking the node among the candidates' period
    /// windows and the period inside it), mass ratio and eccentricity (one uniform each): try r
    /// of attempt n at words 64n + 3r to 64n + 3r + 2.
    BINARY_ORBIT: Body = "binary.orbit";

    /// A companion's orbital plane and periapsis, isotropic: the cosine of the inclination, the
    /// ascending node and the argument of periapsis, one uniform each, try r of attempt n at words
    /// 64n + 3r to 64n + 3r + 2.
    BINARY_ORIENTATION: Body = "binary.orientation";

    /// A companion's mean anomaly at the epoch: one uniform, try r of attempt n at word 64n + r.
    BINARY_PHASE: Body = "binary.phase";

    // Plan 14, phase D: rings, belts and the cometary halo (P14.T20, T21), under the names and
    // scopes of the "Plan 14" heading above. Appended here, after plan 11's entries, because the
    // macro's order fixes `ALL`.

    /// A giant's rings (P14.T20), keyed by the planet: the massive ring's mark, word 0, and the
    /// ranks of its outer edge, its mass, the dusty ring's outer edge and its optical depth, words
    /// 1–4, one uniform each; words 5–7 are reserved (`planetary::rings::RingDraws`).
    RING_SYSTEM: Body = "ring.system";

    /// A system's belts (P14.T21.a–b): the belt in belt slot n reads words 8n onwards, the ranks of
    /// its depletion factor and of its size slope, one uniform each, a Kuiper-like belt's bright
    /// mark and its bright efficiency's standard normal (words 8n + 3 and 8n + 4), and the rank of
    /// its largest member's share (word 8n + 5, ruling 100.3); words 8n + 6 and 8n + 7 are
    /// reserved (`planetary::belts::BeltDraws`). Belt slot 14 (`0xEE`), which no belt takes, holds
    /// a white dwarf's marks (P14.T28.d): its pollution mark, its debris disc's mark and the rank
    /// of the disc's span, words 112–114 (`planetary::hosts::white_dwarfs::WhiteDwarfDraws`).
    BELT_POPULATION: System = "belt.population";

    /// A belt's named member (P14.T21.c), keyed by the member: the rank of its component, its
    /// semi-major axis, eccentricity and inclination, its node, periapsis and mean anomaly, and
    /// its radius rank, words 0–7, and the growth-cap spread of the rank law's candidate of its
    /// sub-index, word 8 (ruling 100.4), one uniform each (`planetary::belts::MemberDraws`).
    BELT_MEMBER: Body = "belt.member";

    /// A system's cometary halo (P14.T21.d): the rank of its number of comets, word 0, one
    /// uniform; words 1–7 are reserved (`planetary::halo`).
    COMETARY_POPULATION: System = "cometary.population";

    // Plan 06's reference population (P06.T19.b), under the name and scope the "Plan 06" heading
    // reserves. Appended here, after plan 14's phase D, because the macro's order fixes `ALL`.

    /// The kick law's reference population and its test sample (P06.T19.b, T19.d), keyed by
    /// `ObjectKey::galaxy_item(i)` of sample i: its initial mass's rank, word 0; Reimers η's
    /// standard normal, words 1–2; the remnant's type and fallback marks, words 3 and 4, and its
    /// mass's standard normal, words 5–6; the kick score's eight tries, words 7–22; the stripped
    /// and kick-mode marks, words 23 and 24; the low mode's three normals, words 25–30; the kick's
    /// direction, words 31–32; the test-only toy binary's separation rank, word 33; words 34–63
    /// are reserved (`stellar::remnant::reference`).
    STELLAR_REFERENCE: Galaxy = "stellar.reference";

    // Plan 08: velocities, kicks and displaced objects (P08.T1). Appended here, after plan 06's
    // reference population, because the macro's order fixes `ALL`. `system.velocity` is plan 03's
    // reserved tag above, which plan 08 opens. Scope `System` tags are opened with
    // `ObjectKey::from(SystemId)`; `halo.kinematics` with `ObjectKey::galaxy_item(n)`, n the halo
    // component's item number (`HaloComponentKind::item`).

    /// A displaced or layer-E record's kind (alive, retained, a displaced class's remnant, runaway
    /// or walkaway), and layer D's runaway reduction: one mark per attempt (P08.T12.c).
    DISPLACED_KIND: System = "displaced.kind";

    /// A displaced or layer-E record's initial mass from its class's conditional table: one
    /// uniform per attempt (P08.T12.c).
    DISPLACED_MASS: System = "displaced.mass";

    /// A displaced or retained record's time since death, and its birth component: one uniform
    /// each per attempt (P08.T12.c).
    DISPLACED_DEATH: System = "displaced.death";

    /// A displaced record's formation radius in the mixed age bins: one uniform (P08.T12.c); a
    /// hypervelocity survivor's birth component, by the components' Type Ia rates: one mark
    /// (P09.T34.b).
    DISPLACED_BIRTH: System = "displaced.birth";

    /// The speed bin an unbound record's kick is drawn in, for the fastest classes: one mark
    /// (P08.T12.c); a hypervelocity survivor's population, slow or fast: one mark (P09.T34.b).
    DISPLACED_ORIGIN_BIN: System = "displaced.origin_bin";

    /// A ballistic runaway or walkaway's ejection: its speed's rank in its speed bin, word 0, and
    /// the kick's azimuth, word 1 (P08.T12.d); a hypervelocity survivor's launch speed's rank in
    /// its population, word 0 (P09.T34.b).
    RUNAWAY_SPEED: System = "runaway.speed";

    /// A runaway or walkaway's ejection age, among the quadrature's: one mark (P08.T12.c); a
    /// hypervelocity survivor's time since launch: one uniform (P09.T34.b).
    RUNAWAY_EJECTION: System = "runaway.ejection";

    /// A lesser halo progenitor's kinematics (P08.T3): its anisotropy β, uniform on 0.3–0.7, word
    /// 0; its net rotation, uniform on ±0.25 `v_c`, word 1.
    HALO_KINEMATICS: Galaxy = "halo.kinematics";

    // Plan 09: large features (phase 1, P09.T3–T4). A feature cell's candidate count is drawn on
    // one `Cell` tag per feature process, opened with `ObjectKey::cell(word)`, the word being the
    // `FeatureRef::object_word` of the cell's candidate 0 (Design note 23), so that processes
    // sharing a cell share no stream. A candidate's draws are `Feature` tags opened with
    // `ObjectKey::feature(FeatureRef::object_word())`.

    /// A feature cell's globular candidate count: one Poisson draw (P09.T3.b).
    FEATURE_CELL_GLOBULAR: Cell = "feature.cell.globular";

    /// A feature cell's candidate count of the old open clusters of the first sub-disc, 0.1–1
    /// Gyr: one Poisson draw (P09.T3.b).
    FEATURE_CELL_OPEN_CLUSTER_1: Cell = "feature.cell.open_cluster_1";

    /// As `feature.cell.open_cluster_1`, for the second sub-disc, 1–2 Gyr.
    FEATURE_CELL_OPEN_CLUSTER_2: Cell = "feature.cell.open_cluster_2";

    /// As `feature.cell.open_cluster_1`, for the third sub-disc, 2–4 Gyr.
    FEATURE_CELL_OPEN_CLUSTER_3: Cell = "feature.cell.open_cluster_3";

    /// As `feature.cell.open_cluster_1`, for the fourth sub-disc, 4–7 Gyr.
    FEATURE_CELL_OPEN_CLUSTER_4: Cell = "feature.cell.open_cluster_4";

    /// As `feature.cell.open_cluster_1`, for the fifth sub-disc, 7–10 Gyr.
    FEATURE_CELL_OPEN_CLUSTER_5: Cell = "feature.cell.open_cluster_5";

    /// A feature cell's nursery candidate count: one Poisson draw (P09.T3.b).
    FEATURE_CELL_NURSERY: Cell = "feature.cell.nursery";

    /// A feature cell's cloud candidate count: one Poisson draw (P09.T3.b).
    FEATURE_CELL_CLOUD: Cell = "feature.cell.cloud";

    /// A feature candidate's position: three words, x, y and z (P09.T3.b).
    FEATURE_POSITION: Feature = "feature.position";

    /// A feature candidate's acceptance: one mark (P09.T3.b).
    FEATURE_ACCEPT: Feature = "feature.accept";

    /// An old open cluster's marks: its age and the age's acceptance mark, its initial mass, its
    /// half-mass radius, concentration and metallicity (P09.T4.a).
    FEATURE_OPEN_CLUSTER: Feature = "feature.open_cluster";

    /// A nursery's marks: its age, mass, bound mark, embedded duration, dissolution age,
    /// expansion speed, age spread, efficiency, metallicity and bubble interior (P09.T4.b).
    FEATURE_NURSERY: Feature = "feature.nursery";

    /// A cloud's marks: its mass (P09.T4.c).
    FEATURE_CLOUD: Feature = "feature.cloud";

    /// A cluster's bulk velocity: the population's velocity law at its position (P09.T4.a).
    FEATURE_VELOCITY: Feature = "feature.velocity";

    // Plan 13: brown dwarfs and rogue planets (P13.T1, T6). Appended after plan 09, because the
    // macro's order fixes `ALL`. The substellar layers' position, acceptance and age draws reuse
    // plan 03's candidate tags, which are keyed by the ID and so by its layer (Design note 11).

    /// A brown dwarf's or rogue planet's mass: one uniform through the layer's own mass function,
    /// opened with `ObjectKey::from(SystemId)` (P13.T1, Design note 11).
    SUBSTELLAR_MASS: System = "substellar.mass";

    /// Reserved and unused: interstellar comets and asteroids made real around a ship, keyed by a
    /// cell's word. Only their mean density exists (P13.T6,
    /// [`interstellar_small_body_density`](crate::galaxy::substellar::interstellar_small_body_density)).
    INTERSTELLAR_SMALL_BODIES: Cell = "interstellar.small_bodies";

    // Plan 14, phase C: atmospheres (P14.T13), under the name and scope the "Plan 14" heading
    // reserves. Appended here, after plan 13's entries, because the macro's order fixes `ALL`.

    /// A planet's volatile inventory (P14.T13.a): the ranks of its water, carbon and nitrogen as
    /// log-normal multiples of Earth's per unit mass, words 0–2, one uniform each; the ranks of its
    /// sulphur, chlorine and mantle ΔIW, words 3–5, one uniform each, read by their numbers
    /// (P14.T50.a); words 6–7 are reserved (`planetary::derive::atmosphere::VolatileDraws`).
    PLANET_VOLATILES: Body = "planet.volatiles";

    // Plan 09, phases 2 and 3 (P09.T7–T13), appended after plan 14's atmospheres: a globular's
    // marks and every cluster's own marks are `Feature` tags opened like phase 1's; a member's
    // draws are `System` tags opened with `ObjectKey::from(SystemId)` of its member ID (Design
    // note 23).

    /// A globular's marks: part, origin, mass, half-mass radius, core, metallicity and age
    /// (P09.T12.b).
    FEATURE_GLOBULAR: Feature = "feature.globular";

    /// A cluster's own marks: the depleted slope's scatter, the cusp's slope and the iron-spread
    /// mark (P09.T9.a, T9.d and T9.h).
    FEATURE_CLUSTER: Feature = "feature.cluster";

    /// A member's primary's initial mass, and a remnant class's redraws: one uniform per attempt
    /// (P09.T10).
    MEMBER_MASS: System = "member.mass";

    /// A member's internal velocity: three normals (P09.T10). Named in plan 09's Provides.
    MEMBER_VELOCITY: System = "member.velocity";

    /// A second-population member's enrichment and a spread cluster's iron offset (P09.T9.h).
    MEMBER_ABUNDANCE: System = "member.abundance";

    // Plan 09, phase 4 (P09.T18–T19), appended after phases 2 and 3: a Type Ia entry's draws are
    // `System` tags opened with `ObjectKey::from(SystemId)` of its catalogue system ID (Design
    // note 23); the explosion's event tag is backed by an `Event` tag.

    /// A Type Ia progenitor's delay-first draw: its component, its age, its channel, its masses
    /// and its time of explosion (P09.T18.b, `IaProgenitor::draw`). The class's candidates draw
    /// with `IaProgenitor::draw_in`, whose component is their site's pick, so their word 0 is
    /// unread (P09.T34.a).
    CLASS_TYPE_IA_PROGENITOR: System = "class.type_ia.progenitor";

    /// What a Type Ia leaves: the surviving donor's population and speed, two words (P09.T18.c,
    /// `IaLeftover::draw`).
    CLASS_TYPE_IA_LEFTOVER: System = "class.type_ia.leftover";

    /// The one-shot explosion of a supernova catalogue entry, behind event tag 0x0202 (P09.T19.a).
    CLASS_EV_SUPERNOVA: Event = "class.ev.supernova";

    // Plan 09, phase 5 (P09.T21–T22), appended after phase 4: a nested cell's count is a
    // `Cell` tag opened with `ObjectKey::cell(word)`, the word the member ID of the cell's
    // candidate 0 in its band (Design note 23); a candidate's draws are `System` tags keyed by its
    // member ID; the feature-level list's draws are `Feature` tags keyed by the feature's word.

    /// A nested cell's candidate count in one band: one Poisson draw (P09.T21).
    MEMBER_CELL: Cell = "member.cell";

    /// A nested candidate's position in its cell: three uniforms, x, y and z (P09.T21).
    MEMBER_POSITION: System = "member.position";

    /// A nested candidate's class pick, or its rejection: one mark (P09.T21).
    MEMBER_ACCEPT: System = "member.accept";

    /// A feature-level list's counts: one Poisson draw per class, each at its class's own word
    /// offset (P09.T22).
    MEMBER_LIST: Feature = "member.list";

    /// A feature-level list member's position: three uniforms per member, at its class's and its
    /// number's word offset (P09.T22).
    MEMBER_LIST_POSITION: Feature = "member.list_position";

    // Plan 09, phase 6 (P09.T24–T25), appended after phase 5: a centre member's draws are
    // `System` tags keyed by its centre member ID (Design note 23), which P09.T27 opens.

    /// A centre member's velocity from its tracer's distribution function: an isotropic
    /// direction (two words), then two words per attempt, the proposal's uniform and the mark
    /// (P09.T24.c, `DistributionFunction::draw_velocity`).
    CENTRE_VELOCITY: System = "centre.velocity";

    /// A centre member's orbit marks: the inclination's mark, then the retrograde reversal's, both
    /// always drawn (P09.T25, `OrbitMarks::apply`).
    CENTRE_MARKS: System = "centre.marks";

    /// A centre member's age in its component's span: one uniform (P09.T27).
    CENTRE_AGE: System = "centre.age";

    /// A centre member's primary's initial mass, and a remnant class's redraws: six words per
    /// attempt, the mass, a mark and a pair's systemic velocity, as `member.mass` (P09.T27).
    CENTRE_MASS: System = "centre.mass";

    // Plan 10: the global list's streams and dwarf cores. Every tag has scope `Galaxy`. An
    // orphan's draws are keyed by `ObjectKey::galaxy_item` of its place among the orphans, and a
    // dwarf's by its progenitor number, `6 + j` (plan 02's `ProgenitorKind::number`), so that
    // neither moves when the count of streams before it changes (P10.T3, as built).

    /// The number of orphan streams: one Poisson draw on `ObjectKey::galaxy()` (P10.T3.b).
    STREAM_ORPHAN_COUNT: Galaxy = "stream.orphan.count";

    /// An orphan's marks: its mass, its dissolution time's share of the stripping time, its age
    /// (one word each) and its [Fe/H] (two words) (P10.T3.b).
    STREAM_ORPHAN_MARKS: Galaxy = "stream.orphan.marks";

    /// An orphan progenitor's orbit, redrawn on the one stream: each attempt at its own fixed
    /// block of words, its radius and direction (three words) then its velocity (P10.T3.b).
    STREAM_ORPHAN_ORBIT: Galaxy = "stream.orphan.orbit";

    /// A recent dwarf progenitor's argument of pericentre, which plan 02's orbit leaves undrawn:
    /// one word (P10.T3.c).
    DWARF_ORBIT: Galaxy = "dwarf.orbit";

    /// A recent dwarf progenitor's share of its bound mass lost at each pericentre: one word
    /// (P10.T3.c, Design note 11).
    DWARF_STRIPPING: Galaxy = "dwarf.stripping";

    // Plan 14, phase C and E: rotation and the surface seed (P14.T14, T23), under the names and
    // scopes of the "Plan 14" heading above. Appended here, after plan 10's entries, because the
    // macro's order fixes `ALL`.

    /// A planet's, moon's or dwarf planet's spin (P14.T14.a), keyed by the body: the ranks of its
    /// primordial period and of its obliquity, words 0 and 1, one open uniform each, then its
    /// pole's azimuth about its orbit's normal and its rotation phase at the epoch, words 2 and 3,
    /// one uniform each; words 4–7 are reserved (`planetary::derive::rotation::SpinDraws`).
    PLANET_SPIN: Body = "planet.spin";

    /// A body's surface seed (P14.T23), keyed by the body: word 0, the seed itself, which no
    /// other property reads, so that no change to the derivation moves a map
    /// (`planetary::hooks::seed`). Server-only: no wire type carries it (the rendering plans'
    /// R04, "a detail seed on the wire, the surface seed off it").
    BODY_SURFACE: Body = "body.surface";

    // Plan 11, P11.T2.d: brown-dwarf companions, under the name and scope the "Plan 11" heading
    // above reserves. Appended here, after plan 14's entries, because the macro's order fixes
    // `ALL`.

    /// A system's bound brown-dwarf companion (Design note 15), keyed by the system: whether it has
    /// one, one mark at word 64n of attempt n; then try r of its orbit, r = 0–8, at words 64n + 1 +
    /// 7r to 64n + 7 + 7r: the period window and period (one mark), the mass ratio, the
    /// eccentricity, the cosine of the inclination, the ascending node, the argument of periapsis
    /// and the mean anomaly at the epoch, one uniform each
    /// (`stellar::multiplicity::draw_hierarchy`).
    SYSTEM_SUBSTELLAR: System = "system.substellar";

    // Rendering plan R09: the surface generator (R09.T1.a). Its `surface.*` tags are the surface
    // crate's (`hyperion_surface::tags`); this one sits beside plan 14's `body.surface` in name and
    // scope, and is appended here, after plan 11's entries, because the macro's order fixes `ALL`.

    /// A body's detail seed (R09.T1.b's `planetary::hooks::detail_seed`), keyed by the body:
    /// word 0, the seed itself, which no other property reads. Sent to clients in the surface
    /// seed's place, it opens only the local synthesis's tags
    /// ([`DetailSeed::stream`](crate::rng::DetailSeed::stream)), and shares
    /// nothing with the surface seed but the universe seed (the rendering brainstorm's
    /// "Knowledge, and the surface seed"; R09, Design note 2).
    BODY_SURFACE_DETAIL: Body = "body.surface.detail";

    // Plan 14, phase K: the continental fraction (P14.T48.a), under the name and scope the "Plan
    // 14" heading above lists. Appended here, after R09's entry, because the macro's order fixes
    // `ALL`.

    /// A body's continental asymptote f∞ (P14.T48.a), keyed by the body: word 0, one open uniform
    /// u, f∞ = 0.2 + 0.5 u; words 1–7 are reserved
    /// (`planetary::hooks::figures::relief::continental_asymptote`).
    BODY_CONTINENTS: Body = "body.continents";

    // Plan 14, phase L: the host's abundances (P14.T50.a; decision-composition §1.11), under the
    // name and scope the "Plan 14" heading above lists. Appended here, after `body.continents`,
    // because the macro's order fixes `ALL`.

    /// A system's host abundances (P14.T50.a), keyed by the system, so that every body of it reads
    /// one value until plan 06 carries them on the star: word 0, the rank of the host's C/O, and
    /// word 1, that of its Mg/Si, one open uniform each; words 2–7 are reserved
    /// (`planetary::chem::AbundanceDraws`).
    SYSTEM_ABUNDANCES: System = "system.abundances";

    // Plan 09, phase 6 (P09.T30.a): the central black hole's own events, behind event tags 0x0200
    // and 0x0201 in plan 09's block, keyed through the event key with the black hole's ID as the
    // subject (Design note 23). Appended here, after plan 14's `system.abundances`, because the
    // macro's order fixes `ALL`.

    /// The central black hole's X-ray flares, behind event tag 0x0200 (P09.T30.a,
    /// `galaxy::features::centre::events::flares`).
    CENTRE_EV_FLARE: Event = "centre.ev.flare";

    /// The central black hole's tidal disruptions of stars, behind event tag 0x0201 (P09.T30.a,
    /// `galaxy::features::centre::events::disruptions`).
    CENTRE_EV_TIDAL_DISRUPTION: Event = "centre.ev.tidal_disruption";

    // Plan 06, P06.T28.b: the Vela-like glitch class, under the name and scope the "Plan 06"
    // heading above lists. Appended here, after plan 09's `centre.ev.tidal_disruption`, because the
    // macro's order fixes `ALL`.

    /// Whether a neutron star glitches as a Vela-like pulsar (P06.T28.b), keyed by the star's body:
    /// word 0, one mark decided against the Vela-like share
    /// (`stellar::events::glitches::is_vela_like_marked`), fixed for the star's life; words 1–7
    /// are reserved, for a per-star size index or characteristic size. Unlike the draw tags under
    /// the heading, it is not a member of `stellar::draws::StarDraws`, and word 0 is read whatever
    /// the kick loop's attempt.
    STAR_NS_GLITCH_CLASS: Body = "star.ns.glitch_class";

    // Plan 14, phase L: a small body's formation time (P14.T51.c), under the name and scope the
    // "Plan 14" heading above lists. Appended here, after plan 06's `star.ns.glitch_class`,
    // because the macro's order fixes `ALL`.

    /// A body's formation time `t_f` (P14.T51.c), keyed by the body, for every body that is
    /// neither a planet nor a giant-impact moon, whose crust's thermal history reads it: word 0,
    /// one open uniform, its place in its window; words 1–7 are reserved
    /// (`planetary::hooks::crust::formation_time`).
    BODY_FORMATION: Body = "body.formation";

    // Plan 14, phase L (P14.T51.f): an airless body's exposed fraction of its cold traps, under the
    // name and scope the "Plan 14" heading above lists. Appended here, after P14.T51.c's
    // `body.formation`, because the macro's order fixes `ALL`.

    /// The share of a body's cold traps whose ice is exposed, `f_x` (P14.T51.f), keyed by the body:
    /// word 0, one open uniform, its log-uniform rank in [0.016, 0.45]; words 1–7 are reserved
    /// (`planetary::hooks::cold_traps::exposed_fraction`).
    BODY_COLD_TRAPS: Body = "body.cold_traps";

    // Plan 14, phase G (P14.T31.a): three of the five event tags the "Plan 14" heading above
    // lists, each behind its event tag in plan 06's block 0x0400–0x04FF; P14.T31.b adds
    // `body.storm` and `body.duststorm`, after `system.comet`. Appended here, after P14.T51.f's
    // `body.cold_traps`, because the macro's order fixes `ALL`.

    /// Impacts on a body (P14.T31.a), behind event tag 0x0400, keyed through the event key with the
    /// body's ID as the subject: Poisson bins of a Julian year (`planetary::events::impacts`).
    BODY_IMPACT: Event = "body.impact";

    /// Volcanic eruptions on a body (P14.T31.a), behind event tag 0x0401, keyed through the event
    /// key with the body's ID as the subject: Poisson bins of a week
    /// (`planetary::events::eruptions`).
    BODY_ERUPTION: Event = "body.eruption";

    /// The perihelion passages of a system's long-period comets (P14.T31.a), behind event tag
    /// 0x0404, keyed through the event key with the system's ID as the subject: Poisson bins of a
    /// Julian year (`planetary::events::comets`).
    SYSTEM_COMET: Event = "system.comet";

    // Plan 14, phase G (P14.T31.b): the last two of the five event tags the "Plan 14" heading
    // above lists, each behind its event tag in plan 06's block 0x0400–0x04FF. Appended here,
    // after P14.T31.a's `system.comet`, because the macro's order fixes `ALL`.

    /// The great storms of a giant planet (P14.T31.b), behind event tag 0x0402, keyed through the
    /// event key with the body's ID as the subject: a monotone phase of the orbital period
    /// (`planetary::events::storms`).
    BODY_STORM: Event = "body.storm";

    /// The global dust storms of a dry, thin-aired planet (P14.T31.b), behind event tag 0x0403,
    /// keyed through the event key with the body's ID as the subject: a monotone phase of the
    /// orbital period with a skip, held to the perihelion season
    /// (`planetary::events::dust_storms`).
    BODY_DUSTSTORM: Event = "body.duststorm";

    // Plan 09, phase 4 (P09.T17): the supernova test's explosion energy, which plan 09's Provides
    // names with scope `System`, read on every side of the carve-out. Appended here, after
    // P14.T31.b's `body.duststorm`, because the macro's order fixes `ALL`.

    /// A supernova's kinetic energy (P09.T17, `DeathMarks`), opened with
    /// `ObjectKey::from(SystemId)` of the system whose star explodes: word 0, one uniform, the
    /// energy's rank in its death's law (`ExplosionEnergy::from_uniform`, or
    /// `ExplosionEnergy::electron_capture_from_uniform` for an electron-capture supernova and
    /// `ExplosionEnergy::iax_from_uniform` for a Type Iax); words 1–7 are reserved.
    SNR_ENERGY: System = "snr.energy";

    // Plan 09, phase 7 (P09.T32): the catalogue-class grid's candidate count, shared by every
    // class, since a class cell's word carries its class (Design note 23). Each class adds its
    // candidates' own `System` tags under `class.` in its own task. Appended here, after
    // P09.T17's `snr.energy`, because the macro's order fixes `ALL`.

    /// A catalogue-class cell's candidate count (P09.T32, `CatalogueClassCell`), opened with
    /// `ObjectKey::cell(CatalogueCellKey::word())`, the raw ID of the cell's candidate 0 with its
    /// index and member zeroed: one Poisson draw from word 0, of mean the class's bound × the
    /// cell's volume (`Stream::poisson`: no word at a mean of 0, one below 10, two per attempt
    /// from 10).
    CLASS_CELL: Cell = "class.cell";

    // Plan 10 (P10.T7.a): a dwarf core's mean metallicity, under the "Plan 10" heading's rule of
    // keys. Appended here, after P09.T32's `class.cell`, because the macro's order fixes `ALL`.

    /// A dwarf core's offset of its mean \[Fe/H\] from Kirby et al. 2013's eq. 4: one normal draw
    /// of 0.17 dex, two words, keyed by `ObjectKey::galaxy_item` of its progenitor's number, `6 +
    /// j`, as the progenitor's other draws are (P10.T7.a).
    DWARF_CORE_METALLICITY: Galaxy = "dwarf.core.metallicity";

    // Plan 10, P10.T5: the particle spray, under the "Plan 10" heading's rule (scope `Galaxy`),
    // keyed by `ObjectKey::galaxy_item` of the stream's number (Design note 14). Appended here,
    // after P09.T32's `class.cell`, because the macro's order fixes `ALL`.

    /// A stream's release schedule (P10.T5.a, `global_list::spray::ReleaseSchedule`): word `i`, one
    /// uniform, where release `i` falls inside its stratum of the tube's mass.
    STREAM_SPRAY_RELEASE: Galaxy = "stream.spray.release";

    /// A stream's release offsets (P10.T5.b, `global_list::spray::Spray`): words `4t` to `4t + 3`
    /// for tracer `t`, one uniform each, the ranks of its `k_r`, `k_vφ`, `k_z` and `k_vz` in their
    /// cut Gaussians (Fardal, Huang and Weinberg 2015).
    STREAM_SPRAY_OFFSETS: Galaxy = "stream.spray.offsets";

    // Plan 10, P10.T6.b: a tube's gap noise, under the "Plan 10" heading's rule (scope `Galaxy`),
    // keyed by `ObjectKey::galaxy_item` of the stream's number (Design note 14). Appended here,
    // after P10.T5's spray, because the macro's order fixes `ALL`.

    /// A stream's gap noise (P10.T6.b, `global_list::tube::TubeTable::noise`, Design note 8):
    /// words `2k` and `2k + 1`, a Box–Muller pair whose first normal is the noise's node `k` along
    /// ψ, from the trailing arm's tip.
    STREAM_TUBE_GAPS: Galaxy = "stream.tube.gaps";

    // Plan 10, P10.T7.b: a dwarf core's members, placed by plan 09's machinery on its `member.*`
    // tags and keyed by their `DwarfCoreMemberId` (Design note 14), with scope `System`, beside
    // the "Plan 10" heading's `Galaxy` tags. Appended here, after P10.T6.b's gaps, because the
    // macro's order fixes `ALL`.

    /// A dwarf core member's age, by the inverse transform of its core's star formation history:
    /// word `k`, one uniform, for attempt `k` of its star's draw (P10.T7.b).
    DWARF_CORE_AGE: System = "dwarf.core.age";

    /// A dwarf core member's offset of its \[Fe/H\] from its core's mean, in units of the core's
    /// spread: one normal draw, two words (P10.T7.b).
    DWARF_CORE_ABUNDANCE: System = "dwarf.core.abundance";

    // Plan 10, P10.T8: a stream's members, keyed by their `StreamMemberId` (Design note 14), with
    // scope `System`, beside the "Plan 10" heading's `Galaxy` tags; their initial masses are on
    // plan 09's `member.mass`. Appended here, after P10.T7.b's, because the macro's order fixes
    // `ALL`.

    /// A dwarf's stream member's age, by the inverse transform of its dwarf's history: word `k`,
    /// one uniform, for attempt `k` of its star's draw (P10.T8.a). A globular's stream's members
    /// take its cluster's age and read none.
    STREAM_MEMBER_AGE: System = "stream.member.age";

    /// A dwarf's stream member's offset of its \[Fe/H\] from its dwarf's mean, in units of the
    /// dwarf's spread: one normal draw, two words (P10.T8.a).
    STREAM_MEMBER_ABUNDANCE: System = "stream.member.abundance";

    /// A tube cell's member count in a band (P10.T8.b), opened with `ObjectKey::cell` of the raw
    /// ID of the cell's member 0 in the band (Design note 14): one Poisson draw from word 0.
    STREAM_CELL: Cell = "stream.cell";

    /// A stream member's place in its tube cell (P10.T8.b): three uniforms, its along coordinate
    /// in its along cell, then its two across coordinates' ranks in their truncated normals.
    STREAM_MEMBER_POSITION: System = "stream.member.position";

    /// A stream member's velocity about its tube's mean (P10.T8.c): a Box–Muller pair and the
    /// first normal of a second, four words, along the tube's local tangent, normal and binormal.
    STREAM_MEMBER_VELOCITY: System = "stream.member.velocity";
    // Plan 09, phase 7 (P09.T33.a): a core-collapse candidate's draws, `System` tags under
    // `class.core_collapse.`, one per property group, opened with `ObjectKey::from(SystemId)` of
    // the candidate's ID, its member 0 (Design note 23). Its primary's own draws are plan 06's
    // `star.*` tags, keyed by its body 0 at attempt 0, and its explosion's energy `snr.energy`.
    // Appended after P10.T7.a's `dwarf.core.metallicity`, because the macro's order fixes `ALL`.

    /// A core-collapse candidate's site: words 0–2 its position in its 512 ly cell, x, y and z,
    /// and word 3 the mark that thins it on the young field's density and picks its density
    /// component (P09.T33.a).
    CLASS_CORE_COLLAPSE_SITE: System = "class.core_collapse.site";

    /// A core-collapse candidate's primary's initial mass, in band E: one word (P09.T33.a).
    CLASS_CORE_COLLAPSE_MASS: System = "class.core_collapse.mass";

    /// A core-collapse candidate's \[Fe/H\]: one normal of its component's distribution at its site
    /// (P09.T33.a).
    CLASS_CORE_COLLAPSE_METALLICITY: System = "class.core_collapse.metallicity";

    /// A core-collapse candidate's death: word 0 a uniform that places T in the field's thinning
    /// interval, word 1 the mark that thins it on its component's death rate (P09.T33.a).
    CLASS_CORE_COLLAPSE_DEATH: System = "class.core_collapse.death";

    /// A core-collapse candidate's velocity at its site, galactic: plan 08's draw of its
    /// component's law, four words per attempt of the escape cut (P09.T33.a); from 27 a runaway's
    /// or a walkaway's, its displaced class's law, as plan 08's members of the class draw theirs
    /// (P09.T33.b).
    CLASS_CORE_COLLAPSE_VELOCITY: System = "class.core_collapse.velocity";

    // Plan 09, phase 7 (P09.T34.a): a Type Ia candidate's draws beside phase 4's
    // `class.type_ia.progenitor` and `class.type_ia.leftover`, `System` tags under
    // `class.type_ia.`, opened with `ObjectKey::from(SystemId)` of the candidate's ID, its member 0
    // (Design note 23). Appended after P09.T33.a's `class.core_collapse.velocity`, because the
    // macro's order fixes `ALL`.

    /// A Type Ia candidate's site: words 0–2 its position in its 512 ly cell, x, y and z, and word
    /// 3 the mark that thins it on the galaxy's Type Ia density and picks its density component
    /// (P09.T34.a).
    CLASS_TYPE_IA_SITE: System = "class.type_ia.site";

    /// A Type Ia candidate's velocity at its site, galactic: plan 08's draw of its component's
    /// law, four words per attempt of the escape cut (P09.T34.a).
    CLASS_TYPE_IA_VELOCITY: System = "class.type_ia.velocity";

    /// A Type Ia entry's survivor's direction of flight from the site, in the progenitor's frame:
    /// two words, an isotropic direction (P09.T34.a).
    CLASS_TYPE_IA_SURVIVOR: System = "class.type_ia.survivor";

    // Plan 11, P11.T8.a: an accreting white dwarf candidate's draws, `System` tags under
    // `class.awd.` (the plan's `class.awd`, one per property group, as P09.T33.a's are), opened
    // with `ObjectKey::from(SystemId)` of the candidate's ID, its member 0 (Design note 23). The
    // fast and the slow hosts share them; their IDs differ in the class field. Its two stars'
    // own draws are plan 06's `star.*` tags, keyed by bodies 0 and 1 at attempt 0. And the event
    // key of plan 11's `0x0300 NOVA`. Appended after P09.T34.a's `class.type_ia.survivor`, because
    // the macro's order fixes `ALL`.

    /// An accreting white dwarf candidate's site: words 0–2 its position in its 512 ly cell, x, y
    /// and z, and word 3 the mark that thins it on the class's density and picks its density
    /// component (P11.T8.a).
    CLASS_AWD_SITE: System = "class.awd.site";

    /// An accreting white dwarf candidate's scan marks: word 0 the rank of its nova recurrence
    /// period on its class's side of L, word 1 the rank of its white dwarf's mass, word 2 the
    /// place of its nova clock's origin in one period (P11.T8.a).
    CLASS_AWD_RECURRENCE: System = "class.awd.recurrence";

    /// An accreting white dwarf candidate's velocity at its site, galactic: plan 08's draw of its
    /// component's law, four words per attempt of the escape cut (P11.T8.a).
    CLASS_AWD_VELOCITY: System = "class.awd.velocity";

    /// An accreting white dwarf candidate's binary now: word 0 its donor's kind, word 1 the rank of
    /// its period, word 2 that of its donor's mass, words 3–5 its orbit's cosine of inclination,
    /// ascending node and argument of periapsis, word 6 its mean anomaly at the epoch (P11.T8.a).
    CLASS_AWD_BINARY: System = "class.awd.binary";

    /// An accreting white dwarf candidate's history: the ranks of its primary's initial mass
    /// (word 0), its donor's initial mass (word 1) and its age (word 2) (P11.T8.a).
    CLASS_AWD_HISTORY: System = "class.awd.history";

    /// An accreting white dwarf candidate's \[Fe/H\]: one normal of its component's distribution
    /// at its site and age (P11.T8.a).
    CLASS_AWD_METALLICITY: System = "class.awd.metallicity";

    /// The event key of an accreting white dwarf's novae (plan 11's `0x0300 NOVA`, P11.T8.a): a
    /// monotone phase at its recurrence period on its white dwarf, body 0.
    BINARY_EV_NOVA: Event = "binary.ev.nova";

    // Plan 09, phase 7 (P09.T43): a luminous-blue-variable candidate's draws, `System` tags under
    // `class.lbv.`, one per property group, opened with `ObjectKey::from(SystemId)` of the
    // candidate's ID, its member 0 (Design note 23). Its primary's own draws are plan 06's `star.*`
    // tags, keyed by its body 0 at attempt 0. Appended after P11.T8.a's `binary.ev.nova`,
    // because the macro's order fixes `ALL`.

    /// A luminous-blue-variable candidate's site, its position at the epoch: words 0–2 its
    /// position in its 4,096 ly cell, x, y and z, and word 3 the mark that thins it on the young
    /// field's density and picks its density component (P09.T43).
    CLASS_LBV_SITE: System = "class.lbv.site";

    /// A luminous-blue-variable candidate's primary's initial mass: word 0 the mark that picks
    /// the sampler's node, word 1 the uniform that places the mass among the node's (P09.T43).
    CLASS_LBV_MASS: System = "class.lbv.mass";

    /// A luminous-blue-variable candidate's age at the epoch: word 0 the uniform that places it
    /// among the node's ages, word 1 the mark that thins it on its component's age density
    /// (P09.T43).
    CLASS_LBV_AGE: System = "class.lbv.age";

    /// A luminous-blue-variable candidate's \[Fe/H\]: one normal of its component's distribution at
    /// its site and age (P09.T43).
    CLASS_LBV_METALLICITY: System = "class.lbv.metallicity";

    /// A luminous-blue-variable candidate's velocity at its site, galactic: plan 08's draw of its
    /// component's law, four words per attempt of the escape cut (P09.T43).
    CLASS_LBV_VELOCITY: System = "class.lbv.velocity";

    // Plan 11, P11.T8.c: a stellar merger candidate's draws, `System` tags under `class.merger.`
    // (the plan's `class.merger`, one per property group, as P11.T8.a's are), opened with
    // `ObjectKey::from(SystemId)` of the candidate's ID, its member 0 (Design note 23). Its two
    // stars' own draws are plan 06's `star.*` tags, keyed by bodies 0 and 1 at attempt 0. Its
    // luminous red nova's event tag is P11.T9's. Appended after P09.T43's `class.lbv.velocity`,
    // because the macro's order fixes `ALL`.

    /// A stellar merger candidate's site, its position at the epoch: words 0–2 its position in
    /// its 4,096 ly cell, x, y and z, and word 3 the mark that thins it on the class's density and
    /// picks its density component (P11.T8.c).
    CLASS_MERGER_SITE: System = "class.merger.site";

    /// A stellar merger candidate's time: word 0 the place of its merger time T in the source
    /// horizon, word 1 the rank of its system's age at the epoch in its component's law
    /// (P11.T8.c).
    CLASS_MERGER_TIME: System = "class.merger.time";

    /// A stellar merger candidate's \[Fe/H\]: one normal of its component's distribution at its
    /// site and age (P11.T8.c).
    CLASS_MERGER_METALLICITY: System = "class.merger.metallicity";

    /// A stellar merger candidate's pair: word 0 its primary's layer, word 1 the rank of its
    /// primary's initial mass in the layer's band, word 2 the rank of its mass ratio (P11.T8.c).
    CLASS_MERGER_MASS: System = "class.merger.mass";

    /// A stellar merger candidate's velocity at its site, galactic: plan 08's draw of its
    /// component's law, four words per attempt of the escape cut (P11.T8.c).
    CLASS_MERGER_VELOCITY: System = "class.merger.velocity";

    /// A stellar merger candidate's orbit before the merger: words 0–2 its cosine of inclination,
    /// ascending node and argument of periapsis, word 3 its mean anomaly at the epoch (P11.T8.c).
    CLASS_MERGER_BINARY: System = "class.merger.binary";

    // Plan 11, P11.T8.d: a neutron-star merger candidate's draws, `System` tags under
    // `class.nsm.` (the plan's `class.nsm`, one per property group), opened with
    // `ObjectKey::from(SystemId)` of the candidate's ID, its member 0 (Design note 23). Its two
    // progenitors' own draws are plan 06's `star.*` tags, keyed by bodies 0 and 1 at attempt 0. Its
    // kilonova's event tag is P11.T9's. Appended after P11.T8.c's `class.merger.binary`, because
    // the macro's order fixes `ALL`.

    /// A neutron-star merger candidate's site, its position at the epoch: words 0–2 its position
    /// in its 4,096 ly cell, x, y and z, and word 3 the mark that thins it on the class's density
    /// and picks its density component (P11.T8.d).
    CLASS_NSM_SITE: System = "class.nsm.site";

    /// A neutron-star merger candidate's time: word 0 the place of its merger time T in the source
    /// horizon, word 1 the rank of its system's age at the epoch in its component's law
    /// (P11.T8.d).
    CLASS_NSM_TIME: System = "class.nsm.time";

    /// A neutron-star merger candidate's \[Fe/H\]: one normal of its component's distribution at
    /// its site and age (P11.T8.d).
    CLASS_NSM_METALLICITY: System = "class.nsm.metallicity";

    /// A neutron-star merger candidate's pair: word 0 its kind, words 1 and 2 the ranks of its
    /// primary's and its secondary's masses at the merger, words 3 and 4 those of their
    /// progenitors' initial masses (P11.T8.d).
    CLASS_NSM_MASS: System = "class.nsm.mass";

    /// A neutron-star merger candidate's velocity at its site, galactic: plan 08's draw of its
    /// component's law, four words per attempt of the escape cut (P11.T8.d).
    CLASS_NSM_VELOCITY: System = "class.nsm.velocity";

    /// A neutron-star merger candidate's orbit before the merger: words 0–2 its cosine of
    /// inclination, ascending node and argument of periapsis, word 3 its mean anomaly at the epoch
    /// (P11.T8.d).
    CLASS_NSM_BINARY: System = "class.nsm.binary";

    // Plan 14, P14.T28.e: a neutron star's second-generation planets, under the `planet.secondgen`
    // name the "Plan 14" heading reserves. Appended after P11.T8.d's `class.nsm.binary`, because
    // the macro's order fixes `ALL`.

    /// A neutron star's second-generation system (P14.T28.e): its mark, the rank of its count,
    /// its plane's two uniforms, and its bodies' axes' and masses' ranks, words 0–9 of orbit host
    /// h's block from word 16h; words 10–15 are reserved
    /// (`planetary::hosts::second_generation::SecondGenerationDraws`).
    PLANET_SECONDGEN: System = "planet.secondgen";

    // Plan 11, P11.T8.b: an X-ray binary candidate's draws, `System` tags under `class.xrb.` (the
    // plan's `class.xrb`, one per property group), opened with `ObjectKey::from(SystemId)` of the
    // candidate's ID, its member 0 (Design note 23). Its two stars' own draws are plan 06's
    // `star.*` tags, keyed by bodies 0 and 1. No event tag: the transients' and the Be/X
    // outbursts' series are P11.T9's. Appended after P14.T28.e's `planet.secondgen`, because
    // the macro's order fixes `ALL`.

    /// An X-ray binary candidate's site: words 0–2 its position in its 512 ly cell, x, y and z,
    /// and word 3 the mark that thins it on the class's density and picks its density component,
    /// whose population gives its side, low-mass or high-mass (P11.T8.b).
    CLASS_XRB_SITE: System = "class.xrb.site";

    /// An X-ray binary candidate's kind on its side (word 0) and, for a low-mass transient, the
    /// rank of its outbursts' recurrence (word 1), an ultracompact host's drawn after its binary's
    /// marks, whose rate makes it one (P11.T8.b and its fix).
    CLASS_XRB_KIND: System = "class.xrb.kind";

    /// A high-mass X-ray binary candidate's recoil from its supernova: word 0 the rank of its
    /// speed, words 1–2 its isotropic direction, word 3 the rank of the years since (P11.T8.b).
    CLASS_XRB_RECOIL: System = "class.xrb.recoil";

    /// An X-ray binary candidate's velocity at its site, galactic: plan 08's draw of its
    /// component's law, four words per attempt of the escape cut (P11.T8.b).
    CLASS_XRB_VELOCITY: System = "class.xrb.velocity";

    /// An X-ray binary candidate's binary now, part of its scan marks: word 0 the rank of its
    /// compact star's mass, then by kind the ranks of its period, its donor's mass and its rate
    /// over the instability line (a low-mass host), of its period, eccentricity and Be star's mass
    /// (a Be/X host), or of its period, its donor's mass and its transfer rate (a supergiant host)
    /// (P11.T8.b).
    CLASS_XRB_BINARY: System = "class.xrb.binary";

    /// An X-ray binary candidate's orbit's orientation and phase: words 0–2 its cosine of
    /// inclination, ascending node and argument of periapsis, word 3 its mean anomaly at the
    /// epoch (P11.T8.b).
    CLASS_XRB_ORBIT: System = "class.xrb.orbit";

    /// An X-ray binary candidate's history: the rank of its compact star's progenitor's initial
    /// mass (word 0) and, for a low-mass host, of its donor's initial mass (word 1) and its age in
    /// its component's law (word 2) (P11.T8.b).
    CLASS_XRB_HISTORY: System = "class.xrb.history";

    /// An X-ray binary candidate's \[Fe/H\]: one normal of its component's distribution at its
    /// site and age (P11.T8.b).
    CLASS_XRB_METALLICITY: System = "class.xrb.metallicity";

    // Plan 11, P11.T9.b: the event keys of the binary events 0x0301–0x0306, one `Event` tag each
    // under `binary.ev.`, as P11.T8.a's `binary.ev.nova`. Appended after P11.T8.b's, because the
    // macro's order fixes `ALL`.

    /// The event key of a dwarf nova's outbursts (plan 11's `0x0301 DWARF_NOVA`, P11.T9.b): a
    /// monotone phase with a skip mark on its white dwarf, body 0.
    BINARY_EV_DWARF_NOVA: Event = "binary.ev.dwarf_nova";

    /// The event key of an X-ray transient's outbursts (plan 11's `0x0302 XRAY_TRANSIENT`,
    /// P11.T9.b): a monotone phase at its recurrence on its compact star, body 0.
    BINARY_EV_XRAY_TRANSIENT: Event = "binary.ev.xray_transient";

    /// The event key of a neutron star's Type I X-ray bursts (plan 11's `0x0303 XRAY_BURST`,
    /// P11.T9.b): a monotone phase at the ignition recurrence on the neutron star, body 0.
    BINARY_EV_XRAY_BURST: Event = "binary.ev.xray_burst";

    /// The event key of a Be/X-ray binary's giant (Type II) outbursts (plan 11's
    /// `0x0304 BEX_GIANT_OUTBURST`, P11.T9.b): Poisson bins on its neutron star, body 0.
    BINARY_EV_BEX_GIANT_OUTBURST: Event = "binary.ev.bex_giant_outburst";

    /// The event key of a stellar merger's luminous red nova (plan 11's `0x0305
    /// LUMINOUS_RED_NOVA`, P11.T9.b): one-shot, bin 0 and number 0, on the merged system.
    BINARY_EV_LUMINOUS_RED_NOVA: Event = "binary.ev.luminous_red_nova";

    /// The event key of a neutron-star merger's kilonova (plan 11's `0x0306 KILONOVA`, P11.T9.b):
    /// one-shot, bin 0 and number 0, on the merged system.
    BINARY_EV_KILONOVA: Event = "binary.ev.kilonova";

    // Plan 14, phase L (P14.T50.d): a gas envelope's formation draws, under the name and scope the
    // "Plan 14" heading above lists. Appended here, after P11.T9.b's `binary.ev.kilonova`, because
    // the macro's order fixes `ALL`.

    /// A gas envelope's formation draws (P14.T50.d), keyed by the body: the rank of its
    /// enrichment's log-normal scatter about the trend, word 0, and the rank of its solids' share
    /// of its carbon, nitrogen and oxygen, word 1, one open uniform each; words 2–7 are reserved
    /// (`planetary::chem::envelope_abundances::EnvelopeDraws`).
    BODY_ENVELOPE_FORMATION: Body = "body.envelope_formation";

    // Plan 14, phase E (P14.T26): a body's resource abundances, under the name and scope the
    // "Plan 14" heading above lists. Appended here, after P14.T50.d's `body.envelope_formation`,
    // because the macro's order fixes `ALL`.

    /// A body's resource abundances (P14.T26), keyed by the body: the rank of each resource's
    /// log-normal multiple, one open uniform per resource in `Resource::ALL`'s order, words 0–10;
    /// words 11–15 are reserved (`planetary::hooks::resources::ResourceDraws`).
    BODY_RESOURCES: Body = "body.resources";

    // Plan 11, P11.T6: the Type Ia explosion mark, under the name and scope the "Plan 11" heading
    // lists. Appended here, after P14.T26's `body.resources`, because the macro's order fixes
    // `ALL`.

    /// Whether a pair's pooled Type Ia candidate explodes (P11.T6): one mark at word 64n of
    /// attempt n, keyed by the star the pair's orbit brings in, below η of the candidate's delay
    /// bin and channel (`stellar::binary::ia::IaExplosionMark`).
    BINARY_IA_MARK: Body = "binary.ia_mark";

    // Plan 11, P11.T8.f: a feature member's recycled-object mark, a `System` tag opened with
    // `ObjectKey::from(SystemId)` of the member's ID, as plan 09's `member.*` tags are. Appended
    // after P11.T6's `binary.ia_mark`, because the macro's order fixes `ALL`.

    /// A feature member's recycled-object mark (P11.T8.f): word 0, a mark against its class's
    /// share of the recycled objects it may be, P09.T9.e's expected millisecond pulsars over a
    /// cluster's neutron stars or its blue stragglers over its binaries at the turn-off
    /// (`members::RecycledShares`); the other words are reserved.
    MEMBER_RECYCLED: System = "member.recycled";

    // Plan 09, phase 7 (P09.T33.b): a core-collapse candidate's ejection, beside P09.T33.a's
    // `class.core_collapse.*` tags above. Appended here, after P11.T8.f's `member.recycled`, because
    // the macro's order fixes `ALL`.

    /// A core-collapse candidate's ejection (P09.T33.b), keyed as its other `class.core_collapse.*`
    /// draws are: for a field candidate, word 0 the mark that picks whether it is a runaway, a
    /// walkaway or neither by its mass's shares, and word 1 the mark that picks its ejection age
    /// among its kind's, the channel with it; for a runaway's or a walkaway's candidate, word 0 the
    /// mark that picks its kind and ejection age among its class's at its mass, word 1 the rank of
    /// its ejection speed inside its class's speed bin, and word 2 its azimuth, which its class's
    /// velocity reads in the ballistic bins.
    CLASS_CORE_COLLAPSE_EJECTION: System = "class.core_collapse.ejection";

    // Rendering plan R15: the planet viewer's `RANDOMIZE`, a tool's draw of a real planet's inputs
    // that no generator opens. Appended here, after P09.T33.b's ejection, because the macro's order
    // fixes `ALL`.

    /// The planet viewer's `RANDOMIZE` (rendering plan R15, `planetary::viewer::draw_inputs`),
    /// opened with its draw seed as the stream's seed and `ObjectKey::galaxy_item(try)`: words
    /// 0–3 four uniforms that place a point by the galaxy's density, word 4 the planet picked of
    /// the system nearest it, word 5 the new `SEED`; every later word is reserved.
    VIEWER_DRAW: Galaxy = "viewer.draw";

    // Plan 09, P09.T43 at 31 (the carve-out's residuals): a luminous-blue-variable host's alive
    // mark, beside P09.T43's `class.lbv.*` tags above. Appended here, after R15's `viewer.draw`,
    // because the macro's order fixes `ALL`.

    /// A luminous-blue-variable host's alive mark (P09.T43, from generator version 31), keyed as
    /// its other `class.lbv.*` draws are: word 0 the mark that thins it on the grid's alive law at
    /// its mass against its node's bound (`lbv::AliveLaw`); the other words are reserved.
    CLASS_LBV_ALIVE: System = "class.lbv.alive";

    // Plan 11, P11.T8.b's fix at 32 (research-leans-51): a Be/X host's active mark, beside
    // P11.T8.b's `class.xrb.*` tags above. Appended here, after P09.T43's `class.lbv.alive`,
    // because the macro's order fixes `ALL`.

    /// A Be/X host's active mark (P11.T8.b's fix, from generator version 32), keyed as its other
    /// `class.xrb.*` draws are: word 0 the mark that decides whether its Be star's disc feeds
    /// giant outbursts, at `stellar::binary::events::BEX_ACTIVE_SHARE`; the other words are
    /// reserved.
    CLASS_XRB_ACTIVE: System = "class.xrb.active";
}

/// The registries beneath the game: the foundation's, the surface crate's and this one, in that
/// order, the order the `rng/tags` golden prints them in.
///
/// The assertion below holds them disjoint, and the game's registry, the fourth, asserts itself
/// disjoint from all three through this list (plan G03, T4), so a registry added beneath the game
/// joins both checks at once.
pub const REGISTRIES: [&[DomainTag]; 3] = [
    hyperion_base::rng::tags::ALL,
    hyperion_surface::tags::ALL,
    ALL,
];

/// Fails compilation if a tag's name or hash is in two of the [`REGISTRIES`].
const _: () = super::assert_registries_disjoint(&REGISTRIES);

#[cfg(test)]
mod tests {
    use super::*;

    /// The `const` assertion above, again at run time, so that a failure names the registries.
    #[test]
    fn registries_are_disjoint() {
        let registries = [
            ("hyperion_base::rng::tags", hyperion_base::rng::tags::ALL),
            ("hyperion_surface::tags", hyperion_surface::tags::ALL),
            ("hyperion_sim::rng::tags", ALL),
        ];
        for (i, (name, registry)) in registries.iter().enumerate() {
            for (other_name, other) in &registries[..i] {
                for tag in *registry {
                    assert!(
                        other
                            .iter()
                            .all(|o| o.name() != tag.name() && o.hash() != tag.hash()),
                        "{} of {name} is also in {other_name}",
                        tag.name()
                    );
                }
            }
        }
        assert!(hyperion_base::rng::tags::ALL.contains(&SELFTEST_STREAM));
    }

    /// R09's names are in the registries the disjointness assertion above lists, so it covers
    /// them: the nine `surface.*` tags in the surface crate's, `body.surface.detail` in this one.
    #[test]
    fn the_disjointness_check_covers_r09_s_names() {
        use hyperion_surface::tags as surface;
        let surface_tags = [
            surface::SURFACE_COARSE_PLATES,
            surface::SURFACE_COARSE_WARP,
            surface::SURFACE_COARSE_RELIEF,
            surface::SURFACE_COARSE_CRATER,
            surface::SURFACE_COARSE_EROSION,
            surface::SURFACE_RELIEF,
            surface::SURFACE_CHANNEL,
            surface::SURFACE_CHANNEL_BEND,
            surface::SURFACE_CRATER,
        ];
        for tag in surface_tags {
            assert!(surface::ALL.contains(&tag), "{}", tag.name());
            assert!(
                ALL.iter()
                    .all(|t| t.name() != tag.name() && t.hash() != tag.hash()),
                "{} clashes with a tag of this registry",
                tag.name()
            );
        }
        assert!(ALL.contains(&BODY_SURFACE_DETAIL));
        assert_eq!(BODY_SURFACE_DETAIL.name(), "body.surface.detail");
        assert_eq!(BODY_SURFACE_DETAIL.scope(), crate::rng::TagScope::Body);
        assert_ne!(BODY_SURFACE_DETAIL.hash(), BODY_SURFACE.hash());
    }

    #[test]
    fn no_two_tags_share_a_name_or_a_hash() {
        for (i, a) in ALL.iter().enumerate() {
            for b in &ALL[..i] {
                assert_ne!(a.name(), b.name());
                assert_ne!(a.hash(), b.hash(), "{} and {}", a.name(), b.name());
            }
        }
    }

    #[test]
    fn plan_06_registers_its_star_draw_tags_with_body_scope() {
        let star = [
            STAR_ETA,
            STAR_ROTATION,
            STAR_MAGNETISM,
            STAR_SPIN_AXIS,
            STAR_DISC_LIFETIME,
            STAR_STRIPPED,
            STAR_REMNANT_TYPE,
            STAR_REMNANT_FALLBACK,
            STAR_REMNANT_MASS,
            STAR_KICK_SCORE,
            STAR_KICK_MODE,
            STAR_KICK_LOW,
            STAR_KICK_DIRECTION,
            STAR_WD_ATMOSPHERE,
            STAR_WD_CARBON,
            STAR_WD_METALS,
            STAR_NS_SPIN,
            STAR_NS_FIELD,
            STAR_NS_GEOMETRY,
            STAR_NS_PHASE,
            STAR_BH_SPIN,
            STAR_NEBULA,
            STAR_NS_GLITCH_CLASS,
        ];
        for tag in star {
            assert_eq!(tag.scope(), crate::rng::TagScope::Body, "{}", tag.name());
            assert!(tag.name().starts_with("star."), "{}", tag.name());
            assert!(ALL.contains(&tag));
        }
    }

    #[test]
    fn plan_06_registers_the_system_metallicity_tag_with_system_scope() {
        assert_eq!(SYSTEM_METALLICITY.name(), "system.metallicity");
        assert_eq!(SYSTEM_METALLICITY.scope(), crate::rng::TagScope::System);
        assert!(ALL.contains(&SYSTEM_METALLICITY));
    }

    #[test]
    fn plan_07_registers_the_gas_parameter_tag() {
        assert_eq!(GAS_PARAMS.name(), "gas.params");
        assert_eq!(GAS_PARAMS.scope(), crate::rng::TagScope::Galaxy);
        assert!(ALL.contains(&GAS_PARAMS));
    }

    #[test]
    fn plan_07_registers_the_gas_noise_tag_after_its_parameters() {
        assert_eq!(GAS_NOISE.name(), "gas.noise");
        assert_eq!(GAS_NOISE.scope(), crate::rng::TagScope::Galaxy);
        let noise = ALL.iter().position(|t| *t == GAS_NOISE);
        let params = ALL.iter().position(|t| *t == GAS_PARAMS);
        assert_eq!(noise, params.map(|p| p + 1));
    }

    #[test]
    fn plan_14_registers_the_disc_tag_with_system_scope() {
        assert_eq!(PLANET_DISC.name(), "planet.disc");
        assert_eq!(PLANET_DISC.scope(), crate::rng::TagScope::System);
        assert!(ALL.contains(&PLANET_DISC));
    }

    #[test]
    fn plan_11_registers_its_hierarchy_tags_with_their_scopes() {
        use crate::rng::TagScope;
        let tags = [
            (SYSTEM_MULTIPLICITY, "system.multiplicity", TagScope::System),
            (BINARY_ORBIT, "binary.orbit", TagScope::Body),
            (BINARY_ORIENTATION, "binary.orientation", TagScope::Body),
            (BINARY_PHASE, "binary.phase", TagScope::Body),
            (BINARY_IA_MARK, "binary.ia_mark", TagScope::Body),
        ];
        for (tag, name, scope) in tags {
            assert_eq!(tag.name(), name);
            assert_eq!(tag.scope(), scope, "{name}");
            assert!(ALL.contains(&tag), "{name}");
        }
    }

    #[test]
    fn plan_14_registers_the_spacing_tag_with_system_scope() {
        assert_eq!(PLANET_SPACING.name(), "planet.spacing");
        assert_eq!(PLANET_SPACING.scope(), crate::rng::TagScope::System);
        assert!(ALL.contains(&PLANET_SPACING));
    }

    #[test]
    fn plan_14_registers_the_class_tag_with_system_scope() {
        assert_eq!(PLANET_CLASS.name(), "planet.class");
        assert_eq!(PLANET_CLASS.scope(), crate::rng::TagScope::System);
        assert!(ALL.contains(&PLANET_CLASS));
    }

    #[test]
    fn plan_14_registers_the_mass_tag_with_system_scope() {
        assert_eq!(PLANET_MASS.name(), "planet.mass");
        assert_eq!(PLANET_MASS.scope(), crate::rng::TagScope::System);
        assert!(ALL.contains(&PLANET_MASS));
    }

    #[test]
    fn plan_14_registers_the_placer_s_three_tags() {
        assert_eq!(PLANET_COUNT.name(), "planet.count");
        assert_eq!(PLANET_COUNT.scope(), crate::rng::TagScope::System);
        assert_eq!(PLANET_PLANE.name(), "planet.plane");
        assert_eq!(PLANET_PLANE.scope(), crate::rng::TagScope::System);
        assert_eq!(PLANET_ORBIT.name(), "planet.orbit");
        assert_eq!(PLANET_ORBIT.scope(), crate::rng::TagScope::Body);
        assert!(
            [PLANET_COUNT, PLANET_PLANE, PLANET_ORBIT]
                .iter()
                .all(|tag| ALL.contains(tag))
        );
    }

    #[test]
    fn plan_14_registers_the_second_generation_tag_with_system_scope() {
        assert_eq!(PLANET_SECONDGEN.name(), "planet.secondgen");
        assert_eq!(PLANET_SECONDGEN.scope(), crate::rng::TagScope::System);
        assert!(ALL.contains(&PLANET_SECONDGEN));
    }

    #[test]
    fn plan_14_registers_the_radius_tag_with_body_scope() {
        assert_eq!(PLANET_RADIUS.name(), "planet.radius");
        assert_eq!(PLANET_RADIUS.scope(), crate::rng::TagScope::Body);
        assert!(ALL.contains(&PLANET_RADIUS));
    }

    #[test]
    fn plan_14_registers_the_scatter_tag_with_body_scope() {
        assert_eq!(PLANET_SCATTER.name(), "planet.scatter");
        assert_eq!(PLANET_SCATTER.scope(), crate::rng::TagScope::Body);
        assert!(ALL.contains(&PLANET_SCATTER));
    }

    #[test]
    fn plan_14_registers_the_origin_tag_with_body_scope() {
        assert_eq!(PLANET_ORIGIN.name(), "planet.origin");
        assert_eq!(PLANET_ORIGIN.scope(), crate::rng::TagScope::Body);
        assert!(ALL.contains(&PLANET_ORIGIN));
    }

    #[test]
    fn plan_14_registers_the_volatiles_tag_with_body_scope() {
        assert_eq!(PLANET_VOLATILES.name(), "planet.volatiles");
        assert_eq!(PLANET_VOLATILES.scope(), crate::rng::TagScope::Body);
        assert!(ALL.contains(&PLANET_VOLATILES));
    }

    /// P14.T50.a's one new tag, keyed by the system, last in `ALL` when it was appended.
    #[test]
    fn plan_14_registers_the_abundances_tag_with_system_scope() {
        assert_eq!(SYSTEM_ABUNDANCES.name(), "system.abundances");
        assert_eq!(SYSTEM_ABUNDANCES.scope(), crate::rng::TagScope::System);
        let at = |tag| ALL.iter().position(|t| *t == tag);
        assert!(at(SYSTEM_ABUNDANCES) > at(BODY_CONTINENTS));
    }

    /// P14.T51.c's one new tag, appended after plan 06's `star.ns.glitch_class`.
    #[test]
    fn plan_14_registers_the_formation_tag_with_body_scope() {
        assert_eq!(BODY_FORMATION.name(), "body.formation");
        assert_eq!(BODY_FORMATION.scope(), crate::rng::TagScope::Body);
        let at = |tag| ALL.iter().position(|t| *t == tag);
        assert!(at(BODY_FORMATION) > at(STAR_NS_GLITCH_CLASS));
    }

    /// P14.T51.f's one new tag, keyed by the body, appended after P14.T51.c's.
    #[test]
    fn plan_14_registers_the_cold_traps_tag_with_body_scope() {
        assert_eq!(BODY_COLD_TRAPS.name(), "body.cold_traps");
        assert_eq!(BODY_COLD_TRAPS.scope(), crate::rng::TagScope::Body);
        let at = |tag| ALL.iter().position(|t| *t == tag);
        assert!(at(BODY_COLD_TRAPS) > at(BODY_FORMATION));
    }

    /// P14.T50.d's one new tag, keyed by the body, last in `ALL` when it was appended.
    #[test]
    fn plan_14_registers_the_envelope_formation_tag_with_body_scope() {
        assert_eq!(BODY_ENVELOPE_FORMATION.name(), "body.envelope_formation");
        assert_eq!(BODY_ENVELOPE_FORMATION.scope(), crate::rng::TagScope::Body);
        let at = |tag| ALL.iter().position(|t| *t == tag);
        assert!(at(BODY_ENVELOPE_FORMATION) > at(CLASS_NSM_BINARY));
    }

    /// P14.T26's one new tag, keyed by the body, last in `ALL` when it was appended.
    #[test]
    fn plan_14_registers_the_resources_tag_with_body_scope() {
        assert_eq!(BODY_RESOURCES.name(), "body.resources");
        assert_eq!(BODY_RESOURCES.scope(), crate::rng::TagScope::Body);
        let at = |tag| ALL.iter().position(|t| *t == tag);
        assert_eq!(
            at(BODY_RESOURCES),
            at(BODY_ENVELOPE_FORMATION).map(|i| i + 1)
        );
    }

    /// P14.T31.a's three event tags, in the order the "Plan 14" heading lists them, the last three
    /// of `ALL` when they were appended.
    #[test]
    fn plan_14_registers_its_first_event_tags_with_event_scope() {
        let at = |tag| ALL.iter().position(|t| *t == tag);
        let appended = [
            (BODY_IMPACT, "body.impact"),
            (BODY_ERUPTION, "body.eruption"),
            (SYSTEM_COMET, "system.comet"),
        ];
        for (tag, name) in appended {
            assert_eq!(tag.name(), name);
            assert_eq!(tag.scope(), crate::rng::TagScope::Event, "{name}");
            assert!(at(tag) > at(BODY_COLD_TRAPS), "{name}");
        }
        assert_eq!(at(BODY_ERUPTION), at(BODY_IMPACT).map(|i| i + 1));
        assert_eq!(at(SYSTEM_COMET), at(BODY_ERUPTION).map(|i| i + 1));
    }

    /// P14.T31.b's two event tags, in the order the "Plan 14" heading lists them, appended after
    /// P14.T31.a's `system.comet`.
    #[test]
    fn plan_14_registers_its_storm_tags_with_event_scope_after_the_comets() {
        let at = |tag| ALL.iter().position(|t| *t == tag);
        for (tag, name) in [
            (BODY_STORM, "body.storm"),
            (BODY_DUSTSTORM, "body.duststorm"),
        ] {
            assert_eq!(tag.name(), name);
            assert_eq!(tag.scope(), crate::rng::TagScope::Event, "{name}");
            assert!(at(tag) > at(SYSTEM_COMET), "{name}");
        }
        assert_eq!(at(BODY_STORM), at(SYSTEM_COMET).map(|i| i + 1));
        assert_eq!(at(BODY_DUSTSTORM), at(BODY_STORM).map(|i| i + 1));
    }

    #[test]
    fn plan_01_registers_its_two_tags() {
        assert_eq!(SELFTEST_STREAM.name(), "selftest.stream");
        assert_eq!(SELFTEST_STREAM.scope(), crate::rng::TagScope::SelfTest);
        assert_eq!(EVENT_SELFTEST.name(), "event.selftest");
        assert_eq!(EVENT_SELFTEST.scope(), crate::rng::TagScope::Event);
        // `selftest.stream` is the foundation's since the crate split, re-exported here.
        assert!(hyperion_base::rng::tags::ALL.contains(&SELFTEST_STREAM));
        assert!(ALL.contains(&EVENT_SELFTEST));
    }

    #[test]
    fn plan_06_registers_the_reference_tag_with_galaxy_scope() {
        assert_eq!(STELLAR_REFERENCE.name(), "stellar.reference");
        assert_eq!(STELLAR_REFERENCE.scope(), crate::rng::TagScope::Galaxy);
        assert!(ALL.contains(&STELLAR_REFERENCE));
    }

    #[test]
    fn plan_08_registers_its_tags_with_their_scopes() {
        let system = [
            DISPLACED_KIND,
            DISPLACED_MASS,
            DISPLACED_DEATH,
            DISPLACED_BIRTH,
            DISPLACED_ORIGIN_BIN,
            RUNAWAY_SPEED,
            RUNAWAY_EJECTION,
        ];
        for tag in system {
            assert_eq!(tag.scope(), crate::rng::TagScope::System, "{}", tag.name());
            assert!(ALL.contains(&tag));
        }
        assert_eq!(SYSTEM_VELOCITY.name(), "system.velocity");
        assert_eq!(SYSTEM_VELOCITY.scope(), crate::rng::TagScope::System);
        assert_eq!(HALO_KINEMATICS.name(), "halo.kinematics");
        assert_eq!(HALO_KINEMATICS.scope(), crate::rng::TagScope::Galaxy);
        assert!(ALL.contains(&HALO_KINEMATICS));
    }

    #[test]
    fn plan_09_registers_its_tags_with_their_scopes() {
        let cell = [
            FEATURE_CELL_GLOBULAR,
            FEATURE_CELL_OPEN_CLUSTER_1,
            FEATURE_CELL_OPEN_CLUSTER_2,
            FEATURE_CELL_OPEN_CLUSTER_3,
            FEATURE_CELL_OPEN_CLUSTER_4,
            FEATURE_CELL_OPEN_CLUSTER_5,
            FEATURE_CELL_NURSERY,
            FEATURE_CELL_CLOUD,
        ];
        for tag in cell {
            assert_eq!(tag.scope(), crate::rng::TagScope::Cell, "{}", tag.name());
            assert!(tag.name().starts_with("feature."));
            assert!(ALL.contains(&tag));
        }
        let feature = [
            FEATURE_POSITION,
            FEATURE_ACCEPT,
            FEATURE_OPEN_CLUSTER,
            FEATURE_NURSERY,
            FEATURE_CLOUD,
            FEATURE_VELOCITY,
            FEATURE_GLOBULAR,
            FEATURE_CLUSTER,
        ];
        for tag in [MEMBER_MASS, MEMBER_VELOCITY, MEMBER_ABUNDANCE] {
            assert_eq!(tag.scope(), crate::rng::TagScope::System, "{}", tag.name());
            assert!(ALL.contains(&tag));
        }
        for tag in feature {
            assert_eq!(tag.scope(), crate::rng::TagScope::Feature, "{}", tag.name());
            assert!(ALL.contains(&tag));
        }
        for (tag, scope) in [
            (CLASS_TYPE_IA_PROGENITOR, crate::rng::TagScope::System),
            (CLASS_TYPE_IA_LEFTOVER, crate::rng::TagScope::System),
            (CLASS_EV_SUPERNOVA, crate::rng::TagScope::Event),
        ] {
            assert_eq!(tag.scope(), scope, "{}", tag.name());
            assert!(tag.name().starts_with("class."));
            assert!(ALL.contains(&tag));
        }
        for (tag, name) in [
            (CENTRE_EV_FLARE, "centre.ev.flare"),
            (CENTRE_EV_TIDAL_DISRUPTION, "centre.ev.tidal_disruption"),
        ] {
            assert_eq!(tag.scope(), crate::rng::TagScope::Event, "{name}");
            assert_eq!(tag.name(), name);
            assert!(tag.name().starts_with("centre."));
            assert!(ALL.contains(&tag));
        }
    }

    /// Plan 09's tags of its supernova remnants and its catalogue classes' grid and candidates.
    #[test]
    fn plan_09_registers_its_class_tags_with_their_scopes() {
        // P09.T17: the explosion energy, the one tag plan 09's Provides names under `snr.`.
        assert_eq!(SNR_ENERGY.name(), "snr.energy");
        assert_eq!(SNR_ENERGY.scope(), crate::rng::TagScope::System);
        assert!(SNR_ENERGY.name().starts_with("snr."));
        assert!(ALL.contains(&SNR_ENERGY));
        // P09.T32: the class grid's candidate count, one `Cell` tag for every class.
        assert_eq!(CLASS_CELL.name(), "class.cell");
        assert_eq!(CLASS_CELL.scope(), crate::rng::TagScope::Cell);
        assert!(CLASS_CELL.name().starts_with("class."));
        assert!(ALL.contains(&CLASS_CELL));
        // P09.T33.a: the core collapses' candidates, one `System` tag per property group.
        for tag in [
            CLASS_CORE_COLLAPSE_SITE,
            CLASS_CORE_COLLAPSE_MASS,
            CLASS_CORE_COLLAPSE_METALLICITY,
            CLASS_CORE_COLLAPSE_DEATH,
            CLASS_CORE_COLLAPSE_VELOCITY,
            CLASS_CORE_COLLAPSE_EJECTION,
        ] {
            assert_eq!(tag.scope(), crate::rng::TagScope::System, "{}", tag.name());
            assert!(tag.name().starts_with("class.core_collapse."));
            assert!(ALL.contains(&tag));
        }
        // P09.T34.a: the Type Ia candidates' own, beside phase 4's two.
        for tag in [
            CLASS_TYPE_IA_SITE,
            CLASS_TYPE_IA_VELOCITY,
            CLASS_TYPE_IA_SURVIVOR,
        ] {
            assert_eq!(tag.scope(), crate::rng::TagScope::System, "{}", tag.name());
            assert!(tag.name().starts_with("class.type_ia."));
            assert!(ALL.contains(&tag));
        }
    }

    /// P09.T43: the luminous blue variables' candidates, one `System` tag per property group.
    #[test]
    fn plan_09_registers_the_luminous_blue_variables_tags() {
        for tag in [
            CLASS_LBV_SITE,
            CLASS_LBV_MASS,
            CLASS_LBV_AGE,
            CLASS_LBV_METALLICITY,
            CLASS_LBV_VELOCITY,
            CLASS_LBV_ALIVE,
        ] {
            assert_eq!(tag.scope(), crate::rng::TagScope::System, "{}", tag.name());
            assert!(tag.name().starts_with("class.lbv."));
            assert!(ALL.contains(&tag));
        }
    }

    /// Plan 11's catalogue classes' candidates, `System` tags under plan 09's prefix `class.`
    /// (P11.T8.a, c and d), and the novae's event key.
    #[test]
    fn plan_11_registers_its_class_tags_under_class() {
        // P11.T8.a: the accreting white dwarfs' candidates, under plan 09's prefix `class.`.
        for tag in [
            CLASS_AWD_SITE,
            CLASS_AWD_RECURRENCE,
            CLASS_AWD_VELOCITY,
            CLASS_AWD_BINARY,
            CLASS_AWD_HISTORY,
            CLASS_AWD_METALLICITY,
        ] {
            assert_eq!(tag.scope(), crate::rng::TagScope::System, "{}", tag.name());
            assert!(tag.name().starts_with("class.awd."));
            assert!(ALL.contains(&tag));
        }
        assert_eq!(BINARY_EV_NOVA.scope(), crate::rng::TagScope::Event);
        assert_eq!(BINARY_EV_NOVA.name(), "binary.ev.nova");
        // P11.T8.c: the stellar mergers' candidates.
        for tag in [
            CLASS_MERGER_SITE,
            CLASS_MERGER_TIME,
            CLASS_MERGER_METALLICITY,
            CLASS_MERGER_MASS,
            CLASS_MERGER_VELOCITY,
            CLASS_MERGER_BINARY,
        ] {
            assert_eq!(tag.scope(), crate::rng::TagScope::System, "{}", tag.name());
            assert!(tag.name().starts_with("class.merger."));
            assert!(ALL.contains(&tag));
        }
        // P11.T8.d: the neutron-star mergers' candidates.
        for tag in [
            CLASS_NSM_SITE,
            CLASS_NSM_TIME,
            CLASS_NSM_METALLICITY,
            CLASS_NSM_MASS,
            CLASS_NSM_VELOCITY,
            CLASS_NSM_BINARY,
        ] {
            assert_eq!(tag.scope(), crate::rng::TagScope::System, "{}", tag.name());
            assert!(tag.name().starts_with("class.nsm."));
            assert!(ALL.contains(&tag));
        }
    }

    /// P11.T8.f: a feature member's recycled-object mark, under plan 09's prefix `member.`.
    #[test]
    fn plan_11_registers_the_recycled_mark_under_member() {
        assert_eq!(MEMBER_RECYCLED.scope(), crate::rng::TagScope::System);
        assert_eq!(MEMBER_RECYCLED.name(), "member.recycled");
        assert!(ALL.contains(&MEMBER_RECYCLED));
    }

    /// P11.T8.b: the X-ray binaries' candidates' tags, under plan 09's prefix `class.`, with their
    /// scope.
    #[test]
    fn plan_11_registers_the_xray_binaries_tags() {
        for tag in [
            CLASS_XRB_SITE,
            CLASS_XRB_KIND,
            CLASS_XRB_RECOIL,
            CLASS_XRB_VELOCITY,
            CLASS_XRB_BINARY,
            CLASS_XRB_ORBIT,
            CLASS_XRB_HISTORY,
            CLASS_XRB_METALLICITY,
            CLASS_XRB_ACTIVE,
        ] {
            assert_eq!(tag.scope(), crate::rng::TagScope::System, "{}", tag.name());
            assert!(tag.name().starts_with("class.xrb."));
            assert!(ALL.contains(&tag));
        }
    }

    /// P11.T9.b: the binary events' keys, `Event` tags under `binary.ev.`, after P11.T8.a's novae.
    #[test]
    fn plan_11_registers_the_binary_event_tags() {
        for tag in [
            BINARY_EV_NOVA,
            BINARY_EV_DWARF_NOVA,
            BINARY_EV_XRAY_TRANSIENT,
            BINARY_EV_XRAY_BURST,
            BINARY_EV_BEX_GIANT_OUTBURST,
            BINARY_EV_LUMINOUS_RED_NOVA,
            BINARY_EV_KILONOVA,
        ] {
            assert_eq!(tag.scope(), crate::rng::TagScope::Event, "{}", tag.name());
            assert!(tag.name().starts_with("binary.ev."));
            assert!(ALL.contains(&tag));
        }
    }

    #[test]
    fn plan_10_registers_its_tags_with_galaxy_scope() {
        let tags = [
            STREAM_ORPHAN_COUNT,
            STREAM_ORPHAN_MARKS,
            STREAM_ORPHAN_ORBIT,
            DWARF_ORBIT,
            DWARF_STRIPPING,
            DWARF_CORE_METALLICITY,
            STREAM_SPRAY_RELEASE,
            STREAM_SPRAY_OFFSETS,
            STREAM_TUBE_GAPS,
        ];
        for tag in tags {
            assert_eq!(tag.scope(), crate::rng::TagScope::Galaxy, "{}", tag.name());
            assert!(
                tag.name().starts_with("stream.") || tag.name().starts_with("dwarf."),
                "{}",
                tag.name()
            );
            assert!(ALL.contains(&tag));
        }
    }
}
