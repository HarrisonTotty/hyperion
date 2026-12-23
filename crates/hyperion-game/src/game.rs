//! The game: one session's state, and its tick in two calls (plan G03, Design notes 2, 3, 6 and
//! 10).
//!
//! Between ticks a session is its last finished tick, its time, its rate, its seed, its [`World`]
//! and its event queue: the whole of what the hash walks. [`Game::begin_tick`] starts the next tick
//! at that time, applies the commands stamped for it and fixes its span;
//! [`Game::finish_tick`] plays the span out and hands back the tick's [`TickRecord`]. Between the
//! two the state is whole, for a caller's own step there.
//!
//! Structural changes apply at syncs, points of game time: after the commands, after each event's
//! handler and each stepped point, and at the tick's end. Every one goes through the one wrapper
//! here, which also cancels the events the despawned owned; a later plan's reaction to a spawn or a
//! despawn joins it there. Nothing inside the two calls reads a stamp, a summary or a removal log
//! (R2.4).

pub(crate) mod saved;
mod walk;

use std::error::Error;
use std::fmt;

use hyperion_base::Seed;
use hyperion_base::rng::{DomainTag, SessionKey, Stream};
use hyperion_ecs::{Canonical, Canonicaliser, EntityId, EventHandle, EventQueue, StateHash};
use hyperion_sim::time::{ClockWindow, UniverseTime};

use crate::command::{Command, CommandOutcome, Stamped};
use crate::event::{EventTime, GameEvent};
use crate::log::{Applied, Cut, HASH_INTERVAL, TickRecord};
use crate::schedule::Schedule;
use crate::tick::{Tick, TickSpan, TimeRate, time_words};
use crate::world::World;

/// What a new session starts from: with its log, all a replay needs.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub struct GameStart {
    /// The seed of the session's own streams, apart from the universe's.
    pub session_seed: Seed,
    /// The time play starts at, inside the clock window.
    pub now: UniverseTime,
    /// The rate the first tick runs at, unless a command sets another.
    pub rate: TimeRate,
}

/// Why a session cannot start.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum StartGameError {
    /// The start is outside the [`ClockWindow`], beyond which play has no time.
    OutsideWindow {
        /// The time asked for.
        now: UniverseTime,
    },
}

impl fmt::Display for StartGameError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            StartGameError::OutsideWindow { now } => write!(
                f,
                "a start at {now} is outside the clock window, {} to {}",
                ClockWindow::START,
                ClockWindow::END
            ),
        }
    }
}

impl Error for StartGameError {}

/// A tick between its two calls.
#[derive(Debug)]
struct Begun {
    /// Where its span starts, the time the last tick ended at.
    start: UniverseTime,
    /// Where its span ends, if nothing cuts it sooner.
    end: UniverseTime,
    /// Whether its rate's span would have gone past the clock window's end, where `end` then is.
    at_window_end: bool,
    /// Its commands with their outcomes.
    applied: Vec<Applied>,
}

/// A running session: its state, and the tick that plays it on.
///
/// The same start and the same commands give the same state, bit for bit, natively and on
/// `wasm32-wasip1`.
///
/// ```
/// use hyperion_base::Seed;
/// use hyperion_game::{Command, Game, GameStart, Origin, Stamper, TimeRate};
/// use hyperion_sim::time::UniverseTime;
///
/// let mut game = Game::new(GameStart {
///     session_seed: Seed::new(7),
///     now: UniverseTime::EPOCH,
///     rate: TimeRate::new(1)?,
/// })?;
/// let mut stamper = Stamper::new();
/// let faster = Command::SetRate { to: TimeRate::new(1_000)? };
/// let command = stamper.stamp(game.tick().next(), Origin::Server, faster);
///
/// game.begin_tick(vec![command]);
/// let record = game.finish_tick();
/// assert_eq!(record.dt.nanos(), 15_625_000_000, "1,000 × 15.625 ms: the rate is this tick's");
/// assert_eq!(game.now(), UniverseTime::new(15, 625_000_000)?);
/// # Ok::<(), Box<dyn std::error::Error>>(())
/// ```
#[derive(Debug)]
pub struct Game {
    tick: Tick,
    now: UniverseTime,
    rate: TimeRate,
    session_seed: Seed,
    world: World,
    events: EventQueue<EventTime, GameEvent>,
    /// The systems a stepped point runs: code and no state, in no hash and no snapshot.
    schedule: Schedule,
    begun: Option<Begun>,
}

