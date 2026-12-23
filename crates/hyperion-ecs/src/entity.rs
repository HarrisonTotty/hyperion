//! Identity: entity IDs and their allocator, kinds, typed handles and the live entity table
//! (G02 Design notes 2 and 3; research Changes 1 and 2).

use std::cmp::Ordering;
use std::fmt;
use std::hash::{Hash, Hasher};
use std::marker::PhantomData;
use std::num::NonZeroU64;

use crate::column::{Column, ColumnSnapshot};
use crate::error::{Invariant, RestoreError};
use crate::tick::Tick;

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

/// The highest counter restore accepts, 2⁶³: as many numbers are left above it as play could take
/// in 2.9 × 10⁸ years at 10³ a second, so a restored counter cannot run out either.
pub(crate) const LAST_COUNTER: u64 = 1 << 63;

/// The counter IDs come from: increasing, never repeated, and saved, so a restored world resumes
/// above every ID it handed out (G02 Design note 2).
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub struct EntityAllocator {
    next: NonZeroU64,
}

impl EntityAllocator {
    /// A fresh counter: the first ID is 1.
    #[inline]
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
    #[inline]
    #[must_use]
    pub const fn resume_at(next: EntityId) -> Self {
        EntityAllocator { next: next.0 }
    }
}

impl Default for EntityAllocator {
    #[inline]
    fn default() -> Self {
        EntityAllocator::new()
    }
}

/// A kind's number, as `world!` gives it (`Ship = 1`); saved, so a kind keeps its number for ever.
///
/// `world!` makes one through `__private::kind`; the store reads none (G02 Provides).
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
#[cfg_attr(feature = "serde", serde(transparent))]
pub struct KindId(u16);

impl KindId {
    /// The kind numbered `n`.
    #[inline]
    #[must_use]
    pub(crate) const fn new(n: u16) -> Self {
        KindId(n)
    }

    /// The kind's number, as `world!` gives it and a save holds it.
    #[inline]
    #[must_use]
    pub const fn get(self) -> u16 {
        self.0
    }
}

/// A kind of entity: `world!` implements it for the game's marker types, with the number each is
/// given, asserted distinct at compile time (G02 Design note 3).
pub trait Kind: 'static {
    /// The kind's number.
    const ID: KindId;
    /// The kind's name, as `world!` was given it.
    const NAME: &'static str;
}

/// A typed handle to an entity of kind `K`: an [`EntityId`] that was live and of `K` when minted.
///
/// Minted only by `Commands::spawn`, [`Id::check`] and deserialisation (R2.10); a stale handle
/// finds nothing. `PhantomData<fn() -> K>` keeps it covariant and `Send + Sync` whatever `K` is,
/// and its traits are written by hand, since derives would bound `K` (G02 Design note 2).
pub struct Id<K> {
    raw: EntityId,
    kind: PhantomData<fn() -> K>,
}

const _: () = assert!(size_of::<Option<Id<()>>>() == 8);

impl<K> Id<K> {
    /// The handle with no check: the store's minting alone (`__private::mint`, R2.10).
    #[inline]
    #[must_use]
    pub(crate) const fn mint(raw: EntityId) -> Self {
        Id {
            raw,
            kind: PhantomData,
        }
    }

    /// The entity's ID.
    #[inline]
    #[must_use]
    pub const fn raw(self) -> EntityId {
        self.raw
    }
}

impl<K: Kind> Id<K> {
    /// The handle to `raw` if it is live and of kind `K`, else `None`: a kind-checked downcast.
    #[must_use]
    pub fn check(raw: EntityId, entities: &Entities) -> Option<Self> {
        (entities.kind_of(raw)? == K::ID).then_some(Id::mint(raw))
    }
}

impl<K> Clone for Id<K> {
    fn clone(&self) -> Self {
        *self
    }
}

impl<K> Copy for Id<K> {}

impl<K> PartialEq for Id<K> {
    fn eq(&self, other: &Self) -> bool {
        self.raw == other.raw
    }
}

impl<K> Eq for Id<K> {}

impl<K> PartialOrd for Id<K> {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}

impl<K> Ord for Id<K> {
    fn cmp(&self, other: &Self) -> Ordering {
        self.raw.cmp(&other.raw)
    }
}

impl<K> Hash for Id<K> {
    fn hash<H: Hasher>(&self, state: &mut H) {
        self.raw.hash(state);
    }
}

impl<K> fmt::Debug for Id<K> {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_tuple("Id").field(&self.raw.get()).finish()
    }
}

impl<K> From<Id<K>> for EntityId {
    fn from(id: Id<K>) -> Self {
        id.raw
    }
}

/// The live set: each live entity's ID and kind, in ID order.
///
/// A column whose stamps go unread (G02 Design note 3), with no public constructor or mutator: a
/// sync changes it, and restore builds it.
#[derive(Debug)]
pub struct Entities {
    pub(crate) rows: Column<KindId>,
}

