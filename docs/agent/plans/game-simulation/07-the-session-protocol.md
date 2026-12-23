# Plan G07: The session and command protocol

- **Status:** a later series, the server's (Decision 11, 2026-12-22; L12.11). The plan is kept as
  written and no task of it starts until that series opens. What it says of G02 and G03 is of before
  that decision: [Re-validate first](#re-validate-first), at the end, lists what changed.
- **Milestone:** none: step 6 of the specification's
  [Suggested order of attack](../../brainstorming/game-simulation-ecs.md#suggested-order-of-attack).
- **Depends on:** [G04](04-the-session-host.md) as built (`join`, `SessionClient`, `submit`,
  `present`, the crew and clock watches, `PROTOCOL_VERSION` 4, the test overrides), and through it
  [G03](03-the-game-skeleton.md)'s commands and rejections; [G05](05-saves-and-replays.md)'s
  `SessionHandle::save` (G05.T10) for G07.T7 alone. Runs beside G05 and G06; G08.T2.b and
  R07.T22–T26 build on it.
- **Specification sections covered** (in
  [the specification](../../brainstorming/game-simulation-ecs.md)): the wire half of "The inbox"
  (commands from stations, their closed-loop result reaching the client, presentation input); the
  session messages that "Replication out" and "Goal and scope" leave as the session flow's hook;
  "Never on the wire as truth" for commands and stations; rows 4 and 7 of "What the sessions plan
  was asked for" as far as the protocol goes; step 6 of "Suggested order of attack".

## Goal

When this plan is done a client can join a universe's session, see its ship's name, clock and
stations, take and release a station, set the time rate and send any later command closed-loop: a
`pending` answer carrying the tick the session stamped it for, within 100 ms of sending, then the
outcome, accepted or rejected with a reason, at that tick. A station streams its hand controllers'
demand on change and at 64 Hz, which reaches the session's presentation step latest-wins. `Hello`
says whether the client is a console or a main screen. Every message's wire form is pinned, the
TypeScript bindings are generated, a server test holds `pending` within 100 ms and the outcome
within 250 ms, and `PROTOCOL_VERSION` stays where G04.T9.c sets it, 4 (R3.11). R07's Phase C has
the names it asks for: `ClientRoleDto`, `StationDto`, the command envelope its `MainScreenCommand`
joins, and the input stream its free camera reads.

## Scope and non-goals

- **In scope:** `ClientRoleDto` and `role` on `Hello`, recorded on the connection; the `session`
  subscription topic (joining, leaving, its state and pushes); `StationDto`; the `command` request
  and its first commands (`take_station`, `release_station`, `set_rate`); `CommandResultDto` and
  the conversion of every rejection; the `input` message and a TypeScript sender for it;
  `save_session`; the bindings, their re-exports and the client's exhaustive switches; the
  `PENDING` server test; `PROTOCOL_VERSION`'s rulings for all of it.
- **Not here:** `reduced_motion` on `Hello` and the client's `--role main-screen` (R07.T22, R1.7).
  The main screen's camera, its commands, its take and release and its grants, which are
  presentation state (R07.T23–T24, R4.27); a station's `PENDING` on screen (R07.T26); the loop
  measured end to end (R07.T28). G04's `Grant`, `Revoke`, `TakeControl` and `ReleaseControl` on
  the wire: no scaffolding entity is controllable or granted, so the plan that first makes one so
  adds its `CommandDto` variant. The rules of seats, grants and the rate, and every command's
  validation and order at the tick (G03, G04). The view topics (G06). `place_ship` (G04). No
  Knowledge command (R1.6): plan 12's `alerts_acknowledge` and R09's `survey_pass` stay requests.
  The client's session flow, which has an outline of its own (spec, Goal and scope). A session
  crewing more than one ship (Design note 5 leaves the hook).

## Provides

```rust
// crates/hyperion-protocol/src/envelope.rs
pub enum ClientRoleDto { #[default] Console, MainScreen }      // "console" | "main_screen", closed
ClientMessage::Hello { client_version: String,
    #[serde(default, skip_serializing_if = "ClientRoleDto::is_console")]
    #[ts(as = "Option<ClientRoleDto>", optional)] role: ClientRoleDto }
ClientMessage::Input { subscription: u32, frame: InputFrameDto }  // "input": no answer
SubscriptionTopic::Session                                     // {"topic":"session"}
SubscriptionState::Session(SessionStateDto)
NotificationBody::Session(SessionNotificationDto)
RequestBody::Command(CommandRequest)                           // "command", answered in parts
ResponseBody::Command(CommandResultDto)
RequestBody::SaveSession(SaveSessionRequest)                   // "save_session" (T7)
ResponseBody::SaveSession(SessionSavedDto)

// crates/hyperion-protocol/src/session.rs (G04's file, beside its PlaceShipRequest)
pub enum StationDto { Captain, Helm }                          // growing; G04's Station
pub enum StationStateDto { Available, Yours, Taken }           // closed
pub struct StationStatusDto { station: StationDto, state: StationStateDto }
pub struct SessionStateDto { ship_name: String, clock: SceneClockDto,
    stations: Vec<StationStatusDto> }                          // every station, in StationDto order
pub struct SessionNotificationDto { #[ts(type = "number")] sequence: u64, clock: SceneClockDto,
    #[serde(default, skip_serializing_if = "Option::is_none")] #[ts(optional)]
    stations: Option<Vec<StationStatusDto>> }                  // the whole list when it changed
pub struct CommandRequest { subscription: u32, station: StationDto, command: CommandDto }
#[serde(tag = "type")] pub enum CommandDto {                   // growing; R07.T23 adds main_screen
    TakeStation, ReleaseStation, SetRate { time_rate: u32, from_time_rate: u32 } }
#[serde(tag = "result")] pub enum CommandResultDto {           // closed at three (R3.19)
    Pending { #[ts(type = "number")] tick: u64, #[ts(type = "number")] seq: u64 },
    Accepted { #[ts(type = "number")] tick: u64 },
    Rejected { #[ts(type = "number")] tick: u64, reason: RejectionDto } }
pub struct RejectionDto { code: RejectionCodeDto, message: String }
pub enum RejectionCodeDto { NotHeld, Taken, NotPermitted, RateChanged, AtWindowEnd } // growing
pub struct InputFrameDto { #[ts(type = "number")] sequence: u64, station: StationDto,
    rotation: [f64; 3], translation: [f64; 3] }                // demands in [−1, 1]
pub struct SaveSessionRequest { universe: UniverseIdHex }
pub struct SessionSavedDto { #[ts(type = "number")] tick: u64 }
```

- **Server** (`crates/hyperion-server/src/`): `session/topic.rs` (new), the session topic:
  `open(state, universe, role, pusher, token)`, holding the client's `SessionClient`;
  `requests::Requests::command`, routing a `command` to its session subscription;
  `subscriptions::{PendingPush::Session(SessionPush), SubscriptionCommand::Command,
Subscriptions::input}`; `requests::Handshake::Done(hyperion_game::ClientRole)` (R3.36);
  `ws.rs`'s pending channel (Design note 3); `convert/session.rs`'s conversions, every
  `Rejection` among them (R4.26); `limits::{SESSION_HEARTBEAT, INPUT_EXPIRY}`.
- **Client:** `packages/protocol/src/input.ts`'s `InputSender`, which sends a station's demand on
  change and at 64 Hz while it is not zero; every new type re-exported from `index.ts`.
- **Test helpers:** `tests/common/session_protocol.rs`: `join_session`, `command`, which returns the
  `pending` and the outcome with their arrival times, and `send_input`.

## Consumes

- **G03:** `Command::SetRate { to, from }`, `TimeRate` with its `TryFrom<u32>`, `Tick`,
  `CommandSeq`; `CommandOutcome`; `Rejection { NotPermitted, RateChanged { current }, AtWindowEnd }`
  and its order (R3.7).
- **G04:** `ClientRole`, `Station` with `is_exclusive`, `SeatId { ship, station }`,
  `Origin::Seat { seat, client }`, `TakeSeat` and `ReleaseSeat` under `Server`, and the rejections
  it adds (`seat.rs`, `command.rs`); `SessionHandle::{join, submit, present, crew, scene, status,
ship}`, `SessionClient::{id, submit}` (its drop departs), `Pending { tick, seq }` and its
  `outcome`, `CrewView`; `PresentationInput::Controls(ControlFrame)` and `PresentationStep::input`'s
  outcome; `SubmitCommandError::{Ended, Faulted}`, `JoinSessionError`; `SceneClockDto`'s `tick`
  and `effective_rate`; the test overrides `ServerConfigBuilder::session_presentation(impl Fn() ->
Box<dyn PresentationStep> + Send + Sync)` and `session_pacing(Pacing)` (R4.24, R6.7);
  `tests/common/session.rs`'s `TestStep` with its shared `counts()` handle (R6.7).
- **G05** (T7 only): `SessionHandle::save(&self) -> Result<SavedSession, SaveSessionError>`
  (G05.T10, R4.15).
- **Code on `main`:** the request convention and its in-parts answers (`envelope.rs:1-12`,
  `requests/mod.rs:93-150`); routing to a subscription (`requests/mod.rs:824-940`,
  `subscriptions.rs:276-298`); the wire-form helpers (`testing.rs:10-26`); the defaulted-field
  pattern (`observe.rs:38-45`, `galaxy.rs:469-471`); `PROTOCOL_VERSION`'s rulings
  (`lib.rs:154-229`).

## Design notes

1. **A command is a request answered in parts.** `command` takes the request convention as it
   stands: the client's ID, exactly one terminal message, `cancel`, the in-flight limit and the
   `hello` gate (`envelope.rs:1-12`). Its first answer is a `partial_response` whose body is
   `pending`, and its terminal `response` is `accepted` or `rejected`. `partial_response` already
   means an answer before the last (R06.T11.d), and a client that never sends `command` never
   receives one for it, so the version is left where G04 sets it, as `sky` left it. A new
   top-level message pair would duplicate all of it.
2. **`pending` is the stamp; the outcome is decided at its tick.** The session thread stamps a
   command on receipt and logs it before it applies (spec, The inbox), and G04's `Pending` hands
   the stamp back at once: `pending { tick, seq }`, `tick` the tick it applies at and `seq` its
   place in its class's log, which a reopened session continues (R3.32). At that tick the command
   is applied or rejected, and the outcome goes back as the terminal answer with its tick. So
   `pending` waits only on the inbox and the tick being run, at most the 4 ms budget, and
   completion on the next release, 15.625 ms at 64 Hz. No scaffolding command outlives its tick: a
   later one whose effect takes time is accepted when it starts, and the views show the rest. Of
   the guide's three results the server sends two and never `timed_out` (R3.19): timing out is the
   client's own deadline, the outcome then read from the views, so no display claims what the ship
   did. A session that stops between `pending` and the tick, as at shutdown (R4.15), ends the
   request `internal`, and so does a `submit` or `present` refused before any stamp
   (`SubmitCommandError::Ended` or `Faulted`); a refused `join` ends the `subscribe` `internal`, a
   faulted session's included, each converted in `convert/session.rs`. `cancel` ends the client's
   wait, never the command, since the log is the session's truth; a client undoes a command with
   another. A presentation-class command, such as R07.T23's `main_screen`, goes to `present` and
   comes back the same way, `pending` then the outcome `PresentationStep::input` returns (R4.27).
3. **A `pending` overtakes bulk.** R06's partials stream behind the connection's bulk transfers
   and wait while two are queued (`ws.rs:310-320`, `ws.rs:511-515`), so a command's `pending` could
   wait behind a sky's 7.5 MB. A command's answers before its last go through a channel of their
   own, `MAX_IN_FLIGHT_REQUESTS` deep so that it never blocks, and are queued at once as the
   connection's small answers are, ahead of any bulk stream. The terminal answer goes as every
   terminal frame does (`ws.rs:553-560`).
4. **The session subscription is the client's presence.** Opening a `session` subscription joins
   the session: its opening calls `SessionHandle::join(role)` and answers with the session's state;
   the topic holds the `SessionClient`, whose drop when the subscription ends, by `unsubscribe` or
   with the socket, departs and releases the client's seats (G04 Design note 9). A connection holds
   one session subscription (a second is refused `bad_request` naming `topic`), and `command` and
   `input` name it by number, as `scene_cameras` and plan 12's requests name theirs
   (`requests/mod.rs:824-940`). So the server knows the sender of every command without a client ID
   on the wire, and a connection that has not joined cannot command. Its pushes follow the scene's
   (spec, Replication out): the whole state on subscribe, then notifications numbered by the
   connection, the clock in each. The topic wakes on `crew()` and `scene()`, which change with the
   crew and the clock law, and at `SESSION_HEARTBEAT` (1 s), reading `status()` then rather than
   waking on it every tick; the stations' list is sent whole when it changed, the later push
   winning when two merge.
5. **Stations.** `StationDto` is G04's `Station` on the wire, one for one: `captain` and `helm`,
   both exclusive, growing (Design note 11) as the ship-systems plan gives other stations
   authority. A seat is no entity, and its holders and `ControlledBy(SeatId)` are G04's (R2.9).
   `command`'s `station` is the station the command comes from; for `take_station` and
   `release_station` it is the station named, so every command carries one, as "every command
   carries the station it came from" (single-player brainstorm, The seat and the bridge). A
   station's state is Artemis's three (`available`, `yours`, `taken`,
   <https://artemis-nerds.github.io/protocol-docs/>, ConsoleStatusPacket, read 2026-12-11): a
   shared station others hold reads `available`. One client may hold several stations, as a single
   player holds all of them and as EmptyEpsilon's `CrewPositions` is a set per client
   (`daid/EmptyEpsilon`, `src/crewPosition.h`, read 2026-12-11). A session crews one ship; one that
   crews more gains an optional `ship` on `CommandRequest` and the state, read absent as the main
   ship.
6. **The role, as R07 sketches it.** `ClientRoleDto` is R07's (`Console` by default, `MainScreen`;
   R07:550-552) and G04's `ClientRole` on the wire (R3.36), with the crate's pattern for a
   defaulted field (`observe.rs:38-45`): skipped when `console` and optional in TypeScript, so that
   a console's `hello` keeps today's bytes and the client's three senders
   (`lib/connection.ts:139`, `smoke/transfer.ts:273`, `tools/placeShip.ts:954`) compile unchanged.
   R07.T22's `reduced_motion` takes the same form. The connection records the role in
   `Handshake::Done(ClientRole)` (`requests/mod.rs:635-644`), a later `hello` replacing it for later
   joins, and passes it to `join`. A main screen joins as a watcher and holds no station: its
   `command` is refused `bad_request` naming `station` before the log (R3.20), and its input is
   dropped.
7. **Refused or rejected.** A command the wire cannot express to the game, such as a `time_rate`
   or `from_time_rate` that is not 0 or a power of ten to 100,000 (`TimeRate`'s `TryFrom`), or a
   main screen's, is a `request_error` naming its field and never reaches the log. Everything else
   goes in by one of two paths: `take_station` and `release_station` as G04's `TakeSeat` and
   `ReleaseSeat` naming the client, through `SessionHandle::submit` under `Server` (G04 Design note
   9), and every other command through `SessionClient::submit(seat, …)`, logged as
   `Origin::Seat { seat, client }`. The game decides the rest in order at the tick, the held check
   included (R3.20), and `convert/session.rs` maps every `Rejection` exhaustively (R4.26):
   `NotHeld`, `Taken`, `NotPermitted` (authority, pause outside single-player), `RateChanged`, its
   message naming the current rate, and `AtWindowEnd` to their codes, in R3.7's order; any variant
   no wire command can meet (`NotFromServer`, `NoSuchClient`, `UnknownAsk`, `AnsweredLate`,
   `ClockPastEvent`, `NoSuchCraft`, …) ends the request `internal`, logged. Each task that adds a
   `Rejection` adds its arm in the same commit (R6.7): G04.T8 `NoSuchSource`, G08.T2.b
   `AboveRateCeiling` (`above_rate_ceiling`, its message naming the ceiling) and
   `ClockWhileStepped`, G08.T4.b `PlanInvalid` and `PlanTooLong`, R6.4's `ClockBackward` and G09's
   `FasterThanLight`, every one but the code `internal`; the developer clock's refusals reach the
   wire through `place_ship`, G04's, not `command`. `set_rate` carries the rate the sender saw, so
   a stale raise is refused (R3.7).
8. **The input stream.** Continuous input is a stream, not commands (single-player brainstorm,
   Controls and input), so it has a message of its own with no answer: `input`, on a session
   subscription. A frame is a station's hand-controller demand, G04's `ControlFrame` on the wire:
   three rotations and three translations in [−1, 1] about and along the axes of what the station
   flies; each consumer reads its station's frames, R07.T24's camera its holder's (R3.21). The
   topic keeps each station's latest frame, drops one that is out of range, not newer than the
   last, or from a station the client does not hold, counting it in `stats.rs`, and hands the
   latest to `SessionHandle::present` under the client's seat, so a full inbox costs a frame's
   latency and never a backlog; an outcome rejected by the step is counted too. A station whose
   frames stop for `INPUT_EXPIRY`, 8 ticks (125 ms), reads zero, so a stalled client stops flying:
   eight of the sender's 15.625 ms heartbeats, room for a garbage-collection pause. The frames
   reach the presentation track as G04 and G05 log the class. `input` is sent only on a session
   subscription, which no server without `input` opens, so the version stays; a frame that does
   not parse is malformed, as any frame.
9. **Ticks and sequences are JSON numbers.** `tick`, `seq` and `sequence` count from 0 by one: at
   64 Hz a tick count passes 2⁵³ after some 4 × 10⁶ years, as `SceneStateDto::sequence` reasons
   (`scene.rs:265-271`), so each is a number in TypeScript and not the crate's hexadecimal `u64`,
   as G04's tick on `SceneClockDto` is.
10. **Saving on request.** `save_session` is the inbox's save request, a Control message (spec, The
    inbox), made by `SessionHandle::save` (R4.15), which reads Knowledge's marks first (G05 Design
    note 10). It is answered once G05's writer has put `session.json` in place, with
    `SavedSession`'s tick. `convert/session.rs` maps `SaveSessionError` exhaustively: `Write` is
    refused `storage_failed`; `ReadBack`, `Faulted` and `Stopped` end it `internal`, the server's
    own faults, `Faulted`'s message saying that the session faulted and its last save stands (G05
    Design note 7, R4.15). It logs nothing.
