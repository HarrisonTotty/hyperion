//! Relations over a fixture of their own: parts of ships and guns on parts (`Cascade`, chained),
//! crew aboard ships (`Unlink`), ships docked at stations (`Forbid`), and a kept column.

use std::marker::PhantomData;

use crate::{EntityId, Id, Init, Invariant, Kind, OnTargetDespawn, Relation, Tick};

/// A ship.
pub enum Ship {}
/// A part of a ship.
pub enum Part {}
/// A gun on a part.
pub enum Gun {}
/// A crew member.
pub enum Crew {}
/// A station.
pub enum Station {}

macro_rules! relation {
    ($name:ident -> $target:ident, $policy:ident) => {
        #[doc = concat!("A relation to a ", stringify!($target), ".")]
        #[derive(Clone, Copy, Debug, PartialEq, Eq)]
        #[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
        pub struct $name(pub Id<$target>);

        impl Relation for $name {
            type Target = $target;
            const ON_TARGET_DESPAWN: OnTargetDespawn = OnTargetDespawn::$policy;

            fn target(self) -> Id<$target> {
                self.0
            }
        }

        crate::canonical! { $name(target) }
    };
}

relation!(PartOf -> Ship, Cascade);
relation!(MountedOn -> Part, Cascade);
relation!(Aboard -> Ship, Unlink);
relation!(DockedAt -> Station, Forbid);

/// A gun's last round, handed over at its despawn.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct Rounds(pub u32);

crate::canonical! { Rounds(count) }

crate::columns! {
    /// The links between the fixture's entities.
    pub struct Links {
        batch LinksBatch;
        #[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
        snapshot LinksSnapshot;
        columns {
            rounds: Rounds => keep,
        }
        relations {
            part_of: PartOf,
            mounted_on: MountedOn => keep,
            aboard: Aboard,
            docked_at: DockedAt,
        }
    }
}

crate::world! {
    /// The relations' world.
    pub struct World;
    /// Its commands.
    commands Commands;
    /// Its snapshot.
    #[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
    snapshot WorldSnapshot;
    kinds { Ship = 1, Part = 2, Gun = 3, Crew = 4, Station = 5 }
    groups { links: Links }
}

/// An entity of kind `K` with no values.
struct Bare<K>(PhantomData<K>);

impl<K: Kind> Init<Commands> for Bare<K> {
    type Kind = K;

    fn queue(self, _: Id<K>, _: &mut Commands) {}
}

fn spawn<K: Kind>(world: &mut World) -> Id<K> {
    world.commands.spawn(Bare(PhantomData))
}

/// Two ships, each with two parts and a gun on its first part; crew aboard the first ship; a
/// station with the second ship docked; all synced at tick 1.
struct Fleet {
    world: World,
    ships: [Id<Ship>; 2],
    parts: [Id<Part>; 4],
    guns: [Id<Gun>; 2],
    crew: Id<Crew>,
    station: Id<Station>,
}

fn fleet() -> Fleet {
    let mut world = World::new();
    world.begin_tick(Tick::new(1));
    let ships = [spawn::<Ship>(&mut world), spawn::<Ship>(&mut world)];
    let mut parts = Vec::new();
    let mut guns = Vec::new();
    for ship in ships {
        for _ in 0..2 {
            let part = spawn::<Part>(&mut world);
            world.commands.links().part_of.insert(part, PartOf(ship));
            parts.push(part);
        }
        let gun = spawn::<Gun>(&mut world);
        let first = parts[parts.len() - 2];
        world
            .commands
            .links()
            .mounted_on
            .insert(gun, MountedOn(first));
        world.commands.links().rounds.insert(gun, Rounds(30));
        guns.push(gun);
    }
    let crew = spawn::<Crew>(&mut world);
    world.commands.links().aboard.insert(crew, Aboard(ships[0]));
    let station = spawn::<Station>(&mut world);
    world
        .commands
        .links()
        .docked_at
        .insert(ships[1], DockedAt(station));
    world.sync();
    assert_eq!(world.check(), Ok(()));
    Fleet {
        world,
        ships,
        parts: parts.try_into().unwrap(),
        guns: guns.try_into().unwrap(),
        crew,
        station,
    }
}

/// Drains both kept columns, as G03's sync wrapper does after every sync.
fn drain(world: &mut World) {
    world.links.rounds.take_despawned().for_each(drop);
    world.links.mounted_on.take_despawned().for_each(drop);
}

