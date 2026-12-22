//! The fixture world (G02.T4.a, T4.c): three kinds and a set, groups attached to kinds, to a set
//! and to none, a tag, a kept column, scratch, and a system over the groups it touches, expanded
//! here, where the macros are local and linted (G01 Design note 10, K4).

use std::collections::{BTreeMap, BTreeSet};

use hyperion_testkit::lcg::Lcg;

use crate::{EntityId, Id, Init, Invariant, Kind, SyncStats, Tick};

/// A body's heat, mK.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct Heat(pub i64);

/// A hull's armour, mm.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct Armour(pub u32);

/// The tag of a fleet's flagship.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct Flagship;

/// A system's power draw, W.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct Power(pub i64);

/// The ship a drone escorts: a handle in a value, which may go stale.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct Escort(pub Id<Ship>);

/// The ship a module is part of: a module goes with its ship (`Cascade`).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct PartOf(pub Id<Ship>);

impl crate::Relation for PartOf {
    type Target = Ship;
    const ON_TARGET_DESPAWN: crate::OnTargetDespawn = crate::OnTargetDespawn::Cascade;

    fn target(self) -> Id<Ship> {
        self.0
    }
}

/// A craft's tier, which every craft starts at 0.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct Tier(pub u8);

/// A line of an entity's log, handed over at its despawn.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct Log(pub u32);

crate::canonical! { Heat(mk) }
crate::canonical! { Armour(mm) }
crate::canonical! { Flagship }
crate::canonical! { Power(watts) }
crate::canonical! { Escort(ship) }
crate::canonical! { Tier(tier) }
crate::canonical! { PartOf(ship) }
crate::canonical! { Log(line) }

crate::columns! {
    /// The hulls' columns.
    pub struct Hulls {
        batch HullsBatch;
        #[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
        snapshot HullsSnapshot;
        columns {
            heat: Heat,
            armour: Armour,
            flagship: Flagship,
        }
    }
}

/// Every ship starts with 40 mm of armour.
impl crate::Attach<Ship> for Hulls {
    fn attach(batch: &mut HullsBatch, id: Id<Ship>) {
        batch.armour.insert(id, Armour(40));
    }
}

crate::columns! {
    /// The systems' columns, attached to no kind, and their scratch.
    pub struct Systems {
        batch SystemsBatch;
        #[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
        snapshot SystemsSnapshot;
        columns {
            power: Power,
            escort: Escort,
        }
        relations {
            part_of: PartOf,
        }
        scratch {
            draws: crate::Scratch<i64>,
        }
    }
}

crate::columns! {
    /// The craft's tiers, attached to the set `craft`.
    pub struct Tiers {
        batch TiersBatch;
        #[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
        snapshot TiersSnapshot;
        columns {
            tier: Tier,
        }
    }
}

/// Every craft starts at tier 0, whatever its kind.
impl<K: Kind> crate::Attach<K> for Tiers {
    fn attach(batch: &mut TiersBatch, id: Id<K>) {
        batch.tier.insert(id, Tier(0));
    }
}

crate::columns! {
    /// The logs, kept at a despawn.
    pub struct Records {
        batch RecordsBatch;
        #[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
        snapshot RecordsSnapshot;
        columns {
            log: Log => keep,
        }
    }
}

crate::columns! {
    /// A group of scratch alone.
    pub struct Temps {
        batch TempsBatch;
        #[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
        snapshot TempsSnapshot;
        scratch {
            sums: crate::Scratch<i64>,
        }
    }
}

/// A ship.
pub enum Ship {}
/// A module of a ship.
pub enum Module {}
/// A drone.
pub enum Drone {}

crate::world! {
    /// The fixture's world.
    pub struct World;
    /// The fixture's commands.
    commands Commands;
    /// The fixture's snapshot.
    #[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
    snapshot WorldSnapshot;
    kinds { Ship = 1, Module = 2, Drone = 3 }
    sets { craft: [Ship, Drone] }
    groups {
        hulls: Hulls for [Ship],
        systems: Systems,
        tiers: Tiers for craft,
        records: Records,
        temps: Temps,
    }
}

struct ShipInit {
    heat: i64,
    flagship: bool,
}

impl Init<Commands> for ShipInit {
    type Kind = Ship;

    fn queue(self, id: Id<Ship>, commands: &mut Commands) {
        let ShipInit { heat, flagship } = self;
        let hulls = commands.hulls();
        hulls.heat.insert(id, Heat(heat));
        if flagship {
            hulls.flagship.insert(id, Flagship);
        }
    }
}

struct ModuleInit {
    power: i64,
}

impl Init<Commands> for ModuleInit {
    type Kind = Module;

    fn queue(self, id: Id<Module>, commands: &mut Commands) {
        let ModuleInit { power } = self;
        commands.systems().power.insert(id, Power(power));
    }
}

struct DroneInit {
    heat: i64,
}

impl Init<Commands> for DroneInit {
    type Kind = Drone;

    fn queue(self, id: Id<Drone>, commands: &mut Commands) {
        let DroneInit { heat } = self;
        commands.hulls().heat.insert(id, Heat(heat));
        commands.systems().power.insert(id, Power(5));
    }
}

