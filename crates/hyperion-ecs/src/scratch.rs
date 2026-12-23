//! A group's temporaries, kept between uses for their capacity alone (G02 Design note 14, O1).

/// A system's temporaries in its group's `scratch { }` section: cleared at each use, so nothing
/// survives from one use to the next, and skipped by sync, snapshot, restore, `check` and the hash.
/// Its capacity, like a column's, is not state.
#[derive(Debug)]
pub struct Scratch<T>(Vec<T>);

impl<T> Default for Scratch<T> {
    fn default() -> Self {
        Scratch(Vec::new())
    }
}

impl<T> Scratch<T> {
    /// The buffer, emptied, its capacity kept.
    pub fn cleared(&mut self) -> &mut Vec<T> {
        self.0.clear();
        &mut self.0
    }

    /// The bytes the buffer reserves.
    #[must_use]
    pub(crate) fn buffer_bytes(&self) -> u64 {
        crate::column::bytes(&self.0)
    }
}