11. **Growing and closed, and the switches.** `StationDto`, `CommandDto` and `RejectionCodeDto`
    join the growing enums of `PROTOCOL_VERSION`'s rulings (`lib.rs:188-198`), a client showing a
    value it does not know as unknown; `ClientRoleDto`, `StationStateDto` and `CommandResultDto` are
    closed. Each addition gets a paragraph in the rulings giving its reason, worded without the
    version's number (R4.32), and `envelope.rs:10-12` and `ServerMessage::PartialResponse`'s doc
    (`envelope.rs:127-131`) name `command` beside `sky`. The pin of a client that asks for nothing
    (`tests/websocket.rs:275`) stands, since none of it is sent unasked. Each task that adds a
    kind, a message or a subscription arm updates in its commit the client's exhaustive switches
    (`tools/placeShip.test.ts:226-315`, `test/bodyDetailSeam.ts:83-97`,
    `view/scenes/terrainFixture.ts:251-268`, held by `.oxlintrc.json:33`) and the server's
    (`requests::is_large`, `every_body`, `PendingPush`) (R4.25). G07 runs beside G06, so two
    merges fall to whichever lands second: `convert/session.rs`, which the first creates, and
    `PendingPush::into_body` and `from_body`, which G06.T6.b gives the last-sent and target views,
    the `Session` arm using neither (R6.7).
