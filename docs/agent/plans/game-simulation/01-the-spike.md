# Plan G01: The spike: three stores on one slice

- **Milestone:** none: step 1 of the brainstorm's
  [Suggested order of attack](../../brainstorming/game-simulation-ecs.md#suggested-order-of-attack).
  G01.T1 lands with the plans; T2 to T13 run on the spike's lane branch, are never merged, and land
  only their report (README, "The spike's results").
- **Depends on:** no plan. The lane starts from the commit that lands the plans and G01.T1, on
  `main` at `0271f7e57` or later. Its primary cut is [G02](02-the-store.md)'s design (R2.6).
- **Specification sections covered** (in
  [the brainstorm](../../brainstorming/game-simulation-ecs.md)): "The choice" ("What would reopen
  it", and "Containment" as the bevy variant's setup); the unverified items of "The lint and the
  libraries' derives" and of "Sources"; "The store" and "Entities and the generator's IDs", as the
  primary cut; of "The schedule and the tick", the event slice; Decision 5; step 1. From the
  README: Conventions, "Task IDs" and "The spike's results". Rulings R1.3, R1.5, R1.10, R2.1, R2.5
  to R2.8, R3.1 to R3.4, R3.31, R3.38, R4.1 to R4.8, R5.2 and R6.7, and the owner's O1 (Decision
  8's remedies) and Decision 10 (lines gate nothing: it retires C1, C3 and C4, O2's and Decision
  9's limit and the rulings' line clauses; decide-6).

## Goal

When this plan is done the plan tools read G task IDs, and `docs/measurements/ecs-spike/` holds the
spike's report: one slice (10 ships of 50 modules, drones and missiles, churn, a view, a snapshot,
then a decoy) built on the primary cut of our store, on bevy_ecs 0.20.1 and on ID-ordered typed
arenas, the three agreeing on every state digest natively and on wasip1, each with load identity;
the event slice on our store; every figure step 1 lists, each defined here before it is measured,
the line counts among them as figures only (Decision 10); the reopening condition of "The choice",
C2, computed by a script from those figures, with its p99 reading beside it; the store's
alternatives decided by rules fixed here and in G02's Design note 21; and the brainstorm's
unverified claims settled, bytemuck's apart. If C2 is met, or its p99 reading differs, the report
says so first, its figures go to the owner (Decision 5) and G02 waits.

## Scope and non-goals

- In scope: T1, the tooling. On the lane: the shared slice, the primary cut with the tests R2.1
  names, the three variants, the decoy, the event slice, the probes, the harness, the conditional
  alternatives, one measurement run and the report.
- Not here: anything that lands but T1 and the report. No `hyperion-ecs` or `hyperion-game` (G02,
  G03): the lane's crates are `spike-*`, archived with the branch. No gameplay: the kernels are
  stand-ins with fixed constants. No run on the owner's machines (R1.10): the 4 ms line on the
  i7-8665U is G03's ask. Not settled: the bytemuck claim (spec:869-871).

## Provides

T1, in the tools on `main`:

```python
PREFIX_SETS = {"P": "galaxy-generation", "R": "rendering-and-planets", "G": "game-simulation"}
ID_RE = re.compile(r"([PRG])(\d{2})\.T(\d+)(?:\.([a-z]+)(?:\.([a-z]+))?)?")  # and each marker
PLAN_REF  # a third group on main (a fourth after the W merge): "G02", "G02's", "plan G02"
```

`plan_code` returns "G02" from that group; `select_checks.py`'s `TASK_RE` takes `[PRG]`, and the
issue queue's `task_id_pattern` (`.claude/gh-collab/config.json`, `fakes.py`) takes
`(?P<plan>[PRG]\d{2})`.

The report, which lands: `docs/measurements/ecs-spike/README.md` (Design note 15), `figures.json`
(every figure by its ID below, with its inputs and the commit measured) and `runs.jsonl` (one line
per timed run). For G02: the primary cut as built (Design note 5), each alternative's outcome by
Design note 6's rules, the only ways G02 departs from the cut (R2.6; G02 Design note 21), and K5's
outcome for G02.T4.b (R4.8).

On the lane only, the seam each variant implements:

