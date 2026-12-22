use super::*;
use crate::batch::{StructuralBatch, SyncStats};
use crate::entity::KindId;

fn id(raw: u64) -> EntityId {
    EntityId::new(raw).unwrap()
}

fn ids(raws: &[u64]) -> Vec<EntityId> {
    raws.iter().map(|&raw| id(raw)).collect()
}

/// A column of `raws` with values ten times the ID, stamped at tick 3 and now at tick 5.
fn column(raws: &[u64]) -> Column<u64> {
    let mut column = Column::from_sorted(
        ids(raws),
        raws.iter().map(|r| r * 10).collect(),
        Tick::new(3),
    );
    column.now = Tick::new(5);
    column
}

#[test]
fn rows_stay_in_id_order() {
    let column = column(&[2, 5, 9, 40]);
    let rows: Vec<(u64, u64)> = column.iter().map(|(id, v)| (id.get(), *v)).collect();
    assert_eq!(rows, [(2, 20), (5, 50), (9, 90), (40, 400)]);
    assert_eq!(column.ids(), ids(&[2, 5, 9, 40]));
    assert_eq!(column.values(), [20, 50, 90, 400]);
    assert_eq!((column.len(), column.is_empty()), (4, false));
    assert_eq!(Column::<u64>::new().len(), 0);
    assert_eq!(column.check("c", None), Ok(()));
}

#[test]
fn get_searches_and_a_stale_id_finds_nothing() {
    let mut column = column(&[2, 5, 9]);
    assert_eq!(column.get(id(5)), Some(&50));
    assert!(column.contains(id(9)));
    for stale in [1, 3, 10] {
        assert_eq!(column.get(id(stale)), None);
        assert!(!column.contains(id(stale)));
        assert!(column.get_mut(id(stale)).is_none());
    }
}

#[test]
fn deref_mut_stamps_the_row_and_a_read_does_not() {
    let mut column = column(&[2, 5, 9]);
    {
        let row = column.get_mut(id(5)).unwrap();
        assert_eq!(*row, 50, "a read through Mut");
    }
    assert_eq!(column.stamps, [Tick::new(3); 3], "reading stamps nothing");
    *column.get_mut(id(5)).unwrap() += 1;
    assert_eq!(column.get(id(5)), Some(&51));
    assert_eq!(column.stamps, [Tick::new(3), Tick::new(5), Tick::new(3)]);
    assert_eq!(column.summary, Tick::new(5));
    assert_eq!(column.check("c", None), Ok(()));
}

#[test]
fn iter_mut_marks_the_summary() {
    let mut column = column(&[2, 5, 9]);
    assert_eq!(column.summary, Tick::new(3));
    for (row_id, mut value) in column.iter_mut() {
        if row_id == id(9) {
            *value = 0;
        }
    }
    assert_eq!(
        column.summary,
        Tick::new(5),
        "taken to write, the column is marked"
    );
    assert_eq!(column.stamps, [Tick::new(3), Tick::new(3), Tick::new(5)]);
    assert_eq!(column.values(), [20, 50, 0]);
}

#[test]
fn a_tag_column_reserves_no_value_bytes() {
    #[derive(Debug, Clone, Copy)]
    struct Tag;
    let tags: Column<Tag> = Column::from_sorted(ids(&[1, 2, 3]), vec![Tag; 3], Tick::ZERO);
    let reserved = tags.ids.capacity() * 8 + tags.stamps.capacity() * 8;
    assert_eq!(tags.buffer_bytes(), u64::try_from(reserved).unwrap());
    let words: Column<u64> = Column::from_sorted(ids(&[1, 2, 3]), vec![0; 3], Tick::ZERO);
    assert_eq!(words.buffer_bytes(), tags.buffer_bytes() + 24);
}