12. **How the server tests run.** The WebSocket tests in `tests/session_protocol.rs` run on the
    wall clock with `patiently` bounds, as `tests/scene.rs` does, since the pool's `std::thread`s
    do not hold tokio's paused clock (R4.24); those that need a step to observe set G04's
    `TestStep` through `session_presentation` and read its `counts()`. They assert order and
    outcomes, not latency, and G04's tests cover a take and a command stamped for one tick. The
    bound test of T5.b runs a real session at 64 Hz on loopback and is
    `#[ignore = "slow: wall-clock bound"]`, so it runs under `just test-slow` on a pod and not in
    `just ci`, whose loaded runs fail timing-sensitive server tests (`justfile:579-583`; the
    slow-test convention, `docs/development/checks.md:45-48`).

## Tasks

### G07.T1 The client role on `Hello`

Size S. `ClientRoleDto` and `is_console` in `envelope.rs`, `role` on `Hello` (Design note 6);
`Handshake::Done(ClientRole)`, G04's enum converted from the DTO in `convert/session.rs`, and
`ws.rs:434-438` recording it through a pure `handshake_of(role)` and logging it; every Rust `Hello`
built with a role (`envelope.rs:1109`, `tests/common/mod.rs:683`, `tests/surface_knowledge.rs:121`,
`src/bulk.rs:687` and `:918`, `src/testing.rs:438`); `just gen-protocol`; `ClientRoleDto`
re-exported from `packages/protocol/src/index.ts`.

