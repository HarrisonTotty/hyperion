//! The tick, the time rate and a tick's span: how much game time one tick of 64 Hz covers.
//!
//! The session's clock runs at a [`TimeRate`], 0 (paused) or a power of ten from 1 to 100,000 game
//! seconds a real second (the single-player brainstorm's "The clock"). A tick fills one real-time
//! slot of [`TICK_SLOT`], 15.625 ms (64 Hz), so its span, the [`TickSpan`], is the rate times the
//! slot: a whole number of nanoseconds at every rate, at most 1.5625 × 10¹² ns at 100,000× (the
//! game simulation brainstorm's "The tick"; plan G03, Design note 8). A rate drop or the clock
//! window's end may cut a tick shorter; that cut is the tick contract's (G03.T9).

use std::error::Error;
use std::fmt;

pub use hyperion_ecs::Tick;
use hyperion_sim::time::{NANOS_PER_SECOND, Span, UniverseTime};

/// Nanoseconds of real time in one tick's slot: 1 s ÷ 64, exactly.
const TICK_SLOT_NANOS: u32 = 15_625_000;

/// The real time one tick fills: 15.625 ms, a 64 Hz tick.
pub const TICK_SLOT: Span = match Span::new(0, TICK_SLOT_NANOS) {
    Ok(span) => span,
    Err(_) => panic!("15,625,000 ns is below a second"),
};

/// Game seconds per real second: 0 (paused) or a power of ten from 1 to [`TimeRate::MAX`].
///
/// The rate is world state, changed by a rate command at a tick's start and by a drop in a tick
/// (plan G03, Design notes 6 and 8). It moved here from the server's scene clock, which re-exports
/// it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct TimeRate(u32);

hyperion_ecs::canonical! { TimeRate(rate) }

impl TimeRate {
    /// The paused clock's rate.
    pub const PAUSED: Self = Self(0);

    /// The fastest rate: 100,000 game seconds a real second (the single-player brainstorm's "The
    /// clock").
    pub const MAX: Self = Self(100_000);

    /// The rate `rate`.
    ///
    /// # Errors
    ///
    /// [`BuildTimeRateError`] unless `rate` is 0 or a power of ten from 1 to [`TimeRate::MAX`].
    pub const fn new(rate: u32) -> Result<Self, BuildTimeRateError> {
        if rate == 0 {
            return Ok(Self::PAUSED);
        }
        let mut allowed = 1;
        while allowed <= Self::MAX.0 {
            if rate == allowed {
                return Ok(Self(rate));
            }
            allowed *= 10;
        }
        Err(BuildTimeRateError { rate })
    }

    /// Game seconds per real second.
    #[must_use]
    pub const fn get(self) -> u32 {
        self.0
    }

    /// The game time one tick at this rate spans: the rate times [`TICK_SLOT`], in whole
    /// nanoseconds, 0 when paused.
    #[must_use]
    pub fn tick_span(self) -> TickSpan {
        // At most 100,000 × 15,625,000 = 1.5625 × 10¹², far inside a u64.
        TickSpan(u64::from(self.0) * u64::from(TICK_SLOT_NANOS))
    }
}

impl TryFrom<u32> for TimeRate {
    type Error = BuildTimeRateError;

    /// As [`TimeRate::new`], for the wire's `time_rate` (plan G07).
    fn try_from(rate: u32) -> Result<Self, Self::Error> {
        Self::new(rate)
    }
}

/// A rate that is neither 0 nor a power of ten from 1 to [`TimeRate::MAX`].
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct BuildTimeRateError {
    rate: u32,
}

impl fmt::Display for BuildTimeRateError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(
            f,
            "a time rate of {} is not 0 or a power of ten from 1 to {}",
            self.rate,
            TimeRate::MAX.0
        )
    }
}

impl Error for BuildTimeRateError {}

/// A tick's span of game time, its `dt`, in whole nanoseconds.
///
/// A whole tick's is its rate's [`TimeRate::tick_span`]; a tick cut short by a rate drop or the
/// clock window's end spans less (plan G03, Design notes 6 and 10).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct TickSpan(u64);

hyperion_ecs::canonical! { TickSpan(nanos) }

impl TickSpan {
    /// The span in nanoseconds.
    #[must_use]
    pub const fn nanos(self) -> u64 {
        self.0
    }

    /// The span as a universe-clock [`Span`], exactly.
    ///
    /// # Panics
    ///
    /// Never: a `u64` of nanoseconds holds under 2⁶³ whole seconds.
    #[must_use]
    pub fn span(self) -> Span {
        nanos_span(self.0)
    }

