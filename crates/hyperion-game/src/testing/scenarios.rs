//! The one list of scenarios (plan G03, T11; ruling R4.12).

use std::num::NonZeroU64;

use hyperion_base::Seed;
use hyperion_ecs::EntityId;
use hyperion_sim::time::{ClockWindow, Span, UniverseTime};

use super::Scenario;
use super::systems::{drift_and_jitter, drift_jitter_and_trip, drifting};
use crate::command::{Command, Origin, SourceId};
use crate::fixtures::{TestCommand, TestEvent, TestUnitSpec};
use crate::game::GameStart;
use crate::tick::{Tick, TimeRate};

/// How many ticks each of [`scenarios`] is played for: ten hashes of the state.
pub const SCENARIO_TICKS: u64 = 640;

/// One second of game time, ns.
const SECOND: u64 = 1_000_000_000;

/// A unit with nothing but its slope, which the scenarios' own start from.
const BARE: TestUnitSpec = TestUnitSpec {
    slope: 1,
    stepped: false,
    pieces: 0,
    beat: None,
};

/// Every scenario, by its name, which is its golden's too.
///
/// It is the one list: what is added here is run twice, replayed from its log, pinned by a golden and
/// restored in mid-run with no other line written. Its name also needs a proof among the replays'
/// tests that it plays what it is for.
#[must_use]
pub fn scenarios() -> Vec<(&'static str, Scenario)> {
    vec![
        ("idle", idle()),
        ("stepped", stepped()),
        ("beats", beats()),
        ("rates", rates()),
        ("cut", cut()),
        ("window_end", window_end()),
        ("mid_tick_spawn", mid_tick_spawn()),
        ("despawn", despawn()),
    ]
}

/// An empty world: the clock, the records and the hash alone.
fn idle() -> Scenario {
    from(UniverseTime::EPOCH, 1)
}

/// Units and pieces stepped at every point of G, at 1,000×, from before the epoch to after it; and a
/// unit with a piece that nothing steps beside them.
fn stepped() -> Scenario {
    let unit = |slope, pieces| TestUnitSpec {
        slope,
        stepped: true,
        pieces,
        ..BARE
    };
    from(time(-101, 500_000_000), 1_000)
        .with_schedule(drift_and_jitter())
        .server(1, TestCommand::SpawnUnit(unit(3, 5)))
        .server(1, TestCommand::SpawnUnit(unit(-2, 2)))
        .server(
            1,
            TestCommand::SpawnUnit(TestUnitSpec { pieces: 1, ..BARE }),
        )
        .server(100, TestCommand::SpawnUnit(unit(1, 0)))
}

/// Two units' beats, each renewed at its own exact time off the lattice, and nothing stepped though
/// there are systems to step it.
fn beats() -> Scenario {
    let unit = |every, pieces| TestUnitSpec {
        beat: NonZeroU64::new(every),
        pieces,
        ..BARE
    };
    from(time(12, 345_678_901), 10)
        .with_schedule(drift_and_jitter())
        .server(1, TestCommand::SpawnUnit(unit(2_300_000_017, 1)))
        .server(1, TestCommand::SpawnUnit(unit(700_000_003, 0)))
}

/// Every rate there is, from paused up to 100,000× and back down to it, then two set in one tick, the
/// last of which stands; with a stepped unit and its beat to play at each.
fn rates() -> Scenario {
    let unit = TestUnitSpec {
        stepped: true,
        pieces: 1,
        beat: NonZeroU64::new(7 * SECOND + 13),
        ..BARE
    };
    let up = [(65, 1), (129, 10), (193, 100), (257, 1_000), (321, 10_000)];
    let down = [(401, 10_000), (417, 1_000), (433, 100), (449, 10), (465, 1)];
    let mut scenario = from(UniverseTime::EPOCH, 0)
        .with_schedule(drift_and_jitter())
        .server(1, TestCommand::SpawnUnit(unit));
    for (tick, to) in up.into_iter().chain([(385, 100_000)]).chain(down) {
        scenario = scenario.rate(tick, to);
    }
    scenario
        .rate(481, 0)
        .rate(545, 100_000)
        // The rate is any origin's to set.
        .command(
            Tick::new(545),
            Origin::External(SourceId::new(3)),
            set_rate(10),
        )
}

