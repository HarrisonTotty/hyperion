//! The tick bench (plan G03, T12; Design note 17): the frame's own cost against the tick budget,
//! 4 ms at 64 Hz on the minimum machine (ruling R1.10), before any play is added to it.
//!
//! Three loads of the test kinds from the epoch under [`drifting`], the first two at 1×, so that
//! every 64th tick ends at a point of G, where every unit and piece is stepped, and is hashed:
//!
//! - `design`: 10 units of 50 pieces, given no command once spawned;
//! - `churn`: 17 times that, with 1,000 bare units spawned every 64 ticks, each despawned 32 ticks
//!   later and stepped by nothing, and the piece of lowest ID replaced every tick, whose rows are
//!   among the oldest of every column it is in;
//! - `churn_1000x`: `churn` at 1,000×, each of whose ticks holds 15 or 16 points of G.
//!
//! `tick/<load>` is the mean tick of [`TICKS`], and `worst_tick/<load>` the mean of the ten among
//! them that hold a point of G and a hash. Each is timed once a load has settled, and its commands
//! are written and its records dropped outside the time. Before any timing [`assert_plays`] plays
//! each load through and asks that it does what is said here.
//!
//! A figure over the line is a finding to raise, not a CI failure: CI compiles this and never runs
//! it. `cargo bench -p hyperion-game --features testing --bench tick -- tick` times all six.

use std::collections::VecDeque;
use std::hint::black_box;
use std::time::{Duration, Instant};

use criterion::{Criterion, criterion_group, criterion_main};
use hyperion_base::Seed;
use hyperion_ecs::EntityId;
use hyperion_game::fixtures::{TestCommand, TestUnitSpec};
use hyperion_game::testing::systems::drifting;
use hyperion_game::{
    Command, CommandOutcome, Game, GameStart, HASH_INTERVAL, Origin, Stamped, Stamper, Tick,
    TickRecord, TimeRate,
};
use hyperion_sim::time::UniverseTime;

/// The ticks a load is timed over: ten points of G and ten hashes, ten seconds of play at 64 Hz.
const TICKS: u32 = 640;
/// The timed ticks that hold a point of G and a hash.
const WORST_TICKS: u32 = 10;
/// The ticks a load settles for: at the churn load the first bare units are despawned by then.
const SETTLING: u64 = 64;

/// The pieces of each unit that has any.
const PIECES: u32 = 50;
/// The bare units the churn load spawns every 64 ticks: 1,000 a second at 64 Hz.
const BARE_UNITS: u64 = 1_000;
/// The ticks a bare unit lives.
const BARE_LIFE: u64 = 32;

/// A unit that churns: nothing steps it, and it owns nothing.
const BARE: TestUnitSpec = TestUnitSpec {
    slope: 1,
    stepped: false,
    pieces: 0,
    beat: None,
};
/// A unit that stays, stepped at every point of G with its pieces.
const STEPPED: TestUnitSpec = TestUnitSpec {
    stepped: true,
    pieces: PIECES,
    ..BARE
};

/// What a load does once its units are spawned.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Traffic {
    /// Nothing: it is stepped and hashed, and given no command.
    Static,
    /// Bare units come and go, and the oldest piece is replaced.
    Churning,
}

/// One of the three loads.
#[derive(Clone, Copy, Debug)]
struct Load {
    /// Its bench's name in each group.
    name: &'static str,
    /// The units spawned at tick 1, each with its [`PIECES`], all of them stepped.
    units: u32,
    /// Its game seconds a real second.
    rate: u32,
    traffic: Traffic,
}

const LOADS: [Load; 3] = [
    Load {
        name: "design",
        units: 10,
        rate: 1,
        traffic: Traffic::Static,
    },
    Load {
        name: "churn",
        units: 170,
        rate: 1,
        traffic: Traffic::Churning,
    },
    Load {
        name: "churn_1000x",
        units: 170,
        rate: 1_000,
        traffic: Traffic::Churning,
    },
];

impl Load {
    /// The bare units spawned at `tick`: 15 or 16, and [`BARE_UNITS`] in any 64 ticks in a row.
    #[must_use]
    fn bare_units_at(self, tick: u64) -> usize {
        match self.traffic {
            Traffic::Static => 0,
            Traffic::Churning => {
                let by = |tick| BARE_UNITS * tick / HASH_INTERVAL;
                usize::try_from(by(tick + 1) - by(tick)).expect("16 at most")
            }
        }
    }

    /// The pieces replaced each tick.
    #[must_use]
    fn pieces_replaced(self) -> usize {
        match self.traffic {
            Traffic::Static => 0,
            Traffic::Churning => 1,
        }
    }

