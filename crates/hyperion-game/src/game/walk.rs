//! The walk over a tick's span: its events and the points of G in it, in the order of game time
//! (plan G03, Design notes 4 to 7).
//!
//! Play happens at instants, never over a tick's span: at each event's exact time, and at each point
//! of the lattice's grid G while something is stepped. Where a tick starts, ends or is cut changes
//! none of them, so the rate changes no result.

use hyperion_sim::time::UniverseTime;

use super::Game;
use crate::event::{EventTime, dispatch};
use crate::lattice::{Lattice, LatticeLevel};
use crate::world::HeldAt;

impl Game {
    /// Plays every instant from the present to `end`, both counted, and gives the number of events
    /// run.
    ///
    /// It leaves the present at `end` or, once the rate has dropped, at the instant that dropped it,
    /// played out.
    ///
    /// An event scheduled for the present, by a command of this tick, is an instant of the walk; a
    /// point of G at the present is not, since the walk before ended on it.
    pub(super) fn walk(&mut self, end: UniverseTime) -> u64 {
        let mut run = 0;
        // Only a drop changes the rate here: commands are done with it before the walk.
        let rate = self.rate;
        while self.rate == rate {
            let point = self.next_point().filter(|point| *point <= end);
            let event = self.events.next_time().map(EventTime::get);
            let event = event.filter(|event| *event <= end);
            let Some(instant) = point.into_iter().chain(event).min() else {
                self.now = end;
                break;
            };
            self.now = instant;
            // Steps come first, so a handler at a point finds the state held there.
            if point == Some(instant) {
                self.step();
            }
            run += self.run_due();
        }
        run
    }

    /// The next point of G after the present, while something is stepped: a [`HeldAt`] has a row
    /// and the schedule a system.
    ///
    /// While nothing is, there is none, and the walk goes from event to event.
    #[must_use]
    fn next_point(&self) -> Option<UniverseTime> {
        let stepped = !self.world.core.held_at.is_empty() && !self.schedule.is_empty();
        stepped.then(|| Lattice::next_after(LatticeLevel::G, self.now))
    }

    /// Steps the world to the point of G at the present: the schedule's two phases, then every
    /// [`HeldAt`] at the point, then a sync.
    fn step(&mut self) {
        let point = self.now;
        let (world, schedule, mut cx) = self.context();
        schedule.run(world, &mut cx);
        for (_, mut held) in world.core.held_at.iter_mut() {
            *held = HeldAt(point);
        }
        self.sync();
    }

    /// Runs each event due by the present, in the order of its time and sequence number, with a
    /// sync after each, those a handler schedules for the present among them; gives their number.
    fn run_due(&mut self) -> u64 {
        let mut run = 0;
        while let Some(due) = self.events.pop_due(EventTime::new(self.now)) {
            let (world, _, mut cx) = self.context();
            dispatch(world, &mut cx, due);
            self.sync();
            run += 1;
        }
        run
    }
}

#[cfg(test)]
mod tests {
    use std::num::NonZeroU64;

    use hyperion_base::Seed;
    use hyperion_ecs::{Canonical, Canonicaliser, EntityId, Id, join2};

    use super::*;
    use crate::fixtures::{
        TestBeats, TestCommand, TestEvent, TestUnit, TestUnitSpec, spawn_test_unit,
    };
    use crate::testing::systems::{TRIP_LEVEL, drift, drift_jitter_and_trip, trip};
    use crate::{
        Command, CommandOutcome, Cut, GameStart, Origin, Phase, Schedule, Stamper, TickContext,
        TickRecord, TimeRate, World,
    };

    const SECOND: u64 = 1_000_000_000;

    /// A unit of slope 1 and nothing more.
    const BARE: TestUnitSpec = TestUnitSpec {
        slope: 1,
        stepped: false,
        pieces: 0,
        beat: None,
    };

    const STEPPED: TestUnitSpec = TestUnitSpec {
        stepped: true,
        ..BARE
    };

    fn rate(rate: u32) -> TimeRate {
        TimeRate::new(rate).unwrap()
    }

    fn time(seconds: i64, nanos: u32) -> UniverseTime {
        UniverseTime::new(seconds, nanos).unwrap()
    }

