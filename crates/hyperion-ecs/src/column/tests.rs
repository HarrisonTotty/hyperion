use super::*;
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