impl Game {
    /// A new session at `start`, at tick 0, with an empty world and queue and play's schedule,
    /// [`Schedule::standard`].
    ///
    /// # Errors
    ///
    /// [`StartGameError::OutsideWindow`] if the start's time is outside the [`ClockWindow`], whose
    /// two ends are inside it.
    pub fn new(start: GameStart) -> Result<Self, StartGameError> {
        let GameStart {
            session_seed,
            now,
            rate,
        } = start;
        if !ClockWindow::contains(now) {
            return Err(StartGameError::OutsideWindow { now });
        }
        Ok(Game {
            tick: Tick::ZERO,
            now,
            rate,
            session_seed,
            world: World::new(),
            events: EventQueue::new(),
            schedule: Schedule::standard(),
            begun: None,
        })
    }

    /// The game with another schedule than play's, for a test: a schedule is no part of the state,
    /// so a game restored takes it again.
    #[cfg(any(test, feature = "testing"))]
    #[must_use]
    pub fn with_schedule(mut self, schedule: Schedule) -> Self {
        self.schedule = schedule;
        self
    }

    /// The last tick begun: the last finished, between ticks.
    #[must_use]
    pub const fn tick(&self) -> Tick {
        self.tick
    }

    /// The time play has reached.
    #[must_use]
    pub const fn now(&self) -> UniverseTime {
        self.now
    }

    /// The clock's rate.
    #[must_use]
    pub const fn rate(&self) -> TimeRate {
        self.rate
    }

    /// The seed of the session's streams.
    #[must_use]
    pub const fn session_seed(&self) -> Seed {
        self.session_seed
    }

    /// The session's world.
    #[must_use]
    pub const fn world(&self) -> &World {
        &self.world
    }

    /// The events to come.
    #[must_use]
    pub const fn events(&self) -> &EventQueue<EventTime, GameEvent> {
        &self.events
    }

    /// The hash of the whole state: the tick, the time, the rate and the session's seed, then the
    /// world's columns and the queue (Design note 10).
    ///
    /// It detects a divergence between two runs, on any target; [`World::column_hashes`] then names
    /// the column.
    #[must_use]
    pub fn state_hash(&self) -> StateHash {
        // No `..`: a field added later is hashed here, or named as no state.
        let Game {
            tick,
            now,
            rate,
            session_seed,
            world,
            events,
            schedule: _,
            begun: _,
        } = self;
        let mut c = Canonicaliser::new();
        tick.canon(&mut c);
        time_words(*now).canon(&mut c);
        rate.canon(&mut c);
        session_seed.get().canon(&mut c);
        world.canon(&mut c);
        events.canon(&mut c);
        c.finish()
    }