    fn id(raw: u64) -> EntityId {
        EntityId::new(raw).unwrap()
    }

    /// The handle a unit numbered `raw` has or will have, taken from another world.
    fn unit(raw: u64) -> Id<TestUnit> {
        let mut other = Session::new(1, Schedule::default());
        other.tick((0..raw).map(|_| TestCommand::SpawnUnit(BARE)));
        Id::check(id(raw), &other.game.world.entities).unwrap()
    }

    fn after(after_ns: u64, event: TestEvent) -> TestCommand {
        TestCommand::Schedule {
            after_ns,
            owner: None,
            event,
        }
    }

    fn owned(after_ns: u64, owner: u64, event: TestEvent) -> TestCommand {
        TestCommand::Schedule {
            after_ns,
            owner: Some(id(owner)),
            event,
        }
    }

    /// The event that spawns a unit of slope `label`, held at the time it runs if it is stepped.
    fn labelled(label: i32) -> TestEvent {
        TestEvent::SpawnUnit(TestUnitSpec {
            slope: label,
            ..STEPPED
        })
    }

    fn drifting() -> Schedule {
        Schedule::default().with_system(Phase::Systems, |w, cx| drift(&mut w.test, &w.core, cx))
    }

    /// A schedule whose one system adds 1 to every level at each point visited, that of a unit
    /// never stepped among them.
    fn counting() -> Schedule {
        Schedule::default().with_system(Phase::Systems, |w, _| {
            for (_, mut level) in w.test.level.iter_mut() {
                level.0 += 1.0;
            }
        })
    }

    /// A game from the epoch and its commands' counter.
    struct Session {
        game: Game,
        stamper: Stamper,
    }

    impl Session {
        fn new(at: u32, schedule: Schedule) -> Self {
            let start = GameStart {
                session_seed: Seed::new(7),
                now: UniverseTime::EPOCH,
                rate: rate(at),
            };
            Session {
                game: Game::new(start).unwrap().with_schedule(schedule),
                stamper: Stamper::new(),
            }
        }

        /// Plays one tick on the server's commands, all of which apply, checking the world at each
        /// of its two ends.
        fn play(&mut self, commands: Vec<Command>) -> TickRecord {
            let next = self.game.tick().next();
            let commands = commands
                .into_iter()
                .map(|command| self.stamper.stamp(next, Origin::Server, command))
                .collect();
            for applied in self.game.begin_tick(commands) {
                assert_eq!(applied.outcome, CommandOutcome::Applied, "{applied:?}");
            }
            self.game.world.check().unwrap();
            let record = self.game.finish_tick();
            self.game.world.check().unwrap();
            assert_eq!(
                record.start.checked_add(record.dt.span()),
                Some(self.game.now),
                "a record's span ends at the present"
            );
            record
        }

        fn tick(&mut self, commands: impl IntoIterator<Item = TestCommand>) -> TickRecord {
            self.play(commands.into_iter().map(Command::Test).collect())
        }

        /// Plays ticks without commands until the present is `t`, which a tick must end at.
        fn until(&mut self, t: UniverseTime) {
            while self.game.now < t {
                self.tick([]);
            }
            assert_eq!(self.game.now, t);
        }

        /// Each unit's label with the time it is held at, in ID order, the order they were spawned.
        fn held(&self) -> Vec<(i32, UniverseTime)> {
            let World { core, test, .. } = &self.game.world;
            join2(&test.slope, &core.held_at)
                .map(|(_, slope, held)| (slope.0, held.0))
                .collect()
        }

        fn levels(&self) -> Vec<f64> {
            let levels = self.game.world.test.level.values();
            levels.iter().map(|level| level.0).collect()
        }

        fn beats(&self, raw: u64) -> TestBeats {
            *self.game.world.test.beats.get(id(raw)).unwrap()
        }
    }

    /// Asserts that floats are the same bits, by their total order.
    fn assert_same(found: &[f64], expected: &[f64]) {
        let same = found.len() == expected.len()
            && found
                .iter()
                .zip(expected)
                .all(|(a, b)| a.total_cmp(b).is_eq());
        assert!(same, "{found:?}, not {expected:?}");
    }