- Tests: `envelope.rs`: "client_role_strings", "hello_wire_form" (unchanged: a console's `hello`
  has no `role`), "a_main_screen_hello_wire_form", "a_hello_without_role_reads_as_a_console".
  `ws.rs`, module `handshake`: "a_hello_shakes_hands_in_its_role",
  "a_hello_without_role_shakes_hands_as_a_console".
- Accept: `cargo test -p hyperion-protocol hello`, `cargo test -p hyperion-server handshake`,
  `just gen-protocol-check` and `just ci` pass.

### G07.T2 The session topic's wire forms

Size S. `session.rs` (new, unless G04.T9.c landed first)'s `StationDto`, `StationStateDto`,
`StationStatusDto`, `SessionStateDto` and `SessionNotificationDto`; the `Session` arms of
`SubscriptionTopic`, `SubscriptionState` and `NotificationBody`; `open_topic`'s arm
(`requests/mod.rs:190-206`), answered `unsupported` as a topic not yet served is;
`submit_subscribe`'s state match (`:805-810`) and `requests::is_large`'s (`:434-437`);
`PendingPush::Session(SessionPush)` (in `subscriptions/session.rs`, L11.2) with its `Merge`,
`from_body`, `into_body` and `Unsent::is_large` arms (`subscriptions.rs:68-84`, `:588-593`), the
push's contents left to T3; the rulings' paragraph for the topic and the growing `StationDto`;
bindings and re-exports.

