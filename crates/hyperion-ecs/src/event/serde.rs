//! The queue's saved handles and counter: their serde and `Canonical` (R4.13, R5.2).

use super::{EventHandle, EventSeq};
use crate::canon::{Canonical, Canonicaliser};

impl Canonical for EventSeq {
    #[inline]
    fn canon(&self, c: &mut Canonicaliser) {
        c.word(self.0);
    }
}

/// A handle hashes its key, then its sequence number.
impl<K: Canonical> Canonical for EventHandle<K> {
    fn canon(&self, c: &mut Canonicaliser) {
        self.at.canon(c);
        self.seq.canon(c);
    }
}

#[cfg(feature = "serde")]
impl serde::Serialize for EventSeq {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        crate::entity::hex::serialize(self.0, serializer)
    }
}

#[cfg(feature = "serde")]
impl<'de> serde::Deserialize<'de> for EventSeq {
    fn deserialize<D: serde::Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        crate::entity::hex::deserialize(deserializer).map(EventSeq)
    }
}

/// A saved handle is its key and sequence number, a pair; restored, a stale one cancels nothing.
#[cfg(feature = "serde")]
impl<K: serde::Serialize> serde::Serialize for EventHandle<K> {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        (&self.at, self.seq).serialize(serializer)
    }
}

#[cfg(feature = "serde")]
impl<'de, K: serde::Deserialize<'de>> serde::Deserialize<'de> for EventHandle<K> {
    fn deserialize<D: serde::Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        <(K, EventSeq)>::deserialize(deserializer).map(|(at, seq)| EventHandle { at, seq })
    }
}

#[cfg(test)]
mod tests;
