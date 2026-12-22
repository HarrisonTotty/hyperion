//! The records of a session's ticks, and the log a caller keeps of them (plan G03, Design notes 2
//! and 10).
//!
//! The game keeps no log: it hands out each tick's [`TickRecord`], and whoever runs it keeps what it
//! needs, a whole [`CommandLog`] or the last records alone. A record holds all a replay compares:
//! the tick's commands with their outcomes, its span, how it was cut, and the state's hash every
//! [`HASH_INTERVAL`] ticks.

use hyperion_ecs::StateHash;
use hyperion_sim::time::UniverseTime;

use crate::command::{CommandOutcome, Stamped};
use crate::tick::{Tick, TickSpan, TimeRate, time_words};

/// The ticks between two hashes of the state: 64, one second of real time at 64 Hz.
///
/// It is fine enough to place a divergence, and pays for a walk of the whole state once in 64 ticks
/// (Design note 10).
pub const HASH_INTERVAL: u64 = 64;

/// A command and what became of it.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub struct Applied {
    /// The command, as it was stamped.
    pub command: Stamped,
    /// Whether it took effect, or why not.
    pub outcome: CommandOutcome,
}

hyperion_ecs::canonical! { Applied { command, outcome } }

/// What ended a tick, where its rate's span alone did not.
///
/// The tick is most often shorter than that span, but need not be: a drop at the span's very last
/// instant is a cut too, since the next tick runs at another rate.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Cut {
    /// The rate dropped at an event or a threshold: the tick ended at that instant.
    RateDrop,
    /// The rate's span went past the end of the clock's window: the tick stopped there and paused
    /// the clock. A span that ends exactly there is whole, and it is the next tick that is cut.
    WindowEnd,
}

hyperion_ecs::canonical! {
    enum Cut {
        RateDrop = 0,
        WindowEnd = 1,
    }
}

/// What one tick did: output, so two runs and a replay compare it whole.
///
/// The tick covers the game time `(start, start + dt]`, and at `start` itself the events its own
/// commands scheduled there, so a paused tick may run some.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub struct TickRecord {
    /// The tick.
    pub tick: Tick,
    /// The time it started at, where the last tick ended.
    pub start: UniverseTime,
    /// The game time it spanned, its cut counted.
    pub dt: TickSpan,
    /// The rate it left, which the next tick runs at unless a command sets another.
    pub rate: TimeRate,
    /// Why it was cut, if it was.
    pub cut: Option<Cut>,
    /// Its commands with their outcomes, in `seq` order.
    pub applied: Vec<Applied>,
    /// The events it ran.
    pub events: u64,
    /// The state's hash at its end, at every [`HASH_INTERVAL`]th tick.
    pub hash: Option<StateHash>,
}

hyperion_ecs::canonical! {
    TickRecord { tick, start => time_words(*start), dt, rate, cut, applied, events, hash }
}

/// A session's records in tick order: with its start, all a replay needs, kept by whoever runs the
/// game.
#[derive(Clone, Debug, Default, PartialEq, Eq, Hash)]
pub struct CommandLog {
    records: Vec<TickRecord>,
}

hyperion_ecs::canonical! { CommandLog { records } }

impl CommandLog {
    /// An empty log.
    #[must_use]
    pub const fn new() -> Self {
        CommandLog {
            records: Vec::new(),
        }
    }

    /// Adds the next tick's record.
    ///
    /// A log may start at any tick, as one kept from a restored game does.
    ///
    /// # Panics
    ///
    /// If `record` is not of the tick after the last one's: a log with a gap replays another game.
    pub fn push(&mut self, record: TickRecord) {
        if let Some(last) = self.records.last() {
            assert_eq!(
                record.tick,
                last.tick.next(),
                "a log takes each tick's record in turn"
            );
        }
        self.records.push(record);
    }

    /// The records, in tick order.
    #[must_use]
    pub fn records(&self) -> &[TickRecord] {
        &self.records
    }

