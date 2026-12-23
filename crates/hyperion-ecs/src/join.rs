//! Joins: rows that hold every required term, in `EntityId` order, by leapfrog with galloping
//! seeks (G02 Design note 12; research Change 5).

#![expect(
    clippy::inline_always,
    reason = "a join is a caller's inner loop, and left to the inliner an unrelated edit moved the \
              spike's `heat` from 48 to 68 µs (G02 Design note 17)"
)]

pub(crate) mod seek;

use std::slice::IterMut;

use crate::column::{Column, Mut};
use crate::entity::EntityId;
use crate::tick::Tick;

mod sealed {
    pub trait Sealed {}
}

/// A join's term: a column read (`&Column<T>`), written ([`Write`]), optional ([`Opt`]) or
/// excluding ([`Not`]). Sealed: the store's four forms alone.
#[diagnostic::on_unimplemented(
    message = "`{Self}` is not a join's term",
    label = "not a term",
    note = "a term is `&column` to read, `column.write()` to write, `Opt(..)` over one of those, or `Not(&column)`; reborrow a `&mut Column` as `&*column`, and read a relation by `relation.column()`"
)]
pub trait Term<'a>: sealed::Sealed {
    /// What a row yields for the term.
    type Item;
    #[doc(hidden)]
    type Seek: Seek<Item = Self::Item>;
    #[doc(hidden)]
    fn start(self) -> Self::Seek;
}

/// A term that can lead a join: a column read or written. Sealed.
#[diagnostic::on_unimplemented(
    message = "`{Self}` cannot lead a join, nor stand in an `Opt`",
    label = "not a column read or written",
    note = "put a required column first: `&column` or `column.write()`"
)]
pub trait Required<'a>: Term<'a, Seek: Lead> {}

#[doc(hidden)]
/// A term's position in a join.
pub trait Seek {
    /// What a row yields.
    type Item;
    /// The first row at or after `target`, or `None` past the last; `Some(target)` for a term
    /// that constrains no row.
    fn seek(&mut self, target: EntityId) -> Option<EntityId>;
    /// Whether the term excludes the row `id`.
    #[inline(always)]
    fn excludes(&mut self, _id: EntityId) -> bool {
        false
    }
    /// The item of the row `id`, on which every required term agrees.
    fn take(&mut self, id: EntityId) -> Self::Item;
}

/// The position of the term that leads a join: its own next row says where the join goes on, so the
/// join keeps no ID from row to row.
#[doc(hidden)]
pub trait Lead: Seek {
    /// The row it stands at, or `None` past the last.
    fn head(&self) -> Option<EntityId>;
    /// Passes the row it stands at, untaken.
    fn pass(&mut self);
}

/// A column's rows read in a join.
#[doc(hidden)]
#[derive(Debug)]
pub struct Rows<'a, T> {
    ids: &'a [EntityId],
    values: &'a [T],
    at: usize,
}

impl<'a, T> Seek for Rows<'a, T> {
    type Item = &'a T;

    #[inline(always)]
    fn seek(&mut self, target: EntityId) -> Option<EntityId> {
        self.at = seek::gallop(self.ids, self.at, target);
        self.ids.get(self.at).copied()
    }

    #[inline(always)]
    fn take(&mut self, _id: EntityId) -> &'a T {
        let value = &self.values[self.at];
        self.at += 1;
        value
    }
}

impl<T> Lead for Rows<'_, T> {
    #[inline(always)]
    fn head(&self) -> Option<EntityId> {
        self.ids.get(self.at).copied()
    }

    #[inline(always)]
    fn pass(&mut self) {
        self.at += 1;
    }
}

impl<T> sealed::Sealed for &Column<T> {}

impl<'a, T> Term<'a> for &'a Column<T> {
    type Item = &'a T;
    type Seek = Rows<'a, T>;

    fn start(self) -> Rows<'a, T> {
        // The lengths, once, so `take`'s index into `values` needs no check (G02 Design note 17).
        assert_eq!(self.ids.len(), self.values.len());
        Rows {
            ids: &self.ids,
            values: &self.values,
            at: 0,
        }
    }
}

