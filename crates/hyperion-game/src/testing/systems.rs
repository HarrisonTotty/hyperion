//! The test systems: a change over time, a draw and a threshold, each over the groups it touches
//! (plan G03, Design note 18).

use hyperion_ecs::{Opt, join2, join3};

use crate::fixtures::{TestColumns, TestSlope};
use crate::game::TickContext;
use crate::lattice::{Lattice, LatticeLevel};
use crate::schedule::{Phase, Schedule};
use crate::tags::PLAY_SELFTEST;
use crate::tick::TimeRate;
use crate::world::Core;

/// The level above which [`trip`] drops the rate.
pub const TRIP_LEVEL: f64 = 1_000.0;

/// Why a level's slope is `expect`ed: a join would pass over a row without one in silence (Design
/// note 18).
const HAS_A_SLOPE: &str = "a unit's Init and a piece's give each a slope, which nothing takes away";

/// Advances each stepped level by its slope over the time since it was last held, seconds.
///
/// # Panics
///
/// Never: both times are in the clock window, and every unit and piece has a slope.
pub fn drift(test: &mut TestColumns, core: &Core, cx: &mut TickContext<'_>) {
    for (_, mut level, slope, held) in join3(test.level.write(), Opt(&test.slope), &core.held_at) {
        let slope = slope.expect(HAS_A_SLOPE);
        let since = cx
            .now()
            .checked_since(held.0)
            .expect("two times in the clock window are far less than 2⁶³ s apart");
        level.0 += f64::from(slope.0) * since.as_seconds_f64();
    }
}

/// Adds to each stepped level a draw in `[0, 1)`, keyed by its entity and the point.
pub fn jitter(test: &mut TestColumns, core: &Core, cx: &mut TickContext<'_>) {
    let point = Lattice::index_at_or_before(LatticeLevel::G, cx.now());
    let moment = Lattice::moment(point);
    for (id, mut level, _) in join2(test.level.write(), &core.held_at) {
        level.0 += cx.stream(PLAY_SELFTEST, Some(id), moment).uniform();
    }
}

/// Drops the rate to 1× where a level is above [`TRIP_LEVEL`], and sets that row's slope to 0, so it
/// trips once.
///
/// # Panics
///
/// Never: 1 is a rate, and every unit and piece has a slope.
pub fn trip(test: &mut TestColumns, cx: &mut TickContext<'_>) {
    for (_, level, slope) in join2(&test.level, Opt(test.slope.write())) {
        let mut slope = slope.expect(HAS_A_SLOPE);
        if level.0 > TRIP_LEVEL && slope.0 != 0 {
            *slope = TestSlope(0);
            cx.drop_rate(TimeRate::new(1).expect("1 is a power of ten"));
        }
    }
}

/// `drift` alone, scheduled: what a level comes to is its slope over the time it was stepped.
#[must_use]
pub fn drifting() -> Schedule {
    Schedule::default().with_system(Phase::Systems, |w, cx| drift(&mut w.test, &w.core, cx))
}

/// `drift`, then `jitter`, scheduled: levels move, and nothing drops the rate.
#[must_use]
pub fn drift_and_jitter() -> Schedule {
    drifting().with_system(Phase::Systems, |w, cx| jitter(&mut w.test, &w.core, cx))
}

/// The three, scheduled: `drift`, then `jitter`, then `trip` among the thresholds.
#[must_use]
pub fn drift_jitter_and_trip() -> Schedule {
    drift_and_jitter().with_system(Phase::Thresholds, |w, cx| trip(&mut w.test, cx))
}

#[cfg(test)]
mod tests {
    use hyperion_base::Seed;
    use hyperion_base::rng::{SessionKey, Stream};
    use hyperion_sim::time::UniverseTime;

    use super::*;
    use crate::fixtures::{TestCommand, TestLevel, TestUnitSpec};
    use crate::{Command, Game, GameStart, Origin, Stamper};

    const SEED: Seed = Seed::new(7);

    fn time(seconds: i64, nanos: u32) -> UniverseTime {
        UniverseTime::new(seconds, nanos).unwrap()
    }

