//! The schedule: the systems that step the world at each point of G, in a fixed order (plan G03,
//! Design notes 4 and 18).

use crate::game::TickContext;
use crate::world::World;

/// A system: a function over the world and the instant, with no state of its own.
///
/// It is scheduled as a closure that captures nothing and lends a function the groups it touches,
/// `|w, cx| advance(&mut w.test, &w.core, cx)`, so its signature says what it reads and writes. What
/// it needs between two of its loops lives in its group's `scratch { }` section, cleared at each use.
pub type SystemFn = fn(&mut World, &mut TickContext<'_>);

/// When in a point's step a system runs.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum Phase {
    /// The systems, which advance the stepped state to the point.
    Systems,
    /// The threshold checks, after every system: what they find crossed acts at the point, so a
    /// crossing is found up to one step late, at every rate alike.
    Thresholds,
}

/// The systems a point of G runs: each phase's, in the order they were added.
///
/// There is no other order: nothing is sorted, inferred or run in parallel, since the order is
/// output. It is code and no state, so it is in no hash and no snapshot. The default has no system;
/// play's own is [`Schedule::standard`].
#[derive(Clone, Debug, Default)]
pub struct Schedule {
    systems: Vec<SystemFn>,
    thresholds: Vec<SystemFn>,
}

impl Schedule {
    /// The systems that play runs.
    ///
    /// There are none yet: the first plan with a stepped kind adds its own here.
    #[must_use]
    pub fn standard() -> Self {
        Schedule::default()
    }

    /// The schedule with `system` added, last in its `phase`.
    #[must_use]
    pub fn with_system(mut self, phase: Phase, system: SystemFn) -> Self {
        match phase {
            Phase::Systems => self.systems.push(system),
            Phase::Thresholds => self.thresholds.push(system),
        }
        self
    }

    /// Whether neither phase has a system, so that no point need be visited.
    #[must_use]
    pub(crate) fn is_empty(&self) -> bool {
        self.systems.is_empty() && self.thresholds.is_empty()
    }

    /// Runs one point's step: the systems, then the threshold checks.
    pub(crate) fn run(&self, world: &mut World, cx: &mut TickContext<'_>) {
        for system in self.systems.iter().chain(&self.thresholds) {
            system(world, cx);
        }
    }
}

#[cfg(test)]
mod tests {
    use hyperion_base::Seed;
    use hyperion_sim::time::UniverseTime;

    use super::*;
    use crate::fixtures::{TestCommand, TestUnitSpec};
    use crate::{Command, Game, GameStart, Origin, Stamper, TimeRate};

    /// A system that writes `digit` after the digits written in the level before it.
    macro_rules! writes {
        ($digit:literal) => {
            |w, _| {
                for (_, mut level) in w.test.level.iter_mut() {
                    level.0 = level.0 * 10.0 + $digit;
                }
            }
        };
    }

    #[test]
    fn systems_run_in_the_order_added_then_the_thresholds() {
        let schedule = Schedule::default()
            .with_system(Phase::Thresholds, writes!(3.0))
            .with_system(Phase::Systems, writes!(1.0))
            .with_system(Phase::Thresholds, writes!(4.0))
            .with_system(Phase::Systems, writes!(2.0));
        let start = GameStart {
            session_seed: Seed::new(7),
            now: UniverseTime::EPOCH,
            rate: TimeRate::new(100).unwrap(),
        };
        let mut game = Game::new(start).unwrap().with_schedule(schedule);
        let spawn = Command::Test(TestCommand::SpawnUnit(TestUnitSpec {
            slope: 0,
            stepped: true,
            pieces: 0,
            beat: None,
        }));
        let next = game.tick().next();
        game.begin_tick(vec![Stamper::new().stamp(next, Origin::Server, spawn)]);
        game.finish_tick(); // 1.5625 s: the first point alone
        let level = game.world().test.level.values()[0].0;
        assert!(level.total_cmp(&1_234.0).is_eq(), "{level}");
    }

    #[test]
    fn play_has_no_system_yet() {
        assert!(Schedule::standard().is_empty());
        let one = Schedule::default().with_system(Phase::Thresholds, |_, _| {});
        assert!(!one.is_empty(), "a threshold check alone needs its points");
    }
}