    /// Begins the next tick, step 1: applies its `commands` in order and fixes its span; gives each
    /// command with its outcome, in the order given.
    ///
    /// Every command is checked against the world as the last tick left it, so none finds an entity
    /// that an earlier command of its tick spawned. The span is fixed after them, so a rate command
    /// never cuts its tick. A tick after a cut one starts at the instant of the cut (Design note 7).
    ///
    /// # Panics
    ///
    /// If the last tick is not finished, if a command is stamped for another tick, or if the
    /// commands are not in strictly increasing `seq` order.
    pub fn begin_tick(&mut self, commands: Vec<Stamped>) -> &[Applied] {
        assert!(
            self.begun.is_none(),
            "begin_tick in the middle of {:?}: finish_tick comes first",
            self.tick
        );
        self.tick = self.tick.next();
        #[expect(
            clippy::disallowed_methods,
            reason = "the game's one start of a tick: the world's tick is the game's"
        )]
        self.world.begin_tick(self.tick);
        let mut last = None;
        let mut applied = Vec::with_capacity(commands.len());
        for command in commands {
            assert_eq!(
                command.tick, self.tick,
                "{:?} is stamped for another tick",
                command.seq
            );
            assert!(
                last < Some(command.seq),
                "{:?} after {last:?}: a tick's commands come in seq order",
                command.seq
            );
            last = Some(command.seq);
            let outcome = self.apply(&command);
            applied.push(Applied { command, outcome });
        }
        self.sync();
        let whole = self
            .now
            .checked_add(self.rate.tick_span().span())
            .expect("a tick spans under an hour, and the clock window ends far inside an i64");
        let at_window_end = whole > ClockWindow::END;
        let begun = self.begun.insert(Begun {
            start: self.now,
            end: if at_window_end {
                ClockWindow::END
            } else {
                whole
            },
            at_window_end,
            applied,
        });
        &begun.applied
    }

    /// Finishes the tick begun, steps 3 and 4: plays out its span, each event and each stepped point
    /// at its own time, and gives the tick's record, hashed at every [`HASH_INTERVAL`]th tick.
    ///
    /// A drop of the rate ends the tick at the instant that dropped it, once that instant is played
    /// out: the tick is cut [`Cut::RateDrop`] and the next starts there. A span that would go past
    /// the clock window's end stops there, which is a drop to 0: the tick is cut [`Cut::WindowEnd`]
    /// and the clock stays paused (Design note 6). One that ends exactly at the window's end is
    /// whole and leaves its rate, so it is the next tick, of no span, that is cut and pauses it.
    ///
    /// # Panics
    ///
    /// If no tick is begun, or if a system or handler scheduled an event whose owner was never
    /// spawned: the sync after it refuses one, since a snapshot that held it would not restore
    /// ([`TickContext::schedule`]).
    pub fn finish_tick(&mut self) -> TickRecord {
        let Begun {
            start,
            end,
            at_window_end,
            applied,
        } = self
            .begun
            .take()
            .expect("finish_tick finishes a tick that begin_tick began");
        let rate = self.rate;
        let events = self.walk(end);
        let cut = if at_window_end && self.now == end {
            // The least of any drops at that instant.
            self.rate = TimeRate::PAUSED;
            Some(Cut::WindowEnd)
        } else if self.rate < rate {
            Some(Cut::RateDrop)
        } else {
            None
        };
        self.sync();
        let hashed = self.tick.get().is_multiple_of(HASH_INTERVAL);
        TickRecord {
            tick: self.tick,
            start,
            dt: TickSpan::between(start, self.now),
            rate: self.rate,
            cut,
            applied,
            events,
            hash: hashed.then(|| self.state_hash()),
        }
    }

    /// Checks a command and, if it passes, applies it.
    fn apply(&mut self, stamped: &Stamped) -> CommandOutcome {
        let command = &stamped.command;
        if let Err(why) = command.validate(stamped.origin, self.now, &self.world.entities) {
            return CommandOutcome::Rejected(why);
        }
        match command {
            Command::SetRate { to } => self.rate = *to,
            Command::Test(command) => {
                let (world, _, mut cx) = self.context();
                command.apply(world, &mut cx);
            }
        }
        CommandOutcome::Applied
    }

    /// The world, the schedule, and the rest of the state as whatever acts on the world at the
    /// present may use it: three borrows apart, so a system runs from the schedule over the world.
    fn context(&mut self) -> (&mut World, &Schedule, TickContext<'_>) {
        let cx = TickContext {
            now: self.now,
            rate: &mut self.rate,
            session_seed: self.session_seed,
            events: &mut self.events,
        };
        (&mut self.world, &self.schedule, cx)
    }

    /// Applies the changes queued, then cancels every event the despawned owned, cascades included
    /// (R2.7): the one way play syncs its world.
    ///
    /// # Panics
    ///
    /// If an event's owner was never spawned: a snapshot that held it would not restore.
    fn sync(&mut self) {
        #[expect(
            clippy::disallowed_methods,
            reason = "the one wrapper every sync of the game goes through"
        )]
        self.world.sync();
        #[expect(
            clippy::disallowed_methods,
            reason = "read right after the sync, before a later tick's start could empty it"
        )]
        let despawned = self.world.despawned();
        for &id in despawned {
            self.events.cancel_owned(id);
        }
        // Last, so that whatever a later plan's step above schedules is checked too.
        if let Some(owner) = self.events.greatest_owner() {
            let next = self.world.commands.allocator().next();
            assert!(
                owner < next,
                "an event's owner, {owner:?}, was never spawned: the next ID is {next:?}"
            );
        }
    }
}

/// What a command's effect, a handler or a system is given beside the world: the instant it runs at,
/// the event queue, the clock's rate to drop and the session's streams.
///
/// It does not give the tick: where a tick cuts time moves with the rate, which no result of play
/// may do.
#[derive(Debug)]
pub struct TickContext<'a> {
    now: UniverseTime,
    rate: &'a mut TimeRate,
    session_seed: Seed,
    events: &'a mut EventQueue<EventTime, GameEvent>,
}

