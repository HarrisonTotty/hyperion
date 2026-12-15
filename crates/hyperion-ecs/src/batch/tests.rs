use std::collections::{BTreeMap, BTreeSet};

use hyperion_testkit::lcg::Lcg;

use super::*;
use crate::column::Column;
use crate::entity::KindId;
use crate::tick::Tick;

const KIND: KindId = KindId::new(1);

fn id(raw: u64) -> EntityId {
    EntityId::new(raw).unwrap()
}

/// A column and its live table, synced as a world would: the table first, then the column.
struct Store {
    entities: Entities,
    column: Column<u64>,
}

impl Store {
    /// Entities `1..=n` live, each with a row of ten times its ID, at tick 1.
    fn new(n: u64) -> Self {
        let ids: Vec<EntityId> = (1..=n).map(id).collect();
        let values = (1..=n).map(|raw| raw * 10).collect();
        let mut store = Store {
            entities: Entities::from_sorted(ids.clone(), vec![KIND; ids.len()], Tick::new(1)),
            column: Column::from_sorted(ids, values, Tick::new(1)),
        };
        store.begin_tick(2);
        store
    }

    fn begin_tick(&mut self, tick: u64) {
        self.entities.rows.begin_tick(Tick::new(tick));
        self.column.begin_tick(Tick::new(tick));
    }

    fn sync(
        &mut self,
        batch: &mut StructuralBatch<u64>,
        spawns: &[u64],
        despawns: &[u64],
    ) -> SyncStats {
        let spawns: Vec<(EntityId, KindId)> = spawns.iter().map(|&raw| (id(raw), KIND)).collect();
        let mut despawned: Vec<EntityId> = despawns.iter().map(|&raw| id(raw)).collect();
        despawned.sort_unstable();
        self.entities.apply(&spawns, &despawned);
        let mut stats = SyncStats::default();
        self.column
            .apply(batch, &despawned, &self.entities, &mut stats, "c");
        assert_eq!(batch.len(), 0, "a sync empties its batch");
        assert_eq!(self.column.check("c", Some(&self.entities)), Ok(()));
        stats
    }

    fn rows(&self) -> Vec<(u64, u64)> {
        self.column.iter().map(|(id, v)| (id.get(), *v)).collect()
    }
}

#[test]
fn spawns_take_the_append_path() {
    let mut store = Store::new(5);
    let mut batch = StructuralBatch::default();
    for raw in [6, 7, 8] {
        batch.insert(id(raw), raw);
    }
    let stats = store.sync(&mut batch, &[6, 7, 8], &[]);
    assert_eq!(stats.inserted, 3);
    assert_eq!(&store.rows()[4..], [(5, 50), (6, 6), (7, 7), (8, 8)]);
    assert_eq!(store.column.tail.capacity(), 0, "no row moved");
    assert_eq!(store.column.stamps[5..], [Tick::new(2); 3]);
}

#[test]
fn the_last_op_on_an_id_wins() {
    let mut store = Store::new(5);
    let mut batch = StructuralBatch::default();
    batch.insert(id(3), 1);
    batch.remove(id(3));
    batch.insert(id(3), 2);
    batch.insert(id(4), 9);
    batch.remove(id(4));
    batch.remove(id(1));
    batch.insert(id(1), 11);
    assert_eq!(batch.len(), 7);
    let stats = store.sync(&mut batch, &[], &[]);
    assert_eq!(store.rows(), [(1, 11), (2, 20), (3, 2), (5, 50)]);
    assert_eq!((stats.inserted, stats.removed, stats.dropped), (2, 1, 0));
}

#[test]
fn ops_on_dead_ids_are_dropped_and_counted() {
    let mut store = Store::new(5);
    let mut batch = StructuralBatch::default();
    batch.insert(id(9), 1);
    batch.remove(id(9));
    batch.insert(id(2), 3);
    batch.insert(id(4), 44);
    let stats = store.sync(&mut batch, &[], &[2]);
    assert_eq!(
        stats.dropped, 3,
        "two on a never-live ID, one on a despawned one"
    );
    assert_eq!(store.rows(), [(1, 10), (3, 30), (4, 44), (5, 50)]);
    assert_eq!(stats.removed, 1, "the despawned row");
}