/// A system over the groups it touches (R4.10): each hull cools by its power draw, and a body
/// below zero is despawned.
fn cool(hulls: &mut Hulls, systems: &Systems, commands: &mut Commands) {
    for (id, mut heat) in hulls.heat.iter_mut() {
        heat.0 -= systems.power.get(id).map_or(1, |power| power.0);
        if heat.0 < 0 {
            commands.despawn(id);
        }
    }
}

fn started() -> World {
    let mut world = World::new();
    world.begin_tick(Tick::new(1));
    world
}

fn rows<T: Copy>(column: &crate::Column<T>) -> Vec<(u64, T)> {
    column.iter().map(|(id, v)| (id.get(), *v)).collect()
}

#[test]
fn a_spawn_mints_its_kinds_handle_and_shows_at_the_next_sync() {
    let mut world = started();
    let ship = world.commands.spawn(ShipInit {
        heat: 300,
        flagship: true,
    });
    let module = world.commands.spawn(ModuleInit { power: 2 });
    assert_eq!((ship.raw().get(), module.raw().get()), (1, 2), "IDs from 1");
    assert!(!world.entities.is_live(ship.raw()), "queued, not yet live");
    assert!(world.hulls.heat.is_empty());
    let stats = world.sync();
    assert_eq!(
        (stats.spawned, stats.inserted),
        (2, 5),
        "four rows and the attached tier"
    );
    assert_eq!(world.entities.kind_of(ship.raw()), Some(Ship::ID));
    assert_eq!(Id::<Ship>::check(ship.raw(), &world.entities), Some(ship));
    assert_eq!(Id::<Ship>::check(module.raw(), &world.entities), None);
    assert_eq!(rows(&world.hulls.heat), [(1, Heat(300))]);
    assert_eq!(rows(&world.hulls.flagship), [(1, Flagship)]);
    assert_eq!(rows(&world.systems.power), [(2, Power(2))]);
    assert_eq!(world.commands.allocator().next().get(), 3);
    assert_eq!(world.check(), Ok(()));
    assert_eq!((Ship::NAME, Module::ID), ("Ship", crate::KindId::new(2)));
}

#[test]
fn a_despawn_leaves_no_row_in_any_column() {
    let mut world = started();
    let drone = world.commands.spawn(DroneInit { heat: 9 });
    let ship = world.commands.spawn(ShipInit {
        heat: 1,
        flagship: false,
    });
    world.sync();
    world.commands.despawn(drone);
    let stats = world.sync();
    assert_eq!(
        (stats.despawned, stats.removed),
        (1, 3),
        "heat, power and tier"
    );
    assert!(!world.entities.is_live(drone.raw()));
    assert_eq!(rows(&world.hulls.heat), [(2, Heat(1))]);
    assert_eq!(rows(&world.systems.power), []);
    assert_eq!(world.systems.power.removed_since(Tick::ZERO), [drone.raw()]);
    assert!(world.entities.is_live(ship.raw()));
    assert_eq!(world.check(), Ok(()));
}

#[test]
fn an_untouched_sync_returns_at_once() {
    let mut world = started();
    world.commands.spawn(DroneInit { heat: 3 });
    world.sync();
    world.commands.despawn(EntityId::new(1).unwrap());
    world.sync();
    assert_eq!(world.despawned().len(), 1);
    assert_eq!(world.sync(), SyncStats::default());
    assert_eq!(
        world.despawned().len(),
        0,
        "an untouched sync empties the last set"
    );
    assert!(!world.commands.touched);
}

#[test]
fn begin_tick_clears_the_removal_logs() {
    let mut world = started();
    let drone = world.commands.spawn(DroneInit { heat: 3 });
    world.sync();
    world.commands.hulls().heat.remove(drone);
    world.sync();
    assert_eq!(world.hulls.heat.removed_since(Tick::ZERO), [drone.raw()]);
    world.begin_tick(Tick::new(2));
    assert_eq!(world.hulls.heat.removed_since(Tick::new(1)).len(), 0);
    assert_eq!(world.entities.iter().count(), 1);
}

#[test]
#[should_panic(expected = "a tick must follow the last")]
fn begin_tick_panics_on_an_older_tick() {
    let mut world = started();
    world.begin_tick(Tick::new(1));
}

#[test]
fn despawned_holds_the_last_syncs_closed_set() {
    let mut world = started();
    for heat in 0..6 {
        world.commands.spawn(DroneInit { heat });
    }
    world.sync();
    let id = |raw| EntityId::new(raw).unwrap();
    for raw in [5, 3, 3, 99] {
        world.commands.despawn(id(raw));
    }
    let stats = world.sync();
    assert_eq!(
        world.despawned(),
        [id(3), id(5)],
        "sorted, deduplicated, live alone"
    );
    assert_eq!((stats.despawned, stats.dropped), (2, 1));
    let late = world.commands.spawn(DroneInit { heat: 1 });
    world.commands.despawn(late);
    world.sync();
    assert_eq!(
        world.despawned(),
        [late.raw()],
        "spawned and despawned in one span"
    );
    assert!(!world.entities.is_live(late.raw()));
    assert_eq!(world.check(), Ok(()));
    world.begin_tick(Tick::new(2));
    assert_eq!(world.despawned().len(), 0, "begin_tick empties it");
}