```rust
// crates/spike-slice/src/lib.rs
pub enum Load { Design, Churn, Battle }           // Battle: S2's case alone (Design note 2)
pub struct Words(Vec<u64>);                       // reused between calls
pub trait SliceWorld: Sized {
    type Snapshot: serde::Serialize + serde::de::DeserializeOwned;
    fn build(load: Load) -> Self;                 // Design note 2's entities, in ID order
    fn tick(&mut self);                           // Design note 3, its view rebuild included
    fn snapshot(&self) -> Self::Snapshot;
    fn restore(snapshot: Self::Snapshot) -> Self; // the view rebuilt in full (R2.4)
    fn columns(&self, out: &mut Words);           // these three in each variant's src/digest.rs
    fn counters(&self, out: &mut Words);
    fn view(&self, out: &mut Words);
}
// crates/spike-slice/src/digest.rs and src/testing.rs, the harness files
pub fn digest(words: &Words) -> u64;              // one digest for every variant
pub fn word(x: f64) -> u64;                       // the crate's one float-bits `#[expect]`
pub mod testing { /* assert_load_identity::<W>, assert_matches_golden::<W> */ }
```

## Consumes

- **G02:** its Design notes 2 to 20 and 22 as the primary cut (Design note 5) and its Provides on
  the feature list as the cut's API; note 21's rules; and the tests its tasks name, which the cut
  carries (R2.1).
- `hyperion_sim::time::{UniverseTime, Span}` (`crates/hyperion-sim/src/time.rs:149`), under the
  event slice's time key.
- The workspace: `members = ["crates/*"]` (`Cargo.toml:3`), its lints (`Cargo.toml:74-80`) and
  `unused_dependencies = "deny"` (`Cargo.toml:88-89`), the toolchain 1.100.0
  (`rust-toolchain.toml`), `criterion` 0.8.2 (`Cargo.toml:24`), `just _wasip1` (`justfile:907`),
  and `clippy_bans.rs`'s rule that every crate but three has its own `clippy.toml` banning float
  bits (`crates/hyperion-testkit/tests/clippy_bans.rs:50, 195-237`).

## Design notes

Read on 2026-12-11, for bevy_ecs 0.20.1: its features (`std`, `debug`, `multi_threaded`; by
default `async_executor`, `backtrace`, `bevy_reflect`, `std`),
<https://docs.rs/crate/bevy_ecs/0.20.1/features>; `ScheduleBuildSettings` (`ambiguity_detection`,
`shuffle_seed` under `debug`) and `SingleThreadedExecutor`, whose page says nothing of order,
under <https://docs.rs/bevy_ecs/0.20.1/bevy_ecs/schedule/>; `RemovedComponents`, kept until
`World::clear_trackers`,
<https://docs.rs/bevy_ecs/0.20.1/bevy_ecs/lifecycle/struct.RemovedComponents.html>. DHAT's
`--tool=dhat` and "Total" blocks: <https://valgrind.org/docs/manual/dh-manual.html>. dhat 0.3.3's
heap-usage testing: <https://docs.rs/dhat/latest/dhat/> (read for R4.8, 2026-12-14).

1. **The lane's crates.** Each is a workspace member under `crates/` with
   `[lints] workspace = true`, its own `clippy.toml` (the sim's, copied: `clippy_bans.rs` requires
   one) and `opt-level = 2` in the dev profile, as the sim's (`Cargo.toml:139`). A crate T2 makes
   ahead of its task is an empty library with no dependency, and each task adds the dependencies
   its code uses, since `unused_dependencies` fails a `--workspace` build on one unused.

   | Crate           | Holds                                                          | Depends on                                                |
   | --------------- | -------------------------------------------------------------- | --------------------------------------------------------- |
   | `spike-slice`   | components, kernels, loads, churn, `SliceWorld`; harness files | serde; bevy_ecs (`bevy`)                                  |
   | `spike-store`   | the primary cut (note 5) and G02's tests for it                | nothing; serde (`serde`)                                  |
   | `spike-ours`    | the slice on the store                                         | slice, store                                              |
   | `spike-bevy`    | the slice on bevy_ecs                                          | slice, `bevy_ecs`                                         |
   | `spike-arenas`  | the slice on arenas; the arena type in `src/arena.rs`          | slice                                                     |
   | `spike-events`  | the event slice (note 7)                                       | store, hyperion-sim                                       |
   | `spike-probe`   | the derive, executor and allocator probes (note 10)            | `bevy_ecs`; dhat (tests)                                  |
   | `spike-alt`     | the alternatives and their micro-benchmarks (note 6)           | store, slice, criterion; events (dev: S5's log, decide-6) |
   | `spike-harness` | `spike-run`, the timing runner (note 9)                        | variants, store, events; alt (T12)                        |

   Scripts go in `tools/ecs-spike/`: `count.py` (note 8), `measure.sh` (notes 9, 10), `verdict.py`
   (note 11). No spike crate joins `wasip1_crates`; wasip1 suites run as
   `just _wasip1 nextest run --target wasm32-wasip1 -p <crate>`, so that bevy failing to build
   there is a figure, not a red `just ci`.

2. **The slice, fixed.** Built ship by ship in ID order: a ship, its 50 modules, 2 drones, 2
   missiles targeting the next ship (the last the first), and after T7 a decoy. The design load is
   step 1's ten ships, 560 entities after T7, and static; the churn load is it 17 times over plus
   the rounds, 10,020 live entities in steady state.

   | Kind      | Components                                                     | Design | Churn     |
   | --------- | -------------------------------------------------------------- | ------ | --------- |
   | `Ship`    | `Kinematics`, `Heat`, `HullLoad`, `Signature`                  | 10     | 170       |
   | `Module`  | `Heat`, `Power`, `PartOf(Id<Ship>)` (`Cascade`)                | 500    | 8,500     |
   | `Drone`   | `Kinematics`, `Heat`, `Power`, `Signature`                     | 20     | 340       |
   | `Missile` | `Kinematics`, `Heat`, `Signature`, `Target(Id<Ship>)`, `Steer` | 20     | 340       |
   | `Decoy`   | `Heat`, `Signature`, static (T7; spec:346-347, R4.2)           | 10     | 170       |
   | `Round`   | `Kinematics`, `Heat`, `Expiry`                                 | 0      | about 500 |

   Churn: tick t spawns ⌊1000(t + 1)/64⌋ − ⌊1000t/64⌋ rounds (1,000 every 64 ticks, the spec's
   10³ a second at 64 Hz), each despawned 32 ticks later; and each tick despawns the live module
   with the lowest ID and spawns one on its ship, the oldest-row case R2.5 counts as part of the
   churn case. Every condition uses these two loads (R4.6). The battle case, for S2 alone, is the
   churn load with the four live modules of lowest ID despawned, one at each of four syncs a tick,
   and replaced, as four handlers at distinct times would (R2.8). Initial values are functions of
   the entity's ID and kind; no random stream opens.

3. **The tick.** One contract for every variant, at dt = 15.625 ms with every system stepped every
   tick, as Fine craft are in an engagement: (1) the tick's spawns and despawns, then a sync (in the
   battle case, three more despawns, each with its sync); (2) `motion` (each `Kinematics`, `Steer`
   optional), `heat` (each `Heat`, `Power` and `HullLoad` optional), `hull` (each module's heat into
   its ship's `HullLoad`, summed in module-ID order: a lookup by relation), `signature` (each `Heat`
   with a `Signature`, quantised and written by `set`, so a row is stamped only when its value
   moves), `guidance` (each missile reads its target's `Kinematics` into its `Steer`: a lookup by
   typed handle) and `expire` (queues the rounds due); (3) a sync; (4) the view: one record (ID,
   kind, signature) per entity with a `Signature`, rebuilt from the changes and removals since the
   last rebuild in a `BTreeMap` keyed by ID; and every 64 ticks the state digest (ours: the store's
   hash; the others: `digest` of their words). Kernels, constants and the quantum are
   `spike-slice`'s, fixed in T2 before any variant exists. Each system is a function in its own
   file, `src/systems/<name>.rs`, and everything a system needs for a kind (a trait impl, an entry
   in an arena list; in ours, its group's `columns!` call and `Attach` impls) lives in that file
   (R4.2).

4. **Fair variants, and proof they compute one slice.** Each is written in its own idiom, at its
   best. Ours uses G02's API (`World::begin_tick`, `sync`, `join2` to `join4`, `Commands::spawn`
   with an `Init` a kind, a group's batch through its accessor, `commands.ship()`), each system
   taking the groups it touches (R4.10), every kind-wide starting component inserted through
   `Attach` (O1), the decoy's included, and `keep` and `Scratch` where G03 to G10 would use them.
   Bevy follows "Containment" (spec:356-368): `bevy_ecs = "=0.20.1"`, `default-features = false`
   with `std`, `debug` in tests, `SingleThreadedExecutor`, ambiguity detection at `LogLevel::Error`,
   tuples for the derives that emit `unsafe`, `Changed`, `RemovedComponents`, `Commands`, a
   stable-ID component counted from 1 and `sort_by_key` on it before every order-dependent
   reduction. The arenas are the no-ECS steelman (spec:228-240): per-kind arenas sorted by ID in a
   `World`, plain functions sharing a body across kinds through a generic function or trait where
   shorter, and the same change-tick guard. Component types live in `spike-slice` with every derive
   a variant needs (serde's; bevy's `Component` under `bevy`, whose lines count on bevy's side, note
   8). Each variant writes its columns, counters and view as words in its `src/digest.rs` (each
   component in the slice's order: its row count, then each row's ID and value words in ID order,
   floats through `word`, which folds every NaN to one word as G02's Design note 16 does), and
   `crates/spike-slice/tests/golden/digests.txt` holds the column and view digests every 16 ticks
   for 128 ticks at the design, churn and battle loads: every variant matches the first two natively
   and on wasip1 before any is measured; the battle load's, written by ours, is matched by ours and
   by S2's tombstones alone, and bevy and the arenas refuse `Battle`.

5. **The primary cut** (R1.5, R2.6): G02's Design notes 2 to 20 and 22, which are research §2 as
   R2.2, R2.3, R2.7, R2.8, R2.10 and R4.5 amend it, each measure verdict at its primary side, and
   G02 note 22's leaving of the `Cursor`. R3.5's rows (G02.T11, with `columns!`' row and patch types
   and `out_of_rows { }`) and R4.7's equal-ids path are not in the cut; R4.13's serde and
   `Canonical` for `EventHandle`, `EventSeq` and `StateHash` are, in files of their own (R5.2),
   extensions beyond the feature list, marked in L5; Decision 8's remedies, P21 to P23, are in the
   cut, marked too (O1; note 12). A change forced while building
   the cut, never one prompted by a figure, is recorded in the report and in G02's Risks; a
   difference from G02 goes to the ruling agent.

   | #   | Choice    | Primary cut (its alternative)                                                              | G02 note |
   | --- | --------- | ------------------------------------------------------------------------------------------ | -------- |
   | P1  | IDs       | `EntityId(NonZeroU64)` from 1, never reused; `EntityAllocator` in `Commands`               | 2        |
   | P2  | Live set  | `Entities`, a `Column<KindId>`; `kind_of`; `Id::<K>::check`                                | 3        |
   | P3  | Handles   | `Id<K>` over `PhantomData<fn() -> K>`; minted by spawn, `check` and restore                | 2        |
   | P4  | Column    | `ids`, `stamps`, `values` apart; no `added`; zero-sized tags allocate none                 | 4        |
   | P5  | Stamps    | `Tick`s from `World::begin_tick`, never saved or hashed; restore stamps them               | 6        |
   | P6  | Writes    | `Mut` stamps on `deref_mut`; `set` always writes and stamps only a change                  | 6        |
   | P7  | Removals  | one tick's log, cleared by `begin_tick`; `removed_since` panics for older                  | 7        |
   | P8  | Summary   | one conservative summary a column (S4)                                                     | 6        |
   | P9  | Syncs     | after step 1, each handler, each stepped lattice point and step 4                          | 9        |
   | P10 | Apply     | append; removal runs drained in place; else a run-wise tail merge (S2)                     | 8, 10    |
   | P11 | Lookup    | `binary_search` on `ids`; no `Cursor`                                                      | 5, 22    |
   | P12 | Joins     | `join2` to `join4`, first term `Required`; leapfrog, galloping seeks (S1)                  | 12, 22   |
   | P13 | Relations | `RelationColumn`, no `Mut`; sorted (target, source) index; three policies                  | 11       |
   | P14 | Events    | `BTreeMap` on `(at, seq)`, owner index; exact `cancel`, `cancel_owned` (S5)                | 13       |
   | P15 | World     | `columns!` groups in `world!`, batches by accessor; order is the hash's                    | 14       |
   | P16 | Snapshot  | rows' `ids` and `values`, `Entities`, counter; the queue's apart (S6)                      | 13, 15   |
   | P17 | Restore   | I1 to I7, `RestoreError`, indexes rebuilt, `len + len / 4` reserved                        | 4, 15    |
   | P18 | Hash      | four lanes, word-wise, a subhash a column, uncached (S7)                                   | 16       |
   | P19 | serde     | an optional feature: IDs as 16 hex digits, the snapshot's plain data                       | 15       |
   | P20 | Code      | slice iterators, one length assert a loop, `#[inline]`; buffers reused                     | 17, 18   |
   | P21 | Defaults  | `Attach<K>` a group and kind, kind sets (`sets { }`), queued by `spawn` first; `spawned()` | 10, 14   |
   | P22 | Kept rows | a column marked `=> keep` hands despawned values, cascades too, to `take_despawned`        | 10, 14   |
   | P23 | Scratch   | `Scratch<T>` and `cleared()` in `scratch { }`; sync, snapshot and hash skip it             | 14       |

