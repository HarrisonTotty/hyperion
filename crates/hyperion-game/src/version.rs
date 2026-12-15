//! The play version: the version of the game's rules, beside the generator's.
//!
//! A universe is `(seed, generator_version)`, and a session plays it under the rules of one
//! [`PLAY_VERSION`]. A change to play output, a replay's hashes, a command's effect or a
//! snapshot's contents, bumps [`PLAY_VERSION`] once and re-blesses the game's goldens in the same
//! commit, and moves no generated output, so it never bumps the generator version (the game
//! simulation brainstorm, "Crates and boundaries"; plan G03, "Generator and play versions"). The
//! game's goldens carry both versions in their header, and the sim-determinism skill's
//! `golden_diff.py` holds them to both.

use std::fmt;

/// The version of the game's rules a session was played under.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct PlayVersion(u32);

/// The version of the game's rules in this build. Starts at 1.
pub const PLAY_VERSION: PlayVersion = PlayVersion::new(1);

impl PlayVersion {
    /// Wraps a version number, for instance one read from a save or a replay.
    #[must_use]
    pub const fn new(version: u32) -> Self {
        Self(version)
    }

    /// The version number.
    #[must_use]
    pub const fn get(self) -> u32 {
        self.0
    }
}

impl fmt::Display for PlayVersion {
    /// The number alone, as the goldens' `# play_version = <n>` line writes it.
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}", self.0)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn play_version_is_one() {
        assert_eq!(PLAY_VERSION.get(), 1);
        assert_eq!(PLAY_VERSION, PlayVersion::new(1));
    }

    #[test]
    fn play_version_displays_its_number() {
        assert_eq!(PlayVersion::new(12).to_string(), "12");
        assert!(PlayVersion::new(2) > PlayVersion::new(1));
    }
}