- Tests: `session.rs`: "station_strings", "station_state_strings", "session_state_wire_form",
  "a_session_notification_without_stations_omits_them", "session_notification_wire_form".
  `envelope.rs`: "session_subscribe_wire_form", "session_subscribed_wire_form".
  `requests/mod.rs`: "a_session_subscribe_is_answered_unsupported_until_served".
- Accept: `cargo test -p hyperion-protocol session`, `just gen-protocol-check`, `just ci`.

### G07.T3 The session topic, served

Size M. `session/topic.rs`: the opening joins with the connection's role (`join`, its error
converted) and answers the state; the task wakes on `crew()`, `scene()` and `SESSION_HEARTBEAT`,
pushing the clock read from `status()` in each notification and the stations' list, each station's
state computed for this client, when it changed; the `SessionPush`'s contents and merge; the
`SessionClient` dropped with the subscription; one session subscription a connection (Design note
4). `Handler::subscribe` takes the role; `limits::SESSION_HEARTBEAT`; `convert/session.rs`'s
stations and state; `tests/common/session_protocol.rs`.

- Tests, `tests/session_protocol.rs`: "joining_answers_the_ship_its_clock_and_every_station_
  available", which replaces T2's `unsupported` test, "a_second_session_subscription_on_a_
  connection_is_refused", "the_clock_is_pushed_at_the_heartbeat", "unsubscribing_releases_the_
  client_s_stations" and "closing_the_socket_releases_the_client_s_stations" (each as a second
  client's push shows it), "a_main_screen_joins_and_holds_no_station". `subscriptions.rs`:
  "a_later_session_push_wins_and_keeps_the_last_stations".
