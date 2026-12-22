//! Commands: what changes play from outside it, stamped with a tick and a number, checked at that
//! tick and answered (plan G03, Design notes 7 and 8).
//!
//! A command takes effect at one tick's start, in the order of its [`CommandSeq`] among that tick's.
//! It is checked there, against the world as the last tick left it, and is applied or refused; the
//! [`CommandOutcome`] is output, in the tick's record. Every command a session took, with its stamp,
//! is all a replay needs beside the session's start.
//!
//! A later plan adds a [`Command`] variant and answers for it in each of `Command`'s checks; no
//! check has a wildcard arm, so none can be forgotten.

use std::error::Error;
use std::fmt;

use hyperion_ecs::Entities;
use hyperion_sim::time::{ClockWindow, UniverseTime};

use crate::fixtures::TestCommand;
use crate::{Tick, TimeRate};

/// A command: one thing asked of a session.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub enum Command {
    /// Sets the clock's rate, from this tick's start: the tick's own span is at the new rate, so a
    /// rate command never cuts a tick.
    ///
    /// Every origin may send it (Design note 8).
    SetRate {
        /// The rate to run at, [`TimeRate::PAUSED`] included.
        to: TimeRate,
    },
    /// A test's command, taken from [`Origin::Server`] alone, so no play sends one.
    Test(TestCommand),
}

hyperion_ecs::canonical! {
    enum Command {
        SetRate { to } = 0,
        Test(command) = 1,
    }
}

impl Command {
    /// Whether the command would be applied for `origin` at a tick that starts at `now` with the
    /// `entities` live: a pure function of the four.
    ///
    /// The checks run in one order, which is output, since the first to fail names the refusal:
    /// permission, the clock window's end, then the entities named (Design note 8).
    ///
    /// # Errors
    ///
    /// - [`Rejection::NotPermitted`] for a [`Command::Test`] from any origin but the server.
    /// - [`Rejection::AtWindowEnd`] for a [`Command::SetRate`] once `now` is at the window's end.
    /// - [`Rejection::NoSuchEntity`] if it names an entity that is not live, or is not of the kind
    ///   it asks for.
    pub(crate) fn validate(
        &self,
        origin: Origin,
        now: UniverseTime,
        entities: &Entities,
    ) -> Result<(), Rejection> {
        if !self.permits(origin) {
            return Err(Rejection::NotPermitted);
        }
        if self.needs_time_ahead() && now >= ClockWindow::END {
            return Err(Rejection::AtWindowEnd);
        }
        if !self.names_live(entities) {
            return Err(Rejection::NoSuchEntity);
        }
        Ok(())
    }

    /// Whether `origin` may send the command.
    #[must_use]
    fn permits(&self, origin: Origin) -> bool {
        match self {
            Command::SetRate { .. } => true,
            Command::Test(_) => match origin {
                Origin::Server => true,
                Origin::External(_) => false,
            },
        }
    }

    /// Whether the command means nothing once the clock has reached its window's end, past which no
    /// rate takes it (Design note 6).
    #[must_use]
    fn needs_time_ahead(&self) -> bool {
        match self {
            Command::SetRate { .. } => true,
            Command::Test(_) => false,
        }
    }

    /// Whether every entity the command names is live, and of the kind it asks for.
    #[must_use]
    fn names_live(&self, entities: &Entities) -> bool {
        match self {
            Command::SetRate { .. } => true,
            Command::Test(command) => command.names_live(entities),
        }
    }
}

/// A command's number in its session: unique, rising by one with each command stamped, those later
/// refused among them.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct CommandSeq(u64);

hyperion_ecs::canonical! { CommandSeq(seq) }

impl CommandSeq {
    /// The number `seq`, as a [`Stamper`] gave it.
    #[must_use]
    pub const fn new(seq: u64) -> Self {
        CommandSeq(seq)
    }

    /// The number: the moment of a draw the command's effect makes (Design note 11).
    #[must_use]
    pub const fn get(self) -> u64 {
        self.0
    }
}

/// The number of a source of commands outside the server, given by whoever admits it.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct SourceId(u32);

hyperion_ecs::canonical! { SourceId(source) }

impl SourceId {
    /// The source numbered `source`.
    #[must_use]
    pub const fn new(source: u32) -> Self {
        SourceId(source)
    }

    /// The source's number.
    #[must_use]
    pub const fn get(self) -> u32 {
        self.0
    }
}

/// Who sent a command, which its permission is checked against.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum Origin {
    /// The session's own server.
    Server,
    /// A source outside the server.
    External(SourceId),
}

hyperion_ecs::canonical! {
    enum Origin {
        Server = 0,
        External(source) = 1,
    }
}

/// A command stamped for the tick it takes effect at, with its number and its origin: what the
/// session is given and its log keeps.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub struct Stamped {
    /// The tick at whose start it takes effect.
    pub tick: Tick,
    /// Its number, the order it takes effect in among the tick's commands.
    pub seq: CommandSeq,
    /// Who sent it.
    pub origin: Origin,
    /// The command.
    pub command: Command,
}

