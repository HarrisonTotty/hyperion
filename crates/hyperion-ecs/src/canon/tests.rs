use super::*;

fn hash(words: &[u64]) -> u64 {
    let mut c = Canonicaliser::new();
    for &w in words {
        c.word(w);
    }
    c.finish().get()
}

/// The mix's known answers, pinned natively and on wasip1 (G02 Design note 16): G01's slice
/// `digest`'s, computed by `tools/ecs-spike/known_answers.py` on the spike's branch, since the
/// spike's variants share one mix. The three at counts of 3, 6 and 7 words are `known_answers.py`'s
/// `digest` of those words, which the slice's tests do not pin.
#[test]
fn known_answers() {
    assert_eq!(hash(&[]), 0xaa80_f746_6ca3_941f);
    assert_eq!(hash(&[0]), 0x8a26_972a_316b_627c);
    assert_eq!(hash(&[1, 2, 3, 4, 5]), 0x675c_d225_0022_8b1b);
    assert_eq!(hash(&[u64::MAX; 9]), 0xb951_26e7_22bd_8783);
    assert_eq!(hash(&[2, 1, 3, 4, 5]), 0xdd31_d402_e015_dc9f);
    // Every count of words mod 4, so `finish` undoes each rotation of the lanes.
    assert_eq!(hash(&[1, 2, 3]), 0xad8b_d7dc_38ea_e7d9);
    assert_eq!(hash(&[1, 2, 3, 4, 5, 6]), 0xa1da_98e8_b57f_b986);
    assert_eq!(hash(&[7; 7]), 0x83b2_10e1_fbd2_6306);
    let mut c = Canonicaliser::new();
    for x in [1.0, -0.0, 0.0, f64::NAN, 2.5e-308] {
        c.f64(x);
    }
    assert_eq!(c.finish().get(), 0xac0b_1ed3_372b_1b8e);
}

#[test]
fn each_word_and_its_position_move_the_hash() {
    let base = hash(&[1, 2, 3, 4, 5, 6, 7, 8]);
    for i in 0..8 {
        let mut words = [1, 2, 3, 4, 5, 6, 7, 8];
        words[i] ^= 1 << (i * 7);
        assert_ne!(hash(&words), base, "word {i}");
    }
    assert_ne!(
        hash(&[2, 1, 3, 4, 5, 6, 7, 8]),
        base,
        "a swap within a lane pair"
    );
    assert_ne!(
        hash(&[5, 2, 3, 4, 1, 6, 7, 8]),
        base,
        "a swap within one lane"
    );
    assert_ne!(
        hash(&[1, 2, 3, 4, 5, 6, 7, 8, 0]),
        base,
        "a trailing zero word"
    );
}

#[test]
fn minus_zero_and_zero_differ_and_every_nan_hashes_alike() {
    let of = |x: f64| {
        let mut c = Canonicaliser::new();
        x.canon(&mut c);
        c.finish()
    };
    assert_ne!(of(-0.0), of(0.0));
    let nans = [
        f64::NAN,
        -f64::NAN,
        f64::from_bits(0x7ff0_0000_0000_0001),
        f64::from_bits(0xfff8_0000_0000_0000),
    ];
    for nan in nans {
        assert_eq!(of(nan), of(f64::NAN));
    }
}

#[test]
fn a_length_separates_adjacent_slices() {
    let of = |a: &[u8], b: &[u8]| {
        let mut c = Canonicaliser::new();
        a.canon(&mut c);
        b.canon(&mut c);
        c.finish()
    };
    assert_ne!(of(&[1, 2], &[3]), of(&[1], &[2, 3]));
    let strings = |a: &str, b: &str| {
        let mut c = Canonicaliser::new();
        a.canon(&mut c);
        b.to_owned().canon(&mut c);
        c.finish()
    };
    assert_ne!(strings("ab", "c"), strings("a", "bc"));
    let mut none = Canonicaliser::new();
    Option::<u8>::None.canon(&mut none);
    let mut zero = Canonicaliser::new();
    Some(0_u8).canon(&mut zero);
    assert_ne!(none.finish(), zero.finish());
    let mut pair = Canonicaliser::new();
    (1_i32, -1_i64).canon(&mut pair);
    assert_eq!(pair.finish().get(), hash(&[1, u64::MAX]));
}
