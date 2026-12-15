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

#[cfg(test)]
mod tests;
