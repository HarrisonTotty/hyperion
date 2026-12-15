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