    #[test]
    fn events_run_in_time_and_seq_order_at_their_exact_times() {
        // With no system nothing is stepped, so each unit stays held at the instant that made it.
        let mut session = Session::new(1_000, Schedule::default());
        let record = session.tick([
            after(3 * SECOND + 1, labelled(1)),
            after(1, labelled(2)),
            after(3 * SECOND + 1, labelled(3)),
            after(15 * SECOND + 625_000_000, labelled(4)), // the tick's last instant
            after(15 * SECOND + 625_000_001, labelled(5)), // the next tick's first nanosecond
            after(0, labelled(6)),                         // the tick's start
        ]);
        assert_eq!((record.events, record.cut), (5, None));
        let end = time(15, 625_000_000);
        let mut expected = vec![
            (6, UniverseTime::EPOCH),
            (2, time(0, 1)),
            (1, time(3, 1)),
            (3, time(3, 1)),
            (4, end),
        ];
        assert_eq!(session.held(), expected);
        assert_eq!(session.tick([]).events, 1);
        expected.push((5, time(15, 625_000_001)));
        assert_eq!(session.held(), expected);
    }

    #[test]
    fn a_paused_tick_runs_only_what_is_due_at_the_present() {
        let mut session = Session::new(0, drifting());
        let record = session.tick([
            TestCommand::SpawnUnit(STEPPED),
            after(0, labelled(2)),
            after(1, labelled(3)),
        ]);
        assert_eq!((record.events, record.dt.nanos()), (1, 0));
        assert_eq!(
            session.held(),
            [(1, UniverseTime::EPOCH), (2, UniverseTime::EPOCH)]
        );
        assert_eq!(session.tick([]).events, 0);
    }

    #[test]
    fn a_point_s_steps_run_before_its_events() {
        // The system copies the count it finds, so a beat at a point shows on the next point alone.
        let watch = Schedule::default().with_system(Phase::Systems, |w, _| {
            for (_, mut level, beats) in join2(w.test.level.write(), &w.test.beats) {
                level.0 = f64::from(u32::try_from(beats.count).unwrap());
            }
        });
        let mut session = Session::new(1, watch);
        session.tick([TestCommand::SpawnUnit(TestUnitSpec {
            beat: NonZeroU64::new(SECOND),
            ..STEPPED
        })]);
        for point in 1..=3_u32 {
            session.until(time(point.into(), 0));
            assert_eq!(session.beats(1).count, u64::from(point));
            assert_same(&session.levels(), &[f64::from(point - 1)]);
        }
    }

    #[test]
    fn points_are_visited_only_while_something_is_stepped() {
        let mut session = Session::new(1_000, counting());
        session.tick([TestCommand::SpawnUnit(BARE)]);
        assert_same(&session.levels(), &[0.0]);
        // Stepped from 20.625 s to 40.625 s: at the points 21 to 40, over two ticks.
        session.tick([
            after(5 * SECOND, TestEvent::SpawnUnit(STEPPED)),
            after(25 * SECOND, TestEvent::Despawn(id(2))),
        ]);
        assert_same(&session.levels(), &[11.0, 11.0]);
        assert_eq!(session.held(), [(1, time(31, 0))], "held at the last point");
        session.tick([]);
        session.tick([]);
        assert_same(&session.levels(), &[20.0]);
        // One stepped, but no system to step it: no point is visited, and it is never held anew.
        let mut idle = Session::new(1_000, Schedule::default());
        idle.tick([TestCommand::SpawnUnit(STEPPED)]);
        assert_eq!(idle.held(), [(1, UniverseTime::EPOCH)]);
    }

    #[test]
    fn a_spawn_in_a_handler_is_seen_by_the_next_event_at_its_instant() {
        let mut session = Session::new(1_000, Schedule::default());
        let first = unit(1);
        let far = NonZeroU64::new(1_000 * SECOND).unwrap();
        let spawn = TestEvent::SpawnUnit(TestUnitSpec {
            beat: Some(far),
            ..BARE
        });
        let beat = TestEvent::Beat {
            unit: first,
            every: far,
        };
        // The first beat finds no unit yet; the second finds the one spawned just before it.
        let record = session.tick([
            after(2 * SECOND, beat.clone()),
            after(2 * SECOND, spawn),
            after(2 * SECOND, beat),
        ]);
        assert_eq!(record.events, 3);
        assert_eq!(
            session.beats(1),
            TestBeats {
                count: 1,
                last: time(2, 0),
            }
        );
        let owners: Vec<_> = session.game.events().iter().map(|event| event.1).collect();
        assert_eq!(
            owners,
            [Some(id(1)); 2],
            "its own and the counted one's next"
        );
    }