impl TickContext<'_> {
    /// The instant being played: the event's own time in its handler, the point in a system, and
    /// the tick's start in a command.
    #[must_use]
    pub const fn now(&self) -> UniverseTime {
        self.now
    }

    /// Schedules `event` at `at`, to be cancelled if its `owner` is despawned first.
    ///
    /// An owner is live, or was spawned since the last sync. An event given to one already dead is
    /// no one's, and runs, since no despawn is left to cancel it.
    ///
    /// Events at one time run in the order they were scheduled. One scheduled at the present instant
    /// runs in this same instant, after those already waiting for it.
    ///
    /// # Panics
    ///
    /// If `at` is before [`now`](TickContext::now): play has gone past it. An `owner` that was
    /// never spawned panics too, not here but at the next sync, which follows the tick's commands,
    /// each handler and each point.
    pub fn schedule(
        &mut self,
        at: UniverseTime,
        owner: Option<EntityId>,
        event: GameEvent,
    ) -> EventHandle<EventTime> {
        assert!(
            at >= self.now,
            "an event at {at} is before the present, {}",
            self.now
        );
        self.events.schedule(EventTime::new(at), owner, event)
    }

    /// Cancels a scheduled event; `false` if it has run or was cancelled already.
    pub fn cancel(&mut self, handle: EventHandle<EventTime>) -> bool {
        self.events.cancel(handle)
    }

    /// Drops the clock's rate to `to`, or leaves it if it is that low already.
    ///
    /// The tick ends at this instant, once every event and step of the instant has run, and the next
    /// starts here at the lower rate. Of several drops at one instant the lowest stands. Nothing but
    /// a command raises a rate.
    pub fn drop_rate(&mut self, to: TimeRate) {
        if to < *self.rate {
            *self.rate = to;
        }
    }

    /// Opens the session's stream for the draws of `entity`, or of the session itself, at `moment`.
    ///
    /// The moment is the one `tag` states: a command's `seq`, an event's `seq` or a lattice index,
    /// and never the tick, whose boundaries move with the rate (Design note 11).
    ///
    /// # Panics
    ///
    /// If `tag` is not a tag of session scope.
    #[must_use]
    pub fn stream(&self, tag: DomainTag, entity: Option<EntityId>, moment: u64) -> Stream {
        let key = SessionKey::new(entity.map_or(0, EntityId::get), moment);
        Stream::open_session(self.session_seed, tag, key)
    }
}

#[cfg(test)]
mod tests {
    use hyperion_sim::time::Span;

    use super::*;
    use crate::command::{Origin, Rejection, SourceId, Stamper};
    use crate::fixtures::{TestCommand, TestEvent, TestUnitSpec};
    use crate::tags::PLAY_SELFTEST;

    const BARE: TestUnitSpec = TestUnitSpec {
        slope: 1,
        stepped: false,
        pieces: 0,
        beat: None,
    };

    fn rate(rate: u32) -> TimeRate {
        TimeRate::new(rate).unwrap()
    }

    fn set_rate(to: u32) -> Command {
        Command::SetRate { to: rate(to) }
    }

    fn time(seconds: i64, nanos: u32) -> UniverseTime {
        UniverseTime::new(seconds, nanos).unwrap()
    }

    fn id(raw: u64) -> EntityId {
        EntityId::new(raw).unwrap()
    }

    fn start(now: UniverseTime, to: u32) -> GameStart {
        GameStart {
            session_seed: Seed::new(7),
            now,
            rate: rate(to),
        }
    }

    /// A game at the epoch at 1×.
    fn game() -> Game {
        Game::new(start(UniverseTime::EPOCH, 1)).unwrap()
    }

    /// Plays one tick on the server's `commands`.
    fn play(game: &mut Game, stamper: &mut Stamper, commands: Vec<Command>) -> TickRecord {
        let next = game.tick().next();
        let commands = commands
            .into_iter()
            .map(|command| stamper.stamp(next, Origin::Server, command))
            .collect();
        game.begin_tick(commands);
        game.finish_tick()
    }

    /// Where a record's tick ended.
    fn end_of(record: &TickRecord) -> UniverseTime {
        record.start.checked_add(record.dt.span()).unwrap()
    }

