//! `columns!`: a group of columns, its batch and its part of every sync, written in the calling
//! crate (G02 Design note 14; research Change 8).

/// Declares a group of columns: its struct of [`Column`](crate::Column)s and its batch struct of
/// [`StructuralBatch`](crate::StructuralBatch)es, both named in the call, and its part of each step
/// of the world, statically dispatched through `__private::ColumnSet`.
///
/// A gameplay plan owns a group in a file of its own and adds one line for it to `world!`. It writes
/// the group (`Debug`, `Default`) and the batch (`Debug`, `Default`), so every column's type is
/// `Debug`.
///
/// ```
/// #[derive(Clone, Copy, Debug, PartialEq)]
/// pub struct Heat(pub f64);
///
/// hyperion_ecs::columns! {
///     /// The thermal columns.
///     pub struct Thermal {
///         batch ThermalBatch;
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

        impl $crate::__private::ColumnSet for $group {
            type Batch = $batch;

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
        }
    };
}
