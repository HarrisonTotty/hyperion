//! The canonicaliser and the state hash: the world's state as `u64` words, mixed in four lanes
//! (G02 Design note 16).

mod serde;

use std::fmt;

use crate::entity::{EntityId, Id, KindId};
use crate::tick::Tick;

/// A state hash: what a replay compares, the world's and each column's (G02 Design note 16).
///
/// It detects divergence and is no equality test: rows compare by their words.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct StateHash(u64);

impl StateHash {
    /// The hash's word.
    #[inline]
    #[must_use]
    pub const fn get(self) -> u64 {
        self.0
    }
}

impl fmt::Display for StateHash {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{:016x}", self.0)
    }
}

/// The multiplier of the lanes: ⌊2⁶⁴/φ⌋, odd.
const MULTIPLIER: u64 = 0x9E37_79B9_7F4A_7C15;

/// The lanes' starting values: π's first four 64-bit fraction words.
const LANES: [u64; 4] = [
    0x243F_6A88_85A3_08D3,
    0x1319_8A2E_0370_7344,
    0xA409_3822_299F_31D0,
    0x082E_FA98_EC4E_6C89,
];

/// A word stream's hash: word i goes to lane i mod 4 as `l = (l ⊕ w) × M; l ⊕= l >> 32`, and
/// `finish` folds the word count, then each lane in lane order, through `MurmurHash3`'s `fmix64`.
///
/// It takes `u64` words, never `usize`; floats go through [`Canonicaliser::f64`]. Four independent
/// chains hide the multiply's latency: the next word's lane is kept first, the others rotating
/// behind it, so no lane is picked by a run-time index and all four stay in registers (1.04 to
/// 0.79 ns a word in a release probe, G01's Risks, step 3's validation).
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub struct Canonicaliser {
    lanes: [u64; 4],
    words: u64,
}

impl Default for Canonicaliser {
    #[inline]
    fn default() -> Self {
        Canonicaliser::new()
    }
}

impl Canonicaliser {
    /// An empty stream.
    #[inline]
    #[must_use]
    pub const fn new() -> Self {
        Canonicaliser {
            lanes: LANES,
            words: 0,
        }
    }

    /// Feeds one word.
    #[inline]
    pub fn word(&mut self, w: u64) {
        let [lane, b, c, d] = self.lanes;
        let mixed = (lane ^ w).wrapping_mul(MULTIPLIER);
        self.lanes = [b, c, d, mixed ^ (mixed >> 32)];
        self.words += 1;
    }

    /// Feeds a float as its bits, every NaN as `0x7ff8_0000_0000_0000`: a NaN's bits are the
    /// target's choice, and −0.0 and +0.0 stay apart.
    #[inline]
    pub fn f64(&mut self, x: f64) {
        if x.is_nan() {
            self.word(0x7ff8_0000_0000_0000);
        } else {
            #[expect(
                clippy::disallowed_methods,
                reason = "Canonicaliser::f64, the store's one reader of float bits, NaN folded above"
            )]
            let bits = x.to_bits();
            self.word(bits);
        }
    }

    /// The stream's hash.
    #[inline]
    #[must_use]
    pub fn finish(&self) -> StateHash {
        // Back into lane order: lane 0 is the one word `words` would have gone to.
        let mut lanes = self.lanes;
        lanes.rotate_right(usize::from(self.words.to_le_bytes()[0] & 3));
        StateHash(
            lanes
                .iter()
                .fold(fmix64(self.words), |hash, &lane| fmix64(hash ^ lane)),
        )
    }
}

/// `MurmurHash3`'s 64-bit finaliser, `fmix64` (Austin Appleby's `MurmurHash3.cpp`).
#[must_use]
const fn fmix64(mut k: u64) -> u64 {
    k ^= k >> 33;
    k = k.wrapping_mul(0xFF51_AFD7_ED55_8CCD);
    k ^= k >> 33;
    k = k.wrapping_mul(0xC4CE_B9FE_1A85_EC53);
    k ^ (k >> 33)
}

/// A value's canonical words, fed in a fixed order, never `usize` or `f32`.
#[diagnostic::on_unimplemented(
    message = "`{Self}` has no canonical words",
    label = "a column's type, an event and a queue's key are hashed",
    note = "write `hyperion_ecs::canonical! {{ {Self} {{ .. }} }}` beside a type of your own; map one of another crate in its holder's, `field => expr`"
)]
pub trait Canonical {
    /// Feeds the value's words.
    fn canon(&self, c: &mut Canonicaliser);
}

