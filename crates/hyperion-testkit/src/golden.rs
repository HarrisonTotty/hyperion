//! Golden files: exact expected output, checked in beside the tests.
//!
//! A golden file lives at `crates/<crate>/tests/golden/<name>.golden`. Its first line is
//! `# generator_version = <n>`, written by [`GoldenWriter::header`]; a play golden, the game's,
//! has `# play_version = <p>` as its second line, both written by [`GoldenWriter::play_header`]. A
//! test builds the text it expects with a [`GoldenWriter`] and hands it to
//! [`golden!`](crate::golden!), which compares it with the file byte for byte, each version first.
//!
//! When generated output changes on purpose, `GENERATOR_VERSION` is bumped and `just bless`
//! rewrites the files in the same commit; when play output does, `PLAY_VERSION` is (plan G03,
//! Design note 15). `just bless` sets `HYPERION_BLESS=1`. CI sets `CI`, and
//! blessing under `CI` panics, so CI can never paper over a change.
//!
//! On `wasm32-unknown-unknown`, the client's target, a test cannot read files, so
//! [`golden!`](crate::golden!) embeds the file in the test binary and compares it with
//! [`check_embedded`], which shares every check with [`check`] and never blesses: golden files are
//! blessed natively, then compared on every target.

use std::ffi::OsStr;
use std::fmt::Write as _;
use std::path::{Path, PathBuf};

/// Environment variable that, set to `1`, makes [`check`] write golden files.
pub const BLESS_VAR: &str = "HYPERION_BLESS";

/// Environment variable whose presence forbids blessing.
pub const CI_VAR: &str = "CI";

const HEADER_PREFIX: &str = "# generator_version = ";

const BLESS_HINT: &str = "if this change is intended, bump GENERATOR_VERSION and run `just bless`";

const PLAY_PREFIX: &str = "# play_version = ";

const PLAY_BLESS_HINT: &str = "if this change to play is intended, bump PLAY_VERSION and re-bless \
     the game's goldens by test name (`HYPERION_BLESS=1 cargo test -p hyperion-game <name>`)";

/// What [`check_in_mode`] does with the text it is given.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Mode {
    /// Compare the text with the golden file and panic on any difference.
    Compare,
    /// Write the text to the golden file, creating directories as needed.
    Bless,
    /// Blessing was requested where it is forbidden (under CI): panic.
    BlessForbidden,
}

impl Mode {
    /// Reads the mode from the process environment.
    ///
    /// [`BLESS_VAR`] set to `1` asks for a bless. If [`CI_VAR`] is set as well, to anything, the
    /// result is [`Mode::BlessForbidden`].
    #[must_use]
    pub fn from_env() -> Self {
        Self::from_vars(
            std::env::var_os(BLESS_VAR).as_deref(),
            std::env::var_os(CI_VAR).as_deref(),
        )
    }

    /// The mode for the given values of [`BLESS_VAR`] and [`CI_VAR`], `None` where unset.
    #[must_use]
    pub fn from_vars(bless: Option<&OsStr>, ci: Option<&OsStr>) -> Self {
        let bless = bless.is_some_and(|v| v == "1");
        match (bless, ci.is_some()) {
            (false, _) => Self::Compare,
            (true, false) => Self::Bless,
            (true, true) => Self::BlessForbidden,
        }
    }
}

/// Compares `actual` with the golden file `name` of the crate at `manifest_dir`.
///
/// Equivalent to [`check_in_mode`] with [`Mode::from_env`]. Tests normally call this through
/// [`golden!`](crate::golden!), which supplies the calling crate's manifest directory.
///
/// # Panics
///
/// As [`check_in_mode`].
pub fn check(manifest_dir: &str, name: &str, actual: &str) {
    check_in_mode(Mode::from_env(), Path::new(manifest_dir), name, actual);
}

