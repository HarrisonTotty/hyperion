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