#[test]
fn a_removal_only_batch_takes_no_scratch() {
    let patterns: [(&[u64], &str); 4] = [
        (&[3, 4, 5, 20, 21, 40], "three runs, drained"),
        (&[3, 4, 10, 20, 30], "four runs, drained"),
        (&[3, 10, 20, 30, 40], "five runs, extracted"),
        (&[2, 4, 6, 8, 10, 12, 14], "seven runs, extracted"),
    ];
    for (pattern, runs) in patterns {
        let mut store = Store::new(100);
        let mut warm = StructuralBatch::default();
        for &raw in pattern {
            warm.remove(id(raw));
        }
        store.sync(&mut warm, &[], &[]);
        store.begin_tick(3);
        let before = store.column.buffer_bytes();
        let mut batch = StructuralBatch::default();
        for &raw in pattern {
            batch.remove(id(raw + 50));
        }
        let stats = store.sync(&mut batch, &[], &[]);
        assert_eq!(
            stats.removed,
            u64::try_from(pattern.len()).unwrap(),
            "{runs}"
        );
        assert_eq!(
            store.column.buffer_bytes(),
            before,
            "{runs}: no buffer grew"
        );
        assert_eq!(store.column.len(), 100 - 2 * pattern.len());
    }
}

#[test]
fn a_merge_moves_only_the_tail_from_the_first_change() {
    let live: Vec<EntityId> = (1..=100).map(|raw| id(2 * raw)).collect();
    let rows: Vec<EntityId> = live.iter().copied().filter(|row| *row != id(180)).collect();
    let values = rows.iter().map(|row| row.get() / 2).collect();
    let mut store = Store {
        entities: Entities::from_sorted(live, vec![KIND; 100], Tick::new(1)),
        column: Column::from_sorted(rows, values, Tick::new(1)),
    };
    store.begin_tick(2);
    let mut batch = StructuralBatch::default();
    batch.insert(id(180), 1_800);
    store.sync(&mut batch, &[], &[]);
    assert_eq!(
        store.column.tail.capacity(),
        10,
        "the ten rows above the insert moved, no more"
    );
    assert_eq!(store.column.tail.len(), 0);
    assert_eq!(store.column.get(id(180)), Some(&1_800));
    assert_eq!(store.column.get(id(178)), Some(&89));
    assert_eq!(store.column.get(id(182)), Some(&91));
    assert_eq!(store.column.len(), 100);
}

#[test]
fn middle_inserts_merge_in_place_from_the_back() {
    let live: Vec<EntityId> = (1..=40).map(id).collect();
    let rows: Vec<EntityId> = (1..=40).filter(|raw| raw % 4 != 0).map(id).collect();
    let values = rows.iter().map(|row| row.get() * 10).collect();
    let mut store = Store {
        entities: Entities::from_sorted(live, vec![KIND; 40], Tick::new(1)),
        column: Column::from_sorted(rows, values, Tick::new(1)),
    };
    store.column.ids.reserve(64);
    store.column.stamps.reserve(64);
    store.begin_tick(2);
    let (ids_at, stamps_at) = (store.column.ids.as_ptr(), store.column.stamps.as_ptr());
    let mut batch = StructuralBatch::default();
    for raw in [36, 8, 4, 20] {
        batch.insert(id(raw), raw);
    }
    store.sync(&mut batch, &[], &[]);
    assert_eq!(store.column.ids.as_ptr(), ids_at, "ids merged in place");
    assert_eq!(
        store.column.stamps.as_ptr(),
        stamps_at,
        "stamps merged in place"
    );
    let expected: Vec<(u64, u64)> = (1..=40)
        .filter(|raw| raw % 4 != 0 || [4, 8, 20, 36].contains(raw))
        .map(|raw| (raw, if raw % 4 == 0 { raw } else { raw * 10 }))
        .collect();
    assert_eq!(store.rows(), expected);
    for (row, stamp) in store.column.ids.iter().zip(&store.column.stamps) {
        let inserted = row.get() % 4 == 0;
        assert_eq!(
            *stamp,
            Tick::new(if inserted { 2 } else { 1 }),
            "row {row:?}"
        );
    }
}