    /// A game from `now` to `end`, at `rate`, with a unit of `slope` and a piece spawned at `now`,
    /// both stepped.
    fn play(now: UniverseTime, end: UniverseTime, rate: u32, slope: i32, by: Schedule) -> Game {
        let start = GameStart {
            session_seed: SEED,
            now,
            rate: TimeRate::new(rate).unwrap(),
        };
        let mut game = Game::new(start).unwrap().with_schedule(by);
        let spawn = Command::Test(TestCommand::SpawnUnit(TestUnitSpec {
            slope,
            stepped: true,
            pieces: 1,
            beat: None,
        }));
        let next = game.tick().next();
        game.begin_tick(vec![Stamper::new().stamp(next, Origin::Server, spawn)]);
        game.finish_tick();
        while game.now() < end {
            game.begin_tick(Vec::new());
            game.finish_tick();
        }
        assert_eq!(game.now(), end);
        game
    }

    fn levels(game: &Game) -> &[TestLevel] {
        game.world().test.level.values()
    }

    /// Asserts that the unit's level and the piece's are both `expected`, bit for bit.
    fn assert_levels(game: &Game, expected: f64) {
        let found = levels(game);
        let same = |level: &TestLevel| level.0.total_cmp(&expected).is_eq();
        assert!(found.len() == 2 && found.iter().all(same), "{found:?}");
    }

    #[test]
    fn jitter_draws_by_entity_and_point() {
        let by = Schedule::default()
            .with_system(Phase::Systems, |w, cx| jitter(&mut w.test, &w.core, cx));
        // The points −1 s and 0 s: the lattice's indices −1 and 0.
        let game = play(time(-2, 500_000_000), time(0, 0), 1, 0, by);
        for (level, entity) in levels(&game).iter().zip(1..) {
            let draw = |moment| {
                let key = SessionKey::new(entity, moment);
                Stream::open_session(SEED, PLAY_SELFTEST, key).uniform()
            };
            let sum = 0.0 + draw(u64::MAX) + draw(0);
            assert!(level.0.total_cmp(&sum).is_eq(), "{level:?}, not {sum}");
        }
        let [unit, piece] = levels(&game) else {
            panic!("a unit and a piece: {:?}", levels(&game));
        };
        assert!(unit.0.total_cmp(&piece.0).is_ne(), "each has its own draws");
    }

    #[test]
    fn stepped_levels_do_not_depend_on_the_rate() {
        let (now, end) = (time(3, 100_000_000), time(34, 350_000_000));
        let play = |rate| play(now, end, rate, 3, drift_jitter_and_trip());
        let (slow, fast) = (play(1), play(1_000));
        assert_eq!((slow.tick().get(), fast.tick().get()), (2_000, 2));
        assert!(
            slow.world()
                .column_hashes()
                .eq(fast.world().column_hashes()),
            "{:?}, {:?}",
            levels(&slow),
            levels(&fast)
        );
        // The slope over the time from the spawn to the last point, and 31 draws in [0, 1).
        let drifted = 3.0 * (34.0 - 3.1);
        let level = levels(&slow)[0].0;
        assert!((drifted..drifted + 31.0).contains(&level), "{level}");
    }

    #[test]
    fn trip_drops_to_1x_above_its_level_once() {
        let by = drifting_and_tripping;
        // At 500 a second the level is 1,000 at 2 s, which is not above it, and 1,500 at 3 s.
        let game = play(time(0, 0), time(3, 0), 1_000, 500, by());
        assert_eq!(game.rate().get(), 1);
        assert_levels(&game, 1_500.0);
        assert_eq!(game.world().test.slope.values(), [TestSlope(0); 2]);
        // A second later nothing has moved, and at 1× there is nothing to drop.
        let later = play(time(0, 0), time(4, 0), 1, 500, by());
        assert_levels(&later, 1_500.0);
        assert_eq!((later.rate().get(), later.tick().get()), (1, 256));
    }

    fn drifting_and_tripping() -> Schedule {
        drifting().with_system(Phase::Thresholds, |w, cx| trip(&mut w.test, cx))
    }
}