#[test]
fn check_names_each_broken_invariant() {
    let live = Entities::from_sorted(ids(&[2, 5, 9]), vec![KindId::new(1); 3], Tick::ZERO);
    let error = |column: &Column<u64>, live| column.check("ship.heat", live).unwrap_err();

    let mut lengths = column(&[2, 5, 9]);
    lengths.values.pop();
    assert_eq!(error(&lengths, None).invariant(), Invariant::Lengths);
    assert_eq!(error(&lengths, None).id(), None);

    let mut order = column(&[2, 5, 9]);
    order.ids.swap(1, 2);
    let broken = error(&order, None);
    assert_eq!(
        (broken.invariant(), broken.id()),
        (Invariant::Order, Some(id(5)))
    );
    assert_eq!(broken.column(), "ship.heat");

    let dead = column(&[2, 5, 7]);
    let broken = error(&dead, Some(&live));
    assert_eq!(
        (broken.invariant(), broken.id()),
        (Invariant::Live, Some(id(7)))
    );
    assert_eq!(dead.check("ship.heat", None), Ok(()), "no live set, no I3");

    let mut summary = column(&[2, 5, 9]);
    summary.stamps[2] = Tick::new(4);
    let broken = error(&summary, Some(&live));
    assert_eq!(
        (broken.invariant(), broken.id()),
        (Invariant::Summary, Some(id(9)))
    );
    assert_eq!(
        broken.to_string(),
        "in ship.heat, its summary is below a row's stamp (entity 0000000000000009)"
    );
    assert_eq!(column(&[2, 5, 9]).check("ship.heat", Some(&live)), Ok(()));
}

/// Live entities `1..=5` and a column of them, synced as a world would.
fn synced(column: &mut Column<u64>, batch: &mut StructuralBatch<u64>, despawned: &[u64]) {
    let despawned: Vec<EntityId> = despawned.iter().map(|&raw| id(raw)).collect();
    let mut live =
        Entities::from_sorted(ids(&[1, 2, 3, 4, 5]), vec![KindId::new(1); 5], column.now);
    live.apply(&[], &despawned);
    column.apply(batch, &despawned, &live, &mut SyncStats::default(), "c");
}

#[test]
fn changed_since_yields_rows_stamped_after_its_tick() {
    let mut column = column(&[1, 2, 3, 4, 5]);
    *column.get_mut(id(4)).unwrap() = 7;
    let mut batch = StructuralBatch::default();
    batch.insert(id(2), 22);
    synced(&mut column, &mut batch, &[]);
    let changed = |since| -> Vec<u64> {
        column
            .changed_since(Tick::new(since))
            .map(|(id, _)| id.get())
            .collect()
    };
    assert_eq!(changed(4), [2, 4], "written and inserted at tick 5");
    assert_eq!(changed(2), [1, 2, 3, 4, 5], "an older tick sees every row");
    assert_eq!(changed(5).len(), 0);
    assert_eq!(
        column
            .changed_since(Tick::new(4))
            .map(|(_, v)| *v)
            .collect::<Vec<_>>(),
        [22, 7]
    );
}

#[test]
fn an_untouched_column_answers_in_one_comparison() {
    let mut column = column(&[1, 2, 3]);
    assert!(column.untouched_since(Tick::new(3)));
    assert!(!column.untouched_since(Tick::new(2)));
    // A stamp above the summary (I4 broken on purpose) is not seen: no scan ran.
    column.stamps[1] = Tick::new(9);
    assert_eq!(column.changed_since(Tick::new(3)).count(), 0);
    let _ = column.get_mut(id(1));
    assert!(
        !column.untouched_since(Tick::new(3)),
        "taken to write, it counts as touched"
    );
    assert_eq!(column.changed_since(Tick::new(3)).count(), 1);
}

#[test]
fn removed_since_is_the_last_ticks_removals() {
    let mut column = column(&[1, 2, 3, 4, 5]);
    column.begin_tick(Tick::new(6));
    let mut batch = StructuralBatch::default();
    batch.remove(id(4));
    synced(&mut column, &mut batch, &[2]);
    assert_eq!(column.removed_since(Tick::new(5)), ids(&[2, 4]));
    assert_eq!(column.removed_since(Tick::new(6)).len(), 0);
    assert_eq!(column.removed_since(Tick::new(9)).len(), 0);
    column.begin_tick(Tick::new(7));
    assert_eq!(
        column.removed_since(Tick::new(6)).len(),
        0,
        "begin_tick cleared it"
    );
}

#[test]
#[should_panic(expected = "the removal log holds one tick")]
fn removed_since_panics_for_an_older_tick() {
    let column = column(&[1, 2]);
    let _ = column.removed_since(Tick::new(3));
}

