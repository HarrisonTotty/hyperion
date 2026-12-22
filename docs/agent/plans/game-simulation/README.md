# The Game Simulation: Roadmap

Action plans for the scaffolding that [the game simulation
brainstorm](../../brainstorming/game-simulation-ecs.md) designs. **This series builds the ECS alone,
G01 to G03** (Decision 11, the owner, 2026-12-22): an ECS of our own in safe Rust and a session's
world over it, with its schedule, events, commands, snapshots and exact replay, proven on plain test
components. G04 to G10 (the server, saves, views and messages; the motion tiers, proper time and
materialisation) are later series': their plans stay as written, each marked so, and none starts
until its series opens. This file is the index: the plans' scope, order, shared names and
conventions. The brainstorm is the specification: a plan says how to build a part of it, never what
to build, and where they disagree the brainstorm wins until it is revised. Its
[Decisions](../../brainstorming/game-simulation-ecs.md#decisions) (1 to 11) and the rulings
(`.git/hyperion-records/ecs-plans/rulings.md`, R1.1 to R7.4 and the owner's O1 and O2, cited by ID,
and those made while building, L1.1 on) bind every plan; by Decisions 4 and 11, nothing in this
series sets physics, gameplay, AI or LLM behaviour.

## Outcome

- `hyperion-ecs` is the store: entities, columns, structural changes at syncs, joins, change stamps,
  relations, events, snapshot and restore, and the state hash.
- `hyperion-game` is a session's world over it, versioned by `PLAY_VERSION`: a declared `World`, the
  schedule, the tick contract in game time at rates of 0 (paused) to 100,000×, logged commands and
  events at their exact times. A game replays bit for bit from its start and its log, and a snapshot
  taken in memory restores to one that plays on alike, natively and on `wasm32-wasip1`.
- All of it is proven on two plain test kinds, three test components and a relation. A later
  series adds a kind, a system, a command or an event by the steps in note 19 of
  [G03](03-the-game-skeleton.md).
- The spike's report has gone to the owner. No motion, ship, seat, server thread, save file, view,
  message or gameplay is built.

The server works at the end of every plan. No plan leaves `just ci` failing.

## What belongs in this series

One question decides it (Decision 11; L12.1): **would the thing make sense, with the same name and
the same text, in a world that holds no ship, no seat and no planet?** If so it is the ECS and
belongs here. If its name or its text needs a word of physics (position, velocity, frame, mass,
orbit, thrust) or of play (ship, crew, seat, contact, a command that means something in the game),
it belongs to a later series, and a plain test component stands in its place here. Anything that
touches a file, a thread, a socket or a wire form is the server's, and later too. A number or a rule
belongs here only if the tick contract cannot run without it: the 64 Hz tick, the rates, the lattice
and the hash's interval do; a rate ceiling, who may set the rate and a tier's threshold do not.

## Plans

| Plan                                    | Title                                  | Depends on                                                                                                                |
| --------------------------------------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| [G01](01-the-spike.md)                  | The spike: three stores on one slice   | none; G01.T1 lands with the plans                                                                                         |
| [G02](02-the-store.md)                  | The store, `hyperion-ecs`              | G01's report (Decision 5)                                                                                                 |
| [G03](03-the-game-skeleton.md)          | The game's skeleton, `hyperion-game`   | nothing for T1 to T5 and T13; G02.T10 for T6 and the rest; T8 is held for a later series                                  |
| [G04](04-the-session-host.md)           | The session host                       | later series: nothing for T1.a and T5.a.i; G03.T8 for T7.a.i; G03.T9.a for T3 and T4; G03.T11 for the rest                |
| [G05](05-saves-and-replays.md)          | Saves and replays                      | later series: nothing for T3.a, T4.a, T5 and T6; G04.T8.a and T9.a.i for the rest                                         |
| [G06](06-views-and-diffs.md)            | Views and diffs                        | later series: nothing for T1.a and T5; G03.T11 for T1.b to T4, with G02.T9 before T3; G04.T9.c for T6 and T7              |
| [G07](07-the-session-protocol.md)       | The session and command protocol       | later series: nothing for T1, T2, T4, T6.a.i and T6.b; G04.T9.c for the rest; G05.T10 before T7                           |
| [G08](08-rails-fine-and-coarse.md)      | Rails, Fine and Coarse, with promotion | later series: G03.T6.a for T1.a and T4.a.i; G06.T6.b and G05.T4.b for the rest; G02.T11 before T2.a, G07.T5.a before T2.b |
| [G09](09-proper-time-and-history.md)    | Proper time and trajectory history     | later series: nothing for T1; G08's M1 for the rest; G08.T8.b before T4                                                   |
| [G10](10-materialisation-and-deltas.md) | Materialisation and deltas             | later series: nothing for T1.a; G08.T2.a for the rest; G05.T10 before T7; G09.T9 before T8                                |

The plans follow the brainstorm's
[Suggested order of attack](../../brainstorming/game-simulation-ecs.md#suggested-order-of-attack),
one plan to a step, but step 2 is G02 and G03 (R1.1) and steps 7 and 8 are G08's milestones, M1
(T1.a–T7) and M2 (T8.a–T9) (R1.2). Written from 2026-12-11 against `0271f7e57`; fixed 2026-12-14;
cut to the ECS on 2026-12-22 (Decision 11).

G01.T1, the `G` prefix, landed with the plans (R1.3); the rest of G01 runs on a pod and lands its
report alone. **The critical path** is G01.T11's run and G01.T13's report; G02, built, timed and
reviewed on a held branch before the report and landed on it as one stack, T1.a to T10 (Decision 5;
L10.1, L10.2, L10.4); then G03.T6, T7, T9.a, T9.b, T11 and T14.b. G03.T14.a runs beside T9.b, and
T12 beside T14.b; T1 to T5 and T13 have landed. Before the report, G03.T6 and then T7 may stack on
the held branch once its review's changes are validated (L10.5). The series ends when G03.T12 and
T14.b have landed.

**The later series** (Decision 11). The physics engine comes next: G08 and G09, with G03's own
motion, which G08's "Taken from G03" keeps. Gameplay follows, G10 opening its content. The series of
the server, save files, views and messages is G04 to G07; where it falls among them is the owner's,
and as written G08 needs it (G06.T6.b, G05.T4.b). A series opens by re-validating its plans (the
`revalidate-plan` skill) against the ECS as built, from each plan's "Re-validate first", and by
applying the question above anew. Among themselves its tasks wait as the table says (L11.1), and
L11.2's homes and L11.3's format freeze stand. Of any two lanes with `SNAPSHOT_FORMAT` steps, the
later to land renumbers its steps and kept formats onto the earlier's (R4.31).

### The rendering plans' asks this set meets

[The rendering
roadmap](../rendering-and-planets/README.md#of-the-sessions-plan-and-later-plans-not-written) asked
them of "the sessions plan", which G04 to G08 are; none is met in this series, and Phase C waits for
theirs and re-validates against them as built.

| Ask                                                                     | Asked by                    | Met by                                                                                           |
| ----------------------------------------------------------------------- | --------------------------- | ------------------------------------------------------------------------------------------------ |
| A session with a ship, its name and clock, replacing R03's stand-ins    | R03.T6, R03 (Design note 4) | G04 (T1, T5, T9); the ship named `Hyperion` for now (R3.12)                                      |
| Craft through `CraftSource`; `SceneCraftDto` out of draft               | R03.T6, R03 (Design note 4) | G06 (T5–T7), `CraftSource` reshaped to `open`                                                    |
| `planned_path`, which R11's `predictedPath` reads                       | R03, R11 (Design note 7)    | G08 (T4.b, T6); the flight model under thrust                                                    |
| `StationDto`, closed-loop commands, input on change and at 64 Hz        | R07.T22–T28 (Phase C)       | G04 (seats, grants), G07 (T2, T5, T6)                                                            |
| Control arbitration                                                     | R07 (Phase C)               | G04 for entities; the camera's, with its grants, R07.T23–T24's in the presentation state (R4.27) |
| The client role in `Hello`                                              | R07.T22                     | G07.T1; R07.T22 adds `reduced_motion` (R1.7)                                                     |
| `session.json`, the replay log, `MainScreenCamera`'s presentation track | R07 (Phase C)               | G04.T4 (the step), G05 (saved and tracked); the camera stays R07's                               |
| The flown camera's per-tick push                                        | R07.T25                     | Re-validated: G06.T6.a removes `CRAFT_PUSH_INTERVAL`                                             |
| The flyer's station-local predicted view (R07 Design note 22)           | R07.T26                     | R07's own, over G04's presentation step                                                          |
| Modes and ship alerts                                                   | R07 (Phase C)               | The ship-systems plan's alone, over G06's views                                                  |
| The single-player pool cap and height-worker count                      | R12.T12.c                   | G04 counts the thread; R12.T12.c's figures later (R3.8)                                          |

## Scope by plan

Each item of the brainstorm's "The scaffolding" and "Suggested order of attack" is built in
exactly one plan; where two touch one thing, the first builds it and the later extends it. This
series holds G01 to G03; the items below them are the later plans' scope as written.
"Settles" places a gap of
[Open questions](../../brainstorming/game-simulation-ecs.md#open-questions).

- **G01** (the spike, on a pod): T1, the `G` prefix, landed. On the lane: the primary cut, the
  research's design as ruled with Decision 8's remedies, tabled against G02's notes before
  measuring (T3.a–T3.j; R2.6, R4.5, O1); the slice in three variants and the decoy in four commits
  (T4–T7, R4.2); the event slice (T8); the probes, K5 (dhat under the lints, native and wasip1)
  deciding G02.T4.b's allocation test (T9; R4.8, R6.7); the harness and micro-benchmarks, S1's
  dense case under rule c and S3's rule f (T10; R4.7, R6.7); the frozen run (T11); S2 on its battle
  case and S6, each built on its trigger and adopted only if clearly lower, on speed alone (T12;
  R2.5, R3.3, R4.6; Decision 10); the report, C2 on the primary cut and every line count a figure
  (T13; R2.1, R3.2; Decision 10).
- **G02** (the store): M1 is the crate, `Tick` and `EntityId` (T1.a), the `serde` feature (T1.b),
  the suite both ways in `just ci` (T1.c), the column, `Mut`, kinds and handles (T2), structural
  batches applied in place at the syncs (T3; R2.8, R4.5), `columns!`, `world!`, spawn, despawn and
  sync (T4.a), snapshot and restore (T4.b, R2.10), attached groups, kept columns and scratch (T4.c,
  O1), the canonicaliser (T5), the event queue, cancelling exactly by handle and by owner (T6,
  R2.7), and the churn-load bench with M1's review (T7). M2 is joins (T8), change detection (T9) and
  relations (T10, R2.9). Rows and patches (T11, R3.5) are a later series', for G10's deltas alone
  (L12.2). Its crate's plumbing: `clippy.toml` (float bits, `f64::min` and `max`, the
  canonicaliser's one `#[expect]`), `wasip1_crates`, `checks.md`,
  `NO_TARGET_FEATURE_CRATES`, smart-ci's `RUST_READERS`, the dev opt-level, `rust-dev.md`'s lists,
  the skill's `paths:`, the auditor, `review-changes` and `validate`'s `DETERMINISM_CRATES`.
- **G03** (the game's skeleton): session streams in base (T1, R4.30); the crate with no
  dependency, `PLAY_VERSION`, the game's plumbing entries (G02.T1.a adds the store's beside them),
  its `clippy.toml`'s bans (R4.28, R4.29) and the auditor's routing of `session/` (T2.a;
  L1.1); `min` and `max` moved to base (T2.b); goldens with both versions, the `PLAY_VERSION` rule
  and "Play state" (T3); the tag registry and the sim's `REGISTRIES` (T4); `TimeRate` moved out of
  the server, the tick's span and the lattice (T5); the world on test kinds and components, spawned
  through `Init`, `Attach` and a cascading relation, and `hyperion-ecs` as a dependency (T6; O1,
  L12.3, L12.4); commands, origins and the log's records, `SetRate`'s checks (T7, L12.5);
  `GeneratedData`, held for a later series (T8, L12.6); the tick contract: the schedule, the two
  calls, sync points and the cut (T9.a), events by `EventTime`, the walk and syncs at points of game
  time (T9.b; R2.8, R3.23, R3.31); `scenarios()`, two runs and golden replays (T11, R4.12); the tick
  bench (T12); `Simulation` removed (T13); snapshot and restore in memory (T14.a) and load identity
  (T14.b; L12.8). Settles when a command takes effect after a cut tick.

**Later series', as written before Decision 11:**

- **G04** (the session host): a session per universe from its first need to shutdown (R3.9);
  clients, seats and the ship's name (T1); grants, control of entities and the rate's authority
  (T2); the thread and its inbox, probed after the presentation step and the post-tick call (T3);
  the generic presentation step, tested with a test input (T4, R1.7); the task: pacer, clock law,
  overload and effective rate, and its bench (T5.a–T5.c); sessions per universe, shutdown and the
  pool cap counted (T6, R3.8); content's readiness in the game and its fetching, with
  `CachedGeneration` (T7.a, T7.b); asks in the game and outside sources in the server, with
  `SessionState::sources` (T8.a, T8.b; R6.7); the placement, which also places, moves and removes
  other craft and refuses a clock it cannot make exact (T9.a, R3.10), the scene on the session
  (T9.b), `place_ship` and `PROTOCOL_VERSION` 4 (T9.c, R3.11), and the client's clock at the
  effective rate (T9.d).
- **G05** (saves and replays): the snapshot and restore of a game (T1); load identity, natively and
  on wasip1 (T2); the wire form and the open rules, a new segment at any version change or a
  restored hash that differs (T3, R3.15); migrations before the typed parse, the schema strict
  (T4, R3.13); the durable replace, the reserved names and `photos/` (T5); line marks of the
  Knowledge logs, to which a reopen cuts them back (T6, R1.6); the session file and its marks (T7);
  the replay files, keyframes the first and the newest eight, and the save writer (T8, R3.14); the
  reopen with its resumes and departures (T9, R3.32, R3.33); saves from the thread,
  `SessionHandle::save`, `SessionConfig::autosave_ticks` and shutdown's leftovers (T10; R4.15,
  R6.7); the replay check (T11); save, kill
  and reopen (T12).
- **G06** (views and diffs): collections, deltas and `diff` (T1); the craft view, filtered by the
  ship's Knowledge, by station through `ViewScope` (the scene alone until a station holds state)
  and by rate per record, by its tier, conflated at send (T2, R3.16); the incremental rebuild (T3)
  and its bench (T4); `SceneCraftDto` out of draft, hull and attitude optional (T5, R3.18); the
  scene topic on a craft view through `CraftSource::open`, deltas diffed at send (T6.a, T6.b); the
  session's views, rebuilt after `finish_tick` and published after the probe (T7.a, R4.23); the
  ship's Knowledge and ground truth behind `--ground-truth-views` (T7.b, R3.17). It adds no topic.
- **G07** (the session and command protocol): `ClientRoleDto` on `Hello` (T1, R3.36); the session
  topic's wire forms and service, joining by `join` and leaving by the client's drop (T2, T3);
  commands' wire forms (T4); commands closed-loop, `pending` then `accepted` or `rejected`, every
  `Rejection` converted, no server timeout (T5; R3.19, R4.26); the input stream, a frame naming
  its station (T6, R3.21); `save_session` (T7). `PROTOCOL_VERSION` stays 4.
- **G08** (the motion tiers), M1: Kepler segments, the force seam and the integrator (T1.a); Kepler
  coasts sent and drawn (T1.b); `set_motion` and Fine sub-steps (T2.a); the test thrust, promotion
  and the Fine ceiling, 10× (T2.b); demotion, the own ship's segment sent (R6.1) and step 7's
  acceptance (T3); a plan's integration (T4.a.i), integrated segments sent and drawn (T4.a.ii) and
  the plan on Rails (T4.b); body-frame crossings within a system (T5, R3.22); craft in the views,
  Fine as 64 Hz samples (T6); time compression and the 100,000× case (T7). M2: Coarse on G and
  being crewed (T8.a), the close-action band (T8.b), step 8's acceptance and the Coarse bench, its
  ceiling 1,000× (T9). Its group attaches to ships (O1); each segment kind ships with its wire arm
  and the client's `poseAt` (R4.19, R4.20); G04's `Place` writes through `set_motion` (R4.21); G08
  extends G03's walk (R4.22). Settles how far a craft without a plan caps the rate, and whether a
  crewed ship flying a plan is on Rails or Fine.
- **G09** (proper time and trajectory history): the rate and the lag (T1); `ProperTime`, the
  generator reads and `FixedField` (T2, R4.16); τ on a coasting conic (T3) and on stepped craft
  (T4), in the galaxy's rest frame (R3.26, R4.17); the history (T5), its compaction and horizon
  over the occupied tidal spheres (T6, R3.25); the forward solve in the galaxy's rest frame (T7,
  R6.6); contacts as events at their reception time (T8.a, T8.b); retired histories in a `keep`
  column (T9, O1); the 100,000× case's solves counted (T10, R1.9). Its `relativity` group is
  attached to craft and out of rows (O1, R6.2); a placement's clock is refused backward or past a
  pending reception, folds and prunes re-anchored (R6.4), and a craft faster than light refused
  (R6.7). Settles sensors stepping every game second at 100,000×.
- **G10** (materialisation and deltas): the content key (T1); content in the world, definitions and
  reads (T2.a, T2.b); materialisation, the derived index and `DurableRef` (T3); demotion, the delta
  store and movers across Seed, an untouched mover renewing from its definition and a demoted one
  waking at its segment's end (T4.a, T4.b; R3.30, R6.5); references across demotion by
  `DurableRef` (T5); the band as a `ContentCheck` event every 64 s, anchors a test tag (T6; R3.28,
  R3.29); the deltas log by generation, migrated and compacted (T7.a, T7.b; R3.40, R4.18); τ and
  history across Seed with G09 (T8, R3.35). A placement's clock is refused backward or past a wake,
  the check re-anchored (R6.4).

Built by none of these plans: the pool's fork-join (unless a bench misses the budget), ballistic
rounds as event records, `CarriedBy` and its policy and closest-approach events (R4.27), an idle
session's stop (R3.9), frame changes between a system and the galactic frame (R3.22), anchors in
play (R3.29), the prediction crate, the developer's inspector, gameplay systems, modes and ship
alerts.

## Shared names

The owning plan settles each signature in its Provides; other plans' Consumes use its names. A plan
that adds a shared name adds it here. A file named as a home may become a directory. Some do, so
that lanes running side by side don't edit one file (L11.2): `game/{walk,saved,detached}.rs` in the
game; `subscriptions/session.rs`, `convert/session/{craft,rejection}.rs` and
`session/seams/{clock,ship,craft,knowledge}.rs` in the server; `scene/craft.rs` in the protocol.
This series builds `hyperion-ecs`'s names but those marked T11, `hyperion-game`'s that G03 owns, and
the last table's of G02 and G03. A name that only G04 to G10 own or extend is a later series', and
so is any extension of theirs: it stands as written until its series re-validates it. Names two
plans still disagree on are listed in `.git/hyperion-records/ecs-plans/readme-conflicts.md`.

### `hyperion-ecs` (under `crates/hyperion-ecs/src/`; the layout behind the names is G02's)

| Name                                                                                                                                                                                                                                    | Home                                 | Owner, then extended by                                                                   |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ | ----------------------------------------------------------------------------------------- |
| `Tick` (hex under `serde`)                                                                                                                                                                                                              | `tick.rs`                            | G02; G03 re-exports it                                                                    |
| `EntityId(NonZeroU64)`, `EntityAllocator`, `KindId`, `Kind`, `Entities`, `EntitiesSnapshot`                                                                                                                                             | `entity.rs`                          | G02; G03 (the kinds, test kinds from `0xF000`)                                            |
| `Id<K>`, minted by spawn, `Id::check` and restore (R2.10); `Id::raw`                                                                                                                                                                    | `entity.rs`                          | G02                                                                                       |
| `Column<T>`, `Mut<'_, T>`, `Write`, `ColumnSnapshot<T>`; `take_despawned` (a `keep` column's); `changed_since`, `removed_since`, `untouched_since`, `buffer_bytes` (banned in the game, R4.28)                                          | `column.rs`, `column/keep.rs` (R7.3) | G02 (stamps T9); G06 reads them; G09, G10 take kept values                                |
| `StructuralBatch<T>`, `SyncStats`                                                                                                                                                                                                       | `batch.rs`                           | G02                                                                                       |
| `Scratch<T>` (`cleared()`), a group's temporary                                                                                                                                                                                         | `scratch.rs`                         | G02 (T4.c); G08, G10                                                                      |
| `columns!` (columns, `=> keep`, `relations { }`, `out_of_rows { }`, `scratch { }`), `world!` (`World`, `Commands`, `WorldSnapshot`, `Row`, `RowPatch`; kind sets `sets { }`, a group line `for` a set or kinds), `Init<C>`, `Attach<K>` | `world.rs`, `world/attach.rs` (R7.3) | G02 (`Attach`, sets, T4.c); G03 declares `World`; each plan adds its group                |
| `World::{begin_tick, sync, despawned, spawned, snapshot, restore, column_hashes, row, links_outside}`; `Commands::{spawn, despawn, apply_patch}`; `Row::patch_from`                                                                     | `world.rs`                           | G02 (`row`, `links_outside`, `apply_patch`, `patch_from`: T11, later); G03, G05, G09, G10 |
| `join2` to `join4`, `Required`, `Term`, `Opt`, `Not`; no `Cursor`; `Column::rows_mut` and `position_from` if rules c and f take them                                                                                                    | `join.rs`, `column.rs`               | G02                                                                                       |
| `Relation`, `RelationColumn<R>`, `OnTargetDespawn { Cascade, Unlink, Forbid }`                                                                                                                                                          | `relation.rs`                        | G02; G03 (`TestPieceOf`), G10                                                             |
| `EventQueue<K, E>`, `EventHandle<K>`, `EventSeq`, `DueEvent`, `EventQueueSnapshot<K, E>`                                                                                                                                                | `event.rs`, `event/serde.rs` (R5.2)  | G02; G03 keys it by `EventTime`                                                           |
| `Canonical`, `Canonicaliser`, `StateHash`, `canonical!`                                                                                                                                                                                 | `canon.rs`, `canon/serde.rs` (R5.2)  | G02                                                                                       |
| `RestoreError`, `Invariant`                                                                                                                                                                                                             | `error.rs`                           | G02; G03 and G05 wrap them                                                                |

### `hyperion-game` (under `crates/hyperion-game/src/`)

| Name                                                                                                                                                                                                        | Home                                       | Owner, then extended by                                                                                                                                                        |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `PLAY_VERSION`, `PlayVersion`                                                                                                                                                                               | `version.rs`                               | G03; each task that changes play                                                                                                                                               |
| `Game` (`new`, `begin_tick` → `&[Applied]`, `finish_tick` → `TickRecord`, `state_hash`, `snapshot`, `restore`), `GameStart`, `StartGameError`; `GameSnapshot`, `RestoreGameError`                           | `game.rs`, `game/saved.rs`                 | G03; G04 (`crew: CrewStart`), G05 (the saved form), G10 (`content_index`, `scratch_rows`)                                                                                      |
| `SessionState` (R4.14)                                                                                                                                                                                      | `game.rs`                                  | G04 (crew, readiness, asks, `sources`, counters; L12.7); G09, G10                                                                                                              |
| `TickContext` (`schedule`, `cancel`, `drop_rate`, `stream`); the sync wrapper                                                                                                                               | `game.rs`                                  | G03; G04 (`generated`, `session`, `want`, `ask`), G09 (`relativity::after_sync`), G10 (`content_index_mut`, `detached`, `Detached`, its index)                                 |
| `World`, `Core`, `HeldAt`; the fixtures `TestUnit`, `TestPiece`, `TestLevel`, `TestSlope`, `TestBeats`, `TestPieceOf`                                                                                       | `world.rs`, `components.rs`, `fixtures.rs` | G03 (L12.4); each later plan its kinds, sets and groups                                                                                                                        |
| `serde_forms` (`Seed`, `UniverseTime`, `map_as_pairs`, R6.3)                                                                                                                                                | `serde_forms.rs`                           | G05 (L12.7); G04 (`Crew.seats`), G10 (`RetiredHistories`)                                                                                                                      |
| `Ship`, `Module`, `PartOf(Id<Ship>)`, the set `craft`; `Frame` (the sim's, re-exported)                                                                                                                     | `kinds.rs`, `relations.rs`                 | G08 (Taken from G03)                                                                                                                                                           |
| `TimeRate`, `TICK_SLOT`, `TickSpan`; `GRID_G`, `LatticeLevel`, `Lattice`                                                                                                                                    | `tick.rs`, `lattice.rs`                    | G03; G08 (`FineLevel`, the walk's levels)                                                                                                                                      |
| `Schedule`, `Phase`, `SystemFn`                                                                                                                                                                             | `schedule.rs`                              | G03                                                                                                                                                                            |
| `Command`, `TestCommand`, `Stamped`, `Stamper`, `CommandSeq`, `Origin`, `SourceId`, `CommandOutcome`, `Effect`, `Rejection`                                                                                 | `command.rs`                               | G03 (`Origin::{Server, External}`); G04 (`Origin::Seat { seat, client }`, `Effect`, `NoSuchSource`, `FrameUnavailable`), G08, G09 and G10 (`ClockBackward`, `FasterThanLight`) |
| `TickRecord`, `Applied`, `Cut`, `CommandLog`, `HASH_INTERVAL`                                                                                                                                               | `log.rs`                                   | G03; G04 (`requests`), G05                                                                                                                                                     |
| `EventTime`, `GameEvent`, `TestEvent`                                                                                                                                                                       | `event.rs`                                 | G03; G08, G09, G10                                                                                                                                                             |
| The game's `domain_tags!` registry                                                                                                                                                                          | `tags.rs`                                  | G03; each plan opening a stream                                                                                                                                                |
| `GeneratedData`, `DirectGeneration`                                                                                                                                                                         | `generated.rs`                             | G03.T8, held (L12.6); G04 (`planetary_system`), G08, G09, G10                                                                                                                  |
| `Motion` (`Rails(Segment)`, `Coarse(Stepped)`, `Fine(Stepped, FineLevel)`), `Segment` (`Linear`, `Kepler`, `Integrated`; `start`), `State`, `FramePosition`, `LinearSegment` (`start`, `start_state`, R5.1) | `motion/`                                  | G08                                                                                                                                                                            |
| `set_motion`, `after_step`, `system_position`, `planned_path`; `TestField`, `ForceModel`; the group `motion_tiers: MotionTiers for craft`                                                                   | `motion/`                                  | G08; G09, G10                                                                                                                                                                  |
| `ClientId`, `ClientRole`, `Station`, `SeatId`, `SessionMode`, `Crew`, `Grants`, `GrantKey`, `ControlledBy`                                                                                                  | `seat.rs`                                  | G04                                                                                                                                                                            |
| `ContentKey`, `Readiness`, `GameRequest`, `AskId`, `Ask`, `Answer`                                                                                                                                          | `request.rs`                               | G04                                                                                                                                                                            |
| `Placement`, `PlacedCraft`                                                                                                                                                                                  | `place.rs`                                 | G04; G08 (through `set_motion`)                                                                                                                                                |
| `SessionSnapshot`, `SnapshotEnvelope`, `GameState { world, events, session }`, `SNAPSHOT_FORMAT`, `Tree`, `Migrations`, `MigrationStep`                                                                     | `snapshot/`                                | G05; each schema change, G10 (`RestoreGameError::Content`)                                                                                                                     |
| `View`, `ViewDelta`, `diff`, `ViewRecord`, `Collection`; `InterestGroup`, `ViewScope`, `ViewMode`; `KnowledgeReader`, `ContactRef`; `CraftKey`, `CraftRecord`; `Views`                                      | `view/`                                    | G06; G08 (`planned_path`, tiers), G10 (`craft_contact` by `DurableRef`)                                                                                                        |
| `ProperTime`, `Lag`, `Potential`, `fold_window`, `TrajectoryHistory`, `HistoryPiece`, `RetiredHistories`, `Retired`, `after_sync`, `reception_time`, `Receiver`, `ReceivedLight`                            | `relativity/`                              | G09; G10 (keyed by `DurableRef`, `after_sync`'s despawned pairs, T8; R7.4)                                                                                                     |
| `GenKey`, `Source`, `Anchor`, `ContentDef`, `ContentState`, `Delta`, `MaterialisationIndex`, `ContentCx`, `scratch_rows`, `DurableRef`                                                                      | `content/`                                 | G10                                                                                                                                                                            |
| `testing` (feature `testing`): `Scenario`, `scenarios()`, `assert_runs_agree`, `assert_load_identity`; `EveryCraftContact`; `FixedField`; `WithTestContent`                                                 | `testing/`                                 | G03; G06, G09, G10                                                                                                                                                             |

### `hyperion-server` (under `crates/hyperion-server/src/`)

| Name                                                                                                                                                                                        | Home                            | Owner, then extended by                                                                                        |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `spawn_session` (async), `SessionStart<C>`, `SessionConfig`, `Pacing`, `SessionHandle`, `Pending`, `SubmitCommandError`, `SessionClient`, `CrewView`                                        | `session/mod.rs`                | G04; G05 (`save`, `resume`, `saves`, `knowledge_lines`, `autosave_ticks`), G06 (`open_view`, `knowledge`), G07 |
| `SessionStatus`, `RunState`, `EffectiveRate`                                                                                                                                                | `session/mod.rs`                | G04                                                                                                            |
| `InboxMessage`, `Control`, `run_session_thread`, `TickDone`                                                                                                                                 | `session/{inbox,thread}.rs`     | G04; G05 (`Save`), G06 (`OpenView`)                                                                            |
| `PresentationStep`, `PresentationInput`, `ControlFrame`, `StampedInput`, `PresentationState`, `NoPresentation`                                                                              | `session/presentation.rs`       | G04; G05 (saved), G07, R07.T23–T24                                                                             |
| `SessionClock`, `SessionShip` (the ship's `Motion`, R6.1); `SessionCraft`, `ShipKnowledge`                                                                                                  | `session/seams.rs`              | G04; G06 (the last two), G08 (arms, `ship_segment`)                                                            |
| `ContentSource`, `CachedGeneration`, `DirectContent`                                                                                                                                        | `session/generated.rs`          | G04; G08, G09, G10 (their reads)                                                                               |
| `ExternalSource`                                                                                                                                                                            | `session/external.rs`           | G04                                                                                                            |
| `SessionFile`, `SessionMarks`, `read_session_file`, `SaveWriter`, `SavedSession`, `SaveSessionError`; `ReplayWriter`, `check_segment`                                                       | `session/{save,replay}.rs`      | G05; G07, G10 (`SessionMarks.deltas`)                                                                          |
| `ViewPublisher` (`open`, `rebuild`, `publish`)                                                                                                                                              | `session/views.rs`              | G06                                                                                                            |
| The session topic                                                                                                                                                                           | `session/topic.rs`              | G07; R07.T23–T25                                                                                               |
| `DeltaLog`                                                                                                                                                                                  | `session/deltas.rs`             | G10                                                                                                            |
| `CraftSource::open`, `OpenViewError`, `SceneKnowledge: KnowledgeReader`; `Ship::velocity_m_s(t)`                                                                                            | `scene/`                        | G06 (reshaped); G08 (`velocity_m_s`)                                                                           |
| `scene_craft`, `craft_key`, `craft_changes`; `Rejection` and `ClientRole` conversions                                                                                                       | `convert/session.rs`            | G06 or G07, whichever lands first; G08                                                                         |
| `PendingPush::Session`, `Handshake::Done(ClientRole)`                                                                                                                                       | `subscriptions.rs`, `requests/` | G07                                                                                                            |
| `replace_file_durably`, `session_path`, `replay_dir`, `photos_dir`; `deltas_dir`                                                                                                            | `universe/store.rs`             | G05; G10                                                                                                       |
| `tests/common/session.rs` (`paused_session`, `wall_session`, `TestStep` with `counts()`), `tests/common/session_protocol.rs`; `ServerConfigBuilder::{session_presentation, session_pacing}` | `tests/common/`, `config.rs`    | G04; G07, G10                                                                                                  |

### `hyperion-protocol` (under `crates/hyperion-protocol/src/`)

| Name                                                                                                                                                                                                                           | Home                       | Owner, then extended by                                    |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------- | ---------------------------------------------------------- |
| `PlaceShipRequest`, `ShipPlaced` (in place of `scene_ship`)                                                                                                                                                                    | `session.rs`               | G04                                                        |
| `SceneClockDto`'s `tick` and `effective_rate`                                                                                                                                                                                  | `scene.rs`                 | G04                                                        |
| `SceneCraftDto`, `CraftKeyDto`, `CraftSegmentDto`, `AttitudeDto`; `OpenOrbitDto`                                                                                                                                               | `scene.rs`                 | G06; G08 (`Kepler`, `Open { orbit, track }`, `Integrated`) |
| `ship_segment` on `SceneStateDto` and `SceneNotificationDto` (R6.1)                                                                                                                                                            | `scene.rs`                 | G08                                                        |
| `ViewDeltaDto<R, K>`, `ViewModeDto`; `EntityIdHex`                                                                                                                                                                             | `view.rs`, `primitives.rs` | G06                                                        |
| `SessionStateDto`, `SessionNotificationDto`, `StationDto`, `StationStatusDto`, `StationStateDto`, `CommandRequest`, `CommandDto`, `CommandResultDto`, `RejectionDto`, `InputFrameDto`, `SaveSessionRequest`, `SessionSavedDto` | `session.rs`               | G07; R07.T23 (`main_screen`)                               |
| `RejectionCodeDto`                                                                                                                                                                                                             | `session.rs`               | G07; G08 (`above_rate_ceiling`)                            |
| `ClientRoleDto`, `role` on `Hello`; `SubscriptionTopic::Session`; `ClientMessage::Input`                                                                                                                                       | `envelope.rs`              | G07; R07.T22                                               |

### Base, the sim, the testkit, the client and the tooling

| Name                                                                                             | Home                                                                               | Owner, then extended by                         |
| ------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------- | ----------------------------------------------- |
| `TagScope::Session`, `SessionKey`, `Stream::open_session` (R4.30)                                | `crates/hyperion-base/src/rng/`                                                    | G03                                             |
| `hyperion_base::math::{min, max}`, from `hyperion_surface::num` (R4.29)                          | `crates/hyperion-base/src/math.rs`                                                 | G03                                             |
| `REGISTRIES`                                                                                     | `crates/hyperion-sim/src/rng/tags.rs`                                              | G03                                             |
| `GoldenWriter::play_header`                                                                      | `crates/hyperion-testkit/src/golden.rs`                                            | G03                                             |
| `NO_TARGET_FEATURE_CRATES`                                                                       | `crates/hyperion-testkit/tests/clippy_bans.rs`                                     | G02; G03                                        |
| `poseAt(pose, segment, t)`, read by `viewCraft`, `predictedPath` and `shipObserver`              | `apps/hyperion/src/renderer/src/lib/scene/craft.ts`                                | G08                                             |
| `InputSender`                                                                                    | `packages/protocol/src/input.ts`                                                   | G07; R07.T24–T26                                |
| The `G` prefix                                                                                   | the files under Conventions                                                        | G01.T1                                          |
| `wasip1_crates`, the dev profile, smart-ci's `RUST_READERS`, `validate`'s `DETERMINISM_CRATES`   | `justfile`, `Cargo.toml`, `tools/smart-ci/smart_ci.py`, `.claude/skills/validate/` | G02; G03                                        |
| `golden_diff.py`'s `PLAY_VERSION` rule                                                           | `.claude/skills/sim-determinism/scripts/`                                          | G03                                             |
| The skill's `paths:` and "Play state"; the auditor; `review-changes`; `rust-dev.md`; `checks.md` | `.claude/`, `docs/development/`                                                    | G02; G03 ("Play state"), G10 (its content line) |

## Conventions

The galaxy roadmap's
[Conventions every plan follows](../galaxy-generation/README.md#conventions-every-plan-follows)
bind these plans (the ten-section layout, records as built, tests, Figures), as do the rendering
roadmap's [Conventions](../rendering-and-planets/README.md#conventions) on task IDs, test commands
in acceptance lines and results under `docs/measurements/`. Only what differs is stated here.

- **Task IDs** are `G<nn>.T<n>`, subtasks `G02.T3.a`; section 9 of a plan is **Generator and play
  versions**. G01.T1 teaches the tooling the prefix (R1.3): `plan_task.py` (`PREFIX_SETS`, its ID
  and marker patterns, `PLAN_REF`'s third group, the fourth once `startup-and-main-window`
  merges), `plan_split.py`'s tests, `select_checks.py`'s `TASK_RE`, `task_id_pattern` in
  `.claude/gh-collab/config.json` and `fakes.py`, their tests, `implement-task`'s and
  `review-changes`' prefix lists and the `plan-conformance-reviewer`; the later branch resolves the
  conflict. A G task's brief needs its milestone and `plan:G0n` label first.
- **Two crates join the workspace.** `hyperion-ecs` depends on nothing but its optional `serde`,
  which nothing enables until the saves' series (L12.7), and its suite runs both ways, natively and
  on wasip1 (R2.2). `hyperion-game` depends on it, the sim and base; the sim depends on neither, and
  the server on the game from G03.T5. No store type is in the protocol or the server's API.
- **The store** (R1.5, R2.3–R2.10). Iteration in `EntityId` order alone; `u64` IDs from 1, never
  reused, saved; exact `changed_since` and `removed_since`; structural changes applied at syncs, at
  points of game time from step 1 on (R2.8); safe Rust, no `RefCell`, `Any` or `TypeId`. Stamps,
  summaries, removal logs and derived indexes stay out of the snapshot and the hash, and nothing
  inside `begin_tick` or `finish_tick` reads one (R2.4): the game's `clippy.toml` bans the stamp
  readers and `buffer_bytes` but in `Views::rebuild` (R4.28). A later plan adds its components as
  a group of its own, one line in `world!` (R2.11), with no `cfg` (R3.23). By O1, a kind's starting
  components come by `Attach<K>` on its groups' `world!` lines, never an `Init`; a system takes the
  groups it touches (R4.10) and keeps its temporaries in their `Scratch`; a value needed after its
  entity's despawn is a `keep` column's. A column rebuilt or carried apart at a return (handles,
  histories, lags) goes in its group's `out_of_rows { }`, declared by the task that adds it (R6.2),
  once G02.T11 is built.
  Lines of code gate nothing (Decision 10): the store has no line budget, and its scope is its
  feature list (R1.1).
- **Determinism in the two crates.** Neither does I/O, reads a clock, spawns a thread or has async
  code. The canonicaliser alone reads float bits. The game follows the sim-determinism skill's
  "Streams and draws", "Arithmetic whose form is output" and "Hazards across targets"; its streams
  are keyed by entity, moment and purpose through `Stream::open_session` (R4.30). `f64::min` and
  `max` are banned in both crates for `hyperion_base::math::{min, max}` (R4.29).
- **The game's state** (R3.31, L12.8). `Game::snapshot` and `Game::restore` copy it as plain data
  and destructure `Game` with no `..`; the hash takes the envelope's play fields, the world and the
  queue. Every held handle is an `EventHandle<EventTime>`, restored as IDs are. For the later
  series: what `Game` holds beyond the world and the queue is one `SessionState`, hashed after them
  (R4.14); every saved `u64` is 16 lowercase hex digits (R4.13); and a saved map whose key is not a
  JSON string is `[key, value]` pairs in key order through `serde_forms::map_as_pairs`, whose parse
  refuses a key out of order or repeated (R6.3).
- **Knowledge** (R1.6, R1.8; the later series') stays the server's, outside the world, its hash and
  its replay; only the views' rebuild reads it, through `KnowledgeReader`. It joins the world with
  the sensors plan.
- **Generator and play versions.** No plan moves generated output. A task that changes play output
  bumps `PLAY_VERSION` once and re-blesses the game's goldens in the same commit. In the saves'
  series the snapshot's schema is strict: each landed task that changes it, an added component or
  group included, bumps `SNAPSHOT_FORMAT` once with a migration step and a kept `format-<n>.json`
  (R3.13), from G05.T4.b, which freezes format 1 (L11.3); of any two lanes with format steps the
  later renumbers (R4.31). Each plan lists what it reserves.
- **Tests and `testing`** (R3.23, R3.37, R4.11, R4.12). No saved, hashed or logged type sits behind
  a `cfg` or a feature: test fixtures are always compiled and inert in play, under `Command::Test`
  and `GameEvent::Test`, and `testing` gates harness code alone. Every game suite run on wasip1 is a
  `#[cfg(test)]` module under `src/`, run by `cargo test -p hyperion-game <filter>` and
  `just _wasip1 nextest run --target wasm32-wasip1 -p hyperion-game -E 'test(/<filter>/)'`. The tick
  bench runs as `cargo bench -p hyperion-game --features testing --bench tick -- <group>`. No doc
  text or doctest links to or uses a `testing` item (R6.7). Every scenario joins G03's
  `scenarios()`, which feeds the two runs, the replay goldens and load identity. A scenario is a
  start, a schedule and commands, with no edit of the world between ticks, so its log alone replays
  it (L12.9).
- **Generation, benches and server tests** (the bench is this series'; the rest is later). From
  G09.T2, `DirectGeneration` and `CachedGeneration` take a galaxy built `with_full_potential` and
  never fall back, and scenarios run over `testing::FixedField` (R4.16). A bench's pass line is 4 ms
  at the design load (ten ships of 50 modules with drones and missiles, R3.39) on the minimum
  machine; a pod's figures are provisional, recorded with its CPU model and load, and a miss is a
  finding (R1.10). G04's standalone sessions run under `tokio::time::pause`; WebSocket session tests
  run on the wall clock with `patiently` bounds, and a test needing a `Server`-origin command is a
  server unit test (R4.24).
- **The wire** (the later series'; R3.11, R4.19, R4.25, R4.32). `PROTOCOL_VERSION` becomes 4 at
  G04.T9.c and no later plan bumps it; the paragraphs G06 and G07 add to its comment carry no
  number. A task that adds a request kind, a client message or a subscription arm updates the
  client's exhaustive switches and the server's matches in the same commit; one that adds a
  `Rejection` adds its `convert/session.rs` arm (R4.26, R6.7); one that adds a `Motion` or `Segment`
  variant ships its wire arm, golden, `SessionShip` evaluation and the client's `poseAt` with it.
- **The developer clock** (the later series'; R3.10, R6.4). `Place` with a clock is refused
  `ClockBackward` before `now`, `ClockPastEvent` past an event that is a happening (another owner's,
  a `Reception`, a `ContentWake`) and `ClockWhileStepped` while a craft is stepped; a cadence
  (`FoldProperTime`, `PruneRetired`, `ContentCheck`) is re-anchored. A plan whose state holds a time
  says which.
- **A craft's frame always resolves** (the later series'; R7.2): `Place` resolves it through
  `planetary_system` at its tick and is refused `FrameUnavailable` when it cannot, so later reads of
  the frame never fail.
- **The store's design is reviewed** (the owner, 2026-12-11). G02 and G01's primary cut had an ECS
  design review in two rounds, the second leading to the owner's budget ruling (O1, O2), and G02's
  M1 gets another on T7's figures. The layout
  behind the store's names is G02's (R1.5); the spike measures at most two layout variants beside
  the primary cut, on which alone it computes every condition (R2.5, R2.6).
- **The spike's results** go to `docs/measurements/ecs-spike/` (`README.md`, `figures.json` from
  `verdict.py`, `runs.jsonl`), in a commit of that directory alone that passes `just smart-ci`; its
  code stays on its archived lane branch.
- **Exact replay's price** (Decision 6). A task that would pay a large cost for exact replay alone
  is raised under its plan's Risks before it is built; the ruling agent decides whether the owner
  is asked. R1.6 and R4.18 were ruled so, neither sent. The owner's `docs/frontend/panel-system.md`
  and `docs/outlines/` are read only.

## Awaiting the owner

One thing awaits the owner: **the tick budget's run**, by hand on the minimum machine, an i7-8665U,
with nothing else running (R1.10):
`cargo bench -p hyperion-game --features testing --bench tick -- tick`. Its four figures go beside
the pod's in G03's Risks ("T12 as built"), against 4 ms, and their ratio then scales later pod
figures.

These are the owner's too, and no plan rules on them:

- **G01's report** (Decision 5) is in, 2026-12-22: C2 is not met on the mean or the p99, so the
  choice of an ECS of our own stands and nothing waits on the owner
  ([the report](../../../measurements/ecs-spike/README.md)). The conditions on lines were retired on
  2026-12-16 (Decision 10).
- **When each later series opens**, and where the server's, G04 to G07, falls (Decision 11).

## Brainstorm corrections

Each plan states its own in full under its Risks; they are collected here for one revision pass.

- **G01:** step 1's "Coarse craft at 100,000×" is a case the rate cap forbids (spec:531); the
  spike runs it uncapped, as a stress case.
- **G02** ("The store" unless named): columns as split arrays, one `Tick` stamp a row and no
  `added`; stamps, logs and indexes outside the snapshot and hash, the removal log one tick long
  (R2.3, R2.4); syncs at points of game time from step 1, removal runs drained and middle inserts
  merged in place (R2.8, R4.5, R6.7); leapfrog joins with galloping seeks; exact cancellation by
  handle and owner on a `BTreeMap` (R2.7); relations as immutable columns with a sorted index and a
  policy each (R2.9); `EntityId(NonZeroU64)` with a live table, minted by spawn, check and restore
  (R2.10); a four-lane hash with per-column subhashes; `columns!` groups under `world!`; one generic
  `Commands::spawn` over `Init` types and attached groups (R1.5, O1); model-based tests against
  `BTreeMap` references; one optional `serde` feature (R2.2).
- **G03:** step 2's "one trivial craft on rails" is a plain test component (spec:743-749, Decision
  11); systems take `&mut TickContext<'_>` (spec:454-455); streams are keyed by entity, moment
  and purpose, never the tick (spec:427); `dt` is in each tick's record, compared whole, and the
  hash covers state (spec:465-466); syncs at points of game time from step 1 on (spec:501, R2.8).
- **G04:** the origin is `Seat { seat, client }`, the holder checked at the tick, and seat and
  connection commands take `Server` (spec:559-560); the thread probes after the presentation step
  and after the post-tick call (spec:621-622); a session starts at its universe's first need.
- **G05:** Knowledge is not in the snapshot, `session.json` holding a line count per Knowledge log
  that a reopen cuts back to (spec:600-604, R1.6); a replay segment also begins at a newer
  `PLAY_VERSION` and at a restored hash that differs (spec:607-608).
- **G06:** the view rebuild is a third call after `finish_tick` (spec:502, R1.8); the connection
  diffs at send, not the topic's task (spec:589-591); `CraftSource` opens a view in place of
  `craft_at` (spec:594-595); Knowledge is the universe's store read as the ship's (spec:595-596).
- **G07:** none.
- **G08:** Fine levels are 0 to 3, whole nanoseconds only for m ≤ 3 (spec:478-479); a Fine craft
  caps the rate too, and the crewed ship is Fine only manoeuvring without a plan (spec:516, 531);
  a Rails segment is closed-form or precomputed, not only analytic (spec:514); close action steps
  only a manoeuvring craft (spec:69-71, 516).
- **G09:** a contact's reception time is solved forwards along the receiver's path (spec:544-545).
- **G10:** deltas reach `deltas/` with the save, as world state in generations migrated with the
  snapshot (spec:416-417); the materialisation index is derived, not saved (spec:602); a mover's
  delta carries its segment only if play changed it, an untouched mover renewing from its
  definition, and it wakes at its `valid_until` in Seed (spec:419-420, R6.5); content a relation
  links outside it does not demote (spec:422-423); the band's crossing is found up to 64 s late
  (spec:497-499, R3.28).
