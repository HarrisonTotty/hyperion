//! The world: `world!`, which writes the session's `World` and `Commands` over the groups
//! `columns!` declares, and what the macros' expansions call (G02 Design notes 3, 9, 10 and 14).
//!
//! Structural changes are queued in `Commands` and applied at named syncs, points of game time
//! (R2.8): `World::sync` closes the despawn set, applies it and the spawns to the live table, then
//! each group's batches, in declaration order. A sync with nothing queued costs one branch.

mod attach;
mod groups;

pub use attach::Attach;

use crate::entity::{Id, Kind};

/// What a spawner chooses for a new entity of kind `Self::Kind`: `Commands::spawn` allocates its
/// ID and calls `queue`, which queues the entity's values into the commands' batches.
///
/// A plan destructures `self` in `queue` (`let ShipInit { motion } = self;`), so a forgotten
/// field fails to compile (G02 Design note 10).
pub trait Init<C> {
    /// The kind spawned.
    type Kind: Kind;

    /// Queues the new entity's values; the entity is visible from the next sync.
    fn queue(self, id: Id<Self::Kind>, commands: &mut C);
}

/// What the macros' expansions call, and nothing else may (G02 Provides).
#[doc(hidden)]
pub mod __private {
    pub use super::attach::take_spawned;
    pub use crate::relation::{NotARelation, RelationSteps};
    use crate::{
        Canonical, Column, ColumnSnapshot, Entities, EntitiesSnapshot, EntityAllocator, EntityId,
        Id, KindId, RestoreError, Scratch, StateHash, StructuralBatch, SyncStats, Tick,
    };

    /// A group of columns, as `columns!` implements it: its part of every step of the world.
    pub trait ColumnSet: Sized {
        /// The group's queued changes.
        type Batch: Default + std::fmt::Debug;
        /// The group's rows as plain data.
        type Snapshot;

        /// The group with no rows, for a new world.
        fn empty() -> Self;

        /// Starts a tick in every column.
        fn begin_tick(&mut self, now: Tick);

        /// Applies the group's batch and the closed despawn set at a sync.
        ///
        /// # Panics
        ///
        /// If a `keep` column still holds a value.
        fn apply(
            &mut self,
            batch: &mut Self::Batch,
            despawned: &[EntityId],
            live: &Entities,
            stats: &mut SyncStats,
        );

        /// Checks I1 to I4 in every column, and I5 to I7 in every relation, each target below the
        /// counter's `next` ID.
        ///
        /// # Errors
        ///
        /// The first invariant a column breaks.
        fn check(&self, live: &Entities, next: EntityId) -> Result<(), RestoreError>;

        /// The group's rows, copied.
        ///
        /// # Panics
        ///
        /// If a `keep` column still holds a value.
        fn snapshot(&self) -> Self::Snapshot;

        /// The group a snapshot saved, checked against the restored live table and the counter's
        /// `next` ID, stamped `now`.
        ///
        /// # Errors
        ///
        /// The first invariant a column breaks.
        fn restore(
            snapshot: Self::Snapshot,
            now: Tick,
            live: &Entities,
            next: EntityId,
        ) -> Result<Self, RestoreError>;

        /// The bytes the group's buffers reserve.
        fn buffer_bytes(&self) -> u64;

        /// The bytes the group's batch reserves.
        fn batch_bytes(batch: &Self::Batch) -> u64;

        /// Each column's subhash and name, in declaration order.
        ///
        /// # Panics
        ///
        /// If a `keep` column or relation still holds a value.
        fn column_hashes(&self) -> impl Iterator<Item = (&'static str, StateHash)>;

        /// Adds to `despawns` the sources of every `Cascade` relation that name a target among its
        /// first `sorted`, by the index as the sync found it or by an insert queued in `batch`.
        ///
        /// # Panics
        ///
        /// If `sorted` exceeds the length of `despawns`.
        fn cascade(&self, batch: &Self::Batch, despawns: &mut Vec<EntityId>, sorted: usize);

        /// Refuses a despawned target of a `Forbid` relation that a source outliving the sync
        /// names, before any group applies.
        ///
        /// # Panics
        ///
        /// If a source that outlives the sync names a despawned target by a `Forbid` relation.
        fn forbid(&self, despawned: &[EntityId]);
    }

