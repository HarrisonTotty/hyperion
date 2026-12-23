# The Game Simulation and its ECS

Brainstorm for the foundation of HYPERION's core game simulation: the live world the server holds
during play, and whether it is built on an ECS library such as Bevy ECS, on an ECS of our own, or
on no ECS at all. This is a design exploration, not a plan. Recommendations are marked **Lean**.
The owner asked for a choice, so the document makes one. The owner's rulings are collected under
[Decisions](#decisions); none is left open.

It anchors on the code on `main` at `0271f7e57`, and on
[the panel system](../../frontend/panel-system.md), the current design of what the crew sees and so
of what the server must hold. [The single-player brainstorm](single-player-experience.md) set the
first leans on sessions, the clock and determinism of play ("Sessions and the loop"). It predates
both. Where this document differs from it, it says so, and on the simulation's structure it
supersedes that section. By the owner's ruling it is scaffolding only (see [Decisions](#decisions)).

## Goal and scope

The core game simulation is a session's world: every craft, module, instrument, track and pending
event that play creates. The server advances it as its only authority, and shows it to every client
of every ship. The work here is its foundation: how the state is stored, stepped and timed, how
commands enter it and changes leave it, and how it is saved and replayed.

In scope:

- The foundation (Bevy ECS, another library, our own ECS or none) and the time model.
- The crates, their boundaries, and where the determinism rules apply.
- Entity identity and the generator's IDs; commands in, replication out, saves and replays.
- How the server's tokio side owns and feeds the simulation, and the test harness.

Out of scope, each with a hook here:

- The flight model, ship systems, sensors and Knowledge models. They are components and systems
  over [the store](#the-store).
- Combat, AI ships, factions and the economy, and any AI or LLM behaviour. Their hooks are the
  fidelity tiers ([The schedule and the tick](#the-schedule-and-the-tick)) and the generic path for
  commands from outside the sim ([The inbox](#the-inbox)).
- The session flow on the client (connecting, hosting, choosing a ship), which the startup and
  main-window brainstorm leaves to an outline of its own. The session messages are its hook
  ([Replication out](#replication-out)).
- Client-side prediction, deferred as before, and sessions spread over several servers. The crate
  boundaries keep prediction possible ([Crates and boundaries](#crates-and-boundaries)).
- What real time paces under dilation, coordinate time or the crewed ship's proper time: the flight
  model's and gameplay's to settle, since no scaffolding plan depends on it. Recording `dt` per
  tick and publishing the effective rate keep both open ([The tick](#the-schedule-and-the-tick)).

## What the game simulation must do

- **One authority, one owner.** A universe holds one session, and the server is its only authority
  (single-player-experience.md:98-114). Inside the server, one owner holds the state, fed by
  channels (`.claude/rules/rust-dev.md`, "Async and concurrency").
- **Determinism.** A session should replay bit for bit from its start state and its command log, on
  native and on `wasm32-wasip1` (single-player-experience.md:151-170; the owner's ruling,
  [Decisions](#decisions) 6). Summation order is output, no `usize` in keys or output, no
  `f32` on the authoritative path, transcendentals through `hyperion_base::math`, randomness only
  from `Stream::open`. So in a store, **iteration order is output** wherever arithmetic or draws
  depend on it.
- **Time.** One clock per session, never one per craft (single-player-experience.md:146-148), in
  `UniverseTime`, coordinate time in the galaxy's rest frame (`crates/hyperion-sim/src/time.rs`).
  Rates are 0 and powers of ten up to 100,000× (`crates/hyperion-server/src/scene/clock.rs`). A
  64 Hz tick is the single-player brainstorm's lean (single-player-experience.md:122-124) and
  today's craft push cadence (`limits.rs:119-122`); no tick exists yet. Each craft needs its own
  proper time, since `CLAUDE.md` promises time dilation. Sensors see a source at its retarded time:
  `hyperion_sim::observe` does so for systems and bodies, and for craft it needs their past
  trajectories.
- **True-scale coordinates.** Frame-tagged `f64` positions
  (`crates/hyperion-sim/src/coords/mod.rs`), with frames chosen under hysteresis
  (`galaxy/frame.rs`, `planetary/body_frame.rs`). No library's `f32` transform can hold
  authoritative state.
- **Levels of fidelity.** Bodies are on rails (`orbit/mod.rs`), coasting craft are analytic between
  events (Encke's method, single-player-experience.md:232), and only thrusting craft and close
  action are integrated. Promotion and demotion depend on simulation state only.
- **Many clients per ship**, each with up to 4 subscriptions (`limits.rs`), and shared instruments
  with one controller and many watchers (panel-system.md).
- **Replication to TypeScript.** Full state on subscribe, then conflated deltas with sequence
  numbers and a 1 s heartbeat over `hyperion-protocol`. Truth and Knowledge stay apart even for one
  player (single-player-experience.md:809-817). bevy_replicon, lightyear and naia all assume Rust
  at both ends, so none serves a TypeScript client.
- **Saves.** Play state only, under the names reserved in
  `crates/hyperion-server/src/universe/store.rs:8-12`. A delta is keyed as generation keys its
  subject, "never by a position in a list" (life-and-planet-content.md:3335-3340).
- **Commands from outside the sim** (stations now; later AI agents, which `CLAUDE.md` has steering
  ships through tools) arrive asynchronously, and must be stamped with their tick, logged and
  replayable. Generation results arrive in the CPU pool's time, and the sim never waits on them.
- **Lazy materialisation.** Most of the world is a function of seed, ID and time and is never
  stored. An entity made from generated content is created on promotion and reduced to its key and
  a delta on demotion.
- **Scale.** The design figure is 10 craft in a scene at 64 Hz (R03:1727-1729). Ship internals
  multiply it (per-module health, power and heat, `docs/gameplay/gameplay-resources.md`), to
  10³–10⁴ live entities, tens of them integrated. Combat counts are unknown. The minimum machine is
  an i7-8665U, shared with the client, the height workers and the LLM
  (rendering-and-planets.md:2452-2454).

**How it relates to the existing crates.** `hyperion-sim` stays the pure generator, versioned by
`GENERATOR_VERSION`. The game reads it (body positions, frames, retarded readings) and never changes
it. `hyperion-server` hosts the session: it owns the world's thread, feeds it commands, serves its
views and writes its saves.

## What exists today

- **No game simulation.** `hyperion_sim::Simulation` (`crates/hyperion-sim/src/lib.rs:94-160`) is a
  placeholder that nothing uses. No plan mentions an ECS or a game loop, and the sessions plan is
  "not written"; [the rendering plans' README](../plans/rendering-and-planets/README.md) lists its
  asks (see [What the sessions plan was asked for](#what-the-sessions-plan-was-asked-for)).
- **Stand-ins.** `SceneService` (`crates/hyperion-server/src/scene/mod.rs`) holds a `SceneClock`,
  derived from the wall clock (`scene/clock.rs`), and a `ShipStandIn` moving in a straight line,
  which the `scene_ship` request and `just place-ship` set. The scene core reads them through the
  `Clock` and `Ship` traits (`scene/mod.rs:36-67`), "which a session will implement" (`:8-9`).
- **Seams** in `scene/sensing.rs`: `CraftSource::craft_at` (today `NoCraft`) and `SceneKnowledge`
  (today `GrantAsked`). **Knowledge** is per universe, sent as opaque `ContactId`s
  (`knowledge/record.rs:14-17`) and persisted as JSON lines.
- **Subscriptions** run a pure `SceneCore` on the pool, whose threads are probed for flush-to-zero
  around each job (`compute/pool.rs:51-54`), and merge pending pushes so the latest wins. Bodies go
  out as analytic records with a `valid_until`, evaluated by the same formula on both sides
  (`crates/hyperion-protocol/src/planetary.rs:114-134`).
- **IDs** (`crates/hyperion-sim/src/id/mod.rs`) are "what go into saves, the protocol and player
  logs"; every `u64` crosses the wire as 16 hex digits (`primitives.rs:1-5`). `TagScope` is an enum
  with no session scope (`crates/hyperion-base/src/rng/domain_tag.rs:15-36`).
- **The rules.** `unsafe_code = "forbid"` (`Cargo.toml:75`), Clippy `all` and `pedantic` as
  errors, `unused_dependencies = "deny"`, toolchain 1.100. `wasip1_crates` run inside `just ci`.
  Each determinism crate has its own `clippy.toml`, which must ban float bits
  (`crates/hyperion-testkit/tests/clippy_bans.rs:41, 195-205`). Goldens carry `GENERATOR_VERSION`
  (or `TEST_PLANET_VERSION`) in their header, as `golden_diff.py` checks.
- **A carve-out exists.** The main screen's camera (`MainScreenCamera`) is session state, saved in
  `session.json` and integrated in the server outside the sim's rules, its input on a presentation
  track that replays show and the bit-for-bit check skips (R07 Design note 20).

## What to take from the references

| Reference                     | Take                                                                                                                                                                          | Leave                                                                                             |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Bevy ECS 0.20                 | Systems as functions over queries. Per-component change ticks. Deferred commands. An explicit schedule.                                                                       | The parallel executor, reflection, scenes and plugins. The churn. An unspecified iteration order. |
| hecs 0.11                     | "A library, not a framework": systems are plain loops. `spawn_at` for loads that keep handles.                                                                                | Archetype order that follows structural history. Reused entity IDs.                               |
| EmptyEpsilon (SeriousProton)  | A bridge simulator that built its own sparse-set ECS, about 40 components and 32 systems, replicated by diffing against a shadow copy: a bridge sim's scale needs no library. | Its storage order: sparse sets iterate in swap-remove order, and it has no replays.               |
| Artemis                       | One authority and thin station clients. A typed command for each station action. Field-level deltas.                                                                          | Fixed stations: here they are presets of panels.                                                  |
| Catherine West, RustConf 2018 | "You can do a LOT with indexes into Vecs." Grow the ECS out of plain state and procedural systems.                                                                            | `AnyMap` storage of dynamic component types.                                                      |
| KSP and Principia             | Two representations, rails and integrated, with explicit promotion. A flight plan as a list of segments.                                                                      | A tier tied to the loaded vessel and the camera.                                                  |
| EVE Online                    | A coarse authoritative tick suffices for slow play; actions take effect on the next tick. Under load, slow the clock and never drop work.                                     | A 1 Hz tick: the flying station needs 64 Hz.                                                      |
| Quake 3                       | Delta against the last state the client has, so one algorithm gives full and partial updates.                                                                                 | Its acknowledgements: the socket is reliable and ordered.                                         |
| Star Citizen                  | Interest (what a client sees) and update rate (how often) as separate layers. Distant entities frozen to storage.                                                             | Server meshing.                                                                                   |

## The options

Five foundations are weighed: bevy_ecs standalone; the two strongest other libraries on the
shortlist, hecs and shipyard; an ECS of our own in safe Rust; and no ECS (typed arenas, a `World`
struct and systems as plain functions). flecs_ecs is ruled out: an FFI binding with a C and bindgen
build, in alpha, with no release for 13 months and table-level change detection only. edict,
freecs, sparsey and gecs are too young, too small or too static to depend on; legion, specs,
evenio, apecs and flax are dead or dormant. Ratings run from 1 (poor) to 5 (best) for HYPERION's
needs, on the cited research.

| Criterion                                              | bevy_ecs | hecs | shipyard | Our own ECS | No ECS |
| ------------------------------------------------------ | -------- | ---- | -------- | ----------- | ------ |
| Deterministic iteration order                          | 3        | 3    | 3        | 5           | 5      |
| Saves and replays: stable IDs, an order that reloads   | 3        | 3    | 3        | 5           | 5      |
| Change detection for deltas                            | 5        | 2    | 4        | 4           | 3      |
| Fit with the pure crates: wasip1, no threads, few deps | 2        | 4    | 3        | 5           | 5      |
| Build weight                                           | 2        | 5    | 4        | 5           | 5      |
| Upstream churn                                         | 1        | 4    | 2        | 5           | 5      |
| Unsafe in what we compile                              | 2        | 3    | 3        | 5           | 5      |
| Features out of the box                                | 5        | 2    | 3        | 2           | 1      |
| Systems across kinds ("anything with heat")            | 5        | 5    | 5        | 4           | 2      |
| Typed references and exhaustive matching               | 2        | 2    | 2        | 4           | 5      |
| Little code of our own to maintain                     | 5        | 4    | 4        | 3           | 4      |
| Structural churn at 10⁴ entities                       | 5        | 5    | 4        | 3           | 3      |

### bevy_ecs, standalone and pinned

**Strongest case.** 0.20.1 (2026-10-28, MSRV 1.95, MIT or Apache-2.0) is the most capable and most
used ECS in Rust, funded by the Bevy Foundation. It has per-entity change ticks and per-column
summary ticks, observers, hooks, one-to-many relationships, run conditions, ambiguity detection,
and a `shuffle_seed` (feature `debug`) that tests that the order of systems doesn't matter. Tiny
Glade, Valence and the Hyperion Minecraft server use it outside Bevy, the last after leaving flecs
over crashes. `SingleThreadedExecutor` runs systems one at a time in the schedule's sorted order
(undocumented, so the spike checks that it is stable). ID order is available on demand:
`QueryIter::sort_by_key` on a stable-ID component costs nothing at 10⁴ items. A deliberate upgrade
is one more `PLAY_VERSION` bump, like any change to the rules, and the load-identity test and golden
replays catch a reduction left unsorted. It is the library the owner named.

**What it costs here.**

- A breaking release every 3.5–5 months (about 4.3 on average since 0.12), each with roughly
  15–25 ECS entries in its migration guide (0.17 split events from messages, 0.19 made resources
  components, 0.20 changed observers' generics).
- 71,000 lines and 19 direct dependencies, `bevy_reflect` on by default, `toml_edit` under the
  macros, and 14 open `I-Unsound` issues, 13 of them in the ECS.
- Iteration order "is not guaranteed": tables follow structural history and entity IDs the
  allocator. Its saves (`bevy_world_serialization`) are reflection over `bevy_asset`, and its
  replication crates need Rust clients. The parallel executor, reflection and the plugins, which
  make it worth its weight, are what HYPERION can't use.

**Biggest risk:** ID order is opt-in per query. A missed sort is a latent divergence that only a
load-identity test or a golden with the right structural history catches.

### hecs

**Strongest case.** 0.11.2 (2026-10-04) is the smallest and stablest library: about 6,700 lines
over hashbrown, foldhash and spin, and one breaking release in three years. It has no scheduler, so
systems are plain loops. It has serde formats by row and by column, and `spawn_at`.

**Biggest risk:** it gives storage and queries, the easy part at this scale, and lacks what
HYPERION needs most: change detection (`ChangeTracker` clones and diffs every candidate), events,
relations, and iteration in ID order (archetype order follows history, and IDs are reused). One
maintainer makes every release.

### shipyard

**Strongest case.** In 0.11.5 (2026-07-10), built-in tracking per component (inserted, modified,
deleted, removed since a system last ran) maps directly onto deltas. Its dependencies are light,
and conflicting systems keep the order they were added in.

**Biggest risk:** a sole maintainer, with four breaking releases in nine months (2025-03 to
2026-01). No shipped game is known to use it, and its workloads run in parallel by default.

### An ECS of our own, in safe Rust

**Strongest case.** The store is shaped by HYPERION's rules. Iteration follows stable-ID order by
construction, so no query can forget it, a save reloads in the same order, and no sum depends on
history. IDs are never reused and go straight into saves and logs. Change ticks are designed for
rebuilding views. It adds no dependency and no `unsafe`, and runs on wasip1 under the sim's rules.

What it costs: the joins, the query ergonomics and a batched command buffer are ours to write and
test, an estimated 1,000–2,000 lines with tests (the alternatives research's unmeasured 600–1,500,
plus change ticks and the event queue).

**Biggest risk:** slowly re-implementing Bevy. The store's fixed feature list contains it
([The store](#the-store)), and the spike measures its size.

### No ECS: typed arenas and a `World` struct

**Strongest case.** It needs the least infrastructure: no generic joins, no command buffer beyond a
list. IDs are typed per kind (`ShipId`, `MissileId`), so a module's ID never compiles where a
ship's is expected, matches are exhaustive, and the save format is explicit. Uniform per-module
state fits a `Vec<Module>` per ship, and fire spreading to neighbours is easier by index within a
ship. Arenas can carry the same change-tick guard, and the chosen store is already close to this
shape: a static `World` of typed fields and systems as plain functions.

**Biggest risk:** systems that span kinds. Heat, signature and damage apply to ships, modules,
drones, missiles, decoys and stations, and later fighters, landers and probes. Each such system
visits every arena that might qualify, and every new kind costs code in every one of them. The
arenas then become columns: an ECS reached by accident.

### The time model

The time model sits beside the storage question:

|                     | Fixed tick only                                    | Discrete events only                                        | Hybrid                                                                                       |
| ------------------- | -------------------------------------------------- | ----------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| How time moves      | Each tick advances `dt` = rate × 15.625 ms         | The clock jumps to the next event                           | Events in `(time, seq)` order, inside a 64 Hz tick for commands, replication and integration |
| Time compression    | Per tick; analytic objects are stepped needlessly  | Per event                                                   | Per event, plus per integrated craft                                                         |
| Exactness           | Events land on ticks, 26 minutes apart at 100,000× | Exact                                                       | Exact on rails; to the sub-step for integrated craft                                         |
| Commands, transport | A natural cadence                                  | No cadence: thrusting craft and commands need a tick anyway | The tick                                                                                     |
| Cost to us          | The least                                          | An event algebra, and a tick after all                      | The event algebra: cancellation, same-time order, rails to integration and back              |

A fixed tick's strongest case is that it is simple and matches the craft push cadence; its biggest
risk is time compression, where it steps what is analytic and blurs when events happen. Discrete
events are exact and cheap under compression, but thrusting craft and commands need a tick anyway.
The hybrid's risk is the event algebra, which is why the spike tests it first.

**Lean: the hybrid.** The tick carries commands, replication and the integrated tier. The event
queue drives everything analytic, which is most of the world and is how bodies are already
replicated. Its contract is in [The schedule and the tick](#the-schedule-and-the-tick).

## The lint and the libraries' derives

The research on the codebase assumed that the workspace's `unsafe_code = "forbid"` rejects any
`unsafe` a library's derive expands into one of our crates. It does not, and HYPERION already
relies on that.

- **The compiler** (rust-lang/rust `master`, read 2026-12-11). `unsafe_code` is an early lint
  declared without `report_in_external_macro` (`compiler/rustc_lint/src/builtin.rs`).
  `emit_lint_base` drops a lint whose primary span lies in an external macro unless the lint opts
  in or is a future incompatibility, at `forbid` as at `deny` (`compiler/rustc_middle/src/lint.rs`).
  `SyntaxContext::in_external_macro` counts every derive and attribute macro as external
  ("definitely a plugin"), and a bang macro when it is defined in another crate
  (`compiler/rustc_span/src/hygiene.rs`). Tokens a derive emits through `quote!` carry
  `Span::call_site()` in the derive's own expansion, so its `unsafe impl` is never reported.
- **This repository.** R04 Design note 12 (rustc 1.98.1, scratch crates) found that
  `#[wasm_bindgen]` and `#[wasm_bindgen_test]` "compile under the workspace's
  `unsafe_code = "forbid"` with no relaxation", and that "Clippy pedantic flags nothing generated".
  `crates/hyperion-surface/src/wasm.rs` builds that way in `just ci` today.
- **Bevy.** Its workspace sets `unsafe_code = "deny"`, and `bevy_ui`, which inherits it, derives
  `QueryData` in `src/focus.rs`, whose expansion holds several `unsafe impl`s, with no `allow`.
- **Where it would fire:** on `unsafe` in our own files, inside our own `macro_rules!` too (a local
  macro is not external), and on `unsafe` tokens a derive copies from our input with
  `quote_spanned!`. None of the derives below does the last: their `unsafe` is literal in `quote!`.

The derives, read from the macro sources (bevy at `v0.20.1`, hecs at `v0.11.2`, shipyard at
`v0.11.5` for `Component` and `BorrowInfo` and at `master` for the rest):

| Library  | Derive                                                   | `unsafe` it emits                                                                                                                                                                    | Safe-source alternative                                 |
| -------- | -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------- |
| bevy_ecs | `Component`                                              | None; a `#[relationship]` component gets one `unsafe {}` block, for its `offset_of!` accessor                                                                                        | Not needed                                              |
| bevy_ecs | `Resource`, `Event`, `EntityEvent`, `Message`            | None                                                                                                                                                                                 | Not needed                                              |
| bevy_ecs | `SystemSet`, `ScheduleLabel`, `MapEntities`, `FromWorld` | None                                                                                                                                                                                 | Not needed                                              |
| bevy_ecs | `Bundle`                                                 | `unsafe impl` of `Bundle` and `BundleFromComponents`, and three `unsafe fn`s                                                                                                         | Tuples: `spawn((A, B))`                                 |
| bevy_ecs | `SystemParam`                                            | `unsafe impl` of `SystemParam`, `ReadOnlySystemParam` and `SystemParamBuilder`, and `unsafe` blocks                                                                                  | The parameters listed in the system's signature         |
| bevy_ecs | `QueryData`                                              | `unsafe impl` of `QueryData`, `ReadOnlyQueryData`, `IterQueryData`, `SingleEntityQueryData` and `WorldQuery`, and `unsafe fn`s (`fetch`, `init_fetch`, `set_archetype`, `set_table`) | Tuples: `Query<(&A, &mut B)>`                           |
| bevy_ecs | `QueryFilter`                                            | `unsafe impl` of `QueryFilter` and `WorldQuery`, and `unsafe fn filter_fetch`                                                                                                        | Tuples: `(With<A>, Without<B>)`                         |
| hecs     | `Bundle`, `DynamicBundleClone`                           | `unsafe impl` of `Bundle`, `DynamicBundle` and `DynamicBundleClone`                                                                                                                  | Tuples                                                  |
| hecs     | `Query`                                                  | `unsafe impl Fetch` and `unsafe fn get`                                                                                                                                              | Tuple queries; `Component` is a blanket impl, no derive |
| shipyard | `Component`, `Unique`, `Borrow`, `WorldBorrow`, `Label`  | None                                                                                                                                                                                 | Not needed                                              |
| shipyard | `BorrowInfo`, `IntoIter`                                 | `unsafe impl` of `BorrowInfo` and `IntoShiperator`, and `unsafe` blocks                                                                                                              | Tuples of views                                         |

What this means:

- Every derive is usable as far as the lint goes, and **no option needs the owner to relax the
  lint** for any crate.
- Hand-written impls are another matter. `SystemParam`, `QueryData`, hecs's `Fetch` and the rest
  are `unsafe` traits or have `unsafe` methods, so a manual impl is `unsafe` in our file: forbidden.
- **Lean**, should a library be adopted: the derives that emit no `unsafe`, and tuples in place of
  those that do. The exemption is long-standing compiler behaviour, not a documented guarantee of
  the lint; tuples keep "no `unsafe` compiled from our crates" true without leaning on it. The
  lean below needs no library derive at all.
- Pedantic Clippy on generated items was verified for `wasm_bindgen` at 1.98.1;
  `missing_debug_implementations` is unverified, and the spike confirms both at 1.100. A cited
  conflict between bytemuck's derives and `forbid` is not in bytemuck's tracker: unverified.

## The choice

**Chosen: an ECS of our own, in safe Rust, in a crate of its own, with the hybrid time model.**
This was the document's lean, and the owner ruled for it ([Decisions](#decisions) 5). The steelmen
narrow the margin (the table's unweighted totals are 50 for our own ECS, 48 for no ECS and
40 for bevy_ecs) and leave two reasons standing:

1. **Against bevy_ecs: ID order by construction, not by discipline.** Bevy can sort any query by a
   stable ID, and the tests catch a missed sort. But every reduction must remember to, and a
   missed one surfaces only under the structural history that exposes it. In the store, iteration
   is always in ID order: no query can forget it, and no upgrade can change it. Beside that, the
   costs that remain are a release every four months or so to migrate and re-bless, a dependency
   whose wasip1 build at 1.100 is unverified, and 71,000 lines of `unsafe`-heavy code, against
   features we'd use that are small at this scale (change ticks, a command buffer, an ordered
   schedule).
2. **Against no ECS: systems that span kinds.** Heat, signature and damage are systems over
   "anything that has them", across six kinds now and more later. A join over columns writes each
   once. The store takes no ECS's best feature as well: typed handles over `EntityId`
   ([Entities and the generator's IDs](#entities-and-the-generators-ids)).

**What would reopen it.** The spike ([Suggested order of attack](#suggested-order-of-attack), 1)
checks the ruling on three variants of one slice. It does not overturn the ruling itself: if this
condition is met, its figures go back to the owner, who decides whether to reopen the choice.

- **To bevy_ecs**, if ours misses the tick budget (4 ms, [The inbox](#the-inbox)) at the churn
  load where bevy_ecs meets it.

The spike's three conditions on lines (the slice's code outside the store at least 1.5 times as
long on ours as on bevy_ecs; the store's lines past its budget; and a fourth kind, a decoy with
heat and signature, costing no more lines in the no-ECS variant than in ours) were retired by the
owner's ruling ([Decisions](#decisions) 10). The spike still counts those lines and reports them as
figures, which decide nothing.

The owner's ruling that replay is exact ([Decisions](#decisions) 6) closes another route to
bevy_ecs, which would have opened had replay been dropped.

After the store's first milestone the choice is not reopened, since systems will have been written
against it; it is contained by the feature list instead.

**Containment.** The choice has no dependency to contain. Its risk is scope, held by the store's
fixed feature list (its line budget was retired, [Decisions](#decisions) 10). If the owner reopens
it on the spike's figures, bevy_ecs comes in under these rules:

- In the game crate only, `default-features = false` plus `std` (and `debug` in tests): no
  `multi_threaded`, no `bevy_reflect`. `SingleThreadedExecutor`, with ambiguity detection set to
  error.
- Pinned exactly (`=0.20.x`) and upgraded deliberately, every second release, in a lane of its own,
  as a `PLAY_VERSION` bump gated by the golden replays.
- No wrapper, since Bevy's system parameters leak through any wrapper thin enough to be cheap; but
  no Bevy type in the protocol, the saves or the server's API. Stable IDs of ours as a component.
- Tuples in place of the derives that emit `unsafe`, and `sort_by_key` on the stable ID before every
  order-dependent reduction, which the determinism auditor checks.

## The scaffolding

### Crates and boundaries

**Lean:** two new crates.

| Crate           | Holds                                                                                                                                                      | Depends on                                               |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| `hyperion-ecs`  | The store: `EntityId`, typed handles, columns, joins, change ticks, the batched commands, an event queue generic over an `Ord` time key, the canonicaliser | Nothing                                                  |
| `hyperion-game` | The session's world: components, systems, commands, the tick contract over `UniverseTime`, snapshots, `PLAY_VERSION`, its tag registry                     | `hyperion-ecs`, `hyperion-sim`, `hyperion-base`, `serde` |

- **The determinism rules.** Both crates do no I/O, read no clocks, spawn no threads and have no
  async code. The game crate follows the sim-determinism skill's "Streams and draws", "Arithmetic
  whose form is output" and "Hazards across targets". "Order independence" applies to its reads of
  the generator, not to its own state, whose counters (`EntityId`, `seq`, `Tick`) are saved. A play
  change bumps `PLAY_VERSION`, not `GENERATOR_VERSION`. The skill and the auditor gain a "Play
  state" section saying so.
- **The lints.** Both keep `[lints] workspace = true`, so `unsafe_code = "forbid"` applies
  unchanged. Each gets its own `clippy.toml` with the shared bans, float bits included; the one
  exception is the canonicaliser ([The test harness](#the-test-harness)).
- **Dependencies.** `serde` in the game crate, for the snapshot types, is the first serde in a pure
  crate and a reviewed change; `serde_json` stays in the server.
- **Why not inside `hyperion-sim`.** Play gets a version of its own, and a gameplay change doesn't
  rebuild the sim, which the workspace's 129 test executables link (`Cargo.toml:105`).
- **Why not inside the server.** Replays and wasip1 runs need the game pure.
- **The other crates.** `hyperion-sim` loses its placeholder `Simulation` and never depends on the
  game. `hyperion-server` depends on the game, hosts sessions, converts views to `hyperion-protocol`
  DTOs and writes saves.
- **Prediction, later.** Kernels the client might run one day (an attitude integrator, a coast
  propagator) go in a crate that depends on base only, as `hyperion-surface` does.

### Entities and the generator's IDs

- **`EntityId(u64)`** comes from a session counter that starts at 1, is never reused and is saved.
  A stale ID finds nothing. On the wire it is 16 hex digits, as every `u64`.
- **Typed handles.** Every entity has a kind fixed at spawn. `Id<K>`, a phantom-typed `EntityId`,
  is minted only by the kind's spawn function, and references between entities hold typed handles
  (`PartOf(Id<Ship>)`), so a module's ID doesn't compile where a ship's is expected. Systems over
  "anything with heat" join on untyped IDs.
- **Never on the wire as truth.** The crew's views name other craft by Knowledge's opaque contact
  IDs and their own ship's parts by IDs from the craft's definition, such as a module's slot.
  `EntityId`s go out only in the labelled ground-truth mode and the developer's inspector.
- **Generated objects stay generated.** Systems, bodies, events and animals are not entities.
  Components name them by generator ID, such as `Frame::Body(BodyId)`.
- **Materialised content.** An entity made from generated or pinned content carries
  `Source(GenKey)`, and a `BTreeMap<GenKey, EntityId>` makes each key materialise once.
- **Identity across demotion.** Demotion writes what play changed as a delta under `deltas/`,
  keyed by the `GenKey`, and despawns the entity. It cancels the events the entity's own segments
  scheduled (its closest approaches, its `valid_until`); events other entities hold against it (a
  missile's fuse, a docking) are keyed by `GenKey` and survive. A moving entity's delta carries its
  last segment and its reference time. References that can outlive a demotion (Knowledge, orders,
  those events) hold the `GenKey`, so a known station stays the same contact when it returns.
  Play-born entities, which have no `GenKey` (wrecks, spent drones), never demote to Seed; the
  gameplay plans' retirement rules bound their count.
- **Randomness.** A `TagScope::Session` variant and a session key constructor in base, a reviewed
  change. The game's tags go in a `domain_tags!` registry of its own in `hyperion-game`, which
  asserts all four registries disjoint and pins its registry in a `rng/tags` golden of its own,
  after the sim's three. Streams are keyed by entity, tick and purpose, so no stream state is saved.

### The store

- **Columns.** A `Column<T>` is a `Vec` of `(EntityId, T, added: Tick, changed: Tick)` sorted by ID.
  IDs only grow, so a spawn appends. Random access is a binary search, which adds log n to each
  cross-entity lookup (a module's ship, a target).
- **Structural changes are batched.** Spawns, despawns, inserts and removals queued during a phase
  are applied per column as one batch: sorted by `EntityId`, then one merge pass, O(n + b) per
  column per phase. Applied one by one, a 100-round volley expiring oldest-first would shift the
  whole tail a hundred times. An entity spawned during a tick carries its spawn time and is
  advanced from there, as a promotion is. Kinds that live only on rails between events, such as
  ballistic rounds, may be event-queue records rather than entities.
- **Joins.** `join2`, `join3` and so on merge-walk sorted columns in ID order, driven by the
  shortest. Optional components and exclusions are kinds of join. Iteration is always in ID order:
  there is no other.
- **The world.** The game crate declares `World` as a plain struct of columns and kinds through a
  `macro_rules!` from `hyperion-ecs`, which also writes `despawn`, the snapshot and restore code,
  the canonical walk, and the typed handles' spawn functions. Systems borrow disjoint fields, so the
  compiler checks access, with no `RefCell`, `Any` or `TypeId`.
- **Change ticks.** Mutable access goes through a guard that stamps `changed` on write, as Bevy's
  `Mut` does, and each column logs removals with their ticks. `changed_since(tick)` and
  `removed_since(tick)` are what views rebuild from.
- **The event queue.** A `BinaryHeap` keyed by `(time, seq)`, generic over the time key and
  instantiated with `UniverseTime` in the game. `seq` is a saved counter, so events at the same time
  keep a total order. An event is cancelled by a generation in its key, and a stale entry is
  skipped when popped. It is saved in key order, so a reload pops the same sequence.
- **The schedule.** An ordered list of `fn(&mut World, &TickContext)` per phase: no automatic
  ordering, so no ambiguity to detect.
- **Relations are components** holding typed handles: `PartOf(Id<Ship>)`, `CarriedBy(Id<Ship>)`,
  `ControlledBy(SeatId)`. The despawn path maintains their indexes, so a ship's despawn takes its
  parts.
- **Not built:** dynamic components, archetypes, parallel execution, reflection, observers and
  hooks, and a query language.

### The schedule and the tick

**The tick.** `Tick(u64)` counts from the session's start. A tick's `dt` is normally rate × 15.625
ms, a whole number of nanoseconds at every rate, and every tick records its `dt` in the log and the
hash. The rate is world state, changed by a rate command and by the flight computer's own drops
(single-player-experience.md:129-136). Who may set the rate is part of the rate command's
validation. **Lean:** the Captain, or the single player; pause, a rate of zero, in single-player
only, as the single-player brainstorm has it. Any other rule is the gameplay plans'.

**A rate drop ends the tick where it happens.** When an event handler or a threshold check drops
the rate at time t_c, the tick's `dt` is cut to end at t_c, and the next tick starts there at the
new rate. A craft promoted at that moment owes no steps at the old rate. A rate command from a seat
applies at a tick's start, so it never cuts one.

**The lattice.** Whatever is stepped advances on one lattice of game time anchored at the epoch,
never on the tick's `dt`. The ship systems and Coarse craft step on a grid G of 1 s (a plan's
figure; a system that needs it steps on a finer level of the same lattice). Fine craft take
sub-steps of 15.625 ms ÷ 2ᵐ that land on it, with m chosen from the craft's state. Each stepped
object advances to the last lattice point at or before the tick's end and is held there, and views
extrapolate from the held state. A step that straddles an event concerning its object is split at
the event's time, which depends on the state alone. So ticks can cut time anywhere without changing
a result, and results don't depend on the rate.

**One tick, in order:**

1. Apply the logged commands stamped for this tick, in `(tick, seq)` order.
2. The game exposes a tick as two calls, step 1 and steps 3–4. Between them the server runs its
   presentation step (see [The inbox](#the-inbox)).
3. Walk the tick's span in time order, through the events due in it and the lattice points at
   which something is stepped:
   - At an event, in `(time, seq)` order, its handler sees the rails evaluated at the event's exact
     time, may schedule or cancel events, and may change a tier. A tier change is a value change,
     applied at once: every craft carries a `Motion` component,
     `Rails(Segment) | Coarse(State) | Fine(State)`.
   - At a lattice point, step what is due. At a point of G, run the systems in their fixed order
     (power, heat, propellant, life support, damage, instruments, sensors and Knowledge), then the
     threshold checks. A threshold crossed (a separation, closing on an object, an alert) acts at
     that point, so a crossing is found up to one step late, at every rate alike.
   - A rate drop ends the tick at its time.
4. Apply the batched structural changes, stamp the output (the tick's events and `dt`, the change
   ticks, and every K ticks the state hash), and rebuild the views that changed.

**Rails between events.** A coasting craft, a ballistic slug and a decoy each hold an analytic
segment (elements or a polynomial, a reference time and a `valid_until`), and nothing steps them.
Their next event (a closest approach, a change of frame, a fuse or the `valid_until` itself) waits
in the queue. This is the bodies' pattern (`planetary.rs:114-134`) extended to craft.

**Fidelity tiers:**

| Tier   | Representation                        | Stepping                 | Examples                                                             |
| ------ | ------------------------------------- | ------------------------ | -------------------------------------------------------------------- |
| Seed   | No entity: a function of seed and ID  | None                     | Unvisited stations, traffic not yet met                              |
| Rails  | An analytic segment and `valid_until` | Events only              | Coasting craft, craft flying a plan, slugs far from a target         |
| Coarse | A state vector                        | The grid G               | AI ships manoeuvring far off without a plan                          |
| Fine   | A state vector                        | Sub-steps on the lattice | The crewed ship, an engagement, fighters, a missile's terminal phase |

Promotion and demotion are functions of simulation state only, with hysteresis like the scene's
Schmitt band (`scene/core.rs:59`). A promotion evaluates the rails exactly at its time; a demotion
folds the perturbations into new osculating elements, deterministically. Whether a ship is crewed
follows from logged seat commands, so it is in the log too.

**Time compression.** The lattice's cost grows with the rate: at 100,000× a tick spans 1,562
points of G. Two rules keep high rates reachable, and since both depend on state alone, results
still don't depend on the rate:

- A ship system whose inputs are constant holds a closed-form segment with a `valid_until`, as
  rails do. It schedules its threshold crossings as events, and is stepped only while its inputs
  change.
- A craft flying a plan is on Rails, as finite-burn segments (Principia's burning and coasting
  segments). Only a craft manoeuvring without one is Coarse, and while one exists it caps the rate.

With nothing stepped, a tick's cost is its fixed work plus the events due in it. The bench includes
the 100,000× case.

**Overload.** When a tick overruns its real-time slot, the server releases ticks more slowly and
reports the effective rate, as EVE's time dilation does. The tick sequence and every `dt` are
unchanged, so replays are too, and no tick is ever skipped. In place of today's scene clock, the
session publishes the tick, `now`, the rate and the effective rate.

**Proper time and old light.** Each craft carries its proper time τ, integrated per segment as
dτ = dt √(1 − v²/c²) plus a gravitational term. Its trajectory history is compacted to fitted
segments within a stated tolerance, bounded by the longest light-time across the session's occupied
systems, and saved as a column. A sensor solves `|x_src(t_e) − x_obs(t_r)| = c (t_r − t_e)`
against it, and a contact is an event at its reception time. A demotion keeps the history until no
observer can need it. What real time paces under dilation is out of scope
([Goal and scope](#goal-and-scope)).

### The inbox

The session thread's inbox carries three classes of message:

| Class              | Examples                                                                                                                                                         | Logged | Checked by replay |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | ----------------- |
| Commands           | Station actions, the rate, taking and releasing a seat, grants, a client's connect and disconnect, readiness of generated content, an external request's timeout | Yes    | Yes               |
| Presentation input | The main screen's free camera (R07 Design note 20)                                                                                                               | Yes    | No                |
| Control            | Opening or closing a view, a save request, shutdown                                                                                                              | No     | No                |

- **Commands** are typed, one per station action, sent as `Stamped { tick, seq, origin, command }`
  with `origin` a `Seat(SeatId)`, an external source, or `Server`. The session thread stamps each
  on receipt (`tick` the next tick, `seq` the order of receipt) and logs it before it is applied.
  Validation (authority, range) is the game crate's, and a rejection is an output, so the
  closed-loop result reaches the client: `PENDING` within 100 ms and completion within 250 ms
  (R07).
- **Sources outside the sim**, such as later AI agents, are generic: a task in the server sends
  commands with its own origin, a timeout is itself a logged command, and a replay never calls out.
- **Generated data** is read synchronously, through a trait the server implements with its caches;
  the values are pure, so only latency varies. Content that takes long to compute (a jump's
  destination) is a precondition whose readiness enters as a logged `Server` command.
- **Presentation input** is integrated by a server-side step that the session thread runs between
  the game's two calls (after step 1), and pushed before the systems run, so the camera's latency
  doesn't include the systems' cost. Its state is saved beside the world in `session.json`.
- **The tick budget.** **Lean:** 4 ms per tick at the design load on the minimum machine, a quarter
  of the 15.625 ms slot; the bench's pass line. If a tick exceeds it, pure per-entity kernels such
  as sensor solves may fork-join on the probed pool, merged in ID order, with no parallel
  reductions.

### Replication out

- **Views, not components.** A client sees a view built for an interest group, one ship and one
  station or topic, filtered by the ship's Knowledge, then by station, then by rate. Truth reaches
  a view only in the labelled ground-truth mode, and interest never feeds back into the simulation.
- **Keyed records.** A view is a set of collections of keyed records (keyed by `ContactId`, slot or
  topic field). A delta is `{seq, upserts: [record], removes: [key]}` per collection, with whole
  records replaced, and one ts-rs type per record. Field-level patches come only where a measured
  record is large.
- **Rebuilt on change, diffed per subscription.** After each tick the session thread rebuilds only
  the views whose inputs changed (`changed_since`, `removed_since`), inside the tick budget, and
  publishes each as an immutable `Arc` where the latest wins. Each subscription task diffs the
  latest view against what it last sent, at the moment it sends. That survives merged and dropped
  pushes, as the conflation in `subscriptions.rs` needs.
- **Motion as segments.** Rails objects go out as their segment and `valid_until`, evaluated by the
  same formula on both sides. Only Fine-tier craft go out as 64 Hz samples.
- **The seams get real implementations:** `Clock` and `Ship` from the session,
  `CraftSource::craft_at` from the ship's tracks, `SceneKnowledge` from its Knowledge, which
  becomes the ship's.

### Saves and replays

- **`session.json`** holds an envelope `{format, generator_version, play_version, tick, now, rate,
session_seed}`, the world (every column in ID order, the next `EntityId`, the event queue with its
  `seq` counter, the materialisation index, the ship's Knowledge at the snapshot's tick) and, beside
  it, the server's presentation state. `knowledge/` is written from the snapshot, so the two never
  disagree about the tick. The session thread takes the snapshot between ticks, and a tokio task
  hands it to `spawn_blocking` for a durable rename, as `UniverseStore` does.
- **`replay/`**, a new reserved name, holds the command log as JSON lines, the presentation track
  (which the hash skips), a keyframe at each save, and a state hash every K ticks. A migration
  starts a new replay segment at the migrated keyframe.
- **`photos/`**, also new, holds the instruments' photos, "saved with the session"
  (panel-system.md:16).
- **Versions.** `GENERATOR_VERSION` stays the universe's identity, and saves still end at each of
  its bumps (`universe/mod.rs:1-12`). `PLAY_VERSION` is the game's model version. A replay or golden
  must match both. `format` versions the snapshot's schema, with a chain of migrations before the
  typed parse. A snapshot opens under a newer `PLAY_VERSION` (the owner's ruling,
  [Decisions](#decisions) 7).
- **The load-identity test.** Run N ticks. Separately run k, save, load and run N − k. The hashes
  must agree.

### The server's side

- **One session, one thread.** A session runs on a dedicated OS thread, probed for flush-to-zero at
  its start and after each tick, as the pool's threads are after each job. It owns the `World`, and
  counts against the single-player pool cap.
- **Fed by channels.** A session task on tokio owns the channel ends and the pacing: a bounded
  `mpsc` into the sim thread, a `watch` per view out to the subscription tasks, and a bounded
  channel of snapshots to the save writer. The sim thread blocks only on its inbox and its tick's
  release, and tokio never blocks on the sim.
- **Pacing.** The session task reads the wall clock and releases ticks at 64 Hz; the game sees only
  ticks and their `dt`.
- **Shutdown.** Stop releasing ticks, log what is left in the inbox, take a final snapshot, join the
  thread, then stop the external sources' tasks and the save writer. Plan 04's
  `--stop-on-stdin-close` takes this path.
- **The stand-ins retire.** `ShipStandIn`, `SceneClock` and the `scene_ship` request go; a
  developer placement command on the session replaces `scene_ship`, and `just place-ship` moves to
  it.

### What the sessions plan was asked for

The asks in [the rendering plans' README](../plans/rendering-and-planets/README.md) (366-377), by
milestone of the [Suggested order of attack](#suggested-order-of-attack):

| Ask                                                                                     | Where                                                                     |
| --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| A session with a ship, its name and clock, replacing the stand-ins                      | 3                                                                         |
| Craft through `CraftSource`; `SceneCraftDto`                                            | 5                                                                         |
| `planned_path`                                                                          | 7, from the craft's segments; the flight model fills it under thrust      |
| `StationDto`, control arbitration, closed-loop commands, input on change and at 64 Hz   | 3 (seats and grants as commands) and 6 (the protocol)                     |
| `session.json` and the replay log, `MainScreenCamera`'s presentation track              | 3 and 4                                                                   |
| Modes and ship alerts                                                                   | The ship-systems plan, over views, so R07 Phase C also waits on that plan |
| The flyer's station-local predicted view of the main-screen camera (R07 Design note 22) | 3: R07's own client-side work over the presentation step                  |
| The single-player pool cap and height-worker count                                      | 3: the sim thread counts against the cap                                  |

### The test harness

- **`hyperion-ecs`:** unit tests for order after every structural batch, change ticks and removals,
  and the event queue's total order and cancellation, on native and on wasip1.
- **`hyperion-game`:**
  - determinism: two runs from the same snapshot and log give equal hashes at every K;
  - golden replays: scenario logs whose hash sequences are goldens, checked on native and wasip1.
    Their header carries both versions (`GoldenWriter::header` takes one `u32` today,
    `golden.rs:293`); `golden_diff.py` and the auditor learn a `PLAY_VERSION` rule beside
    `TEST_PLANET_VERSION`, and `just bless` re-blesses them on a generator bump;
  - load identity at k ∈ {1, N/2, N − 1};
  - a Criterion bench of one tick and its view rebuilds at the design load and the churn load,
    whose pass line is the tick budget.
- **The canonical hash** is a fixed 64-bit hash over the snapshot's canonical bytes, never
  `std::hash`. Hashing floats needs their bits, which every determinism crate's `clippy.toml` bans
  ("float bits are never hashed", `crates/hyperion-sim/clippy.toml:53`). So one canonicaliser in
  `hyperion-ecs` is the only reader of float bits, under a reviewed
  `#[expect(clippy::disallowed_methods, reason = …)]`, and the ban's reason names it.
- **The server:** a session test that drives the thread through its channels under
  `tokio::time::pause`, and a save, kill and reopen test.

## Where the research disagrees

- **The lint.** The codebase research says `forbid` rejects derive-emitted `unsafe`; the compiler,
  R04 Design note 12 and Bevy's own crates say it does not.
- **Change detection.** The library research ranks libraries by it; the alternatives research
  diffs each view against what was last sent. This document takes the second for correctness, and
  keeps change ticks for choosing which views to rebuild.
- **IDs.** The alternatives research saves an index, a generation and a free list; this document
  uses `u64` IDs never reused, at the price of a binary search.

## Decisions

From the owner's request of 2026-12-11:

1. **The core game simulation is the next work**, after galaxy generation, the rendering engine and
   the main window.
2. **The foundation is this document's to weigh and choose.** The owner asked for an ECS library
   such as Bevy ECS to be established, and for this document to weigh it against an ECS of our own
   and against no ECS at all.
3. **This brainstorm comes first.** The action plans for the scaffolding follow it.

The owner's scope ruling, 2026-12-11:

4. **Scaffolding only.** "I don't think this document needs to worry about LLMs under time warp.
   We're just building out the skaffold." The document sets no LLM or AI behaviour policy. It keeps
   the generic path for commands that arrive from outside the sim: stamped with their tick, logged
   and replayable ([The inbox](#the-inbox)).

The owner's rulings on the open questions, 2026-12-11 ("Based on the brainstorming, I think we do
want to go with our own ECS then. I suspect we do want exact replay as well. I also agree with your
lean around saves."):

5. **The foundation is an ECS of our own, in safe Rust** ([The choice](#the-choice)), not Bevy ECS,
   which the request named. The spike checks the choice, and if its measured conditions are met, its
   figures come back to the owner, who decides whether to reopen it.
6. **Play replays exactly.** A session replays bit for bit from its start state and its command log
   on every checked target. Ordered storage, logged commands and the load-identity test follow from
   this. The owner put it as "I suspect", so it is firm for the scaffolding, but the owner should be
   asked again before a plan pays a large cost for it alone.
7. **Saves open across play versions.** A change to the game's rules leaves saves openable: a
   snapshot migrates and opens under a newer `PLAY_VERSION`, and only replays and goldens are
   pinned. Saves still end at every `GENERATOR_VERSION` bump.

The owner's ruling on the store's budget, 2026-12-14, after the plans' ECS design review:

8. **The store's line budget is 2,700 lines.** The review found the store strong on memory and
   speed but its modularity held back by the 2,500-line limit. The owner chose to add the three
   deferred remedies (per-kind default components, keep columns for despawned values, and
   per-system scratch buffers) and to raise the limit, and with it the reopening condition in
   [The choice](#the-choice), to 2,700 lines.

The owner's ruling on the store's budget, 2026-12-15, when the spike's cut passed it:

9. **The store's line budget is its measured count plus headroom.** Half built, the spike's cut
   of the store counted 2,689 lines, tests included, against an estimate of some 1,380, which
   projected the whole store to some 3,600 and met the size condition of
   [The choice](#the-choice). The overage was estimate error, not added scope. The owner kept the
   ECS of our own and raised the limit to the store's count measured in the spike's report plus
   about 10% headroom, rounded up to the next 100; the report sets the figure, and the store's
   budget test takes it.

The owner's ruling on lines of code, 2026-12-16 ("I'm not really concerned about lines of code -
the project is well over 1 million lines so far anyways"; asked whether the spike's other line
conditions stay: "Drop all line gates"):

10. **Lines of code gate nothing.** The store has no line budget and no budget test, superseding
    Decisions 8 and 9 on the limit (the three remedies of Decision 8 stay). The spike's conditions
    on lines, the slice's length on ours against bevy_ecs, the store's size, and the decoy's cost
    in the no-ECS variant, no longer reopen the choice ([The choice](#the-choice)), and a layout
    variant the spike tries is taken on its speed alone. The spike still counts lines and reports
    them as figures only.

The owner's rulings on what this series builds, 2026-12-22 ("Now recall that this should just be
building out an ECS skaffolding - we shouldn't be baking in a lot of game logic yet"; then "Yeah the
way I see it is that we should only be building the ECS itself in this series of plans, one we're
done with that then later we'd add the physics engine, then gameplay elements, etc."):

11. **This series builds the ECS alone, and ends with the game's skeleton.** Asked where it ends,
    the owner chose "Store + world and tick": "G02 and G03. A complete ECS: data, systems, schedule,
    events, commands, snapshots and exact replay, proven with plain test components instead of
    moving ships. The server, save files, views and network messages become a later series." The
    physics engine comes after the ECS and gameplay after that, each a series of its own. So steps 1
    and 2 of [Suggested order of attack](#suggested-order-of-attack) are this series', with step 4's
    load identity in memory; steps 3 to 10 are later series', whose plans stay as written and are
    re-validated when their series opens. Decision 4 stands, narrowed by this one: motion, frames
    and every other model of physics are out of the scaffolding, as gameplay is.

## Open questions

None. The design reviews left four smaller gaps for the plan writers to settle:

- how far a craft without a plan caps the rate;
- whether a crewed ship flying a plan is on rails or Fine;
- sensors stepping every game second at 100,000×;
- when a command takes effect after a cut tick.

## Suggested order of attack

Each item ends with its acceptance check. By Decision 11 the ECS series is steps 1 and 2, with step
4's load identity taken in memory, and plain test components stand in for step 2's trivial craft on
rails. Steps 3 to 10 belong to later series: the physics engine, then gameplay, with the server,
save files, views and messages a series of their own.

1. **The spike**, on a pod and not landed. One slice in three variants: a first cut of our store,
   bevy_ecs 0.20 (no default features, one thread, `debug` in tests), and ID-ordered typed arenas.
   The slice: 10 ships of 50 modules, plus drones and missiles, with heat and signature systems
   spanning the three kinds; a churn case spawning and despawning 10³ short-lived rounds a second
   among 10⁴ entities; one view rebuilt from change ticks; a snapshot saved and loaded; then a
   fourth kind (a decoy with heat and signature) added to each variant. On our store alone, an
   event slice: a coasting craft promoted to Fine by an event mid-tick at 1,000× and demoted back,
   a rate drop cutting a tick, and Coarse craft at 100,000×. It records lines per variant with and
   without the store, the lines the fourth kind added, tick and view-rebuild times at both loads,
   clean build and link times, the wasip1 build at 1.100, the derive-lint and Clippy checks, and
   the executor's order across two builds.
   Accept: the reopening conditions' figures recorded, and load identity on every variant, native
   and wasip1.
2. **`hyperion-game`'s skeleton, growing the store as it needs.** The world, the tick contract,
   logged commands and the log, the tag registry, the canonicaliser, `PLAY_VERSION` and the golden
   tooling, one trivial craft on rails. Plumbing: each crate's `clippy.toml`, `wasip1_crates` and
   `docs/development/checks.md`, `NO_TARGET_FEATURE_CRATES`, a `[profile.dev.package]` opt-level as
   the sim's, `rust-dev.md`'s crate, error and cross-target lists, the skill's `paths:` and "Play
   state" section, the auditor's description and file count, and `review-changes`. Accept: two runs
   equal and a golden replay, native and wasip1.
3. **The session host.** The sim thread and its probe, the session task, channels, pacing, the
   inbox's three classes, seats and grants, the presentation step for `MainScreenCamera`, shutdown,
   the `Clock` and `Ship` seams, the developer placement command. Accept: the scene topic's tests
   pass on the session, with `scene_ship` replaced by the placement command in
   `tests/common/scene.rs`, and the session test under `tokio::time::pause`.
4. **Saves and replays.** `session.json` with Knowledge and presentation state, `replay/` with its
   presentation track, `photos/`, migrations. Accept: load identity at k ∈ {1, N/2, N − 1}, native
   and wasip1, and the save, kill and reopen test.
5. **Views and diffs.** Interest groups, keyed records, per-subscription deltas, `CraftSource` from
   the session. Accept: a subscriber that misses pushes converges on the full view.
6. **The session and command protocol.** Session messages, commands with closed-loop results,
   `StationDto`, the client role in `Hello`, ts-rs bindings. Accept: each message's wire form
   pinned, and `PENDING` within 100 ms in a server test.
7. **Rails and Fine, with promotion.** Segments and `valid_until` for craft, the `Motion` tiers with
   hysteresis, `planned_path`. Accept: a promoted craft's state equals its rails at the event's
   time, bit for bit, and load identity across a promotion.
8. **Coarse.** Accept: after an hour of game time, a Coarse craft's state is identical at 1× and
   1,000×.
9. **Proper time and trajectory history.** Accept: τ on a coasting segment matches its closed form,
   and compacted history stays within its tolerance.
10. **Materialisation and deltas.** Accept: a demotion and a promotion keep every `GenKey` reference
    and give back the same state.

## Sources

Libraries, read 2026-12-11:

- bevy_ecs 0.20.1: <https://crates.io/api/v1/crates/bevy_ecs/0.20.1>; its releases,
  <https://crates.io/api/v1/crates/bevy_ecs/versions>
- Bevy's notes and guides: <https://bevy.org/news/bevy-0-17/>, <https://bevy.org/news/bevy-0-19/>,
  <https://bevy.org/news/bevy-0-20/>, <https://bevy.org/learn/migration-guides/0-19-to-0-20/>,
  <https://bevy.org/learn/migration-guides/0-18-to-0-19/>
- bevy_ecs `Query` and `QueryIter`:
  <https://docs.rs/bevy_ecs/latest/bevy_ecs/system/struct.Query.html>,
  <https://docs.rs/bevy_ecs/latest/bevy_ecs/query/struct.QueryIter.html>; `shuffle_seed`,
  <https://docs.rs/bevy_ecs/0.20.1/bevy_ecs/schedule/struct.ScheduleBuildSettings.html>
- Open `I-Unsound` issues:
  <https://api.github.com/search/issues?q=repo:bevyengine/bevy+label:I-Unsound+is:issue+is:open>
- bevy_ecs's derives at `v0.20.1`:
  <https://github.com/bevyengine/bevy/tree/v0.20.1/crates/bevy_ecs/macros/src>,
  <https://github.com/bevyengine/bevy/blob/v0.20.1/crates/bevy_ecs/macro_logic/src/component.rs>,
  <https://github.com/bevyengine/bevy/blob/v0.20.1/crates/bevy_macro_utils/src/label.rs>
- Bevy's lints and `bevy_ui`'s derive: <https://github.com/bevyengine/bevy/blob/v0.20.1/Cargo.toml>,
  <https://github.com/bevyengine/bevy/blob/v0.20.1/crates/bevy_ui/src/focus.rs>
- hecs: <https://docs.rs/hecs/latest/hecs/struct.World.html>,
  <https://github.com/Ralith/hecs/blob/master/CHANGELOG.md>, its derives at
  <https://github.com/Ralith/hecs/tree/v0.11.2/macros/src>
- shipyard: <https://crates.io/api/v1/crates/shipyard/versions>,
  <https://docs.rs/shipyard/latest/shipyard/struct.Workload.html>, its derives at
  <https://github.com/leudz/shipyard/tree/master/shipyard_proc/src>
- Replication crates: <https://github.com/simgine/bevy_replicon>,
  <https://github.com/cBournhonesque/lightyear>, <https://github.com/naia-lib/naia>
- The Hyperion Minecraft server's move: <https://github.com/hyperion-mc/hyperion/issues/891>

The compiler, `master`, read 2026-12-11:
<https://github.com/rust-lang/rust/blob/master/compiler/rustc_lint/src/builtin.rs>,
<https://github.com/rust-lang/rust/blob/master/compiler/rustc_middle/src/lint.rs> and
<https://github.com/rust-lang/rust/blob/master/compiler/rustc_span/src/hygiene.rs>.

Domain:

- EmptyEpsilon: <https://github.com/daid/EmptyEpsilon/tree/master/src/components>,
  <https://github.com/daid/SeriousProton/tree/master/src/ecs>
- Artemis's protocol: <https://artemis-nerds.github.io/protocol-docs/>
- Catherine West, RustConf 2018: <https://kyren.github.io/2018/09/14/rustconf-talk.html>
- KSP's time warp: <https://ksp-kos.github.io/KOS/structures/misc/timewarp.html>; Principia:
  <https://github.com/mockingbirdnest/Principia/wiki/Concepts>
- EVE: <https://wiki.eveuniversity.org/Server_tick>, <https://wiki.eveuniversity.org/Time_dilation>
- Quake 3's networking: <https://fabiensanglard.net/quake3/network.php>
- Star Citizen's object container streaming: <https://starcitizen.tools/Object_Container_Streaming>

Unverified here: bevy_ecs on `wasm32-wasip1` at 1.100; `missing_debug_implementations` on generated
items; the stability of `SingleThreadedExecutor`'s order; the bytemuck conflict; and the size of a
minimal safe ECS. The spike settles all but the bytemuck claim.