/// Compares `actual` with `<manifest_dir>/tests/golden/<name>.golden`, or writes it there.
///
/// `actual` must begin with the header line that [`GoldenWriter::header`] writes. The header
/// carries the generator version the test was built against.
///
/// # Panics
///
/// - If `actual` does not begin with a header line.
/// - If `actual` has a line with trailing whitespace or does not end in exactly one line break.
///   The repository's pre-commit hooks strip both, so such a file would change on commit and then
///   fail to match.
/// - In [`Mode::Compare`]: if the file cannot be read; if the file's header names a different
///   generator version from `actual`'s, which is what forces goldens to be regenerated in the
///   commit that bumps the version; if the two carry different play versions, or only one of them
///   a play line, naming `PLAY_VERSION`; or if the two differ anywhere, naming the path, the first
///   differing line number and both lines.
/// - In [`Mode::Bless`]: if the file cannot be written.
/// - In [`Mode::BlessForbidden`]: always.
pub fn check_in_mode(mode: Mode, manifest_dir: &Path, name: &str, actual: &str) {
    let path = golden_path(manifest_dir, name);
    let shown = path.display().to_string();
    let actual_version = checked_actual_version(&shown, actual);

    match mode {
        Mode::Compare => {}
        Mode::Bless => {
            if let Some(parent) = path.parent() {
                std::fs::create_dir_all(parent)
                    .unwrap_or_else(|e| panic!("cannot create {}: {e}", parent.display()));
            }
            std::fs::write(&path, actual).unwrap_or_else(|e| panic!("cannot write {shown}: {e}"));
            return;
        }
        Mode::BlessForbidden => panic!(
            "refusing to bless {shown}: {BLESS_VAR} is set under {CI_VAR}; \
             golden files are blessed on a developer machine and committed"
        ),
    }

    let expected = std::fs::read_to_string(&path)
        .unwrap_or_else(|e| panic!("cannot read golden file {shown}: {e}; {BLESS_HINT}"));
    compare(&shown, &expected, actual_version, actual);
}

/// Compares `actual` with `expected`, the text of the golden file `name` embedded in the test
/// binary.
///
/// This is what [`golden!`](crate::golden!) calls on `wasm32-unknown-unknown`, the browser target,
/// where a test cannot read files: the macro embeds the file with `include_str!`, so a golden that
/// does not exist yet fails to compile there. It is [`check_embedded_in_mode`] with
/// [`Mode::from_env`]; on the browser target the environment reads nothing, so the mode there is
/// always [`Mode::Compare`].
///
/// # Panics
///
/// As [`check_embedded_in_mode`].
pub fn check_embedded(name: &str, expected: &str, actual: &str) {
    check_embedded_in_mode(Mode::from_env(), name, expected, actual);
}

/// Compares `actual` with `expected`, the embedded text of the golden file `name`, with the checks
/// [`check_in_mode`] makes when it compares. It never blesses: golden files are blessed natively,
/// where they can be written, and then embedded (plan R04, Design note 14).
///
/// # Panics
///
/// - If `actual` does not begin with a header line, has a line with trailing whitespace, or does
///   not end in exactly one line break, as [`check_in_mode`].
/// - If `mode` is not [`Mode::Compare`]: golden files are blessed natively.
/// - If `expected`'s header names a different generator version from `actual`'s, if their play
///   versions differ, naming `PLAY_VERSION`, or if the two differ anywhere, naming the file, the
///   first differing line number and both lines.
pub fn check_embedded_in_mode(mode: Mode, name: &str, expected: &str, actual: &str) {
    let shown = format!("{name}.golden (embedded)");
    let actual_version = checked_actual_version(&shown, actual);
    assert!(
        mode == Mode::Compare,
        "cannot bless {shown}: golden files are blessed natively, then embedded"
    );
    compare(&shown, expected, actual_version, actual);
}

/// The generator version in `actual`'s header, once `actual` is known to survive the commit hooks.
fn checked_actual_version(shown: &str, actual: &str) -> u32 {
    let actual_version = header_version(actual).unwrap_or_else(|| {
        panic!(
            "golden text for {shown} must begin with `{HEADER_PREFIX}<n>`: use GoldenWriter::header"
        )
    });
    if let Err(problem) = survives_the_commit_hooks(actual) {
        panic!("golden text for {shown} {problem}: the pre-commit hooks would rewrite the file");
    }
    actual_version
}