    /// A new game of the load played through its first [`SETTLING`] ticks, and the script of those
    /// to come.
    #[must_use]
    fn settled(self) -> (Game, Script) {
        let start = GameStart {
            session_seed: Seed::new(7),
            now: UniverseTime::EPOCH,
            rate: TimeRate::new(self.rate).expect("a load's rate is a power of ten"),
        };
        let mut game = Game::new(start)
            .expect("the epoch is inside the clock window")
            .with_schedule(drifting());
        let mut script = Script::new(self);
        for _ in 0..SETTLING {
            game.begin_tick(script.next_tick());
            game.finish_tick();
        }
        (game, script)
    }
}

/// A load's commands, written a tick at a time with no look at the game: they name the IDs their
/// own spawns take, which count up from 1 in command order, a unit's and then its pieces'.
struct Script {
    load: Load,
    stamper: Stamper,
    /// The tick last written.
    tick: Tick,
    /// The ID the next spawn takes.
    next_id: u64,
    /// Each live piece with its unit, in ID order.
    pieces: VecDeque<(EntityId, EntityId)>,
    /// Each live bare unit with the tick it was spawned at, in ID order.
    bare: VecDeque<(EntityId, u64)>,
}

impl Script {
    #[must_use]
    fn new(load: Load) -> Self {
        Script {
            load,
            stamper: Stamper::new(),
            tick: Tick::ZERO,
            next_id: 1,
            pieces: VecDeque::new(),
            bare: VecDeque::new(),
        }
    }

    /// The ID the next entity spawned takes.
    fn take_id(&mut self) -> EntityId {
        let id = EntityId::new(self.next_id).expect("IDs count up from 1");
        self.next_id += 1;
        id
    }

    /// The next tick's commands: at tick 1 the spawn of every unit that stays, and from then on the
    /// load's traffic.
    fn next_tick(&mut self) -> Vec<Stamped> {
        self.tick = self.tick.next();
        let commands = if self.tick == Tick::new(1) {
            self.spawn_units()
        } else {
            self.traffic()
        };
        commands
            .into_iter()
            .map(|command| {
                self.stamper
                    .stamp(self.tick, Origin::Server, Command::Test(command))
            })
            .collect()
    }

    fn spawn_units(&mut self) -> Vec<TestCommand> {
        for _ in 0..self.load.units {
            let unit = self.take_id();
            for _ in 0..PIECES {
                let piece = self.take_id();
                self.pieces.push_back((piece, unit));
            }
        }
        (0..self.load.units)
            .map(|_| TestCommand::SpawnUnit(STEPPED))
            .collect()
    }

    fn traffic(&mut self) -> Vec<TestCommand> {
        let tick = self.tick.get();
        let mut commands = Vec::new();
        while let Some((unit, _)) = self
            .bare
            .pop_front_if(|(_, spawned)| *spawned + BARE_LIFE <= tick)
        {
            commands.push(TestCommand::Despawn(unit));
        }
        for _ in 0..self.load.bare_units_at(tick) {
            let unit = self.take_id();
            self.bare.push_back((unit, tick));
            commands.push(TestCommand::SpawnUnit(BARE));
        }
        for _ in 0..self.load.pieces_replaced() {
            let (oldest, unit) = self.pieces.pop_front().expect("every unit keeps its 50");
            let new = self.take_id();
            self.pieces.push_back((new, unit));
            commands.push(TestCommand::Despawn(oldest));
            commands.push(TestCommand::AddPiece { unit });
        }
        commands
    }
}

/// What one tick did and left, as its world shows it.
#[derive(Debug, PartialEq, Eq)]
struct Shown {
    spawned: usize,
    despawned: usize,
    /// The rows of the live table, and those of the two columns every entity is in.
    entities: [usize; 3],
    /// The rows stepped at points of G.
    stepped: usize,
    pieces: usize,
    /// Whether the piece of lowest ID is another than before the tick.
    oldest_replaced: bool,
    /// The rows held at the tick's end: all that are stepped, if it ended at a point visited.
    held_here: usize,
    hashed: bool,
}

impl Shown {
    /// What `load` should show of `tick`, one after it has settled.
    #[must_use]
    fn expected(load: Load, tick: u64) -> Self {
        let stepped = usize::try_from(load.units * (1 + PIECES)).expect("8,670 at most");
        let bare: usize = (0..BARE_LIFE)
            .map(|ago| load.bare_units_at(tick - ago))
            .sum();
        // A tick ends `rate` ÷ 64 s of game time after the last.
        let at_point = (tick * u64::from(load.rate)).is_multiple_of(HASH_INTERVAL);
        let hashed = tick.is_multiple_of(HASH_INTERVAL);
        Shown {
            spawned: load.bare_units_at(tick) + load.pieces_replaced(),
            despawned: load.bare_units_at(tick - BARE_LIFE) + load.pieces_replaced(),
            entities: [stepped + bare; 3],
            stepped,
            pieces: usize::try_from(load.units * PIECES).expect("8,500 at most"),
            oldest_replaced: load.traffic == Traffic::Churning,
            held_here: if at_point { stepped } else { 0 },
            hashed,
        }
    }