6. **Alternatives, and the rules fixed before measuring** (R2.5, R2.7, R3.3, R4.6, R4.7; G02
   Design note 21). Their code is in `spike-alt`, apart from the cut and outside L5 (R2.1); no
   condition is computed from it. Micro-benchmarks are Criterion runs at the slice's sizes, each
   figure its mean point estimate. A layout variant runs in `spike-run` at both loads, and S2's on
   the battle case too, beside a fresh primary run in the same pod session; T11's primary figures
   stand for C2, and the triggers read them at the churn load (S2: the battle case).

   | ID  | Kind   | Built when                           | Figure                                       | G02 takes it if      |
   | --- | ------ | ------------------------------------ | -------------------------------------------- | -------------------- |
   | S1  | micro  | always                               | ns a join: `Stepped` on k of 10⁴; dense case | rules a and c        |
   | S2  | layout | battle: a tick's syncs' p99 > 0.4 ms | syncs a tick, p50 and p99; tombstones        | rule d               |
   | S3  | figure | always; `position_from` if > 0.4 ms  | lookups a tick, ns each                      | rule f               |
   | S4  | micro  | stamp-scan phase's T > 0.2 ms        | rebuild, 1% changed, 256-row blocks          | blocks save > 0.2 ms |
   | S5  | micro  | always                               | ns an operation and a tick, T8's log         | rule b               |
   | S6  | layout | median mean snapshot > 1 ms          | ms a snapshot, the next tick; `Arc` columns  | rule e               |
   | S7  | micro  | always                               | ms a hash, four lanes against one            | never; finding       |
   | S8  | figure | always                               | allocations a tick after warm-up (note 9)    | never; finding       |
   | S9  | micro  | always                               | `binary_search`, `changed_since` vs tuples   | never: recorded      |
   | S10 | figure | always                               | the store's lines, itemised: L5 (note 12)    | never; a figure      |
   - **Rule a** (S1, sparse): k ∈ {10, 10², 10³, 10⁴}, galloping and linear seeks; if galloping
     takes over 1.1 times linear's time at k = 10⁴, linear seeks below the measured crossover ratio
     of term lengths, else galloping alone.
   - **Rule c** (S1, dense, R4.7): k = 10⁴ with equal `ids`, the leapfrog `join3` against a zip of
     the three value slices; if the leapfrog takes over 1.5 times the zip, G02 adds the equal-ids
     path with `Column::rows_mut`, stamping by `stamps.fill(now)`, else neither.
   - **Rule b** (S5): T8's 100,000× log replayed on the map and on a `BinaryHeap` that skips
     cancelled keys internally; the heap if the map costs over twice the heap and over 0.2 ms a
     tick.
   - **Rules d and e** (S2 and S6; R3.3, Decision 10): the variant, once triggered, is taken only
     if its figure (d: the battle case's syncs' p99; e: the snapshot plus the next tick) is lower
     than the fresh primary's by more than 10%, medians of five interleaved rounds: on its speed
     alone. Its lines, net of the store files it replaces by path and whole (`verdict.py
--alt-lines`, note 8's rule), are figures. Each replaces the primary in its own G02 note (8
     for S2, 15 for S6), so both are taken if both pass. A store file both replace is named for
     G02's re-validation, and the two together are G02.T7's bench's to time. S2's tombstones are
     compacted in the tick's last sync, so no snapshot, hash or restore holds one (R4.6).

   - **Rule f** (S3, R6.7): S3 counts `hull`'s and `guidance`'s gets, timed by those two phases;
     if they pass 0.4 ms a tick, `spike-alt` replays the two phases' lookups on the churn load's
     columns with `binary_search` and with a `Column::position_from` that searches forward from a
     known row, and G02 adds `position_from` if it saves over 0.2 ms a tick.

   S7's four lanes over 0.5 ms and S8's allocations beyond B-tree nodes are findings, which go to
   G02's Risks, not into the measured cut.

