//! The session's tick, the store's only clock (G02 Design note 6, R1.4).

/// A tick of the session: the store's change stamp and the game's step counter, counted from 0.
///
/// It never wraps: at 64 a second, `u64::MAX` ticks are 9 × 10⁹ years.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct Tick(u64);

const _: () = assert!(size_of::<Tick>() == 8);

impl Tick {
    /// The first tick.
    pub const ZERO: Tick = Tick(0);

    /// The tick numbered `n`.
    #[inline]
    #[must_use]
    pub const fn new(n: u64) -> Self {
        Tick(n)
    }

    /// The tick's number.
    #[inline]
    #[must_use]
    pub const fn get(self) -> u64 {
        self.0
    }

    /// The tick after this one.
    ///
    /// # Panics
    ///
    /// Past `u64::MAX`, 9 × 10⁹ years of ticks at 64 Hz: unreachable.
    #[inline]
    #[must_use]
    pub fn next(self) -> Self {
        Tick(
            self.0
                .checked_add(1)
                .expect("u64::MAX ticks are 9 × 10⁹ years at 64 Hz"),
        )
    }
}

#[cfg(feature = "serde")]
impl serde::Serialize for Tick {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        crate::entity::hex::serialize(self.0, serializer)
    }
}

#[cfg(feature = "serde")]
impl<'de> serde::Deserialize<'de> for Tick {
    fn deserialize<D: serde::Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        crate::entity::hex::deserialize(deserializer).map(Tick)
    }
}

#[cfg(test)]
mod tests;
