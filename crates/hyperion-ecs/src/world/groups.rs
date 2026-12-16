//! `columns!`: a group of columns, its batch, its snapshot and its part of every step of the
//! world, written in the calling crate (G02 Design note 14; research Change 8).

/// Declares a group of columns: its struct of [`Column`](crate::Column)s, its batch struct of
/// [`StructuralBatch`](crate::StructuralBatch)es and its snapshot struct of
/// [`ColumnSnapshot`](crate::ColumnSnapshot)s, each named in the call (the snapshot with the
/// caller's attributes, the game's serde derives), and its part of each step of the world,
/// statically dispatched through `__private::ColumnSet`.
///
/// A gameplay plan owns a group in a file of its own and adds one line for it to `world!`. Its
/// sections, each optional, in this order: `columns { … }`, in which a column marked `=> keep`
/// hands its despawned values to `take_despawned`, and `scratch { … }`, a system's
/// [`Scratch`](crate::Scratch) temporaries, which sync, snapshot, restore, `check` and the hash
/// skip (G02 Design notes 10 and 14). It writes the group (`Debug`, `Default`), the batch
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
/// let thermal = Thermal::default();
/// assert!(thermal.heat.is_empty());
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
            $( scratch { $( $(#[$xmeta:meta])* $scr:ident : $sty:ty ),* $(,)? } )?
        }
    ) => {
        $(#[$meta])*
        #[derive(Debug)]
        $vis struct $group {
            $($( $(#[$cmeta])* pub $col: $crate::Column<$ty>, )*)?
            $($( $(#[$xmeta])* pub $scr: $sty, )*)?
        }

        impl ::std::default::Default for $group {
            fn default() -> Self {
                $group {
                    $($( $col: $crate::__private::column($crate::columns!(@keep $($keep)?)), )*)?
                    $($( $scr: ::std::default::Default::default(), )*)?
                }
            }
        }

        #[doc = ::std::concat!("The changes queued to [`", ::std::stringify!($group), "`]'s columns, applied at the next sync.")]
        #[derive(Debug, Default)]
        $vis struct $batch {
            $($(
                #[doc = ::std::concat!("The changes queued to `", ::std::stringify!($col), "`.")]
                pub $col: $crate::StructuralBatch<$ty>,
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
        }

        #[allow(unused_variables, reason = "a group of scratch alone passes no column its arguments")]
        impl $crate::__private::ColumnSet for $group {
            type Batch = $batch;
            type Snapshot = $snapshot;

            fn begin_tick(&mut self, now: $crate::Tick) {
                $($( $crate::__private::begin_tick(&mut self.$col, now); )*)?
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
            }

            fn check(&self, live: &$crate::Entities) -> ::std::result::Result<(), $crate::RestoreError> {
                $($(
                    $crate::__private::check(
                        &self.$col,
                        ::std::concat!(::std::stringify!($group), ".", ::std::stringify!($col)),
                        live,
                    )?;
                )*)?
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
                }
            }

            fn restore(
                snapshot: $snapshot,
                now: $crate::Tick,
                live: &$crate::Entities,
            ) -> ::std::result::Result<Self, $crate::RestoreError> {
                let $snapshot { $($( $col, )*)? } = snapshot;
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
                    $($( $scr: ::std::default::Default::default(), )*)?
                })
            }

            fn buffer_bytes(&self) -> u64 {
                0 $($( + self.$col.buffer_bytes() )*)? $($( + $crate::__private::scratch_bytes(&self.$scr) )*)?
            }

            fn batch_bytes(batch: &$batch) -> u64 {
                0 $($( + $crate::__private::batch_bytes(&batch.$col) )*)?
            }

            fn column_hashes(&self) -> impl ::std::iter::Iterator<Item = (&'static str, $crate::StateHash)> {
                [$($(
                    (
                        ::std::concat!(::std::stringify!($group), ".", ::std::stringify!($col)),
                        $crate::__private::column_hash(&self.$col),
                    ),
                )*)?]
                .into_iter()
            }
        }
    };
}