7. **The event slice**, in `spike-events`, on the store: `EventQueue<EventTime, Event>`, keyed by a
   newtype over `UniverseTime` that is `Ord`, `Copy` and `Canonical` (seconds, then nanoseconds),
   as G03's queue is (R3.31); the lattice from the epoch with G = 1 s and Fine sub-steps of
   15.625 ms; R2.8's syncs; and `Motion` as `Rails(Linear) | Coarse(State) | Fine(State)`. E1: a
   craft on a linear segment at 1,000× is promoted to Fine by an event at a time on neither a
   tick's edge nor a lattice point, stepped, and demoted to a new segment by a later event. E2: a
   handler drops the rate from 1,000× to 1× at t_c, which ends that tick; the next starts at t_c at
   1×. E3: 10 Coarse craft at 1×, 1,000× and 100,000× for 4,687.5 s (three ticks at 100,000×, the
   first tick end past an hour common to all three rates), each stepped at every point of G, where
   it drops its owned far-future event by `cancel_owned` and schedules another a game day ahead, so
   no handle is held. Checks: E1's Fine state at promotion equals the segment at the event's time,
   bit for bit; E2's cut tick's `dt` ends at t_c; E3's states agree bit for bit across the rates at
   lattice point 4,687 s; load identity across E1's promotion, E2's cut and within E3, through
   `snapshot` and `restore` in memory, natively and on wasip1. Figures: E3's tick time at 100,000×
   over its three ticks and over 64 (mean, p99) and its queue operations a tick, logged for S5.
   E3's craft are not capped (spec:531): the cap is what the case prices, and G08 settles it.

8. **Lines**, figures only (Decision 10). One counter for every line figure (R2.1, R3.38): after
   `cargo fmt --all`, a line counts unless, trimmed, it is empty or starts with `//`; a block
   comment's lines count. It is `count.py`'s rule, which `spike-store`'s printing `tests/budget.rs`
   shares; G02 has no budget test. Test code is `tests/`, `benches/` and `src/**/tests.rs` (each
   module's unit tests in its `#[cfg(test)] mod tests;` file); no other file holds a test.

   | ID  | Figure                                                        | Counted over                                                         |
   | --- | ------------------------------------------------------------- | -------------------------------------------------------------------- |
   | S   | the shared slice's code (R4.1)                                | `spike-slice/src` but `digest.rs` and `testing.rs`                   |
   | L1  | ours' slice, the decoy included                               | `spike-ours/src`, tests and `digest.rs` out                          |
   | L2  | bevy's slice, the decoy included                              | `spike-bevy/src`, tests and `digest.rs` out                          |
   | L3  | the arenas' slice, the decoy included                         | `spike-arenas/src` but `arena.rs` and `digest.rs`                    |
   | L4  | the arena type                                                | `spike-arenas/src/arena.rs`                                          |
   | L5  | the store, with and without tests, by item (note 12)          | `spike-store/src` and `tests`                                        |
   | L6  | L1 to L3 and S before the decoy                               | the same paths at T6's last commit                                   |
   | L7  | the decoy's change per variant and file, net change beside it | `+` lines of `git diff -U0` of each T7 commit, over L1 to L3's paths |
   | L8  | context: digests, T7's shared commit, the events, bevy_ecs    | `src/digest.rs`, `spike-events`, cargo's registry                    |

   S's `cfg_attr(feature = "bevy", …)` lines count on bevy's side alone. L7 counts each `+` line of
   `git diff -U0` that the rule counts, so an edited line counts once and a deletion not at all
   (R4.2).

9. **Timing.** Every timed figure comes from one Lightchord `remote-large` pod (16 vCPUs, 32 GiB)
   in one session on the measured commit (note 14), in the release profile.
   `spike-run --variant <v> --load <l>` runs 640 warm-up ticks and 6,400 timed ones, timing each
   tick and its phases (the syncs, the systems, `hull` and `guidance` apart, the view and its stamp
   scans, the digest) with `std::time::Instant`, and a snapshot after every 64th tick, timed
   outside the tick; it writes one JSON line a run. Five rounds each run the three variants at both
   loads, round r starting with variant r mod 3 and load r mod 2, and ours also on the battle case,
   for S2's trigger alone (R4.3, R4.6). A run's tick figure is its mean tick, view included and the
   digest out, the digest timed as a phase of its own (R4.3); a variant's T is the median of its
   five runs, with p50, p99 and max beside it, and phases likewise. `measure.sh`
   records the CPU model (`/proc/cpuinfo`), `nproc`, the kernel and `rustc -Vv` once, and around
   each run the 1-minute load average and the cgroup's `cpu.stat` (`nr_throttled`,
   `throttled_usec`); a run throttled for over 1% of its wall time is repeated once at its round's
   end, and the repeat stands. S8 runs `valgrind --tool=dhat` on `spike-run` for ours at the churn
   load for 640 + 640 and 640 + 1,280 ticks: allocations a tick are the difference of the two
   "Total" block counts over 640, in all and those whose stack enters `spike_store`.