/// Implements [`Canonical`] for a struct, feeding each field in the order listed, which is the
/// hash's order (G02 Design note 16).
///
/// A field may be mapped, `field => expr`. The call takes named fields,
/// `canonical! { Heat { kelvin => kelvin.value(), capacity } }`, tuple fields,
/// `canonical! { Power(watts) }`, and a unit struct, `canonical! { Flagship }`. The struct is
/// destructured, so a forgotten field fails to compile.
///
/// An enum takes `enum` and a number a variant, fed before its fields:
/// `canonical! { enum Order { Halt = 0, Turn(rate) = 1, Aim { at } = 2 } }`. The numbers are the
/// hash's, asserted distinct, so a variant keeps its own for ever; a variant or a field left out
/// fails to compile.
///
/// ```
/// /// A temperature, K.
/// #[derive(Clone, Copy)]
/// pub struct Kelvin(f64);
///
/// impl Kelvin {
///     fn value(self) -> f64 {
///         self.0
///     }
/// }
///
/// pub struct Heat {
///     kelvin: Kelvin,
///     /// The body's heat capacity, J/K.
///     capacity: f64,
/// }
///
/// hyperion_ecs::canonical! { Heat { kelvin => kelvin.value(), capacity } }
/// ```
///
/// Two variants may not share a number (`variants_sharing_a_number_fail_to_compile`):
///
/// ```compile_fail
/// pub enum Order { Halt, Turn(i32) }
///
/// hyperion_ecs::canonical! { enum Order { Halt = 1, Turn(rate) = 1 } }
/// ```
///
/// A struct with fields named as a unit fails to compile, so a tag that gains a field must hash
/// it (`canonical_of_a_unit_with_fields_fails`):
///
/// ```compile_fail
/// pub struct Flagship {
///     since: u64,
/// }
///
/// hyperion_ecs::canonical! { Flagship }
/// ```
///
/// A variant left out fails to compile (`canonical_without_a_variant_fails`):
///
/// ```compile_fail
/// pub enum Order { Halt, Turn(i32) }
///
/// hyperion_ecs::canonical! { enum Order { Halt = 0 } }
/// ```
///
/// A field left out fails to compile (`canonical_without_a_field_fails`): the example above
/// without `capacity`.
///
/// ```compile_fail
/// /// A temperature, K.
/// #[derive(Clone, Copy)]
/// pub struct Kelvin(f64);
///
/// impl Kelvin {
///     fn value(self) -> f64 {
///         self.0
///     }
/// }
///
/// pub struct Heat {
///     kelvin: Kelvin,
///     /// The body's heat capacity, J/K.
///     capacity: f64,
/// }
///
/// hyperion_ecs::canonical! { Heat { kelvin => kelvin.value() } }
/// ```
#[macro_export]
macro_rules! canonical {
    (enum $name:ident {
        $( $variant:ident $( ( $($t:ident $(=> $tmap:expr)?),+ $(,)? ) )?
            $( { $($f:ident $(=> $fmap:expr)?),+ $(,)? } )? = $num:literal ),+ $(,)?
    }) => {
        const _: () = $crate::__private::distinct(&[$($num),+]);

        impl $crate::Canonical for $name {
            fn canon(&self, c: &mut $crate::Canonicaliser) {
                match self {
                    $(
                        $name::$variant $( ( $($t),+ ) )? $( { $($f),+ } )? => {
                            c.word($num);
                            $( $( $crate::canonical!(@field c, $t $(=> $tmap)?); )+ )?
                            $( $( $crate::canonical!(@field c, $f $(=> $fmap)?); )+ )?
                        }
                    )+
                }
            }
        }
    };
    (@field $c:ident, $field:ident) => {
        $crate::Canonical::canon($field, $c);
    };
    (@field $c:ident, $field:ident => $map:expr) => {
        $crate::Canonical::canon(&$map, $c);
    };
    ($name:ident { $( $field:ident $(=> $map:expr)? ),* $(,)? }) => {
        impl $crate::Canonical for $name {
            fn canon(&self, c: &mut $crate::Canonicaliser) {
                let $name { $( $field ),* } = self;
                $( $crate::canonical!(@field c, $field $(=> $map)?); )*
            }
        }
    };
    ($name:ident ( $( $field:ident $(=> $map:expr)? ),* $(,)? )) => {
        impl $crate::Canonical for $name {
            fn canon(&self, c: &mut $crate::Canonicaliser) {
                let $name( $( $field ),* ) = self;
                $( $crate::canonical!(@field c, $field $(=> $map)?); )*
            }
        }
    };
    ($name:ident) => {
        impl $crate::Canonical for $name {
            fn canon(&self, _: &mut $crate::Canonicaliser) {
                let $name {} = self;
            }
        }
    };
}

