//! Relations: components that name an entity, with a sorted (target, source) index and a policy
//! for their target's despawn (G02 Design note 11; research §2.6).

use crate::batch::{Op, StructuralBatch, SyncStats};
use crate::canon::{Canonical, StateHash};
use crate::column::{Column, ColumnSnapshot, bytes};
use crate::entity::{Entities, EntityId, Id, Kind};
use crate::error::{Invariant, RestoreError};
use crate::tick::Tick;

/// What a sync does to a relation whose target is despawned (G02 Design note 11), as flecs's
/// `OnDeleteTarget`; the plan declaring the relation chooses.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum OnTargetDespawn {
    /// The sources are despawned too, closed before any column applies: every one the index names as
    /// the sync found it, or an insert of the span does. A source the span detaches or re-targets
    /// away from a dying target still goes, so it is moved a sync before.
    Cascade,
    /// The relation is removed and the source kept, unless the span queued an op of its own for
    /// the source (a re-target), which stands by the last-op rule.
    Unlink,
    /// The despawn is a bug: the sync panics, naming both IDs, if a source outlives the sync; one
    /// despawned in the same sync is spared, one the span only unlinks is not. The index as the
    /// sync found it is read, so a mooring is released a sync before its target goes.
    Forbid,
}

/// A component that names one entity of kind `Target`, kept in a [`RelationColumn`].
pub trait Relation: Copy {
    /// The kind every target is of.
    type Target: Kind;
    /// What a sync does when the target is despawned.
    const ON_TARGET_DESPAWN: OnTargetDespawn;
    /// The entity the relation names.
    fn target(self) -> Id<Self::Target>;
}

/// A relation's rows, as a plain column, and their index of (target, source) pairs, sorted.
///
/// It offers no `Mut` and no `Write`, so nothing re-targets a row behind its index: re-targeting
/// is a remove and an insert. The index is updated from the same batch at each sync and rebuilt
/// on restore; it is outside the snapshot and the hash.
#[derive(Debug)]
pub struct RelationColumn<R> {
    column: Column<R>,
    index: Vec<(EntityId, EntityId)>,
    /// This sync's index removals and inserts, sorted; empty between syncs, their capacity reused.
    unindexed: Vec<(EntityId, EntityId)>,
    indexed: Vec<(EntityId, EntityId)>,
}

impl<R: Relation> RelationColumn<R> {
    /// The relation's rows, for reads and join terms.
    #[must_use]
    pub fn column(&self) -> &Column<R> {
        &self.column
    }

    /// The relation `source` holds, if any.
    #[must_use]
    pub fn get(&self, source: impl Into<EntityId>) -> Option<R> {
        self.column.get(source).copied()
    }

    /// The sources that name `target`, in ID order: one slice of the index.
    pub fn sources_of(&self, target: Id<R::Target>) -> impl Iterator<Item = EntityId> + '_ {
        self.sources(target.raw()).iter().map(|pair| pair.1)
    }

    /// The values the last sync despawned with their sources, in ID order, for a relation marked
    /// `=> keep` (G02 Design notes 10 and 14).
    ///
    /// # Panics
    ///
    /// On a relation not marked `=> keep`.
    pub fn take_despawned(&mut self) -> std::vec::Drain<'_, (EntityId, R)> {
        self.column.take_despawned()
    }

    /// The index's pairs naming `target`.
    fn sources(&self, target: EntityId) -> &[(EntityId, EntityId)] {
        let start = self.index.partition_point(|pair| pair.0 < target);
        let end = start + self.index[start..].partition_point(|pair| pair.0 == target);
        &self.index[start..end]
    }
}

/// Ambiguous for a [`Relation`], so that `columns!` refuses one in its `columns { }` section, where
/// it would have no index and no policy.
#[doc(hidden)]
pub trait NotARelation<Tag> {
    /// Named by `columns!`.
    const DECLARE_IT_IN_RELATIONS: () = ();
}
impl<T: ?Sized> NotARelation<()> for T {}
#[doc(hidden)]
#[derive(Debug)]
pub struct IsARelation;
impl<R: Relation> NotARelation<IsARelation> for R {}

