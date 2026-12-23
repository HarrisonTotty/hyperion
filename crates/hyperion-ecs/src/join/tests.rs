use hyperion_testkit::lcg::Lcg;

use super::*;

/// A column of `n` rows drawn from `1..=span`, each valued ten times its ID, at tick 3, now 5.
fn random_column(lcg: &mut Lcg, n: u64, span: u64) -> Column<u64> {
    let mut ids: Vec<u64> = (0..n).map(|_| 1 + lcg.next_below(span)).collect();
    ids.sort_unstable();
    ids.dedup();
    let values = ids.iter().map(|id| id * 10).collect();
    let ids = ids
        .into_iter()
        .map(|raw| EntityId::new(raw).unwrap())
        .collect();
    let mut column = Column::from_sorted(ids, values, Tick::new(3));
    column.now = Tick::new(5);
    column
}

#[test]
fn joins_agree_with_nested_loops() {
    for (seed, ratio) in (0..16).zip([1, 8, 64, 1_000].iter().cycle()) {
        let mut lcg = Lcg::new(seed);
        let a = random_column(&mut lcg, 40, 40 * ratio);
        let mut b = random_column(&mut lcg, 40 * ratio, 40 * ratio);
        let mut c = random_column(&mut lcg, 20 * ratio, 40 * ratio);
        let d = random_column(&mut lcg, 10 * ratio, 40 * ratio);
        let joined: Vec<_> = join4(&a, &b, Opt(&c), Not(&d))
            .map(|(id, x, y, z, ())| (id, *x, *y, z.copied()))
            .collect();
        let mut reference = Vec::new();
        for (id, x) in a.iter() {
            for (other, y) in b.iter() {
                if other == id && !d.contains(id) {
                    reference.push((id, *x, *y, c.get(id).copied()));
                }
            }
        }
        assert_eq!(joined, reference, "seed {seed}, ratio {ratio}");
        // Written terms behind a sparse driver, one of them optional: each row's value and stamp.
        let written: Vec<_> = join4(&a, b.write(), Opt(c.write()), Not(&d))
            .map(|(id, x, mut y, z, ())| {
                *y += 1;
                (id, *x, *y - 1, z.map(|z| *z))
            })
            .collect();
        assert_eq!(written, reference, "seed {seed}: written terms");
        let stamped: Vec<_> = b.changed_since(Tick::new(4)).map(|(id, _)| id).collect();
        let ids: Vec<_> = reference.iter().map(|row| row.0).collect();
        assert_eq!(stamped, ids, "seed {seed}: the rows written alone");
        let led_by_b: Vec<_> = join2(&b, &a).map(|(id, _, _)| id).collect();
        let both: Vec<_> = a
            .ids()
            .iter()
            .copied()
            .filter(|id| b.contains(*id))
            .collect();
        assert_eq!(led_by_b, both, "seed {seed}: either term may lead");
        let three: Vec<_> = join3(&a, Not(&b), Opt(&d)).map(|(id, ..)| id).collect();
        let expected: Vec<_> = a
            .ids()
            .iter()
            .copied()
            .filter(|id| !b.contains(*id))
            .collect();
        assert_eq!(
            three, expected,
            "seed {seed}: a Not term alone beside the driver"
        );
    }
}

#[test]
fn a_join_yields_in_strictly_increasing_id_order() {
    let mut lcg = Lcg::new(7);
    let a = random_column(&mut lcg, 500, 2_000);
    let b = random_column(&mut lcg, 500, 2_000);
    let ids: Vec<EntityId> = join2(&a, Opt(&b)).map(|(id, ..)| id).collect();
    assert_eq!(ids, a.ids());
    assert!(ids.windows(2).all(|pair| pair[0] < pair[1]));
}

#[test]
fn a_write_term_stamps_only_rows_it_writes() {
    let mut lcg = Lcg::new(3);
    let mut a = random_column(&mut lcg, 60, 100);
    let b = random_column(&mut lcg, 60, 100);
    let mut written = Vec::new();
    for (id, mut value, other) in join2(a.write(), &b) {
        if other % 20 == 0 {
            *value += 1;
            written.push(id);
        } else {
            assert!(*value > 0, "a read through Mut stamps nothing");
        }
    }
    assert_ne!(written.len(), 0);
    let stamped: Vec<EntityId> = a.changed_since(Tick::new(4)).map(|(id, _)| id).collect();
    assert_eq!(stamped, written);
    assert!(
        !a.untouched_since(Tick::new(4)),
        "taking the term marks the summary"
    );
}
