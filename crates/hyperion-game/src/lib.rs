//! HYPERION's play: a session's world and the rules that play it, versioned by [`PLAY_VERSION`].
//!
//! The crate holds what the game simulation brainstorm gives `hyperion-game` ("Crates and
//! boundaries"): the session's world over the store, its components, systems and commands, the
//! tick contract over the sim's universe time, snapshots, the play version and the game's tag
//! registry. It is a pure crate, as the sim is: it does no I/O, reads no clock, spawns no thread
//! and has no async code, and the same snapshot and commands give the same state, bit for bit,
//! natively and on `wasm32-wasip1`. Its reads of the generator follow the sim-determinism skill;
//! its own counters are saved state, and a change to what it plays bumps [`PLAY_VERSION`], never
//! the generator version. Its `clippy.toml` holds the determinism crates' bans and the game's own
//! (plan G03, Design note 1).

mod command;
mod event;
pub mod fixtures;
mod game;
mod lattice;
mod log;
mod schedule;
pub mod tags;
#[cfg(any(test, feature = "testing"))]
pub mod testing;
mod tick;
mod version;
mod world;

pub use command::{
    Command, CommandOutcome, CommandSeq, Origin, Rejection, SourceId, Stamped, Stamper,
};
pub use event::{EventTime, GameEvent};
pub use game::saved::{GameSnapshot, RestoreGameError};
pub use game::{Game, GameStart, StartGameError, TickContext};
pub use lattice::{BuildLatticeLevelError, GRID_G, Lattice, LatticeLevel};
pub use log::{Applied, CommandLog, Cut, HASH_INTERVAL, TickRecord};
pub use schedule::{Phase, Schedule, SystemFn};
pub use tick::{BuildTimeRateError, TICK_SLOT, Tick, TickSpan, TimeRate};
pub use version::{PLAY_VERSION, PlayVersion};
pub use world::{Commands, Core, CoreBatch, CoreSnapshot, HeldAt, World, WorldSnapshot};
