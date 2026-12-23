//! A `keep` column's despawned values, which a sync hands over (G02 Design note 10, O1).

use super::Column;
use crate::entity::EntityId;

impl<T> Column<T> {
    /// An empty column marked `=> keep`: a sync moves each despawned row's value into its buffer.
    #[must_use]
    pub(crate) fn keeping() -> Self {
        Column {
            kept: Some(Vec::new()),
            ..Column::new()
        }
    }

    /// The values the last sync despawned, cascades included, in ID order (G02 Design note 10).
    ///
    /// # Panics
    ///
    /// On a column not marked `=> keep`.
    pub fn take_despawned(&mut self) -> std::vec::Drain<'_, (EntityId, T)> {
        self.kept
            .as_mut()
            .expect("take_despawned on a column not marked keep")
            .drain(..)
    }

    /// Asserts no kept value is left untaken, before a sync or a snapshot.
    ///
    /// # Panics
    ///
    /// If a value is, naming `column`.
    pub(crate) fn assert_taken(&self, column: &str) {
        assert!(
            self.kept.as_ref().is_none_or(Vec::is_empty),
            "{column}: a kept value is untaken (`take_despawned` after every sync)"
        );
    }
}

/// A removed row's value: kept, in ID order, if its column keeps and the row was despawned rather
/// than removed, else dropped.
pub(crate) fn keep_or_drop<T>(
    kept: &mut Option<Vec<(EntityId, T)>>,
    despawned: &[EntityId],
    id: EntityId,
    value: T,
) {
    if let Some(kept) = kept
        && despawned.binary_search(&id).is_ok()
    {
        kept.push((id, value));
    }
}