    #[test]
    fn an_event_scheduled_at_its_own_instant_runs_in_it_at_1x_and_1000x() {
        // At 4 s the rate drops, if it was higher, and an event schedules a spawn for 4 s. A command
        // at 4 s then spawns another, so the event's is the first by its ID, however time was cut.
        let play = |at| {
            let mut session = Session::new(at, Schedule::default());
            session.tick([
                after(4 * SECOND, TestEvent::DropRate(rate(1))),
                after(4 * SECOND, TestEvent::AtOnce(Box::new(labelled(1)))),
            ]);
            session.until(time(4, 0));
            assert!(session.game.events().is_empty(), "nothing is left at {at}×");
            session.tick([TestCommand::SpawnUnit(TestUnitSpec {
                slope: 2,
                ..STEPPED
            })]);
            session
        };
        let (slow, fast) = (play(1), play(1_000));
        assert_eq!((slow.game.tick().get(), fast.game.tick().get()), (257, 2));
        let expected = [(1, time(4, 0)), (2, time(4, 0))];
        assert_eq!(slow.held(), expected, "at 1×");
        assert_eq!(fast.held(), expected, "at 1,000×");
    }

    /// A session at 1,000× that has just been cut at 3.5 s, at which one unit was spawned after the
    /// drop to 10×, with another to come a nanosecond later.
    fn cut() -> (Session, TickRecord) {
        let mut session = Session::new(1_000, Schedule::default());
        let at = 3 * SECOND + 500_000_000;
        let record = session.tick([
            after(SECOND, TestEvent::DropRate(rate(1_000))), // no lower: no drop
            after(at, TestEvent::DropRate(rate(10))),
            after(at, TestEvent::DropRate(rate(100))), // no lower than the last
            after(at, labelled(1)),
            after(at + 1, labelled(2)),
        ]);
        (session, record)
    }

    #[test]
    fn a_drop_ends_the_tick_after_its_instant() {
        let (session, record) = cut();
        assert_eq!(record.dt.nanos(), 3_500_000_000);
        assert_eq!((record.cut, record.rate), (Some(Cut::RateDrop), rate(10)));
        assert_eq!(record.events, 4, "what else was due at the instant ran");
        assert_eq!(session.held(), [(1, time(3, 500_000_000))]);
        assert_eq!(session.game.now(), time(3, 500_000_000));
    }

    #[test]
    fn the_next_tick_starts_at_the_cut_at_the_new_rate() {
        let (mut session, _) = cut();
        let record = session.tick([]);
        assert_eq!(record.start, time(3, 500_000_000));
        assert_eq!((record.dt, record.cut), (rate(10).tick_span(), None));
        assert_eq!(record.events, 1);
        assert_eq!(session.held()[1], (2, time(3, 500_000_001)));
    }

    #[test]
    fn a_command_after_a_cut_applies_at_the_cut() {
        let (mut session, _) = cut();
        let record = session.play(vec![
            Command::SetRate { to: rate(1_000) },
            Command::Test(TestCommand::SpawnUnit(TestUnitSpec {
                slope: 3,
                ..STEPPED
            })),
        ]);
        let instant = time(3, 500_000_000);
        assert_eq!(record.start, instant);
        assert_eq!(record.dt, rate(1_000).tick_span(), "a raise is this tick's");
        // Unit 2 was the command's, before the event a nanosecond after the cut made unit 3.
        assert_eq!(
            session.held(),
            [(1, instant), (3, instant), (2, time(3, 500_000_001))]
        );
    }

