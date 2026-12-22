//! The harness play is tested with: systems over the test components, code and no state (plan G03,
//! Design note 16).
//!
//! It is compiled for the crate's own tests and under the `testing` feature, which gates harness
//! code alone: no kind, column or variant of a saved, hashed or logged type is here.

pub mod systems;
