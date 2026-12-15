//! The store: the session's world for `hyperion-game`, in safe Rust (plan G02).
//!
//! A store of entities in `EntityId` order: IDs from 1, never reused, and their saved counter
//! ([`EntityAllocator`]); typed handles ([`Id`]) and the live table ([`Entities`]); columns of
//! split arrays ([`Column`]), written through [`Mut`], which stamps each row with the session's
//! [`Tick`]. Safe Rust, with no dependency but its optional `serde`, under which every `u64` it
//! saves is 16 lowercase hex digits.

mod batch;
mod column;
mod entity;
mod error;
mod tick;

pub use batch::{StructuralBatch, SyncStats};
pub use column::{Column, Mut};
pub use entity::{Entities, EntityAllocator, EntityId, Id, Kind, KindId};
pub use error::{Invariant, RestoreError};
pub use tick::Tick;

/// What the macros' expansions call, and nothing else may (G02 Provides): the per-column steps of
/// a sync, which `columns!` and `world!` (G02.T4.a) write calls to in the calling crate.
#[doc(hidden)]
pub mod __private {
    use crate::{Column, Entities, EntityId, KindId, StructuralBatch, SyncStats, Tick};

    /// A column's start of a tick.
    pub fn begin_tick<T>(column: &mut Column<T>, now: Tick) {
        column.begin_tick(now);
    }

    /// A column's part of a sync: its batch and the closed despawn set, against the live table
    /// after the sync.
    pub fn apply<T>(
        column: &mut Column<T>,
        batch: &mut StructuralBatch<T>,
        despawned: &[EntityId],
        live: &Entities,
        stats: &mut SyncStats,
    ) {
        column.apply(batch, despawned, live, stats);
    }

    /// The live table's part of a sync: the spawns, then the closed despawn set.
    pub fn apply_entities(
        entities: &mut Entities,
        spawns: &[(EntityId, KindId)],
        despawned: &[EntityId],
    ) {
        entities.apply(spawns, despawned);
    }
}