    fn outcomes(record: &TickRecord) -> Vec<CommandOutcome> {
        record.applied.iter().map(|a| a.outcome).collect()
    }

    #[test]
    fn a_rate_command_applies_at_its_tick_s_start() {
        let (mut game, mut stamper) = (game(), Stamper::new());
        let record = play(&mut game, &mut stamper, vec![set_rate(1_000)]);
        assert_eq!(
            record.dt,
            rate(1_000).tick_span(),
            "this tick, at the new rate"
        );
        assert_eq!((record.rate, record.cut), (rate(1_000), None));
        assert_eq!(game.now(), time(15, 625_000_000));
        let paused = play(&mut game, &mut stamper, vec![set_rate(0)]);
        assert_eq!((paused.dt.nanos(), paused.cut), (0, None));
        assert_eq!(game.now(), paused.start, "no time passes");
        assert_eq!(game.rate(), TimeRate::PAUSED);
    }

    #[test]
    fn dt_is_the_rate_s_span() {
        for of in [0, 1, 10, 100, 1_000, 10_000, 100_000] {
            let mut game = Game::new(start(time(-7, 3), of)).unwrap();
            let mut stamper = Stamper::new();
            let mut from = game.now();
            for n in 1..=3 {
                let record = play(&mut game, &mut stamper, Vec::new());
                assert_eq!((record.tick, record.start), (Tick::new(n), from), "{of}×");
                assert_eq!(record.dt, rate(of).tick_span(), "{of}×");
                assert_eq!((record.rate, record.cut), (rate(of), None));
                from = end_of(&record);
                assert_eq!(game.now(), from);
            }
        }
    }

    #[test]
    fn commands_apply_in_seq_order() {
        for (rates, last) in [([10, 1_000], 1_000), ([1_000, 10], 10)] {
            let (mut game, mut stamper) = (game(), Stamper::new());
            let record = play(&mut game, &mut stamper, rates.map(set_rate).to_vec());
            assert_eq!(record.dt, rate(last).tick_span(), "{rates:?}");
            assert_eq!(game.rate(), rate(last));
        }
    }

    #[test]
    #[should_panic(expected = "a tick's commands come in seq order")]
    fn commands_out_of_seq_order_panic() {
        let (mut game, mut stamper) = (game(), Stamper::new());
        let mut commands =
            [10, 100].map(|to| stamper.stamp(Tick::new(1), Origin::Server, set_rate(to)));
        commands.reverse();
        game.begin_tick(commands.to_vec());
    }

    #[test]
    #[should_panic(expected = "a tick's commands come in seq order")]
    fn a_seq_given_twice_panics() {
        let (mut game, mut stamper) = (game(), Stamper::new());
        let command = stamper.stamp(Tick::new(1), Origin::Server, set_rate(10));
        game.begin_tick(vec![command.clone(), command]);
    }

    #[test]
    fn outcomes_return_in_seq_order() {
        let (mut game, mut stamper) = (game(), Stamper::new());
        let outside = Origin::External(SourceId::new(1));
        let commands: Vec<Stamped> = [
            (Origin::Server, set_rate(10)),
            (outside, Command::Test(TestCommand::SpawnUnit(BARE))),
            (Origin::Server, Command::Test(TestCommand::Despawn(id(1)))),
            (outside, set_rate(100)),
        ]
        .into_iter()
        .map(|(origin, command)| stamper.stamp(Tick::new(1), origin, command))
        .collect();
        let answered = game.begin_tick(commands.clone()).to_vec();
        assert_eq!(
            answered.iter().map(|a| a.outcome).collect::<Vec<_>>(),
            [
                CommandOutcome::Applied,
                CommandOutcome::Rejected(Rejection::NotPermitted),
                CommandOutcome::Rejected(Rejection::NoSuchEntity),
                CommandOutcome::Applied,
            ]
        );
        let returned: Vec<_> = answered.iter().map(|a| a.command.clone()).collect();
        assert_eq!(returned, commands);
        let record = game.finish_tick();
        assert_eq!(record.applied, answered, "the record holds the same");
        assert!(
            game.world().entities.is_empty(),
            "a refused spawn spawns nothing"
        );
    }

