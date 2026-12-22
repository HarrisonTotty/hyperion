//! Every scenario run twice, replayed from its log alone and pinned by a golden, and the rate shown
//! to change nothing stepped (plan G03, T11).
//!
//! A golden pins whatever is played, an idle world as readily as a busy one. So before a scenario's
//! is compared, or blessed, [`assert_plays_its_row`] asks that it played what it is for.

use hyperion_base::GENERATOR_VERSION;
use hyperion_base::rng::{SessionKey, Stream};
use hyperion_ecs::{EntityId, join3};
use hyperion_sim::time::{ClockWindow, UniverseTime};
use hyperion_testkit::golden;
use hyperion_testkit::golden::GoldenWriter;

use super::scenarios::CULL_LEVEL;
use super::systems::{TRIP_LEVEL, drift_and_jitter};
use super::*;
use crate::command::{CommandOutcome, Rejection};
use crate::fixtures::{TestBeats, TestCommand, TestEvent, TestSlope, TestUnitSpec};
use crate::lattice::{Lattice, LatticeLevel};
use crate::log::{Cut, HASH_INTERVAL};
use crate::tags::PLAY_SELFTEST;
use crate::tick::{TimeRate, nanos_span};
use crate::{PLAY_VERSION, World};

#[test]
fn two_runs_agree_for_every_scenario() {
    for (name, scenario) in scenarios() {
        println!("{name}");
        assert_runs_agree(&scenario, SCENARIO_TICKS);
    }
}

#[test]
fn a_log_replays_every_scenario() {
    for (name, scenario) in scenarios() {
        println!("{name}");
        assert_log_replays(&scenario, SCENARIO_TICKS);
    }
}

#[test]
fn replay_hashes_are_pinned_for_every_scenario() {
    for (name, scenario) in scenarios() {
        println!("{name}");
        let played = Played::new(scenario);
        assert_plays_its_row(name, &played);
        replay_golden(name, &played.log);
    }
}

/// Compares a scenario's log with its golden, `replay/<name>`: at every [`HASH_INTERVAL`]th tick,
/// the state's hash and the digest of the records since the last one.
fn replay_golden(name: &str, log: &CommandLog) {
    let mut w = GoldenWriter::new();
    w.play_header(GENERATOR_VERSION.get(), PLAY_VERSION.get());
    let windows = log
        .records()
        .chunks_exact(usize::try_from(HASH_INTERVAL).unwrap());
    assert!(windows.remainder().is_empty(), "a golden pins every tick");
    for records in windows {
        let last = records.last().unwrap();
        w.line(&format!(
            "tick[{}] = state {} records {}",
            last.tick.get(),
            last.hash.unwrap(),
            hash(records)
        ));
    }
    golden!(&format!("replay/{name}"), w.as_str());
}

/// A stepped unit spawned at 15.625 s and one by an event at 100.3 s, played to 1,000 s.
#[test]
fn stepping_is_the_same_at_1x_and_1000x() {
    let unit = TestUnitSpec {
        slope: 3,
        stepped: true,
        pieces: 2,
        beat: std::num::NonZeroU64::new(7_300_000_001),
    };
    // `tick` is the one that starts at 15.625 s.
    let play = |at, tick, ticks| {
        let scenario = Scenario::new(GameStart {
            session_seed: hyperion_base::Seed::new(7),
            now: UniverseTime::EPOCH,
            rate: rate(at),
        });
        let commands = [
            TestCommand::SpawnUnit(unit),
            TestCommand::Schedule {
                after_ns: 84_675_000_000,
                owner: None,
                event: TestEvent::SpawnUnit(TestUnitSpec { slope: -5, ..unit }),
            },
        ];
        let scenario = scenario.with_schedule(drift_and_jitter());
        let scenario = commands.into_iter().fold(scenario, |scenario, command| {
            scenario.command(Tick::new(tick), Origin::Server, Command::Test(command))
        });
        let (game, log) = scenario.run(ticks);
        assert_eq!(game.now(), time(1_000, 0));
        assert_eq!(log.records()[ordinal(tick)].start, time(15, 625_000_000));
        game
    };
    let (slow, fast) = (play(1, 1_001, 64_000), play(1_000, 2, 64));
    let columns = |game: &Game| -> Vec<_> { game.world().column_hashes().collect() };
    assert_eq!(columns(&slow), columns(&fast));
    assert_eq!(hash(slow.world()), hash(fast.world()));
    assert_eq!(hash(slow.events()), hash(fast.events()));

    // Both were played: each unit and its pieces from its own spawn, with a draw at each point.
    let spawns = [time(15, 625_000_000), time(100, 300_000_000)];
    let rows = stepped_rows(&fast);
    assert_eq!(rows.len(), 6);
    for (row, spawned) in rows.iter().zip(spawns.into_iter().flat_map(|at| [at; 3])) {
        assert_stepped(&fast, row, spawned);
    }
    assert_eq!(fast.world().test.beats.len(), 2);
    assert_eq!(fast.events().len(), 2);
}

