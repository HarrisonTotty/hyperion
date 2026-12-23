//! Structural batches: one column's queued inserts and removals, applied at a sync (G02 Design
//! note 8).

use crate::entity::{Entities, EntityId};

/// One queued operation on a column's row.
#[derive(Debug)]
pub(crate) enum Op<T> {
    /// Insert or replace the row with this value.
    Insert(T),
    /// Remove the row, if it has one.
    Remove,
    /// Already applied in this sync: a replacement written in place, or a removal of no row.
    Done,
}

/// One column's queued operations, `(id, seq, op)`, with `seq` a per-batch counter reset at each
/// sync, so nothing in it is saved (G02 Design note 8).
#[derive(Debug)]
pub struct StructuralBatch<T> {
    pub(crate) ops: Vec<(EntityId, u32, Op<T>)>,
    next: u32,
}

impl<T> Default for StructuralBatch<T> {
    fn default() -> Self {
        StructuralBatch {
            ops: Vec::new(),
            next: 0,
        }
    }
}

impl<T> StructuralBatch<T> {
    /// Queues an insert of `value` as `id`'s row, replacing any; the last op on an ID wins.
    ///
    /// # Panics
    ///
    /// After 2³² operations on one column between two syncs (some 64 GiB of them): unreachable.
    pub fn insert(&mut self, id: impl Into<EntityId>, value: T) {
        self.push(id.into(), Op::Insert(value));
    }

    /// Queues the removal of `id`'s row; the last op on an ID wins.
    ///
    /// # Panics
    ///
    /// After 2³² operations on one column between two syncs (some 64 GiB of them): unreachable.
    pub fn remove(&mut self, id: impl Into<EntityId>) {
        self.push(id.into(), Op::Remove);
    }

    /// The operations queued.
    #[must_use]
    pub fn len(&self) -> usize {
        self.ops.len()
    }

    /// Whether none is queued.
    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.ops.is_empty()
    }

    fn push(&mut self, id: EntityId, op: Op<T>) {
        let seq = self.next;
        self.next = seq
            .checked_add(1)
            .expect("a column takes fewer than 2³² operations, some 64 GiB, between two syncs");
        self.ops.push((id, seq, op));
    }

    /// Steps 1 and 2 of a sync (G02 Design note 8): sorts the ops by `(id, seq)` unless sorted
    /// (in place, and equal to a stable sort since `seq` is unique), reduces each ID's run to its
    /// last op, and drops every op on an ID not live after the sync, counting each in `stats`.
    pub(crate) fn reduce(&mut self, live: &Entities, stats: &mut SyncStats) {
        self.next = 0;
        if !self.ops.is_sorted_by_key(|op| (op.0, op.1)) {
            self.ops.sort_unstable_by_key(|op| (op.0, op.1));
        }
        // `dedup_by` keeps the earlier of two equal neighbours: swapping first keeps the later op.
        let mut dropped = 0;
        self.ops.dedup_by(|later, kept| {
            let same = later.0 == kept.0;
            if same {
                std::mem::swap(later, kept);
                dropped += u64::from(!live.is_live(kept.0));
            }
            same
        });
        let before = self.ops.len();
        self.ops.retain(|op| live.is_live(op.0));
        stats.dropped += dropped + crate::column::count(before - self.ops.len());
    }
}

/// What a sync did: entities spawned and despawned, rows inserted (replacements included) and
/// removed (despawns' included), and operations dropped for naming a dead ID.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash)]
pub struct SyncStats {
    /// Entities spawned, those despawned in their own span included, which `World::spawned`
    /// leaves out (decide-5).
    pub spawned: u64,
    /// Entities despawned, cascades included.
    pub despawned: u64,
    /// Rows inserted or replaced.
    pub inserted: u64,
    /// Rows removed, by a removal or a despawn.
    pub removed: u64,
    /// Operations dropped: on an ID not live after the sync, or a despawn of a dead ID.
    pub dropped: u64,
}

#[cfg(test)]
mod tests;