    #[test]
    fn a_threshold_s_drop_ends_the_tick_at_its_point() {
        let schedule = drifting().with_system(Phase::Thresholds, |w, cx| trip(&mut w.test, cx));
        let mut session = Session::new(1_000, schedule);
        let record = session.tick([
            TestCommand::SpawnUnit(TestUnitSpec {
                slope: 300,
                ..STEPPED
            }),
            after(4 * SECOND, labelled(7)),
        ]);
        // 300 a second is above 1,000 at the fourth point.
        assert_eq!(record.dt.nanos(), 4 * SECOND);
        assert_eq!((record.cut, record.rate), (Some(Cut::RateDrop), rate(1)));
        assert_eq!(record.events, 1, "the instant is played out");
        assert_same(&session.levels(), &[1_200.0, 0.0]);
        assert_eq!(session.held(), [(0, time(4, 0)), (7, time(4, 0))]);
        assert_eq!(session.tick([]).cut, None, "it trips once");
    }

    #[test]
    fn the_window_s_end_outranks_a_drop_at_it() {
        use hyperion_sim::time::{ClockWindow, Span};
        let mut session = Session::new(1_000, Schedule::default());
        session.game.now = ClockWindow::END.checked_sub(Span::from_seconds(5)).unwrap();
        let record = session.tick([
            after(5 * SECOND, TestEvent::DropRate(rate(10))),
            after(5 * SECOND, labelled(1)),
            after(5 * SECOND + 1, labelled(2)),
        ]);
        assert_eq!(
            (record.cut, record.rate),
            (Some(Cut::WindowEnd), TimeRate::PAUSED),
            "the window's end is a drop to 0, the lowest there"
        );
        assert_eq!((record.dt.nanos(), record.events), (5 * SECOND, 2));
        let after_it = session.tick([]);
        assert_eq!((after_it.events, after_it.cut), (0, None));
        assert_eq!(session.held(), [(1, ClockWindow::END)]);
    }

    #[test]
    fn a_drop_before_the_window_s_end_is_a_drop() {
        use hyperion_sim::time::{ClockWindow, Span};
        let mut session = Session::new(1_000, Schedule::default());
        session.game.now = ClockWindow::END.checked_sub(Span::from_seconds(5)).unwrap();
        let record = session.tick([after(4 * SECOND, TestEvent::DropRate(rate(10)))]);
        assert_eq!((record.cut, record.rate), (Some(Cut::RateDrop), rate(10)));
        assert_eq!(record.dt.nanos(), 4 * SECOND);
    }

    #[test]
    fn a_system_s_structural_changes_apply_at_its_point() {
        // The system despawns whatever it steps, and gives each a successor held at the point.
        let replace = Schedule::default().with_system(Phase::Systems, |w, cx| {
            for (id, _) in w.core.held_at.iter() {
                w.commands.despawn(id);
                spawn_test_unit(&mut w.commands, cx, STEPPED);
            }
        });
        let mut session = Session::new(0, replace);
        session.tick([TestCommand::SpawnUnit(STEPPED)]);
        let beat = TestEvent::Beat {
            unit: unit(2),
            every: NonZeroU64::new(SECOND).unwrap(),
        };
        let record = session.play(vec![
            Command::SetRate { to: rate(1_000) },
            Command::Test(owned(SECOND, 1, TestEvent::DropRate(rate(10)))),
            Command::Test(after(SECOND, beat)),
            Command::Test(after(SECOND, TestEvent::Despawn(id(2)))),
        ]);
        assert_eq!(
            (record.events, record.cut),
            (2, None),
            "the first unit's own event went with it, at the same instant"
        );
        assert!(
            session.game.world.entities.is_empty(),
            "the successor was there to despawn, and no point followed"
        );
    }

    #[test]
    fn a_spawn_s_first_step_is_from_its_spawn_time() {
        let mut session = Session::new(1, drifting());
        let spec = TestUnitSpec {
            slope: 4,
            ..STEPPED
        };
        session.tick([after(2 * SECOND + 250_000_000, TestEvent::SpawnUnit(spec))]);
        session.until(time(2, 984_375_000));
        assert_same(&session.levels(), &[0.0]);
        assert_eq!(session.held(), [(4, time(2, 250_000_000))]);
        session.until(time(3, 0));
        assert_same(&session.levels(), &[4.0 * 0.75]);
        session.until(time(4, 0));
        assert_same(&session.levels(), &[4.0 * 0.75 + 4.0]);
        // One spawned by a command steps from its tick's start: here 4 s, a point already past.
        session.tick([TestCommand::SpawnUnit(spec)]);
        session.until(time(5, 0));
        assert_same(&session.levels(), &[11.0, 4.0]);
    }