/// A drop by an event between two points and one by a threshold at a point, each raised again by a
/// command some ticks later.
fn cut() -> Scenario {
    let unit = |slope, pieces| TestUnitSpec {
        slope,
        stepped: true,
        pieces,
        ..BARE
    };
    from(UniverseTime::EPOCH, 1_000)
        .with_schedule(drift_jitter_and_trip())
        // It alone passes the threshold: the others fall.
        .server(1, TestCommand::SpawnUnit(unit(2, 0)))
        .server(1, TestCommand::SpawnUnit(unit(-1, 1)))
        .after(1, 100 * SECOND + 300_000_000, TestEvent::DropRate(rate(10)))
        .rate(20, 1_000)
        .rate(100, 1_000)
}

/// The clock window's end, 3.2 s into a tick of 15.625 s, and a rate refused once it is reached.
fn window_end() -> Scenario {
    let before = Span::new(5_003, 200_000_000).expect("200,000,000 ns is below a second");
    let now = ClockWindow::END
        .checked_sub(before)
        .expect("an hour and a half before the window's end is inside it");
    let unit = TestUnitSpec {
        stepped: true,
        pieces: 1,
        beat: NonZeroU64::new(13 * SECOND + 7),
        ..BARE
    };
    from(now, 1_000)
        .with_schedule(drift_and_jitter())
        .server(1, TestCommand::SpawnUnit(unit))
        .rate(400, 1)
}

/// A stepped unit with pieces, spawned by an event between two points: its first step is from the
/// event's time. Nothing but `drift` steps it, so what it comes to can be worked out.
fn mid_tick_spawn() -> Scenario {
    let unit = TestUnitSpec {
        slope: 3,
        stepped: true,
        pieces: 3,
        beat: NonZeroU64::new(900_000_001),
    };
    from(UniverseTime::EPOCH, 1_000)
        .with_schedule(drifting())
        .after(1, 20 * SECOND + 300_000_000, TestEvent::SpawnUnit(unit))
}

/// Units with pieces and beats despawned by a command and in mid-tick, a piece despawned alone, a
/// piece added to an old unit, and a command for a unit already dead.
fn despawn() -> Scenario {
    let unit = |slope, pieces, beat| TestUnitSpec {
        slope,
        stepped: true,
        pieces,
        beat: NonZeroU64::new(beat),
    };
    from(UniverseTime::EPOCH, 1_000)
        .with_schedule(drift_and_jitter())
        // Units 1, 5 and 8, each with the pieces numbered after it.
        .server(1, TestCommand::SpawnUnit(unit(1, 3, 2_300_000_017)))
        .server(1, TestCommand::SpawnUnit(unit(2, 2, 3_100_000_019)))
        .server(1, TestCommand::SpawnUnit(unit(3, 1, 4_700_000_023)))
        // 66.2 s is in tick 5, and 6,250.3 s in tick 401: both wait in the queue till then.
        .after(1, 66 * SECOND + 200_000_000, TestEvent::Despawn(id(5)))
        .after(1, 6_250 * SECOND + 300_000_000, TestEvent::Despawn(id(9)))
        .server(10, TestCommand::Despawn(id(1)))
        .server(20, TestCommand::AddPiece { unit: id(8) })
        .server(40, TestCommand::Despawn(id(1)))
}

/// The short forms the scenarios are written in.
impl Scenario {
    /// The scenario with a test command of the server's at `tick`.
    fn server(self, tick: u64, command: TestCommand) -> Self {
        self.command(Tick::new(tick), Origin::Server, Command::Test(command))
    }

    /// The scenario with `event`, no one's, `after_ns` nanoseconds after the start of `tick`.
    fn after(self, tick: u64, after_ns: u64, event: TestEvent) -> Self {
        let schedule = TestCommand::Schedule {
            after_ns,
            owner: None,
            event,
        };
        self.server(tick, schedule)
    }

    /// The scenario with the rate set to `to` by the server at `tick`.
    fn rate(self, tick: u64, to: u32) -> Self {
        self.command(Tick::new(tick), Origin::Server, set_rate(to))
    }
}

/// A scenario from `now` at `at` game seconds a real second, in a session of seed 7.
fn from(now: UniverseTime, at: u32) -> Scenario {
    Scenario::new(GameStart {
        session_seed: Seed::new(7),
        now,
        rate: rate(at),
    })
}

fn set_rate(to: u32) -> Command {
    Command::SetRate { to: rate(to) }
}

fn rate(rate: u32) -> TimeRate {
    TimeRate::new(rate).expect("a scenario's rates are 0 and powers of ten to 100,000")
}

fn time(seconds: i64, nanos: u32) -> UniverseTime {
    UniverseTime::new(seconds, nanos).expect("a scenario's nanoseconds are below a second")
}

fn id(raw: u64) -> EntityId {
    EntityId::new(raw).expect("a scenario's IDs count from 1")
}