macro_rules! words {
    ($($t:ty),*) => {
        $(
            impl Canonical for $t {
                #[inline]
                fn canon(&self, c: &mut Canonicaliser) {
                    c.word(u64::from(*self));
                }
            }
        )*
    };
}

words!(u8, u16, u32, u64, bool, std::num::NonZeroU64);

macro_rules! signed {
    ($($t:ty),*) => {
        $(
            impl Canonical for $t {
                #[inline]
                fn canon(&self, c: &mut Canonicaliser) {
                    c.word(i64::from(*self).cast_unsigned());
                }
            }
        )*
    };
}

signed!(i8, i16, i32, i64);

impl Canonical for f64 {
    #[inline]
    fn canon(&self, c: &mut Canonicaliser) {
        c.f64(*self);
    }
}

impl Canonical for EntityId {
    #[inline]
    fn canon(&self, c: &mut Canonicaliser) {
        c.word(self.get());
    }
}

impl<K> Canonical for Id<K> {
    #[inline]
    fn canon(&self, c: &mut Canonicaliser) {
        c.word(self.raw().get());
    }
}

impl Canonical for KindId {
    #[inline]
    fn canon(&self, c: &mut Canonicaliser) {
        c.word(u64::from(self.get()));
    }
}

impl Canonical for Tick {
    #[inline]
    fn canon(&self, c: &mut Canonicaliser) {
        c.word(self.get());
    }
}

impl Canonical for StateHash {
    #[inline]
    fn canon(&self, c: &mut Canonicaliser) {
        c.word(self.0);
    }
}

impl<T: Canonical> Canonical for Option<T> {
    fn canon(&self, c: &mut Canonicaliser) {
        match self {
            None => c.word(0),
            Some(value) => {
                c.word(1);
                value.canon(c);
            }
        }
    }
}

impl<T: Canonical, const N: usize> Canonical for [T; N] {
    fn canon(&self, c: &mut Canonicaliser) {
        for value in self {
            value.canon(c);
        }
    }
}

impl<T: Canonical> Canonical for [T] {
    fn canon(&self, c: &mut Canonicaliser) {
        c.word(crate::column::count(self.len()));
        for value in self {
            value.canon(c);
        }
    }
}

impl<T: Canonical> Canonical for Vec<T> {
    fn canon(&self, c: &mut Canonicaliser) {
        self.as_slice().canon(c);
    }
}

impl Canonical for str {
    fn canon(&self, c: &mut Canonicaliser) {
        c.word(crate::column::count(self.len()));
        for chunk in self.as_bytes().chunks(8) {
            let mut word = [0; 8];
            word[..chunk.len()].copy_from_slice(chunk);
            c.word(u64::from_le_bytes(word));
        }
    }
}

impl Canonical for String {
    fn canon(&self, c: &mut Canonicaliser) {
        self.as_str().canon(c);
    }
}

macro_rules! tuples {
    ($(($($name:ident),+)),*) => {
        $(
            impl<$($name: Canonical),+> Canonical for ($($name,)+) {
                #[expect(non_snake_case, reason = "the tuple's fields are named for its types")]
                fn canon(&self, c: &mut Canonicaliser) {
                    let ($($name,)+) = self;
                    $( $name.canon(c); )+
                }
            }
        )*
    };
}

tuples!((A), (A, B), (A, B, C), (A, B, C, D));

/// A column's subhash: its row count, then each row's ID and value (G02 Design note 16).
#[must_use]
pub(crate) fn column_hash<T: Canonical>(column: &crate::Column<T>) -> StateHash {
    let mut c = Canonicaliser::new();
    c.word(crate::column::count(column.len()));
    for (id, value) in column.iter() {
        id.canon(&mut c);
        value.canon(&mut c);
    }
    c.finish()
}

#[cfg(test)]
mod tests;
