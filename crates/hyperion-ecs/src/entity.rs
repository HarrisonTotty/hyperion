//! Identity: entity IDs and their allocator (G02 Design note 2; research Change 1).

use std::num::NonZeroU64;

/// An entity's ID: from 1, never reused, so `Option<EntityId>` takes 8 bytes.
///
/// IDs are handed out in increasing order by the [`EntityAllocator`]; iteration order everywhere
/// in the store is `EntityId` order.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct EntityId(NonZeroU64);

const _: () = assert!(size_of::<EntityId>() == 8);
const _: () = assert!(size_of::<Option<EntityId>>() == 8);

impl EntityId {
    /// The ID numbered `raw`, or `None` for 0, which is never an ID.
    #[inline]
    #[must_use]
    pub const fn new(raw: u64) -> Option<Self> {
        match NonZeroU64::new(raw) {
            Some(raw) => Some(EntityId(raw)),
            None => None,
        }
    }

    /// The ID's number, at least 1.
    #[inline]
    #[must_use]
    pub const fn get(self) -> u64 {
        self.0.get()
    }
}

/// The counter IDs come from: increasing, never repeated, and saved, so a restored world resumes
/// above every ID it handed out (G02 Design note 2).
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub struct EntityAllocator {
    next: NonZeroU64,
}

impl EntityAllocator {
    /// A fresh counter: the first ID is 1.
    #[must_use]
    pub const fn new() -> Self {
        EntityAllocator {
            next: NonZeroU64::MIN,
        }
    }

    /// Hands out the next ID.
    ///
    /// # Panics
    ///
    /// Past `u64::MAX` IDs, 5.8 × 10⁸ years at 10³ spawns a second: unreachable.
    #[inline]
    pub fn allocate(&mut self) -> EntityId {
        let id = EntityId(self.next);
        self.next = self
            .next
            .checked_add(1)
            .expect("u64::MAX IDs are 5.8 × 10⁸ years at 10³ spawns a second");
        id
    }

    /// The ID the next [`EntityAllocator::allocate`] hands out: above every ID handed out.
    #[inline]
    #[must_use]
    pub const fn next(&self) -> EntityId {
        EntityId(self.next)
    }

    /// A counter that resumes at a saved [`EntityAllocator::next`].
    #[must_use]
    pub const fn resume_at(next: EntityId) -> Self {
        EntityAllocator { next: next.0 }
    }
}

impl Default for EntityAllocator {
    fn default() -> Self {
        EntityAllocator::new()
    }
}

/// The hand-written hex form every `u64` the store saves takes under `serde`: 16 lowercase hex
/// digits, as a string (R2.2, R4.13).
#[cfg(feature = "serde")]
pub(crate) mod hex {
    use std::fmt;

    /// Writes `value` as 16 lowercase hex digits.
    pub(crate) fn serialize<S: serde::Serializer>(
        value: u64,
        serializer: S,
    ) -> Result<S::Ok, S::Error> {
        const DIGITS: &[u8; 16] = b"0123456789abcdef";
        let mut text = [0_u8; 16];
        for (i, digit) in text.iter_mut().enumerate() {
            let nibble = (value >> (60 - 4 * i)) & 0xf;
            *digit = DIGITS[usize::try_from(nibble).expect("a nibble fits a usize")];
        }
        serializer.serialize_str(std::str::from_utf8(&text).expect("hex digits are ASCII"))
    }

    /// Reads 16 lowercase hex digits, refusing any other text.
    pub(crate) fn deserialize<'de, D: serde::Deserializer<'de>>(
        deserializer: D,
    ) -> Result<u64, D::Error> {
        deserializer.deserialize_str(Hex)
    }

    struct Hex;

    impl serde::de::Visitor<'_> for Hex {
        type Value = u64;

        fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
            f.write_str("16 lowercase hex digits")
        }

        fn visit_str<E: serde::de::Error>(self, text: &str) -> Result<u64, E> {
            let well_formed = text.len() == 16
                && text
                    .bytes()
                    .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b));
            if !well_formed {
                return Err(E::invalid_value(serde::de::Unexpected::Str(text), &self));
            }
            u64::from_str_radix(text, 16).map_err(E::custom)
        }
    }
}

#[cfg(feature = "serde")]
impl serde::Serialize for EntityId {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        hex::serialize(self.get(), serializer)
    }
}

#[cfg(feature = "serde")]
impl<'de> serde::Deserialize<'de> for EntityId {
    fn deserialize<D: serde::Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let raw = hex::deserialize(deserializer)?;
        EntityId::new(raw).ok_or_else(|| serde::de::Error::custom("an entity ID is never 0"))
    }
}

#[cfg(test)]
mod tests;
