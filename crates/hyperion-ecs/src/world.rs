//! The world: `world!`, which writes the session's `World` and `Commands` over the groups
//! `columns!` declares, and what the macros' expansions call (G02 Design notes 3, 9, 10 and 14).
//!
//! Structural changes are queued in `Commands` and applied at named syncs, points of game time
//! (R2.8): `World::sync` closes the despawn set, applies it and the spawns to the live table, then
//! each group's batches, in declaration order. A sync with nothing queued costs one branch.

mod groups;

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
    use crate::{
        Column, ColumnSnapshot, Entities, EntitiesSnapshot, EntityAllocator, EntityId, Id, KindId,
        RestoreError, StructuralBatch, SyncStats, Tick,
    };

    /// A group of columns, as `columns!` implements it: its part of every step of the world.
    pub trait ColumnSet: Default {
        /// The group's queued changes.
        type Batch: Default + std::fmt::Debug;
        /// The group's rows as plain data.
        type Snapshot;

        /// Starts a tick in every column.
        fn begin_tick(&mut self, now: Tick);

        /// Applies the group's batch and the closed despawn set at a sync.
        fn apply(
            &mut self,
            batch: &mut Self::Batch,
            despawned: &[EntityId],
            live: &Entities,
            stats: &mut SyncStats,
        );

        /// Checks I1 to I4 in every column.
        ///
        /// # Errors
        ///
        /// The first invariant a column breaks.
        fn check(&self, live: &Entities) -> Result<(), RestoreError>;

        /// The group's rows, copied.
        fn snapshot(&self) -> Self::Snapshot;

        /// The group a snapshot saved, checked against the restored live table, stamped `now`.
        ///
        /// # Errors
        ///
        /// The first invariant a column breaks.
        fn restore(
            snapshot: Self::Snapshot,
            now: Tick,
            live: &Entities,
        ) -> Result<Self, RestoreError>;

        /// The bytes the group's buffers reserve.
        fn buffer_bytes(&self) -> u64;

        /// The bytes the group's batch reserves.
        fn batch_bytes(batch: &Self::Batch) -> u64;
    }

    /// The handle to `raw`, unchecked: `Commands::spawn`'s, which allocated it (R2.10).
    #[must_use]
    pub const fn mint<K>(raw: EntityId) -> Id<K> {
        Id::mint(raw)
    }

    /// The kind numbered `n`, as `world!` declares it.
    #[must_use]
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
                assert!(numbers[i] != numbers[j], "two kinds share a number");
                j += 1;
            }
            i += 1;
        }
    }

    /// An empty live table, for a new world.
    #[must_use]
    pub const fn entities() -> Entities {
        Entities::new()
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
    pub fn apply<T>(
        column: &mut Column<T>,
        batch: &mut StructuralBatch<T>,
        despawned: &[EntityId],
        live: &Entities,
        stats: &mut SyncStats,
    ) {
        column.apply(batch, despawned, live, stats);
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

    /// The live table's part of a sync (G02 Design notes 9 and 10): the queued despawns sorted,
    /// deduplicated and closed, their dead IDs (neither live nor spawned in this span) dropped and
    /// counted, into `despawned`; then the spawns appended and the despawned removed.
    pub fn sync_entities(
        entities: &mut Entities,
        spawns: &mut Vec<(EntityId, KindId)>,
        despawns: &mut Vec<EntityId>,
        despawned: &mut Vec<EntityId>,
        stats: &mut SyncStats,
    ) {
        despawned.clear();
        despawned.append(despawns);
        despawned.sort_unstable();
        despawned.dedup();
        let queued = despawned.len();
        despawned.retain(|id| {
            entities.is_live(*id) || spawns.binary_search_by_key(id, |spawn| spawn.0).is_ok()
        });
        stats.dropped += crate::column::count(queued - despawned.len());
        stats.spawned += crate::column::count(spawns.len());
        stats.despawned += crate::column::count(despawned.len());
        entities.apply(spawns, despawned);
        spawns.clear();
    }

    /// The live table's checks: I1, I2, I4, I6 and I7 (G02 Design note 4).
    ///
    /// # Errors
    ///
    /// The first invariant the table breaks, as "entities".
    pub fn check_entities(
        entities: &Entities,
        counter: &EntityAllocator,
        declared: &[KindId],
    ) -> Result<(), RestoreError> {
        entities.check(counter, declared)
    }

    /// A column's rows as plain data.
    #[must_use]
    pub fn snapshot<T: Clone>(column: &Column<T>) -> ColumnSnapshot<T> {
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
    ) -> Result<Column<T>, RestoreError> {
        Column::restore(snapshot, now, name, Some(live))
    }

    /// The live table and counter as plain data.
    #[must_use]
    pub fn snapshot_entities(entities: &Entities, counter: &EntityAllocator) -> EntitiesSnapshot {
        entities.snapshot(counter)
    }

    /// The live table and counter a snapshot saved.
    ///
    /// # Errors
    ///
    /// The first invariant broken, as "entities".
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
    pub fn entities_bytes(entities: &Entities) -> u64 {
        entities.rows.buffer_bytes()
    }
}

/// Declares the session's world over its kinds and groups: `World`, `Commands` and the world's
/// snapshot, named in the call (the snapshot with the caller's attributes), the [`Kind`] impls with
/// the numbers given, asserted distinct, and the world's steps, each over the groups in
/// declaration order, which is output (G02 Design note 14).
///
/// A group's line names its field and its `columns!` type; `Commands` hands each group's batch out
/// through an accessor of the field's name, which marks the commands touched. It writes `World`
/// (`Debug`, `Default`), `Commands` (`Debug`) and the snapshot (`Debug`, `Clone`, `PartialEq`, and
/// the caller's attributes); it reserves the fields and methods `commands`, `entities`, `spawn`,
/// `despawn` and `allocator`, and the kinds' marker types must be in scope by their names.
///
/// ```
/// #[derive(Clone, Copy, Debug, PartialEq)]
/// pub struct Heat(pub f64);
///
/// hyperion_ecs::columns! {
///     pub struct Thermal {
///         batch ThermalBatch;
///         snapshot ThermalSnapshot;
///         heat: Heat,
///     }
/// }
///
/// /// The kinds, marker types of the game's.
/// pub enum Ship {}
///
/// hyperion_ecs::world! {
///     pub struct World;
///     commands Commands;
///     snapshot WorldSnapshot;
///     kinds { Ship = 1 }
///     groups { thermal: Thermal }
/// }
///
/// struct ShipInit {
///     heat: f64,
/// }
///
/// impl hyperion_ecs::Init<Commands> for ShipInit {
///     type Kind = Ship;
///     fn queue(self, id: hyperion_ecs::Id<Ship>, commands: &mut Commands) {
///         let ShipInit { heat } = self;
///         commands.thermal().heat.insert(id, Heat(heat));
///     }
/// }
///
/// let mut world = World::new();
/// world.begin_tick(hyperion_ecs::Tick::new(1));
/// let ship = world.commands.spawn(ShipInit { heat: 290.0 });
/// assert!(world.thermal.heat.get(ship.raw()).is_none(), "visible from the next sync");
/// world.sync();
/// assert_eq!(world.thermal.heat.get(ship.raw()), Some(&Heat(290.0)));
/// ```
///
/// Two kinds may not share a number (`kinds_sharing_a_number_fail_to_compile`): the example above
/// with a second kind numbered 1.
///
/// ```compile_fail
/// #[derive(Clone, Copy, Debug, PartialEq)]
/// pub struct Heat(pub f64);
///
/// hyperion_ecs::columns! {
///     pub struct Thermal {
///         batch ThermalBatch;
///         snapshot ThermalSnapshot;
///         heat: Heat,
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
        groups { $( $(#[$gmeta:meta])* $field:ident : $group:ty ),* $(,)? }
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

            /// Spawns an entity of `I`'s kind: allocates its ID, records its kind and queues its
            /// values; it is visible from the next sync.
            pub fn spawn<I: $crate::Init<Self>>(&mut self, init: I) -> $crate::Id<I::Kind> {
                let raw = self.allocator.allocate();
                self.spawns.push((raw, <I::Kind as $crate::Kind>::ID));
                self.touched = true;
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

            /// An empty world at tick 0.
            #[must_use]
            pub fn new() -> Self {
                $world {
                    $( $field: ::std::default::Default::default(), )*
                    commands: $commands::resumed($crate::EntityAllocator::new()),
                    entities: $crate::__private::entities(),
                    despawned: ::std::vec::Vec::new(),
                }
            }

            /// Starts tick `now`: every column's stamps from now on, its removal log emptied, and
            /// the last sync's despawned set (R1.4, R2.3).
            ///
            /// # Panics
            ///
            /// If `now` is not after the world's tick.
            pub fn begin_tick(&mut self, now: $crate::Tick) {
                $crate::__private::begin_tick_entities(&mut self.entities, now);
                $( $crate::__private::ColumnSet::begin_tick(&mut self.$field, now); )*
                self.despawned.clear();
            }

            /// Applies the queued changes at one of R2.8's syncs.
            ///
            /// The despawn set closed, sorted and applied with the spawns to the live table, then
            /// each group's batch, in declaration order. An untouched `Commands` costs one branch.
            pub fn sync(&mut self) -> $crate::SyncStats {
                if !self.commands.touched {
                    self.despawned.clear();
                    return $crate::SyncStats::default();
                }
                let mut stats = $crate::SyncStats::default();
                $crate::__private::sync_entities(
                    &mut self.entities,
                    &mut self.commands.spawns,
                    &mut self.commands.despawns,
                    &mut self.despawned,
                    &mut stats,
                );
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

            /// The last sync's despawns, closed and sorted (R2.7); emptied by every sync and by
            /// `begin_tick`.
            #[must_use]
            pub fn despawned(&self) -> &[$crate::EntityId] {
                &self.despawned
            }

            /// The world's state, between ticks: each column's `ids` and `values`, the live table and
            /// the counter; no stamps, logs or indexes (G02 Design note 15).
            ///
            /// # Panics
            ///
            /// If commands are pending (a batch taken, a spawn or a despawn since the last sync): a
            /// snapshot is taken between ticks.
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
                $( let $field = <$group as $crate::__private::ColumnSet>::restore($field, now, &entities)?; )*
                ::std::result::Result::Ok($world {
                    $( $field, )*
                    commands: $commands::resumed(allocator),
                    entities,
                    despawned: ::std::vec::Vec::new(),
                })
            }

            /// The bytes every buffer of the world reserves, for tests; banned in the game (R4.28).
            #[must_use]
            pub fn buffer_bytes(&self) -> u64 {
                $crate::__private::entities_bytes(&self.entities)
                    + $crate::__private::vec_bytes(&self.despawned)
                    + $crate::__private::vec_bytes(&self.commands.spawns)
                    + $crate::__private::vec_bytes(&self.commands.despawns)
                    $( + $crate::__private::ColumnSet::buffer_bytes(&self.$field) )*
                    $( + <$group as $crate::__private::ColumnSet>::batch_bytes(&self.commands.$field) )*
            }

            /// Checks every invariant restore checks (G02 Design note 4).
            ///
            /// # Errors
            ///
            /// The first invariant broken, naming its column.
            pub fn check(&self) -> ::std::result::Result<(), $crate::RestoreError> {
                $crate::__private::check_entities(&self.entities, &self.commands.allocator, Self::KINDS)?;
                $( $crate::__private::ColumnSet::check(&self.$field, &self.entities)?; )*
                ::std::result::Result::Ok(())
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
