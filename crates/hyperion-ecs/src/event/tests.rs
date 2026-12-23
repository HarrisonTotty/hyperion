use hyperion_testkit::lcg::Lcg;

use super::*;

fn id(raw: u64) -> EntityId {
    EntityId::new(raw).unwrap()
}

fn drained(queue: &mut EventQueue<u64, &'static str>, until: u64) -> Vec<(u64, &'static str)> {
    std::iter::from_fn(|| queue.pop_due(until))
        .map(|due| (due.handle.at(), due.event))
        .collect()
}

#[test]
fn events_pop_in_time_then_seq_order() {
    let mut queue = EventQueue::new();
    queue.schedule(5, None, "c");
    queue.schedule(2, Some(id(1)), "a");
    queue.schedule(5, None, "d");
    queue.schedule(2, None, "b");
    assert_eq!(queue.next_time(), Some(2));
    assert_eq!(
        drained(&mut queue, 10),
        [(2, "a"), (2, "b"), (5, "c"), (5, "d")]
    );
    assert!(queue.is_empty());
    assert_eq!(
        queue.cancel_owned(id(1)),
        0,
        "a popped event leaves its owner's index"
    );
}

#[test]
fn pop_due_stops_after_its_bound() {
    let mut queue = EventQueue::new();
    for at in [1, 4, 4, 9] {
        queue.schedule(at, None, "e");
    }
    assert_eq!(drained(&mut queue, 4).len(), 3);
    assert_eq!(queue.next_time(), Some(9));
    assert_eq!(queue.pop_due(8), None);
    assert_eq!(queue.len(), 1);
}

#[test]
fn cancel_removes_exactly_and_a_stale_handle_returns_false() {
    let mut queue = EventQueue::new();
    let a = queue.schedule(3, Some(id(1)), "a");
    let b = queue.schedule(3, Some(id(1)), "b");
    assert!(queue.cancel(a));
    assert!(!queue.cancel(a), "stale");
    assert_eq!(queue.len(), 1, "the queue stays at its live size");
    assert_eq!(queue.cancel_owned(id(1)), 1, "a's index went with it");
    assert!(!queue.cancel(b));
    assert_eq!((b.at(), b.seq()), (3, EventSeq(1)));
}

#[test]
fn cancel_owned_removes_every_event_of_its_owner() {
    let mut queue = EventQueue::new();
    for (at, owner) in [(1, 2), (7, 1), (3, 2), (5, 3), (9, 2)] {
        queue.schedule(at, Some(id(owner)), "e");
    }
    queue.schedule(4, None, "free");
    assert_eq!(queue.cancel_owned(id(2)), 3);
    let left: Vec<(u64, Option<EntityId>)> =
        queue.iter().map(|(h, owner, _)| (h.at(), owner)).collect();
    assert_eq!(left, [(4, None), (5, Some(id(3))), (7, Some(id(1)))]);
}

#[test]
fn greatest_owner_is_of_the_live_events_alone() {
    let mut queue = EventQueue::new();
    queue.schedule(1, None, "free");
    assert_eq!(queue.greatest_owner(), None);
    queue.schedule(9, Some(id(2)), "a");
    let greatest = queue.schedule(3, Some(id(7)), "b");
    assert_eq!(queue.greatest_owner(), Some(id(7)));
    queue.cancel(greatest);
    assert_eq!(queue.greatest_owner(), Some(id(2)));
    drained(&mut queue, 9);
    assert_eq!(queue.greatest_owner(), None);
}

#[test]
fn the_queue_agrees_with_a_sorted_vec() {
    for seed in 0..64 {
        let mut lcg = Lcg::new(seed);
        let mut queue = EventQueue::new();
        let mut model: Vec<(u64, EventSeq, Option<EntityId>, u64)> = Vec::new();
        let mut handles = Vec::new();
        for step in 0..300 {
            match lcg.next_below(6) {
                0 | 1 => {
                    let at = lcg.next_below(50);
                    let owner = EntityId::new(lcg.next_below(4));
                    let handle = queue.schedule(at, owner, step);
                    model.push((at, handle.seq(), owner, step));
                    model.sort_unstable();
                    handles.push(handle);
                }
                2 if !handles.is_empty() => {
                    let pick =
                        usize::try_from(lcg.next_below(u64::try_from(handles.len()).unwrap()))
                            .unwrap();
                    let handle = handles[pick];
                    let live = model
                        .iter()
                        .position(|e| (e.0, e.1) == (handle.at(), handle.seq()));
                    assert_eq!(queue.cancel(handle), live.is_some(), "seed {seed}");
                    if let Some(i) = live {
                        model.remove(i);
                    }
                }
                3 => {
                    let owner = id(1 + lcg.next_below(3));
                    let before = model.len();
                    model.retain(|e| e.2 != Some(owner));
                    assert_eq!(
                        queue.cancel_owned(owner),
                        u64::try_from(before - model.len()).unwrap()
                    );
                }
                _ => {
                    let until = lcg.next_below(50);
                    while let Some(due) = queue.pop_due(until) {
                        let first = model.remove(0);
                        assert_eq!(
                            (due.handle.at(), due.handle.seq(), due.owner, due.event),
                            first,
                            "seed {seed}"
                        );
                    }
                    assert!(model.first().is_none_or(|e| e.0 > until));
                }
            }
            let entries: Vec<_> = queue
                .iter()
                .map(|(h, o, e)| (h.at(), h.seq(), o, *e))
                .collect();
            assert_eq!(entries, model, "seed {seed}, step {step}");
        }
    }
}

