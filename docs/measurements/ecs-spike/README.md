# The ECS spike: results

The spike checked the choice of [an ECS of our
own](../../agent/brainstorming/game-simulation-ecs.md#the-choice) by building one slice of the game
three times: on a first cut of our store, on `bevy_ecs` 0.20.1, and on typed arenas with no ECS.
This is its report, for [plan G01](../../agent/plans/game-simulation/01-the-spike.md) (Design notes
6 to 15), and it feeds [plan G02](../../agent/plans/game-simulation/02-the-store.md), the store.

- **The choice stands.** Its one reopening condition, C2, is not met, on the mean or on the p99.
  Nothing goes to the owner.
- **Ours is the slowest of the three,** well inside the budget: a churn tick takes 0.202 ms, against
  0.118 in `bevy_ecs` and 0.101 in the arenas.
- **G02 builds the cut as it stands, with one addition:** the equal-ids join path (rule c). No other
  alternative is taken, and no trigger fired, so none was built. G02 has since read rule c again, on
  a faster join, and left the path out: see [What G02 takes](#what-g02-takes).
- **The margin to watch is at 1,000×.** The slice's six systems and syncs would take 3.05 ms of the
  4 ms tick on this pod's CPU, leaving 0.95 ms. `bevy_ecs` would leave 2.26 ms and the arenas 2.50.
- **Ours' churn tick allocates nothing.** The slice has no event queue, so this says nothing of one.

The code was built from 2026-12-15 to 2026-12-18 on the branch `spike/ecs`, archived at
`330865e943fc82ec3fde785d74e8b430aadaa29e` and never merged. That last commit is the one measured,
on 2026-12-22. Paths under `crates/spike-*` below are that branch's.

`figures.json` holds every figure by its ID, and `runs.jsonl` one line for each timed run of the
slice. In `figures.json`, seven strings in B4's crate lists gave a crate's absolute path on the
measuring machine; they were shortened to the path in the repository, and nothing else was changed.

## The verdict

C2 is met if our store misses the 4 ms tick budget at the churn load where `bevy_ecs` meets it. T is
the median of five runs' mean tick, with the state digest left out.

<!-- verdict.py: begin -->

| ID  | Reading                             | Inputs                                                   | Formula                               | Value              | Threshold | Verdict |
| --- | ----------------------------------- | -------------------------------------------------------- | ------------------------------------- | ------------------ | --------- | ------- |
| C2  | the condition, the mean tick (R3.2) | T(ours, churn) = 0.202 ms; T(bevy, churn) = 0.118 ms     | T(ours) > 4 ms and T(bevy) ≤ 4 ms     | 0.202 ms; 0.118 ms | 4 ms      | not met |
| C2  | the p99 tick (R3.2)                 | p99(ours, churn) = 0.227 ms; p99(bevy, churn) = 0.137 ms | p99(ours) > 4 ms and p99(bevy) ≤ 4 ms | 0.227 ms; 0.137 ms | 4 ms      | not met |

<!-- verdict.py: end -->

C1, C3 and C4, the conditions on lines of code, were retired by
[Decision 10](../../agent/brainstorming/game-simulation-ecs.md#decisions): lines gate nothing.

### Is the comparison fair?

Several writers built the variants from one contract and one brief. The digest golden was settled by
the slice's definition, not by whoever wrote it, and one agent added the fourth kind, the decoy, to
all three. A reviewer who wrote none of them then compared the three system by system, before the
commit was frozen, and passed them: every kernel is called equally often, on equal inputs, at every
tick checked.

- **Two unfair forms were fixed before the freeze.** Ours' `hull` took the join form (ruling L7.1;
  a validator's probe: `hull` 147 to 86 µs, the 1,000× projection 4.38 to about 3.2 ms, so the sign
  of its margin turned on this). `bevy_ecs` finds the oldest module from an ordered index in place
  of a scan (spawns 59.8 to 0.6 µs, with the index's upkeep in the syncs, 3.2 to 3.7 µs).
- **The arenas stamp fewer rows** than the other two; see [Times](#times).
- **`bevy_ecs` runs each system in a schedule of its own**, so that each can be timed. A probe could
  not measure the extra calls. With one system a schedule, its ambiguity detection had nothing to
  check.
- **The digest, the snapshot and the stamp scan are each variant's own figures**, not a comparison:
  the three do different work there, and C2 reads none of them.

Every variant matches the slice's digest golden and keeps load identity, natively and on
`wasm32-wasip1`, and so do the event slice's three cases. Both were run at the measured commit.

## The pod and toolchain

| Item      | Value                                                                           |
| --------- | ------------------------------------------------------------------------------- |
| Machine   | One cloud pod, launched as 16 vCPUs and 32 GiB, x86_64                          |
| CPU       | AMD EPYC 7R13; `nproc` gives 32, the whole node's                               |
| Load      | 1-minute average 4.9 falling to 3.4 during the rounds, the whole node's         |
| Kernel    | Linux 6.12.120                                                                  |
| Toolchain | rustc 1.100.0 (`0ef1bc386`, 2026-11-09), LLVM 23.1.5; release profile, thin LTO |
| DHAT      | valgrind 3.24.0                                                                 |

- **The throttling check could not fire.** A run throttled for over 1% of its time was to be
  repeated, but this pod has no CPU quota, so its throttling counters read 0 whatever happens. No
  run was repeated, and that does not show that the node was quiet. The five runs' means agree
  within 2% for every variant at the churn load.
- **Every time here is provisional.** The budget is for the minimum machine, an i7-8665U, which this
  is not. That run waits for G03's tick bench (G03.T12).
- Figures called a probe's come from other pods with the same CPU model, before the freeze. They are
  indicative, and none is in `figures.json`.

## Lines

Figures only (Decision 10). A line counts unless it is blank or a `//` comment. The shared slice, S,
is 544 lines (526 before the decoy) and counts for no variant.

| Variant  | Its slice (L1 to L3) | Before the decoy (L6) | With its store                                                |
| -------- | -------------------- | --------------------- | ------------------------------------------------------------- |
| ours     | 560                  | 487                   | 3,260 (the store's 2,700 lines of code); 5,974 with its tests |
| bevy_ecs | 513                  | 452                   | 71,904 (bevy_ecs's `src`, 71,391)                             |
| arenas   | 387                  | 362                   | 638 (the arena type, 251); 831 with its tests                 |

- L2 holds 28 lines that split `bevy_ecs`'s schedule by phase, which only the timing needs.
- The arenas keep all modules in one arena sorted by ID. A `Vec<Module>` in each ship would let
  `hull` run without a lookup; it was not tried.
- No variant checks a load in its slice code. Ours' checks are the store's.

**The fourth kind.** A decoy, with heat and a signature, was added to each variant. An edited line
counts once and a deletion not at all; the net is the change in the variant's count.

| Variant  | Lines changed (L7) | Net | In `heat` | In `signature` | Elsewhere |
| -------- | ------------------ | --- | --------- | -------------- | --------- |
| ours     | 17                 | 12  | 2         | 1              | 14        |
| bevy_ecs | 11                 | 11  | 0         | 0              | 11        |
| arenas   | 25                 | 25  | 3         | 1              | 21        |

Two later fixes are not in this table. Ours' `Attach` impls were written out for each kind, so that
a group named for a kind without one fails to compile; the decoy's two take 5 lines each, and its
arm in `heat.rs`'s match on power went. That took L1 from 499 to 560. `bevy_ecs`'s ordered index
took L2 from 463 to 513.

**The store**, L5, by file:

| File                  | Why it is there       | Code      | Tests     |
| --------------------- | --------------------- | --------- | --------- |
| `src/batch.rs`        | the feature list      | 71        | 302       |
| `src/canon.rs`        | the feature list      | 252       | 91        |
| `src/canon/serde.rs`  | an extension          | 14        | 9         |
| `src/column.rs`       | the feature list      | 504       | 231       |
| `src/column/keep.rs`  | a remedy (Decision 8) | 35        | 0         |
| `src/entity.rs`       | the feature list      | 312       | 139       |
| `src/error.rs`        | the feature list      | 72        | 0         |
| `src/event.rs`        | the feature list      | 174       | 215       |
| `src/event/owner.rs`  | added by the research | 14        | 0         |
| `src/event/serde.rs`  | an extension          | 40        | 38        |
| `src/join.rs`         | the feature list      | 188       | 97        |
| `src/join/seek.rs`    | added by the research | 17        | 0         |
| `src/lib.rs`          | the feature list      | 24        | 0         |
| `src/relation.rs`     | added by the research | 291       | 435       |
| `src/scratch.rs`      | a remedy (Decision 8) | 17        | 0         |
| `src/tick.rs`         | the feature list      | 39        | 37        |
| `src/world.rs`        | the feature list      | 444       | 1,063     |
| `src/world/attach.rs` | a remedy (Decision 8) | 34        | 0         |
| `src/world/groups.rs` | added by the research | 158       | 0         |
| `tests/budget.rs`     | the feature list      | 0         | 57        |
| **All**               |                       | **2,700** | **2,714** |

Other counts (L8): the variants' digest files 161, the slice's harness 567, the event slice 983 of
code and 324 of tests, and the decoy's change to the shared slice 101.

## Times

In ms, at 64 Hz and 1×. The design load is 10 ships, 560 entities. The churn load is 17 times that
with rounds spawned and despawned each tick, 10,020 entities. The battle case, for S2's trigger
alone, is the churn load with four old modules despawned at four syncs a tick. T, p50, p99 and max
are each the median of five runs of 6,400 ticks. The node's 1-minute load was 4.9 falling to 3.4,
and the throttling check could not fire ([The pod and toolchain](#the-pod-and-toolchain)).

| Load   | Variant  | T      | p50    | p99    | max    | 4 ms − T | digest | snapshot | tick after it |
| ------ | -------- | ------ | ------ | ------ | ------ | -------- | ------ | -------- | ------------- |
| design | ours     | 0.0084 | 0.0083 | 0.0094 | 0.0369 | 3.992    | 0.0044 | 0.0015   | 0.0084        |
| design | bevy_ecs | 0.0071 | 0.0071 | 0.0085 | 0.0286 | 3.993    | 0.0543 | 0.0453   | 0.0079        |
| design | arenas   | 0.0037 | 0.0037 | 0.0041 | 0.0263 | 3.996    | 0.0282 | 0.0013   | 0.0038        |
| churn  | ours     | 0.2016 | 0.2009 | 0.2273 | 0.3104 | 3.798    | 0.0769 | 0.2767   | 0.2035        |
| churn  | bevy_ecs | 0.1175 | 0.1173 | 0.1374 | 0.2007 | 3.882    | 0.9120 | 1.0538   | 0.1223        |
| churn  | arenas   | 0.1007 | 0.1001 | 0.1162 | 0.1503 | 3.899    | 0.4873 | 0.0276   | 0.1016        |
| battle | ours     | 0.2756 | 0.2773 | 0.3130 | 0.4180 | –        | 0.0772 | 0.2784   | 0.2770        |

The mean tick by phase, at the churn load:

| Phase (µs)              | ours | bevy_ecs | arenas | ours, battle |
| ----------------------- | ---- | -------- | ------ | ------------ |
| spawns                  | 0.4  | 0.6      | 0.3    | 0.5          |
| syncs                   | 35.4 | 3.9      | 9.4    | 113.6        |
| `motion`                | 6.4  | 2.8      | 2.1    | 6.2          |
| `heat`                  | 47.5 | 29.7     | 12.1   | 45.5         |
| `hull`                  | 85.7 | 62.4     | 61.1   | 85.4         |
| `signature`             | 10.4 | 6.7      | 5.2    | 8.6          |
| `guidance`              | 10.0 | 4.6      | 5.3    | 9.9          |
| `expire`                | 0.2  | 1.3      | 0.5    | 0.2          |
| view                    | 5.9  | 5.4      | 4.2    | 5.1          |
| stamp scan, in the view | 1.1  | 2.3      | 1.1    | 1.1          |

The arenas stamp a row only through `Arena::update` (compare, then stamp), which the slice calls for
`signature` alone, the one component the view reads. Ours' `Mut` and `bevy_ecs`'s change ticks stamp
every row written. Stamping every written row would add at most about 8 µs to the arenas' churn tick
(104.3 to 112.0 µs, +7%, mostly `heat`) and at most about 0.12 ms to their 1,000× projection. This
is the fairness review's probe, an upper estimate on its own pod, pinned to one core and indicative.
C2 reads neither.

The tick after each snapshot, one in 64, counts in these figures. A validator's probe put that at
about 7% of ours' p99 and 3% of `bevy_ecs`'s.

**The 1,000× projection** (a figure, not a condition). At 1,000× a tick holds 15.625 points of the
1 s grid, so the six systems and the syncs would run 15.625 times. The view, the spawns and the
tick's own bookkeeping are left out.

| Variant  | A pass (ms) | At 1,000× (ms) | Margin to 4 ms (ms) |
| -------- | ----------- | -------------- | ------------------- |
| ours     | 0.1951      | 3.048          | 0.952               |
| bevy_ecs | 0.1111      | 1.737          | 2.263               |
| arenas   | 0.0958      | 1.497          | 2.503               |

**The event slice's stress case, E3:** ten Coarse craft at 100,000×, each cancelling and
rescheduling one event at every second of game time. A tick takes 1.93 to 2.00 ms (the five runs'
means over 64 ticks), with 34,376 queue operations.

## Builds and checks

Builds ran with 8 jobs, three times each; the median.

| Figure                                      | ours          | bevy_ecs      | arenas       |
| ------------------------------------------- | ------------- | ------------- | ------------ |
| B1: clean build with tests (s)              | 11.15         | 29.56         | 8.45         |
| B2: rebuild after touching its `lib.rs` (s) | 0.36          | 0.43          | 0.29         |
| B3: clean wasip1 build with tests (s)       | 10.75, passes | 39.12, passes | 8.44, passes |
| B4: crates in its dependency tree           | 10            | 58            | 9            |

- **K1, Clippy** with `-D warnings` passes on all nine spike crates, natively and for wasip1.
- **K2, `bevy_ecs`'s derives** (`Component`, `Resource`, `Bundle`, `QueryData`, `QueryFilter`,
  `SystemParam`) build with no lint on both targets, under `unsafe_code = "forbid"`, though the last
  four emit `unsafe`. A `#[relationship]` derive also emits an `unsafe {}` that the lint does not
  flag. If a derive that emits `unsafe` stays barred, a second hierarchy beside `ChildOf` would be a
  plain component with an index the game keeps itself.
- **K3, the executor's order:** eight unordered systems ran in one order, `7 3 5 2 6 1 4 0`, in all
  100 runs of each of two builds with different `TypeId`s.
- **K4, `columns!` and `world!`** pass the lints both inside the store and from another crate.
- **K5, dhat's global allocator** builds and passes the lints on both targets and runs natively. On
  wasip1 it panics at its first profiled allocation.

## The unverified claims

| The brainstorm's open claim                                   | Settled                                                                                                                                                        |
| ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bevy_ecs` on `wasm32-wasip1` at Rust 1.100                   | It builds (B3), and its variant matches the golden there                                                                                                       |
| Clippy and `missing_debug_implementations` on generated items | Neither fires on what the six derives or our two macros generate. A `QueryFilter` struct needs a `Debug` written by hand, since `With` and `Without` have none |
| Is `SingleThreadedExecutor`'s order stable?                   | It was the same across runs and builds (K3). It is still undocumented, and it is not the order the systems were added in                                       |
| The size of a minimal safe ECS                                | 2,700 lines of code and 2,714 of tests (L5)                                                                                                                    |
| bytemuck's derives against `forbid(unsafe_code)`              | Not settled: outside the spike                                                                                                                                 |

## The cut as built

The cut is G02's Design notes 2 to 20 and 22. These changes were forced while building it, never by
a figure. G02's re-validation takes each into the note or task named. Rulings are numbered as the
plans cite them; a change without one was forced by the language.

| Change                                                                                                                                                                   | In the cut (`spike-store/src/`) | G02                     | Ruling |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------- | ----------------------- | ------ |
| An untouched sync lets an untaken `keep` value through; the next touched sync, or a snapshot, refuses it and names the column                                            | `column.rs`, `column/keep.rs`   | notes 10, 20; T4.c      | L4.8   |
| The queue's restore also refuses entries out of `(at, seq)` order, a repeated `seq`, and a `seq` at or above `next_seq`                                                  | `event.rs`                      | note 13; T6             | L4.9   |
| An insert aimed at a dead target is dropped before its source's ops are reduced to the last, so the span's other ops on that source stand                                | `relation.rs`                   | note 11; T10            | L4.10  |
| A relation's steps are one hidden trait, `RelationSteps`, called by path                                                                                                 | `relation.rs`                   | note 14; T7's review    | L4.11  |
| `Forbid` spares a source despawned in the same sync as its target, and panics if the span only unlinks it                                                                | `relation.rs`                   | notes 11, 20; T10       | L5.1   |
| The `Cascade` closure also follows inserts queued in the span, so a part spawned onto a dying ship goes with it                                                          | `relation.rs`, `world.rs`       | note 11; T10            | L5.2   |
| Dead IDs are dropped from the despawns before the closure, so despawning a stale ID takes nothing with it                                                                | `world.rs`                      | notes 10, 11; T10       | L5.3   |
| No change, only wording: `Unlink` acts after the ops are reduced, and restore accepts a dead target below the counter                                                    | `relation.rs`                   | note 11                 | L5.4   |
| `spawned()` lists only entities that are live after the sync                                                                                                             | `world/attach.rs`               | note 10, Provides; T4.c | L5.5   |
| The world's hash panics while commands are pending, as `snapshot` does                                                                                                   | `world.rs`, `canon.rs`          | note 20; T5             | L5.6   |
| `columns!` takes its columns in a `columns { }` section, and `world!` names a group's type by an identifier in scope: `macro_rules!` parses neither form as G02 wrote it | `world/groups.rs`, `world.rs`   | note 14; T4.a           |        |
| What the macros expand to reaches only public items, so the steps sit in a hidden `__private` module                                                                     | `world.rs`                      | note 14; T4.a           |        |
| `ColumnSet` hashes by `column_hashes`, each column's name and subhash, in place of `canon`                                                                               | `world.rs`, `canon.rs`          | note 16; T5             |        |
| `EventQueueSnapshot`'s serde is two attributes on the type, in `event.rs`, not in `event/serde.rs`                                                                       | `event.rs`                      | note 15; T6             |        |
| A join term carries a hidden `Seek` that holds its position                                                                                                              | `join.rs`                       | note 12; T8             |        |
| `RelationColumn::take_despawned` serves a relation marked `=> keep`; note 14 allows it and Provides leaves it out                                                        | `relation.rs`                   | Provides; T10           |        |

Two fixes from the validations moved a figure, neither moving a bit of output. The before and after
are probes':

- **The hash's lanes rotate**, the next word's lane first, so that all four stay in registers: ours'
  churn digest 0.112 to 0.077 ms, and S7's four lanes 0.130 to 0.048 ms (`canon.rs`).
- **`#[inline]` on `gallop`, `after` and the other small public functions**: a dense
  `join2(write, &power)` 4.47 to 2.79 ns a row (`join.rs`, `join/seek.rs`). No whole tick moved.

## What G02 takes

The rules were fixed before the run. Only rule c changes the cut.

| Rule   | Decides                       | Read                                          | Line                   | G02 takes                                                                           | Note, task |
| ------ | ----------------------------- | --------------------------------------------- | ---------------------- | ----------------------------------------------------------------------------------- | ---------- |
| a      | How a join seeks              | Galloping over linear, 1.024                  | over 1.1               | Galloping seeks alone, as in the cut                                                | 12, T8     |
| b      | The event queue               | Map over heap, 1.257; the map, 1.52 ms a tick | over 2 and over 0.2 ms | The `BTreeMap`, as in the cut                                                       | 13, T6     |
| **c**  | **Joins over equal IDs**      | **Leapfrog over zip, 1.970**                  | **over 1.5**           | **The equal-ids path, with `Column::rows_mut`**                                     | **12, T8** |
| d (S2) | Tombstones                    | Its trigger did not fire                      |                        | Removals drained in place, as in the cut                                            | 8, T3      |
| e (S6) | `Arc` copy-on-write snapshots | Its trigger did not fire                      |                        | Cloned snapshots, as in the cut                                                     | 15, T4.b   |
| f (S3) | `Column::position_from`       | Its trigger did not fire                      |                        | Binary search alone, as in the cut                                                  | 5, T8      |
| S4     | 256-row block summaries       | Its trigger did not fire                      |                        | One summary a column, as in the cut                                                 | 6, T9      |
| K5     | A dhat test                   | Builds on both targets, panics on wasip1      |                        | `tests/allocations.rs` and dhat, both off wasm (`cfg(not(target_family = "wasm"))`) | 18, T4.b   |

**Rule c, read again on 2026-12-22.** The table gives the outcome at the measured commit. G02 then
replaced the join's loop with a faster one, so it read the rule once more, with the same line, the
same zip and the median of five passes (ruling L13.1). The join took 30.15 µs and the zip 14.44, a
ratio of 2.088, so the equal-ids path was built and timed. The join fell to 17.79 µs, 41% lower, and
none of the store's other joins rose by more than 1.4%.

The path was still left out, by a test fixed before the timing: no other case in the bench's join
group could rise by more than 10%. That group includes the zip, which rose 17.3%. The path can't have
slowed it, since the zip is written by hand and runs none of the store's code. Its passes take either
14.1 to 14.7 µs or 15.7 to 17.2, with the path or without it, so its median depends on how many fall
in each group; it had already read 16.71 µs before the path was built. The test should have left the
zip out. Its outcome was kept (ruling L15.1), because a test changed after its figures are seen
decides nothing, and because no system is known to gain from the path (finding 6 below). A later
series can take it up for a system that joins two or more columns with equal IDs. Pod, 32 vCPU, AMD
EPYC 7R13 Processor, load 0.7 to 4.9.

**Rule d and finding 3, since, on 2026-12-22.** The table's "Removals drained in place, as in the
cut" and finding 3's "keep the drains" give G02 as it landed. M1's design review then replaced the
drained runs (its C1, with ruling L15.2's fix): a sync's removals go in one pass, each kept row
above the first moving once, and the rows removed leave by one `drain`, or, many and scattered, by
one `extract_if` (L16.1), so one run of them still goes by a drain alone. Tombstones are still not
built (S2). Since the report landed, only these dated paragraphs and a sentence each in the
opening's bullet on rule c and under finding 3 were added. Nothing else, and no figure, was
changed.

The triggers, trigger by trigger:

| Alternative | Figure read                                                            | Value    | Built above | Outcome   |
| ----------- | ---------------------------------------------------------------------- | -------- | ----------- | --------- |
| S2          | the battle case's syncs a tick, p99 (median over runs)                 | 0.145 ms | 0.4 ms      | not built |
| S3          | hull and guidance a tick at the churn load, summed run by run (rule f) | 0.096 ms | 0.4 ms      | not built |
| S4          | the stamp scan's T at the churn load                                   | 0.001 ms | 0.2 ms      | not built |
| S6          | the median run's mean snapshot at the churn load                       | 0.277 ms | 1 ms        | not built |

The micro-benchmarks, each the median of five passes' means, with the passes' range beside it:

| Case                          | Unit      | The cut                              | The alternative                    | Cut ÷ alternative |
| ----------------------------- | --------- | ------------------------------------ | ---------------------------------- | ----------------- |
| S1, k = 10 of 10,000          | µs a join | galloping 0.23 (0.23 to 0.23)        | linear 5.10 (5.08 to 5.11)         | 0.046             |
| S1, k = 100 of 10,000         | µs a join | galloping 2.47 (2.46 to 2.48)        | linear 6.18 (6.17 to 6.21)         | 0.400             |
| S1, k = 1,000 of 10,000       | µs a join | galloping 11.95 (11.94 to 11.95)     | linear 6.44 (6.42 to 6.44)         | 1.857             |
| S1, k = 10,000 of 10,000      | µs a join | galloping 14.46 (14.08 to 16.66)     | linear 14.12 (14.00 to 14.66)      | 1.024             |
| S1, dense, three columns      | µs a join | leapfrog 29.01 (28.39 to 29.39)      | zip 14.73 (14.17 to 15.41)         | 1.970             |
| S5, a tick of E3's log        | ms a tick | map 1.523 (1.517 to 1.586)           | heap 1.212 (1.207 to 1.314)        | 1.257             |
| S5, one operation             | ns        | map 44.3 (44.1 to 46.1)              | heap 35.4 (35.2 to 38.7)           | 1.253             |
| S7, the churn world's columns | ms a hash | four lanes 0.0477 (0.0475 to 0.0481) | one lane 0.1839 (0.1836 to 0.1841) | 0.260             |
| S9, 10⁴ scattered lookups     | µs        | split 179.8 (174.3 to 184.3)         | tuples 197.7 (196.6 to 208.6)      | 0.910             |
| S9, a scan with 1% changed    | µs        | split 3.36 (3.36 to 3.37)            | tuples 3.69 (3.68 to 3.77)         | 0.913             |

**Rule a by pass**, at k = 10,000:

| Pass            | 1     | 2     | 3     | 4     | 5     | Median |
| --------------- | ----- | ----- | ----- | ----- | ----- | ------ |
| Galloping (µs)  | 16.66 | 14.77 | 14.46 | 14.08 | 14.46 | 14.46  |
| Linear (µs)     | 14.00 | 14.66 | 14.51 | 14.01 | 14.12 | 14.12  |
| Ratio, line 1.1 | 1.190 | 1.007 | 0.997 | 1.006 | 1.024 | 1.024  |

Pass 1 alone would have crossed the line, which is why the rule reads the median of five. At k = 10⁴
the terms have equal lengths, so both seeks merge and the gap is codegen. Across the spike's trees
the reading moved from 1.00 to 1.50 (an earlier A/B of those trees, provisional).

**Galloping's worst case is k = 1,000**, one row in ten: it takes 1.86 times as long as linear seeks
there. The rule reads k = 10,000 alone, as fixed before the run, so its outcome stands; finding 7
takes this up.

The others:

- **S3:** `hull` and `guidance` make 8,840 lookups a churn tick, 10.8 ns each with the
  phases' other work included.
- **S5:** the heap's figure is a lower bound, since it never reclaims its per-event arrays.
- **S7** decides nothing. It would be a finding if the churn world's hash passed 0.5 ms; it takes
  0.077 ms.
- **S8:** 0 allocations a tick, in the store and in all. DHAT counted 524 blocks both for 640 timed
  ticks and for 1,280; the longer run's extra bytes are the harness's sample arrays and its command
  line.
- **S9** is recorded: split arrays beat tuples in both cases.
- **S10** is the store's size, under [Lines](#lines).

## Findings for G02

In the order G02 meets them.

1. **S8 says nothing of the event queue (T4.b, T6).** The slice has no queue, so the exception note
   18 allows, B-tree nodes, was never exercised. _Decide:_ T4.b comes before the queue, so its
   `tests/allocations.rs` can assert no allocation at all; T6 then adds a queue to that churn, with
   a bound on its blocks, for which this report has no figure.
2. **Rule b was read on a nearly empty queue (T7).** E3 holds ten live events, and its log cancels
   only by owner and pops no live event (`spike-events/src/slice.rs`). _Decide:_ the rule stands,
   but T7's `store/queue/replan`, at 10⁴ live events with cancels and pops, is the queue's first
   figure at size. Read it as such in the review.
3. **A sync that removes an old row is dear (T3, T7, T10).** Syncs take 35.4 µs of ours' 201.6 µs
   churn tick, against 3.9 in `bevy_ecs` and 9.4 in the arenas, and 113.6 µs with four such syncs
   (the battle case; p99 145 µs). At 1,000× that is 0.55 ms. Most of it is one old module's despawn,
   about 26 µs by the battle case's three extra: each of its columns moves its tail, and so does
   `PartOf`'s index (`column.rs`, `relation.rs`). The split between the two was not measured.
   _Decide:_ keep the drains, as rule d says, and have T7's `store/sync/oldest` and T10's
   `store/sync/refit` time the columns and the index apart. _Since (2026-12-22):_ the drains have
   given way to one removal pass; see [What G02 takes](#what-g02-takes).
4. **The margin at 1,000× is 0.95 ms (T7's review).** Ours' 3.05 ms is `hull` 1.34, `heat` 0.74, the
   syncs 0.55, `signature` 0.16, `guidance` 0.16 and `motion` 0.10. _Decide:_ judge M1 against it.
   All the systems still to be written share 61 µs a pass if they step at every second of game time,
   on this CPU and not the minimum machine's.
5. **The hidden steps' form (T7's review).** The macros call `ColumnSet`, `RelationSteps` and
   `__private`'s forwarders (`world.rs`, `relation.rs`). _Decide:_ keep them, or make each step a
   free function in a hidden module.
6. **Rule c's gain on a real system is unmeasured (T8).** S1's dense case joins three required terms
   with equal IDs. In the slice, only `heat` and `motion` would take the path, each with one
   required term and the rest `Opt`, and `Opt` still seeks at every row (`join.rs`, `OptSeek`).
   `heat` is the join furthest behind: 47.5 µs, against 29.7 in `bevy_ecs` and 12.1 in the arenas.
   _Decide:_ add a `store/join/` case shaped like `heat` (one written term, one optional on 88% of
   its rows, one on 2%), and choose from it whether a dense `Opt` needs a path of its own.
7. **Rule a sits near its line and moves with codegen, and galloping loses at one row in ten (T8).**
   `signature` joins at about that ratio. _Decide:_ T8's `store/join/` cases re-read the join's cost
   at equal lengths on the port, and add one at 1,000 rows of 10,000, to choose whether a short
   linear step before the gallop is worth it.
8. **The live table has no seek (T2, T8).** The view finds each changed row's kind with
   `Entities::kind_of`, a binary search over 10⁴ rows (`entity.rs`): in the fairness review's probe,
   over the first 256 ticks, about 109 a churn tick and 2.2 µs of the view's 6.7. _Decide:_ whether
   `&Entities` becomes a join term; it already holds a `Column<KindId>`. Its one known reader is the
   view, which comes in a later series, so leaving it out for now is sound.
9. **Tests the validations asked for:**
   - T5: a known answer for the hash of a fixture world. Only the mix's are pinned.
   - T6: the restore's refusal of entries out of `(at, seq)` order, in a test of its own.
   - T10: `Forbid` panics for a source its span never touched, and spares a source that a cascade
     takes.
   - T10: the closed despawn set does not depend on the order of the span's ops, nor on a restore
     just before the sync. A validator's shuffle probe (600 seeds, 25 rounds) passed and could
     become the test.
10. **Two tidyings in the closure (T10, `world.rs`):** assert that `close_despawns` gets a sorted
    set, which only `live_despawns` running first ensures; and write the live-or-spawned test once,
    where `live_despawns` and `close_despawns` each have it.

For G03, which builds the first systems on the store:

- **Reduce by relation with a join (G03.T6, T9.b).** Join the relation's column with the value, and
  add to each target by `get_mut`, as `hull` now does. Reading `sources_of` each ship and then `get`
  on each module took 0.147 ms a tick where the join takes 0.087 (a probe).
- **A required term skips a row silently.** In `hull`'s join, a module with no `Heat` would be left
  out of the sum without a word. Where a missing row is a bug, take the term as `Opt` and `expect`
  it.
- **`PartOf`'s index has no reader in the slice's tick** since `hull` joins the column. It is there
  for the `Cascade`, and every sync that adds or removes a module pays for it (finding 3).

## For later series

This series of plans ends with G02 and G03. These wait for the server, saves, views and physics.

- **Views:** the rebuild takes 5.9 µs a churn tick, 1.1 of it the stamp scan, for about 67 changed
  signatures of 1,020 (a validator's count over the timed ticks).
- **Saves:** a snapshot copies the churn world in 0.277 ms. The tick after it takes 2 µs more than
  the mean.
- **Physics, the rate cap:** in E3, ten Coarse craft at 100,000× take half the tick budget. The same
  queue operations replayed alone take 1.52 ms (S5), so most of it is each craft rescheduling its
  event at every step. Rescheduling only when the event's time changes would avoid it.