10. **Builds and checks.** Builds at `CARGO_BUILD_JOBS=8`, the minimum machine's eight threads,
    three times each; the median.

    | ID  | Figure                                                                 | Recorded                               |
    | --- | ---------------------------------------------------------------------- | -------------------------------------- |
    | B1  | `cargo build -p spike-<v> --tests` into an empty `CARGO_TARGET_DIR`    | seconds                                |
    | B2  | the same after `touch crates/spike-<v>/src/lib.rs`                     | seconds                                |
    | B3  | `cargo build --target wasm32-wasip1 -p spike-<v> --tests` at 1.100     | passes or the error; s                 |
    | B4  | `cargo tree -p spike-<v> -e normal --prefix none`, deduplicated        | crates                                 |
    | K1  | `cargo clippy -p <crate> --all-targets -- -D warnings`, native, wasip1 | passes, or each lint                   |
    | K2  | `spike-probe`'s derives under the workspace's lints                    | per derive: builds; lints              |
    | K3  | `spike-probe`'s unordered schedule, builds A and B                     | the orders, equal or not               |
    | K4  | `world!` and `columns!` under K1, local and external                   | passes, or each lint                   |
    | K5  | dhat's `#[global_allocator]` in a test file, under the lints (R4.8)    | native and wasip1: builds, or the lint |

    K2 derives `Component`, `Resource`, `Bundle`, `QueryData`, `QueryFilter` and `SystemParam`.
    K3 runs 8 systems with no order between them 100 times on `SingleThreadedExecutor`, in build A
    and in build B (`RUSTFLAGS="-C metadata=spike-b"`, its own target directory, every `TypeId`
    moved). K4 expands the macros in a `#[cfg(test)]` module under `spike-store/src/` (local) and
    in `spike-ours` (external). K5 declares `static ALLOC: dhat::Alloc = dhat::Alloc;` in
    `spike-probe/tests/alloc.rs`, dhat 0.3.3 a dev-dependency there alone, built natively and for
    `wasm32-wasip1`, each recorded (R6.7); G02.T4.b takes its outcome. These settle bevy on wasip1
    at 1.100 (B3), `missing_debug_implementations` and pedantic Clippy on generated items (K2, K4),
    the executor's order (K3) and a minimal safe ECS's size (L5).

11. **The condition, computed** (spec:338-349; Decision 10) by `verdict.py` from
    `figures.json`, with its inputs and margin in the report. Only the primary cut enters it
    (R1.5). Beside it the report gives the reading R3.2 records; if that reading's verdict
    differs, the report goes to the owner as for a met condition.
    - **C2** (to bevy_ecs; R3.2): met if T(ours, churn) > 4 ms and T(bevy, churn) ≤ 4 ms, on
      the one pod (R1.10). Beside it: the same on p99; 4 ms − T for every variant at both
      loads.

    C1, C3 and C4, the conditions on lines, are retired (Decision 10; decide-6): their counts
    are figures (notes 8, 12 and 13), and no ratio, projection or threshold is computed from
    them. The report also gives the systems' and syncs' time a pass at the churn load times
    15.6, the 1,000× projection, with its margin to 4 ms (R4.7): a figure, not a condition.

12. **The store's count, S10** (R2.1, R5.2, R7.3; Decision 10). L5, a figure: the cut's lines
    with and without tests, by file, as `count.py` itemises them. The cut builds every item of
    G02's Provides on the feature list (spec:429-460), the schedule apart (the game's, G03),
    with the tests G02's tasks name for them, §2.11's model-based, join-reference and
    queue-reference suites among them, so nothing is projected; there is no budget count or
    limit. `spike-store`'s files are G02's (`entity.rs`, `tick.rs`, `column.rs`, `batch.rs`,
    `world.rs`, `canon.rs`, `event.rs`, `join.rs`, `relation.rs`, `error.rs`), with the
    research's additions R2.1 names in files of their own (`join/seek.rs` for the galloping
    seek, `event/owner.rs`, `world/groups.rs` for `columns!`; `relation.rs` whole), Decision
    8's in `world/attach.rs`, `column/keep.rs` and `scratch.rs` (which G02 takes, R7.3), and
    R4.13's in `canon/serde.rs` and `event/serde.rs`, so that L5 is itemised by file with the
    additions, the remedies and the extensions marked. `spike-store`'s copy of
    `tests/budget.rs` stays as built, printing its count, an item of L5; G02 has none.

13. **The decoy's change** (spec:764-768, R4.2; Decision 10). The decoy joins `heat` and
    `signature`. L7, a figure, is every `+` line of each variant's T7 commits over its L
    paths, the net beside; `count.py --decoy` attributes each to `heat`, `signature` or
    neither (a `world!` line's `+` to its group's system, a `sets` line shared equally,
    L2.3), and the report gives the attribution (`count.py`'s F, s and P stay in its output,
    unread). The arena type (L4) and the store are excluded.

14. **Frozen before measuring.** T11 measures one commit, the measured tree, which has passed every
    task's acceptance and the fairness review: an agent that wrote none of the variants reads the
    three against note 4, and its findings are fixed or recorded first. Nothing in the slice, the
    cut or the kernels changes once the run starts. A defect found later is fixed and the whole run
    repeated on the new commit; the report gives both runs and why. T12 changes none of T11's
    figures.

