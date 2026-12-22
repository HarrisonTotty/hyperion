//! `columns!`: a group of columns, its batch, its snapshot and its part of every step of the
//! world, written in the calling crate (G02 Design note 14; research Change 8).

/// Declares a group of columns: its struct of [`Column`](crate::Column)s, its batch struct of
/// [`StructuralBatch`](crate::StructuralBatch)es and its snapshot struct of
/// [`ColumnSnapshot`](crate::ColumnSnapshot)s, each named in the call (the snapshot with the
/// caller's attributes, the game's serde derives), and its part of each step of the world,
/// statically dispatched through `__private::ColumnSet`.
///
/// A gameplay plan owns a group in a file of its own and adds one line for it to `world!`. Its
/// sections, each optional, in this order: `columns { … }`, `relations { … }`, each a
/// [`RelationColumn`](crate::RelationColumn) whose type is a [`Relation`](crate::Relation), and
/// `scratch { … }`, a system's [`Scratch`](crate::Scratch) temporaries, which sync, snapshot,
/// restore, `check` and the hash skip; a column or a relation marked `=> keep` hands its
/// despawned values to `take_despawned` (G02 Design notes 10 and 14). It writes the group (`Debug`), the batch
/// (`Debug`, `Default`) and the snapshot (`Debug`, `Clone`, `PartialEq`, and the caller's
/// attributes), so every column's type is `Debug`, `Clone`, `PartialEq` and
/// [`Canonical`](crate::Canonical).
///
/// ```
/// /// A body's heat, mK.
/// #[derive(Clone, Copy, Debug, PartialEq)]
/// pub struct Heat(pub i64);
///
/// hyperion_ecs::canonical! { Heat(mk) }
///
/// hyperion_ecs::columns! {
///     /// The thermal columns.
///     pub struct Thermal {
///         batch ThermalBatch;
///         snapshot ThermalSnapshot;
///         columns {
///             /// Each body's heat, mK.
///             heat: Heat,
///             /// Each body's last heat, mK, handed over at its despawn.
///             last: Heat => keep,
///         }
///         scratch {
///             /// The heat flows a step computes, mK.
///             flows: hyperion_ecs::Scratch<i64>,
///         }
///     }
/// }
///
/// /// The hottest body's heat, mK.
/// fn hottest(thermal: &Thermal) -> Option<i64> {
///     thermal.heat.iter().map(|(_, heat)| heat.0).max()
/// }
/// ```
///
/// A [`Relation`](crate::Relation) in the `columns { }` section, which would have no index and no
/// policy, fails to compile (`a_relation_among_the_columns_fails_to_compile`):
///
/// ```compile_fail
/// use hyperion_ecs::{Id, OnTargetDespawn, Relation};
///
/// #[derive(Debug)]
/// pub enum Ship {}
/// #[derive(Clone, Copy, Debug, PartialEq)]
/// pub struct PartOf(Id<Ship>);
///
/// hyperion_ecs::canonical! { PartOf(ship) }
///
/// impl Relation for PartOf {
///     type Target = Ship;
///     const ON_TARGET_DESPAWN: OnTargetDespawn = OnTargetDespawn::Cascade;
///     fn target(self) -> Id<Ship> {
///         self.0
///     }
/// }
///
/// hyperion_ecs::columns! {
///     pub struct Hulls {
///         batch HullsBatch;
///         snapshot HullsSnapshot;
///         columns { part_of: PartOf }
///     }
/// }
///
/// hyperion_ecs::world! {
///     pub struct World;
///     commands Commands;
///     snapshot WorldSnapshot;
///     kinds { Ship = 1 }
///     groups { hulls: Hulls }
/// }
/// ```
#[macro_export]
macro_rules! columns {
    (@keep) => { false };
    (@keep keep) => { true };
    (
        $(#[$meta:meta])*
        $vis:vis struct $group:ident {
            batch $batch:ident;
            $(#[$smeta:meta])*
            snapshot $snapshot:ident;
            $( columns { $( $(#[$cmeta:meta])* $col:ident : $ty:ty $(=> $keep:ident)? ),* $(,)? } )?
            $( relations { $( $(#[$rmeta:meta])* $rel:ident : $rty:ty $(=> $rkeep:ident)? ),* $(,)? } )?
            $( scratch { $( $(#[$xmeta:meta])* $scr:ident : $sty:ty ),* $(,)? } )?
        }
    ) => {
        $($( const _: () = <$ty as $crate::__private::NotARelation<_>>::DECLARE_IT_IN_RELATIONS; )*)?

        $(#[$meta])*
        #[derive(Debug)]
        $vis struct $group {
            $($( $(#[$cmeta])* pub $col: $crate::Column<$ty>, )*)?
            $($( $(#[$rmeta])* pub $rel: $crate::RelationColumn<$rty>, )*)?
            $($( $(#[$xmeta])* pub $scr: $sty, )*)?
        }

        #[doc = ::std::concat!("The changes queued to [`", ::std::stringify!($group), "`]'s columns, applied at the next sync.")]
        #[derive(Debug, Default)]
        $vis struct $batch {
            $($(
                #[doc = ::std::concat!("The changes queued to `", ::std::stringify!($col), "`.")]
                pub $col: $crate::StructuralBatch<$ty>,
            )*)?
            $($(
                #[doc = ::std::concat!("The changes queued to `", ::std::stringify!($rel), "`.")]
                pub $rel: $crate::StructuralBatch<$rty>,
            )*)?
        }

        #[doc = ::std::concat!("[`", ::std::stringify!($group), "`]'s rows as plain data, for a snapshot.")]
        $(#[$smeta])*
        #[derive(Debug, Clone, PartialEq)]
        $vis struct $snapshot {
            $($(
                #[doc = ::std::concat!("The rows of `", ::std::stringify!($col), "`.")]
                pub $col: $crate::ColumnSnapshot<$ty>,
            )*)?
            $($(
                #[doc = ::std::concat!("The rows of `", ::std::stringify!($rel), "`.")]
                pub $rel: $crate::ColumnSnapshot<$rty>,
            )*)?
        }

        #[allow(unused_variables, reason = "a group without relations uses no argument of cascade or forbid, nor the counter, and one of scratch alone no step's")]
        impl $crate::__private::ColumnSet for $group {
            type Batch = $batch;
            type Snapshot = $snapshot;

            fn empty() -> Self {
                $group {
                    $($( $col: $crate::__private::column($crate::columns!(@keep $($keep)?)), )*)?
                    $($( $rel: $crate::__private::RelationSteps::empty($crate::columns!(@keep $($rkeep)?)), )*)?
                    $($( $scr: ::std::default::Default::default(), )*)?
                }
            }

            fn begin_tick(&mut self, now: $crate::Tick) {
                $($( $crate::__private::begin_tick(&mut self.$col, now); )*)?
                $($( $crate::__private::RelationSteps::begin_tick(&mut self.$rel, now); )*)?
            }

            fn apply(
                &mut self,
                batch: &mut $batch,
                despawned: &[$crate::EntityId],
                live: &$crate::Entities,
                stats: &mut $crate::SyncStats,
            ) {
                $($(
                    $crate::__private::apply(
                        &mut self.$col,
                        &mut batch.$col,
                        despawned,
                        live,
                        stats,
                        ::std::concat!(::std::stringify!($group), ".", ::std::stringify!($col)),
                    );
                )*)?
                $($(
                    $crate::__private::RelationSteps::apply(&mut self.$rel, &mut batch.$rel, despawned, live, stats, ::std::concat!(::std::stringify!($group), ".", ::std::stringify!($rel)));
                )*)?
            }

            fn cascade(&self, batch: &$batch, despawns: &mut ::std::vec::Vec<$crate::EntityId>, sorted: usize) {
                $($( $crate::__private::RelationSteps::cascade(&self.$rel, &batch.$rel, despawns, sorted); )*)?
            }

            fn forbid(&self, despawned: &[$crate::EntityId]) {
                $($( $crate::__private::RelationSteps::forbid(&self.$rel, despawned, ::std::concat!(::std::stringify!($group), ".", ::std::stringify!($rel))); )*)?
            }

            fn check(&self, live: &$crate::Entities, next: $crate::EntityId) -> ::std::result::Result<(), $crate::RestoreError> {
                $($(
                    $crate::__private::check(
                        &self.$col,
                        ::std::concat!(::std::stringify!($group), ".", ::std::stringify!($col)),
                        live,
                    )?;
                )*)?
                $($( $crate::__private::RelationSteps::check(&self.$rel, ::std::concat!(::std::stringify!($group), ".", ::std::stringify!($rel)), live, next)?; )*)?
                ::std::result::Result::Ok(())
            }

            fn snapshot(&self) -> $snapshot {
                $snapshot {
                    $($(
                        $col: $crate::__private::snapshot(
                            &self.$col,
                            ::std::concat!(::std::stringify!($group), ".", ::std::stringify!($col)),
                        ),
                    )*)?
                    $($( $rel: $crate::__private::RelationSteps::snapshot(&self.$rel, ::std::concat!(::std::stringify!($group), ".", ::std::stringify!($rel))), )*)?
                }
            }

            fn restore(
                snapshot: $snapshot,
                now: $crate::Tick,
                live: &$crate::Entities,
                next: $crate::EntityId,
            ) -> ::std::result::Result<Self, $crate::RestoreError> {
                let $snapshot { $($( $col, )*)? $($( $rel, )*)? } = snapshot;
                ::std::result::Result::Ok($group {
                    $($(
                        $col: $crate::__private::restore(
                            $col,
                            now,
                            ::std::concat!(::std::stringify!($group), ".", ::std::stringify!($col)),
                            live,
                            $crate::columns!(@keep $($keep)?),
                        )?,
                    )*)?
                    $($(
                        $rel: $crate::__private::RelationSteps::restore($rel, now, ::std::concat!(::std::stringify!($group), ".", ::std::stringify!($rel)), live, next, $crate::columns!(@keep $($rkeep)?))?,
                    )*)?
                    $($( $scr: ::std::default::Default::default(), )*)?
                })
            }

            fn buffer_bytes(&self) -> u64 {
                0 $($( + $crate::__private::column_bytes(&self.$col) )*)?
                    $($( + $crate::__private::RelationSteps::buffer_bytes(&self.$rel) )*)?
                    $($( + $crate::__private::scratch_bytes(&self.$scr) )*)?
            }

            fn batch_bytes(batch: &$batch) -> u64 {
                0 $($( + $crate::__private::batch_bytes(&batch.$col) )*)?
                    $($( + $crate::__private::batch_bytes(&batch.$rel) )*)?
            }

            fn column_hashes(&self) -> impl ::std::iter::Iterator<Item = (&'static str, $crate::StateHash)> {
                [$($(
                    (
                        ::std::concat!(::std::stringify!($group), ".", ::std::stringify!($col)),
                        $crate::__private::column_hash(&self.$col, ::std::concat!(::std::stringify!($group), ".", ::std::stringify!($col))),
                    ),
                )*)?
                $($( (::std::concat!(::std::stringify!($group), ".", ::std::stringify!($rel)), $crate::__private::RelationSteps::hash(&self.$rel, ::std::concat!(::std::stringify!($group), ".", ::std::stringify!($rel)))), )*)?]
                .into_iter()
            }
        }
    };
}
