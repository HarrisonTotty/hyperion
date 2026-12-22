//! The store: the session's world for `hyperion-game`, in safe Rust (plan G02).
//!
//! A store of entities in `EntityId` order: IDs from 1, never reused, and their saved counter
//! ([`EntityAllocator`]); typed handles ([`Id`]) and the live table ([`Entities`]); columns of
//! split arrays ([`Column`]), written through [`Mut`], which stamps each row with the session's
//! [`Tick`]; structural changes queued in [`StructuralBatch`]es and applied at named syncs, in
//! place; relations ([`RelationColumn`]), indexed by target, with a policy for their target's
//! despawn; joins ([`join2`] to [`join4`]) by leapfrog; the state hash ([`Canonical`],
//! [`StateHash`]); the event queue ([`EventQueue`]); and `columns!` and `world!`, which write a
//! session's groups of columns, kept columns and [`Scratch`], and its world, with groups attached
//! to kinds ([`Attach`]), in the calling crate. Safe Rust, with no dependency but its optional
//! `serde`, under which every `u64` it saves is 16 lowercase hex digits.

mod batch;
mod canon;
mod column;
mod entity;
mod error;
mod event;
mod join;
mod relation;
mod scratch;
mod tick;
mod world;

pub use batch::{StructuralBatch, SyncStats};
pub use canon::{Canonical, Canonicaliser, StateHash};
pub use column::{Column, ColumnSnapshot, Mut};
pub use entity::{Entities, EntitiesSnapshot, EntityAllocator, EntityId, Id, Kind, KindId};
pub use error::{Invariant, RestoreError};
pub use event::{DueEvent, EventHandle, EventQueue, EventQueueSnapshot, EventSeq};
pub use join::{Not, Opt, Required, Term, Write, join2, join3, join4};
pub use relation::{OnTargetDespawn, Relation, RelationColumn};
pub use scratch::Scratch;
pub use tick::Tick;
#[doc(hidden)]
pub use world::__private;
pub use world::{Attach, Init};
