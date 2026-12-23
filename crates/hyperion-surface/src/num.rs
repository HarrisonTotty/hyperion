//! Comparisons that are exact at a signed zero, and the finiteness check every height passes.
//!
//! [`min`] and [`max`] are [`hyperion_base::math`]'s, re-exported here so that the height path
//! names them as it always has (plan G03, T2.b). Rust's `f64::min` and `f64::max` may return
//! either input when the two compare equal, such as `+0.0` and `-0.0`, so a height compared through
//! them could differ in its sign bit between the server and the client; these put −0 below +0. A
//! NaN's sign is not portable either, so they refuse one, and every height is asserted finite with
//! [`assert_finite`] before it is compared or emitted (plan R05, Design note 13).

pub use hyperion_base::math::{max, min};

/// `x`, once it is known to be finite.
///
/// # Panics
///
/// If `x` is a NaN or infinite: a height that is not finite is a bug in the height function, and
/// its bits would differ between targets.
#[must_use]
#[inline]
#[track_caller]
pub fn assert_finite(x: f64) -> f64 {
    assert!(x.is_finite(), "a height must be finite, got {x}");
    x
}

#[cfg(test)]
mod tests {
    use super::*;
    use hyperion_testkit::float::assert_same_bits;
    #[cfg(all(target_arch = "wasm32", target_os = "unknown"))]
    use wasm_bindgen_test::wasm_bindgen_test as test;

    #[test]
    fn assert_finite_passes_finite_values_through() {
        assert_same_bits(assert_finite(-0.0), -0.0);
        assert_same_bits(assert_finite(1e300), 1e300);
    }
}