- Accept: `cargo test -p hyperion-server --test session_protocol`, `just ci`.

### G07.T4 Commands' wire forms

Size S. `CommandRequest`, `CommandDto`, `CommandResultDto`, `RejectionDto` and `RejectionCodeDto`;
`RequestBody::Command` and `ResponseBody::Command`; `command` in `REQUEST_KINDS` and its pin
(`envelope.rs:451`, `:1353`), the walks (`:629`, `:869`), `requests::kind`, `requests::is_large`
and `every_body` (`requests/mod.rs:1330`); the handler's arm for a caller that bypasses the
connection, so that `kinds_without_a_handler_are_answered_unsupported` counts seven routed kinds
(`:1680-1720`); `command` in `placeShip.test.ts`'s fall-through list; the rulings' paragraphs and
the two docs of Design note 11; bindings and re-exports.

- Tests: `session.rs`: "command_request_wire_form" (each of the three commands),
  "pending_wire_form", "accepted_wire_form", "rejected_wire_form", "rejection_code_strings".
  `envelope.rs`: "a_pending_partial_response_wire_form", the walks and the pinned kinds as
  extended.
- Accept: `cargo test -p hyperion-protocol command`, `cargo test -p hyperion-protocol
request_kinds`, `just gen-protocol-check`, `just ci`.

### G07.T5 Commands, closed-loop