#[test]
fn a_system_over_its_groups_schedules_as_a_fn() {
    let schedule: [fn(&mut World); 2] = [
        |w| cool(&mut w.hulls, &w.systems, &mut w.commands),
        |w| {
            w.sync();
        },
    ];
    let mut world = started();
    world.commands.spawn(DroneInit { heat: 7 });
    world.commands.spawn(ShipInit {
        heat: 5,
        flagship: false,
    });
    world.sync();
    for tick in 2..4 {
        world.begin_tick(Tick::new(tick));
        for system in schedule {
            system(&mut world);
        }
    }
    assert_eq!(
        rows(&world.hulls.heat),
        [(2, Heat(3))],
        "the drone, cooled below zero by its power, went"
    );
    assert_eq!(world.hulls.heat.changed_since(Tick::new(2)).count(), 1);
    assert!(!world.entities.is_live(EntityId::new(1).unwrap()));
}

/// The reference: the live table and every column as maps, ops applied in queue order.
#[derive(Default)]
struct Reference {
    live: BTreeMap<u64, crate::KindId>,
    heat: BTreeMap<u64, Heat>,
    power: BTreeMap<u64, Power>,
    part_of: BTreeMap<u64, u64>,
    ships: Vec<Id<Ship>>,
}

/// One queued change to a column, as the reference replays it.
enum Queued {
    Heat(u64, Option<Heat>),
    Power(u64, Option<Power>),
    PartOf(u64, Option<u64>),
}

/// What a random span queued into the world, for the reference.
#[derive(Default)]
struct Span {
    spawned: Vec<(u64, crate::KindId)>,
    despawns: BTreeSet<u64>,
    queued: Vec<Queued>,
}

/// Spawns of each kind, despawns and column changes on live, dead and unborn IDs, queued at once
/// into the world and recorded for the reference.
fn random_span(lcg: &mut Lcg, world: &mut World, ships: &mut Vec<Id<Ship>>) -> Span {
    let mut span = Span::default();
    for _ in 0..lcg.next_below(5) {
        let heat = i64::try_from(lcg.next_below(100)).unwrap();
        let (raw, kind) = match lcg.next_below(3) {
            0 => {
                let id = world.commands.spawn(ShipInit {
                    heat,
                    flagship: false,
                });
                span.queued
                    .push(Queued::Heat(id.raw().get(), Some(Heat(heat))));
                ships.push(id);
                (id.raw(), Ship::ID)
            }
            1 => {
                let id = world.commands.spawn(ModuleInit { power: heat });
                span.queued
                    .push(Queued::Power(id.raw().get(), Some(Power(heat))));
                (id.raw(), Module::ID)
            }
            _ => {
                let id = world.commands.spawn(DroneInit { heat });
                span.queued
                    .push(Queued::Heat(id.raw().get(), Some(Heat(heat))));
                span.queued
                    .push(Queued::Power(id.raw().get(), Some(Power(5))));
                (id.raw(), Drone::ID)
            }
        };
        span.spawned.push((raw.get(), kind));
    }
    let ceiling = world.commands.allocator().next().get() + 3;
    let mut last_part = None;
    for _ in 0..lcg.next_below(12) {
        let raw = 1 + lcg.next_below(ceiling);
        let id = EntityId::new(raw).unwrap();
        let value = i64::try_from(lcg.next_below(1000)).unwrap();
        let queued = match lcg.next_below(7) {
            0 => {
                world.commands.despawn(id);
                span.despawns.insert(raw);
                continue;
            }
            5 if !ships.is_empty() => {
                // A part on any ship spawned so far: an old one, a new one or a dead one; now and
                // then the span's last part again, so that one source takes two ops.
                let part = match last_part {
                    Some(part) if lcg.next_below(2) == 0 => part,
                    _ => id,
                };
                last_part = Some(part);
                let pick = lcg.next_below(u64::try_from(ships.len()).unwrap());
                let ship = ships[usize::try_from(pick).unwrap()];
                world.commands.systems().part_of.insert(part, PartOf(ship));
                Queued::PartOf(part.get(), Some(ship.raw().get()))
            }
            6 => {
                world.commands.systems().part_of.remove(id);
                Queued::PartOf(raw, None)
            }
            1 => {
                world.commands.hulls().heat.remove(id);
                Queued::Heat(raw, None)
            }
            2 => {
                world.commands.systems().power.remove(id);
                Queued::Power(raw, None)
            }
            3 => {
                world.commands.hulls().heat.insert(id, Heat(value));
                Queued::Heat(raw, Some(Heat(value)))
            }
            _ => {
                world.commands.systems().power.insert(id, Power(value));
                Queued::Power(raw, Some(Power(value)))
            }
        };
        span.queued.push(queued);
    }
    span
}