/// Panics unless `expected`, the golden file shown as `shown`, carries `actual_version` in its
/// header and `actual`'s play version, if any, and equals `actual`, naming the first differing
/// line.
fn compare(shown: &str, expected: &str, actual_version: u32, actual: &str) {
    match header_version(expected) {
        Some(v) if v == actual_version => {}
        Some(v) => panic!(
            "golden file {shown} has header generator_version = {v}, \
             but the test expects generator_version = {actual_version}; {BLESS_HINT}"
        ),
        None => panic!("golden file {shown} has no `{HEADER_PREFIX}<n>` header; {BLESS_HINT}"),
    }
    if let Some(mismatch) = play_mismatch(expected, actual) {
        panic!("{}", mismatch.message(shown));
    }

    if expected == actual {
        return;
    }

    let mut expected_lines = expected.split('\n');
    let mut actual_lines = actual.split('\n');
    let mut number = 1_usize;
    loop {
        match (expected_lines.next(), actual_lines.next()) {
            (Some(e), Some(a)) if e == a => number += 1,
            (e, a) => panic!(
                "golden file {shown} differs at line {number}\n  \
                 golden: {}\n  actual: {}\n{BLESS_HINT}",
                e.unwrap_or("<end of file>"),
                a.unwrap_or("<end of text>"),
            ),
        }
    }
}

/// Whether `text` is left alone by the `trailing-whitespace` and `end-of-file-fixer` hooks.
fn survives_the_commit_hooks(text: &str) -> Result<(), String> {
    if !text.ends_with('\n') || text.ends_with("\n\n") {
        return Err("does not end in exactly one line break".to_owned());
    }
    match text
        .split('\n')
        .position(|line| line.ends_with([' ', '\t']))
    {
        Some(i) => Err(format!("has trailing whitespace on line {}", i + 1)),
        None => Ok(()),
    }
}

fn golden_path(manifest_dir: &Path, name: &str) -> PathBuf {
    let mut path = manifest_dir.join("tests").join("golden");
    path.extend(name.split('/'));
    path.set_extension("golden");
    path
}

fn header_version(text: &str) -> Option<u32> {
    let first = text.split('\n').next()?;
    first.strip_prefix(HEADER_PREFIX)?.parse().ok()
}

/// The play version on `text`'s second line, `# play_version = <p>`, if it has one.
fn play_version(text: &str) -> Option<u32> {
    let second = text.split('\n').nth(1)?;
    second.strip_prefix(PLAY_PREFIX)?.parse().ok()
}

/// How a golden file's play version and the text's disagree, which [`compare`] refuses, naming
/// `PLAY_VERSION`. A golden written without a play line refuses play text, and a play golden
/// refuses text without one, so that a generator golden and a play golden never stand in for each
/// other.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
enum PlayMismatch {
    /// Both carry a play line, with different versions.
    Differ { golden: u32, test: u32 },
    /// The golden has no play line, and the text has one.
    NotInGolden { test: u32 },
    /// The golden has a play line, and the text has none.
    NotInText { golden: u32 },
}

impl PlayMismatch {
    /// The failure for the golden file shown as `shown`.
    fn message(self, shown: &str) -> String {
        match self {
            Self::Differ { golden, test } => format!(
                "golden file {shown} has header play_version = {golden}, \
                 but the test expects play_version = {test}; {PLAY_BLESS_HINT}"
            ),
            Self::NotInGolden { test } => format!(
                "golden file {shown} has no `{PLAY_PREFIX}<n>` line, \
                 but the test writes play text at play_version = {test}; {PLAY_BLESS_HINT}"
            ),
            Self::NotInText { golden } => format!(
                "golden file {shown} has header play_version = {golden}, \
                 but the test writes no play line; a play golden's text begins with \
                 GoldenWriter::play_header and PLAY_VERSION"
            ),
        }
    }
}

/// How `expected`, a golden file's text, and `actual` disagree on the play version, or `None`
/// when they carry the same one or neither a play line.
fn play_mismatch(expected: &str, actual: &str) -> Option<PlayMismatch> {
    match (play_version(expected), play_version(actual)) {
        (None, None) => None,
        (Some(golden), Some(test)) if golden == test => None,
        (Some(golden), Some(test)) => Some(PlayMismatch::Differ { golden, test }),
        (None, Some(test)) => Some(PlayMismatch::NotInGolden { test }),
        (Some(golden), None) => Some(PlayMismatch::NotInText { golden }),
    }
}

