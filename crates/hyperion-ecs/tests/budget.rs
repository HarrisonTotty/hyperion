//! The store's line budget (G02 Design note 19; Decision 9).
//!
//! The one rule G01's `count.py` and this test share (R3.38): after `cargo fmt --all`, a line
//! counts unless, trimmed, it is empty or starts with `//`; a block comment's lines count. The
//! store's count, `src/`, `tests/` and `benches/`, stays within the limit G01's report sets
//! (Decision 9), 6,100 provisional until then (L4.7), so the budget binds every later extension
//! (R1.1).

use std::path::{Path, PathBuf};

/// The budget, lines with tests and bench (Decision 9: G01's report sets the limit; 6,100
/// provisional until then, decide-4).
const BUDGET: usize = 6_100;

/// Whether a line counts: trimmed, it is neither empty nor starts with `//`.
fn counts(line: &str) -> bool {
    let trimmed = line.trim();
    !trimmed.is_empty() && !trimmed.starts_with("//")
}

/// The counted lines of a file's text.
fn count(text: &str) -> usize {
    text.lines().filter(|line| counts(line)).count()
}

/// Every Rust source under `dir`, recursively, sorted.
fn rust_sources(dir: &Path) -> Vec<PathBuf> {
    let mut found = Vec::new();
    let mut pending = vec![dir.to_path_buf()];
    while let Some(dir) = pending.pop() {
        let entries = match std::fs::read_dir(&dir) {
            Ok(entries) => entries,
            // `benches/` arrives with the store's bench (G02.T7); every other directory exists.
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => continue,
            Err(e) => panic!("{} is unreadable: {e}", dir.display()),
        };
        for entry in entries {
            let path = entry.expect("a directory entry is readable").path();
            if path.is_dir() {
                pending.push(path);
            } else if path.extension().is_some_and(|e| e == "rs") {
                found.push(path);
            }
        }
    }
    found.sort();
    found
}

/// The store's counted lines: `src/`, `tests/` and `benches/`.
fn store_lines() -> usize {
    let root = Path::new(env!("CARGO_MANIFEST_DIR"));
    ["src", "tests", "benches"]
        .iter()
        .flat_map(|dir| rust_sources(&root.join(dir)))
        .map(|path| count(&std::fs::read_to_string(&path).expect("a source is readable")))
        .sum()
}

#[test]
fn the_store_stays_within_its_budget() {
    let lines = store_lines();
    println!("the store counts {lines} lines against a budget of {BUDGET}");
    assert!(lines > 0, "the store's sources are found");
    assert!(
        lines <= BUDGET,
        "the store counts {lines} lines, over its budget of {BUDGET} (Decision 9): a task that \
         would pass it comes to a ruling before it lands"
    );
}

/// G01's fixture for the rule (`tools/ecs-spike/fixtures/budget_sample.rs` on the spike's branch),
/// which its first line says it counts.
const SAMPLE: &str = r#"// count: 13
//! A fixture for the one line rule (plan G01, Design note 8): `count.py` and the store's
//! `tests/budget.rs` both count this file's lines as its first line says.

/// A doc comment does not count.
pub fn counted() -> u64 {
    // A comment does not count, however indented.
    let a = 1; // a trailing comment leaves its line counted

    /* A block comment's lines count:
    this one,
    and the closing one. */
    let s = "// a string's line counts unless the line starts with //";
    a + u64::try_from(s.len()).unwrap_or(0)
}

/*
 * Each line of this block counts too.
 */
#[cfg(test)]
mod tests;
"#;

#[test]
fn the_count_skips_blank_and_comment_lines() {
    let declared: usize = SAMPLE
        .lines()
        .next()
        .and_then(|line| line.strip_prefix("// count: "))
        .and_then(|n| n.trim().parse().ok())
        .expect("the fixture's first line declares its count");
    assert_eq!(count(SAMPLE), declared);
    assert_eq!(declared, 13);
    assert_eq!(count("a\n\n  // b\n/// c\n  /* d\n e */\n"), 3);
}
