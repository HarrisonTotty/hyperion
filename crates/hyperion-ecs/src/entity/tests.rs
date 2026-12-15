use super::*;

#[test]
fn ids_start_at_one_and_never_repeat() {
    let mut allocator = EntityAllocator::new();
    assert_eq!(allocator.next().get(), 1);
    let ids: Vec<u64> = (0..100).map(|_| allocator.allocate().get()).collect();
    assert_eq!(ids, (1..=100).collect::<Vec<_>>());
    assert_eq!(allocator.next().get(), 101);
    assert_eq!(EntityId::new(0), None);
    assert_eq!(EntityId::new(7).map(EntityId::get), Some(7));
    assert_eq!(EntityAllocator::default(), EntityAllocator::new());
}

#[test]
fn an_optional_id_takes_eight_bytes() {
    assert_eq!(size_of::<EntityId>(), 8);
    assert_eq!(size_of::<Option<EntityId>>(), 8);
}

#[test]
fn the_allocator_resumes_at_its_saved_next() {
    let mut allocator = EntityAllocator::new();
    for _ in 0..5 {
        allocator.allocate();
    }
    let mut resumed = EntityAllocator::resume_at(allocator.next());
    assert_eq!(resumed, allocator);
    assert_eq!(resumed.allocate(), allocator.allocate());
    assert_eq!(resumed.allocate().get(), 7);
}

#[cfg(feature = "serde")]
#[test]
fn an_id_serialises_as_sixteen_lowercase_hex_digits() {
    let id = EntityId::new(0x1234_abcd).unwrap();
    let json = serde_json::to_string(&id).unwrap();
    assert_eq!(json, "\"000000001234abcd\"");
    assert_eq!(serde_json::from_str::<EntityId>(&json).unwrap(), id);
    let max = EntityId::new(u64::MAX).unwrap();
    assert_eq!(serde_json::to_string(&max).unwrap(), "\"ffffffffffffffff\"");
}

#[cfg(feature = "serde")]
#[test]
fn zero_and_malformed_ids_are_refused() {
    let refused = |json: &str| {
        serde_json::from_str::<EntityId>(json)
            .unwrap_err()
            .to_string()
    };
    assert!(refused("\"0000000000000000\"").contains("an entity ID is never 0"));
    for malformed in [
        "\"000000001234ABCD\"",
        "\"1234abcd\"",
        "\"0000000001234abcd\"",
        "\"000000001234abcg\"",
        "\"+00000001234abcd\"",
    ] {
        assert!(
            refused(malformed).contains("expected 16 lowercase hex digits"),
            "{malformed}"
        );
    }
    assert!(refused("305441741").contains("expected 16 lowercase hex digits"));
}