/// Checks `actual` against the calling crate's golden file `name`.
///
/// `golden!("rng/streams", &text)` reads `tests/golden/rng/streams.golden` under the calling
/// crate's manifest directory. See [`golden::check`](crate::golden::check).
///
/// On `wasm32-unknown-unknown`, the browser target, where a test cannot read files, it embeds the
/// file with `include_str!` instead and calls
/// [`golden::check_embedded`](crate::golden::check_embedded): there `name` must be a string literal
/// and the file must exist when the test is compiled. Elsewhere `name` may be computed. Each arm
/// sits behind a `#[cfg]` that the calling crate resolves, and the stripped arm is removed before
/// its `include_str!` expands (plan R04, Design note 14).
#[macro_export]
macro_rules! golden {
    ($name:expr, $actual:expr $(,)?) => {{
        #[cfg(all(target_arch = "wasm32", target_os = "unknown"))]
        $crate::golden::check_embedded(
            $name,
            include_str!(concat!(
                env!("CARGO_MANIFEST_DIR"),
                "/tests/golden/",
                $name,
                ".golden"
            )),
            $actual,
        );
        #[cfg(not(all(target_arch = "wasm32", target_os = "unknown")))]
        $crate::golden::check(env!("CARGO_MANIFEST_DIR"), $name, $actual);
    }};
}

/// Builds the text of a golden file, one line at a time.
///
/// # Examples
///
/// ```
/// use hyperion_testkit::golden::GoldenWriter;
///
/// let mut w = GoldenWriter::new();
/// w.header(1);
/// w.u64_hex("word[0]", 0xdead_beef);
/// w.f64("half", 0.5);
/// assert_eq!(
///     w.finish(),
///     "# generator_version = 1\nword[0] = 0x00000000deadbeef\nhalf = 0x3fe0000000000000  # 0.5\n",
/// );
/// ```
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct GoldenWriter {
    text: String,
}

impl GoldenWriter {
    /// Creates an empty writer.
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    /// Writes the header line, `# generator_version = <version>`. It must be the first line.
    ///
    /// # Panics
    ///
    /// If anything has been written already.
    pub fn header(&mut self, version: u32) {
        assert!(
            self.text.is_empty(),
            "the header must be the first line of a golden file"
        );
        self.push(format_args!("{HEADER_PREFIX}{version}"));
    }

    /// Writes the header of a play golden, two lines: `# generator_version = <generator>`, then
    /// `# play_version = <play>`. They must be the first lines.
    ///
    /// The game's goldens pin play, which moves with either version: a change to the generator
    /// moves what play reads, and a change to the rules moves what it does. [`check`] compares
    /// both, naming `PLAY_VERSION` for the second (plan G03, Design note 15).
    ///
    /// # Panics
    ///
    /// If anything has been written already.
    pub fn play_header(&mut self, generator: u32, play: u32) {
        self.header(generator);
        self.push(format_args!("{PLAY_PREFIX}{play}"));
    }

    /// Writes `line` verbatim.
    ///
    /// # Panics
    ///
    /// If `line` contains a line break.
    pub fn line(&mut self, line: &str) {
        assert!(
            !line.contains(['\n', '\r']),
            "a golden line may not contain a line break"
        );
        self.push(format_args!("{line}"));
    }

    /// Writes `label = 0x<16 hexadecimal digits>`.
    pub fn u64_hex(&mut self, label: &str, value: u64) {
        self.push(format_args!("{label} = 0x{value:016x}"));
    }

    /// Writes `label = 0x<bits as 16 hexadecimal digits>  # <shortest round-trip decimal>`.
    ///
    /// The bits are what is pinned. The decimal is for the reader.
    ///
    /// # Panics
    ///
    /// If `value` is a NaN, whose bits are unspecified and must never be pinned.
    pub fn f64(&mut self, label: &str, value: f64) {
        assert!(
            !value.is_nan(),
            "{label} is NaN: the bits of a NaN are unspecified"
        );
        self.push(format_args!(
            "{label} = 0x{:016x}  # {value:?}",
            value.to_bits()
        ));
    }

    /// The text written so far.
    #[must_use]
    pub fn as_str(&self) -> &str {
        &self.text
    }