    /// The handle to `raw`, unchecked: `Commands::spawn`'s, which allocated it (R2.10).
    #[must_use]
    pub const fn mint<K>(raw: EntityId) -> Id<K> {
        Id::mint(raw)
    }

    /// The kind numbered `n`, as `world!` declares it.
    #[must_use]
    #[inline]
    pub const fn kind(n: u16) -> KindId {
        KindId::new(n)
    }

    /// Fails to compile (a panic in a constant) if two kinds share a number.
    ///
    /// # Panics
    ///
    /// If two of `numbers` are equal.
    pub const fn distinct(numbers: &[u16]) {
        let mut i = 0;
        while i < numbers.len() {
            let mut j = i + 1;
            while j < numbers.len() {
                assert!(
                    numbers[i] != numbers[j],
                    "two kinds, or two variants, share a number"
                );
                j += 1;
            }
            i += 1;
        }
    }

    /// An empty live table, for a new world.
    #[must_use]
    #[inline]
    pub const fn entities() -> Entities {
        Entities::new()
    }

    /// An empty column, marked `=> keep` if `keep`.
    #[must_use]
    pub fn column<T>(keep: bool) -> Column<T> {
        if keep {
            Column::keeping()
        } else {
            Column::new()
        }
    }

    /// A column's subhash: its row count, then each row's ID and value.
    ///
    /// # Panics
    ///
    /// If the column is marked `keep` and still holds a value, naming `name`.
    #[must_use]
    pub fn column_hash<T: Canonical>(column: &Column<T>, name: &str) -> StateHash {
        column.assert_taken(name);
        crate::canon::column_hash(column)
    }

    /// The live table's subhash.
    #[must_use]
    #[inline]
    pub fn entities_hash(entities: &Entities) -> StateHash {
        crate::canon::column_hash(&entities.rows)
    }

    /// The bytes a column reserves: the expansion's own path to `Column::buffer_bytes`, which the
    /// game bans by name (R4.28).
    #[must_use]
    pub fn column_bytes<T>(column: &Column<T>) -> u64 {
        column.buffer_bytes()
    }

    /// The bytes a group's scratch reserves.
    #[must_use]
    pub fn scratch_bytes<T>(scratch: &Scratch<T>) -> u64 {
        scratch.buffer_bytes()
    }

    /// A column's start of a tick.
    pub fn begin_tick<T>(column: &mut Column<T>, now: Tick) {
        column.begin_tick(now);
    }

    /// The live table's start of a tick, which holds the world's tick.
    ///
    /// # Panics
    ///
    /// If `now` is not after the table's tick.
    #[inline]
    pub fn begin_tick_entities(entities: &mut Entities, now: Tick) {
        let last = entities.rows.now;
        assert!(
            now > last,
            "begin_tick({now:?}) at {last:?}: a tick must follow the last"
        );
        entities.rows.begin_tick(now);
    }

    /// A column's part of a sync: its batch and the closed despawn set, against the live table
    /// after the sync.
    ///
    /// # Panics
    ///
    /// If the column, `name`, is marked `=> keep` and still holds a value.
    pub fn apply<T>(
        column: &mut Column<T>,
        batch: &mut StructuralBatch<T>,
        despawned: &[EntityId],
        live: &Entities,
        stats: &mut SyncStats,
        name: &str,
    ) {
        column.apply(batch, despawned, live, stats, name);
    }