/// A relation column's part of each step of the world, which `columns!`' `relations { }` section
/// calls by path (G02 Design note 11).
#[doc(hidden)]
pub trait RelationSteps: Sized {
    /// An empty relation column, marked `=> keep` if `keep`.
    fn empty(keep: bool) -> Self;
    /// Starts a tick.
    fn begin_tick(&mut self, now: Tick);
    /// For `Cascade`, adds to `despawns` every source that names a target among its first
    /// `sorted`, the round's set, sorted: by the index as the sync found it, and by any insert the
    /// span queued in `batch` (G02 Design note 11; decide-5).
    ///
    /// # Panics
    ///
    /// If `sorted` exceeds the length of `despawns`.
    fn cascade(
        &self,
        batch: &StructuralBatch<Self::Value>,
        despawns: &mut Vec<EntityId>,
        sorted: usize,
    );
    /// For `Forbid`, refuses a despawned target that a source outliving the sync names; a source in
    /// the closed despawn set is spared (decide-5).
    ///
    /// # Panics
    ///
    /// If one does, naming the relation, `name`, and both IDs.
    fn forbid(&self, despawned: &[EntityId], name: &str);
    /// Applies a sync's batch, keeping the index: inserts aimed at a dead target dropped and
    /// counted, then each ID's last op, then, for `Unlink`, a removal for each live source of a
    /// despawned target with no op of its own.
    ///
    /// # Panics
    ///
    /// If the relation, `name`, is marked `=> keep` and still holds a value.
    fn apply(
        &mut self,
        batch: &mut StructuralBatch<Self::Value>,
        despawned: &[EntityId],
        live: &Entities,
        stats: &mut SyncStats,
        name: &str,
    );
    /// The relation's type.
    type Value;
    /// I1 to I7 (G02 Design note 4), with every target below the counter's `next` ID.
    ///
    /// # Errors
    ///
    /// The first invariant broken, naming `name`.
    fn check(
        &self,
        name: &'static str,
        live: &Entities,
        next: EntityId,
    ) -> Result<(), RestoreError>;
    /// The rows as plain data.
    ///
    /// # Panics
    ///
    /// If the relation, `name`, is marked `=> keep` and still holds a value.
    fn snapshot(&self, name: &str) -> ColumnSnapshot<Self::Value>;
    /// The column a snapshot saved, its index rebuilt with a quarter of headroom.
    ///
    /// # Errors
    ///
    /// The first invariant broken, naming `name`.
    fn restore(
        snapshot: ColumnSnapshot<Self::Value>,
        now: Tick,
        name: &'static str,
        live: &Entities,
        next: EntityId,
        keep: bool,
    ) -> Result<Self, RestoreError>;
    /// The column's subhash, as a plain column's: a kept value untaken panics, naming `name`.
    fn hash(&self, name: &str) -> StateHash;
    /// The bytes it reserves.
    fn buffer_bytes(&self) -> u64;
}

impl<R: Relation + Canonical + Clone> RelationSteps for RelationColumn<R> {
    type Value = R;

    fn empty(keep: bool) -> Self {
        RelationColumn {
            column: if keep {
                Column::keeping()
            } else {
                Column::new()
            },
            index: Vec::new(),
            unindexed: Vec::new(),
            indexed: Vec::new(),
        }
    }

    fn begin_tick(&mut self, now: Tick) {
        self.column.begin_tick(now);
    }

    fn cascade(&self, batch: &StructuralBatch<R>, despawns: &mut Vec<EntityId>, sorted: usize) {
        match R::ON_TARGET_DESPAWN {
            OnTargetDespawn::Cascade => {
                for i in 0..sorted {
                    let target = despawns[i];
                    despawns.extend(self.sources(target).iter().map(|pair| pair.1));
                }
                for (source, _, op) in &batch.ops {
                    if let Op::Insert(relation) = op
                        && despawns[..sorted]
                            .binary_search(&relation.target().raw())
                            .is_ok()
                    {
                        despawns.push(*source);
                    }
                }
            }
            OnTargetDespawn::Unlink | OnTargetDespawn::Forbid => {}
        }
    }

    fn forbid(&self, despawned: &[EntityId], name: &str) {
        match R::ON_TARGET_DESPAWN {
            OnTargetDespawn::Forbid => {
                let named = despawned.iter().find_map(|&target| {
                    let outlives =
                        |pair: &&(EntityId, EntityId)| despawned.binary_search(&pair.1).is_err();
                    self.sources(target).iter().find(outlives)
                });
                if let Some(&(target, source)) = named {
                    panic!(
                        "{name}: {:016x} names {:016x}, despawned against its Forbid policy",
                        source.get(),
                        target.get()
                    );
                }
            }
            OnTargetDespawn::Cascade | OnTargetDespawn::Unlink => {}
        }
    }