impl Reference {
    /// The span's effect: spawns live, live despawns gone with their rows, then each queued change
    /// on an ID live after the sync, in order. Returns the despawned, sorted.
    fn sync(&mut self, span: Span) -> Vec<u64> {
        self.live.extend(span.spawned);
        let mut dead: BTreeSet<u64> = span
            .despawns
            .into_iter()
            .filter(|raw| self.live.contains_key(raw))
            .collect();
        // The cascade, closed over the parts as the sync found them and the parts the span queued
        // onto a ship in the set, if live (decide-5).
        loop {
            let parts = self.part_of.iter().filter(|(_, ship)| dead.contains(ship));
            let queued = span.queued.iter().filter_map(|queued| match queued {
                Queued::PartOf(part, Some(ship)) if dead.contains(ship) => Some((part, ship)),
                Queued::Heat(..) | Queued::Power(..) | Queued::PartOf(..) => None,
            });
            let more: Vec<u64> = parts
                .chain(queued)
                .map(|(part, _)| *part)
                .filter(|p| !dead.contains(p) && self.live.contains_key(p))
                .collect();
            if more.is_empty() {
                break;
            }
            dead.extend(more);
        }
        for raw in &dead {
            self.live.remove(raw);
            self.heat.remove(raw);
            self.power.remove(raw);
            self.part_of.remove(raw);
        }
        for queued in span.queued {
            match queued {
                Queued::Heat(raw, value) if self.live.contains_key(&raw) => {
                    put(&mut self.heat, raw, value);
                }
                Queued::Power(raw, value) if self.live.contains_key(&raw) => {
                    put(&mut self.power, raw, value);
                }
                Queued::PartOf(raw, ship)
                    if self.live.contains_key(&raw)
                        && ship.is_none_or(|s| self.live.contains_key(&s)) =>
                {
                    put(&mut self.part_of, raw, ship);
                }
                Queued::Heat(..) | Queued::Power(..) | Queued::PartOf(..) => {}
            }
        }
        dead.into_iter().collect()
    }
}

fn put<T>(map: &mut BTreeMap<u64, T>, raw: u64, value: Option<T>) {
    match value {
        Some(value) => map.insert(raw, value),
        None => map.remove(&raw),
    };
}

fn pairs<T: Copy>(map: &BTreeMap<u64, T>) -> Vec<(u64, T)> {
    map.iter().map(|(k, v)| (*k, *v)).collect()
}

#[test]
fn worlds_agree_with_a_reference_over_random_syncs() {
    for seed in 0..64 {
        let mut lcg = Lcg::new(seed);
        let mut world = started();
        let mut reference = Reference::default();
        for round in 0..30_u64 {
            if round % 4 == 3 {
                world.begin_tick(Tick::new(round + 2));
            }
            let span = random_span(&mut lcg, &mut world, &mut reference.ships);
            let spawned = span.spawned.clone();
            let dead = reference.sync(span);
            world.sync();
            let context = format!("seed {seed}, round {round}");
            assert_eq!(world.check(), Ok(()), "{context}");
            let live: Vec<(u64, crate::KindId)> = world
                .entities
                .iter()
                .map(|(id, kind)| (id.get(), kind))
                .collect();
            assert_eq!(live, pairs(&reference.live), "{context}");
            assert_eq!(rows(&world.hulls.heat), pairs(&reference.heat), "{context}");
            assert_eq!(
                rows(&world.systems.power),
                pairs(&reference.power),
                "{context}"
            );
            let parts: Vec<(u64, u64)> = world
                .systems
                .part_of
                .column()
                .iter()
                .map(|(part, of)| (part.get(), of.0.raw().get()))
                .collect();
            assert_eq!(parts, pairs(&reference.part_of), "{context}");
            let despawned: Vec<u64> = world.despawned().iter().map(|id| id.get()).collect();
            assert_eq!(despawned, dead, "{context}");
            let live_spawns: Vec<(u64, crate::KindId)> = spawned
                .into_iter()
                .filter(|(raw, _)| dead.binary_search(raw).is_err())
                .collect();
            let listed: Vec<(u64, crate::KindId)> = world
                .spawned()
                .iter()
                .map(|&(id, kind)| (id.get(), kind))
                .collect();
            assert_eq!(
                listed, live_spawns,
                "{context}: the spawns live after the sync"
            );
        }
    }
}

/// A world of a ship and its two escorting drones, synced, at tick 1.
fn fleet() -> (World, Id<Ship>) {
    let mut world = started();
    let ship = world.commands.spawn(ShipInit {
        heat: 300,
        flagship: true,
    });
    for heat in [20, 30] {
        let drone = world.commands.spawn(DroneInit { heat });
        world.commands.systems().escort.insert(drone, Escort(ship));
    }
    world.commands.spawn(ModuleInit { power: 4 });
    world.sync();
    (world, ship)
}

#[test]
fn snapshot_restore_snapshot_is_equal() {
    let (world, _) = fleet();
    let snapshot = world.snapshot();
    let restored = World::restore(snapshot.clone(), Tick::new(9)).unwrap();
    assert_eq!(restored.snapshot(), snapshot);
    assert_eq!(restored.check(), Ok(()));
    assert_eq!(restored.commands.allocator(), world.commands.allocator());
    assert_eq!(snapshot.entities.ids.len(), 4);
    assert_eq!(snapshot.systems.escort.values.len(), 2);
}