15. **The report**, `docs/measurements/ecs-spike/README.md`, in this order: "To the owner (Decision
    5)" first if C2 is met or its p99 reading differs (note 11); the verdict (C2: inputs, formula,
    value, threshold, met, and its p99 reading beside it); the pod and toolchain; lines, figures
    only (Decision 10): S and L1 to L8, each variant's lines without its store and with it (ours
    with L5, with and without its tests; bevy with bevy_ecs's lines from L8; the arenas with L4),
    the store itemised with the research's additions, the remedies and the extensions marked, each
    variant's T7 change with its net and attribution, and beside L2 bevy's per-phase schedules,
    which the timing needs (28 lines at T5, decide-4's probe); times (T, phases, margins to 4 ms,
    the 1,000× projection); builds and checks (B, K); the unverified claims settled; the primary cut
    as built with every forced change; S1 to S10 and what G02 takes by note 6, each layout variant's
    net and whole lines beside it; findings for G02. Beside it `figures.json`, which `verdict.py`
    writes and `pnpm exec prettier --write` formats, and `runs.jsonl`, each under 1 MB. Its commit
    holds that directory alone.

16. **The G prefix** (T1, R1.3), as W01.T1 did for `W` (`e33793d42` on `startup-and-main-window`);
    `brief_issue.py:62-66` reads `ID_RE` and `PREFIX_SETS`, so it needs no change. On `main`,
    `PLAN_REF` has two groups (`plan_task.py:111`), so G's is the third, `m.group(3)` in
    `plan_code`. When `startup-and-main-window` merges, the conflict resolves to `[PRWG]` with both
    new groups. No plan on `main` names "G" and two digits beside a note citation (R07's check
    labels `G10` and `G11` cite none; checked 2026-12-11). `just ci` runs none of these tests, so T1
    runs them, worked from this file, which the tools cannot read until it lands. Before a G task
    is briefed, its milestone and `plan:G01` to `plan:G10` must exist.

## Tasks

T1 lands on `main` with the plans. T2 to T13 are commits on the lane, each passing `just ci` there
alone; T11 measures the lane at its measured commit.

_T2 to T13 built from 2026-12-15 to 2026-12-22 on the spike's branch `spike/ecs`, archived at
`330865e943fc82ec3fde785d74e8b430aadaa29e` and never merged (README, "The spike's results"). Their
record here is `docs/measurements/ecs-spike/README.md`: the primary cut as built with every forced
change, each alternative's outcome, K5's outcome and the findings for G02._

### G01.T1 The plan tools read G task IDs

Size S. Design note 16. At `0271f7e57`, in `.claude/skills/implement-task/scripts/plan_task.py`:
the docstring's prefix and plan-name sentences (23-24, 54-56), `PREFIX_SETS` and its comment
(71-72), the marker patterns (76-88), `PLAN_REF` and its comment (107-111), `FILE_MARK_RE` (164),
`plan_prefix`'s docstring (421-422), `normalise_id` (459-461), `plan_code` (467-469),
`note_owner`'s docstring (623), the messages at 728 and 1195, the label at 1011, `show_list`'s
pattern and message (1262-1264) and the argument's help (1291);
`.claude/skills/validate/scripts/select_checks.py:29-31`; `.claude/gh-collab/config.json:5` and
`fakes.py:252`; and the prefix lines of `.claude/agents/plan-conformance-reviewer.md:3`,
`.claude/skills/implement-task/SKILL.md:3, 54-56` and
`.claude/skills/review-changes/SKILL.md:26-30`. `plan_split.py` takes the prefix through
`plan_task.plan_prefix` and is unchanged.

- Tests: in `test_plan_task.py`, a class `GameSimulationPlans` on fixtures of a G02 plan, a G03
  citing G02's notes and a rendering R02 numbered alike:
  `test_a_g_id_names_the_game_simulation_plans`,
  `test_a_note_cited_beside_a_g_plan_is_looked_up_there` and
  `test_the_grid_g_and_r07s_labels_name_no_plan` ("a point of G", "G = 1 s", "G10's tolerance").
  `test_plan_split.py`: `test_a_g_plan_files_its_records_by_its_prefix`. `test_select_checks.py`:
  `test_a_g_task_id`. `test_ghcollab.py`: `test_the_task_pattern_takes_a_g_id`.
