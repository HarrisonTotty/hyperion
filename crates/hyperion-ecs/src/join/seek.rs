//! The leapfrog's galloping seek (G02 Design note 12; research §2.12 A).

use crate::entity::EntityId;

/// The first index at or after `from` whose ID is at least `target`, or `ids.len()`.
///
/// It gallops: probes 1, 2, 4, … rows past `from`, its first probe the next row, so equal lengths
/// cost about a merge, then binary-searches the last step: O(log d) for a seek of d rows.
///
/// Inlined for note 17: every generic join calls it a row, compiled in the caller's crate, and
/// automatic cross-crate inlining skips a function that calls another.
#[inline]
#[must_use]
pub(crate) fn gallop(ids: &[EntityId], from: usize, target: EntityId) -> usize {
    if ids.get(from).is_none_or(|id| *id >= target) {
        return from;
    }
    let (mut below, mut step) = (from, 1);
    let mut probe = from + 1;
    while ids.get(probe).is_some_and(|id| *id < target) {
        below = probe;
        step *= 2;
        probe = below + step;
    }
    let end = probe.min(ids.len());
    below + 1 + ids[below + 1..end].partition_point(|id| *id < target)
}
