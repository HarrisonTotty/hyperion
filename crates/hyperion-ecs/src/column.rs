//! The column: one component's rows in `EntityId` order, as split arrays (G02 Design notes 4 to 6).

mod keep;

use std::ops::{Deref, DerefMut};

use crate::batch::{Op, StructuralBatch, SyncStats};
use crate::entity::{Entities, EntityId};
use crate::error::{Invariant, RestoreError};
use crate::join::Write;
use crate::tick::Tick;

/// One component's rows: `ids` strictly increasing, each row's stamp and value at the same index.
///
/// `ids` alone serve searches and joins, `stamps` alone change checks, and `values` stay apart, so
/// a join walks the IDs while it hands out values (G02 Design note 4). A zero-sized tag's values
/// allocate nothing. Stamps, the summary and the removal log are outside the snapshot and the hash
/// (R2.3). Never `Clone`, never serde (R2.2): its rows leave through a snapshot.
///
/// A column comes only with its group, from a world, so nothing outside one can make a fresh column,
/// at tick 0 and without its `keep` mark, to put in a group's place (the design review's finding 6).
/// It has no public constructor (`a_column_cannot_be_made_outside_a_world`):
///
/// ```compile_fail
/// let column: hyperion_ecs::Column<u64> = hyperion_ecs::Column::new();
/// ```
///
/// and no `Default`, so it cannot be taken from its group either
/// (`a_column_cannot_be_taken_from_its_group`):
///
/// ```compile_fail
/// fn clear(column: &mut hyperion_ecs::Column<u64>) {
///     drop(std::mem::take(column));
/// }
/// ```
///
/// One moved in from another world, by assignment or `mem::swap`, panics at the next sync with
/// commands pending if the two worlds' ticks differ, as a fresh world's tick 0 and a running one's
/// do (`a_column_from_another_world_is_refused_at_the_sync`).
#[derive(Debug)]
pub struct Column<T> {
    pub(crate) ids: Vec<EntityId>,
    pub(crate) stamps: Vec<Tick>,
    pub(crate) values: Vec<T>,
    pub(crate) summary: Tick,
    pub(crate) now: Tick,
    /// The IDs this tick's syncs removed, in removal order; cleared by `begin_tick` (note 7).
    pub(crate) removed: Vec<EntityId>,
    /// `values`' tail during a middle insert, drained once; empty between syncs (note 8).
    pub(crate) tail: Vec<T>,
    /// A `keep` column's despawned values, which `take_despawned` drains; `None` for another.
    pub(crate) kept: Option<Vec<(EntityId, T)>>,
}

/// A column's rows as plain data, for a snapshot: `ids` and `values`, no stamps, log or summary.
///
/// Plain data for G05's writer (G02 Design note 15, R2.2). Its `Hash` is not the state hash, which
/// is the canonicaliser's (G02.T5): `Hash` writes `usize` lengths, 32 bits on wasm.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
#[cfg_attr(feature = "serde", serde(deny_unknown_fields))]
pub struct ColumnSnapshot<T> {
    /// The rows' IDs, strictly increasing.
    pub ids: Vec<EntityId>,
    /// The rows' values, aligned with `ids`.
    pub values: Vec<T>,
}

/// The removal runs drained one by one; more go by one `extract_if` an array (G02 note 8, R4.5).
const MAX_RUNS: usize = 4;

impl<T> Column<T> {
    /// An empty column.
    #[must_use]
    pub(crate) const fn new() -> Self {
        Column {
            ids: Vec::new(),
            stamps: Vec::new(),
            values: Vec::new(),
            summary: Tick::ZERO,
            now: Tick::ZERO,
            removed: Vec::new(),
            tail: Vec::new(),
            kept: None,
        }
    }

    /// A column of sorted rows, each stamped `now`, with a quarter of headroom, `len + len / 4`.
    ///
    /// Restore's constructor (G02 Design note 15); the rows are not checked here: [`Column::check`]
    /// is.
    #[must_use]
    pub(crate) fn from_sorted(mut ids: Vec<EntityId>, mut values: Vec<T>, now: Tick) -> Self {
        let headroom = ids.len() / 4;
        ids.reserve_exact(headroom);
        values.reserve_exact(headroom);
        let mut stamps = Vec::with_capacity(ids.len() + headroom);
        stamps.resize(ids.len(), now);
        Column {
            ids,
            stamps,
            values,
            summary: now,
            now,
            removed: Vec::new(),
            tail: Vec::new(),
            kept: None,
        }
    }