    /// Consumes the writer and returns the text.
    #[must_use]
    pub fn finish(self) -> String {
        self.text
    }

    fn push(&mut self, line: std::fmt::Arguments<'_>) {
        self.text
            .write_fmt(line)
            .expect("writing to a String cannot fail");
        self.text.push('\n');
    }
}

/// The FNV-1a 64 offset basis.
const FNV_OFFSET: u64 = 0xcbf2_9ce4_8422_2325;

/// The FNV-1a 64 prime.
const FNV_PRIME: u64 = 0x0000_0100_0000_01b3;

/// FNV-1a 64 over `bytes`, continuing from `hash`.
fn fnv1a(hash: u64, bytes: &[u8]) -> u64 {
    bytes
        .iter()
        .fold(hash, |h, &b| (h ^ u64::from(b)).wrapping_mul(FNV_PRIME))
}

/// A digest of `values` for a golden file: FNV-1a 64 over each value's IEEE 754 bits as eight
/// little-endian bytes, in order.
///
/// The offset basis is `0xcbf29ce484222325` and the prime `0x100000001b3`; each byte is xor-ed into
/// the hash, which is then multiplied by the prime modulo 2⁶⁴. A TypeScript twin reproduces it
/// over the bytes of a `Float64Array` on a little-endian machine. Float bits are hashed here, in the
/// testkit, and never in a determinism crate, whose `clippy.toml` bans reading them (plan R05,
/// Design note 13). A `-0.0` and a `0.0` give different digests.
#[must_use]
pub fn f64_digest(values: &[f64]) -> u64 {
    values
        .iter()
        .fold(FNV_OFFSET, |h, v| fnv1a(h, &v.to_le_bytes()))
}

/// A digest of `values` for a golden file: FNV-1a 64 over each value's IEEE 754 bits as four
/// little-endian bytes, in order (plan R05, T5).
///
/// As [`f64_digest`], with the same offset basis and prime; a TypeScript twin reproduces it over
/// the bytes of a `Float32Array` on a little-endian machine (R05.T10.b). A `-0.0` and a `0.0` give
/// different digests.
#[must_use]
pub fn f32_digest(values: &[f32]) -> u64 {
    values
        .iter()
        .fold(FNV_OFFSET, |h, v| fnv1a(h, &v.to_le_bytes()))
}

