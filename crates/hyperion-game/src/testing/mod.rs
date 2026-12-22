//! The harness play is tested with: scenarios and what is asserted of every one, and systems over
//! the test components; code and no state (plan G03, Design note 16).
//!
//! It is compiled for the crate's own tests and under the `testing` feature, which gates harness
//! code alone: no kind, column or variant of a saved, hashed or logged type is here.
//!
//! A [`Scenario`] is a start, a schedule and commands, with no other way into the world, so its log
//! replays it. [`scenarios()`] is the one list of them: each plan adds its own there, and every
//! assertion here is made of each.

mod scenarios;
pub mod systems;

#[cfg(test)]
mod load_identity;
#[cfg(test)]
mod replays;

use std::fmt;

use hyperion_ecs::{Canonical, Canonicaliser, StateHash};

pub use self::scenarios::{SCENARIO_TICKS, scenarios};
use crate::command::{Command, Origin, Stamped, Stamper};
use crate::game::saved::GameSnapshot;
use crate::game::{Game, GameStart};
use crate::log::{CommandLog, TickRecord};
use crate::schedule::Schedule;
use crate::tick::Tick;

/// A session played the same way each time: where it starts, the systems it runs and the commands it
/// is given, each at its tick.
///
/// The commands are stamped as they are added, so every game of a scenario, a restored one too, is
/// given the same numbers.
#[derive(Clone, Debug)]
pub struct Scenario {
    start: GameStart,
    schedule: Schedule,
    stamper: Stamper,
    /// In the order of their ticks and then their numbers.
    commands: Vec<Stamped>,
}

impl Scenario {
    /// A scenario from `start` with play's own schedule and no command.
    #[must_use]
    pub fn new(start: GameStart) -> Self {
        Scenario {
            start,
            schedule: Schedule::standard(),
            stamper: Stamper::new(),
            commands: Vec::new(),
        }
    }

    /// The scenario with `schedule` in place of its own.
    #[must_use]
    pub fn with_schedule(mut self, schedule: Schedule) -> Self {
        self.schedule = schedule;
        self
    }

    /// The scenario with one more command, given by `origin` at `tick`, after those it has.
    ///
    /// # Panics
    ///
    /// If `tick` is 0, which no game begins, or is before the last command's: a session numbers its
    /// commands as they come.
    #[must_use]
    pub fn command(mut self, tick: Tick, origin: Origin, command: Command) -> Self {
        let last = self.commands.last().map_or(Tick::new(1), |last| last.tick);
        assert!(
            tick >= last,
            "a command at {tick:?} is before {last:?}: a scenario's commands are added in turn"
        );
        self.commands
            .push(self.stamper.stamp(tick, origin, command));
        self
    }

    /// The scenario's schedule, which a game restored from a snapshot of it needs again.
    #[must_use]
    pub fn schedule(&self) -> Schedule {
        self.schedule.clone()
    }

    /// A new game of the scenario, at tick 0.
    ///
    /// # Panics
    ///
    /// If the scenario starts outside the clock window.
    #[must_use]
    pub fn start(&self) -> Game {
        Game::new(self.start)
            .expect("a scenario starts inside the clock window")
            .with_schedule(self.schedule())
    }

    /// Plays the next tick of `game`, one of this scenario's, on the commands the scenario has for
    /// it.
    ///
    /// # Panics
    ///
    /// If `game` is in the middle of a tick.
    pub fn step(&self, game: &mut Game) -> TickRecord {
        let next = game.tick().next();
        let from = self.commands.partition_point(|c| c.tick < next);
        let commands = self.commands[from..].iter().take_while(|c| c.tick == next);
        game.begin_tick(commands.cloned().collect());
        game.finish_tick()
    }

    /// Plays a new game for `ticks` ticks, and gives it with its log.
    ///
    /// # Panics
    ///
    /// As [`start`](Scenario::start).
    #[must_use]
    pub fn run(&self, ticks: u64) -> (Game, CommandLog) {
        let mut game = self.start();
        let mut log = CommandLog::new();
        for _ in 0..ticks {
            log.push(self.step(&mut game));
        }
        (game, log)
    }
}

/// Asserts that two games of `scenario`, played apart for `ticks` ticks, do and are the same at
/// every one of them.
///
/// # Panics
///
/// If they differ, naming the first tick that does and each column that differs there; if a world
/// breaks an invariant of the store; or if the scenario starts outside the clock window.
pub fn assert_runs_agree(scenario: &Scenario, ticks: u64) {
    let (mut one, mut other) = (scenario.start(), scenario.start());
    let step = |game: &mut Game| scenario.step(game);
    if let Some(found) = divergence([&mut one, &mut other], ticks, step, step) {
        panic!("two runs differ {found}");
    }
}