    /// The column's rows, copied (a memcpy for `Copy` values).
    #[must_use]
    pub(crate) fn snapshot(&self) -> ColumnSnapshot<T>
    where
        T: Clone,
    {
        ColumnSnapshot {
            ids: self.ids.clone(),
            values: self.values.clone(),
        }
    }

    /// The column a snapshot saved, checked and stamped `now`, with a quarter of headroom.
    ///
    /// I1 to I3 are checked (I3 against `live` where given) and `len + len / 4` rows reserved (G02
    /// Design note 15).
    ///
    /// # Errors
    ///
    /// The first invariant the rows break, naming `name`.
    pub(crate) fn restore(
        snapshot: ColumnSnapshot<T>,
        now: Tick,
        name: &'static str,
        live: Option<&Entities>,
    ) -> Result<Self, RestoreError> {
        let ColumnSnapshot { ids, values } = snapshot;
        if values.len() != ids.len() {
            return Err(RestoreError::new(name, Invariant::Lengths, None));
        }
        let column = Column::from_sorted(ids, values, now);
        column.check(name, live)?;
        Ok(column)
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
    pub fn contains(&self, id: impl Into<EntityId>) -> bool {
        self.ids.binary_search(&id.into()).is_ok()
    }

    /// The row of `id`, found by binary search; a stale ID finds nothing.
    #[inline]
    #[must_use]
    pub fn get(&self, id: impl Into<EntityId>) -> Option<&T> {
        let i = self.ids.binary_search(&id.into()).ok()?;
        Some(&self.values[i])
    }

    /// The row of `id`, to write: [`Mut`] stamps it on `deref_mut`.
    ///
    /// A hit marks the column's summary, conservatively (G02 Design note 6).
    #[must_use]
    pub fn get_mut(&mut self, id: impl Into<EntityId>) -> Option<Mut<'_, T>> {
        let i = self.ids.binary_search(&id.into()).ok()?;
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

    /// The column as a join's written term (G02 Design note 12); marks the column's summary,
    /// conservatively.
    pub fn write(&mut self) -> Write<'_, T> {
        self.summary = self.now;
        Write {
            ids: &self.ids,
            stamps: self.stamps.iter_mut(),
            values: self.values.iter_mut(),
            at: 0,
            taken: 0,
            now: self.now,
        }
    }

    /// The bytes the column's buffers reserve, for tests; banned in the game (R4.28).
    ///
    /// A zero-sized type's reserve none.
    #[must_use]
    pub fn buffer_bytes(&self) -> u64 {
        bytes(&self.ids)
            + bytes(&self.stamps)
            + bytes(&self.values)
            + bytes(&self.removed)
            + bytes(&self.tail)
            + self.kept.as_ref().map_or(0, bytes)
    }

    /// The rows stamped after `since`, in ID order.
    ///
    /// Exact for `since` at or after the restore tick, every row for an older one. One comparison
    /// when the summary is at or before `since`, else a scan of the stamps (G02 Design note 6). The
    /// views' rebuild alone reads it (R2.4).
    pub fn changed_since(&self, since: Tick) -> impl Iterator<Item = (EntityId, &T)> {
        let rows = if self.summary <= since {
            0
        } else {
            self.ids.len()
        };
        self.ids[..rows]
            .iter()
            .zip(&self.stamps[..rows])
            .zip(&self.values[..rows])
            .filter(move |((_, stamp), _)| **stamp > since)
            .map(|((id, _), value)| (*id, value))
    }

