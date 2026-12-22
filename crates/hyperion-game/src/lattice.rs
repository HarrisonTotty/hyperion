//! The lattice of game time: the points at which whatever is stepped advances.
//!
//! Stepped state never advances on a tick's `dt`. It advances on one lattice of game time anchored
//! at the epoch: a level `k` has a point every 1 s ÷ 2ᵏ, so the grid G of the ship systems and of
//! Coarse craft is level 0, a point every second, and each finer level halves the step, every
//! level's points among the next's. The finest is level 9, whose step of 1,953,125 ns is the last
//! that is whole in nanoseconds: 2⁹ divides 10⁹ and 2¹⁰ does not. Fine craft's sub-steps of
//! 15.625 ms ÷ 2ᵐ are levels 6 + m, m ≤ 3 (the game simulation brainstorm's "The lattice"; plan
//! G03, Design note 9; G08, Design note 3).
//!
//! A point is named by its level and its index, the floor of `(t − epoch) ÷ step` for the times
//! `t` from it to the next point, an `i64` that counts back from the epoch too. Inside the clock
//! window it is at most about 1.6 × 10¹³ at level 9; any `UniverseTime` within 2⁵⁴ s of the epoch,
//! some 570 million years, has an index at every level.

use std::ops::RangeInclusive;

use hyperion_sim::time::{NANOS_PER_SECOND, Span, UniverseTime};

/// The grid G: the step of level 0, one second.
pub const GRID_G: Span = Span::from_seconds(1);

/// A level of the lattice: a point every 1 s ÷ 2ᵏ, from [`LatticeLevel::G`] (k = 0) to
/// [`LatticeLevel::MAX`] (k = 9).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct LatticeLevel(u8);

impl LatticeLevel {
    /// The grid G, level 0: a point every second.
    pub const G: Self = Self(0);

    /// The finest level, 9: a point every 1,953,125 ns, the last step whole in nanoseconds.
    pub const MAX: Self = Self(9);

    /// Level `k`.
    ///
    /// # Errors
    ///
    /// [`BuildLatticeLevelError`] if `k` is above 9, where 1 s ÷ 2ᵏ is no longer a whole number of
    /// nanoseconds.
    pub const fn new(k: u8) -> Result<Self, BuildLatticeLevelError> {
        if k <= Self::MAX.0 {
            Ok(Self(k))
        } else {
            Err(BuildLatticeLevelError { level: k })
        }
    }

    /// The level's number, `k`.
    #[must_use]
    pub const fn get(self) -> u8 {
        self.0
    }

    /// The level's step, 1 s ÷ 2ᵏ, exactly.
    ///
    /// # Panics
    ///
    /// Never: at every level above 0 the step is under a second, which [`Span::new`] takes.
    #[must_use]
    pub const fn step(self) -> Span {
        if self.0 == 0 {
            return GRID_G;
        }
        match Span::new(0, self.step_nanos()) {
            Ok(step) => step,
            Err(_) => panic!("a step of 10⁹ ÷ 2ᵏ ns, 1 ≤ k ≤ 9, is below a second"),
        }
    }

    /// The step in nanoseconds: 10⁹ ÷ 2ᵏ, whole at every level.
    #[must_use]
    const fn step_nanos(self) -> u32 {
        NANOS_PER_SECOND >> self.0
    }

    /// The points of this level in one second, 2ᵏ.
    #[must_use]
    const fn per_second(self) -> i64 {
        1 << self.0
    }
}

/// A lattice level above 9.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct BuildLatticeLevelError {
    level: u8,
}

impl std::fmt::Display for BuildLatticeLevelError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(
            f,
            "lattice level {} is above {}, the finest whose step is whole in nanoseconds",
            self.level,
            LatticeLevel::MAX.0
        )
    }
}

impl std::error::Error for BuildLatticeLevelError {}

/// The lattice's arithmetic: indices, points and the points in a span, at a level.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct Lattice;

impl Lattice {
    /// The index of the last point of `level` at or before `t`: the floor of
    /// `(t − epoch) ÷ step`, negative before the epoch.
    ///
    /// # Panics
    ///
    /// If the index does not fit an `i64`, which needs `t` more than 2⁵⁴ s from the epoch, far
    /// outside the clock window that play's times lie in.
    #[must_use]
    pub fn index_at_or_before(level: LatticeLevel, t: UniverseTime) -> i64 {
        // The nanoseconds are in 0..10⁹ and the seconds floored, so this is the floor at every
        // sign; the step divides 10⁹, so the sub-second part counts whole steps.
        let within = i64::from(t.subsec_nanos() / level.step_nanos());
        t.seconds()
            .checked_mul(level.per_second())
            .and_then(|whole| whole.checked_add(within))
            .expect("a time within 2⁵⁴ s of the epoch has an i64 index at every level")
    }