    /// A column's I1 to I4, named `column`.
    ///
    /// # Errors
    ///
    /// The first invariant the column breaks.
    pub fn check<T>(
        column: &Column<T>,
        name: &'static str,
        live: &Entities,
    ) -> Result<(), RestoreError> {
        column.check(name, Some(live))
    }

    /// Whether `id` is live or spawned in this span: a despawn of anything else names a dead ID.
    fn live_or_spawned(entities: &Entities, spawns: &[(EntityId, KindId)], id: EntityId) -> bool {
        entities.is_live(id) || spawns.binary_search_by_key(&id, |spawn| spawn.0).is_ok()
    }

    /// The queued despawns sorted and deduplicated, their dead IDs (neither live nor spawned in
    /// this span) dropped and counted, before the set is closed, so a despawn of a stale ID takes
    /// nothing (G02 Design note 10; spec:403-404; decide-5).
    pub fn live_despawns(
        entities: &Entities,
        spawns: &[(EntityId, KindId)],
        despawns: &mut Vec<EntityId>,
        stats: &mut SyncStats,
    ) {
        despawns.sort_unstable();
        despawns.dedup();
        let queued = despawns.len();
        despawns.retain(|&id| live_or_spawned(entities, spawns, id));
        stats.dropped += crate::column::count(queued - despawns.len());
    }

    /// Closes the live despawns, sorted and deduplicated by `live_despawns`, over the `Cascade`
    /// relations (G02 Design note 11; decide-5).
    ///
    /// Each round adds every source that names a target in the set, by the index as the sync found
    /// it or by an insert the span queued, if it is live or spawned in the span, then sorts and
    /// deduplicates; it ends when a round adds nothing. A sync with no despawn walks nothing.
    ///
    /// # Panics
    ///
    /// If `despawns` is not sorted and deduplicated, as `live_despawns` leaves it, or if `cascade`
    /// leaves `despawns` shorter than the round found it.
    pub fn close_despawns(
        despawns: &mut Vec<EntityId>,
        entities: &Entities,
        spawns: &[(EntityId, KindId)],
        mut cascade: impl FnMut(&mut Vec<EntityId>, usize),
    ) {
        assert!(
            despawns.is_sorted_by(|a, b| a < b),
            "close_despawns takes live_despawns' set, sorted and deduplicated"
        );
        if despawns.is_empty() {
            return;
        }
        loop {
            let before = despawns.len();
            cascade(despawns, before);
            despawns
                .extract_if(before.., |id| !live_or_spawned(entities, spawns, *id))
                .for_each(drop);
            despawns.sort_unstable();
            despawns.dedup();
            if despawns.len() == before {
                return;
            }
        }
    }

    /// The live table's part of a sync (G02 Design notes 9 and 10): the closed despawn set, sorted,
    /// into `despawned`; then the spawns appended and the despawned removed. The spawns stay queued
    /// for `take_spawned`.
    pub fn sync_entities(
        entities: &mut Entities,
        spawns: &[(EntityId, KindId)],
        despawns: &mut Vec<EntityId>,
        despawned: &mut Vec<EntityId>,
        stats: &mut SyncStats,
    ) {
        despawned.clear();
        despawned.append(despawns);
        stats.spawned += crate::column::count(spawns.len());
        stats.despawned += crate::column::count(despawned.len());
        entities.apply(spawns, despawned);
    }

    /// The live table's checks: I1, I2, I4, I6 and I7 (G02 Design note 4).
    ///
    /// # Errors
    ///
    /// The first invariant the table breaks, as "entities".
    #[inline]
    pub fn check_entities(
        entities: &Entities,
        counter: &EntityAllocator,
        declared: &[KindId],
    ) -> Result<(), RestoreError> {
        entities.check(counter, declared)
    }

    /// A column's rows as plain data.
    ///
    /// # Panics
    ///
    /// If the column, `name`, is marked `=> keep` and still holds a value.
    #[must_use]
    pub fn snapshot<T: Clone>(column: &Column<T>, name: &str) -> ColumnSnapshot<T> {
        column.assert_taken(name);
        column.snapshot()
    }

