//! Session streams: the game's random streams, keyed by an entity and a moment of play.
//!
//! A session's draws are keyed by entity, moment and purpose (the game simulation brainstorm's
//! "Randomness", as plan G03's Design note 11 corrects it): the purpose is a domain tag of scope
//! [`TagScope::Session`], and the entity and the moment are a [`SessionKey`]. The moment is what
//! the tag's registry entry states: a command's sequence number, an event's sequence number or a
//! lattice index at a named level, never a tick, whose boundaries move with the time rate. Nothing
//! of a stream is saved: the same seed, tag and key give the same words, so play never keeps a
//! stream's state between draws.
//!
//! # Keying
//!
//! [`Stream::open_session`] keys a stream in two steps, as [`RawEventKey`](super::RawEventKey)
//! does:
//!
//! | Step | Key                          | Counter                 | Gives                     |
//! | ---- | ---------------------------- | ----------------------- | ------------------------- |
//! | 1    | `(seed, tag's hash)`         | `(entity, moment)`      | one block: the key words  |
//! | 2    | step 1's two words           | `(0, block)`            | the stream's words        |
//!
//! The block function is a bijection on the counter for a fixed key, so two session keys under one
//! seed and tag give two different blocks in step 1, and so two unrelated streams in step 2: no two
//! keys share a stream. [`ObjectKey`](super::ObjectKey) and every generated stream are untouched.

use super::threefry::threefry2x64_20;
use super::{DomainTag, Seed, Stream, TagScope};

/// What a session stream is for, besides its tag: an entity of play and a moment.
///
/// `entity` is the raw value of the entity's ID, or 0 for the session itself, which no entity's ID
/// is; `moment` is the moment the tag's registry entry states: a command's sequence number, an
/// event's sequence number or a lattice index at a named level, never a tick. A lattice index is
/// an `i64`, negative before the epoch, and enters as its two's-complement bits,
/// `index.cast_unsigned()`, which loses nothing: index −1 is moment `u64::MAX`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct SessionKey {
    entity: u64,
    moment: u64,
}

impl SessionKey {
    /// The key of `entity`'s draws at `moment`; entity 0 is the session's own.
    #[must_use]
    pub const fn new(entity: u64, moment: u64) -> Self {
        Self { entity, moment }
    }

    /// The entity's raw ID, or 0 for the session.
    #[must_use]
    pub const fn entity(self) -> u64 {
        self.entity
    }

    /// The moment, as the tag states it.
    #[must_use]
    pub const fn moment(self) -> u64 {
        self.moment
    }
}

impl Stream {
    /// Opens the session stream of `key` under `tag` in the session of `seed`, at word 0.
    ///
    /// Step 1 is one block of [`threefry2x64_20`], key `(seed, tag's hash)` and counter
    /// `(entity, moment)`; step 2 is the stream whose key words are that block and whose counter
    /// is `(0, block)` (the [`rng`](crate::rng) module's keying). `seed` is the session's
    /// seed, which the game takes from its start.
    ///
    /// # Panics
    ///
    /// If `tag`'s scope is not [`TagScope::Session`], in release builds too: a session stream and
    /// a generated one never share a tag, and [`Stream::open`] refuses a session tag in turn.
    #[must_use]
    pub fn open_session(seed: Seed, tag: DomainTag, key: SessionKey) -> Self {
        assert!(
            tag.scope() == TagScope::Session,
            "domain tag {} has scope {:?}, but a session stream opens only Session tags",
            tag.name(),
            tag.scope(),
        );
        let words = threefry2x64_20([seed.get(), tag.hash()], [key.entity, key.moment]);
        Self::from_words(words, 0, 0)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[cfg(all(target_arch = "wasm32", target_os = "unknown"))]
    use wasm_bindgen_test::wasm_bindgen_test as test;

    const SEED: Seed = Seed::new(0x5e55_0000_0000_0003);

    /// A tag of scope `Session`, minted here: base's registry holds none, since base opens no
    /// session stream; the game's registry holds the real ones.
    const SESSION_TAG: DomainTag = DomainTag::registered("selftest.session", TagScope::Session);

    #[test]
    fn a_session_stream_is_keyed_by_one_block_of_its_tag() {
        let key = SessionKey::new(0x0000_0000_0000_0007, 42);
        let mut stream = Stream::open_session(SEED, SESSION_TAG, key);
        let words = threefry2x64_20([SEED.get(), SESSION_TAG.hash()], [7, 42]);
        for block in 0..4 {
            assert_eq!(
                [stream.next_u64(), stream.next_u64()],
                threefry2x64_20(words, [0, block]),
                "block {block}"
            );
        }
        assert_eq!((key.entity(), key.moment()), (7, 42));
    }

    /// Neighbouring entities and moments, and the session's own key beside an entity's, draw
    /// 1,000 words each with none in common.
    #[test]
    fn adjacent_session_keys_share_no_word() {
        let keys = [
            SessionKey::new(0, 0),
            SessionKey::new(0, 1),
            SessionKey::new(1, 0),
            SessionKey::new(1, 1),
            SessionKey::new(2, 1),
            SessionKey::new(1, 2),
            SessionKey::new(u64::MAX, u64::MAX),
        ];
        let mut seen = std::collections::BTreeMap::new();
        for key in keys {
            let mut stream = Stream::open_session(SEED, SESSION_TAG, key);
            for n in 0..1_000 {
                if let Some(other) = seen.insert(stream.next_u64(), (key, n)) {
                    panic!(
                        "word {n} of {key:?} is also word {} of {:?}",
                        other.1, other.0
                    );
                }
            }
        }
        assert_eq!(seen.len(), keys.len() * 1_000);
    }
}