    #[test]
    fn a_command_sees_no_entity_spawned_in_its_own_tick() {
        let (mut game, mut stamper) = (game(), Stamper::new());
        let add = Command::Test(TestCommand::AddPiece { unit: id(1) });
        let spawn = Command::Test(TestCommand::SpawnUnit(BARE));
        let record = play(&mut game, &mut stamper, vec![spawn, add.clone()]);
        assert_eq!(
            outcomes(&record),
            [
                CommandOutcome::Applied,
                CommandOutcome::Rejected(Rejection::NoSuchEntity),
            ]
        );
        let record = play(&mut game, &mut stamper, vec![add]);
        assert_eq!(outcomes(&record), [CommandOutcome::Applied]);
        assert_eq!(game.world().entities.len(), 2);
    }

    #[test]
    #[should_panic(expected = "is stamped for another tick")]
    fn a_command_for_another_tick_panics() {
        let (mut game, mut stamper) = (game(), Stamper::new());
        game.begin_tick(vec![stamper.stamp(
            Tick::new(2),
            Origin::Server,
            set_rate(1),
        )]);
    }

    #[test]
    fn the_hash_comes_every_64_ticks() {
        let (mut game, mut stamper) = (game(), Stamper::new());
        let mut hashed = Vec::new();
        for n in 1..=129 {
            let record = play(&mut game, &mut stamper, Vec::new());
            assert_eq!(record.tick.get(), n);
            if let Some(hash) = record.hash {
                assert_eq!(hash, game.state_hash(), "the state at the tick's end");
                hashed.push(n);
            }
        }
        assert_eq!(hashed, [64, 128]);
    }

    #[test]
    fn the_hash_walks_the_clock_the_world_and_the_queue() {
        let base = game().state_hash();
        assert_eq!(game().state_hash(), base);
        let edits: [fn(&mut Game); 6] = [
            |g| g.tick = Tick::new(1),
            |g| g.now = UniverseTime::new(0, 1).unwrap(),
            |g| g.rate = TimeRate::PAUSED,
            |g| g.session_seed = Seed::new(8),
            |g| {
                g.world
                    .commands
                    .spawn(crate::fixtures::TestUnitInit { slope: 0 });
                g.sync();
            },
            |g| {
                let event = GameEvent::Test(TestEvent::DropRate(TimeRate::PAUSED));
                g.context().2.schedule(UniverseTime::EPOCH, None, event);
            },
        ];
        let mut hashes = vec![base];
        for edit in edits {
            let mut game = game();
            edit(&mut game);
            assert!(
                !hashes.contains(&game.state_hash()),
                "edit {}",
                hashes.len()
            );
            hashes.push(game.state_hash());
        }
    }

    #[test]
    fn the_window_s_end_cuts_the_tick_and_pauses() {
        let end = ClockWindow::END;
        let before = |span: Span| end.checked_sub(span).unwrap();
        let mut stamper = Stamper::new();
        let mut game = Game::new(start(before(Span::from_seconds(10)), 1_000)).unwrap();
        let record = play(&mut game, &mut stamper, Vec::new());
        assert_eq!(record.dt.nanos(), 10_000_000_000, "15.625 s, cut to 10");
        assert_eq!(
            (record.cut, record.rate),
            (Some(Cut::WindowEnd), TimeRate::PAUSED)
        );
        assert_eq!(game.now(), end);
        // From then on the clock is paused, and no rate can be set.
        let record = play(&mut game, &mut stamper, vec![set_rate(1)]);
        assert_eq!(
            outcomes(&record),
            [CommandOutcome::Rejected(Rejection::AtWindowEnd)]
        );
        assert_eq!((record.dt.nanos(), record.cut), (0, None));
        assert_eq!((game.now(), game.rate()), (end, TimeRate::PAUSED));

        // A span that ends at the window's end is whole; the next goes past it, and is cut to none.
        let mut game = Game::new(start(before(rate(10).tick_span().span()), 10)).unwrap();
        let whole = play(&mut game, &mut stamper, Vec::new());
        assert_eq!((whole.dt, whole.cut), (rate(10).tick_span(), None));
        assert_eq!((game.now(), game.rate()), (end, rate(10)));
        let cut = play(&mut game, &mut stamper, Vec::new());
        assert_eq!((cut.dt.nanos(), cut.cut), (0, Some(Cut::WindowEnd)));
        assert_eq!(game.rate(), TimeRate::PAUSED);
    }