    /// The commands stamped for `tick`, those refused among them, in `seq` order.
    ///
    /// They are what a replay gives that tick again; there are none for a tick the log does not
    /// hold.
    pub fn commands_at(&self, tick: Tick) -> impl Iterator<Item = &Stamped> {
        self.records
            .binary_search_by_key(&tick, |record| record.tick)
            .ok()
            .into_iter()
            .flat_map(|at| &self.records[at].applied)
            .map(|applied| &applied.command)
    }
}

#[cfg(test)]
mod tests {
    use hyperion_ecs::{Canonical, Canonicaliser};

    use super::*;
    use crate::command::{Command, Origin, Rejection, Stamper};

    fn rate(rate: u32) -> TimeRate {
        TimeRate::new(rate).unwrap()
    }

    fn hash(value: &impl Canonical) -> StateHash {
        let mut c = Canonicaliser::new();
        value.canon(&mut c);
        c.finish()
    }

    /// Tick `n`'s record at 1×, with a command for each of `rates`, the last of them refused.
    fn record(n: u64, stamper: &mut Stamper, rates: &[u32]) -> TickRecord {
        let applied = rates.iter().enumerate().map(|(i, &to)| Applied {
            command: stamper.stamp(
                Tick::new(n),
                Origin::Server,
                Command::SetRate { to: rate(to) },
            ),
            outcome: if i + 1 == rates.len() {
                CommandOutcome::Rejected(Rejection::AtWindowEnd)
            } else {
                CommandOutcome::Applied
            },
        });
        TickRecord {
            tick: Tick::new(n),
            start: UniverseTime::EPOCH,
            dt: rate(1).tick_span(),
            rate: rate(1),
            cut: None,
            applied: applied.collect(),
            events: 0,
            hash: None,
        }
    }

    #[test]
    fn commands_at_keeps_seq_order() {
        let mut stamper = Stamper::new();
        let mut log = CommandLog::new();
        for (n, rates) in [(5, &[10, 0, 100][..]), (6, &[]), (7, &[1, 1_000])] {
            log.push(record(n, &mut stamper, rates));
        }
        let seqs = |n| -> Vec<u64> {
            let commands: Vec<_> = log.commands_at(Tick::new(n)).collect();
            assert!(commands.iter().all(|command| command.tick.get() == n));
            commands.iter().map(|command| command.seq.get()).collect()
        };
        assert_eq!(seqs(5), [0, 1, 2], "the refused one among them");
        assert_eq!(seqs(6), [0; 0]);
        assert_eq!(seqs(7), [3, 4]);
        assert_eq!(seqs(4), [0; 0], "a tick before the log's first");
        assert_eq!(seqs(8), [0; 0], "a tick after its last");
        assert_eq!(log.records().len(), 3);
    }

    #[test]
    #[should_panic(expected = "a log takes each tick's record in turn")]
    fn a_log_with_a_gap_panics() {
        let mut log = CommandLog::new();
        for n in [1, 3] {
            log.push(record(n, &mut Stamper::new(), &[]));
        }
    }

    #[test]
    fn a_record_hashes_its_dt_cut_and_outcomes() {
        let record = record(1, &mut Stamper::new(), &[10, 0]);
        let edits: [fn(&mut TickRecord); 9] = [
            |r| r.tick = Tick::new(2),
            |r| r.start = UniverseTime::new(0, 1).unwrap(),
            |r| r.dt = rate(10).tick_span(),
            |r| r.rate = rate(10),
            |r| r.cut = Some(Cut::RateDrop),
            |r| r.cut = Some(Cut::WindowEnd),
            |r| r.applied[1].outcome = CommandOutcome::Rejected(Rejection::NotPermitted),
            |r| r.events = 1,
            |r| r.hash = Some(Canonicaliser::new().finish()),
        ];
        let mut hashes = vec![hash(&record)];
        for edit in edits {
            let mut changed = record.clone();
            edit(&mut changed);
            hashes.push(hash(&changed));
        }
        for (i, one) in hashes.iter().enumerate() {
            assert!(!hashes[..i].contains(one), "edit {i} moves the hash");
        }
        assert_eq!(hash(&record.clone()), hashes[0]);
    }
}