- Accept: `python3 -B .claude/skills/implement-task/scripts/test_plan_task.py` and
  `python3 -B .claude/skills/implement-task/scripts/test_plan_split.py` pass, their repository
  classes reading the G plans, but for any failure the base shows before T1 (W01.T1 found
  `test_plan_split.py` red on R09–R11's record files), named in T1's record with the base's run.
  `python3 -I -B .claude/skills/validate/scripts/test_select_checks.py`,
  `python3 -I -B .claude/gh-collab/test_ghcollab.py` and the five suites built on
  `fakes.make_config` (`test_brief_issue.py`, `test_land_issue.py`, `test_work_issue.py`,
  `test_survey_issues.py`, `test_post_status.py`, each under `.claude/skills/*/scripts/`) pass.
  `python3 .claude/skills/implement-task/scripts/plan_task.py --list G01` lists T1 to T13, T3's
  ten subtasks and T10's two. `pnpm exec prettier --check docs/agent/plans/game-simulation/`
  passes.

_Built 2026-12-15._

### G01.T2 The lane's frame: the shared slice and the scripts

Size M. Design notes 1 to 4 and 8. `spike-slice` whole (the components and their derives, kernels
and constants, `Load`, the churn and battle schedules, `SliceWorld`, `Words`, `digest`, `word`,
`testing`); every spike crate's `Cargo.toml` and `clippy.toml`, the later ones as empty libraries
with no dependency; the dev profile's lines in `Cargo.toml`; `tools/ecs-spike/count.py`.

- Tests: `spike-slice/tests/schedule.rs`: "spawns 1,000 rounds every 64 ticks", "despawns each
  round 32 ticks after its spawn", "replaces the oldest module each tick", "the battle case
  despawns four old modules a tick"; `tests/digest.rs`: "digest pins its known answers", "word
  keeps negative zero apart and folds every NaN"; `tools/ecs-spike/test_count.py`: "counts by
  the shared rule and leaves tests out", "counts a block comment's lines", "counts an edited line
  once and a deletion not at all", "attributes a world! line's change to its group's system",
  "agrees with the store's budget test on a fixture".
- Accept: `cargo test -p spike-slice` and `python3 -B tools/ecs-spike/test_count.py` pass;
  `just ci` passes on the lane, `clippy_bans.rs` and smart-ci's tests included.

### G01.T3 The primary cut

`spike-store`: Design note 5's rows, one subtask a G02 task, each carrying that task's code and its
tests by G02's titles, so that L5 counts what G02 will (R2.1) and the cut can seed G02 task by
task. Acceptance for all of T3: `cargo test -p spike-store` and
`just _wasip1 nextest run --target wasm32-wasip1 -p spike-store` pass, each with and without
`--features serde`; `just ci` passes.

#### G01.T3.a G02.T1's code: `Tick`, `EntityId`, serde and the counted budget

Size S. P1, P19: `tick.rs`, `entity.rs`, the `serde` feature, `tests/budget.rs` printing (note 12).

#### G01.T3.b G02.T2: the column, `Mut`, kinds and handles

Size M. P2 to P4, P6's `Mut`, P11: `column.rs`, `error.rs`, `Entities`, `Id<K>`.

#### G01.T3.c G02.T3 and T9: batches, the merge and change detection

Size M. P5, P6's `set`, P7, P8, P10's apply (R4.5's runs drained in place): `batch.rs`;
`changed_since`, `removed_since`, `untouched_since`.

#### G01.T3.d G02.T4.a: `columns!`, `world!`, spawn, despawn and sync

Size M. P9, P10's despawn, P15: `world.rs`, `world/groups.rs`, the fixture world; K4's local
expansion in a `src/` test module.

#### G01.T3.e G02.T4.b: snapshot and restore

Size M. P16, P17: `World::snapshot` and `restore`, I1 to I7.

#### G01.T3.f G02.T4.c: attached groups, kept columns and scratch

Size M. P21 to P23 (Decision 8): `world/attach.rs` (`Attach<K>`, the kind sets, `World::spawned`),
`column/keep.rs` (`=> keep`, `take_despawned`) and `scratch.rs`.

#### G01.T3.g G02.T5: the canonicaliser and the state hash

Size S. P18: `canon.rs`, the crate's one float-bits `#[expect]`; `canon/serde.rs` (R4.13).

#### G01.T3.h G02.T6: the event queue

Size S. P14: `event.rs`, `event/owner.rs`; `event/serde.rs` (R4.13).

#### G01.T3.i G02.T8: joins

Size M. P12: `join.rs`, `join/seek.rs`.

#### G01.T3.j G02.T10: relations

Size M. P13: `relation.rs` with `Cascade`, `Unlink` and `Forbid`, I5 after every sync.

### G01.T4 The slice on our store

Size M. Design notes 2 to 4. `spike-ours`: `world!` with the slice's groups, the systems, the
loads, the view, `SliceWorld` and `src/digest.rs`; it writes the digest golden natively
(`SPIKE_BLESS=1`).

- Tests: `tests/slice.rs`: "matches the digest golden at both loads", "keeps load identity at
  k = 1, 64 and 127 through serde_json", "rebuilds after a load the view the unbroken run holds".
- Accept: `cargo test -p spike-ours` and
  `just _wasip1 nextest run --target wasm32-wasip1 -p spike-ours` pass; `just ci` passes.

### G01.T5 The slice on bevy_ecs

Size M. Design notes 3 and 4. `spike-bevy`, set up as "Containment" has it.

- Tests: `tests/slice.rs`, as T4's, against T4's golden.
- Accept: `cargo test -p spike-bevy` passes; its wasip1 run passes, or its build failure is
  recorded for B3 and the lane goes on; `just ci` passes.

### G01.T6 The slice on typed arenas

Size M. Design notes 3 and 4. `spike-arenas`: `arena.rs` (an ID-sorted arena with change ticks and
a removal log, naming no kind), the `World`, the systems and `src/digest.rs`.

- Tests: `tests/slice.rs`, as T4's; `src/arena/tests.rs`: "keeps ID order across removals".
- Accept: as T4's, for `spike-arenas`.

### G01.T7 The fourth kind, a decoy, in each variant

Size S. Design notes 2, 8 and 13. Four commits, by one agent (L1.2, decide-6): `spike-slice`
alone first (the decoy's kind, initial values and the new golden, L2.4), counted for no variant
and shown in L8; then one a variant, in its idiom (note 4), each adding `Decoy` to its loads,
`heat` and `signature`, with its `digest.rs` lines. The decoy is in every load T11 times (note 2).
T6's last commit is L6's; L7 is a figure (Decision 10).

- Tests: each variant's `tests/slice.rs`, against the new golden.
- Accept: `cargo test -p spike-ours -p spike-bevy -p spike-arenas` and their wasip1 runs pass (bevy
  as in T5); `python3 -B tools/ecs-spike/count.py --decoy` prints L7 for the three; `just ci`
  passes.

### G01.T8 The event slice

Size M. Design note 7. `spike-events`, with its `EventTime` key and its operation log for S5.

- Tests: `tests/events.rs`: "a promoted craft equals its rails at the event's time, bit for bit",
  "a rate drop ends the tick at its time", "Coarse craft agree at 1×, 1,000× and 100,000× at
  4,687 s", "keeps load identity across a promotion and a cut tick".
- Accept: `cargo test -p spike-events` and
  `just _wasip1 nextest run --target wasm32-wasip1 -p spike-events` pass; `just ci` passes.

### G01.T9 The probes

Size S. Design note 10, K2, K3 and K5: `spike-probe`'s derives, its unordered schedule and order
log, and `tests/alloc.rs`.

- Tests: `tests/order.rs`: "writes the order of 100 runs" (`measure.sh` compares builds).
- Accept: `cargo clippy -p spike-probe --all-targets -- -D warnings` runs, its outcome recorded per
  derive and for K5, and a probe that fails is kept behind a feature off by default;
  `cargo test -p spike-probe` passes; `just ci` passes.

### G01.T10 The harness

#### G01.T10.a The runner and the measuring script

Size M. Design notes 6 and 9 to 11. `spike-harness`'s `spike-run`; `tools/ecs-spike/measure.sh`
(pod facts, B1 to B4, K1 to K5, the rotated rounds, the battle case, DHAT) and `verdict.py` (note
11's condition and its reading, note 6's triggers and rules, from `figures.json`, with the line
figures as `count.py` writes them).

- Tests: `tools/ecs-spike/test_verdict.py`: "C2 needs ours over and bevy at or under 4 ms", "a
  p99 verdict that differs goes to the owner", "lines decide nothing and C2 is the one condition",
  "S2 is built only above 0.4 ms on the battle case", "a variant within 10% of the primary is not
  taken", "a layout variant is taken on its speed alone", "rules d and e both taken name the store
  files both replace", "a layout variant's lines count net of the store files it replaces"
  (decide-4, decide-6).
- Accept: `cargo run --release -p spike-harness --bin spike-run -- --variant ours --load churn
--ticks 64` writes a JSON line; `python3 -B tools/ecs-spike/test_verdict.py` passes;
  `bash tools/ecs-spike/measure.sh --dry-run` lists every step; `just ci` passes.

#### G01.T10.b The micro-benchmarks

Size M. Design note 6: S1's sparse and dense cases, S5, S7 and S9 in `spike-alt`, each
alternative beside the primary's operation; S5 replays T8's log, `spike_events::operation_log(3)`
built in memory (`spike-events` a dev-dependency, note 1), on the map and on a heap keeping its own
owner index for `cancel_owned` (decide-6).

- Tests: `spike-alt/tests/alt.rs`: "the linear join agrees with the leapfrog join", "the zip agrees
  with the leapfrog join on equal ids", "the heap replays T8's log to the map's pops and next
  times", "the one-lane hash differs only in value".
- Accept: `cargo test -p spike-alt` passes; `cargo bench -p spike-alt --no-run` builds; `just ci`
  passes.

### G01.T11 The fairness review, the freeze and the measurement run

Size M. Design notes 9, 10 and 14. A review agent that wrote no variant reads the three, the
decoy's code included; its findings are fixed or recorded, each fix in a commit of its own after T7
(L7 stays T7's change as written, a fix to a decoy line listed beside it); the measured commit is
named; then one `remote-large` pod runs `measure.sh` whole, writing `figures.json` and
`runs.jsonl`.

- Accept: `bash tools/ecs-spike/measure.sh` completes on the measured commit, and
  `python3 -B tools/ecs-spike/verdict.py --check` finds every figure of notes 8 to 10 present.

### G01.T12 The conditional alternatives

Size M, or nothing. Design note 6: S2, S3's `position_from`, S4 and S6, each built in `spike-alt`
only if its trigger holds on T11's figures, `spike-harness` gaining `spike-alt` as a dependency for
each layout variant built, each layout variant's changed store files copied at their store paths
under `spike-alt/src/<id>/`, so that `--alt-lines` names the files it replaces (decide-4); S2 and
S6 measured in one pod session beside a fresh primary run, S2 on the battle case too, and judged by
rules d and e, on speed alone (Decision 10).

- Tests: `spike-alt/tests/alt.rs` gains, for each built: "tombstones match the battle load's
  golden", "no tombstone outlives the tick's last sync", "position_from finds what binary_search
  finds", "block summaries find the same changes", "copy-on-write snapshots restore to the same
  hash".
- Accept: `python3 -B tools/ecs-spike/verdict.py --triggers` names what to build; for each,
  `bash tools/ecs-spike/measure.sh --alt <id>` completes; `just ci` passes.

### G01.T13 The report

Size S. Design notes 11 and 15. `verdict.py` writes `figures.json` and the verdict table, and the
report is written around it, in a commit holding only `docs/measurements/ecs-spike/`, which lands
alone. If the report is for the owner (note 11), it goes to the ruling agent for the owner
(README, "Awaiting the owner").

- Accept: `python3 -B tools/ecs-spike/verdict.py --report docs/measurements/ecs-spike/README.md`
  finds the report's verdict table equal to its own; after
  `pnpm exec prettier --write docs/measurements/ecs-spike/`,
  `pnpm exec prettier --check docs/measurements/ecs-spike/` and `just smart-ci` on the report's
  commit pass.

## Verification

Every task's acceptance passes on the lane. The report holds every figure of Design notes 6 to 10
with its inputs; `verdict.py` recomputes C2 and its p99 reading from `figures.json` and
agrees with it; every variant matches the digest golden and keeps load identity natively, and on
wasip1 (bevy: or B3 records why not); the event slice's checks pass on both targets. Before T2,
this plan and G02 get the ECS design review (README, "The store's design is reviewed").

## Generator and play versions

None. T1 changes tooling only, the lane never merges, and no `PLAY_VERSION` exists before G03. The
plan reserves only its own names: the `spike-*` crates on its lane and
`docs/measurements/ecs-spike/`.

## Risks and open points

- **The reading is settled** (R3.2): C2 on the mean tick, its p99 beside it; a verdict that turns
  on it goes to the owner (note 11). C1, C3 and C4 are retired (Decision 10), and their readings
  with them (R3.1, R3.4, R4.1, R4.4; L4.1's L9; decide-6).
- **Brainstorm correction: step 1's "Coarse craft at 100,000×"** is a case the rate cap forbids in
  play ("while one exists it caps the rate", spec:531). The spike runs it uncapped as a stress case
  (Design note 7); step 1 should say so.
- **Fairness and noise.** One lane writes all three variants and knows the plan: Design note 4's
  idioms, the digest golden and T11's review guard against a handicapped variant, and a change
  after the figures repeats the run (note 14). Shared nodes move timings: one pod, rotated rounds,
  medians and the throttling rule bound it (note 9); every figure stays provisional (R1.10), and
  C2's margins show how near a verdict sits.
- **bevy on wasip1.** If it fails to build, its load identity cannot run there: T5 takes the
  recorded failure, itself step 1's figure, and C2 stands on native runs.
- **T1 against `startup-and-main-window`.** Both widen the same patterns; the later merge takes
  `[PRWG]` and both new groups of `PLAN_REF` (Design note 16). On the lane, `clippy_bans.rs` needs
  each spike crate's `clippy.toml` and smart-ci takes crates by path; T2's acceptance shows both
  hold.
- **Decision 6:** no task here pays a cost for exact replay alone; bevy's sorts before its
  reductions are part of what the spike measures.
- **G01.T1, as built (2026-12-15).** `test_plan_split.py` stays red on R09–R11's record files
  alone, as before T1 at `469e0e4b8` (one subtest per plan: record files without the header, and
  R10.T16.h and .i without a link line).