    /// The IDs removed since `since`: this tick's removal log for `since` one tick before the
    /// column's, nothing for `since` at or after it (G02 Design note 7). A restore starts with an
    /// empty log, so a view rebuilds whole after one.
    ///
    /// # Panics
    ///
    /// For an older `since`: the log holds one tick, and the views rebuild whole after a gap.
    #[must_use]
    pub fn removed_since(&self, since: Tick) -> &[EntityId] {
        if since >= self.now {
            &[]
        } else if since.next() == self.now {
            &self.removed
        } else {
            panic!(
                "removed_since({since:?}) at {:?}: the removal log holds one tick",
                self.now
            )
        }
    }

    /// Whether no row was written or inserted after `since`, in one comparison, conservatively: a
    /// column taken to write counts as touched (G02 Design note 6).
    #[inline]
    #[must_use]
    pub fn untouched_since(&self, since: Tick) -> bool {
        self.summary <= since
    }

    /// Starts a tick: the column's stamps from now on are `now`, and the removal log empties.
    pub(crate) fn begin_tick(&mut self, now: Tick) {
        self.now = now;
        self.removed.clear();
    }

    /// Applies one sync's batch and despawns (G02 Design note 8): the batch reduced to each ID's
    /// last op with the dead IDs' dropped, replacements written in place, removals (the batch's and
    /// the despawns' rows) by drained runs, then new rows appended or merged in place from the back.
    ///
    /// # Panics
    ///
    /// If `despawned` is not sorted, if the column's tick is not the live table's (a column of
    /// another world, put in this one's place: the design review's finding 6), or if a `keep`
    /// column still holds a value (G02 Design note 10).
    pub(crate) fn apply(
        &mut self,
        batch: &mut StructuralBatch<T>,
        despawned: &[EntityId],
        live: &Entities,
        stats: &mut SyncStats,
        name: &str,
    ) {
        assert!(despawned.is_sorted(), "a sync's despawn set is sorted");
        assert_eq!(
            self.now, live.rows.now,
            "{name}: the column's tick is not the world's, so it came from another world"
        );
        self.assert_taken(name);
        if batch.is_empty() && despawned.is_empty() {
            return;
        }
        batch.reduce(live, stats);
        let now = self.now;
        // The lengths, once, so the replacements' indexes need no check (G02 Design note 17).
        let n = self.ids.len();
        assert_eq!((self.stamps.len(), self.values.len()), (n, n));
        let mut from = 0;
        for (id, _, op) in &mut batch.ops {
            let found = self.ids[from..]
                .binary_search(id)
                .map(|i| i + from)
                .map_err(|i| i + from);
            from = match found {
                Ok(i) | Err(i) => i,
            };
            let insert = matches!(op, Op::Insert(_));
            match found {
                Ok(i) if insert => {
                    let Op::Insert(value) = std::mem::replace(op, Op::Done) else {
                        unreachable!("matched as an insert")
                    };
                    self.values[i] = value;
                    self.stamps[i] = now;
                    self.summary = now;
                    stats.inserted += 1;
                }
                Err(_) if !insert => *op = Op::Done,
                Ok(_) | Err(_) => {}
            }
        }
        let removals = batch
            .ops
            .iter()
            .filter(|op| matches!(op.2, Op::Remove))
            .map(|op| op.0);
        let candidates = Merged::new(removals, despawned.iter().copied());
        stats.removed += self.remove_rows(candidates, despawned);
        batch.ops.retain(|op| matches!(op.2, Op::Insert(_)));
        stats.inserted += count(batch.ops.len());
        self.insert_rows(&mut batch.ops);
    }