    /// The column a snapshot saved, checked against the restored live table and stamped `now`.
    ///
    /// # Errors
    ///
    /// The first invariant the rows break, naming `name`.
    pub fn restore<T>(
        snapshot: ColumnSnapshot<T>,
        now: Tick,
        name: &'static str,
        live: &Entities,
        keep: bool,
    ) -> Result<Column<T>, RestoreError> {
        let mut column = Column::restore(snapshot, now, name, Some(live))?;
        if keep {
            column.kept = Some(Vec::new());
        }
        Ok(column)
    }

    /// The live table and counter as plain data.
    #[must_use]
    #[inline]
    pub fn snapshot_entities(entities: &Entities, counter: &EntityAllocator) -> EntitiesSnapshot {
        entities.snapshot(counter)
    }

    /// The live table and counter a snapshot saved.
    ///
    /// # Errors
    ///
    /// The first invariant broken, as "entities".
    #[inline]
    pub fn restore_entities(
        snapshot: EntitiesSnapshot,
        now: Tick,
        declared: &[KindId],
    ) -> Result<(Entities, EntityAllocator), RestoreError> {
        Entities::restore(snapshot, now, declared)
    }

    /// The bytes a batch reserves.
    #[must_use]
    pub fn batch_bytes<T>(batch: &StructuralBatch<T>) -> u64 {
        crate::column::bytes(&batch.ops)
    }

    /// The bytes a vector reserves.
    #[must_use]
    pub fn vec_bytes<T>(v: &Vec<T>) -> u64 {
        crate::column::bytes(v)
    }