impl<'a, T> Required<'a> for &'a Column<T> {}

/// A column written in a join: each row yields a [`Mut`], which stamps it on `deref_mut`.
///
/// Its values and stamps advance by `next` to the next row, or by `nth` past rows skipped, both
/// O(1) on a slice iterator, so items borrow for the join's lifetime; taking it marks the column's
/// summary (G02 Design notes 6 and 12).
#[derive(Debug)]
pub struct Write<'a, T> {
    pub(crate) ids: &'a [EntityId],
    pub(crate) stamps: IterMut<'a, Tick>,
    pub(crate) values: IterMut<'a, T>,
    pub(crate) at: usize,
    pub(crate) taken: usize,
    pub(crate) now: Tick,
}

impl<'a, T> Seek for Write<'a, T> {
    type Item = Mut<'a, T>;

    #[inline(always)]
    fn seek(&mut self, target: EntityId) -> Option<EntityId> {
        self.at = seek::gallop(self.ids, self.at, target);
        self.ids.get(self.at).copied()
    }

    #[inline(always)]
    fn take(&mut self, _id: EntityId) -> Mut<'a, T> {
        let skip = self.at - self.taken;
        // The next row, a dense join's usual one, without `nth`'s check of the rows skipped.
        let row = if skip == 0 {
            self.stamps.next().zip(self.values.next())
        } else {
            self.stamps.nth(skip).zip(self.values.nth(skip))
        };
        let (stamp, value) = row.expect("the row sought is within the column");
        self.at += 1;
        self.taken = self.at;
        Mut::new(value, stamp, self.now)
    }
}

impl<T> Lead for Write<'_, T> {
    #[inline(always)]
    fn head(&self) -> Option<EntityId> {
        self.ids.get(self.at).copied()
    }

    #[inline(always)]
    fn pass(&mut self) {
        self.at += 1;
    }
}

impl<T> sealed::Sealed for Write<'_, T> {}

impl<'a, T> Term<'a> for Write<'a, T> {
    type Item = Mut<'a, T>;
    type Seek = Self;

    fn start(self) -> Self {
        self
    }
}

impl<'a, T> Required<'a> for Write<'a, T> {}

/// An optional term: `Some` of its item where its row exists, else `None`.
#[derive(Debug)]
pub struct Opt<Tm>(pub Tm);

#[doc(hidden)]
#[derive(Debug)]
pub struct OptSeek<C>(C);

impl<C: Seek> Seek for OptSeek<C> {
    type Item = Option<C::Item>;

    #[inline(always)]
    fn seek(&mut self, target: EntityId) -> Option<EntityId> {
        Some(target)
    }

    #[inline(always)]
    fn take(&mut self, id: EntityId) -> Option<C::Item> {
        (self.0.seek(id) == Some(id)).then(|| self.0.take(id))
    }
}

impl<Tm> sealed::Sealed for Opt<Tm> {}

impl<'a, Tm: Required<'a>> Term<'a> for Opt<Tm> {
    type Item = Option<Tm::Item>;
    type Seek = OptSeek<Tm::Seek>;

    fn start(self) -> Self::Seek {
        OptSeek(self.0.start())
    }
}

/// An excluding term: a row its column holds is skipped.
#[derive(Debug)]
pub struct Not<'a, T>(pub &'a Column<T>);

#[doc(hidden)]
#[derive(Debug)]
pub struct NotSeek<'a, T>(Rows<'a, T>);

impl<T> Seek for NotSeek<'_, T> {
    type Item = ();

    #[inline(always)]
    fn seek(&mut self, target: EntityId) -> Option<EntityId> {
        Some(target)
    }

    #[inline(always)]
    fn excludes(&mut self, id: EntityId) -> bool {
        self.0.seek(id) == Some(id)
    }

    #[inline(always)]
    fn take(&mut self, _id: EntityId) {}
}

impl<T> sealed::Sealed for Not<'_, T> {}

impl<'a, T> Term<'a> for Not<'a, T> {
    type Item = ();
    type Seek = NotSeek<'a, T>;

    fn start(self) -> Self::Seek {
        NotSeek(self.0.start())
    }
}