    #[test]
    fn a_despawn_cancels_the_events_it_owns() {
        let spec = TestUnitSpec {
            beat: NonZeroU64::new(2 * SECOND),
            ..BARE
        };
        // By a command: neither its beat nor the drop it was given is left to run.
        let mut session = Session::new(1, Schedule::default());
        session.tick([TestCommand::SpawnUnit(spec)]);
        session.tick([owned(SECOND, 1, TestEvent::DropRate(rate(0)))]);
        assert_eq!(session.game.events().len(), 2);
        session.tick([TestCommand::Despawn(id(1))]);
        assert!(session.game.events().is_empty());

        // In the middle of a tick, at the very instant of its first beat, which was scheduled after.
        let mut session = Session::new(1_000, Schedule::default());
        let record = session.tick([
            after(2 * SECOND, TestEvent::Despawn(id(1))),
            TestCommand::SpawnUnit(spec),
        ]);
        assert_eq!(record.events, 1, "the despawn alone");
        assert!(session.game.world.entities.is_empty());
        assert!(session.game.events().is_empty());
    }

    #[test]
    fn a_cascade_cancels_every_despawned_entity_s_events() {
        let mut session = Session::new(1, Schedule::default());
        let units = TestCommand::SpawnUnit(TestUnitSpec { pieces: 2, ..BARE });
        session.tick([units, TestCommand::SpawnUnit(BARE)]);
        let event = || TestEvent::DropRate(TimeRate::PAUSED);
        session.tick([1, 2, 3, 3, 4].map(|owner| owned(SECOND, owner, event())));
        session.tick([after(SECOND, event())]);
        assert_eq!(session.game.events().len(), 6);
        session.tick([TestCommand::Despawn(id(1))]);
        let owners: Vec<_> = session.game.events().iter().map(|event| event.1).collect();
        assert_eq!(owners, [Some(id(4)), None], "the other unit's and no one's");
    }

    #[test]
    fn a_drop_at_the_span_s_last_instant_is_a_cut_of_the_whole_span() {
        let mut session = Session::new(1_000, Schedule::default());
        let last = 15 * SECOND + 625_000_000;
        let record = session.tick([after(last, TestEvent::DropRate(rate(10)))]);
        assert_eq!(record.dt, rate(1_000).tick_span());
        assert_eq!((record.cut, record.rate), (Some(Cut::RateDrop), rate(10)));
    }

    #[test]
    fn a_point_at_a_tick_s_start_is_not_stepped_again() {
        let mut session = Session::new(1, counting());
        session.tick([TestCommand::SpawnUnit(STEPPED)]);
        session.until(time(1, 0));
        assert_same(&session.levels(), &[1.0]);
        // The next tick starts at the point, and an event there makes it an instant of its walk.
        let record = session.tick([after(0, TestEvent::DropRate(rate(1)))]);
        assert_eq!((record.start, record.events), (time(1, 0), 1));
        assert_same(&session.levels(), &[1.0]);
    }

