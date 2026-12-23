use super::super::StateHash;

#[test]
fn a_state_hash_serialises_as_sixteen_hex_digits() {
    let hash = StateHash(0x0123_4567_89ab_cdef);
    let json = serde_json::to_string(&hash).unwrap();
    assert_eq!(json, "\"0123456789abcdef\"");
    assert_eq!(serde_json::from_str::<StateHash>(&json).unwrap(), hash);
    assert_eq!(hash.to_string(), "0123456789abcdef");
}