    #[test]
    #[should_panic(expected = "begin_tick(Tick(1)) at Tick(1)")]
    fn begin_tick_sets_the_world_s_tick() {
        let mut game = game();
        game.begin_tick(Vec::new());
        #[expect(
            clippy::disallowed_methods,
            reason = "shows that the world is at the game's tick already"
        )]
        game.world.begin_tick(Tick::new(1));
    }

    #[test]
    #[should_panic(expected = "in the middle of Tick(2): finish_tick comes first")]
    fn the_two_calls_alternate() {
        let (mut game, mut stamper) = (game(), Stamper::new());
        play(&mut game, &mut stamper, Vec::new());
        for _ in 0..2 {
            game.begin_tick(Vec::new());
        }
    }

    #[test]
    #[should_panic(expected = "finish_tick finishes a tick that begin_tick began")]
    fn a_finish_with_no_tick_begun_panics() {
        let (mut game, mut stamper) = (game(), Stamper::new());
        play(&mut game, &mut stamper, Vec::new());
        game.finish_tick();
    }

    #[test]
    fn a_start_outside_the_window_is_refused() {
        let nanosecond = Span::new(0, 1).unwrap();
        for (end, beyond) in [
            (
                ClockWindow::START,
                ClockWindow::START.checked_sub(nanosecond),
            ),
            (ClockWindow::END, ClockWindow::END.checked_add(nanosecond)),
        ] {
            assert_eq!(Game::new(start(end, 1)).unwrap().now(), end);
            let now = beyond.unwrap();
            let error = Game::new(start(now, 1)).unwrap_err();
            assert_eq!(error, StartGameError::OutsideWindow { now });
        }
        assert_eq!(
            StartGameError::OutsideWindow {
                now: time(31_557_600_001, 0)
            }
            .to_string(),
            "a start at T+31557600001.000000000 s is outside the clock window, \
             T-31557600000.000000000 s to T+31557600000.000000000 s"
        );
    }

    #[test]
    #[should_panic(expected = "is before the present, T+5.000000000 s")]
    fn scheduling_before_now_panics() {
        let mut game = Game::new(start(time(5, 0), 1)).unwrap();
        let (_, _, mut cx) = game.context();
        let event = || GameEvent::Test(TestEvent::DropRate(TimeRate::PAUSED));
        cx.schedule(time(5, 0), None, event());
        cx.schedule(time(4, 999_999_999), None, event());
    }

    #[test]
    fn a_context_gives_the_instant_played() {
        let mut game = Game::new(start(time(5, 0), 1)).unwrap();
        for _ in 0..2 {
            let now = game.now();
            game.begin_tick(Vec::new());
            let (_, _, cx) = game.context();
            assert_eq!(cx.now(), now);
            game.finish_tick();
        }
    }

    #[test]
    #[should_panic(expected = "an event's owner, EntityId(2), was never spawned")]
    fn an_owner_never_spawned_panics_at_the_next_sync() {
        let own = |game: &mut Game, owner| {
            let event = GameEvent::Test(TestEvent::DropRate(TimeRate::PAUSED));
            game.context().2.schedule(time(1, 0), Some(owner), event);
            game.sync();
        };
        let mut game = game();
        let init = crate::fixtures::TestUnitInit { slope: 0 };
        let unit = game.world.commands.spawn(init).raw();
        own(&mut game, unit); // spawned since the last sync
        game.world.commands.despawn(unit);
        game.sync();
        own(&mut game, unit); // dead
        assert_eq!(game.events().len(), 1, "no one's, and still to run");
        own(&mut game, id(2));
    }

    #[test]
    fn a_context_cancels_what_it_scheduled_once() {
        let mut game = game();
        let (_, _, mut cx) = game.context();
        let event = GameEvent::Test(TestEvent::DropRate(TimeRate::PAUSED));
        let handle = cx.schedule(time(1, 0), None, event);
        assert!(cx.cancel(handle));
        assert!(!cx.cancel(handle), "a stale handle cancels nothing");
        assert!(game.events().is_empty());
    }

    #[test]
    fn a_context_s_streams_are_the_session_s() {
        let mut game = game();
        let (_, _, cx) = game.context();
        let draw = |mut stream: Stream| stream.next_u64();
        for (entity, raw) in [(None, 0), (Some(id(3)), 3)] {
            let key = SessionKey::new(raw, 42);
            assert_eq!(
                draw(cx.stream(PLAY_SELFTEST, entity, 42)),
                draw(Stream::open_session(Seed::new(7), PLAY_SELFTEST, key))
            );
        }
    }
}