    /// Removes the rows of the `candidates` that have one (sorted IDs, others skipped), logging
    /// their IDs in order and moving a `keep` column's despawned values into its buffer.
    ///
    /// Each run goes by one `drain` of the three arrays for up to four runs, beyond that by one
    /// `extract_if` an array from the first, keyed by a cursor over the candidates. No scratch
    /// (R4.5). Returns the rows removed.
    pub(crate) fn remove_rows(
        &mut self,
        candidates: impl Iterator<Item = EntityId> + Clone,
        despawned: &[EntityId],
    ) -> u64 {
        let mut runs = [(0, 0); MAX_RUNS];
        let (mut count, mut used, mut many, mut from) = (0_u64, 0, false, 0);
        for id in candidates.clone() {
            let Ok(i) = self.ids[from..].binary_search(&id).map(|i| i + from) else {
                continue;
            };
            from = i + 1;
            count += 1;
            if used > 0 && runs[used - 1].1 == i {
                runs[used - 1].1 = i + 1;
            } else if used < MAX_RUNS {
                runs[used] = (i, i + 1);
                used += 1;
            } else {
                many = true;
            }
        }
        if count == 0 {
            return 0;
        }
        if many {
            let first = runs[0].0;
            let n = self.ids.len();
            assert_eq!((self.stamps.len(), self.values.len()), (n, n));
            let ids = &self.ids;
            let mut hits = Cursor::new(candidates.clone(), first);
            let values = self.values.extract_if(first.., |_| hits.next_row(ids));
            if self.kept.is_some() {
                let present = candidates
                    .clone()
                    .filter(|id| ids.binary_search(id).is_ok());
                for (value, id) in values.zip(present) {
                    keep::keep_or_drop(&mut self.kept, despawned, id, value);
                }
            } else {
                values.for_each(drop);
            }
            let mut hits = Cursor::new(candidates.clone(), first);
            self.stamps
                .extract_if(first.., |_| hits.next_row(ids))
                .for_each(drop);
            let mut hits = Cursor::new(candidates, first);
            let removed = self.ids.extract_if(first.., |id| hits.hit(*id));
            self.removed.extend(removed);
        } else {
            let mut gone = 0;
            for &(start, end) in &runs[..used] {
                let (start, end) = (start - gone, end - gone);
                self.removed.extend_from_slice(&self.ids[start..end]);
                for (id, value) in self.ids[start..end]
                    .iter()
                    .zip(self.values.drain(start..end))
                {
                    keep::keep_or_drop(&mut self.kept, despawned, *id, value);
                }
                self.stamps.drain(start..end);
                self.ids.drain(start..end);
                gone += end - start;
            }
        }
        count
    }

    /// Appends rows above the last ID, each stamped `now`: a spawn's path.
    ///
    /// # Panics
    ///
    /// If a row's ID is not above the last one's.
    pub(crate) fn append(&mut self, rows: impl ExactSizeIterator<Item = (EntityId, T)>) {
        self.reserve(rows.len());
        for (id, value) in rows {
            assert!(
                self.ids.last().is_none_or(|last| *last < id),
                "an appended row lies above the last"
            );
            self.ids.push(id);
            self.stamps.push(self.now);
            self.values.push(value);
            self.summary = self.now;
        }
    }

    /// Reserves room for `n` more rows in the three arrays.
    fn reserve(&mut self, n: usize) {
        self.ids.reserve(n);
        self.stamps.reserve(n);
        self.values.reserve(n);
    }

    /// Inserts new rows (sorted, absent, each `Op::Insert`), stamped `now`: pushed if all lie above
    /// the last ID, as spawns' always do; else merged in place, the `Copy` arrays from the back by
    /// `copy_within` and `values` through its tail, drained once, run by run (G02 Design note 8).
    pub(crate) fn insert_rows(&mut self, inserts: &mut Vec<(EntityId, u32, Op<T>)>) {
        let Some(&(first, _, _)) = inserts.first() else {
            return;
        };
        self.summary = self.now;
        if self.ids.last().is_none_or(|last| *last < first) {
            self.reserve(inserts.len());
            for (id, _, op) in inserts.drain(..) {
                let Op::Insert(value) = op else {
                    unreachable!("only inserts remain")
                };
                self.ids.push(id);
                self.stamps.push(self.now);
                self.values.push(value);
            }
            return;
        }
        let p = self.ids.partition_point(|id| *id < first);
        let old = self.ids.len();
        let total = old + inserts.len();
        self.ids.resize(total, first);
        self.stamps.resize(total, self.now);
        assert_eq!(self.stamps.len(), self.ids.len());
        let (mut read, mut write) = (old, total);
        for &(id, _, _) in inserts.iter().rev() {
            let start = self.ids[p..read].partition_point(|row| *row < id) + p;
            let run = read - start;
            self.ids.copy_within(start..read, write - run);
            self.stamps.copy_within(start..read, write - run);
            write -= run + 1;
            read = start;
            self.ids[write] = id;
            self.stamps[write] = self.now;
        }
        self.tail.extend(self.values.drain(p..));
        assert_eq!(self.values.len() + self.tail.len() + inserts.len(), total);
        let mut rest = self.tail.drain(..);
        for (id, _, op) in inserts.drain(..) {
            let Op::Insert(value) = op else {
                unreachable!("only inserts remain")
            };
            let at = self.ids[p..]
                .binary_search(&id)
                .expect("each insert's ID was merged")
                + p;
            let run = at - self.values.len();
            self.values.extend(rest.by_ref().take(run));
            self.values.push(value);
        }
        self.values.extend(rest);
    }

