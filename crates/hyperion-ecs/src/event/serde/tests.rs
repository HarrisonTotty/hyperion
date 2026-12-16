use super::*;

#[test]
fn a_handle_hashes_its_key_then_its_seq() {
    let handle = EventHandle {
        at: 7_u64,
        seq: EventSeq(3),
    };
    let mut c = Canonicaliser::new();
    handle.canon(&mut c);
    let mut words = Canonicaliser::new();
    words.word(7);
    words.word(3);
    assert_eq!(c.finish(), words.finish());
}

#[cfg(feature = "serde")]
#[test]
fn a_saved_handle_round_trips_and_a_stale_one_cancels_nothing() {
    let mut queue = crate::EventQueue::new();
    let handle = queue.schedule(5_u64, None, "e");
    let json = serde_json::to_string(&handle).unwrap();
    assert_eq!(json, "[5,\"0000000000000000\"]");
    let saved: EventHandle<u64> = serde_json::from_str(&json).unwrap();
    assert_eq!(saved, handle);
    assert!(queue.cancel(saved));
    assert!(!queue.cancel(saved), "stale once cancelled");
    let snapshot = serde_json::to_string(&queue.snapshot()).unwrap();
    assert_eq!(snapshot, r#"{"next_seq":"0000000000000001","entries":[]}"#);
}

#[cfg(feature = "serde")]
#[test]
fn an_event_queue_snapshot_refuses_an_unknown_field() {
    let json = r#"{"next_seq":"0000000000000000","entries":[],"extra":0}"#;
    let error = serde_json::from_str::<crate::EventQueueSnapshot<u64, u64>>(json).unwrap_err();
    assert!(
        error.to_string().contains("unknown field `extra`"),
        "{error}"
    );
}