/// A 32-bit digest of `values` for a golden file that a JavaScript test recomputes with
/// `Math.imul`: `MurmurHash3`'s 32-bit body (Austin Appleby's `MurmurHash3_x86_32`, from seed 0)
/// over each value's IEEE 754 bits as two words, the high word first, then its finaliser over the
/// count of words (plan R08, R08.T20).
///
/// A NaN, whose bits are not specified, is hashed as `0x7ff8_0000_0000_0000`, so that the digest
/// pins only that a value is a NaN. A `-0.0` and a `0.0` give different digests. The values are
/// read once, in order, so a sweep can pass them as an iterator.
#[must_use]
pub fn f64_word_digest(values: impl IntoIterator<Item = f64>) -> u32 {
    let mut hash = 0_u32;
    let mut words = 0_u32;
    let mut word = |w: u32| {
        let k = w
            .wrapping_mul(0xcc9e_2d51)
            .rotate_left(15)
            .wrapping_mul(0x1b87_3593);
        hash = (hash ^ k)
            .rotate_left(13)
            .wrapping_mul(5)
            .wrapping_add(0xe654_6b64);
        words = words.wrapping_add(1);
    };
    for value in values {
        let bits = if value.is_nan() {
            0x7ff8_0000_0000_0000
        } else {
            value.to_bits()
        };
        let [b0, b1, b2, b3, b4, b5, b6, b7] = bits.to_be_bytes();
        word(u32::from_be_bytes([b0, b1, b2, b3]));
        word(u32::from_be_bytes([b4, b5, b6, b7]));
    }
    let mut h = hash ^ words;
    h ^= h >> 16;
    h = h.wrapping_mul(0x85eb_ca6b);
    h ^= h >> 13;
    h = h.wrapping_mul(0xc2b2_ae35);
    h ^ (h >> 16)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[cfg(all(target_arch = "wasm32", target_os = "unknown"))]
    use wasm_bindgen_test::wasm_bindgen_test as test;

    #[test]
    fn f64_word_digest_hashes_each_values_words_high_first() {
        // No words: the finaliser of 0 is 0. The others are an independent Python transcription's
        // (the body and finaliser of Appleby's `MurmurHash3_x86_32`, the count of words in place of
        // the length).
        assert_eq!(f64_word_digest([]), 0);
        assert_eq!(f64_word_digest([1.0]), 0x25d4_8799);
        assert_eq!(f64_word_digest([1.0, f64::NAN, -0.0]), 0xc27a_ed66);
        assert_eq!(f64_word_digest([-f64::NAN]), f64_word_digest([f64::NAN]));
        assert_ne!(f64_word_digest([0.0]), f64_word_digest([-0.0]));
        assert_ne!(f64_word_digest([1.0, 2.0]), f64_word_digest([2.0, 1.0]));
    }

    #[test]
    fn f32_digest_hashes_each_values_little_endian_bits() {
        assert_eq!(f32_digest(&[]), FNV_OFFSET);
        // 1.0f32 is 0x3f800000: bytes 00 00 80 3f; FNV-1a by hand over them.
        let mut h = FNV_OFFSET;
        for b in [0x00_u8, 0x00, 0x80, 0x3f] {
            h = (h ^ u64::from(b)).wrapping_mul(FNV_PRIME);
        }
        assert_eq!(f32_digest(&[1.0]), h);
        assert_eq!(f32_digest(&[1.0]), 0x4b72_477f_9c5c_2f98);
        assert_ne!(f32_digest(&[0.0]), f32_digest(&[-0.0]));
    }

    #[test]
    fn fnv1a_matches_its_published_vectors() {
        // The FNV test suite's "" and "a" (Fowler, Noll and Vo, isthe.com/chongo/tech/comp/fnv).
        assert_eq!(fnv1a(FNV_OFFSET, b""), 0xcbf2_9ce4_8422_2325);
        assert_eq!(fnv1a(FNV_OFFSET, b"a"), 0xaf63_dc4c_8601_ec8c);
        assert_eq!(fnv1a(FNV_OFFSET, b"foobar"), 0x8594_4171_f739_67e8);
    }

    #[test]
    fn f64_digest_hashes_each_values_little_endian_bits() {
        assert_eq!(f64_digest(&[]), FNV_OFFSET);
        // 1.0 is 0x3ff0000000000000: bytes 00 00 00 00 00 00 f0 3f.
        let bytes = [0, 0, 0, 0, 0, 0, 0xf0, 0x3f];
        assert_eq!(f64_digest(&[1.0]), fnv1a(FNV_OFFSET, &bytes));
        assert_ne!(f64_digest(&[0.0]), f64_digest(&[-0.0]));
        assert_ne!(f64_digest(&[1.0, 2.0]), f64_digest(&[2.0, 1.0]));
    }

    #[test]
    fn writer_formats_each_kind_of_line() {
        let mut w = GoldenWriter::new();
        w.header(7);
        w.line("free text");
        w.u64_hex("word", u64::MAX);
        w.f64("tenth", 0.1);
        w.f64("tiny", 1e-10);
        assert_eq!(
            w.as_str(),
            "# generator_version = 7\nfree text\nword = 0xffffffffffffffff\n\
             tenth = 0x3fb999999999999a  # 0.1\ntiny = 0x3ddb7cdfd9d7bdbb  # 1e-10\n",
        );
    }

    #[test]
    fn bless_is_asked_for_by_one_and_forbidden_under_ci() {
        let one = Some(OsStr::new("1"));
        let ci = Some(OsStr::new("true"));
        assert_eq!(Mode::from_vars(None, None), Mode::Compare);
        assert_eq!(Mode::from_vars(None, ci), Mode::Compare);
        assert_eq!(Mode::from_vars(Some(OsStr::new("0")), None), Mode::Compare);
        assert_eq!(Mode::from_vars(one, None), Mode::Bless);
        assert_eq!(Mode::from_vars(one, ci), Mode::BlessForbidden);
        assert_eq!(
            Mode::from_vars(one, Some(OsStr::new(""))),
            Mode::BlessForbidden
        );
    }

    #[test]
    fn play_header_writes_both_versions() {
        let mut w = GoldenWriter::new();
        w.play_header(36, 1);
        w.u64_hex("word", 7);
        let text = w.finish();
        assert_eq!(
            text,
            "# generator_version = 36\n# play_version = 1\nword = 0x0000000000000007\n"
        );
        assert_eq!(header_version(&text), Some(36));
        assert_eq!(play_version(&text), Some(1));
        check_embedded_in_mode(Mode::Compare, "play", &text, &text);
    }

    /// The text of a play golden at `play`, or of a generator golden when `play` is `None`.
    fn play_text(play: Option<u32>) -> String {
        let mut w = GoldenWriter::new();
        match play {
            Some(play) => w.play_header(36, play),
            None => w.header(36),
        }
        w.line("a = 1");
        w.finish()
    }

    #[test]
    fn a_play_mismatch_names_play_version() {
        let mismatch = play_mismatch(&play_text(Some(1)), &play_text(Some(2)));
        assert_eq!(mismatch, Some(PlayMismatch::Differ { golden: 1, test: 2 }));
        assert_eq!(
            mismatch.map(|m| m.message("p.golden")),
            Some(
                "golden file p.golden has header play_version = 1, but the test expects \
                 play_version = 2; if this change to play is intended, bump PLAY_VERSION and \
                 re-bless the game's goldens by test name \
                 (`HYPERION_BLESS=1 cargo test -p hyperion-game <name>`)"
                    .to_owned()
            )
        );
        assert_eq!(
            play_mismatch(&play_text(Some(2)), &play_text(Some(2))),
            None
        );
        assert_eq!(play_mismatch(&play_text(None), &play_text(None)), None);
    }

    #[test]
    fn a_golden_without_a_play_line_refuses_play_text() {
        let mismatch = play_mismatch(&play_text(None), &play_text(Some(1)));
        assert_eq!(mismatch, Some(PlayMismatch::NotInGolden { test: 1 }));
        let message = PlayMismatch::NotInGolden { test: 1 }.message("g.golden");
        assert!(
            message.starts_with(
                "golden file g.golden has no `# play_version = <n>` line, but the test writes \
                 play text at play_version = 1"
            ),
            "{message}"
        );
        assert!(message.contains("PLAY_VERSION"), "{message}");
        // And the other way: a play golden refuses text without a play line.
        let mismatch = play_mismatch(&play_text(Some(1)), &play_text(None));
        assert_eq!(mismatch, Some(PlayMismatch::NotInText { golden: 1 }));
        assert!(
            PlayMismatch::NotInText { golden: 1 }
                .message("p.golden")
                .contains("PLAY_VERSION")
        );
        // The generator's line alone, or a malformed play line, is read as no play line.
        assert_eq!(play_version("# generator_version = 36\n"), None);
        assert_eq!(
            play_version("# generator_version = 36\n# play_version = x\n"),
            None
        );
    }

    #[test]
    fn header_version_reads_only_a_well_formed_first_line() {
        assert_eq!(header_version("# generator_version = 12\nrest\n"), Some(12));
        assert_eq!(header_version("rest\n# generator_version = 12\n"), None);
        assert_eq!(header_version("# generator_version = x\n"), None);
    }

    #[test]
    fn text_the_commit_hooks_would_rewrite_is_refused() {
        assert_eq!(survives_the_commit_hooks("# h\na = 1\n\nb = 2\n"), Ok(()));
        let ending = Err("does not end in exactly one line break".to_owned());
        assert_eq!(survives_the_commit_hooks("# h\na = 1"), ending);
        assert_eq!(survives_the_commit_hooks("# h\na = 1\n\n"), ending);
        assert_eq!(
            survives_the_commit_hooks("# h\na = 1 \n"),
            Err("has trailing whitespace on line 2".to_owned())
        );
    }

    #[test]
    fn check_embedded_accepts_equal_text() {
        let text = "# generator_version = 3\na = 0x0000000000000001\n";
        check_embedded_in_mode(Mode::Compare, "equal", text, text);
    }

    #[test]
    fn golden_path_nests_under_tests_golden() {
        assert_eq!(
            golden_path(Path::new("/crate"), "rng/streams"),
            Path::new("/crate/tests/golden/rng/streams.golden"),
        );
    }
}