    /// The span of a tick from `start` to `end`, exactly.
    ///
    /// # Panics
    ///
    /// Never for a tick: it ends no earlier than it starts, and at most 1,562.5 s later.
    #[must_use]
    pub(crate) fn between(start: UniverseTime, end: UniverseTime) -> Self {
        let span = end
            .checked_since(start)
            .expect("two times in the clock window are far less than 2⁶³ s apart");
        let seconds = u64::try_from(span.seconds()).expect("a tick ends no earlier than it starts");
        // At most 1.5625 × 10¹² ns, far inside a u64.
        TickSpan(seconds * u64::from(NANOS_PER_SECOND) + u64::from(span.subsec_nanos()))
    }
}

/// `nanos` nanoseconds as a universe-clock [`Span`], exactly.
#[must_use]
pub(crate) fn nanos_span(nanos: u64) -> Span {
    let per_second = u64::from(NANOS_PER_SECOND);
    let seconds =
        i64::try_from(nanos / per_second).expect("a u64 of nanoseconds holds under 2⁶³ seconds");
    let subsec = u32::try_from(nanos % per_second).expect("a remainder of 10⁹ fits a u32");
    Span::new(seconds, subsec).expect("a remainder of 10⁹ is below 10⁹")
}

/// A time's canonical words, its whole seconds then its nanoseconds (R3.31): how everything play
/// hashes feeds a [`UniverseTime`], a type of the sim's, which knows nothing of the store.
#[must_use]
pub(crate) const fn time_words(t: UniverseTime) -> (i64, u32) {
    (t.seconds(), t.subsec_nanos())
}

#[cfg(test)]
mod tests {
    use super::*;

    const RATES: [u32; 7] = [0, 1, 10, 100, 1_000, 10_000, 100_000];

    #[test]
    fn rates_are_zero_or_powers_of_ten_to_a_hundred_thousand() {
        for good in RATES {
            assert_eq!(TimeRate::new(good).map(TimeRate::get), Ok(good));
        }
        for bad in [2, 5, 11, 99, 1_000_000, 200_000, u32::MAX] {
            assert_eq!(TimeRate::new(bad), Err(BuildTimeRateError { rate: bad }));
        }
        assert_eq!(TimeRate::new(0), Ok(TimeRate::PAUSED));
        assert_eq!(TimeRate::new(100_000), Ok(TimeRate::MAX));
        assert_eq!(
            BuildTimeRateError { rate: 2 }.to_string(),
            "a time rate of 2 is not 0 or a power of ten from 1 to 100000"
        );
    }

    #[test]
    fn try_from_refuses_what_new_refuses() {
        let edges = [999_999, 1_000_000, 1_000_001, u32::MAX - 1, u32::MAX];
        for rate in (0..=200_001).chain(edges) {
            assert_eq!(TimeRate::try_from(rate), TimeRate::new(rate), "{rate}");
        }
    }

    #[test]
    fn every_rate_s_span_is_whole_nanoseconds() {
        assert_eq!(TICK_SLOT, Span::new(0, 15_625_000).unwrap());
        assert_eq!(
            TICK_SLOT.checked_mul(64),
            Some(Span::from_seconds(1)),
            "64 Hz"
        );
        for rate in RATES {
            let span = TimeRate::new(rate).unwrap().tick_span();
            assert_eq!(span.nanos(), u64::from(rate) * 15_625_000, "{rate}×");
            assert_eq!(
                Some(span.span()),
                TICK_SLOT.checked_mul(i64::from(rate)),
                "{rate}×"
            );
        }
        assert_eq!(TimeRate::PAUSED.tick_span(), TickSpan::default());
        assert_eq!(TimeRate::MAX.tick_span().nanos(), 1_562_500_000_000);
        assert_eq!(
            TimeRate::MAX.tick_span().span(),
            Span::new(1_562, 500_000_000).unwrap()
        );
    }

    #[test]
    fn a_tick_s_span_is_the_time_between_its_ends() {
        let time = |seconds, nanos| UniverseTime::new(seconds, nanos).unwrap();
        // −0.25 s to 1.5 s, across the epoch.
        let span = TickSpan::between(time(-1, 750_000_000), time(1, 500_000_000));
        assert_eq!(span.nanos(), 1_750_000_000);
        assert_eq!(TickSpan::between(time(3, 7), time(3, 7)).nanos(), 0);
    }
}