/// Asserts that a scenario played what its row of plan G03's T11 says it proves.
///
/// # Panics
///
/// If it did not, or if the scenario's name has no arm here: a scenario added to the list says here
/// what it must be seen to do.
fn assert_plays_its_row(name: &str, played: &Played) {
    match name {
        "idle" => idle(played),
        "stepped" => stepped(played),
        "beats" => beats(played),
        "rates" => rates(played),
        "cut" => cut(played),
        "window_end" => window_end(played),
        "mid_tick_spawn" => mid_tick_spawn(played),
        "despawn" => despawn(played),
        "one_instant" => one_instant(played),
        other => panic!("nothing here asks that {other} plays what it is for"),
    }
}

fn idle(played: &Played) {
    assert_eq!(played.refused(), []);
    assert_eq!(played.cuts(), []);
    assert!(played.game.world().entities.is_empty());
    assert!(played.game.events().is_empty());
    assert_eq!(played.game.now(), time(10, 0), "640 ticks at 1×");
    let mut hashes: Vec<_> = played.records().iter().filter_map(|r| r.hash).collect();
    assert_eq!(hashes.len(), 10);
    hashes.sort_unstable();
    hashes.dedup();
    assert_eq!(hashes.len(), 10, "the clock alone moves the hash");
}

fn stepped(played: &Played) {
    assert_eq!(played.refused(), []);
    assert_eq!(played.cuts(), []);
    let world = played.game.world();
    let rows = stepped_rows(&played.game);
    let ids: Vec<u64> = rows.iter().map(|row| row.id).collect();
    assert_eq!(ids, [1, 2, 3, 4, 5, 6, 7, 8, 9, 12]);
    for row in &rows {
        // Unit 12 from the start of tick 100, and the rest from tick 1's.
        let spawned = if row.id == 12 { 100 } else { 1 };
        assert_stepped(&played.game, row, played.record(spawned).start);
    }
    let mut levels: Vec<f64> = rows.iter().map(|row| row.level).collect();
    levels.sort_by(f64::total_cmp);
    levels.dedup_by(|a, b| a.total_cmp(b).is_eq());
    assert_eq!(levels.len(), 10, "each entity has its own draws");
    for beside in [10, 11] {
        let level = world.test.level.get(id(beside)).unwrap().0;
        assert!(level.total_cmp(&0.0).is_eq(), "{beside} is not stepped");
    }
}

fn beats(played: &Played) {
    assert_eq!(played.refused(), []);
    assert_eq!(played.cuts(), []);
    let world = played.game.world();
    let start = played.records()[0].start;
    // 100 s of play at 10×.
    let expected = |every: u64| {
        let count = 100_000_000_000 / every;
        let last = start.checked_add(nanos_span(count * every)).unwrap();
        assert_ne!(last.subsec_nanos(), 0, "off the lattice");
        TestBeats { count, last }
    };
    let (slow, fast) = (expected(2_300_000_017), expected(700_000_003));
    assert_eq!((slow.count, fast.count), (43, 142));
    let found: Vec<_> = world.test.beats.iter().map(|(_, beats)| *beats).collect();
    assert_eq!(found, [slow, fast]);
    assert_eq!(played.events(), 43 + 142, "and nothing else ran");
    assert_eq!(owners(&played.game).len(), 2, "each has its next to come");
    assert!(world.core.held_at.is_empty());
    let systems = played.scenario.schedule();
    assert!(
        !systems.is_empty(),
        "there are systems, and nothing to step"
    );
    let still = |level: &f64| level.total_cmp(&0.0).is_eq();
    assert!(world.test.level.values().iter().all(|l| still(&l.0)));
}