- **G07.T5.a The command path.** Size M. `ws.rs`'s `on_message` arm routing `command` as it routes
  `scene_cameras` (`ws.rs:440-472`); `Requests::command`, routing as `route` does
  (`requests/mod.rs:913-940`) but awaiting two answers: the stamp, sent through `Replies` as the
  `pending` partial, then the outcome as the terminal answer; `SubscriptionCommand::Command`; the
  topic converts (`convert/session.rs`) and submits by the paths of Design note 7, every
  `Rejection` converted; the refusals of Design notes 6 and 7; a session that stops after
  `pending` ends the request `internal`.
  - Tests, `tests/session_protocol.rs`: "take_station_is_pending_then_accepted_and_shown_yours",
    "pending_carries_the_tick_the_command_applies_at", "a_second_client_s_take_of_an_exclusive_
    station_is_rejected_taken", "a_command_from_a_station_not_held_is_rejected_not_held",
    "set_rate_changes_the_pushed_clock", "a_stale_raise_of_the_rate_is_rejected_rate_changed",
    "a_rate_that_is_not_a_power_of_ten_is_refused_naming_time_rate",
    "a_main_screen_s_command_is_refused_naming_station",
    "a_command_on_a_scene_subscription_is_refused_naming_subscription",
    "cancelling_ends_the_wait_and_the_command_still_applies". `convert/session.rs`:
    "every_rejection_converts" (every `Rejection`, `SubmitCommandError` and `JoinSessionError`).
  - Accept: `cargo test -p hyperion-server --test session_protocol`, `cargo test -p
hyperion-server every_rejection_converts`, `just ci`.
- **G07.T5.b `pending` within 100 ms.** Size S. The connection's pending channel (Design note 3) in
  `ws.rs` and `requests/mod.rs`; the bound test.
  - Tests: `ws.rs`: "a_command_s_pending_overtakes_a_bulk_answer_streaming" (a scripted `sky` in
    bulk, as `ws.rs:1015-1092` scripts one). `tests/session_protocol.rs`, ignored as slow (Design
    note 12): "every_command_is_pending_within_100_ms_and_settled_within_250_ms": 64 `set_rate`s
    one at a time from a held `captain`, each `pending` within 100 ms and its outcome within
    250 ms of sending, the p50, p95 and greatest printed.
  - Accept: `cargo test -p hyperion-server pending_overtakes`, `just ci`, and on a pod
    `just test-slow within_100_ms`, whose figures, with the pod's CPU, go in the task's record.

### G07.T6 The input stream

- **G07.T6.a The message and its path.** Size M, in two parts (L11.1).
  - **G07.T6.a.i The message.** Size S; needs no session. `ClientMessage::Input` and
    `InputFrameDto`; `case "input":` beside `hello` and `ping` in `bodyDetailSeam.ts` and
    `terrainFixture.ts`; a server arm that drops the frame and answers nothing, since no session
    subscription exists yet; the rulings' paragraph; bindings and re-exports.
    - Tests: `envelope.rs`: "input_wire_form".
    - Accept: `cargo test -p hyperion-protocol input`, `just gen-protocol-check`, `just ci`.
  - **G07.T6.a.ii Its path.** After T3. `ws.rs` hands a frame to `Subscriptions::input`, which keeps
    the subscription's latest; the topic checks it (Design note 8), keeps each station's latest,
    sends it through `present` and reads zero after `INPUT_EXPIRY`; dropped and rejected frames
    counted in `stats.rs`.
    - Tests: `tests/session_protocol.rs`, G04's `TestStep` set by `session_presentation` and read
      through `counts()`: "input_reaches_the_presentation_step_as_its_station_s_latest",
      "input_between_ticks_coalesces_to_the_latest",
      "input_outside_minus_one_to_one_is_dropped_and_counted",
      "input_from_a_station_not_held_is_dropped", "input_not_newer_than_the_last_is_dropped",
      "input_reads_zero_after_its_expiry", "input_from_a_main_screen_is_dropped",
      "input_on_no_session_subscription_is_dropped_and_answers_nothing".
    - Accept: `cargo test -p hyperion-server --test session_protocol input`, `just ci`.
- **G07.T6.b The sender.** Size S. `packages/protocol/src/input.ts`: `InputSender` over a send
  callback and a timer, which clamps each demand to [−1, 1], sends a frame when the demand changes
  and every 15.625 ms while it is not zero, sends zero once on `stop`, and numbers its frames.
  - Tests: `input.test.ts` (fake timers): "sends a frame at once on a change", "sends at 64 Hz
    while the demand is not zero", "sends one zero frame and then nothing", "clamps a demand to
    minus one to one", "numbers its frames from zero", "stops on stop".
  - Accept: `pnpm --filter @hyperion/protocol exec vitest run src/input.test.ts`, `just ci`.

### G07.T7 Saving on request

Size S, after G05.T10. `SaveSessionRequest` and `SessionSavedDto`, `save_session` in
`REQUEST_KINDS`, the walks, `requests::kind`, `requests::is_large`, `every_body` and
`placeShip.test.ts`'s fall-through list; its handler calls `SessionHandle::save` and answers with
`SavedSession`'s tick, or the refusals of Design note 10; bindings and re-exports.