#[test]
fn removals_are_logged_in_order() {
    let mut store = Store::new(20);
    let mut batch = StructuralBatch::default();
    for raw in [17, 3, 9] {
        batch.remove(id(raw));
    }
    store.sync(&mut batch, &[], &[12, 5]);
    let mut batch = StructuralBatch::default();
    batch.remove(id(1));
    store.sync(&mut batch, &[], &[]);
    let log: Vec<u64> = store.column.removed.iter().map(|id| id.get()).collect();
    assert_eq!(
        log,
        [3, 5, 9, 12, 17, 1],
        "each sync's in ID order, syncs in turn"
    );
    store.begin_tick(3);
    assert_eq!(store.column.removed.len(), 0, "begin_tick clears the log");
}

/// The model's step: what a random span queues, with its spawns and despawns.
struct Span {
    batch: StructuralBatch<u64>,
    spawns: Vec<u64>,
    despawns: Vec<u64>,
}

fn random_span(lcg: &mut Lcg, live: &BTreeSet<u64>, next: &mut u64) -> Span {
    let mut span = Span {
        batch: StructuralBatch::default(),
        spawns: Vec::new(),
        despawns: Vec::new(),
    };
    for _ in 0..lcg.next_below(6) {
        span.spawns.push(*next);
        *next += 1;
    }
    let pool: Vec<u64> = live.iter().copied().collect();
    let below = |lcg: &mut Lcg, n: usize| {
        usize::try_from(lcg.next_below(u64::try_from(n).unwrap())).unwrap()
    };
    let pick = |lcg: &mut Lcg| pool[below(lcg, pool.len())];
    if !pool.is_empty() {
        let most = if lcg.next_below(4) == 0 { 12 } else { 3 };
        let despawns = lcg.next_below(most);
        for _ in 0..despawns {
            span.despawns.push(pick(lcg));
        }
    }
    span.despawns.sort_unstable();
    span.despawns.dedup();
    for _ in 0..lcg.next_below(16) {
        let target = match lcg.next_below(5) {
            0 if !span.spawns.is_empty() => span.spawns[below(lcg, span.spawns.len())],
            1 => *next + 7,
            _ if !pool.is_empty() => pick(lcg),
            _ => continue,
        };
        if lcg.next_below(3) == 0 {
            span.batch.remove(id(target));
        } else {
            span.batch.insert(id(target), lcg.next_u64() % 1000);
        }
    }
    span
}

#[test]
fn columns_agree_with_a_btreemap_over_random_batches() {
    for seed in 0..64 {
        let mut lcg = Lcg::new(seed);
        let mut store = Store::new(30);
        let mut live: BTreeSet<u64> = (1..=30).collect();
        let mut model: BTreeMap<u64, u64> = (1..=30).map(|raw| (raw, raw * 10)).collect();
        let mut next = 31;
        for round in 0..24 {
            if round % 3 == 0 {
                store.begin_tick(round + 2);
            }
            let mut span = random_span(&mut lcg, &live, &mut next);
            let mut last: BTreeMap<u64, Option<u64>> = BTreeMap::new();
            last.extend(span.batch.ops.iter().map(|(id, _, op)| match op {
                Op::Insert(v) => (id.get(), Some(*v)),
                Op::Remove | Op::Done => (id.get(), None),
            }));
            for raw in &span.spawns {
                live.insert(*raw);
            }
            for raw in &span.despawns {
                live.remove(raw);
                model.remove(raw);
            }
            for (raw, op) in last {
                if !live.contains(&raw) {
                    continue;
                }
                match op {
                    Some(v) => model.insert(raw, v),
                    None => model.remove(&raw),
                };
            }
            store.sync(&mut span.batch, &span.spawns, &span.despawns);
            let expected: Vec<(u64, u64)> = model.iter().map(|(k, v)| (*k, *v)).collect();
            assert_eq!(store.rows(), expected, "seed {seed}, round {round}");
            let entities: Vec<u64> = store.entities.iter().map(|(id, _)| id.get()).collect();
            assert_eq!(
                entities,
                live.iter().copied().collect::<Vec<_>>(),
                "seed {seed}"
            );
        }
    }
}