    /// The point of `level` with index `index`: `epoch + index × step`. Every index has one.
    ///
    /// # Panics
    ///
    /// Never: the seconds are the index floored by 2ᵏ, and the remaining steps under a second.
    #[must_use]
    pub fn point(level: LatticeLevel, index: i64) -> UniverseTime {
        let per_second = level.per_second();
        let within = u32::try_from(index.rem_euclid(per_second))
            .expect("a Euclidean remainder by 2ᵏ, k ≤ 9, fits a u32");
        UniverseTime::new(index.div_euclid(per_second), within * level.step_nanos())
            .expect("fewer than 2ᵏ steps of 10⁹ ÷ 2ᵏ ns are under a second")
    }

    /// The first point of `level` strictly after `t`.
    ///
    /// # Panics
    ///
    /// As [`index_at_or_before`](Self::index_at_or_before).
    #[must_use]
    pub fn next_after(level: LatticeLevel, t: UniverseTime) -> UniverseTime {
        let next = Self::index_at_or_before(level, t)
            .checked_add(1)
            .expect("an index within 2⁵⁴ s of the epoch is below i64::MAX");
        Self::point(level, next)
    }

    /// The indices of the points of `level` in the half-open span `(after, through]`, in time
    /// order: a tick from `after` to `through` steps to each, `after`'s own point excluded, since
    /// the tick before stepped to it. Empty when no point lies in the span, `through` before
    /// [`next_after`](Self::next_after)`(level, after)`.
    ///
    /// # Panics
    ///
    /// As [`index_at_or_before`](Self::index_at_or_before).
    #[must_use]
    pub fn points_in(
        level: LatticeLevel,
        after: UniverseTime,
        through: UniverseTime,
    ) -> RangeInclusive<i64> {
        let first = Self::index_at_or_before(level, after)
            .checked_add(1)
            .expect("an index within 2⁵⁴ s of the epoch is below i64::MAX");
        first..=Self::index_at_or_before(level, through)
    }