#[test]
fn restore_refuses_each_broken_invariant() {
    let (world, _) = fleet();
    let refused = |edit: &dyn Fn(&mut WorldSnapshot)| {
        let mut snapshot = world.snapshot();
        edit(&mut snapshot);
        let error = World::restore(snapshot, Tick::new(2)).unwrap_err();
        (error.column(), error.invariant())
    };
    let id = |raw| EntityId::new(raw).unwrap();
    assert_eq!(
        refused(&|s| {
            s.hulls.heat.values.pop();
        }),
        ("Hulls.heat", Invariant::Lengths)
    );
    assert_eq!(
        refused(&|s| {
            s.entities.kinds.pop();
        }),
        ("entities", Invariant::Lengths)
    );
    assert_eq!(
        refused(&|s| s.hulls.heat.ids.swap(0, 1)),
        ("Hulls.heat", Invariant::Order)
    );
    assert_eq!(
        refused(&|s| s.entities.ids.swap(1, 2)),
        ("entities", Invariant::Order)
    );
    assert_eq!(
        refused(&|s| {
            s.entities.ids.remove(2);
            s.entities.kinds.remove(2);
        }),
        ("Hulls.heat", Invariant::Live),
        "a row of an entity the table no longer holds"
    );
    assert_eq!(
        refused(&|s| s.entities.kinds[0] = crate::KindId::new(7)),
        ("entities", Invariant::UnknownKind)
    );
    let error = World::restore(
        {
            let mut s = world.snapshot();
            s.hulls.armour.ids[0] = id(4);
            s
        },
        Tick::new(2),
    );
    assert_eq!(
        error.map(|_| ()),
        Ok(()),
        "a row of a live entity of any kind is accepted"
    );
}

#[test]
fn restore_refuses_an_id_at_or_above_the_counter() {
    let (world, _) = fleet();
    let mut snapshot = world.snapshot();
    snapshot.entities.next = EntityId::new(4).unwrap();
    let error = World::restore(snapshot, Tick::new(2)).unwrap_err();
    assert_eq!(
        (error.column(), error.invariant(), error.id()),
        ("entities", Invariant::Counter, EntityId::new(4))
    );
    let mut snapshot = world.snapshot();
    let (module, next) = (EntityId::new(4).unwrap(), world.commands.allocator().next());
    snapshot.systems.part_of.ids.push(module);
    snapshot.systems.part_of.values.push(PartOf(Id::mint(next)));
    let error = World::restore(snapshot, Tick::new(2)).unwrap_err();
    assert_eq!(
        (error.column(), error.invariant(), error.id()),
        ("Systems.part_of", Invariant::Counter, Some(module)),
        "a relation's target at the counter, naming its source"
    );
}

#[test]
fn restore_accepts_a_stale_handle_in_a_value() {
    let (mut world, ship) = fleet();
    world.commands.despawn(ship);
    world.sync();
    let snapshot = world.snapshot();
    assert_eq!(snapshot.systems.escort.values, [Escort(ship); 2]);
    let restored = World::restore(snapshot, Tick::new(2)).unwrap();
    let escort = restored.systems.escort.values()[0].0;
    assert_eq!(
        Id::<Ship>::check(escort.raw(), &restored.entities),
        None,
        "stale, finds nothing"
    );
}

#[test]
fn restore_stamps_every_row_with_its_tick() {
    let (world, _) = fleet();
    let restored = World::restore(world.snapshot(), Tick::new(40)).unwrap();
    assert_eq!(restored.hulls.heat.changed_since(Tick::new(39)).count(), 3);
    assert!(restored.hulls.heat.untouched_since(Tick::new(40)));
    assert_eq!(restored.hulls.heat.changed_since(Tick::new(40)).count(), 0);
    assert_eq!(restored.hulls.heat.removed_since(Tick::new(39)).len(), 0);
    let mut restored = restored;
    restored.begin_tick(Tick::new(41));
}

#[test]
fn restore_reserves_a_quarter_more() {
    let mut world = started();
    for heat in 0..40 {
        world.commands.spawn(DroneInit { heat });
    }
    world.sync();
    let restored = World::restore(world.snapshot(), Tick::new(2)).unwrap();
    let heat = &restored.hulls.heat;
    let capacities = [
        heat.ids.capacity(),
        heat.stamps.capacity(),
        heat.values.capacity(),
        restored.entities.rows.ids.capacity(),
    ];
    assert_eq!(capacities, [50; 4], "40 rows and a quarter more");
}

#[test]
#[should_panic(expected = "a snapshot with commands pending")]
fn a_snapshot_with_pending_commands_panics() {
    let (mut world, _) = fleet();
    world.commands.spawn(DroneInit { heat: 1 });
    let _ = world.snapshot();
}