    /// Checks I1 (equal lengths), I2 (`ids` strictly increasing), I3 (every ID live in `live`,
    /// when given) and I4 (the summary at least every stamp), naming `column` in the error.
    ///
    /// # Errors
    ///
    /// The first invariant broken, with the ID to blame where there is one.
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

/// A count as a `u64`.
#[must_use]
pub(crate) fn count(n: usize) -> u64 {
    u64::try_from(n).expect("a usize is at most 64 bits on every target")
}

/// The bytes a vector reserves.
#[must_use]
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

impl<'a, T> Mut<'a, T> {
    /// A row to write, stamped `now` on `deref_mut`: a join's [`Write`](crate::Write) term's.
    #[must_use]
    pub(crate) const fn new(value: &'a mut T, stamp: &'a mut Tick, now: Tick) -> Self {
        Mut { value, stamp, now }
    }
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

impl<T: PartialEq> Mut<'_, T> {
    /// Writes `value` always, stamps the row only if it differs, and returns whether it did.
    ///
    /// A derived `PartialEq` holds −0.0 equal to +0.0, so skipping the write would leave other bits
    /// than an assignment (G02 Design note 6).
    pub fn set(&mut self, value: T) -> bool {
        let changed = *self.value != value;
        *self.value = value;
        if changed {
            *self.stamp = self.now;
        }
        changed
    }
}

/// Two sorted ID streams merged into one, ascending (removals and despawns hold no ID in common).
#[derive(Clone)]
pub(crate) struct Merged<A: Iterator<Item = EntityId>, B: Iterator<Item = EntityId>> {
    a: std::iter::Peekable<A>,
    b: std::iter::Peekable<B>,
}

impl<A: Iterator<Item = EntityId>, B: Iterator<Item = EntityId>> Merged<A, B> {
    #[must_use]
    pub(crate) fn new(a: A, b: B) -> Self {
        Merged {
            a: a.peekable(),
            b: b.peekable(),
        }
    }
}

impl<A: Iterator<Item = EntityId>, B: Iterator<Item = EntityId>> Iterator for Merged<A, B> {
    type Item = EntityId;

    fn next(&mut self) -> Option<EntityId> {
        match (self.a.peek(), self.b.peek()) {
            (Some(a), Some(b)) if b < a => self.b.next(),
            (Some(_), _) => self.a.next(),
            (None, _) => self.b.next(),
        }
    }
}

/// A forward cursor over sorted candidate IDs, asked row by row whether a row is one of them.
struct Cursor<I: Iterator<Item = EntityId>> {
    candidates: std::iter::Peekable<I>,
    row: usize,
}

impl<I: Iterator<Item = EntityId>> Cursor<I> {
    #[must_use]
    fn new(candidates: I, row: usize) -> Self {
        Cursor {
            candidates: candidates.peekable(),
            row,
        }
    }

    /// Whether `id`, the next row's, is a candidate.
    fn hit(&mut self, id: EntityId) -> bool {
        while self.candidates.next_if(|c| *c < id).is_some() {}
        self.candidates.next_if_eq(&id).is_some()
    }

    /// Whether the next row of `ids` (counted from the cursor's start) is a candidate.
    fn next_row(&mut self, ids: &[EntityId]) -> bool {
        let id = ids[self.row];
        self.row += 1;
        self.hit(id)
    }
}

#[cfg(test)]
mod tests;