    /// The bytes the live table reserves.
    #[must_use]
    #[inline]
    pub fn entities_bytes(entities: &Entities) -> u64 {
        entities.rows.buffer_bytes()
    }
}

/// Declares the session's world over its kinds and groups: `World`, `Commands` and the world's
/// snapshot, named in the call (the snapshot with the caller's attributes), the [`Kind`] impls with
/// the numbers given, asserted distinct, and the world's steps, each over the groups in
/// declaration order, which is output (G02 Design note 14).
///
/// A group's line names its field and its `columns!` type, a bare identifier in scope (a `ty` or
/// `path` fragment cannot be followed by `for` in `macro_rules!`), and optionally the kinds it
/// attaches to (G02 Design note 10): `for [Ship, …]`, or `for craft`, a kind set from the
/// optional `sets { craft: [Ship, …] }` section, which needs a blanket `impl<K: Kind> Attach<K>`.
/// `Commands::spawn` queues each attached group's starting values, in declaration order, before
/// the spawner's; a group without `for` attaches to no kind. A set is a constant list of kinds,
/// `World::craft`.
///
/// `Commands` hands each group's batch out through an accessor of the field's name, which marks
/// the commands touched. It writes `World` (`Debug`, `Default`), `Commands` (`Debug`) and the
/// snapshot (`Debug`, `Clone`, `PartialEq`, and the caller's attributes). The kinds' marker types
/// and the groups' types must be in scope by their names. A group may not be named `commands`,
/// `entities`, `despawned` or `spawned` (`World`'s fields), nor `touched`, `spawns`, `despawns`,
/// `allocator`, `resumed`, `spawn` or `despawn` (`Commands`' fields and methods); a set may not
/// be named `KINDS` or as one of `World`'s methods (`new`, `begin_tick`, `sync`, `despawned`,
/// `spawned`, `snapshot`, `restore`, `buffer_bytes`, `column_hashes`, `check`).
///
/// ```
/// /// A body's heat, mK.
/// #[derive(Clone, Copy, Debug, PartialEq)]
/// pub struct Heat(pub i64);
///
/// hyperion_ecs::canonical! { Heat(mk) }
///
/// hyperion_ecs::columns! {
///     pub struct Thermal {
///         batch ThermalBatch;
///         snapshot ThermalSnapshot;
///         columns { heat: Heat }
///     }
/// }
///
/// /// The kinds, marker types of the game's.
/// #[derive(Debug)]
/// pub enum Ship {}
/// #[derive(Debug)]
/// pub enum Drone {}
///
/// /// Every craft starts at 290 K, whatever its kind.
/// impl<K: hyperion_ecs::Kind> hyperion_ecs::Attach<K> for Thermal {
///     fn attach(batch: &mut ThermalBatch, id: hyperion_ecs::Id<K>) {
///         batch.heat.insert(id, Heat(290_000));
///     }
/// }
///
/// hyperion_ecs::world! {
///     pub struct World;
///     commands Commands;
///     snapshot WorldSnapshot;
///     kinds { Ship = 1, Drone = 2 }
///     sets { craft: [Ship, Drone] }
///     groups { thermal: Thermal for craft }
/// }
///
/// struct ShipInit {
///     /// Its starting heat, mK.
///     heat_mk: i64,
/// }
///
/// impl hyperion_ecs::Init<Commands> for ShipInit {
///     type Kind = Ship;
///     fn queue(self, id: hyperion_ecs::Id<Ship>, commands: &mut Commands) {
///         let ShipInit { heat_mk } = self;
///         commands.thermal().heat.insert(id, Heat(heat_mk));
///     }
/// }
///
/// let mut world = World::new();
/// world.begin_tick(hyperion_ecs::Tick::new(1));
/// let ship = world.commands.spawn(ShipInit { heat_mk: 300_000 });
/// assert!(world.thermal.heat.get(ship.raw()).is_none(), "visible from the next sync");
/// world.sync();
/// assert_eq!(world.thermal.heat.get(ship.raw()), Some(&Heat(300_000)), "the spawner's insert wins");
/// assert_eq!(World::craft.len(), 2);
/// ```
///
/// Two kinds may not share a number (`kinds_sharing_a_number_fail_to_compile`): the example above
/// with a second kind numbered 1.
///
/// ```compile_fail
/// /// A body's heat, mK.
/// #[derive(Clone, Copy, Debug, PartialEq)]
/// pub struct Heat(pub i64);
///
/// hyperion_ecs::canonical! { Heat(mk) }
///
/// hyperion_ecs::columns! {
///     pub struct Thermal {
///         batch ThermalBatch;
///         snapshot ThermalSnapshot;
///         columns { heat: Heat }
///     }
/// }
///
/// pub enum Ship {}
/// pub enum Station {}
///
/// hyperion_ecs::world! {
///     pub struct World;
///     commands Commands;
///     snapshot WorldSnapshot;
///     kinds { Ship = 1, Station = 1 }
///     groups { thermal: Thermal }
/// }
/// ```
#[macro_export]
macro_rules! world {
    (
        $(#[$meta:meta])*
        $vis:vis struct $world:ident;
        $(#[$cmeta:meta])*
        commands $commands:ident;
        $(#[$smeta:meta])*
        snapshot $snapshot:ident;
        kinds { $( $kind:ident = $num:literal ),+ $(,)? }
        $( sets { $( $set:ident : [ $( $skind:ident ),* $(,)? ] ),* $(,)? } )?
        groups { $( $(#[$gmeta:meta])* $field:ident : $group:ident $( for $attach:tt )? ),* $(,)? }
    ) => {
        $(
            impl $crate::Kind for $kind {
                const ID: $crate::KindId = $crate::__private::kind($num);
                const NAME: &'static str = ::std::stringify!($kind);
            }
        )+

        const _: () = $crate::__private::distinct(&[$($num),+]);

        $(#[$meta])*
        #[derive(Debug)]
        $vis struct $world {
            $( $(#[$gmeta])* pub $field: $group, )*
            /// The changes queued for the next sync.
            pub commands: $commands,
            /// The live entities and their kinds.
            pub entities: $crate::Entities,
            despawned: ::std::vec::Vec<$crate::EntityId>,
            spawned: ::std::vec::Vec<($crate::EntityId, $crate::KindId)>,
        }

        $(#[$cmeta])*
        #[derive(Debug)]
        $vis struct $commands {
            $( $field: <$group as $crate::__private::ColumnSet>::Batch, )*
            touched: bool,
            spawns: ::std::vec::Vec<($crate::EntityId, $crate::KindId)>,
            despawns: ::std::vec::Vec<$crate::EntityId>,
            allocator: $crate::EntityAllocator,
        }

        #[doc = ::std::concat!("[`", ::std::stringify!($world), "`]'s state as plain data: the live table and counter, then each group's rows.")]
        $(#[$smeta])*
        #[derive(Debug, Clone, PartialEq)]
        $vis struct $snapshot {
            /// The live table and the ID counter.
            pub entities: $crate::EntitiesSnapshot,
            $(
                #[doc = ::std::concat!("The rows of the `", ::std::stringify!($field), "` group.")]
                pub $field: <$group as $crate::__private::ColumnSet>::Snapshot,
            )*
        }

        impl $commands {
            /// Empty commands over `allocator`.
            fn resumed(allocator: $crate::EntityAllocator) -> Self {
                $commands {
                    $( $field: ::std::default::Default::default(), )*
                    touched: false,
                    spawns: ::std::vec::Vec::new(),
                    despawns: ::std::vec::Vec::new(),
                    allocator,
                }
            }

            $(
                #[doc = ::std::concat!("The batch of the `", ::std::stringify!($field), "` group, to queue changes into.")]
                pub fn $field(&mut self) -> &mut <$group as $crate::__private::ColumnSet>::Batch {
                    self.touched = true;
                    &mut self.$field
                }
            )*

            /// Spawns an entity of `I`'s kind: allocates its ID, records its kind, queues each
            /// attached group's starting values in declaration order, then `I`'s; it is visible from
            /// the next sync.
            ///
            /// # Panics
            ///
            /// Past `u64::MAX` IDs, 5.8 × 10⁸ years at 10³ spawns a second: unreachable.
            pub fn spawn<I: $crate::Init<Self>>(&mut self, init: I) -> $crate::Id<I::Kind> {
                let raw = self.allocator.allocate();
                self.spawns.push((raw, <I::Kind as $crate::Kind>::ID));
                self.touched = true;
                $( $crate::__attach!($group, &mut self.$field, raw, I::Kind, $world, $($attach)?); )*
                let id = $crate::__private::mint(raw);
                init.queue(id, self);
                id
            }

            /// Queues the despawn of any entity; a dead one's is dropped at the sync.
            pub fn despawn(&mut self, id: impl ::std::convert::Into<$crate::EntityId>) {
                self.despawns.push(id.into());
                self.touched = true;
            }

            /// The ID counter, saved.
            #[must_use]
            pub fn allocator(&self) -> &$crate::EntityAllocator {
                &self.allocator
            }

        }

        impl $world {
            /// The kinds declared, by number.
            const KINDS: &'static [$crate::KindId] = &[$( $crate::__private::kind($num) ),+];

            $($(
                #[doc = ::std::concat!("The kind set `", ::std::stringify!($set), "`, which a group's line names with `for`.")]
                #[allow(non_upper_case_globals, reason = "a kind set keeps the name world! gives it")]
                pub const $set: &'static [$crate::KindId] = &[$( <$skind as $crate::Kind>::ID ),*];
            )*)?

            /// An empty world at tick 0.
            #[must_use]
            pub fn new() -> Self {
                $world {
                    $( $field: <$group as $crate::__private::ColumnSet>::empty(), )*
                    commands: $commands::resumed($crate::EntityAllocator::new()),
                    entities: $crate::__private::entities(),
                    despawned: ::std::vec::Vec::new(),
                    spawned: ::std::vec::Vec::new(),
                }
            }

            /// Starts tick `now`: every column's stamps from now on, its removal log emptied, and
            /// the last sync's despawned and spawned sets (R1.4, R2.3).
            ///
            /// # Panics
            ///
            /// If `now` is not after the world's tick.
            pub fn begin_tick(&mut self, now: $crate::Tick) {
                $crate::__private::begin_tick_entities(&mut self.entities, now);
                $( $crate::__private::ColumnSet::begin_tick(&mut self.$field, now); )*
                self.despawned.clear();
                self.spawned.clear();
            }

            /// Applies the queued changes at one of R2.8's syncs.
            ///
            /// The queued despawns' dead IDs dropped and counted, the rest closed over the `Cascade`
            /// relations, sorted and applied with the spawns to the live table, then each group's
            /// batch, in declaration order. An untouched `Commands` costs one branch.
            ///
            /// # Panics
            ///
            /// If a `Forbid` relation's target is despawned while a source that outlives the sync
            /// names it, or a `keep` column or relation still holds a value.
            pub fn sync(&mut self) -> $crate::SyncStats {
                if !self.commands.touched {
                    self.despawned.clear();
                    self.spawned.clear();
                    return $crate::SyncStats::default();
                }
                let mut stats = $crate::SyncStats::default();
                $crate::__private::live_despawns(
                    &self.entities,
                    &self.commands.spawns,
                    &mut self.commands.despawns,
                    &mut stats,
                );
                $crate::__private::close_despawns(
                    &mut self.commands.despawns,
                    &self.entities,
                    &self.commands.spawns,
                    |despawns, sorted| {
                        $( $crate::__private::ColumnSet::cascade(&self.$field, &self.commands.$field, despawns, sorted); )*
                    },
                );
                $crate::__private::sync_entities(
                    &mut self.entities,
                    &self.commands.spawns,
                    &mut self.commands.despawns,
                    &mut self.despawned,
                    &mut stats,
                );
                $crate::__private::take_spawned(&mut self.spawned, &mut self.commands.spawns, &self.despawned);
                $( $crate::__private::ColumnSet::forbid(&self.$field, &self.despawned); )*
                $(
                    $crate::__private::ColumnSet::apply(
                        &mut self.$field,
                        &mut self.commands.$field,
                        &self.despawned,
                        &self.entities,
                        &mut stats,
                    );
                )*
                self.commands.touched = false;
                stats
            }

            /// The last sync's despawns, closed and sorted (R2.7), its span's own spawns included;
            /// emptied by every sync and by `begin_tick`.
            #[must_use]
            pub fn despawned(&self) -> &[$crate::EntityId] {
                &self.despawned
            }

            /// The last sync's spawns live after it, with their kinds, in ID order: one despawned in
            /// its own span is in `despawned` alone; emptied by every sync and by `begin_tick`.
            #[must_use]
            pub fn spawned(&self) -> &[($crate::EntityId, $crate::KindId)] {
                &self.spawned
            }

            /// The world's state, between ticks: each column's `ids` and `values`, the live table and
            /// the counter; no stamps, logs or indexes (G02 Design note 15).
            ///
            /// # Panics
            ///
            /// If commands are pending (a batch taken, a spawn or a despawn since the last sync): a
            /// snapshot is taken between ticks; or if a `keep` column still holds a value.
            #[must_use]
            pub fn snapshot(&self) -> $snapshot {
                ::std::assert!(!self.commands.touched, "a snapshot with commands pending: take it between ticks");
                $snapshot {
                    entities: $crate::__private::snapshot_entities(&self.entities, &self.commands.allocator),
                    $( $field: $crate::__private::ColumnSet::snapshot(&self.$field), )*
                }
            }

            /// The world a snapshot saved, at tick `now`.
            ///
            /// I1 to I7 are checked, every row stamped `now`, a quarter of headroom reserved and
            /// the counter resumed (G02 Design note 15); a stale handle in a value is accepted
            /// (R2.10).
            ///
            /// # Errors
            ///
            /// The first invariant the snapshot breaks, naming its column.
            pub fn restore(
                snapshot: $snapshot,
                now: $crate::Tick,
            ) -> ::std::result::Result<Self, $crate::RestoreError> {
                let $snapshot { entities, $( $field, )* } = snapshot;
                let (entities, allocator) = $crate::__private::restore_entities(entities, now, Self::KINDS)?;
                $( let $field = <$group as $crate::__private::ColumnSet>::restore($field, now, &entities, allocator.next())?; )*
                ::std::result::Result::Ok($world {
                    $( $field, )*
                    commands: $commands::resumed(allocator),
                    entities,
                    despawned: ::std::vec::Vec::new(),
                    spawned: ::std::vec::Vec::new(),
                })
            }

            /// The bytes every buffer of the world reserves, for tests; banned in the game (R4.28).
            #[must_use]
            pub fn buffer_bytes(&self) -> u64 {
                $crate::__private::entities_bytes(&self.entities)
                    + $crate::__private::vec_bytes(&self.despawned)
                    + $crate::__private::vec_bytes(&self.spawned)
                    + $crate::__private::vec_bytes(&self.commands.spawns)
                    + $crate::__private::vec_bytes(&self.commands.despawns)
                    $( + $crate::__private::ColumnSet::buffer_bytes(&self.$field) )*
                    $( + <$group as $crate::__private::ColumnSet>::batch_bytes(&self.commands.$field) )*
            }

            /// Each column's subhash with its name, the live table's first (as "entities"), then
            /// each group's in declaration order: the column a failing replay diverges in.
            ///
            /// # Panics
            ///
            /// If a `keep` column or relation still holds a value, as the hash does.
            pub fn column_hashes(
                &self,
            ) -> impl ::std::iter::Iterator<Item = (&'static str, $crate::StateHash)> + '_ {
                let hashes = ::std::iter::once(("entities", $crate::__private::entities_hash(&self.entities)));
                $( let hashes = hashes.chain($crate::__private::ColumnSet::column_hashes(&self.$field)); )*
                hashes
            }

            /// Checks every invariant restore checks (G02 Design note 4).
            ///
            /// # Errors
            ///
            /// The first invariant broken, naming its column.
            pub fn check(&self) -> ::std::result::Result<(), $crate::RestoreError> {
                $crate::__private::check_entities(&self.entities, &self.commands.allocator, Self::KINDS)?;
                $( $crate::__private::ColumnSet::check(&self.$field, &self.entities, self.commands.allocator.next())?; )*
                ::std::result::Result::Ok(())
            }
        }

        /// The world's walk (G02 Design note 16): the live table's subhash, the counter, then
        /// every column's subhash in declaration order; stamps, logs and scratch stay out.
        impl $crate::Canonical for $world {
            /// Feeds the world's walk, taken between ticks, as a snapshot is.
            ///
            /// # Panics
            ///
            /// While commands are pending (a batch taken, a spawn or a despawn since the last sync):
            /// a spawn moves the counter before the sync and the batches stay out, so the hash would
            /// name a state no snapshot holds; or if a `keep` column still holds a value, for the same
            /// reason.
            fn canon(&self, c: &mut $crate::Canonicaliser) {
                ::std::assert!(!self.commands.touched, "a hash with commands pending: take it between ticks");
                c.word($crate::__private::entities_hash(&self.entities).get());
                c.word(self.commands.allocator.next().get());
                $(
                    for (_, hash) in $crate::__private::ColumnSet::column_hashes(&self.$field) {
                        c.word(hash.get());
                    }
                )*
            }
        }

        impl ::std::default::Default for $world {
            fn default() -> Self {
                $world::new()
            }
        }
    };
}

#[cfg(test)]
mod tests;
