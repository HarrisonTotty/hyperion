//! The event queue: future events keyed by time, cancelled exactly (G02 Design note 13; R2.7).

mod owner;
mod serde;

use std::collections::BTreeMap;

use crate::canon::{Canonical, Canonicaliser};
use crate::entity::{EntityAllocator, EntityId};
use crate::error::{Invariant, RestoreError};

/// An event's sequence number: unique, from a saved counter, so same-time events pop in the order
/// they were scheduled.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct EventSeq(u64);

impl EventSeq {
    /// The number: a handler's own moment, as a draw's key.
    #[inline]
    #[must_use]
    pub const fn get(self) -> u64 {
        self.0
    }
}

/// A scheduled event's handle: its time and sequence number. A stale one cancels nothing.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct EventHandle<K> {
    at: K,
    seq: EventSeq,
}

impl<K: Copy> EventHandle<K> {
    /// The event's time.
    #[must_use]
    pub const fn at(self) -> K {
        self.at
    }

    /// The event's sequence number.
    #[must_use]
    pub const fn seq(self) -> EventSeq {
        self.seq
    }
}

/// An event popped as due.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct DueEvent<K, E> {
    /// Its handle.
    pub handle: EventHandle<K>,
    /// The entity that owns it, if one does.
    pub owner: Option<EntityId>,
    /// The event.
    pub event: E,
}

/// The queue's live entries as plain data, in key order, with the sequence counter.
#[derive(Clone, Debug, PartialEq, Eq)]
#[cfg_attr(feature = "serde", derive(::serde::Serialize, ::serde::Deserialize))]
#[cfg_attr(feature = "serde", serde(deny_unknown_fields))]
pub struct EventQueueSnapshot<K, E> {
    /// The next sequence number, above every one handed out.
    pub next_seq: EventSeq,
    /// Each live entry: its time, sequence number, owner and event, in `(time, seq)` order.
    pub entries: Vec<(K, EventSeq, Option<EntityId>, E)>,
}

/// Future events keyed by `(time, seq)`, with an owner index, so `cancel` and `cancel_owned`
/// remove exactly and the queue stays at its live size (G02 Design note 13).
#[derive(Debug)]
pub struct EventQueue<K, E> {
    entries: BTreeMap<(K, EventSeq), (Option<EntityId>, E)>,
    by_owner: BTreeMap<(EntityId, EventSeq), K>,
    next_seq: EventSeq,
}

impl<K: Ord + Copy, E> Default for EventQueue<K, E> {
    fn default() -> Self {
        EventQueue::new()
    }
}

impl<K: Ord + Copy, E> EventQueue<K, E> {
    /// An empty queue.
    #[must_use]
    pub const fn new() -> Self {
        EventQueue {
            entries: BTreeMap::new(),
            by_owner: BTreeMap::new(),
            next_seq: EventSeq(0),
        }
    }

    /// The live events.
    #[must_use]
    pub fn len(&self) -> usize {
        self.entries.len()
    }