fn raws(ids: impl IntoIterator<Item = EntityId>) -> Vec<u64> {
    ids.into_iter().map(EntityId::get).collect()
}

#[test]
fn sources_of_is_one_slice_in_id_order() {
    let f = fleet();
    let parts = &f.world.links.part_of;
    assert_eq!(
        raws(parts.sources_of(f.ships[0])),
        raws(f.parts[..2].iter().map(|p| p.raw()))
    );
    assert_eq!(
        raws(parts.sources_of(f.ships[1])),
        raws(f.parts[2..].iter().map(|p| p.raw()))
    );
    assert_eq!(parts.get(f.parts[3].raw()), Some(PartOf(f.ships[1])));
    assert_eq!(parts.column().len(), 4);
}

#[test]
fn a_cascade_closes_in_sorted_order_before_any_column_applies() {
    let mut f = fleet();
    f.world.commands.despawn(f.ships[0]);
    let stats = f.world.sync();
    let closed = [
        f.ships[0].raw(),
        f.parts[0].raw(),
        f.parts[1].raw(),
        f.guns[0].raw(),
    ];
    assert_eq!(
        f.world.despawned(),
        closed,
        "the ship, its parts, then the gun on its part"
    );
    assert_eq!((stats.despawned, f.world.spawned().len()), (4, 0));
    for id in closed {
        assert!(!f.world.entities.is_live(id));
        assert!(!f.world.links.part_of.column().contains(id));
        assert!(!f.world.links.mounted_on.column().contains(id));
    }
    assert_eq!(
        f.world.check(),
        Ok(()),
        "I5: no index pair outlives its row"
    );
    drain(&mut f.world);
}

#[test]
fn a_part_queued_onto_a_ship_despawned_in_its_span_goes_with_it() {
    let mut f = fleet();
    let part = spawn::<Part>(&mut f.world);
    f.world
        .commands
        .links()
        .part_of
        .insert(part, PartOf(f.ships[0]));
    // A gun on that part goes too, in the closure's second round.
    let gun = spawn::<Gun>(&mut f.world);
    f.world
        .commands
        .links()
        .mounted_on
        .insert(gun, MountedOn(part));
    // A part of the other ship re-targeted onto the dying one.
    f.world
        .commands
        .links()
        .part_of
        .insert(f.parts[2], PartOf(f.ships[0]));
    f.world.commands.despawn(f.ships[0]);
    f.world.sync();
    drain(&mut f.world);
    let despawned = raws(f.world.despawned().iter().copied());
    for id in [part.raw(), gun.raw(), f.parts[2].raw()] {
        assert!(despawned.contains(&id.get()), "{id:?} went with the ship");
        assert!(!f.world.entities.is_live(id));
    }
    assert_eq!(
        f.world.spawned(),
        [],
        "the span's spawns went with it (decide-5)"
    );
    assert_eq!(f.world.check(), Ok(()));
}

#[test]
fn unlink_removes_the_relation_and_keeps_the_source() {
    let mut f = fleet();
    f.world.commands.despawn(f.ships[0]);
    f.world.sync();
    drain(&mut f.world);
    assert!(f.world.entities.is_live(f.crew.raw()), "the crew stays");
    assert_eq!(f.world.links.aboard.get(f.crew.raw()), None, "unlinked");
    assert_eq!(f.world.links.aboard.sources_of(f.ships[0]).count(), 0);
    assert_eq!(f.world.check(), Ok(()));
    // A re-target queued in the span stands, and a source despawned with its target is not
    // unlinked: nothing is dropped.
    let mut f = fleet();
    f.world
        .commands
        .links()
        .aboard
        .insert(f.crew, Aboard(f.ships[1]));
    f.world.commands.despawn(f.ships[0]);
    let stats = f.world.sync();
    drain(&mut f.world);
    assert_eq!(
        (f.world.links.aboard.get(f.crew.raw()), stats.dropped),
        (Some(Aboard(f.ships[1])), 0),
        "re-targeted"
    );
    f.world.commands.despawn(f.ships[1]);
    f.world.commands.despawn(f.crew);
    let stats = f.world.sync();
    assert_eq!((stats.dropped, f.world.links.aboard.column().len()), (0, 0));
    assert_eq!(f.world.check(), Ok(()));
}

#[test]
#[should_panic(
    expected = "Links.docked_at: 0000000000000002 names 000000000000000a, despawned against its Forbid policy"
)]
fn forbid_panics_naming_both_ids() {
    let mut f = fleet();
    assert_eq!((f.ships[1].raw().get(), f.station.raw().get()), (2, 10));
    f.world.commands.despawn(f.station);
    // A span that only unlinks the source still panics: the index as the sync found it is read.
    f.world.commands.links().docked_at.remove(f.ships[1]);
    f.world.sync();
}