fn rates(played: &Played) {
    assert_eq!(played.refused(), []);
    assert_eq!(played.cuts(), [], "a command's drop cuts nothing");
    let mut run: Vec<u32> = Vec::new();
    for record in played.records() {
        assert_eq!(record.dt, record.rate.tick_span(), "{:?}", record.tick);
        if run.last() != Some(&record.rate.get()) {
            run.push(record.rate.get());
        }
    }
    let up = [0, 1, 10, 100, 1_000, 10_000, 100_000];
    let down = [10_000, 1_000, 100, 10, 1, 0];
    let twice = [10]; // 100,000 and then 10 in one tick
    assert_eq!(run, [&up[..], &down, &twice].concat());
    assert_eq!(played.record(545).applied.len(), 2);
    let paused = played.at(64);
    assert_eq!(paused.now(), UniverseTime::EPOCH, "no time passes");
    assert_eq!(paused.world().test.beats.values()[0].count, 0);

    // What there was to play was played at every rate: each point's step, and each beat.
    let now = played.game.now();
    assert!(now > time(30_000, 0), "{now}");
    let rows = stepped_rows(&played.game);
    assert_eq!(rows.len(), 2);
    for row in &rows {
        assert_stepped(&played.game, row, UniverseTime::EPOCH);
    }
    let seconds = u64::try_from(now.seconds()).unwrap();
    let nanos = seconds * 1_000_000_000 + u64::from(now.subsec_nanos());
    let beats = played.game.world().test.beats.values()[0];
    assert_eq!(beats.count, nanos / 7_000_000_013);
}

fn cut(played: &Played) {
    assert_eq!(played.refused(), []);
    let [(first, Cut::RateDrop), (second, Cut::RateDrop)] = played.cuts()[..] else {
        panic!("two drops cut two ticks: {:?}", played.cuts());
    };
    let whole = rate(1_000).tick_span();
    // By the event, between two points; then raised.
    let by_event = played.record(first);
    let instant = time(100, 300_000_000);
    assert_eq!(end_of(by_event), instant);
    assert_eq!(by_event.rate, rate(10));
    assert!(by_event.dt < whole, "it was cut in its middle");
    assert_eq!(played.record(first + 1).start, instant);
    assert_eq!(played.record(first + 1).dt, rate(10).tick_span());
    assert!(first < 19);
    assert_eq!(played.record(19).rate, rate(10));
    assert_eq!(played.record(20).dt, whole, "the raise is that tick's");
    // By the threshold, at a point; then raised.
    let by_threshold = played.record(second);
    assert_eq!(end_of(by_threshold).subsec_nanos(), 0, "at a point of G");
    assert_eq!(by_threshold.rate, rate(1));
    assert!(by_threshold.dt < whole);
    let climber = |ticks| {
        let world = played.at(ticks);
        let row = &stepped_rows(&world)[0];
        (row.level > TRIP_LEVEL, row.slope)
    };
    assert_eq!(climber(second - 1), (false, 2));
    assert_eq!(climber(second), (true, 0));
    assert!(20 < second && second < 99, "{second}");
    assert_eq!(played.record(99).rate, rate(1));
    assert_eq!(played.record(100).dt, whole);
    // The two others fell all the while.
    let rows = stepped_rows(&played.game);
    assert_eq!(rows.iter().filter(|row| row.level < 0.0).count(), 2);
}