hyperion_ecs::canonical! { Stamped { tick, seq, origin, command } }

/// The counter commands are numbered from, owned by whoever receives them.
///
/// It is not the game's and is in no hash: a counter raised as commands arrive would make a hash
/// depend on what arrived during a tick. Its [`next`](Stamper::next) is saved beside the game, never
/// in it (Design note 2).
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub struct Stamper {
    next: CommandSeq,
}

impl Default for Stamper {
    fn default() -> Self {
        Stamper::new()
    }
}

impl Stamper {
    /// A new session's counter: its first command is numbered 0.
    #[must_use]
    pub const fn new() -> Self {
        Stamper::resume_at(CommandSeq(0))
    }

    /// The counter that resumes at a saved [`Stamper::next`].
    #[must_use]
    pub const fn resume_at(next: CommandSeq) -> Self {
        Stamper { next }
    }

    /// The number the next command takes, above every one handed out.
    #[must_use]
    pub const fn next(&self) -> CommandSeq {
        self.next
    }

    /// Stamps `command`, sent by `origin`, for `tick`, with the next number.
    ///
    /// # Panics
    ///
    /// Past `u64::MAX` commands, 5.8 × 10⁸ years at 10³ a second: unreachable.
    pub fn stamp(&mut self, tick: Tick, origin: Origin, command: Command) -> Stamped {
        let seq = self.next;
        self.next = CommandSeq(
            seq.0
                .checked_add(1)
                .expect("u64::MAX commands are 5.8 × 10⁸ years at 10³ a second"),
        );
        Stamped {
            tick,
            seq,
            origin,
            command,
        }
    }
}

/// What became of a command at its tick: output, so it is answered, logged and in the record.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum CommandOutcome {
    /// It took effect.
    Applied,
    /// It was refused, and changed nothing.
    Rejected(Rejection),
}

hyperion_ecs::canonical! {
    enum CommandOutcome {
        Applied = 0,
        Rejected(why) = 1,
    }
}

/// Why a command was refused: the first of its checks to fail.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Rejection {
    /// Its origin may not send it.
    NotPermitted,
    /// The clock is at the end of its window, past which no rate takes it: it is paused there, or
    /// this tick pauses it.
    AtWindowEnd,
    /// It names an entity that is not live, or is of another kind than it asks for.
    NoSuchEntity,
}

hyperion_ecs::canonical! {
    enum Rejection {
        NotPermitted = 0,
        AtWindowEnd = 1,
        NoSuchEntity = 2,
    }
}

impl fmt::Display for Rejection {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(match self {
            Rejection::NotPermitted => "the command's origin may not send it",
            Rejection::AtWindowEnd => "the clock is at the end of its window",
            Rejection::NoSuchEntity => "the command names no live entity of the kind it asks for",
        })
    }
}

impl Error for Rejection {}

#[cfg(test)]
mod tests {
    use std::num::NonZeroU64;

    use hyperion_ecs::{Canonical, Canonicaliser, EntityId};

    use super::*;
    use crate::World;
    use crate::fixtures::{TestEvent, TestPieceInit, TestUnitInit, TestUnitSpec};
    use crate::world::tests::tick;

    const OUTSIDE: Origin = Origin::External(SourceId::new(7));

    /// A world in which unit 1 and its piece, 2, are live, unit 3 is dead and 4 is not yet born.
    fn world() -> World {
        let mut world = World::new();
        let dead = tick(&mut world, 1, |w| {
            let piece_of = w.commands.spawn(TestUnitInit { slope: 1 });
            w.commands.spawn(TestPieceInit { piece_of, slope: 1 });
            w.commands.spawn(TestUnitInit { slope: 1 })
        });
        tick(&mut world, 2, |w| w.commands.despawn(dead));
        world
    }

    fn id(raw: u64) -> EntityId {
        EntityId::new(raw).unwrap()
    }

    fn rate(rate: u32) -> Command {
        Command::SetRate {
            to: TimeRate::new(rate).unwrap(),
        }
    }

    /// What `command` meets from `origin` at the epoch, in [`world`].
    fn at_epoch(origin: Origin, command: TestCommand) -> Result<(), Rejection> {
        Command::Test(command).validate(origin, UniverseTime::EPOCH, &world().entities)
    }

    #[test]
    fn the_stamper_counts_every_command() {
        let mut stamper = Stamper::new();
        let first = stamper.stamp(Tick::new(1), Origin::Server, rate(10));
        assert_eq!(
            first,
            Stamped {
                tick: Tick::new(1),
                seq: CommandSeq::new(0),
                origin: Origin::Server,
                command: rate(10),
            }
        );
        // One that will be refused takes a number too, and the tick does not reset them.
        let refused = Command::Test(TestCommand::Despawn(id(9)));
        assert_eq!(stamper.stamp(Tick::new(1), OUTSIDE, refused).seq.get(), 1);
        assert_eq!(stamper.next(), CommandSeq::new(2));
        let mut resumed = Stamper::resume_at(stamper.next());
        let next = resumed.stamp(Tick::new(5), OUTSIDE, rate(1));
        assert_eq!((next.seq.get(), next.origin), (2, OUTSIDE));
    }