- Tests: `session.rs`: "save_session_wire_forms". `tests/session_protocol.rs`:
  "save_answers_the_tick_of_the_snapshot_written", "save_fails_storage_failed_when_it_cannot_
  replace" (a directory at `session.json`'s path, which the rename cannot replace),
  "save_logs_nothing". `convert/session.rs`: "every_save_error_converts" (each of `Write`,
  `ReadBack`, `Faulted` and `Stopped` to its code and message).
- Accept: `cargo test -p hyperion-protocol save_session`, `cargo test -p hyperion-server --test
session_protocol save_`, `cargo test -p hyperion-server every_save_error_converts`, `just ci`.

## Verification

- **Wire forms.** Every message this plan adds has a test pinning its JSON in both directions
  (`assert_wire_form`), every string-valued enum its strings (`assert_wire_strings`), and the walks
  over `RequestBody` and `ResponseBody` name `command` and `save_session`; `just gen-protocol-check`
  passes in `just ci`, and `tsc` and `pnpm lint` over the re-exports and switches.
- **The closed loop.** T5.b's bound test on a pod, under `just test-slow`: `pending` within 100 ms
  and the outcome within 250 ms for every command, its figures recorded; the overtaking test with a
  sky in bulk; every rejection converted.
- **No change unasked.** `tests/websocket.rs`'s pin of a client that asks for nothing passes
  unchanged, and the client's existing `hello` senders and their tests are untouched.
- **R07's names.** At R07.T22's re-validation, `ClientRoleDto`, `role`, `StationDto`, the command
  envelope (`CommandDto`, which R07.T23's `main_screen` joins, routed to `present`),
  `CommandResultDto` and the input stream exist as R07 Phase C consumes them.

## Generator and play versions

No task changes generated output, and none bumps `GENERATOR_VERSION`. No task changes play output:
the commands on the wire are G03's and G04's, applied as they apply them, and the input stream is
presentation input, outside the hash, so `PLAY_VERSION` stays. `PROTOCOL_VERSION` is left at 4,
where G04.T9.c sets it (R3.11; Design notes 1, 6, 8 and 11). Reserved here: the request kinds
`command` and `save_session`; the topic `session`; the message type `input`; the station strings
`captain` and `helm`, the commands `take_station`, `release_station` and `set_rate`, and the
reasons `not_held`, `taken`, `not_permitted`, `rate_changed` and `at_window_end`;
`limits::SESSION_HEARTBEAT` and `limits::INPUT_EXPIRY`; nothing in a universe's directory.

## Risks and open points

- **Open points closed** (2026-12-14): timing out is the client's (R3.19); the held check is the
  game's (R3.20); a frame names its station (R3.21).
- **Latency behind a station's own large answers.** WebSocket messages do not interleave, so a
  command's outcome waits behind a large text answer of the same connection already queued: a
  4 MB range result is some 0.8 s at 40 Mbit/s and 32 ms at 1 Gbit/s. Bulk answers are chunked
  (R03 Design note 11) and Design note 3 puts `pending` ahead of them, but text answers are single
  frames. A finding for R07.T28 if a bridge's stations show it, not built against here.
- **Shared limits.** Commands count against `MAX_IN_FLIGHT_REQUESTS` (8, `limits.rs:22`) with every
  other request of the connection, about two at once at 64 Hz, and the session topic is the third
  of `MAX_SUBSCRIPTIONS` (4, `limits.rs:112`), beside the scene, whose topic carries G06's views,
  and the alerts.
- **R07's text is older than the code.** R07.T22 says `PROTOCOL_VERSION` "stays 2"; it is 3 on
  `main` (`lib.rs:229`, P06.T24.c) and 4 after G04.T9.c. R07's sketch has `#[serde(default)]` alone
  on `role`; Design note 6 adds the crate's skip and TypeScript option so that nothing sent today
  changes. For R07.T22's re-validation; neither is a brainstorm correction.
- **Brainstorm corrections:** none.

### Re-validate first

Decision 11 (2026-12-22) ended the first series with the ECS, G01 to G03. Before a task of this plan
starts, run the `revalidate-plan` skill over it against the ECS as built, and ask of each task
whether it belongs to the series then open, as the README's "What belongs in this series" asks it of
the ECS. Known already:

- **All of it stands on G04,** which is deferred too: re-validate G04 first, then T1, T2 and T4 with
  its stations and roles.
- **`SetRate`.** G03's command is `SetRate { to }`. `from` and `RateChanged` are G04's to add
  (L12.5), and T4's and T5's forms follow them; if G04 drops them, so do these.
- **What is generic:** the command envelope, `pending` then the outcome, and the input stream name
  no ship; a test command can prove them before a station exists.