/// Asserts that the log of `scenario`'s first `ticks` ticks replays them: a new game from the same
/// start under the same schedule, given the log's commands and nothing else, gives the log's records.
///
/// # Panics
///
/// If it does not, naming the first tick that differs and each column that differs there; if a world
/// breaks an invariant of the store; or if the scenario starts outside the clock window.
pub fn assert_log_replays(scenario: &Scenario, ticks: u64) {
    let (_, log) = scenario.run(ticks);
    let mut replayed = CommandLog::new();
    let replay = |game: &mut Game| {
        let commands = log.commands_at(game.tick().next());
        game.begin_tick(commands.cloned().collect());
        let record = game.finish_tick();
        replayed.push(record.clone());
        record
    };
    // Beside the scenario itself again, whose columns name what a log alone could not.
    let (mut one, mut other) = (scenario.start(), scenario.start());
    let step = |game: &mut Game| scenario.step(game);
    if let Some(found) = divergence([&mut one, &mut other], ticks, step, replay) {
        panic!("the log's replay differs from its run {found}");
    }
    for (again, was) in replayed.records().iter().zip(log.records()) {
        assert_eq!(again, was, "the log's replay differs at {:?}", was.tick);
    }
}

/// Asserts load identity: a game of `scenario` that is saved after each number of ticks in `at`,
/// restored and played on to tick `ticks` is, at every tick from there, the game that was never
/// saved, and does what it does. `name` is the scenario's, for the message.
///
/// The restored game is given the scenario's schedule again, which is no part of a snapshot.
///
/// # Panics
///
/// If it is not, naming the first tick that differs, the one it was saved at included, and each
/// column that differs there; if a world breaks an invariant of the store; if an `at` is past
/// `ticks`; or if the scenario starts outside the clock window.
pub fn assert_load_identity(name: &str, scenario: &Scenario, ticks: u64, at: &[u64]) {
    for &saved_at in at {
        assert!(
            saved_at <= ticks,
            "{name} is saved at tick {saved_at}, past its last, {ticks}"
        );
        let (saved, _) = scenario.run(saved_at);
        if let Some(found) = load_divergence(scenario, saved.snapshot(), ticks) {
            panic!("{name}, saved at tick {saved_at} and restored, differs {found}");
        }
    }
}

/// Restores `snapshot`, taken of a game of `scenario`, and plays it to tick `ticks` beside one that
/// was never saved; gives where they first differ.
#[must_use]
fn load_divergence(scenario: &Scenario, snapshot: GameSnapshot, ticks: u64) -> Option<Divergence> {
    let mut restored = Game::restore(snapshot)
        .expect("a snapshot as it was taken breaks no invariant of the store")
        .with_schedule(scenario.schedule());
    let (mut whole, _) = scenario.run(restored.tick().get());
    let step = |game: &mut Game| scenario.step(game);
    divergence([&mut whole, &mut restored], ticks, step, step)
}

/// Where two games that should be alike first are not.
struct Divergence {
    /// The last tick both had finished.
    tick: Tick,
    /// What differs there: "record", what the tick did; "clock"; a column of the world, by its name,
    /// "entities" for the live ones; "ID counter", which gives the next entity its number; "events",
    /// the queue; or, for a difference in none of these, "state hash" or "snapshot".
    parts: Vec<&'static str>,
}

impl fmt::Display for Divergence {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "after {:?} in {}", self.tick, self.parts.join(", "))
    }
}

/// Plays two games side by side until tick `ticks`, each by its own step, and gives the first tick at
/// which their records or their states differ, the one they start at included.
///
/// # Panics
///
/// If either world breaks an invariant of the store after a tick.
fn divergence(
    [one, other]: [&mut Game; 2],
    ticks: u64,
    mut step_one: impl FnMut(&mut Game) -> TickRecord,
    mut step_other: impl FnMut(&mut Game) -> TickRecord,
) -> Option<Divergence> {
    let mut parts = differing_parts(one, other);
    while parts.is_empty() && one.tick().get() < ticks {
        if step_one(one) != step_other(other) {
            parts.push("record");
        }
        for game in [&*one, &*other] {
            if let Err(why) = game.world().check() {
                panic!("{:?} broke an invariant of the store: {why}", game.tick());
            }
        }
        parts.extend(differing_parts(one, other));
    }
    (!parts.is_empty()).then(|| Divergence {
        tick: one.tick(),
        parts,
    })
}