    #[test]
    fn a_test_command_is_the_server_s_alone() {
        let spawn = TestCommand::SpawnUnit(TestUnitSpec {
            slope: 1,
            stepped: false,
            pieces: 0,
            beat: None,
        });
        assert_eq!(at_epoch(Origin::Server, spawn.clone()), Ok(()));
        assert_eq!(at_epoch(OUTSIDE, spawn), Err(Rejection::NotPermitted));
        for origin in [Origin::Server, OUTSIDE] {
            let set = rate(10).validate(origin, UniverseTime::EPOCH, &world().entities);
            assert_eq!(set, Ok(()), "the rate is any origin's: {origin:?}");
        }
    }

    #[test]
    fn no_rate_is_set_at_the_window_s_end() {
        let entities = &world().entities;
        let second = hyperion_sim::time::Span::from_seconds(1);
        let before = ClockWindow::END.checked_sub(second).unwrap();
        for to in [0, 1, 100_000] {
            assert_eq!(rate(to).validate(OUTSIDE, before, entities), Ok(()));
            assert_eq!(
                rate(to).validate(OUTSIDE, ClockWindow::END, entities),
                Err(Rejection::AtWindowEnd),
                "{to}×"
            );
        }
    }

    #[test]
    fn a_command_naming_no_live_entity_is_rejected() {
        let entities = &world().entities;
        let unit = hyperion_ecs::Id::check(id(1), entities).unwrap();
        let every = NonZeroU64::MIN;
        let schedule = |owner: Option<u64>, event| TestCommand::Schedule {
            after_ns: 0,
            owner: owner.map(id),
            event,
        };
        let drop_rate = TestEvent::DropRate(TimeRate::PAUSED);
        for live in [
            TestCommand::AddPiece { unit: id(1) },
            TestCommand::Despawn(id(1)),
            TestCommand::Despawn(id(2)),
            schedule(None, drop_rate.clone()),
            schedule(Some(2), drop_rate.clone()),
            schedule(Some(1), TestEvent::Beat { unit, every }),
            // An event's own entity is looked for when it runs, not here.
            schedule(None, TestEvent::Despawn(id(3))),
            schedule(None, TestEvent::Despawn(id(4))),
        ] {
            assert_eq!(at_epoch(Origin::Server, live.clone()), Ok(()), "{live:?}");
        }
        for dead in [
            TestCommand::AddPiece { unit: id(2) }, // a piece, not a unit
            TestCommand::AddPiece { unit: id(3) },
            TestCommand::Despawn(id(3)),
            TestCommand::Despawn(id(4)),
            schedule(Some(3), drop_rate.clone()),
            schedule(Some(4), drop_rate),
        ] {
            assert_eq!(
                at_epoch(Origin::Server, dead.clone()),
                Err(Rejection::NoSuchEntity),
                "{dead:?}"
            );
        }
    }

    #[test]
    fn the_checks_run_in_the_ruled_order() {
        let entities = &world().entities;
        // Permission is asked before entities. No command yet needs time ahead and also names an
        // entity or a permission, so the window's place between them shows with the first that does.
        let dead = Command::Test(TestCommand::Despawn(id(3)));
        assert_eq!(
            dead.validate(OUTSIDE, ClockWindow::END, entities),
            Err(Rejection::NotPermitted)
        );
        assert_eq!(
            dead.validate(Origin::Server, ClockWindow::END, entities),
            Err(Rejection::NoSuchEntity)
        );
        assert_eq!(
            rate(1).validate(OUTSIDE, ClockWindow::END, entities),
            Err(Rejection::AtWindowEnd)
        );
    }

    #[test]
    fn a_rejection_hashes_as_its_own_number() {
        let words = |value: &dyn Canonical| {
            let mut c = Canonicaliser::new();
            value.canon(&mut c);
            c.finish()
        };
        for (why, number) in [
            (Rejection::NotPermitted, 0_u64),
            (Rejection::AtWindowEnd, 1),
            (Rejection::NoSuchEntity, 2),
        ] {
            assert_eq!(words(&why), words(&number), "{why:?}");
        }
    }

    #[test]
    fn rejections_say_why() {
        assert_eq!(
            [
                Rejection::NotPermitted,
                Rejection::AtWindowEnd,
                Rejection::NoSuchEntity,
            ]
            .map(|why| why.to_string()),
            [
                "the command's origin may not send it",
                "the clock is at the end of its window",
                "the command names no live entity of the kind it asks for",
            ]
        );
    }
}