fn window_end(played: &Played) {
    let (cut_at, end) = (321, ClockWindow::END);
    assert_eq!(played.cuts(), [(cut_at, Cut::WindowEnd)]);
    assert_eq!(played.record(cut_at).dt.nanos(), 3_200_000_000);
    assert_eq!(end_of(played.record(cut_at)), end);
    for record in &played.records()[ordinal(cut_at + 1)..] {
        assert_eq!((record.start, record.dt.nanos()), (end, 0));
        assert_eq!((record.rate, record.events), (TimeRate::PAUSED, 0));
    }
    assert_eq!(played.refused(), [(400, Rejection::AtWindowEnd)]);
    // What was played came up to the end, and the next beat is past it, where play never comes.
    let rows = stepped_rows(&played.game);
    assert_eq!(rows.len(), 2);
    for row in &rows {
        assert_eq!(row.held, end, "the end is a point of G");
        assert_stepped(&played.game, row, played.record(1).start);
    }
    assert!(played.game.events().next_time().unwrap().get() > end);
}

fn mid_tick_spawn(played: &Played) {
    assert_eq!(played.refused(), []);
    assert_eq!(played.cuts(), []);
    assert_eq!(live(&played.at(1)), []);
    let spawned = played.at(2);
    assert_eq!(live(&spawned), [1, 2, 3, 4], "a unit and three pieces");
    let record = played.record(2);
    assert!(record.applied.is_empty(), "no command spawned them");
    assert_eq!(record.events, 1 + 12, "the spawn, then a beat each 0.9 s");
    // From 20.3 s, and neither from the tick's start, 15.625 s, nor from the point before.
    for (game, last) in [(&spawned, 31), (&played.game, 10_000)] {
        let rows = stepped_rows(game);
        assert_eq!(rows.len(), 4);
        for row in rows {
            assert_eq!(row.held, time(last.into(), 0));
            let drifted = 3.0 * (f64::from(last) - 20.3);
            let off = (row.level - drifted).abs();
            assert!(off < 1e-6, "{} is at {}, not {drifted}", row.id, row.level);
        }
    }
}

fn despawn(played: &Played) {
    assert_eq!(played.cuts(), []);
    assert_eq!(played.refused(), [(40, Rejection::NoSuchEntity)]);
    let is_live = |ticks: u64, expected: &[u64]| {
        assert_eq!(live(&played.at(ticks)), expected, "after tick {ticks}");
    };
    let owned_by = |ticks: u64, expected: &[u64]| {
        let owners = owners(&played.at(ticks));
        assert_eq!(owners, expected, "events' owners after tick {ticks}");
    };
    // The beats of units 1, 5 and 8 due in a span of nanoseconds, its start left out. A dead unit's
    // would run and do nothing, so the number of events is what shows that its despawn cancelled it.
    let beats = |unit: u64, after: u64, through: u64| {
        let every = match unit {
            1 => 2_300_000_017,
            5 => 3_100_000_019,
            _ => 4_700_000_023,
        };
        through / every - after / every
    };
    // In the middle of tick 5, by the event scheduled in tick 1: a unit, its two pieces, its beat.
    is_live(4, &[1, 2, 3, 4, 5, 6, 7, 8, 9]);
    owned_by(4, &[1, 5, 8]);
    is_live(5, &[1, 2, 3, 4, 8, 9]);
    owned_by(5, &[1, 8]);
    assert!(played.record(5).applied.is_empty(), "no command did it");
    let (start, at, end) = (62_500_000_000, 66_200_000_000, 78_125_000_000);
    assert_eq!(
        played.record(5).events,
        beats(1, start, end) + beats(5, start, at) + beats(8, start, end) + 1,
        "the despawn, and no beat of its unit after it"
    );
    assert_ne!(beats(5, at, end), 0, "there was one to cancel");
    // By a command: a unit, its three pieces, its beat.
    is_live(9, &[1, 2, 3, 4, 8, 9]);
    is_live(10, &[8, 9]);
    owned_by(10, &[8]);
    let (start, end) = (140_625_000_000, 156_250_000_000);
    assert_eq!(played.record(10).events, beats(8, start, end));
    assert_ne!(beats(1, start, end), 0, "there was one to cancel");
    // A piece added to the unit spawned 19 ticks before it, stepped and sloped as the unit is.
    is_live(19, &[8, 9]);
    let added = played.at(20);
    assert_eq!(live(&added), [8, 9, 10]);
    let world = added.world();
    let unit = world.test.piece_of.column().get(id(10)).unwrap().0;
    assert_eq!(unit.raw(), id(8));
    assert_eq!(world.test.slope.get(id(10)), Some(&TestSlope(3)));
    assert!(world.core.held_at.contains(id(10)));
    // The unit's first piece alone, by the event that waited 400 ticks.
    is_live(400, &[8, 9, 10]);
    is_live(401, &[8, 10]);
    assert!(played.record(401).applied.is_empty(), "no command did it");
    is_live(SCENARIO_TICKS, &[8, 10]);
    owned_by(SCENARIO_TICKS, &[8]);
}

