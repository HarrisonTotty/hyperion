//! The queue's owner index: every event of an entity cancelled at once (G02 Design note 13, R2.7).

use super::{EventQueue, EventSeq};
use crate::entity::EntityId;

impl<K: Ord + Copy, E> EventQueue<K, E> {
    /// Cancels every live event `owner` owns, through the owner index, in O(m log n); returns how
    /// many it removed. G03 calls it for each despawned entity after a sync (R2.7).
    pub fn cancel_owned(&mut self, owner: impl Into<EntityId>) -> u64 {
        let owner = owner.into();
        let range = (owner, EventSeq(0))..=(owner, EventSeq(u64::MAX));
        let mut cancelled = 0;
        while let Some((&key, &at)) = self.by_owner.range(range.clone()).next() {
            self.by_owner.remove(&key);
            self.entries.remove(&(at, key.1));
            cancelled += 1;
        }
        cancelled
    }

    /// The greatest ID that owns a live event, if any does; O(log n).
    ///
    /// [`EventQueue::restore`] refuses the queue's snapshot beside an ID counter not above it.
    #[must_use]
    pub fn greatest_owner(&self) -> Option<EntityId> {
        self.by_owner.last_key_value().map(|((owner, _), _)| *owner)
    }
}
