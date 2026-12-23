//! Kind-wide starting values: `Attach`, the kind sets and each group's dispatch in
//! `Commands::spawn`, and `World::spawned` (G02 Design note 10, O1).

use crate::entity::{EntityId, Id, Kind, KindId};
use crate::world::__private::ColumnSet;

/// A group's starting values for each spawn of kind `K`, queued into its batch by
/// `Commands::spawn` before `Init::queue`, so a later insert of the spawner's overrides them.
///
/// A group line `field: Group for [Ship, …]` in `world!` needs an impl for each kind named, and
/// `for set` the blanket impl `impl<K: Kind> Attach<K> for Group`. The line decides: an impl for a
/// kind it doesn't name compiles and is never called, so a new kind joins the list of every group it
/// starts with.
///
/// ```
/// /// A hull's armour, mm.
/// #[derive(Clone, Copy, Debug, PartialEq)]
/// pub struct Armour(pub u32);
///
/// hyperion_ecs::canonical! { Armour(mm) }
///
/// hyperion_ecs::columns! {
///     pub struct Hulls {
///         batch HullsBatch;
///         snapshot HullsSnapshot;
///         columns { armour: Armour }
///     }
/// }
///
/// pub enum Ship {}
///
/// impl hyperion_ecs::Attach<Ship> for Hulls {
///     fn attach(batch: &mut HullsBatch, id: hyperion_ecs::Id<Ship>) {
///         batch.armour.insert(id, Armour(40));
///     }
/// }
///
/// hyperion_ecs::world! {
///     pub struct World;
///     commands Commands;
///     snapshot WorldSnapshot;
///     kinds { Ship = 1 }
///     groups { hulls: Hulls for [Ship] }
/// }
/// ```
///
/// A group attached to a kind it has no `Attach` for fails to compile
/// (`a_group_attached_to_a_kind_without_attach_fails`): the example above without its impl.
///
/// ```compile_fail
/// /// A hull's armour, mm.
/// #[derive(Clone, Copy, Debug, PartialEq)]
/// pub struct Armour(pub u32);
///
/// hyperion_ecs::canonical! { Armour(mm) }
///
/// hyperion_ecs::columns! {
///     pub struct Hulls {
///         batch HullsBatch;
///         snapshot HullsSnapshot;
///         columns { armour: Armour }
///     }
/// }
///
/// pub enum Ship {}
///
/// hyperion_ecs::world! {
///     pub struct World;
///     commands Commands;
///     snapshot WorldSnapshot;
///     kinds { Ship = 1 }
///     groups { hulls: Hulls for [Ship] }
/// }
/// ```
#[diagnostic::on_unimplemented(
    message = "`{Self}` gives no starting values for `{K}`",
    label = "`world!` attaches `{Self}` to `{K}`",
    note = "write `impl Attach<{K}> for {Self}`, or take `{K}` out of the group's `for` list; a group attached to a set needs `impl<K: Kind> Attach<K>`"
)]
pub trait Attach<K: Kind>: ColumnSet {
    /// Queues the starting values of the new entity `id`.
    fn attach(batch: &mut Self::Batch, id: Id<K>);
}

/// This sync's spawns live after it into `spawned`, in ID order, from the queued `spawns`, which
/// it empties: an entity in the closed set `despawned` is left out, never having joined the world
/// (decide-5).
#[inline]
pub fn take_spawned(
    spawned: &mut Vec<(EntityId, KindId)>,
    spawns: &mut Vec<(EntityId, KindId)>,
    despawned: &[EntityId],
) {
    spawned.clear();
    std::mem::swap(spawned, spawns);
    if !despawned.is_empty() {
        spawned.retain(|(id, _)| despawned.binary_search(id).is_err());
    }
}

/// A group's part of `Commands::spawn`: its kinds' `Attach` for the kind spawned, dispatched on the
/// kind's constant number, which the optimiser folds.
#[doc(hidden)]
#[macro_export]
macro_rules! __attach {
    ($group:ident, $batch:expr, $raw:ident, $kind:ty, $world:ident,) => {};
    ($group:ident, $batch:expr, $raw:ident, $kind:ty, $world:ident, [$($k:ident),* $(,)?]) => {
        $(
            if <$kind as $crate::Kind>::ID == <$k as $crate::Kind>::ID {
                <$group as $crate::Attach<$k>>::attach($batch, $crate::__private::mint::<$k>($raw));
            }
        )*
    };
    ($group:ident, $batch:expr, $raw:ident, $kind:ty, $world:ident, $set:ident) => {
        if $world::$set.contains(&<$kind as $crate::Kind>::ID) {
            <$group as $crate::Attach<$kind>>::attach($batch, $crate::__private::mint::<$kind>($raw));
        }
    };
}