#[test]
fn steady_churn_reaches_a_buffer_plateau() {
    let mut world = started();
    let ship = world.commands.spawn(ShipInit {
        heat: 300,
        flagship: false,
    });
    let mut drones = std::collections::VecDeque::new();
    let mut plateau = None;
    // 2 s of warm-up, then 10 s at 64 Hz: every path of the merge, in a pattern of 16 ticks.
    for tick in 2..2 + 128 + 640 {
        world.begin_tick(Tick::new(tick));
        for heat in 0..8 {
            drones.push_back(world.commands.spawn(DroneInit { heat }));
        }
        while drones.len() > 256 {
            world.commands.despawn(drones.pop_front().unwrap());
        }
        if tick % 16 == 0 && drones.len() > 200 {
            // Six drones apart, beside the oldest run: more than four runs, by `extract_if`.
            for i in [200, 160, 120, 80, 40, 20] {
                world.commands.despawn(drones.remove(i).unwrap());
            }
        }
        // The ship's heat, the column's first row, out and back in: a middle insert every other
        // tick, through the tail.
        if tick % 2 == 0 {
            world.commands.hulls().heat.remove(ship);
        } else {
            world.commands.hulls().heat.insert(ship, Heat(300));
        }
        world.sync();
        if tick == 2 + 128 {
            plateau = Some(world.buffer_bytes());
        }
        if let Some(bytes) = plateau {
            assert_eq!(world.buffer_bytes(), bytes, "tick {tick}");
        }
    }
    assert!(
        world.hulls.heat.tail.capacity() >= 250,
        "the tail took the middle inserts"
    );
}