impl Entities {
    /// An empty table.
    #[must_use]
    pub(crate) const fn new() -> Self {
        Entities {
            rows: Column::new(),
        }
    }

    /// A table of sorted rows, each stamped `now`; [`Column::check`] checks them.
    #[must_use]
    #[cfg(test)]
    pub(crate) fn from_sorted(ids: Vec<EntityId>, kinds: Vec<KindId>, now: Tick) -> Self {
        Entities {
            rows: Column::from_sorted(ids, kinds, now),
        }
    }

    /// The table and the counter as plain data, for a snapshot.
    #[must_use]
    pub(crate) fn snapshot(&self, counter: &EntityAllocator) -> EntitiesSnapshot {
        EntitiesSnapshot {
            next: counter.next(),
            ids: self.rows.ids.clone(),
            kinds: self.rows.values.clone(),
        }
    }

    /// The table and counter a snapshot saved, its rows stamped `now`: I1, I2, I6 (every ID below
    /// the counter) and I7 (every kind among `declared`) checked (G02 Design note 15).
    ///
    /// # Errors
    ///
    /// The first invariant broken, as "entities".
    pub(crate) fn restore(
        snapshot: EntitiesSnapshot,
        now: Tick,
        declared: &[KindId],
    ) -> Result<(Self, EntityAllocator), RestoreError> {
        let EntitiesSnapshot { next, ids, kinds } = snapshot;
        let rows = Column::restore(ColumnSnapshot { ids, values: kinds }, now, "entities", None)?;
        let entities = Entities { rows };
        let counter = EntityAllocator::resume_at(next);
        entities.check(&counter, declared)?;
        Ok((entities, counter))
    }

    /// The table's checks (G02 Design note 4): I1, I2 and I4 of its rows, I6 (every ID below the
    /// counter) and I7 (every kind among `declared`).
    ///
    /// # Errors
    ///
    /// The first invariant broken, as "entities".
    pub(crate) fn check(
        &self,
        counter: &EntityAllocator,
        declared: &[KindId],
    ) -> Result<(), RestoreError> {
        self.rows.check("entities", None)?;
        if counter.next().get() > LAST_COUNTER {
            return Err(RestoreError::new("entities", Invariant::Counter, None));
        }
        if let Some(&last) = self.rows.ids.last()
            && last >= counter.next()
        {
            return Err(RestoreError::new(
                "entities",
                Invariant::Counter,
                Some(last),
            ));
        }
        match self.iter().find(|(_, kind)| !declared.contains(kind)) {
            Some((id, _)) => Err(RestoreError::new(
                "entities",
                Invariant::UnknownKind,
                Some(id),
            )),
            None => Ok(()),
        }
    }

    /// Applies a sync's spawns, in ID order and above every live ID, then its closed despawn set,
    /// sorted, through the columns' merge (G02 Design note 3).
    pub(crate) fn apply(&mut self, spawns: &[(EntityId, KindId)], despawned: &[EntityId]) {
        self.rows.append(spawns.iter().copied());
        self.rows.remove_rows(despawned.iter().copied(), &[]);
    }

    /// The live entities.
    #[inline]
    #[must_use]
    pub fn len(&self) -> usize {
        self.rows.len()
    }

    /// Whether no entity is live.
    #[inline]
    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.rows.is_empty()
    }

    /// Whether `id` is live.
    #[inline]
    #[must_use]
    pub fn is_live(&self, id: impl Into<EntityId>) -> bool {
        self.rows.contains(id)
    }

    /// The kind of `id`, if it is live.
    #[inline]
    #[must_use]
    pub fn kind_of(&self, id: impl Into<EntityId>) -> Option<KindId> {
        self.rows.get(id).copied()
    }

    /// Each live entity and its kind, in ID order.
    #[inline]
    pub fn iter(&self) -> impl Iterator<Item = (EntityId, KindId)> + '_ {
        self.rows.iter().map(|(id, kind)| (id, *kind))
    }
}

/// The live table and the ID counter as plain data, for a snapshot (G02 Design note 15).
///
/// Its `Hash` is not the state hash, which is the canonicaliser's (G02.T5): `Hash` writes `usize`
/// lengths, 32 bits on wasm.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
#[cfg_attr(feature = "serde", serde(deny_unknown_fields))]
pub struct EntitiesSnapshot {
    /// The counter's next ID, above every ID handed out.
    pub next: EntityId,
    /// The live IDs, strictly increasing.
    pub ids: Vec<EntityId>,
    /// Each live entity's kind, aligned with `ids`.
    pub kinds: Vec<KindId>,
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

#[cfg(feature = "serde")]
impl<K> serde::Serialize for Id<K> {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        self.raw.serialize(serializer)
    }
}

/// A saved handle is restored as its ID is, and minted (R2.10); a stale one finds nothing.
#[cfg(feature = "serde")]
impl<'de, K> serde::Deserialize<'de> for Id<K> {
    fn deserialize<D: serde::Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        EntityId::deserialize(deserializer).map(Id::mint)
    }
}

#[cfg(test)]
mod tests;
