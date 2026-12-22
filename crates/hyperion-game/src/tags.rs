//! The game's registry of domain tags: the tags play opens, the fourth registry.
//!
//! Every tag here has scope [`Session`](hyperion_base::rng::TagScope::Session) and is opened only
//! by [`Stream::open_session`](hyperion_base::rng::Stream::open_session), keyed by an entity and
//! a moment (plan G03, Design note 11). Each entry states its moment: a command's `seq`, a
//! handler's `EventSeq`, or a lattice index at a named level, never a tick, whose boundaries move
//! with the rate. The registries beneath the game are the sim's [`REGISTRIES`], the foundation's,
//! the surface crate's and the sim's; this module asserts all four disjoint at compile time, so no
//! tag anywhere shares a name or a hash with a play tag, and pins its own in the `rng/tags` golden
//! of this crate.
//!
//! The rules of every registry hold: a tag is never renamed or removed, a new purpose gets a new
//! tag, added by the task that first opens it under its plan's heading, and names match
//! `[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+`.

use hyperion_sim::rng::tags::REGISTRIES;

hyperion_base::domain_tags! {
    // Plan G03, T4: the game's self-test stream.

    /// A stream for the game's tests and goldens, never opened by play. Its moment is a lattice
    /// index at G, level 0 (plan G03, Design note 9), as
    /// [`Lattice::moment`](crate::Lattice::moment) gives it, and its entity the stepped entity's raw
    /// ID, or 0 for the session.
    PLAY_SELFTEST: Session = "play.selftest";
}

/// Fails compilation if a tag's name or hash is in two registries: the three beneath the game, in
/// [`REGISTRIES`]' order, then this one. `REGISTRIES` is destructured, so a registry added beneath
/// the game fails to compile here until this list takes it.
const _: () = {
    let [base, surface, sim] = REGISTRIES;
    hyperion_base::rng::assert_registries_disjoint(&[base, surface, sim, ALL]);
};

#[cfg(test)]
mod tests {
    use hyperion_base::GENERATOR_VERSION;
    use hyperion_base::rng::TagScope;
    use hyperion_testkit::golden;
    use hyperion_testkit::golden::GoldenWriter;

    use super::*;
    use crate::PLAY_VERSION;

    /// The `const` assertion above, again at run time, so that a failure names the registries.
    #[test]
    fn registries_are_disjoint() {
        let [base, surface, sim] = REGISTRIES;
        let registries = [
            ("hyperion_base::rng::tags", base),
            ("hyperion_surface::tags", surface),
            ("hyperion_sim::rng::tags", sim),
            ("hyperion_game::tags", ALL),
        ];
        for (i, (name, registry)) in registries.iter().enumerate() {
            for (other_name, other) in &registries[..i] {
                for tag in *registry {
                    assert!(
                        other
                            .iter()
                            .all(|o| o.name() != tag.name() && o.hash() != tag.hash()),
                        "{} of {name} is also in {other_name}",
                        tag.name()
                    );
                }
            }
        }
        assert!(ALL.contains(&PLAY_SELFTEST));
    }

    #[test]
    fn every_game_tag_has_session_scope() {
        assert!(ALL.contains(&PLAY_SELFTEST));
        for tag in ALL {
            assert_eq!(tag.scope(), TagScope::Session, "{}", tag.name());
            assert!(tag.name().starts_with("play."), "{}", tag.name());
        }
    }

    /// Every play tag with its scope and hash, so that a rename or a removal shows in review as a
    /// changed line and not only as an addition.
    #[test]
    fn game_tags_are_pinned() {
        let mut w = GoldenWriter::new();
        w.play_header(GENERATOR_VERSION.get(), PLAY_VERSION.get());
        for tag in ALL {
            w.u64_hex(&format!("{} ({:?})", tag.name(), tag.scope()), tag.hash());
        }
        golden!("rng/tags", w.as_str());
    }
}
