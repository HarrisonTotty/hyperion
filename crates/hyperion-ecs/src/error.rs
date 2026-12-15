//! The store's one error: a broken invariant, found by restore or by a check after a sync
//! (G02 Design notes 4 and 20).

use std::fmt;

use crate::entity::EntityId;

/// The invariant a column, the entity table or the event queue breaks (G02 Design note 4).
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum Invariant {
    /// I1: a column's `ids`, `stamps` and `values` differ in length.
    Lengths,
    /// I2: the `ids` are not strictly increasing.
    Order,
    /// I3: a row's ID is not live in the entity table.
    Live,
    /// I4: the column's summary is below a row's stamp.
    Summary,
    /// I5: a relation's index differs from its rows' (target, source) pairs, sorted.
    Index,
    /// I6: an ID in the store's own fields is at or above the counter.
    Counter,
    /// I7: a live relation's target is of another kind than the relation's.
    TargetKind,
    /// I7: an entity's kind is not declared.
    UnknownKind,
}

impl fmt::Display for Invariant {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(match self {
            Invariant::Lengths => "its ids, stamps and values differ in length",
            Invariant::Order => "its ids are not strictly increasing",
            Invariant::Live => "a row's id is not live",
            Invariant::Summary => "its summary is below a row's stamp",
            Invariant::Index => "its index differs from its rows",
            Invariant::Counter => "an id is at or above the counter",
            Invariant::TargetKind => "a relation targets an entity of another kind",
            Invariant::UnknownKind => "an entity's kind is not declared",
        })
    }
}

/// What restore or a check refused: the column (or "entities", "events"), the invariant broken
/// and the ID where one is to blame.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub struct RestoreError {
    column: &'static str,
    invariant: Invariant,
    id: Option<EntityId>,
}

impl RestoreError {
    /// The error for `column` breaking `invariant`, at `id` if one is to blame.
    #[must_use]
    #[cfg_attr(
        not(test),
        expect(
            dead_code,
            reason = "the sync and restore call it from G02.T3 and T4.b"
        )
    )]
    pub(crate) const fn new(
        column: &'static str,
        invariant: Invariant,
        id: Option<EntityId>,
    ) -> Self {
        RestoreError {
            column,
            invariant,
            id,
        }
    }

    /// The column that broke it: the group's type and the column, as `Hulls.heat` (`columns!`
    /// cannot see the world's field name), or "entities" or "events".
    #[must_use]
    pub const fn column(&self) -> &'static str {
        self.column
    }

    /// The invariant broken.
    #[must_use]
    pub const fn invariant(&self) -> Invariant {
        self.invariant
    }

    /// The ID to blame, if there is one.
    #[must_use]
    pub const fn id(&self) -> Option<EntityId> {
        self.id
    }
}

impl fmt::Display for RestoreError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}: {}", self.column, self.invariant)?;
        if let Some(id) = self.id {
            write!(f, " (entity {:016x})", id.get())?;
        }
        Ok(())
    }
}

impl std::error::Error for RestoreError {}
