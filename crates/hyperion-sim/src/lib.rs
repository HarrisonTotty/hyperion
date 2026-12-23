//! Deterministic simulation and procedural generation core for HYPERION.
//!
//! This crate performs no I/O, reads no clocks, spawns no threads and holds no caches: given the
//! same seed and the same inputs it must always produce the same universe, on every platform.
//! Transport, sessions, caches and persistence live in `hyperion-server`.
//!
//! The determinism foundation, which everything else is built on:
//!
//! - [`math`]: every transcendental function, on the exactly pinned `libm`.
//! - [`version`]: [`GENERATOR_VERSION`], half of what identifies a universe.
//! - [`units`]: unit newtypes over `f64` and the physical constants between them.
//! - [`time`]: the universe clock, the clock window H and the light-crossing bound L.
//! - [`coords`]: the galactic, system and body frames, generation cells, the galactic axes and
//!   the named directions.
//! - [`id`]: the 64-bit system ID with every layout, body IDs, event words, their text forms and
//!   designations.
//! - [`rng`]: random streams keyed by seed, domain tag and object, the domain-tag registry, and
//!   the samplers.
//!
//! On top of it, the galaxy model (plan 02):
//!
//! - [`galaxy`]: the galaxy's parameters drawn from the seed, the mass function, age
//!   distributions and the mean mass of a system, the mass model and its potential tables, with
//!   the numerical helpers they share.
//! - [`tables`]: constant tables, exact or fitted offline.
//!
//! The stars (plan 06):
//!
//! - [`stellar`]: each star's state at any age from its mass, composition and draws, its remnant
//!   and kick, its classes, and its events in time.
//!
//! Events in time (plan 06):
//!
//! - [`events`]: the two constructions of a system's or body's own events, Poisson bins and the
//!   monotone phase, the event tags of the event kinds, and time windows.
//!
//! Orbits (plan 11, with plan 14's additions):
//!
//! - [`orbit`]: Keplerian elements and their propagation to any time, bound and open, the
//!   inverse from a state, Roche lobes and gravitational-wave inspiral.
//!
//! What a sensor sees (plan 12):
//!
//! - [`observe`]: readings at the retarded time, the apparent position and the light's age, the
//!   stated error from neglected curvature, and bearings.
//! - [`lensing`]: microlensing along one monitored line of sight.
//! - [`alerts`]: transients seen from a distance: the bands, sensors and queries, the registry of
//!   transient kinds, and reach and flux (plan 12, P12.T5.a).
//!
//! Planetary systems (plan 14):
//!
//! - [`planetary`]: the body index, and so far the protoplanetary disc, the Hill-spacing floor and
//!   the Roche, Hill and satellite-stability limits.
//! - [`substance`]: the substance registry, one row for each gas, ice, liquid, mineral or rock a
//!   body can hold, with its key, its stoichiometry and its gas and phase data.
//!
//! The sky (rendering plan R06):
//!
//! - [`sky`]: the naked eye's threshold and glare; later the census of the stars an observer
//!   sees, the unresolved band and the host stars' discs.
//!
//! And for a caller that keeps a built table beyond its process:
//!
//! - [`words`]: a table's words, written to the caller's sink and read back from its source, for
//!   the server's sky tables on disk.
//!
//! [`math`], [`units`], [`version`] and the mechanism of [`rng`] live in `hyperion-base`, beneath
//! this crate, and are re-exported here at their old paths. This crate's runtime dependencies are
//! that crate and `hyperion-surface` (whose domain-tag registry the sim's own is checked disjoint
//! from), both in this workspace; `libm`, beneath them, is the only external one.

pub mod alerts;
pub mod coords;
pub mod events;
pub mod galaxy;
pub mod id;
pub mod lensing;
pub mod observe;
pub mod orbit;
pub mod planetary;
pub mod rng;
pub mod sky;
pub mod stellar;
pub mod substance;
pub mod tables;
pub mod time;
pub mod words;

pub use hyperion_base::{GENERATOR_VERSION, GeneratorVersion, math, units, version};
pub use rng::Seed;

#[cfg(test)]
mod tests {
    use super::*;

    /// The surface crate reports the generator version the sim generates with, so that the client's
    /// module and the server agree on which surfaces they compute (plan R04, T5).
    #[test]
    fn the_generator_version_is_the_sims() {
        assert_eq!(
            hyperion_surface::generator_version(),
            GENERATOR_VERSION.get()
        );
    }
}
