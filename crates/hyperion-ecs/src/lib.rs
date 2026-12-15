//! The store: the session's world for `hyperion-game`, in safe Rust (plan G02).
//!
//! A store of entities in `EntityId` order: IDs from 1, never reused, and their saved counter
//! ([`EntityAllocator`]); the session's [`Tick`]. Safe Rust, with no dependency but its optional
//! `serde`, under which every `u64` it saves is 16 lowercase hex digits.

mod entity;
mod tick;

pub use entity::{EntityAllocator, EntityId};
pub use tick::Tick;