    fn apply(
        &mut self,
        batch: &mut StructuralBatch<R>,
        despawned: &[EntityId],
        live: &Entities,
        stats: &mut SyncStats,
        name: &str,
    ) {
        // An insert whose target is dead, or live but of another kind (a forged handle, which
        // `check` and restore refuse), is dropped and counted: the kind costs the same search.
        let before = batch.ops.len();
        let kind = <R::Target as Kind>::ID;
        batch.ops.retain(|(_, _, op)| match op {
            Op::Insert(relation) => live.kind_of(relation.target().raw()) == Some(kind),
            Op::Remove | Op::Done => true,
        });
        stats.dropped += crate::column::count(before - batch.ops.len());
        batch.reduce(live, stats);
        match R::ON_TARGET_DESPAWN {
            OnTargetDespawn::Unlink => {
                let reduced = batch.ops.len();
                for &target in despawned {
                    for &(_, source) in self.sources(target) {
                        let own = batch.ops[..reduced].binary_search_by_key(&source, |op| op.0);
                        if own.is_err() && live.is_live(source) {
                            batch.remove(source);
                        }
                    }
                }
            }
            OnTargetDespawn::Cascade | OnTargetDespawn::Forbid => {}
        }
        let column = &self.column;
        let pair = |source: EntityId| column.get(source).map(|r| (r.target().raw(), source));
        self.unindexed
            .extend(despawned.iter().filter_map(|&source| pair(source)));
        for (source, _, op) in &batch.ops {
            self.unindexed.extend(pair(*source));
            if let Op::Insert(relation) = op {
                self.indexed.push((relation.target().raw(), *source));
            }
        }
        self.unindexed.sort_unstable();
        if let Some(first) = self.unindexed.first() {
            // From the first pair removed, as the column's merge (note 8): no scan below it.
            let from = self.index.partition_point(|pair| pair < first);
            let mut gone = self.unindexed.iter().peekable();
            self.index
                .extract_if(from.., |pair| gone.next_if_eq(&&*pair).is_some())
                .for_each(drop);
            self.unindexed.clear();
        }
        self.indexed.sort_unstable();
        merge_into(&mut self.index, &mut self.indexed);
        self.column.apply(batch, despawned, live, stats, name);
    }

    fn check(
        &self,
        name: &'static str,
        live: &Entities,
        next: EntityId,
    ) -> Result<(), RestoreError> {
        self.column.check(name, Some(live))?;
        let mut pairs: Vec<_> = self
            .column
            .iter()
            .map(|(s, r)| (r.target().raw(), s))
            .collect();
        pairs.sort_unstable();
        if pairs != self.index {
            return Err(RestoreError::new(name, Invariant::Index, None));
        }
        targets(&self.column, name, live, next)
    }

    fn snapshot(&self, name: &str) -> ColumnSnapshot<R> {
        self.column.assert_taken(name);
        self.column.snapshot()
    }

    fn restore(
        snapshot: ColumnSnapshot<R>,
        now: Tick,
        name: &'static str,
        live: &Entities,
        next: EntityId,
        keep: bool,
    ) -> Result<Self, RestoreError> {
        let mut column = Column::restore(snapshot, now, name, Some(live))?;
        if keep {
            column.kept = Some(Vec::new());
        }
        targets(&column, name, live, next)?;
        let mut index = Vec::with_capacity(column.len() + column.len() / 4);
        index.extend(column.iter().map(|(s, r)| (r.target().raw(), s)));
        index.sort_unstable();
        Ok(RelationColumn {
            column,
            index,
            unindexed: Vec::new(),
            indexed: Vec::new(),
        })
    }

    fn hash(&self, name: &str) -> StateHash {
        self.column.assert_taken(name);
        crate::canon::column_hash(&self.column)
    }

    fn buffer_bytes(&self) -> u64 {
        self.column.buffer_bytes()
            + bytes(&self.index)
            + bytes(&self.unindexed)
            + bytes(&self.indexed)
    }
}

/// I6 and I7's second half for the targets: each below the counter's `next` ID, and each live
/// one of the relation's kind; a dead one below the counter is a stale handle, accepted (R2.10).
fn targets<R: Relation>(
    column: &Column<R>,
    name: &'static str,
    live: &Entities,
    next: EntityId,
) -> Result<(), RestoreError> {
    for (source, relation) in column.iter() {
        let target = relation.target().raw();
        let broken = if target >= next {
            Invariant::Counter
        } else if live
            .kind_of(target)
            .is_some_and(|kind| kind != <R::Target as Kind>::ID)
        {
            Invariant::TargetKind
        } else {
            continue;
        };
        return Err(RestoreError::new(name, broken, Some(source)));
    }
    Ok(())
}

/// Merges sorted `inserts` into the sorted `index` in place, from the back, then empties them: a
/// new ship's parts append, and a part on an old ship moves only the pairs above it (note 8).
fn merge_into(index: &mut Vec<(EntityId, EntityId)>, inserts: &mut Vec<(EntityId, EntityId)>) {
    let Some(&first) = inserts.first() else {
        return;
    };
    if index.last().is_none_or(|last| *last < first) {
        index.append(inserts);
        return;
    }
    let old = index.len();
    index.resize(old + inserts.len(), first);
    let (mut read, mut write) = (old, index.len());
    for &pair in inserts.iter().rev() {
        let start = index[..read].partition_point(|p| *p < pair);
        let run = read - start;
        index.copy_within(start..read, write - run);
        write -= run + 1;
        read = start;
        index[write] = pair;
    }
    inserts.clear();
}

#[cfg(test)]
mod tests;