#[test]
fn set_writes_always_and_stamps_only_a_change() {
    let mut column = column(&[1, 2]);
    assert!(!column.get_mut(id(1)).unwrap().set(10));
    assert_eq!(
        column.stamps[0],
        Tick::new(3),
        "an equal value is not stamped"
    );
    assert!(column.get_mut(id(1)).unwrap().set(11));
    assert_eq!(column.stamps[0], Tick::new(5));
    let mut floats: Column<f64> = Column::from_sorted(ids(&[1]), vec![0.0], Tick::new(3));
    floats.now = Tick::new(5);
    assert!(!floats.get_mut(id(1)).unwrap().set(-0.0), "−0.0 == +0.0");
    assert!(
        floats.get(id(1)).unwrap().is_sign_negative(),
        "but its bits were written"
    );
    assert_eq!(floats.stamps[0], Tick::new(3));
}

#[test]
fn a_row_removed_and_inserted_in_one_tick_is_in_both() {
    let mut column = column(&[1, 2, 3, 4, 5]);
    column.begin_tick(Tick::new(6));
    let mut batch = StructuralBatch::default();
    batch.remove(id(3));
    synced(&mut column, &mut batch, &[]);
    batch.insert(id(3), 33);
    synced(&mut column, &mut batch, &[]);
    assert_eq!(column.removed_since(Tick::new(5)), ids(&[3]));
    let changed: Vec<(u64, u64)> = column
        .changed_since(Tick::new(5))
        .map(|(id, v)| (id.get(), *v))
        .collect();
    assert_eq!(changed, [(3, 33)]);
}

#[cfg(feature = "serde")]
#[test]
fn a_column_snapshot_refuses_an_unknown_field() {
    let json = r#"{"ids":["0000000000000001"],"values":[7],"extra":0}"#;
    let error = serde_json::from_str::<ColumnSnapshot<u64>>(json).unwrap_err();
    assert!(
        error.to_string().contains("unknown field `extra`"),
        "{error}"
    );
}

/// The design review's C1 and L16.1: any set of rows removed in one pass, among candidates with no
/// row, leaves the others in order, each with its own stamp, and a `keep` column's values in ID
/// order, for values of 8 bytes, of a heap string and of 200 bytes.
#[test]
fn any_set_of_rows_removed_leaves_the_others_in_order() {
    rows_removed_leave_the_others_in_order(|i| i);
    rows_removed_leave_the_others_in_order(|i| i.to_string());
    rows_removed_leave_the_others_in_order(|i| [i; 25]);
}

/// 2,000 rounds of a `keep` column of up to 400 rows of `value(i)`, each row stamped apart, and a
/// random set of its rows removed: few or many, in one run or scattered.
fn rows_removed_leave_the_others_in_order<T: Clone + PartialEq + std::fmt::Debug>(
    value: impl Fn(u64) -> T,
) {
    let mut x = 88_172_645_463_325_252_u64;
    let mut draw = move || {
        x ^= x << 13;
        x ^= x >> 7;
        x ^= x << 17;
        x
    };
    for round in 0..2_000_u64 {
        let (rows, one_in) = (draw() % 400, 1 + draw() % (1 + round % 97));
        let id = |i: u64| EntityId::new(2 * i + 1).unwrap();
        let mut column = Column::keeping();
        column.begin_tick(Tick::new(400 + round));
        column.append(
            (0..rows)
                .map(|i| (id(i), value(i)))
                .collect::<Vec<_>>()
                .into_iter(),
        );
        // Each row is stamped apart, so a stamp taken from another row's place shows.
        for (stamp, tick) in column.stamps.iter_mut().zip(1..) {
            *stamp = Tick::new(tick);
        }
        // Every other candidate has no row.
        let gone: Vec<EntityId> = (1..=2 * rows + 4)
            .filter(|_| draw() % one_in == 0)
            .map(|i| EntityId::new(i).unwrap())
            .collect();
        let (mut left, mut stamps, mut kept) = (Vec::new(), Vec::new(), Vec::new());
        for i in 0..rows {
            if gone.binary_search(&id(i)).is_ok() {
                kept.push((id(i), value(i)));
            } else {
                left.push((id(i), value(i)));
                stamps.push(Tick::new(i + 1));
            }
        }
        let removed = column.remove_rows(gone.iter().copied(), &gone);
        assert_eq!(removed, count(kept.len()));
        assert!(
            column
                .iter()
                .map(|(i, v)| (i, v.clone()))
                .eq(left.iter().cloned())
        );
        assert_eq!(
            column.stamps, stamps,
            "round {round}: each kept row's own stamp"
        );
        assert!(column.take_despawned().eq(kept));
    }
}