macro_rules! joins {
    ($( $(#[$meta:meta])* $join:ident($a:ident: $first:ident $(, $t:ident: $term:ident)+); )*) => {
        $(
            $(#[$meta])*
            pub fn $join<'a, $first: Required<'a>, $($term: Term<'a>),+>(
                $a: $first,
                $($t: $term),+
            ) -> impl Iterator<Item = (EntityId, $first::Item, $($term::Item),+)> {
                // Named, since a closure can't carry `inline(always)`.
                struct Join<$first, $($term),+> {
                    $a: $first,
                    $($t: $term),+
                }

                impl<$first: Lead, $($term: Seek),+> Iterator for Join<$first, $($term),+> {
                    type Item = (EntityId, $first::Item, $($term::Item),+);

                    #[inline(always)]
                    fn next(&mut self) -> Option<Self::Item> {
                        let mut row = self.$a.head()?;
                        'search: loop {
                            $(
                                let other = self.$t.seek(row)?;
                                if other != row {
                                    row = self.$a.seek(other)?;
                                    continue 'search;
                                }
                            )+
                            if false $( || self.$t.excludes(row) )+ {
                                self.$a.pass();
                                row = self.$a.head()?;
                                continue;
                            }
                            return Some((row, self.$a.take(row), $( self.$t.take(row) ),+));
                        }
                    }
                }

                Join { $a: $a.start(), $($t: $t.start()),+ }
            }
        )*
    };
}

joins! {
    /// The rows `a` holds that every other required term holds and no [`Not`] term does, in
    /// strictly increasing ID order, with each term's item: leapfrog over the required terms, each
    /// galloping to the largest head, then the excluding terms probed, then the optional ones
    /// (G02 Design note 12).
    ///
    /// A row that lacks a required term is skipped without a word: where a missing row would be a
    /// bug, take the term as [`Opt`] and `expect` it.
    ///
    /// ```
    /// use hyperion_ecs::{join2, Column, Opt};
    ///
    /// /// A body's heat, mK.
    /// pub struct Heat(pub i64);
    ///
    /// /// A body's power draw, W.
    /// pub struct Power(pub i64);
    ///
    /// fn draw(heat: &Column<Heat>, power: &Column<Power>) -> i64 {
    ///     join2(heat, Opt(power)).map(|(_, _, power)| power.map_or(0, |p| p.0)).sum()
    /// }
    /// ```
    ///
    /// A join led by an optional term fails to compile (`a_join_led_by_an_opt_fails`):
    ///
    /// ```compile_fail
    /// use hyperion_ecs::{join2, Column, Opt};
    ///
    /// /// A body's heat, mK.
    /// pub struct Heat(pub i64);
    ///
    /// /// A body's power draw, W.
    /// pub struct Power(pub i64);
    ///
    /// fn draw(heat: &Column<Heat>, power: &Column<Power>) {
    ///     for _ in join2(Opt(power), heat) {}
    /// }
    /// ```
    ///
    /// An `Opt` of a [`Not`], which would exclude nothing, fails to compile
    /// (`an_optional_exclusion_fails_to_compile`):
    ///
    /// ```compile_fail
    /// use hyperion_ecs::{join2, Column, Not, Opt};
    ///
    /// /// A body's heat, mK.
    /// pub struct Heat(pub i64);
    ///
    /// fn draw(heat: &Column<Heat>) {
    ///     for _ in join2(heat, Opt(Not(heat))) {}
    /// }
    /// ```
    ///
    /// A column read and written in one join fails the borrow checker
    /// (`reading_and_writing_one_column_in_a_join_fails`):
    ///
    /// ```compile_fail
    /// use hyperion_ecs::{join2, Column};
    ///
    /// /// A body's heat, mK.
    /// pub struct Heat(pub i64);
    ///
    /// fn cool(heat: &mut Column<Heat>) {
    ///     for _ in join2(heat.write(), &*heat) {}
    /// }
    /// ```
    join2(a: A, b: B);
    /// As [`join2`], over three terms.
    join3(a: A, b: B, c: C);
    /// As [`join2`], over four terms.
    join4(a: A, b: B, c: C, d: D);
}

#[cfg(test)]
mod tests;