    /// The point's index as the moment of a draw, [`TickContext::stream`](crate::TickContext::stream):
    /// its two's-complement bits, which lose nothing, so index −1 is `u64::MAX`.
    ///
    /// A tag keyed by a lattice index names its one level, since an index means another time at
    /// another level (plan G03, Design note 11).
    #[must_use]
    pub const fn moment(index: i64) -> u64 {
        index.cast_unsigned()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::TimeRate;

    fn time(seconds: i64, nanos: u32) -> UniverseTime {
        UniverseTime::new(seconds, nanos).unwrap()
    }

    fn level(k: u8) -> LatticeLevel {
        LatticeLevel::new(k).unwrap()
    }

    #[test]
    fn points_of_g_are_whole_seconds_from_the_epoch() {
        assert_eq!(LatticeLevel::G.step(), GRID_G);
        for index in [-3, -1, 0, 1, 1_562, 31_557_600_000] {
            assert_eq!(Lattice::point(LatticeLevel::G, index), time(index, 0));
            assert_eq!(
                Lattice::index_at_or_before(LatticeLevel::G, time(index, 0)),
                index
            );
            assert_eq!(
                Lattice::index_at_or_before(LatticeLevel::G, time(index, 999_999_999)),
                index
            );
        }
        assert_eq!(Lattice::next_after(LatticeLevel::G, time(5, 0)), time(6, 0));
        assert_eq!(Lattice::next_after(LatticeLevel::G, time(5, 1)), time(6, 0));
        assert_eq!(Lattice::point(LatticeLevel::G, 0), UniverseTime::EPOCH);
    }

    #[test]
    fn indices_floor_before_the_epoch() {
        // −0.5 s is (−1 s, 500,000,000 ns).
        let half_before = time(-1, 500_000_000);
        assert_eq!(
            Lattice::index_at_or_before(LatticeLevel::G, half_before),
            -1
        );
        assert_eq!(Lattice::index_at_or_before(level(1), half_before), -1);
        assert_eq!(
            Lattice::index_at_or_before(level(1), time(-1, 499_999_999)),
            -2
        );
        assert_eq!(
            Lattice::index_at_or_before(level(9), time(-1, 999_999_999)),
            -1
        );
        assert_eq!(Lattice::point(level(9), -1), time(-1, 998_046_875));
        assert_eq!(Lattice::point(level(1), -1), half_before);
        assert_eq!(
            Lattice::next_after(LatticeLevel::G, half_before),
            UniverseTime::EPOCH
        );
        // Every index is the floor: its point at or before the time, the next one after it.
        for k in 0..=9 {
            for t in [
                time(-2, 1),
                time(-1, 0),
                time(-1, 3_906_250),
                time(0, 1),
                time(7, 999_999_999),
            ] {
                let index = Lattice::index_at_or_before(level(k), t);
                assert!(Lattice::point(level(k), index) <= t, "level {k}, {t}");
                assert!(Lattice::point(level(k), index + 1) > t, "level {k}, {t}");
            }
        }
    }

    #[test]
    fn level_nine_is_the_finest_whole_step() {
        assert_eq!(LatticeLevel::MAX, level(9));
        assert_eq!(LatticeLevel::MAX.step(), Span::new(0, 1_953_125).unwrap());
        assert_eq!(LatticeLevel::MAX.step().checked_mul(512), Some(GRID_G));
        assert_eq!(1_000_000_000 % 512, 0, "2⁹ divides 10⁹");
        assert_ne!(1_000_000_000 % 1_024, 0, "2¹⁰ does not divide 10⁹");
        assert_eq!(
            LatticeLevel::new(10),
            Err(BuildLatticeLevelError { level: 10 })
        );
        assert_eq!(
            BuildLatticeLevelError { level: 10 }.to_string(),
            "lattice level 10 is above 9, the finest whose step is whole in nanoseconds"
        );
        for k in 0..=9 {
            let step = level(k).step();
            assert_eq!(step.checked_mul(1 << k), Some(GRID_G), "level {k}");
            // Each level's points are the next level's even ones.
            if k < 9 {
                assert_eq!(step, level(k + 1).step().checked_mul(2).unwrap());
                assert_eq!(Lattice::point(level(k), 3), Lattice::point(level(k + 1), 6));
            }
        }
        // Fine's 15.625 ms sub-step is level 6.
        assert_eq!(level(6).step(), crate::TICK_SLOT);
    }

    #[test]
    fn a_tick_at_100000x_holds_1562_or_1563_points() {
        let dt = TimeRate::MAX.tick_span().span();
        let mut counts = std::collections::BTreeSet::new();
        for start in [
            time(0, 0),
            time(0, 400_000_000),
            time(0, 600_000_000),
            time(-7, 999_999_999),
        ] {
            let end = start.checked_add(dt).unwrap();
            let points = Lattice::points_in(LatticeLevel::G, start, end);
            let count = points.end() - points.start() + 1;
            assert!(
                count == 1_562 || count == 1_563,
                "{count} points from {start}"
            );
            assert_eq!(i64::try_from(points.clone().count()).unwrap(), count);
            counts.insert(count);
        }
        assert_eq!(counts, std::collections::BTreeSet::from([1_562, 1_563]));
    }

    #[test]
    fn a_lattice_moment_is_the_indexs_twos_complement_bits() {
        for (index, moment) in [(0, 0), (1, 1), (-1, u64::MAX), (i64::MIN, 1 << 63)] {
            assert_eq!(Lattice::moment(index), moment, "{index}");
        }
    }

    #[test]
    fn points_in_is_half_open() {
        let g = LatticeLevel::G;
        assert_eq!(Lattice::points_in(g, time(1, 0), time(3, 0)), 2..=3);
        assert_eq!(
            Lattice::points_in(g, time(1, 1), time(2, 999_999_999)),
            2..=2
        );
        assert!(Lattice::points_in(g, time(1, 0), time(1, 999_999_999)).is_empty());
        assert!(Lattice::points_in(g, time(1, 0), time(1, 0)).is_empty());
        assert!(Lattice::points_in(g, time(3, 0), time(1, 0)).is_empty());
        assert_eq!(Lattice::points_in(g, time(-2, 0), time(0, 0)), -1..=0);
        assert_eq!(
            Lattice::points_in(level(9), time(0, 0), time(0, 3_906_250)),
            1..=2
        );
    }
}