#[test]
fn forbid_spares_a_source_despawned_with_its_target() {
    let mut f = fleet();
    f.world.commands.despawn(f.station);
    f.world.commands.despawn(f.ships[1]);
    f.world.sync();
    drain(&mut f.world);
    for gone in [f.station.raw(), f.ships[1].raw()] {
        assert!(!f.world.entities.is_live(gone), "{gone:?} is despawned");
    }
    assert_eq!(f.world.links.docked_at.column().len(), 0);
    assert_eq!(f.world.check(), Ok(()));
}

#[test]
fn an_insert_aimed_at_a_dead_target_is_dropped_and_counted() {
    let mut f = fleet();
    f.world.commands.despawn(f.ships[0]);
    f.world.sync();
    drain(&mut f.world);
    let part = spawn::<Part>(&mut f.world);
    assert_eq!(
        f.world.commands.allocator().next().get(),
        part.raw().get() + 1
    );
    f.world
        .commands
        .links()
        .part_of
        .insert(part, PartOf(f.ships[0]));
    let stats = f.world.sync();
    assert_eq!(stats.dropped, 1);
    assert_eq!(f.world.links.part_of.get(part.raw()), None);
    assert_eq!(f.world.check(), Ok(()));
    // Dropped before the last-op rule, so the span's other ops stand.
    let links = f.world.commands.links();
    links.part_of.insert(part, PartOf(f.ships[1]));
    links.part_of.insert(part, PartOf(f.ships[0]));
    let stats = f.world.sync();
    assert_eq!(
        (stats.dropped, f.world.links.part_of.get(part.raw())),
        (1, Some(PartOf(f.ships[1])))
    );
    assert_eq!(f.world.check(), Ok(()));
}

#[test]
fn a_despawn_of_a_dead_target_is_dropped_and_cascades_nothing() {
    let f = fleet();
    // The first ship taken out of the live table: its parts' `PartOf` and the crew's `Aboard` name
    // a dead ID below the counter, which restore accepts as a stale handle (R2.10).
    let mut snapshot = f.world.snapshot();
    let ship = f.ships[0].raw();
    let at = snapshot.entities.ids.binary_search(&ship).unwrap();
    snapshot.entities.ids.remove(at);
    snapshot.entities.kinds.remove(at);
    let mut world = World::restore(snapshot, Tick::new(4)).unwrap();
    assert_eq!(world.check(), Ok(()));
    world.commands.despawn(ship);
    let stats = world.sync();
    assert_eq!((stats.dropped, world.despawned()), (1, &[][..]));
    for id in [f.parts[0], f.parts[1]]
        .map(Id::raw)
        .into_iter()
        .chain([f.guns[0].raw()])
    {
        assert!(world.entities.is_live(id), "{id:?} stays");
    }
    assert_eq!(
        world.links.aboard.get(f.crew.raw()),
        Some(Aboard(f.ships[0])),
        "nothing unlinked"
    );
    assert_eq!(world.check(), Ok(()));
}

#[test]
fn retargeting_is_a_remove_and_an_insert() {
    let mut f = fleet();
    f.world
        .commands
        .links()
        .part_of
        .insert(f.parts[0], PartOf(f.ships[1]));
    f.world.sync();
    let parts = &f.world.links.part_of;
    assert_eq!(raws(parts.sources_of(f.ships[0])), [f.parts[1].raw().get()]);
    assert_eq!(
        raws(parts.sources_of(f.ships[1])),
        raws([f.parts[0], f.parts[2], f.parts[3]].map(Id::raw))
    );
    assert_eq!(f.world.check(), Ok(()));
}

#[test]
fn the_index_is_rebuilt_on_restore() {
    let mut f = fleet();
    let restored = World::restore(f.world.snapshot(), Tick::new(4)).unwrap();
    assert_eq!(restored.check(), Ok(()));
    let sources = |world: &World, ship: Id<Ship>| raws(world.links.part_of.sources_of(ship));
    for ship in f.ships {
        assert_eq!(sources(&restored, ship), sources(&f.world, ship));
    }
    f.world.links.part_of.index.swap(0, 1);
    let error = f.world.check().unwrap_err();
    assert_eq!(
        (error.column(), error.invariant()),
        ("Links.part_of", Invariant::Index),
        "I5"
    );
    let restored = World::restore(f.world.snapshot(), Tick::new(4)).unwrap();
    assert_eq!(restored.check(), Ok(()), "rebuilt from the rows");
    let index = &restored.links.part_of.index;
    assert_eq!(
        (index.len(), index.capacity()),
        (4, 5),
        "a quarter of headroom"
    );
}