/// What differs between two games' states, as [`Divergence`] names it.
#[must_use]
fn differing_parts(one: &Game, other: &Game) -> Vec<&'static str> {
    let clock = |game: &Game| (game.tick(), game.now(), game.rate(), game.session_seed());
    let mut parts = Vec::new();
    if clock(one) != clock(other) {
        parts.push("clock");
    }
    let columns = one
        .world()
        .column_hashes()
        .zip(other.world().column_hashes());
    parts.extend(columns.filter(|(a, b)| a != b).map(|(a, _)| a.0));
    let counter = |game: &Game| game.world().commands.allocator().next();
    if counter(one) != counter(other) {
        parts.push("ID counter");
    }
    if hash(one.events()) != hash(other.events()) {
        parts.push("events");
    }
    if parts.is_empty() && one.state_hash() != other.state_hash() {
        parts.push("state hash");
    }
    if parts.is_empty() && one.snapshot() != other.snapshot() {
        parts.push("snapshot");
    }
    parts
}

/// The hash of one value's canonical words.
#[must_use]
fn hash<T: Canonical + ?Sized>(value: &T) -> StateHash {
    let mut c = Canonicaliser::new();
    value.canon(&mut c);
    c.finish()
}

#[cfg(test)]
mod tests {
    use hyperion_base::Seed;
    use hyperion_sim::time::UniverseTime;

    use super::systems::{drift_and_jitter, drifting};
    use super::*;
    use crate::fixtures::{TestCommand, TestUnitSpec};
    use crate::tick::TimeRate;

    /// A unit spawned at tick 3, at 1,000×, with `pieces` pieces.
    fn scenario(pieces: u32) -> Scenario {
        let start = GameStart {
            session_seed: Seed::new(7),
            now: UniverseTime::EPOCH,
            rate: TimeRate::new(1_000).unwrap(),
        };
        let spawn = TestCommand::SpawnUnit(TestUnitSpec {
            slope: 1,
            stepped: true,
            pieces,
            beat: None,
        });
        Scenario::new(start)
            .with_schedule(drift_and_jitter())
            .command(Tick::new(3), Origin::Server, Command::Test(spawn))
    }

    /// Where two scenarios played side by side for 64 ticks first differ, if they do.
    fn between(one: &Scenario, other: &Scenario) -> Option<String> {
        let games = [&mut one.start(), &mut other.start()];
        divergence(games, 64, |g| one.step(g), |g| other.step(g)).map(|found| found.to_string())
    }

    #[test]
    fn a_divergence_names_its_first_tick_and_what_differs() {
        let one = scenario(1);
        assert_eq!(between(&one, &one), None);
        // The same commands under another schedule: the first point is in tick 1, the first level
        // to step in tick 3.
        let undrawn = scenario(1).with_schedule(drifting());
        assert_eq!(
            between(&one, &undrawn).unwrap(),
            "after Tick(3) in TestColumns.level"
        );
        // Another command: its record and every column of the piece it doesn't spawn.
        assert_eq!(
            between(&one, &scenario(0)).unwrap(),
            "after Tick(3) in record, entities, Core.held_at, TestColumns.level, \
             TestColumns.slope, TestColumns.piece_of, ID counter"
        );
        // Another seed differs before any tick is played.
        let mut reseeded = scenario(1);
        reseeded.start.session_seed = Seed::new(8);
        assert_eq!(between(&one, &reseeded).unwrap(), "after Tick(0) in clock");
    }

    #[test]
    fn a_scenario_numbers_its_commands_and_gives_each_at_its_tick() {
        let rate = |to| Command::SetRate {
            to: TimeRate::new(to).unwrap(),
        };
        let scenario = scenario(0)
            .command(Tick::new(3), Origin::Server, rate(10))
            .command(Tick::new(5), Origin::Server, rate(1));
        let (_, log) = scenario.run(6);
        let given: Vec<_> = log.records().iter().map(|r| r.applied.len()).collect();
        assert_eq!(given, [0, 0, 2, 0, 1, 0]);
        let applied = log.records().iter().flat_map(|r| &r.applied);
        let seqs: Vec<u64> = applied.map(|a| a.command.seq.get()).collect();
        assert_eq!(seqs, [0, 1, 2]);
        // A game picked up in the middle is given the same.
        let (mut game, _) = scenario.run(4);
        assert_eq!(scenario.step(&mut game), log.records()[4]);
    }

    #[test]
    #[should_panic(expected = "a command at Tick(2) is before Tick(3)")]
    fn a_command_before_the_last_panics() {
        let rate = Command::SetRate {
            to: TimeRate::PAUSED,
        };
        let _ = scenario(0).command(Tick::new(2), Origin::Server, rate);
    }

    #[test]
    #[should_panic(expected = "a command at Tick(0) is before Tick(1)")]
    fn a_command_at_tick_0_panics() {
        let rate = Command::SetRate {
            to: TimeRate::PAUSED,
        };
        let start = scenario(0).start;
        let _ = Scenario::new(start).command(Tick::ZERO, Origin::Server, rate);
    }
}