fn one_instant(played: &Played) {
    assert_eq!(
        played.refused(),
        [(1, Rejection::NoSuchEntity)],
        "a unit is not live for the commands of the tick that spawns it"
    );
    let whole = rate(1_000).tick_span();
    // A step and then an event at one point, 5 s: the unit spawned there is first stepped at 6 s.
    let first = played.at(1);
    assert_eq!(live(&first), [1, 2, 3]);
    assert_stepped(&first, &stepped_rows(&first)[2], time(5, 0));
    // A drop, a spawn and a drop to more at one instant, 20.3 s: all in the tick it ends.
    assert_eq!(
        played.cuts(),
        [(2, Cut::RateDrop), (10, Cut::RateDrop)],
        "and none in tick 12"
    );
    let instant = time(20, 300_000_000);
    assert_eq!(end_of(played.record(2)), instant);
    assert_eq!(played.record(2).events, 3);
    assert_eq!(played.record(2).rate, rate(100), "no drop raises it");
    assert_eq!(live(&played.at(2)), [1, 2, 3, 4, 5]);
    // A drop at a span's last instant: the tick is whole, and cut.
    assert_eq!(played.record(10).dt, whole);
    assert_eq!(played.record(10).rate, rate(10));
    // At one instant a despawn, and an event the dead unit owned, a drop that never came.
    assert_eq!(played.record(12).applied.len(), 3);
    assert_eq!(played.record(12).rate, rate(1_000));
    assert_eq!(live(&played.at(11)), [1, 2, 3, 4, 5]);
    assert_eq!(live(&played.at(12)), [3], "units 1 and 4 and their pieces");
    // Unit 4 fell too far, and was gone from that point of G on: no beat of its came after.
    let (culled, _) = worked_out(&played.game, 4, -3, instant)
        .find(|(_, level)| *level < CULL_LEVEL)
        .unwrap();
    let lived = u64::try_from(culled).unwrap() * 1_000_000_000 - 20_300_000_000;
    let (spawns, drops, despawns, beats) = (2, 3, 1, lived / 900_000_001);
    assert_eq!(
        played.events(),
        spawns + drops + despawns + beats,
        "culled at {culled} s"
    );
    assert_eq!(live(&played.game), [3]);
    assert_eq!(owners(&played.game), []);
}

/// A scenario played for [`SCENARIO_TICKS`] ticks.
struct Played {
    scenario: Scenario,
    game: Game,
    log: CommandLog,
}

impl Played {
    fn new(scenario: Scenario) -> Self {
        let (game, log) = scenario.run(SCENARIO_TICKS);
        Played {
            scenario,
            game,
            log,
        }
    }

    fn records(&self) -> &[TickRecord] {
        self.log.records()
    }

    fn record(&self, tick: u64) -> &TickRecord {
        let record = &self.records()[ordinal(tick)];
        assert_eq!(record.tick.get(), tick);
        record
    }

    /// The game as it stood after `ticks` ticks.
    fn at(&self, ticks: u64) -> Game {
        self.scenario.run(ticks).0
    }

