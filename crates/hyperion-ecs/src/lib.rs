//! The store: the session's world for `hyperion-game`, in safe Rust (plan G02).
//!
//! A store of entities in `EntityId` order: IDs from 1, never reused, and their saved counter
//! ([`EntityAllocator`]); typed handles ([`Id`]) and the live table ([`Entities`]); columns of
//! split arrays ([`Column`]), written through [`Mut`], which stamps each row with the session's
//! [`Tick`]. Safe Rust, with no dependency but its optional `serde`, under which every `u64` it
//! saves is 16 lowercase hex digits.

mod column;
mod entity;
mod error;
mod tick;

pub use column::{Column, Mut};
pub use entity::{Entities, EntityAllocator, EntityId, Id, Kind, KindId};
pub use error::{Invariant, RestoreError};
pub use tick::Tick;
