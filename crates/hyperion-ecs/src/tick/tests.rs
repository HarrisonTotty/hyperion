use super::*;

#[test]
fn ticks_count_up_from_zero() {
    assert_eq!(Tick::default(), Tick::ZERO);
    assert_eq!(Tick::ZERO.get(), 0);
    assert_eq!(Tick::ZERO.next(), Tick::new(1));
    assert_eq!(Tick::new(41).next().get(), 42);
    assert!(Tick::new(3) < Tick::new(4));
}

#[test]
#[should_panic(expected = "u64::MAX ticks are 9 × 10⁹ years at 64 Hz")]
fn next_panics_past_the_last_tick() {
    let _ = Tick::new(u64::MAX).next();
}

#[cfg(feature = "serde")]
#[test]
fn a_tick_serialises_as_sixteen_lowercase_hex_digits() {
    let json = serde_json::to_string(&Tick::new(0xBEEF)).unwrap();
    assert_eq!(json, "\"000000000000beef\"");
    assert_eq!(
        serde_json::from_str::<Tick>(&json).unwrap(),
        Tick::new(0xBEEF)
    );
    assert_eq!(
        serde_json::to_string(&Tick::ZERO).unwrap(),
        "\"0000000000000000\""
    );
    for refused in ["\"000000000000BEEF\"", "48879", "\"beef\""] {
        let error = serde_json::from_str::<Tick>(refused)
            .unwrap_err()
            .to_string();
        assert!(
            error.contains("expected 16 lowercase hex digits"),
            "{refused}: {error}"
        );
    }
}
