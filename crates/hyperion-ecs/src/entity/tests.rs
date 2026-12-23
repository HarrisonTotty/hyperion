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

enum Ship {}
enum Module {}

impl Kind for Ship {
    const ID: KindId = KindId::new(1);
    const NAME: &'static str = "Ship";
}

impl Kind for Module {
    const ID: KindId = KindId::new(2);
    const NAME: &'static str = "Module";
}

fn id(raw: u64) -> EntityId {
    EntityId::new(raw).unwrap()
}

#[test]
fn check_mints_only_the_live_kind() {
    let entities =
        Entities::from_sorted(vec![id(1), id(2)], vec![Ship::ID, Module::ID], Tick::ZERO);
    assert_eq!(
        Id::<Ship>::check(id(1), &entities).map(Id::raw),
        Some(id(1))
    );
    assert_eq!(Id::<Ship>::check(id(2), &entities), None, "of another kind");
    assert_eq!(
        Id::<Module>::check(id(2), &entities).map(EntityId::from),
        Some(id(2))
    );
    assert_eq!(Id::<Ship>::check(id(3), &entities), None, "not live");
    assert_eq!(entities.kind_of(id(2)), Some(KindId::new(2)));
    assert_eq!(
        entities.iter().collect::<Vec<_>>(),
        [(id(1), Ship::ID), (id(2), Module::ID)]
    );
    assert!(entities.is_live(id(1)) && !entities.is_live(id(3)));
    assert_eq!((entities.len(), entities.is_empty()), (2, false));
}

#[test]
fn an_id_is_send_and_sync_for_any_kind() {
    fn send_and_sync<T: Send + Sync>() {}
    send_and_sync::<Id<std::rc::Rc<u8>>>();
    send_and_sync::<Id<std::cell::Cell<u8>>>();
    send_and_sync::<Id<Ship>>();
}

#[test]
fn id_traits_need_no_bound_on_the_kind() {
    struct NoTraits;
    fn every_trait<T: Clone + Copy + PartialEq + Eq + PartialOrd + Ord + Hash + fmt::Debug>() {}
    every_trait::<Id<NoTraits>>();
    let (a, b) = (Id::<NoTraits>::mint(id(1)), Id::<NoTraits>::mint(id(2)));
    let copy = a;
    assert_eq!(a, copy);
    assert!(a < b);
    assert_eq!(a.cmp(&b), Ordering::Less);
    assert_eq!(format!("{b:?}"), "Id(2)");
    let mut set = std::collections::HashSet::new();
    assert!(set.insert(a) && !set.insert(copy));
    assert_eq!(size_of::<Option<Id<NoTraits>>>(), 8);
}

#[cfg(feature = "serde")]
#[test]
fn an_id_serialises_as_its_entity_id() {
    let handle = Id::<Ship>::mint(id(0x2a));
    let json = serde_json::to_string(&handle).unwrap();
    assert_eq!(json, serde_json::to_string(&id(0x2a)).unwrap());
    assert_eq!(json, "\"000000000000002a\"");
    assert_eq!(serde_json::from_str::<Id<Ship>>(&json).unwrap(), handle);
    assert_eq!(serde_json::to_string(&Ship::ID).unwrap(), "1");
    assert_eq!(serde_json::from_str::<KindId>("2").unwrap(), Module::ID);
}

#[cfg(feature = "serde")]
#[test]
fn an_entities_snapshot_refuses_an_unknown_field() {
    let json = r#"{"next":"0000000000000002","ids":["0000000000000001"],"kinds":[1],"extra":0}"#;
    let error = serde_json::from_str::<EntitiesSnapshot>(json).unwrap_err();
    assert!(
        error.to_string().contains("unknown field `extra`"),
        "{error}"
    );
}