    /// Plays the next tick of `game` on `commands`, all of which must apply, and looks at it.
    fn of(game: &mut Game, commands: Vec<Stamped>) -> Self {
        let next_id = |game: &Game| game.world().commands.allocator().next().get();
        let oldest = |game: &Game| game.world().test.piece_of.column().ids()[0];
        let before = (next_id(game), oldest(game), game.world().entities.len());
        for applied in game.begin_tick(commands) {
            assert_eq!(applied.outcome, CommandOutcome::Applied, "{applied:?}");
        }
        let record = game.finish_tick();
        let world = game.world();
        let held = &world.core.held_at;
        let spawned = usize::try_from(next_id(game) - before.0).expect("17 at most");
        Shown {
            spawned,
            despawned: before.2 + spawned - world.entities.len(),
            entities: [
                world.entities.len(),
                world.test.level.len(),
                world.test.slope.len(),
            ],
            stepped: held.len(),
            pieces: world.test.piece_of.column().len(),
            oldest_replaced: oldest(game) != before.1,
            held_here: held.values().iter().filter(|h| h.0 == game.now()).count(),
            hashed: record.hash.is_some(),
        }
    }
}

/// Plays a load through the ticks it is timed over, and asserts at every one that it is what it is
/// said to be: its rows, the points it visits, and what is spawned and despawned.
///
/// # Panics
///
/// If it is not, so that no figure is one of an idle world or an empty one.
fn assert_plays(load: Load) {
    let first_unit = EntityId::new(1).expect("1 is an ID");
    let (mut game, mut script) = load.settled();
    let mut worst = 0;
    for _ in 0..TICKS {
        let commands = script.next_tick();
        let shown = Shown::of(&mut game, commands);
        let tick = game.tick();
        let expected = Shown::expected(load, tick.get());
        assert_eq!(shown, expected, "{} at {tick:?}", load.name);
        worst += u32::from(shown.hashed);
        // A slope of 1 over the seconds stepped, one from each point to the next.
        let points = tick.get() * u64::from(load.rate) / HASH_INTERVAL;
        let points = u32::try_from(points).expect("11,000 at most");
        let level = game.world().test.level.get(first_unit).expect("it stays").0;
        assert!(
            level.total_cmp(&f64::from(points)).is_eq(),
            "{} at {tick:?}: a level of {level} after {points} points",
            load.name
        );
    }
    assert_eq!(worst, WORST_TICKS, "{}", load.name);
}

/// Plays the ticks a load is timed over with `play`, which is given each tick's commands in turn
/// and keeps its record, so that writing the one and dropping the other are outside its time.
fn timed(
    load: Load,
    play: impl FnOnce(&mut Game, Vec<Vec<Stamped>>, &mut Vec<TickRecord>) -> Duration,
) -> Duration {
    let (mut game, mut script) = load.settled();
    let commands: Vec<_> = (0..TICKS).map(|_| script.next_tick()).collect();
    let mut records = Vec::with_capacity(commands.len());
    let took = play(&mut game, commands, &mut records);
    black_box((game, records));
    took
}

/// The time of a load's [`TICKS`], taken as one so that no clock is read between them.
#[must_use]
fn all_ticks(load: Load) -> Duration {
    timed(load, |game, ticks, records| {
        let start = Instant::now();
        for commands in ticks {
            game.begin_tick(commands);
            records.push(game.finish_tick());
        }
        start.elapsed()
    })
}

/// The time of a load's [`WORST_TICKS`], each taken alone.
#[must_use]
fn worst_ticks(load: Load) -> Duration {
    timed(load, |game, ticks, records| {
        let mut took = Duration::ZERO;
        for commands in ticks {
            let start = Instant::now();
            game.begin_tick(commands);
            let record = game.finish_tick();
            let elapsed = start.elapsed();
            if record.hash.is_some() {
                took += elapsed;
            }
            records.push(record);
        }
        took
    })
}

/// Both groups over the three loads, each load first played through and checked.
fn tick(c: &mut Criterion) {
    for load in LOADS {
        assert_plays(load);
    }
    for (name, measure, ticks) in [
        ("tick", all_ticks as fn(Load) -> Duration, TICKS),
        ("worst_tick", worst_ticks, WORST_TICKS),
    ] {
        let mut group = c.benchmark_group(name);
        for load in LOADS {
            group.bench_function(load.name, |b| {
                // One iteration is a load's whole run, given as its mean tick.
                b.iter_custom(|iters| (0..iters).map(|_| measure(load)).sum::<Duration>() / ticks);
            });
        }
        group.finish();
    }
}

criterion_group!(benches, tick);
criterion_main!(benches);
