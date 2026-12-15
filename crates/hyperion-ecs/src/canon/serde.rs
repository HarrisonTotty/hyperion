//! `StateHash`'s serde: 16 lowercase hex digits (R4.13, R5.2).

#[cfg(feature = "serde")]
impl serde::Serialize for super::StateHash {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        crate::entity::hex::serialize(self.0, serializer)
    }
}

#[cfg(feature = "serde")]
impl<'de> serde::Deserialize<'de> for super::StateHash {
    fn deserialize<D: serde::Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        crate::entity::hex::deserialize(deserializer).map(super::StateHash)
    }
}

#[cfg(all(test, feature = "serde"))]
mod tests;