#[test]
fn snapshot_restore_keeps_order_and_next_seq() {
    let mut queue = EventQueue::new();
    queue.schedule(5, Some(id(2)), "b");
    let gone = queue.schedule(1, None, "x");
    queue.schedule(5, None, "c");
    queue.cancel(gone);
    let snapshot = queue.snapshot();
    let mut counter = EntityAllocator::new();
    for _ in 0..3 {
        counter.allocate();
    }
    let mut restored = EventQueue::restore(snapshot.clone(), &counter).unwrap();
    assert_eq!(restored.snapshot(), snapshot);
    assert_eq!(
        restored.schedule(5, None, "d").seq(),
        EventSeq(3),
        "the counter resumes"
    );
    assert_eq!(
        restored.cancel_owned(id(2)),
        1,
        "the owner index is rebuilt"
    );
    assert_eq!(drained(&mut restored, 9), [(5, "c"), (5, "d")]);
}

#[test]
fn restore_refuses_an_owner_at_or_above_the_counter() {
    let mut queue = EventQueue::new();
    queue.schedule(1, Some(id(4)), "a");
    let counter = EntityAllocator::resume_at(id(4));
    let error = EventQueue::restore(queue.snapshot(), &counter).unwrap_err();
    assert_eq!(
        (error.column(), error.invariant(), error.id()),
        ("events", Invariant::Counter, Some(id(4)))
    );
    let refused = |snapshot| {
        let error = EventQueue::restore(snapshot, &EntityAllocator::resume_at(id(9))).unwrap_err();
        (error.invariant(), error.id())
    };
    let mut snapshot = queue.snapshot();
    snapshot.entries.push(snapshot.entries[0]);
    assert_eq!(refused(snapshot), (Invariant::Order, None));
    let mut snapshot = queue.snapshot();
    snapshot.next_seq = EventSeq(0);
    assert_eq!(
        refused(snapshot),
        (Invariant::Counter, None),
        "a sequence number at the counter"
    );
    let mut snapshot = queue.snapshot();
    snapshot.entries.push((2, EventSeq(0), Some(id(4)), "b"));
    assert_eq!(
        refused(snapshot),
        (Invariant::Order, None),
        "one owner's sequence number at two times"
    );
    let mut two = EventQueue::new();
    two.schedule(1, None, "a");
    two.schedule(2, None, "b");
    let mut snapshot = two.snapshot();
    snapshot.entries.reverse();
    assert_eq!(
        refused(snapshot),
        (Invariant::Order, None),
        "entries out of (time, seq) order, each seq once"
    );
}

#[test]
fn the_hash_covers_the_live_entries_alone() {
    let hash = |queue: &EventQueue<u64, u64>| {
        let mut c = Canonicaliser::new();
        queue.canon(&mut c);
        c.finish()
    };
    let mut a = EventQueue::new();
    a.schedule(3, None, 30);
    let cancelled = a.schedule(1, Some(id(1)), 10);
    a.cancel(cancelled);
    let mut b = EventQueue::new();
    b.schedule(3, None, 30);
    let popped = b.schedule(0, None, 0);
    assert_eq!(b.pop_due(0).map(|due| due.handle), Some(popped));
    assert_eq!(
        hash(&a),
        hash(&b),
        "a cancelled or popped event leaves no trace"
    );
    a.schedule(4, None, 40);
    assert_ne!(hash(&a), hash(&b));
}

#[test]
fn restore_refuses_entries_out_of_at_and_seq_order() {
    let mut queue = EventQueue::new();
    for (at, event) in [(1, "a"), (2, "b"), (2, "c")] {
        queue.schedule(at, None, event);
    }
    let snapshot = queue.snapshot();
    for (order, why) in [
        ([1, 0, 2], "two times out of order"),
        ([0, 2, 1], "one time's sequence numbers out of order"),
    ] {
        let reordered = EventQueueSnapshot {
            next_seq: snapshot.next_seq,
            entries: order.iter().map(|&i| snapshot.entries[i]).collect(),
        };
        let error = EventQueue::restore(reordered, &EntityAllocator::new()).unwrap_err();
        assert_eq!(
            (error.column(), error.invariant(), error.id()),
            ("events", Invariant::Order, None),
            "{why}"
        );
    }
}

#[test]
fn restore_refuses_a_counter_that_could_run_out() {
    let mut snapshot = EventQueue::<u64, &'static str>::new().snapshot();
    snapshot.next_seq = EventSeq((1 << 63) + 1);
    let error = EventQueue::restore(snapshot.clone(), &EntityAllocator::new()).unwrap_err();
    assert_eq!(
        (error.column(), error.invariant(), error.id()),
        ("events", Invariant::Counter, None)
    );
    snapshot.next_seq = EventSeq(1 << 63);
    let mut queue = EventQueue::restore(snapshot, &EntityAllocator::new()).unwrap();
    assert_eq!(queue.schedule(1, None, "a").seq().get(), 1 << 63);
}