#[test]
fn restore_refuses_a_live_target_of_another_kind() {
    let f = fleet();
    let mut snapshot = f.world.snapshot();
    snapshot.links.part_of.values[0] = PartOf(Id::mint(f.parts[2].raw()));
    let error = World::restore(snapshot, Tick::new(4)).unwrap_err();
    assert_eq!(
        (error.column(), error.invariant(), error.id()),
        (
            "Links.part_of",
            Invariant::TargetKind,
            Some(f.parts[0].raw())
        )
    );
}

#[test]
fn a_relation_hashes_as_a_plain_column() {
    let f = fleet();
    let (_, hash) = f
        .world
        .column_hashes()
        .find(|(name, _)| *name == "Links.part_of")
        .unwrap();
    assert_eq!(
        hash,
        crate::canon::column_hash(f.world.links.part_of.column())
    );
}

#[test]
fn a_part_on_an_old_ship_merges_into_the_index_in_place() {
    let mut f = fleet();
    f.world.links.part_of.index.reserve(16);
    let at = f.world.links.part_of.index.as_ptr();
    let bytes = f.world.buffer_bytes();
    let part = spawn::<Part>(&mut f.world);
    f.world
        .commands
        .links()
        .part_of
        .insert(part, PartOf(f.ships[0]));
    f.world.sync();
    assert_eq!(f.world.links.part_of.index.as_ptr(), at, "merged in place");
    assert!(f.world.buffer_bytes() >= bytes);
    let first: Vec<u64> = raws(f.world.links.part_of.sources_of(f.ships[0]));
    assert_eq!(
        first,
        [
            f.parts[0].raw().get(),
            f.parts[1].raw().get(),
            part.raw().get()
        ]
    );
    assert_eq!(f.world.check(), Ok(()));
}

#[test]
fn a_kept_column_takes_cascaded_values() {
    let mut f = fleet();
    f.world.commands.despawn(f.ships[1]);
    f.world.sync();
    let kept: Vec<(u64, Rounds)> = f
        .world
        .links
        .rounds
        .take_despawned()
        .map(|(id, rounds)| (id.get(), rounds))
        .collect();
    assert_eq!(
        kept,
        [(f.guns[1].raw().get(), Rounds(30))],
        "the gun went with its part's ship"
    );
    let mounted: Vec<(u64, MountedOn)> = f
        .world
        .links
        .mounted_on
        .take_despawned()
        .map(|(id, mounted)| (id.get(), mounted))
        .collect();
    assert_eq!(
        mounted,
        [(f.guns[1].raw().get(), MountedOn(f.parts[2]))],
        "a kept relation too"
    );
}

/// The spike's finding 9 for T10, on a fixture of neutral names: items owned by owners and within
/// other items (`Cascade`), and held by anchors (`Forbid`).
#[expect(
    dead_code,
    reason = "world! writes the whole world; these tests use part of it"
)]
mod neutral {
    use std::marker::PhantomData;

    use hyperion_testkit::lcg::Lcg;

    use crate::{Canonical, Canonicaliser, EntityId, EventQueue, Id, Init, Kind, OnTargetDespawn};
    use crate::{Relation, Tick};

    /// An owner of items.
    pub enum Owner {}
    /// An anchor that holds items.
    pub enum Anchor {}
    /// An item.
    pub enum Item {}

    relation!(OwnedBy -> Owner, Cascade);
    relation!(Within -> Item, Cascade);
    relation!(HeldBy -> Anchor, Forbid);
    relation!(KeptBy -> Owner, Unlink);

    /// A test value of one word.
    #[derive(Clone, Copy, Debug, PartialEq, Eq)]
    #[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
    pub struct Mark(pub u64);

    crate::canonical! { Mark(word) }

    crate::columns! {
        /// The neutral fixture's ties, and a plain column.
        pub struct Ties {
            batch TiesBatch;
            snapshot TiesSnapshot;
            columns { mark: Mark }
            relations {
                owned_by: OwnedBy,
                within: Within,
                held_by: HeldBy,
            }
        }
    }

    crate::columns! {
        /// A relation whose despawned values are kept.
        pub struct Hold {
            batch HoldBatch;
            snapshot HoldSnapshot;
            relations { kept_by: KeptBy => keep }
        }
    }

