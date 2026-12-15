//! `columns!`: a group of columns, its batch and its part of every sync, written in the calling
//! crate (G02 Design note 14; research Change 8).

/// Declares a group of columns: its struct of [`Column`](crate::Column)s, its batch struct of
/// [`StructuralBatch`](crate::StructuralBatch)es and its snapshot struct of
/// [`ColumnSnapshot`](crate::ColumnSnapshot)s, each named in the call (the snapshot with the
/// caller's attributes, the game's serde derives), and its part of each step of the world,
/// statically dispatched through `__private::ColumnSet`.
///
/// A gameplay plan owns a group in a file of its own and adds one line for it to `world!`. It writes
/// the group (`Debug`, `Default`), the batch (`Debug`, `Default`) and the snapshot (`Debug`,
/// `Clone`, `PartialEq`, and the caller's attributes), so every column's type is `Debug`, `Clone`
/// and `PartialEq`.
///
/// ```
/// #[derive(Clone, Copy, Debug, PartialEq)]
/// pub struct Heat(pub f64);
///
/// hyperion_ecs::columns! {
///     /// The thermal columns.
///     pub struct Thermal {
///         batch ThermalBatch;
///         snapshot ThermalSnapshot;
///         /// Each body's heat.
///         heat: Heat,
///     }
/// }
///
/// let thermal = Thermal::default();
/// assert!(thermal.heat.is_empty());
/// ```
#[macro_export]
macro_rules! columns {
    (
        $(#[$meta:meta])*
        $vis:vis struct $group:ident {
            batch $batch:ident;
            $(#[$smeta:meta])*
            snapshot $snapshot:ident;
            $( $(#[$cmeta:meta])* $col:ident : $ty:ty ),* $(,)?
        }
    ) => {
        $(#[$meta])*
        #[derive(Debug, Default)]
        $vis struct $group {
            $( $(#[$cmeta])* pub $col: $crate::Column<$ty>, )*
        }

        #[doc = ::std::concat!("The changes queued to [`", ::std::stringify!($group), "`]'s columns, applied at the next sync.")]
        #[derive(Debug, Default)]
        $vis struct $batch {
            $(
                #[doc = ::std::concat!("The changes queued to `", ::std::stringify!($col), "`.")]
                pub $col: $crate::StructuralBatch<$ty>,
            )*
        }

        #[doc = ::std::concat!("[`", ::std::stringify!($group), "`]'s rows as plain data, for a snapshot.")]
        $(#[$smeta])*
        #[derive(Debug, Clone, PartialEq)]
        $vis struct $snapshot {
            $(
                #[doc = ::std::concat!("The rows of `", ::std::stringify!($col), "`.")]
                pub $col: $crate::ColumnSnapshot<$ty>,
            )*
        }

        impl $crate::__private::ColumnSet for $group {
            type Batch = $batch;
            type Snapshot = $snapshot;

            fn begin_tick(&mut self, now: $crate::Tick) {
                $( $crate::__private::begin_tick(&mut self.$col, now); )*
            }

            fn apply(
                &mut self,
                batch: &mut $batch,
                despawned: &[$crate::EntityId],
                live: &$crate::Entities,
                stats: &mut $crate::SyncStats,
            ) {
                $( $crate::__private::apply(&mut self.$col, &mut batch.$col, despawned, live, stats); )*
            }

            fn check(&self, live: &$crate::Entities) -> ::std::result::Result<(), $crate::RestoreError> {
                $(
                    $crate::__private::check(
                        &self.$col,
                        ::std::concat!(::std::stringify!($group), ".", ::std::stringify!($col)),
                        live,
                    )?;
                )*
                ::std::result::Result::Ok(())
            }

            fn snapshot(&self) -> $snapshot {
                $snapshot { $( $col: $crate::__private::snapshot(&self.$col), )* }
            }

            fn restore(
                snapshot: $snapshot,
                now: $crate::Tick,
                live: &$crate::Entities,
            ) -> ::std::result::Result<Self, $crate::RestoreError> {
                let $snapshot { $( $col, )* } = snapshot;
                ::std::result::Result::Ok($group {
                    $(
                        $col: $crate::__private::restore(
                            $col,
                            now,
                            ::std::concat!(::std::stringify!($group), ".", ::std::stringify!($col)),
                            live,
                        )?,
                    )*
                })
            }

            fn buffer_bytes(&self) -> u64 {
                0 $( + self.$col.buffer_bytes() )*
            }

            fn batch_bytes(batch: &$batch) -> u64 {
                0 $( + $crate::__private::batch_bytes(&batch.$col) )*
            }
        }
    };
}