    /// Whether no event is live.
    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.entries.is_empty()
    }

    /// Schedules `event` at `at`, owned by `owner` if given; O(log n).
    ///
    /// # Panics
    ///
    /// Past `u64::MAX` events: unreachable.
    pub fn schedule(&mut self, at: K, owner: Option<EntityId>, event: E) -> EventHandle<K> {
        let seq = self.next_seq;
        self.next_seq = EventSeq(
            seq.0
                .checked_add(1)
                .expect("u64::MAX events are never scheduled"),
        );
        self.entries.insert((at, seq), (owner, event));
        if let Some(owner) = owner {
            self.by_owner.insert((owner, seq), at);
        }
        EventHandle { at, seq }
    }

    /// Cancels the event `handle` names, if it is still live; `false` for a stale handle.
    pub fn cancel(&mut self, handle: EventHandle<K>) -> bool {
        match self.entries.remove(&(handle.at, handle.seq)) {
            Some((owner, _)) => {
                if let Some(owner) = owner {
                    self.by_owner.remove(&(owner, handle.seq));
                }
                true
            }
            None => false,
        }
    }

    /// The time of the first event, if any.
    #[must_use]
    pub fn next_time(&self) -> Option<K> {
        self.entries.first_key_value().map(|((at, _), _)| *at)
    }

    /// Pops the first event due at or before `until`, in `(time, seq)` order.
    pub fn pop_due(&mut self, until: K) -> Option<DueEvent<K, E>> {
        let entry = self.entries.first_entry()?;
        if entry.key().0 > until {
            return None;
        }
        let ((at, seq), (owner, event)) = entry.remove_entry();
        if let Some(owner) = owner {
            self.by_owner.remove(&(owner, seq));
        }
        Some(DueEvent {
            handle: EventHandle { at, seq },
            owner,
            event,
        })
    }

    /// Each live event with its handle and owner, in `(time, seq)` order.
    pub fn iter(&self) -> impl Iterator<Item = (EventHandle<K>, Option<EntityId>, &E)> + '_ {
        self.entries
            .iter()
            .map(|(&(at, seq), (owner, event))| (EventHandle { at, seq }, *owner, event))
    }

    /// The live entries and the counter, copied.
    #[must_use]
    pub fn snapshot(&self) -> EventQueueSnapshot<K, E>
    where
        E: Clone,
    {
        EventQueueSnapshot {
            next_seq: self.next_seq,
            entries: self
                .entries
                .iter()
                .map(|(&(at, seq), (owner, event))| (at, seq, *owner, event.clone()))
                .collect(),
        }
    }

    /// The queue a snapshot saved, its owner index rebuilt, checked against the world's counter.
    ///
    /// # Errors
    ///
    /// As "events": [`Invariant::Order`] for entries not in strictly increasing `(time, seq)`
    /// order or a sequence number repeated, which would merge two entries or two owners' index
    /// keys; [`Invariant::Counter`] for a sequence number at or above the saved counter, a saved
    /// counter past 2⁶³, where it could run out, or an owner at or above `counter`'s next ID
    /// (R2.10), naming the owner.
    pub fn restore(
        snapshot: EventQueueSnapshot<K, E>,
        counter: &EntityAllocator,
    ) -> Result<Self, RestoreError> {
        let broken = |invariant, id| Err(RestoreError::new("events", invariant, id));
        let mut seqs: Vec<EventSeq> = snapshot.entries.iter().map(|entry| entry.1).collect();
        seqs.sort_unstable();
        if seqs.windows(2).any(|pair| pair[0] == pair[1]) {
            return broken(Invariant::Order, None);
        }
        if snapshot.next_seq.0 > crate::entity::LAST_COUNTER {
            return broken(Invariant::Counter, None);
        }
        let mut queue = EventQueue::new();
        queue.next_seq = snapshot.next_seq;
        for (at, seq, owner, event) in snapshot.entries {
            if queue
                .entries
                .last_key_value()
                .is_some_and(|(last, _)| *last >= (at, seq))
            {
                return broken(Invariant::Order, None);
            }
            if seq >= queue.next_seq {
                return broken(Invariant::Counter, None);
            }
            if owner.is_some_and(|o| o >= counter.next()) {
                return broken(Invariant::Counter, owner);
            }
            queue.entries.insert((at, seq), (owner, event));
            if let Some(owner) = owner {
                queue.by_owner.insert((owner, seq), at);
            }
        }
        Ok(queue)
    }
}

/// The queue's hash: the counter and the live entries in key order, each its time, sequence
/// number, owner and event; nothing of a cancelled or popped event.
impl<K: Ord + Copy + Canonical, E: Canonical> Canonical for EventQueue<K, E> {
    fn canon(&self, c: &mut Canonicaliser) {
        self.next_seq.canon(c);
        c.word(crate::column::count(self.entries.len()));
        for ((at, seq), (owner, event)) in &self.entries {
            at.canon(c);
            seq.canon(c);
            owner.canon(c);
            event.canon(c);
        }
    }
}

#[cfg(test)]
mod tests;