    crate::world! {
        /// The neutral fixture's world.
        pub struct World;
        /// Its commands.
        commands Commands;
        /// Its snapshot.
        snapshot WorldSnapshot;
        kinds { Owner = 1, Anchor = 2, Item = 3 }
        groups { ties: Ties, hold: Hold }
    }

    /// An entity of kind `K` with no values.
    struct Bare<K>(PhantomData<K>);

    impl<K: Kind> Init<Commands> for Bare<K> {
        type Kind = K;

        fn queue(self, _: Id<K>, _: &mut Commands) {}
    }

    fn spawn<K: Kind>(world: &mut World) -> Id<K> {
        world.commands.spawn(Bare(PhantomData))
    }

    /// An owner (1), an anchor (2) and an item (3) that the anchor holds, synced at tick 1.
    fn held() -> (World, Id<Owner>, Id<Anchor>, Id<Item>) {
        let mut world = World::new();
        world.begin_tick(Tick::new(1));
        let owner = spawn::<Owner>(&mut world);
        let anchor = spawn::<Anchor>(&mut world);
        let item = spawn::<Item>(&mut world);
        world.commands.ties().held_by.insert(item, HeldBy(anchor));
        world.sync();
        (world, owner, anchor, item)
    }

    #[test]
    #[should_panic(
        expected = "Ties.held_by: 0000000000000003 names 0000000000000002, despawned against its Forbid policy"
    )]
    fn forbid_panics_for_a_source_its_span_never_touched() {
        let (mut world, _, anchor, _) = held();
        world.commands.despawn(anchor);
        world.sync();
    }

    #[test]
    fn forbid_spares_a_source_a_cascade_takes() {
        let (mut world, owner, anchor, item) = held();
        world.commands.ties().owned_by.insert(item, OwnedBy(owner));
        world.sync();
        world.commands.despawn(anchor);
        world.commands.despawn(owner);
        world.sync();
        assert_eq!(world.despawned(), [owner.raw(), anchor.raw(), item.raw()]);
        assert!(world.entities.is_empty(), "the cascade took the held item");
        assert_eq!(world.check(), Ok(()));
    }

    /// The stack validation's S3: a kept relation's untaken value refuses the hash, as a kept
    /// column's does (the design review's finding 9).
    #[test]
    #[should_panic(expected = "Hold.kept_by: a kept value is untaken")]
    fn a_hash_with_a_kept_relation_untaken_panics() {
        let (mut world, owner, _, item) = held();
        world.commands.hold().kept_by.insert(item, KeptBy(owner));
        world.sync();
        world.commands.despawn(item);
        world.sync();
        let mut c = Canonicaliser::new();
        world.canon(&mut c);
    }

    /// The stack validation's S3: the seven lookups take a typed handle (the design review's
    /// finding 11).
    #[test]
    fn lookups_take_a_typed_handle() {
        let (mut world, owner, _, item) = held();
        world.commands.ties().owned_by.insert(item, OwnedBy(owner));
        world.commands.ties().mark.insert(item, Mark(7));
        world.sync();
        assert!(world.entities.is_live(item));
        assert_eq!(world.entities.kind_of(item), Some(Item::ID));
        assert_eq!(world.ties.owned_by.get(item), Some(OwnedBy(owner)));
        assert!(world.ties.mark.contains(item));
        assert_eq!(world.ties.mark.get(item), Some(&Mark(7)));
        world.ties.mark.get_mut(item).unwrap().0 = 8;
        assert_eq!(world.ties.mark.get(item), Some(&Mark(8)));
        let mut queue = EventQueue::new();
        queue.schedule(1_u64, Some(item.raw()), ());
        assert_eq!(queue.cancel_owned(item), 1);
    }

    /// An insert aimed at a live entity of another kind, by a forged handle, is dropped and
    /// counted at the sync, as one aimed at a dead target is, where `check` and restore would
    /// refuse the world.
    #[test]
    fn an_insert_aimed_at_a_live_target_of_another_kind_is_dropped_and_counted() {
        let (mut world, _, anchor, item) = held();
        let forged: Id<Owner> = crate::__private::mint(anchor.raw());
        world.commands.ties().owned_by.insert(item, OwnedBy(forged));
        let stats = world.sync();
        assert_eq!(stats.dropped, 1);
        assert_eq!(world.ties.owned_by.get(item), None);
        assert_eq!(world.check(), Ok(()));
    }

    /// A column taken from another world, at its own tick, is refused at the next sync: the design
    /// review's finding 6 for a column moved in by assignment.
    #[test]
    #[should_panic(expected = "Ties.mark: the column's tick is not the world's")]
    fn a_column_from_another_world_is_refused_at_the_sync() {
        let (mut world, _, _, item) = held();
        world.begin_tick(Tick::new(2));
        world.ties.mark = World::new().ties.mark;
        world.commands.ties().mark.insert(item, Mark(1));
        world.sync();
    }

    /// The tidying of the spike's finding 10: `close_despawns` takes `live_despawns`' set alone.
    #[test]
    #[should_panic(expected = "close_despawns takes live_despawns' set, sorted and deduplicated")]
    fn close_despawns_refuses_a_set_out_of_order() {
        let entities = crate::__private::entities();
        let (one, two) = (EntityId::new(1).unwrap(), EntityId::new(2).unwrap());
        crate::__private::close_despawns(&mut vec![two, one], &entities, &[], |_, _| {});
    }

    /// One queued op of a span, as either world takes it.
    #[derive(Clone, Copy)]
    enum Op {
        Despawn(EntityId),
        Own(EntityId, Id<Owner>),
        Nest(EntityId, Id<Item>),
        Disown(EntityId),
        Unnest(EntityId),
    }

    impl Op {
        fn queue(self, world: &mut World) {
            match self {
                Op::Despawn(id) => world.commands.despawn(id),
                Op::Own(id, owner) => world.commands.ties().owned_by.insert(id, OwnedBy(owner)),
                Op::Nest(id, outer) => world.commands.ties().within.insert(id, Within(outer)),
                Op::Disown(id) => world.commands.ties().owned_by.remove(id),
                Op::Unnest(id) => world.commands.ties().within.remove(id),
            }
        }
    }

    /// The `i`th of `items`, picked by `lcg`.
    fn pick<T: Copy>(lcg: &mut Lcg, items: &[T]) -> T {
        items[usize::try_from(lcg.next_below(u64::try_from(items.len()).unwrap())).unwrap()]
    }

    #[test]
    fn the_closed_set_ignores_the_spans_order_and_a_restore_before_it() {
        for seed in 0..600 {
            let mut lcg = Lcg::new(seed);
            let mut world = World::new();
            world.begin_tick(Tick::new(1));
            let owners: Vec<Id<Owner>> = (0..3).map(|_| spawn(&mut world)).collect();
            let mut items: Vec<Id<Item>> = (0..4).map(|_| spawn(&mut world)).collect();
            world.sync();
            for round in 0..25_u64 {
                let tick = Tick::new(round + 2);
                world.begin_tick(tick);
                // The twin: the same state, restored just before the span.
                let mut twin = World::restore(world.snapshot(), tick).unwrap();
                for _ in 0..lcg.next_below(3) {
                    let item = spawn::<Item>(&mut world);
                    assert_eq!(spawn::<Item>(&mut twin), item, "the twins mint alike");
                    items.push(item);
                }
                let ceiling = world.commands.allocator().next().get() + 2;
                let ops: Vec<Op> = (0..lcg.next_below(9))
                    .map(|_| {
                        let any = EntityId::new(1 + lcg.next_below(ceiling)).unwrap();
                        let source = pick(&mut lcg, &items).raw();
                        match lcg.next_below(5) {
                            0 => Op::Despawn(any),
                            1 => Op::Own(source, pick(&mut lcg, &owners)),
                            2 => Op::Nest(source, pick(&mut lcg, &items)),
                            3 => Op::Disown(source),
                            _ => Op::Unnest(source),
                        }
                    })
                    .collect();
                let mut order: Vec<usize> = (0..ops.len()).collect();
                for i in (1..order.len()).rev() {
                    let j = usize::try_from(lcg.next_below(u64::try_from(i + 1).unwrap())).unwrap();
                    order.swap(i, j);
                }
                for &op in &ops {
                    op.queue(&mut world);
                }
                for &i in &order {
                    ops[i].queue(&mut twin);
                }
                world.sync();
                twin.sync();
                let context = format!("seed {seed}, round {round}");
                assert_eq!(world.despawned(), twin.despawned(), "{context}");
                let live = |w: &World| w.entities.iter().collect::<Vec<_>>();
                assert_eq!(live(&world), live(&twin), "{context}");
                assert_eq!(world.check(), Ok(()), "{context}");
                assert_eq!(twin.check(), Ok(()), "{context}");
            }
        }
    }
}