#[cfg(feature = "serde")]
#[test]
fn a_world_snapshot_round_trips_through_json() {
    let (world, _) = fleet();
    let snapshot = world.snapshot();
    let json = serde_json::to_string(&snapshot).unwrap();
    let parsed: WorldSnapshot = serde_json::from_str(&json).unwrap();
    assert_eq!(parsed, snapshot);
    let restored = World::restore(parsed, Tick::new(3)).unwrap();
    assert_eq!(serde_json::to_string(&restored.snapshot()).unwrap(), json);
    assert!(
        json.contains(r#""entities":{"next":"0000000000000005""#),
        "{json}"
    );
}

#[test]
fn an_attached_group_fills_every_spawn_and_an_insert_overrides_it() {
    let mut world = started();
    let plain = world.commands.spawn(ShipInit {
        heat: 1,
        flagship: false,
    });
    let heavy = world.commands.spawn(ShipInit {
        heat: 2,
        flagship: false,
    });
    world.commands.hulls().armour.insert(heavy, Armour(55));
    world.sync();
    assert_eq!(
        rows(&world.hulls.armour),
        [
            (plain.raw().get(), Armour(40)),
            (heavy.raw().get(), Armour(55))
        ]
    );
}

#[test]
fn a_group_without_a_for_list_attaches_to_no_kind() {
    let mut world = started();
    world.commands.spawn(ShipInit {
        heat: 1,
        flagship: false,
    });
    world.sync();
    assert_eq!(world.systems.power.len(), 0);
    assert_eq!(world.records.log.len(), 0);
}

#[test]
fn a_group_attached_to_a_set_fills_every_kind_in_it() {
    let mut world = started();
    let ship = world.commands.spawn(ShipInit {
        heat: 1,
        flagship: false,
    });
    let module = world.commands.spawn(ModuleInit { power: 2 });
    let drone = world.commands.spawn(DroneInit { heat: 3 });
    world.commands.tiers().tier.insert(drone, Tier(2));
    world.sync();
    assert_eq!(World::craft, [Ship::ID, Drone::ID]);
    assert_eq!(
        rows(&world.tiers.tier),
        [(ship.raw().get(), Tier(0)), (drone.raw().get(), Tier(2))]
    );
    assert!(!world.tiers.tier.contains(module.raw()));
    assert_eq!(
        rows(&world.hulls.armour),
        [(ship.raw().get(), Armour(40))],
        "a ship's alone"
    );
}

#[test]
fn spawned_holds_this_syncs_spawns_with_their_kinds() {
    let mut world = started();
    let ship = world.commands.spawn(ShipInit {
        heat: 1,
        flagship: false,
    });
    let module = world.commands.spawn(ModuleInit { power: 2 });
    world.sync();
    assert_eq!(
        world.spawned(),
        [(ship.raw(), Ship::ID), (module.raw(), Module::ID)]
    );
    let drone = world.commands.spawn(DroneInit { heat: 3 });
    world.sync();
    assert_eq!(
        world.spawned(),
        [(drone.raw(), Drone::ID)],
        "this sync's alone"
    );
}

#[test]
fn spawned_leaves_out_an_entity_despawned_in_its_span() {
    let mut world = logged();
    let gone = world.commands.spawn(DroneInit { heat: 1 });
    world.commands.records().log.insert(gone, Log(7));
    world.commands.despawn(gone);
    let survivor = world.commands.spawn(DroneInit { heat: 2 });
    let stats = world.sync();
    assert_eq!(
        (stats.spawned, stats.despawned),
        (2, 1),
        "the stats count every spawn"
    );
    assert_eq!(world.despawned(), [gone.raw()]);
    assert_eq!(world.spawned(), [(survivor.raw(), Drone::ID)]);
    assert!(!world.entities.is_live(gone.raw()));
    assert_eq!(taken(&mut world), [], "it had no row as the sync found it");
}

#[test]
fn an_untouched_sync_empties_spawned_and_despawned() {
    let (mut world, ship) = fleet();
    world.commands.despawn(ship);
    world.commands.spawn(DroneInit { heat: 3 });
    world.sync();
    assert_eq!((world.spawned().len(), world.despawned().len()), (1, 1));
    world.sync();
    assert_eq!((world.spawned().len(), world.despawned().len()), (0, 0));
}

#[test]
fn begin_tick_empties_spawned_and_despawned() {
    let (mut world, ship) = fleet();
    world.commands.despawn(ship);
    world.commands.spawn(DroneInit { heat: 3 });
    world.sync();
    world.begin_tick(Tick::new(2));
    assert_eq!((world.spawned().len(), world.despawned().len()), (0, 0));
}

/// A fleet whose three first entities have a log line each, ten times their ID.
fn logged() -> World {
    let (mut world, _) = fleet();
    for raw in 1..=3 {
        let id = EntityId::new(raw).unwrap();
        world
            .commands
            .records()
            .log
            .insert(id, Log(u32::try_from(raw * 10).unwrap()));
    }
    world.sync();
    world
}

fn taken(world: &mut World) -> Vec<(u64, Log)> {
    world
        .records
        .log
        .take_despawned()
        .map(|(id, log)| (id.get(), log))
        .collect()
}

#[test]
fn a_kept_column_hands_over_its_despawned_values() {
    let mut world = logged();
    world.commands.despawn(EntityId::new(3).unwrap());
    world.commands.despawn(EntityId::new(1).unwrap());
    world.sync();
    assert_eq!(
        taken(&mut world),
        [(1, Log(10)), (3, Log(30))],
        "in ID order"
    );
    assert_eq!(rows(&world.records.log), [(2, Log(20))]);
    world.commands.despawn(EntityId::new(2).unwrap());
    world.sync();
    assert_eq!(taken(&mut world), [(2, Log(20))]);
    // Five runs, past the drains: six scattered despawns and a plain removal, through one
    // `extract_if` an array.
    let mut world = started();
    for heat in 1..=12 {
        let drone = world.commands.spawn(DroneInit { heat });
        let line = Log(u32::try_from(heat * 10).unwrap());
        world.commands.records().log.insert(drone, line);
    }
    world.sync();
    for raw in [11, 1, 7, 3, 9, 5] {
        world.commands.despawn(EntityId::new(raw).unwrap());
    }
    world
        .commands
        .records()
        .log
        .remove(EntityId::new(4).unwrap());
    world.sync();
    let odd = [1, 3, 5, 7, 9, 11].map(|raw| (raw, Log(u32::try_from(raw * 10).unwrap())));
    assert_eq!(taken(&mut world), odd, "the despawned alone, in ID order");
    let even = [2, 6, 8, 10, 12].map(|raw| (raw, Log(u32::try_from(raw * 10).unwrap())));
    assert_eq!(rows(&world.records.log), even);
}

#[test]
fn a_restored_kept_column_hands_over_its_despawned_values() {
    let world = logged();
    let mut restored = World::restore(world.snapshot(), Tick::new(2)).unwrap();
    restored.commands.despawn(EntityId::new(1).unwrap());
    restored.sync();
    assert_eq!(
        taken(&mut restored),
        [(1, Log(10))],
        "restore marks the column keep again"
    );
}

#[test]
fn an_explicit_remove_is_not_kept() {
    let mut world = logged();
    world
        .commands
        .records()
        .log
        .remove(EntityId::new(2).unwrap());
    world.sync();
    assert_eq!(taken(&mut world), []);
    assert_eq!(world.records.log.len(), 2);
}

#[test]
fn a_row_removed_and_despawned_in_one_span_is_kept() {
    let mut world = logged();
    let id = EntityId::new(2).unwrap();
    world.commands.records().log.insert(id, Log(99));
    world.commands.records().log.remove(id);
    world.commands.despawn(id);
    let stats = world.sync();
    assert_eq!(
        taken(&mut world),
        [(2, Log(20))],
        "its value as the sync found it"
    );
    assert_eq!(stats.dropped, 2, "the span's other ops on the dead ID");
}

#[test]
#[should_panic(expected = "Records.log: a kept value is untaken")]
fn an_untaken_kept_value_panics_at_the_next_sync() {
    let mut world = logged();
    world.commands.despawn(EntityId::new(1).unwrap());
    world.sync();
    world.commands.spawn(DroneInit { heat: 1 });
    world.sync();
}

#[test]
#[should_panic(expected = "Records.log: a kept value is untaken")]
fn a_snapshot_with_kept_values_panics() {
    let mut world = logged();
    world.commands.despawn(EntityId::new(1).unwrap());
    world.sync();
    let _ = world.snapshot();
}

#[test]
#[should_panic(expected = "Records.log: a kept value is untaken")]
fn a_hash_with_kept_values_panics() {
    let mut world = logged();
    world.commands.despawn(EntityId::new(1).unwrap());
    world.sync();
    let _ = state_hash(&world);
}

#[test]
fn restore_refuses_a_counter_that_could_run_out() {
    let mut snapshot = fleet().0.snapshot();
    snapshot.entities.next = EntityId::new((1 << 63) + 1).unwrap();
    let error = World::restore(snapshot.clone(), Tick::new(2)).unwrap_err();
    assert_eq!(
        (error.column(), error.invariant(), error.id()),
        ("entities", Invariant::Counter, None)
    );
    snapshot.entities.next = EntityId::new(1 << 63).unwrap();
    assert!(World::restore(snapshot, Tick::new(2)).is_ok());
}

#[test]
#[should_panic(expected = "take_despawned on a column not marked keep")]
fn take_despawned_panics_on_a_column_not_kept() {
    let (mut world, _) = fleet();
    let _ = world.hulls.heat.take_despawned();
}

#[test]
fn scratch_is_cleared_at_each_use_and_skipped_by_snapshot() {
    let (mut world, _) = fleet();
    let before = world.snapshot();
    world.systems.draws.cleared().extend([1, 2, 3]);
    let capacity = world.systems.draws.cleared().capacity();
    assert!(capacity >= 3, "cleared, its capacity kept");
    assert_eq!(world.systems.draws.cleared().len(), 0);
    world.systems.draws.cleared().push(9);
    assert_eq!(world.snapshot(), before, "scratch is not state");
    let mut restored = World::restore(before, Tick::new(2)).unwrap();
    assert_eq!(
        restored.systems.draws.cleared().capacity(),
        0,
        "restore takes none"
    );
    assert_eq!(restored.check(), Ok(()));
}

#[test]
fn a_scratch_only_group_compiles() {
    let (mut world, _) = fleet();
    let sums = world.temps.sums.cleared();
    sums.push(4);
    assert_eq!(sums.len(), 1);
    let _: &mut TempsBatch = world.commands.temps();
    world.sync();
    assert_eq!(world.check(), Ok(()));
}

fn state_hash(world: &World) -> crate::StateHash {
    let mut c = crate::Canonicaliser::new();
    crate::Canonical::canon(world, &mut c);
    c.finish()
}

#[test]
fn the_hash_survives_snapshot_and_restore() {
    let (world, _) = fleet();
    let restored = World::restore(world.snapshot(), Tick::new(7)).unwrap();
    assert_eq!(state_hash(&restored), state_hash(&world));
    let hashes = |world: &World| world.column_hashes().collect::<Vec<_>>();
    assert_eq!(hashes(&restored), hashes(&world));
}

#[test]
#[should_panic(expected = "a hash with commands pending")]
fn a_hash_with_pending_commands_panics() {
    let (mut world, _) = fleet();
    world.commands.spawn(DroneInit { heat: 1 });
    let _ = state_hash(&world);
}

#[test]
fn the_hash_ignores_stamps_logs_and_scratch() {
    let (mut world, ship) = fleet();
    let before = state_hash(&world);
    world.begin_tick(Tick::new(5));
    world.systems.draws.cleared().extend([1, 2]);
    if let Some(mut heat) = world.hulls.heat.get_mut(ship.raw()) {
        heat.0 += 0;
    }
    world.commands.hulls().flagship.remove(ship);
    world.sync();
    world.commands.hulls().flagship.insert(ship, Flagship);
    world.sync();
    assert_eq!(
        world.hulls.flagship.removed_since(Tick::new(4)),
        [ship.raw()]
    );
    assert_eq!(
        state_hash(&world),
        before,
        "a stamp, a logged removal and scratch move nothing"
    );
}

#[test]
fn column_hashes_name_the_column_that_differs() {
    let (world, ship) = fleet();
    let (mut other, _) = fleet();
    *other.hulls.heat.get_mut(ship.raw()).unwrap() = Heat(301);
    let differ: Vec<&str> = world
        .column_hashes()
        .zip(other.column_hashes())
        .filter(|(a, b)| a != b)
        .map(|(a, _)| a.0)
        .collect();
    assert_eq!(differ, ["Hulls.heat"]);
    assert_ne!(state_hash(&world), state_hash(&other));
    let names: Vec<&str> = world.column_hashes().map(|(name, _)| name).collect();
    assert_eq!(&names[..3], ["entities", "Hulls.heat", "Hulls.armour"]);
}

/// The design review's finding 1: the macros expand in the game's crate, whose `clippy.toml` bans
/// `Column::buffer_bytes`, the change readers and the collections' `capacity` (R4.28), so their
/// bodies call none of them by method; `__private`'s forwarders reach them from inside the store.
#[test]
fn the_macros_call_no_method_the_game_bans() {
    for (file, text) in [
        ("world.rs", include_str!("../world.rs")),
        ("world/groups.rs", include_str!("groups.rs")),
        ("world/attach.rs", include_str!("attach.rs")),
    ] {
        let start = text
            .find("macro_rules!")
            .expect("each file declares a macro");
        let bodies = &text[start..];
        for banned in [
            ".buffer_bytes()",
            ".changed_since(",
            ".removed_since(",
            ".untouched_since(",
            ".capacity()",
        ] {
            assert!(!bodies.contains(banned), "{file}'s macros call {banned}");
        }
    }
}