    #[test]
    fn held_times_move_to_the_point_after_the_thresholds() {
        // Each phase adds the time since the state was held: a second in the one as in the other.
        let since = |w: &mut World, cx: &mut TickContext<'_>| {
            for (_, mut level, held) in join2(w.test.level.write(), &w.core.held_at) {
                level.0 += cx.now().checked_since(held.0).unwrap().as_seconds_f64();
            }
        };
        let both = Schedule::default()
            .with_system(Phase::Systems, since)
            .with_system(Phase::Thresholds, since);
        let mut session = Session::new(1, both);
        session.tick([TestCommand::SpawnUnit(STEPPED)]);
        session.until(time(3, 0));
        assert_same(&session.levels(), &[6.0]);
    }

    #[test]
    fn cuts_between_points_change_no_result() {
        let end = 40 * SECOND + 300_000_000;
        // The same events at every rate: each drop cuts what is faster, and leaves what is not.
        let drops = [
            (2_400_000_000, 100),
            (7_900_000_001, 10),
            (20_350_000_000, 100),
        ];
        // Plays to `end` at `at`, set again by a command after each cut; gives the number of cuts.
        let play = |at: u32| {
            let mut session = Session::new(at, drift_jitter_and_trip());
            let unit = TestCommand::SpawnUnit(TestUnitSpec {
                slope: 40, // 1,000 is passed between the drops and the end
                pieces: 1,
                beat: NonZeroU64::new(2_300_000_017),
                ..STEPPED
            });
            let drops = drops.map(|(at, to)| after(at, TestEvent::DropRate(rate(to))));
            let stop = after(end, TestEvent::DropRate(TimeRate::PAUSED));
            let mut record = session.tick([unit].into_iter().chain(drops).chain([stop]));
            let mut cuts = 0;
            while session.game.rate() != TimeRate::PAUSED {
                cuts += u32::from(record.cut.is_some());
                record = session.play(vec![Command::SetRate { to: rate(at) }]);
            }
            assert_eq!(session.game.now(), time(40, 300_000_000));
            (session, cuts)
        };
        let whole = |session: &Session| {
            let mut c = Canonicaliser::new();
            session.game.world.canon(&mut c);
            session.game.events.canon(&mut c);
            (session.beats(1), c.finish())
        };
        let (slow, none) = play(1);
        assert_eq!(none, 0);
        assert!(slow.levels()[0] > TRIP_LEVEL, "{:?}", slow.levels());
        for (at, expected) in [(100, 2), (1_000, 4), (100_000, 4)] {
            let (fast, cuts) = play(at);
            assert_eq!(cuts, expected, "{at}×");
            assert_same(&fast.levels(), &slow.levels());
            assert_eq!(whole(&fast), whole(&slow), "{at}×");
        }
    }

    #[test]
    fn a_beat_of_a_unit_without_beats_or_of_a_dead_one_does_nothing() {
        let mut session = Session::new(1_000, Schedule::default());
        let every = NonZeroU64::new(SECOND).unwrap();
        let beat = |raw| {
            let unit = unit(raw);
            after(SECOND, TestEvent::Beat { unit, every })
        };
        let spawns = [TestCommand::SpawnUnit(BARE), TestCommand::SpawnUnit(BARE)];
        session.tick(spawns.into_iter().chain([beat(1), beat(2)]));
        assert!(session.game.events().is_empty(), "no beat follows");
        assert!(session.game.world.test.beats.is_empty());
        let record = session.tick([TestCommand::Despawn(id(2)), beat(2)]);
        assert_eq!(record.events, 1, "it ran, and found no unit");
        assert!(session.game.events().is_empty());
    }

    #[test]
    fn a_beat_lands_at_its_exact_time_at_1x_and_1000x() {
        let every = 2_300_000_017;
        let play = |at| {
            let mut session = Session::new(at, drifting());
            session.tick([TestCommand::SpawnUnit(TestUnitSpec {
                pieces: 1,
                beat: NonZeroU64::new(every),
                ..STEPPED
            })]);
            session.until(time(31, 250_000_000));
            session
        };
        let (slow, fast) = (play(1), play(1_000));
        assert_eq!((slow.game.tick().get(), fast.game.tick().get()), (2_000, 2));
        // 13 beats of 2.300000017 s in 31.25 s, the last at 29.900000221 s.
        let expected = TestBeats {
            count: 13,
            last: time(29, 900_000_221),
        };
        assert_eq!((slow.beats(1), fast.beats(1)), (expected, expected));
        let columns =
            |session: &Session| -> Vec<_> { session.game.world.column_hashes().collect() };
        assert_eq!(
            columns(&slow),
            columns(&fast),
            "every column, the levels too"
        );
        let events = |session: &Session| format!("{:?}", session.game.events());
        assert_eq!(events(&slow), events(&fast));
        let (next, _, _) = fast.game.events().iter().next().unwrap();
        assert_eq!(next.at().get(), time(32, 200_000_238));
    }
}
