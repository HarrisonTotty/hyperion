//! The column: one component's rows in `EntityId` order, as split arrays (G02 Design notes 4 to 6).

use std::ops::{Deref, DerefMut};

use crate::entity::{Entities, EntityId};
use crate::error::{Invariant, RestoreError};
use crate::tick::Tick;

/// One component's rows: `ids` strictly increasing, each row's stamp and value at the same index.
///
/// `ids` alone serve searches and joins, `stamps` alone change checks, and `values` stay apart, so
/// a join walks the IDs while it hands out values (G02 Design note 4). A zero-sized tag's values
/// allocate nothing. Stamps and the summary are outside the snapshot and the hash (R2.3). Never
/// `Clone`, never serde (R2.2): its rows leave through a snapshot.
#[derive(Debug)]
pub struct Column<T> {
    pub(crate) ids: Vec<EntityId>,
    pub(crate) stamps: Vec<Tick>,
    pub(crate) values: Vec<T>,
    pub(crate) summary: Tick,
    pub(crate) now: Tick,
}

impl<T> Default for Column<T> {
    fn default() -> Self {
        Column::new()
    }
}

impl<T> Column<T> {
    /// An empty column.
    #[must_use]
    pub const fn new() -> Self {
        Column {
            ids: Vec::new(),
            stamps: Vec::new(),
            values: Vec::new(),
            summary: Tick::ZERO,
            now: Tick::ZERO,
        }
    }

    /// A column of sorted rows, each stamped `now` (restore's; G02 Design note 15). The rows are
    /// not checked here: [`Column::check`] is.
    #[must_use]
    #[cfg_attr(
        not(test),
        expect(
            dead_code,
            reason = "the sync and restore call it from G02.T3 and T4.b"
        )
    )]
    pub(crate) fn from_sorted(ids: Vec<EntityId>, values: Vec<T>, now: Tick) -> Self {
        let stamps = vec![now; ids.len()];
        Column {
            ids,
            stamps,
            values,
            summary: now,
            now,
        }
    }

    /// The rows held.
    #[inline]
    #[must_use]
    pub fn len(&self) -> usize {
        self.ids.len()
    }

    /// Whether no row is held.
    #[inline]
    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.ids.is_empty()
    }

    /// The rows' IDs, strictly increasing, aligned with [`Column::values`].
    #[inline]
    #[must_use]
    pub fn ids(&self) -> &[EntityId] {
        &self.ids
    }

    /// The rows' values, aligned with [`Column::ids`].
    #[inline]
    #[must_use]
    pub fn values(&self) -> &[T] {
        &self.values
    }

    /// Whether `id` has a row.
    #[inline]
    #[must_use]
    pub fn contains(&self, id: EntityId) -> bool {
        self.ids.binary_search(&id).is_ok()
    }

    /// The row of `id`, found by binary search; a stale ID finds nothing.
    #[inline]
    #[must_use]
    pub fn get(&self, id: EntityId) -> Option<&T> {
        let i = self.ids.binary_search(&id).ok()?;
        Some(&self.values[i])
    }

    /// The row of `id`, to write: [`Mut`] stamps it on `deref_mut`. A hit marks the column's
    /// summary, conservatively (G02 Design note 6).
    #[must_use]
    pub fn get_mut(&mut self, id: EntityId) -> Option<Mut<'_, T>> {
        let i = self.ids.binary_search(&id).ok()?;
        self.summary = self.now;
        Some(Mut {
            value: &mut self.values[i],
            stamp: &mut self.stamps[i],
            now: self.now,
        })
    }

    /// The rows in ID order, the only order there is.
    pub fn iter(&self) -> impl Iterator<Item = (EntityId, &T)> {
        self.ids.iter().copied().zip(&self.values)
    }

    /// The rows in ID order, to write; marks the column's summary, conservatively.
    pub fn iter_mut(&mut self) -> impl Iterator<Item = (EntityId, Mut<'_, T>)> {
        self.summary = self.now;
        let now = self.now;
        self.ids
            .iter()
            .copied()
            .zip(self.stamps.iter_mut().zip(&mut self.values))
            .map(move |(id, (stamp, value))| (id, Mut { value, stamp, now }))
    }

    /// The bytes the column's buffers reserve, for tests; banned in the game (R4.28). A zero-sized
    /// type's reserve none.
    #[must_use]
    pub fn buffer_bytes(&self) -> u64 {
        bytes(&self.ids) + bytes(&self.stamps) + bytes(&self.values)
    }

    /// Checks I1 (equal lengths), I2 (`ids` strictly increasing), I3 (every ID live in `live`,
    /// when given) and I4 (the summary at least every stamp), naming `column` in the error.
    ///
    /// # Errors
    ///
    /// The first invariant broken, with the ID to blame where there is one.
    #[cfg_attr(
        not(test),
        expect(
            dead_code,
            reason = "the sync and restore call it from G02.T3 and T4.b"
        )
    )]
    pub(crate) fn check(
        &self,
        column: &'static str,
        live: Option<&Entities>,
    ) -> Result<(), RestoreError> {
        let broken = |invariant, id| Err(RestoreError::new(column, invariant, id));
        if self.stamps.len() != self.ids.len() || self.values.len() != self.ids.len() {
            return broken(Invariant::Lengths, None);
        }
        if let Some(pair) = self.ids.windows(2).find(|pair| pair[0] >= pair[1]) {
            return broken(Invariant::Order, Some(pair[1]));
        }
        if let Some(live) = live
            && let Some(&id) = self.ids.iter().find(|&&id| !live.is_live(id))
        {
            return broken(Invariant::Live, Some(id));
        }
        if let Some((&id, _)) = self
            .ids
            .iter()
            .zip(&self.stamps)
            .find(|(_, s)| **s > self.summary)
        {
            return broken(Invariant::Summary, Some(id));
        }
        Ok(())
    }
}

/// The bytes a vector reserves.
pub(crate) fn bytes<T>(v: &Vec<T>) -> u64 {
    let reserved = v.capacity().saturating_mul(size_of::<T>());
    u64::try_from(reserved).expect("a vector reserves at most isize::MAX bytes")
}

/// A row to write: reading it stamps nothing, and `deref_mut` stamps it with the column's tick, as
/// Bevy's `Mut` (G02 Design note 6).
#[derive(Debug)]
pub struct Mut<'a, T> {
    value: &'a mut T,
    stamp: &'a mut Tick,
    now: Tick,
}

impl<T> Deref for Mut<'_, T> {
    type Target = T;

    #[inline]
    fn deref(&self) -> &T {
        self.value
    }
}

impl<T> DerefMut for Mut<'_, T> {
    #[inline]
    fn deref_mut(&mut self) -> &mut T {
        *self.stamp = self.now;
        self.value
    }
}

#[cfg(test)]
mod tests;