    /// Each tick that was cut, and how.
    fn cuts(&self) -> Vec<(u64, Cut)> {
        let cuts = self.records().iter();
        cuts.filter_map(|record| record.cut.map(|cut| (record.tick.get(), cut)))
            .collect()
    }

    /// Each command refused, by its tick, and why: every other was applied.
    fn refused(&self) -> Vec<(u64, Rejection)> {
        let applied = self.records().iter().flat_map(|record| &record.applied);
        applied
            .filter_map(|applied| match applied.outcome {
                CommandOutcome::Applied => None,
                CommandOutcome::Rejected(why) => Some((applied.command.tick.get(), why)),
            })
            .collect()
    }

    /// The events run, all told.
    fn events(&self) -> u64 {
        self.records().iter().map(|record| record.events).sum()
    }
}

/// An entity that is stepped, as it stands.
struct SteppedRow {
    id: u64,
    level: f64,
    slope: i32,
    held: UniverseTime,
}

/// Each stepped entity, in ID order.
fn stepped_rows(game: &Game) -> Vec<SteppedRow> {
    let World { core, test, .. } = game.world();
    join3(&test.level, &test.slope, &core.held_at)
        .map(|(id, level, slope, held)| SteppedRow {
            id: id.get(),
            level: level.0,
            slope: slope.0,
            held: held.0,
        })
        .collect()
}

/// What `drift` and `jitter` make of the level of `entity`, at `slope` and spawned at `spawned`,
/// worked out apart from play: each point of G after the spawn, by its index, with the level there.
fn worked_out(
    game: &Game,
    entity: u64,
    slope: i32,
    spawned: UniverseTime,
) -> impl Iterator<Item = (i64, f64)> {
    let seed = game.session_seed();
    let (mut held, mut level) = (spawned, 0.0);
    (Lattice::index_at_or_before(LatticeLevel::G, spawned) + 1..).map(move |index| {
        let point = Lattice::point(LatticeLevel::G, index);
        level += f64::from(slope) * point.checked_since(held).unwrap().as_seconds_f64();
        let key = SessionKey::new(entity, Lattice::moment(index));
        level += Stream::open_session(seed, PLAY_SELFTEST, key).uniform();
        held = point;
        (index, level)
    })
}

/// Asserts that `row` is held at the last point of G at or before the game's present, and that its
/// level is, bit for bit, what `drift` and `jitter` make of it at every point since `spawned`.
fn assert_stepped(game: &Game, row: &SteppedRow, spawned: UniverseTime) {
    let last = Lattice::index_at_or_before(LatticeLevel::G, game.now());
    assert_eq!(row.held, Lattice::point(LatticeLevel::G, last));
    let (_, level) = worked_out(game, row.id, row.slope, spawned)
        .find(|(index, _)| *index == last)
        .unwrap();
    assert!(
        row.level.total_cmp(&level).is_eq(),
        "{}'s level is {}, not {level}",
        row.id,
        row.level
    );
}

/// The live entities' IDs, in order.
fn live(game: &Game) -> Vec<u64> {
    let entities = game.world().entities.iter();
    entities.map(|(id, _)| id.get()).collect()
}

/// The owners of the events to come, in ID order, those of no one left out.
fn owners(game: &Game) -> Vec<u64> {
    let owners = game.events().iter().filter_map(|(_, owner, _)| owner);
    let mut owners: Vec<u64> = owners.map(EntityId::get).collect();
    owners.sort_unstable();
    owners
}

/// Where a record's tick ended.
fn end_of(record: &TickRecord) -> UniverseTime {
    record.start.checked_add(record.dt.span()).unwrap()
}

/// Where tick `tick`'s record is in a log from tick 1.
fn ordinal(tick: u64) -> usize {
    usize::try_from(tick - 1).unwrap()
}

fn rate(rate: u32) -> TimeRate {
    TimeRate::new(rate).unwrap()
}

fn time(seconds: i64, nanos: u32) -> UniverseTime {
    UniverseTime::new(seconds, nanos).unwrap()
}

fn id(raw: u64) -> EntityId {
    EntityId::new(raw).unwrap()
}
