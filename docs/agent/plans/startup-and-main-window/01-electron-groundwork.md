# Plan W01: Electron Groundwork

- **Milestone:** none. The first plan of the [startup and main window roadmap](README.md).
- **Depends on:** no plan. It builds on the client at `0271f7e57`: `src/main/index.ts`
  (`createWindow`, `main()`, the check launches), `cli.ts`, the preload's `*Launch.ts` switches,
  `App` and `ConsoleFrame`.
- **Brainstorm sections covered** (by heading, in
  [the brainstorm](../../brainstorming/startup-and-main-window.md)): "The startup sequence"; of
  "The main window", the frame, the skeleton of "The application menu" and main's half of "Who
  owns what"; "The `file:` problem"; "Profiles"; of "Where today's displays go", the development
  console's own window; Decisions 5 and 7; step 1 of "Suggested order of attack".

Paths are under `apps/hyperion/` unless they start with `.claude/` or `docs/`.

## Goal

An ordinary launch opens the main window: hidden until its first frame, on the console background,
its OS menu bar shown, no smaller than the console floor, and back where it was left on a display
still connected. HYPERION's application menu stands over it, and `MainWindow` shows the guide's
header strip over an empty work area, which W02's dock fills. A built run serves its page from
`app://hyperion/` in place of `file:`, its module workers, their WebAssembly and WebGPU working as
before. `--profile <name>` gives a launch its own `userData`, and the single-instance lock keeps
one client to a profile. The development console opens in a window of its own, from View >
Developer or `--dev-console`, and the check launches go straight to it. Closing the main window
quits, on every platform. The plan tools read `W` task IDs.

## Scope and non-goals

In scope: the roadmap's W01 bullet. Not here:

- The dock, the registry, the test panels, `reportDock`, `onMenuCommand` and View > Instrument
  Panels (W02); the popout page, the window-open allow-list, File > Close Window, the interface
  scale and its zoom items (W03); Lock View (W04); Station Layouts, Import and Export Layout (W06).
- The settings dialog: Settings… stands disabled. Packaging: nothing builds an installer, so a
  development build is `!app.isPackaged`, as for the PLANET VIEWER.
- The smoke harness (`src/smoke/main.ts`) stays on `file:`: it lets out only `file:` and `data:`
  requests, and its page is not the client's.

## Provides

```ts
// src/main/appScheme.ts (T2)
export const APP_ORIGIN = "app://hyperion";
export type PageEntry = "index"; // W03 adds "popout"
export function registerAppScheme(): void; // before `ready`, once a process
export function serveAppScheme(rendererDir: string): void; // at `ready`, before any window
export function pageUrl(entry: PageEntry): string; // the dev server's page, or the scheme's

// src/main/profileStore.ts (T6)
export interface LayoutFile {
  readonly version: 1;
  readonly mainWindow: SavedWindowBounds | null; // W02 adds the dock's members
}
// The profile's other files; `layout.json` is reached through `layout` and `updateLayout` alone.
export type ProfileFile = "settings.json"; // W06 adds "presets.json"
export interface ProfileStore {
  layout(): LayoutFile; // the one copy of `layout.json`, read at `ready`
  updateLayout(patch: Partial<LayoutFile>): void; // replaces the patch's members, writes it whole
  read(file: ProfileFile): unknown; // `undefined` for a missing or unreadable file
  write(file: ProfileFile, value: unknown): void;
  flushSync(): void; // at `will-quit`; every write is debounced and atomic
}

// src/main/menu/template.ts (T5); W02, W03, W04 and W06 extend all three
export interface MenuState {
  readonly developmentBuild: boolean; // `!app.isPackaged`
  readonly devConsoleOffered: boolean; // a development build, or `--dev-console`
  readonly fullScreen: boolean; // the focused window's
}
export type MenuAction =
  | { readonly kind: "open-dev-console" }
  | { readonly kind: "open-settings" }
  | { readonly kind: "open-link"; readonly link: HelpLink };
export function menuTemplate(state: MenuState, platform: NodeJS.Platform): readonly MenuEntry[];
```

By name:

- `appScheme.ts`: `APP_SCHEME_PRIVILEGES`, `resolveAppRequest(url, method, rendererDir)` (pure: a
  file and its type, or a refusal's status) and `pageUrlOf(entry, devServerUrl, packaged)`.
- `profile.ts`: `DEFAULT_PROFILE`, `resolveProfile(args)` (`{ profile, userData, userDataSwitch }`
  in, `{ name, userData }` or a refusal out), `parseProfileName`, `profileTitle(title, profile)`.
- `windowBounds.ts`: `DipRect`, `DisplayArea`, `SavedWindowBounds` (`normal`, `maximized`,
  `fullScreen`, `displayId`), `parseSavedWindowBounds`,
  `clampOntoDisplays(box, displayId, displays, primaryId)`, `CONSOLE_FLOOR_REM` and
  `minimumWindowDip(rootFontPx, frame)`, which W03's popouts and scale and W06's presets can take.
  `profileStore.ts`: `openProfileStore(dir, io, log)`, `parseLayoutFile` and `DEFAULT_LAYOUT_FILE`.
- `menu/`: `MenuEntry` (`MenuSubmenu`, `MenuRoleItem`, `MenuActionItem`, `MenuSeparator`, data
  only), `HelpLink`, `HELP_LINKS`, and `electronTemplate(entries, dispatch)`, which alone makes
  Electron's template. A later plan's items are `MenuEntry`s whose actions it adds to `MenuAction`
  (W02's `{ kind: "command"; command: MenuCommand }`), with checkbox and radio items.
- `mainWindow.ts`: `mainWindowOptions(launch)` (pure) and `openMainWindow(options)`, returning the
  main `BrowserWindow`. `devConsole.ts`: `devConsoleOffer(args, packaged)` and `DevConsole`
  (`show()`, `window`). `navigation.ts`: `guardWindow(contents, openExternal)`, today's
  window-open handler and `will-navigate` guard on one window's `webContents`, whose window-open
  handler W03 replaces on the main window. `cli.ts`: `ClientArgs.profile` and
  `ClientArgs.devConsole`.
- The preload: `Surface` (`"main"` or `"dev-console"`) and `HyperionApi.surface` in `api.ts`;
  `surfaceSwitch(surface)` and `surfaceFromArgv(argv)` in `surfaceLaunch.ts`.
- The renderer: `components/HeaderStrip.tsx` (`title`, `linkStatus`, `modeBanner`; W04 adds the
  lock's mark), `mainWindow/MainWindow.tsx` and `surfaceRoot.ts`.

## Consumes

- No other plan. From the code at `0271f7e57`: `isSafeExternalUrl` and `isSameDocument`,
  `isOwnPage` and `isWindowsOwnPage`, `denyPermissionRequests`, `parseClientArgs`, the switch
  pattern of `planetViewerLaunch.ts`, and in the renderer `useServerConnection` over
  `openLinkSocket`, `ServerLinkContext`, `GraphicsStatusProvider`, `useSurfaceModuleCheck` and
  the header strip's `GraphicsModeBanner`, `UtcClock` and `LinkStatus`.
- R04's Design note 16: WebAssembly compiles only in same-origin module workers, which carry no
  policy of their own. Design note 2 keeps that footing.

## Design notes

1. **The scheme's privileges.** `standard`, `secure`, `supportFetchAPI` and `stream`, as the
   brainstorm lists, and `codeCache`. Standard gives a tuple origin, `app://hyperion`, and relative
   URLs, which the built page's `./assets/` paths and Dockview's popout check (W03) need; secure
   makes a secure context, which `navigator.gpu` and `crypto.randomUUID()` require;
   `supportFetchAPI` serves the workers' fetches; `codeCache`, V8's, needs standard. `stream`
   concerns only media elements. No `bypassCSP` or `allowServiceWorkers`. `corsEnabled` stays off,
   every request being same-origin; if T2's runs find a `crossorigin` script, stylesheet or worker
   refused, T2 adds it, as VS Code's `vscode-file` scheme has it.
2. **What the handler serves.** `GET` and `HEAD` for host `hyperion` (another host 404, another
   method 405). The path is percent-decoded and resolved under the renderer's output directory, one
   that leaves it refused with 400 as Electron's `protocol.handle` example does. Types are by
   extension: `text/javascript`, which module scripts and workers demand; `application/wasm`, so
   the compile streams; their own types for the page's HTML, CSS, JSON, images and fonts; else
   `application/octet-stream`, the parts' `.bin` among them; with `nosniff`. The body is `net.fetch`
   of the file's `file:` URL. Anything but a regular file is 404: a missing file, and a directory,
   as `app://hyperion/assets/` is. No response carries a `Content-Security-Policy`: the page's
   stays its `<meta>` tag, and a worker's script arrives with none, as from `file:`.
3. **Which launches use it.** An unpackaged client with `ELECTRON_RENDERER_URL` still loads the dev
   server; every other launch loads `app://hyperion/index.html`, the check launches included, so
   `just views-check` and the descent spike exercise the scheme, and their handlers' `isOwnPage`
   checks take `pageUrl("index")` unchanged. The new origin loses nothing: the renderer keeps no
   web storage at `0271f7e57`, and the server checks no `Origin`.
4. **Profile names and directories.** A name is 1 to 32 lower-case letters, digits and hyphens,
   starting and ending with a letter or digit, and no Windows device name (`con`, `nul`, `com1`…);
   lower case, since macOS's and Windows' file systems ignore case. `default`, or no `--profile`,
   keeps Electron's `userData`; another takes `profiles/<name>/` inside it, created first, since
   `app.setPath` throws on a missing directory. `sessionData`, where Chromium keeps its stores and
   GPU caches, follows `userData` unless set itself (Electron's `electron_paths.cc`). Chromium's
   `--user-data-dir`, which Electron applies before the main script runs and each check script
   gives fresh, wins: alone it is the `default` profile's directory, beside `--profile` an error.
5. **The lock.** Electron scopes the single-instance lock to `userData`, so `main()` takes it after
   the profile's `setPath` and after `prepareGraphics`, whose XWayland relaunch exits first, then
   awaits `ready`. A second launch of a held profile writes a line to stderr and quits with 0; the
   first restores, shows and focuses its main window at `second-instance`, ignoring the second's
   options. The check launches take no lock and refuse `--profile` and `--dev-console`, so they
   keep their scripts' directories and run beside a client.
6. **The profile store.** `layout.json`, in W01 `{ version: 1, mainWindow }`, to which W02 adds the
   dock's members, and `settings.json`, which W03 writes first; each read once at `ready`. A
   missing file gives the defaults; one that fails to parse or has another version gives them with
   a log line, never a crash, and stays on disk until a value is written. `layout.json` has one
   writer (the coordinator's ruling, 2026-12-08): the store keeps the one in-memory `LayoutFile`,
   and every writer, W01's bounds recorder first, goes through `updateLayout`, replacing only its
   own members, so no part wipes another's. Each file is written whole, debounced 500 ms, to a
   temporary file beside it renamed over it, and flushed synchronously at `will-quit`. Its
   `JSON.parse` reads the client's own file, not server data.
7. **The bounds.** The record is the normal bounds (`getNormalBounds()`, DIP), maximized, full
   screen and the display (`screen.getDisplayMatching`'s ID), taken on `resize`, `move`, the
   maximize and full-screen events and `close`. `clampOntoDisplays` puts a box on its display while
   that is connected, else on the one whose work area it overlaps most, else centred in the
   primary's, capped at that work area and moved the least distance inside. With no record the
   window is 1600 × 900, today's size, centred on the primary. At `ready-to-show` a maximized one is
   maximized and focused in place of `show()`, and a full-screen one shown, then put in full screen.
8. **The frame.** `show: false`, `backgroundColor: "#05080d"`, `autoHideMenuBar: false`, shown at
   `ready-to-show`. The floor, 80 × 45 rem, is a 1280 × 720 content area at 16 px; since
   `minWidth` and `minHeight` bound the outer window, `setMinimumSize` takes the floor plus the
   frame and menu bar, `getSize()` less `getContentSize()` (`minimumWindowDip`), which W03 calls
   again as the scale changes. The titles are `HYPERION` and `HYPERION DEVELOPMENT CONSOLE`, then
   ` — <profile>` for a profile other than `default`, kept over the page's `<title>` by preventing
   `page-title-updated`. The check launches' windows stay as they are.
9. **Quitting.** The main window's `closed` calls `app.quit()`, and `window-all-closed` quits on
   every platform (Decision 5). The `activate` handler that made a new window goes. The check
   windows' `closed` handlers, which fail an unfinished run, are unchanged.
10. **The development console.** Today's window from `createWindow` on the `dev-console` surface,
    with its own renderer, server connection and GPU device. It is offered on a development build
    and on any build with `--dev-console`, which also opens it at launch. One stands at a time;
    asking again focuses it; closing it never quits. Developer ▸'s Reload and Toggle Developer Tools
    stay a development build's, so a packaged build's `--dev-console` offers the console alone. The
    check launches open it alone, on today's options and Electron's default menu (they set none).
11. **The menu is data.** `menuTemplate` is pure, as the roadmap names it, so it returns
    HYPERION's `MenuEntry` tree, which holds no function, and `electronTemplate` turns it into
    Electron's template with one `dispatch`: the template is tested as data and the clicks once.
    Main rebuilds the menu from a fresh `MenuState` on `browser-window-focus`,
    `browser-window-blur` and the windows' full-screen events. If a rebuild at each focus change
    makes the Linux menu bar flicker, T5 updates the changed items in place instead.
12. **The skeleton's items.** Of the brainstorm's menu table, W01 builds what needs no later plan
    and leaves the rest out, as the brainstorm leaves out a category with no panels:
    - HYPERION (macOS): About HYPERION; Settings… (`CmdOrCtrl+,`), disabled; Services; Hide
      HYPERION, Hide Others, Show All; Quit HYPERION. Labels naming the app are given, since the
      roles' own read `app.name`, the package's `hyperion`.
    - File, on Windows and Linux: Settings…, disabled, and Exit (role `quit`). W03 owns File >
      Close Window whole: the item, `CmdOrCtrl+W`, the macOS File menu that holds it and
      `MenuState.focusedWindow`; W01 has no File menu on macOS. Edit: the brainstorm's seven roles.
    - View: Enter Full Screen (role `togglefullscreen`, labelled Exit Full Screen while the focused
      window is full screen), then Developer ▸ where offered (Design note 10).
    - Help (role `help`): HYPERION Help, Keyboard Shortcuts and Report an Issue, `https:` pages of
      the repository in `links.ts` (its README, the guide's "Controls and commanding", its
      new-issue page) until a player's help exists, each through `isSafeExternalUrl` and
      `shell.openExternal`; then About HYPERION on Windows and Linux. About is role `about`
      everywhere, `app.setAboutPanelOptions` giving the name and `__APP_VERSION__`.
13. **The surface switch.** `--hyperion-surface=main|dev-console` rides in every window's
    `additionalArguments`, as the planet viewer's does; without it a window reads `dev-console`,
    today's root. `Surface` is typed in `api.ts`, the one preload file the renderer may import, and
    the switch lives in `surfaceLaunch.ts`. `surfaceRoot` keeps `main.tsx`'s order: `PerfApp`,
    `SpikeApp`, then `MainWindow` for `main`, else `App`.
14. **`MainWindow` in W01.** `HeaderStrip` comes out of `ConsoleFrame` (the ship's name, the title,
    and the status area's banners, UTC clock and link status), so both surfaces draw one strip.
    `MainWindow` holds its window's server connection, `ServerLinkContext`,
    `GraphicsStatusProvider` and `useSurfaceModuleCheck`, whose `data-surface-module` attribute
    shows its worker compiling WebAssembly under the scheme. Its title is `DEFAULT`, the built-in
    preset's name, which W02 drives from the layout; its work area an empty `<main>` until W02's
    dock (the guide's "Never" rules out "Loading…"); it has no navigation bar and no display keys.
15. **The tools' prefix.** `PREFIX_SETS` gains `W` for `startup-and-main-window`; every task-ID
    pattern in `plan_task.py` and `select_checks.py` takes `W`; `PLAN_REF` names a W plan as `W02`,
    `W02's` or `plan W02`, in a third group that `plan_code` returns, so that a note cited beside
    one is looked up there; and `.claude/gh-collab/config.json`'s `task_id_pattern` takes `W`
    (`brief_issue.py` reuses `plan_task.py`'s `ID_RE` and `PREFIX_SETS`). A brief also needs a
    milestone (`require_milestone`) and is offered only a `plan:` label that exists, so the
    orchestrator creates the milestone and the labels `plan:W01` to `plan:W06` before briefing a W
    task. `just ci` runs none of these Python tests, so T1 runs them, and T1 is read from this file
    by hand.

## Tasks

Each task passes `just ci` on its own and leaves the client working.

### W01.T1 Plan tooling for the W prefix

**Built** (2026-12-08): see "Deviations in W01.T1, as built" under
[Risks](#risks-and-open-points).

Size S. Design note 15. The places, at `0271f7e57`: `plan_task.py` lines 72 (`PREFIX_SETS`), 76–88
(the marker patterns), 111 (`PLAN_REF`), 164 (`FILE_MARK_RE`), 461 (`normalise_id`'s `[PpRr]`),
469 (`plan_code`) and 1262 (`show_list`'s `[PpRr]?`, without which `--list W01` is "not a plan
number"), in `.claude/skills/implement-task/scripts/`; `select_checks.py` line 31 in
`.claude/skills/validate/scripts/`; `.claude/gh-collab/config.json` line 5 and `fakes.py` line 252;
and the prefix lines of `.claude/agents/plan-conformance-reviewer.md` and of the `implement-task`
and `review-changes` skills. Tests: `test_a_w_id_names_the_startup_plans` and
`test_a_note_cited_beside_a_w_plan_is_looked_up_there` (`test_plan_task.py`),
`test_a_w_plan_files_its_records_by_its_prefix` (`test_plan_split.py`), `test_a_w_task_id`
(`test_select_checks.py`) and `test_the_task_pattern_takes_a_w_id` (`test_ghcollab.py`).

T1 lands with the W plans or before them. Until it does, two repository tests that read every
plan fail on this set: `test_plan_task.py`'s `test_every_acceptance_lead_in_prints_its_first_bullet`
finds no task marker over this plan's `Acceptance:` lists, and `test_plan_split.py`'s
`test_every_plan_splits_and_recombines_exactly` stops at each W plan ("has no task-ID prefix").

Acceptance:

- `python3 -B .claude/skills/implement-task/scripts/test_plan_task.py` and
  `python3 -B .claude/skills/implement-task/scripts/test_plan_split.py` pass, their repository
  classes reading the six W plans.
- `python3 -I -B .claude/skills/validate/scripts/test_select_checks.py` and
  `python3 -I -B .claude/gh-collab/test_ghcollab.py` pass, and so do the tests that build their
  configuration with `fakes.make_config`:
  `python3 -I -B .claude/skills/brief-issue/scripts/test_brief_issue.py`,
  `python3 -I -B .claude/skills/land-issue/scripts/test_land_issue.py`,
  `python3 -I -B .claude/skills/work-issue/scripts/test_work_issue.py`,
  `python3 -I -B .claude/skills/survey-issues/scripts/test_survey_issues.py` and
  `python3 -I -B .claude/skills/post-status/scripts/test_post_status.py`.
- `python3 .claude/skills/implement-task/scripts/plan_task.py --list W01` lists T1 to T6 and T4's
  two subtasks.

### W01.T2 The `app://hyperion/` scheme for built runs

**Built** (2026-12-08): see the two "W01.T2 as built" entries under
[Risks](#risks-and-open-points).

Size M. Design notes 1–3. `src/main/appScheme.ts`; `main()` calls `registerAppScheme()` before
`ready` on every launch and `serveAppScheme(join(__dirname, "../renderer"))` at `ready`, and
`createWindow` loads `pageUrl("index")` in place of `loadFile`. `index.ts`'s own `pageUrl()` goes,
the sender checks taking the new one. The comments that say the page or its workers load from
`file:` (`surface.worker.ts`, `loadSurfaceModule.ts`, `height.worker.ts`, `longTasks.ts`, and
`src/main/pageProfile.ts` line 8) follow.

Tests: `src/main/appScheme.test.ts`: "serves a file under the renderer's directory with its type";
"refuses a path that leaves it, plain, percent-encoded or with backslashes"; "answers 404 for a
missing file and for a directory such as app://hyperion/assets/"; "refuses another host, and a
method but GET and HEAD"; "types JavaScript, WebAssembly, CSS, fonts and the parts'
binaries"; "sends no Content-Security-Policy"; "registers the brainstorm's privileges and the code
cache"; "gives a dev server's page to an unpackaged client, and the scheme's to every other".
`ipcSender.test.ts`: "takes the scheme's page, its query aside, as the window's own".
`navigation.test.ts`: "allows a reload of the scheme's page and refuses another of its files".

Acceptance:

- `pnpm --filter hyperion exec vitest run src/main/appScheme.test.ts`
- `pnpm --filter hyperion exec vitest run src/main/ipcSender.test.ts src/main/navigation.test.ts`
- `just ci`
- In a pod, on SwiftShader: `just views-check --smoke --software` (WebGPU),
  `just views-check --terrain --smoke --software` (the height workers' WebAssembly),
  `just views-check --atmosphere --smoke --software` (the optics worker's fetched parts) and
  `just descent-spike --smoke --software` pass.
- By hand on the development machine, a built run linked to `just server`: DevTools reads
  `location.origin` as `app://hyperion` and `isSecureContext` as `true`, the root's
  `data-surface-module` gives the module's match line, and `VIEW` draws, with no console error.

_Built 2026-12-08._

### W01.T3 Profiles and the single-instance lock

**Built** (2026-12-08): see "Deviations in W01.T3, as built" under
[Risks](#risks-and-open-points).

Size M. Design notes 4 and 5. `src/main/profile.ts`. `cli.ts` takes `--profile <NAME>` and refuses
it beside a check launch. `main()` resolves the profile from `app.getPath("userData")` and
`app.commandLine.hasSwitch("user-data-dir")`, refuses a clash with exit 2, creates the directory
and sets `userData` before `ready`, then takes the lock on an ordinary launch, quitting where it is
held and raising its window at `second-instance`. Today's window takes Design note 8's title,
`profileTitle` and its `page-title-updated` guard, so that the check by hand can read the profile
there. `docs/development/running.md`'s client table gains `--profile`.

Tests: `src/main/profile.test.ts`: "keeps Electron's directory for the default profile"; "puts a
named profile in profiles/<name>/"; "takes --user-data-dir as the default profile's directory, and
refuses --profile beside it"; "refuses a name that is not lower-case letters, digits and hyphens,
or that names a Windows device"; "names a profile other than default in the title". `cli.test.ts`:
"takes --profile on an ordinary launch"; "refuses --profile beside a check launch".

Acceptance:

- `pnpm --filter hyperion exec vitest run src/main/profile.test.ts src/main/cli.test.ts`
- `just ci`
- By hand in built runs, on the owner's Mac (the owner's) and the development machine: a second
  launch of a running profile raises the first and exits 0; `--profile bridge` runs beside the
  default, titled with `bridge`, its Chromium stores in `profiles/bridge/`; on the development
  machine `just views-check --smoke` runs beside a client.

### W01.T4 The surface switch, `MainWindow` and the console's own window

#### W01.T4.a The switch and the renderer's root

**Built** (2026-12-08): see "W01.T4.a, as built" under [Risks](#risks-and-open-points).

Size M. Design notes 13 and 14. The preload's `surface` (`surfaceLaunch.ts`, `api.ts`,
`index.ts`), with `src/main/index.ts`'s `createWindow` passing `surfaceSwitch("dev-console")`, so
nothing changes yet; `components/HeaderStrip.tsx` out of `ConsoleFrame.tsx`;
`mainWindow/MainWindow.tsx` and its grid in `styles.css`; `surfaceRoot.ts`, which `main.tsx` roots
by; `test/stubHyperionApi.ts`.

Tests: `src/preload/surfaceLaunch.test.ts`: "reads main only from its switch, and the development
console otherwise". `src/renderer/src/surfaceRoot.test.ts`: "puts a perf run, then a spike, before
either surface"; "roots main at MainWindow and anything else at App".
`src/renderer/src/mainWindow/MainWindow.test.tsx`: "titles the header strip DEFAULT beside the
link's status"; "links to the launch's server"; "states the graphics safe mode in the header
strip"; "has no navigation bar and an empty work area". `ConsoleFrame.test.tsx` passes unchanged.

Acceptance:

- `pnpm --filter hyperion exec vitest run src/preload/surfaceLaunch.test.ts`
- `pnpm --filter hyperion exec vitest run src/renderer/src/surfaceRoot.test.ts`
- `pnpm --filter hyperion exec vitest run src/renderer/src/mainWindow/MainWindow.test.tsx`
- `pnpm --filter hyperion exec vitest run src/renderer/src/components/ConsoleFrame.test.tsx`
- `just ci`

#### W01.T4.b Two windows, and quitting

**Built** (2026-12-09): see "Deviations in W01.T4.b, as built" under
[Risks](#risks-and-open-points).

Size M. Design notes 9 and 10. `src/main/mainWindow.ts` (`mainWindowOptions`, today's window with
`surfaceSwitch("main")` until T6, and `openMainWindow`) and `src/main/devConsole.ts`. An ordinary
launch opens the main window, and with `--dev-console` the console beside it; `cli.ts` takes
`--dev-console` and refuses it beside a check launch; `second-instance` raises the main window.
`createWindow`'s window-open handler and `will-navigate` guard (`index.ts` lines 262–280) move
into `guardWindow`, which both the main window and the console take. `docs/development/running.md`:
the client table gains `--dev-console`, and "Seeing a generated system in `VIEW`" runs
`just client --dev-console`.

Tests: `src/main/mainWindow.test.ts`: "keeps the sandbox, context isolation and no Node
integration"; "hands the preload the main surface and the launch's switches".
`src/main/navigation.test.ts`: "denies window.open, handing https links to the browser, and blocks
navigation off the page". `src/main/devConsole.test.ts`: "offers the console on a development
build, and opens it at launch only with --dev-console"; "offers it on a packaged build only with
--dev-console"; "opens one console, and focuses it when asked again"; "opens a new one once the
first has closed"; "titles the console HYPERION DEVELOPMENT CONSOLE, with its profile".
`cli.test.ts`: "takes --dev-console on an ordinary launch"; "refuses it beside a check launch".

Acceptance:

- `pnpm --filter hyperion exec vitest run src/main/mainWindow.test.ts src/main/devConsole.test.ts`
- `pnpm --filter hyperion exec vitest run src/main/navigation.test.ts src/main/cli.test.ts`
- `just ci`
- In a pod, `just views-check --smoke --software` passes, opening the console alone.
- By hand on the owner's Mac (the owner's) and the development machine: `just client` opens the
  main window alone, its header strip over an empty work area; `just client --dev-console` adds the
  console, `LINK` to `PLANET VIEWER` on F1 to F5; closing the console leaves the main window;
  closing the main window quits, on macOS too, leaving no process.

### W01.T5 The application menu's skeleton

**Built** (2026-12-09): see "Deviations in W01.T5, as built" under
[Risks](#risks-and-open-points).

Size M. Design notes 11 and 12. `src/main/menu/template.ts`, `electronMenu.ts` and `links.ts`.
`main()` sets the menu at `ready` on an ordinary launch, rebuilds it as the state changes, and
dispatches its actions (the console's `show()`, the links); it sets the about panel's options. The
main window shows its menu bar.

Tests: `src/main/menu/template.test.ts`: "puts the HYPERION menu first on macOS alone, in the
brainstorm's order"; "holds Settings… disabled, in File beside Exit on Windows and Linux"; "gives
Edit its seven roles"; "offers Developer's three items on a development build, the console alone
with --dev-console on a packaged one, and nothing otherwise"; "labels the full-screen item by the
focused window's state"; "puts About in Help on Windows and Linux"; "links Help's items to https
pages that pass the external-link check". `electronMenu.test.ts`: "dispatches an action item's
action when clicked"; "keeps roles, labels, accelerators and enabled as given".
`mainWindow.test.ts`: "shows the main window's menu bar".

Acceptance:

- `pnpm --filter hyperion exec vitest run src/main/menu/template.test.ts`
- `pnpm --filter hyperion exec vitest run src/main/menu/electronMenu.test.ts`
- `just ci`
- By hand on the owner's Mac (the owner's): the four menus, the first titled `Electron` on an
  unpackaged run, after its app bundle; ⌘C and ⌘V in the PLANET VIEWER's paste field; one
  full-screen item; Help's links opening in the browser; Quit. On the development machine the same
  with Ctrl, the main window's menu bar shown and Alt revealing the console's.

_Built 2026-12-09._

### W01.T6 The main window's frame and its bounds

**Built** (2026-12-09): see "Deviations in W01.T6, as built" under
[Risks](#risks-and-open-points).

Size M. Design notes 6–8. `src/main/profileStore.ts` and `src/main/windowBounds.ts`. The main
window is made at the restored bounds, its minimum set, maximized or full screen as recorded, its
title kept, and records its bounds through `updateLayout({ mainWindow })`; `main()` opens the store
at `ready` and flushes it at `will-quit`.

Tests: `src/main/windowBounds.test.ts`: "keeps a box on its display while that display is
connected"; "moves a box whose display is gone onto the one it overlaps most"; "centres a box that
overlaps no display in the primary's work area"; "caps the size at the work area and moves the box
the least distance inside"; "adds the frame and the menu bar to the floor"; "reads a malformed
record as none". `profileStore.test.ts`: "reads a missing file as none"; "reads an unparsable file
or another version as the defaults, logs it and keeps it until a write"; "keeps the dock's part
when the bounds are written" (a stand-in member beside `mainWindow`, as W02's will be); "writes the
whole file once a debounce, through a temporary file renamed over the old"; "flushes a pending
write at quit".
`mainWindow.test.ts`: "makes the window hidden, on the console background, at its restored box".

Acceptance:

- `pnpm --filter hyperion exec vitest run src/main/windowBounds.test.ts`
- `pnpm --filter hyperion exec vitest run src/main/profileStore.test.ts src/main/mainWindow.test.ts`
- `just ci`
- By hand on the development machine, the window floating under i3: moved, resized and closed, a
  relaunch puts it back; closed maximized, it comes back maximized; no white frame shows at launch;
  it stops shrinking at a 1280 × 720 content area; a hand-broken `layout.json` gives 1600 × 900,
  centred, and one log line. On the owner's Mac (the owner's) the same, and full screen comes back.

## Verification

- Every task passes `just ci`, with the unit tests its entry names. The scheme is shown in built
  runs by the three views-check smokes and the spike's smoke on SwiftShader in a pod, and by T2's
  run on the development machine's GPU.
- By hand, recorded in Risks as built: T3 to T6's checks, on the owner's Mac and the development
  machine (Arch Linux, Xorg with i3) of the rendering roadmap's "Target hardware". A built run is
  `pnpm --filter hyperion build`, then `apps/hyperion/node_modules/.bin/electron` on
  `apps/hyperion/out/main/index.js` with the client's options, as the check scripts launch it.
- Not checked: Windows, which no machine runs, so its per-profile lock rests on Electron's
  documented scoping and its bounds across displays of different scale factors go unchecked; and
  restoring onto a second display, until a machine with two is to hand (the owner's, as for
  R07.T21's on-screen run).

## Generator version

None: the plan is client-only and moves no generated output.

## Risks and open points

- **T1 lands with the W plans or first.** Until it lands, the two repository tests T1 names fail on
  this set when the skills' suites run; `just ci` runs neither, so it doesn't fail on the plans.
- **`corsEnabled`.** The built page's scripts and stylesheets carry `crossorigin`; only T2's runs
  show whether Chromium takes them as same-origin under a custom scheme (Design note 1).
- **A worker under the page's policy.** Should a worker loaded from the scheme take its creator's
  policy, its WebAssembly is refused (`csp-refused`). The fallback, a policy header on the worker
  scripts alone allowing `'wasm-unsafe-eval'`, loosens the policy and needs the owner's ask.
- **Workers fetched by the browser process.** Electron issue 43556 (since Electron 32, under
  `PlzDedicatedWorker`): workers loaded from `file:` beside a `protocol.handle` override failed;
  closed unfixed, its workaround `--disable-features=PlzDedicatedWorker`. Here workers load from
  the scheme itself, as VS Code's load from `vscode-file:`; that switch is the fallback.
- **A crash at quit.** Electron issue 55988, reported on 45.3.4 (the lockfile has 45.1.0) and
  closed without a fix: quitting while a `protocol.handle` response streams can use freed memory.
  The by-hand quits of T4.b and T6 watch for a crash report; the store flushes at `will-quit`,
  before that teardown.
- **The origin's side effects.** The first built run after T2 may compile its shaders cold, if
  Chromium keys its GPU caches by origin, and Chromium, which attributes no script to a long
  animation frame of `file:`'s opaque origin (`longTasks.ts`), may name them under
  `app://hyperion` in the inspection run's records.
- **`electron-vite dev --watch`** restarts the main process, which could race the lock.
  `just client` does not watch; if a watch mode is wanted, a dev-server run skips the lock.
- **Brainstorm correction: the check launches' page.** "The check launches don't change" holds for
  their harnesses, windows and menu, but their page moves from `file:` to `app://hyperion/` with
  every built run (Design note 3), which is how the scheme is checked.
- **Brainstorm correction: Developer ▸ beside `--dev-console`.** The menu table offers Developer ▸
  in development builds alone, while "Where today's displays go" offers the console in any build
  with `--dev-console`; W01 shows Developer ▸ there, with the console alone (Design note 10).
- **Deviations in W01.T1, as built.** `plan_split.py` needed no change (`plan_task.plan_prefix`).
  `test_plan_split.py` stays red, as before T1, on R09–R11's hand-made record files, not on the W
  plans: that half of Acceptance is unmet. A commit of its own formats the W plans for Prettier.
- **W01.T4.a, as built (2026-12-08).** Built as written. `surfaceRoot(api)` takes
  `Pick<HyperionApi, "perf" | "spike" | "surface">` and returns a `SurfaceRoot` label (`perf`,
  `spike`, `main-window`, `app`) that `main.tsx` turns into its element; a later main-surface step
  there branches on `root.kind === "main-window"`. The mode banner stays markup inside
  `HeaderStrip` (`<output aria-label="Mode">`), so W03's status line (its Design note 17) extracts
  it into a component first. `stubHyperionApi` sets `surface: "dev-console"`, with no parameter.
- **Deviations in W01.T3, as built (2026-12-08).**
  - `profileLaunch.ts`, beside the pure `profile.ts`, holds the Electron steps on narrow interfaces
    tested on fakes: `applyProfile(app, requested, io)`, `takeProfileLock(app, profile, io)`,
    `holdTitle(window, title)` and `raiseWindow(window)`. T4.b's `mainWindow.ts` and `devConsole.ts`
    take `holdTitle`; `HYPERION` is `index.ts`'s `WINDOW_TITLE` until then.
  - `resolveProfile` returns `{ kind: "profile", name, userData }` or `{ kind: "refused", reason }`,
    and `ClientArgs.profile?: string` is absent unless given. A bad name is commander's usage error
    (exit 1, `cli.ts`'s `parseProfile`); only the `--user-data-dir` clash exits 2. The profile is
    resolved before `prepareGraphics`, so a clash is refused before any relaunch.
  - `cli.ts`'s `CHECK_LAUNCHES` (the three check flags) refuses `--profile`, and
    `isOrdinaryLaunch(args)` gates the profile and the lock in `main()`; T4.b's `--dev-console`
    refusal can take both.
  - `second-instance` raises the ordinary launch's window by reference, or opens one where it has
    closed (macOS, as `activate` does); T4.b points it at the main window.
  - A built run launched on `out/main/index.js` has no `package.json` beside its script, so its
    `userData` is `<appData>/Electron`, where `just client`'s is `<appData>/hyperion`; T6's check
    by hand finds `layout.json` there.
  - Checks by hand: in a pod, headless, a second launch of a running profile exited 0,
    `--profile bridge` ran beside the default with its Chromium stores in `profiles/bridge/`, and
    `just views-check --smoke --software` passed beside a client, and a validation pod saw the
    raise and the title guard headless. Still to run: the raise and the title on screen, the
    owner's Mac, and the development machine (`just views-check --smoke` on its GPU beside a
    client).
- **Deviations in W01.T4.b, as built (2026-12-09).**
  - `createWindow` stays in `index.ts` as the console's and the check launches' window (Design
    note 10). It shares `mainWindow.ts`'s `windowPreferences(launch, surface, extra)` on a
    `WindowLaunch` with `mainWindowOptions(launch)`; W02.T1's development-build switch joins both
    there. `WindowLaunch.preloadPath` is `index.ts`'s `PRELOAD_PATH`.
  - `openMainWindow({ options, create, load, profile, openExternal, quit })` returns `create`'s
    window (`BrowserWindow` in `main()`), typed by the narrow `MainBrowserWindow`. W03.T1's handler
    and zoom, and T6's maximize and full screen in place of its `show()`, widen that type.
  - The page loads in `index.ts`'s `loadPage(window)`, which both windows take: T2's
    `pageUrl("index")` replaces its body. `devConsoleOffer` returns `{ offered, openAtLaunch }`;
    T5's `devConsoleOffered` is `offered`, and until T5 `--dev-console` alone opens the console.
    `DevConsole.window` is `null` once its window has closed. `HYPERION` is `MAIN_WINDOW_TITLE`.
  - In a pod: `just views-check --smoke --software` passed, the console alone. A headless built
    run showed one window (`DEFAULT`, no navigation bar, an empty `<main>`), with `--dev-console`
    the console beside it (F1 to F5). Closing the console left the main window, and closing the
    main window exited 0. Still to run: the checks by hand on screen, the owner's Mac and the
    development machine, with the crash-at-quit watch.
  - The validation's fix: `window-all-closed` quits except on a perf run (`cli.ts`'s
    `quitsWithLastWindow`), whose runner ends the app once its record is written; a quit there cut
    a window closed early to exit 0 with no record. The listener stands on every launch, since
    Electron's default quits at the last window.
- **W01.T2 as built: one `PAGES` row per entry.** `appScheme.ts` maps each `PageEntry` to its
  built file and its dev-server path (`index`: `index.html` and `""`, the server's root as
  before); W03's `"popout"` adds `{ file: "popout.html", devServerPath: "/popout.html" }`.
- **W01.T2 as built: pages are matched in main by URL.** Node's URL parser knows no standard
  `app:`, so `new URL("app://hyperion/…").origin` is `"null"` in main: main matches pages with
  `pageOf` or the whole URL, as `isOwnPage` does, never by `.origin` (W03's allow-list included).
- **W01.T2's pod runs (2026-12-08, SwiftShader).** `views-check --smoke`, `--atmosphere --smoke`
  and `descent-spike --smoke` pass with no `corsEnabled` and no `PlzDedicatedWorker` switch, which
  settles those two points and the worker's policy. `--terrain --smoke` fails in a pod at the base
  as on T2 (too slow there); the height workers bake under the scheme. T2's check by hand on the
  development machine is not yet run.
- **Deviations in W01.T6, as built (2026-12-09).**
  - `mainWindowOptions(launch, box)` takes the box it opens at, `windowBounds.ts`'s
    `openingBox(saved, displays, primaryId)`: the record clamped, else 1600 × 900 centred on the
    primary. `minWidth` and `minHeight` are gone: `revealMainWindow(window, saved)` sets the floor
    at `ready-to-show`, from `getSize()` less `getContentSize()` at `DEFAULT_ROOT_FONT_PX` (16),
    which W03's scale sets again. `CONSOLE_FLOOR_REM` is a `RemSize` (`widthRem`, `heightRem`).
  - `openMainWindow` takes `bounds: MainWindowBounds` (`saved`, `displayIdOf(box)`,
    `record(bounds)`), and `recordWindowBounds` takes the record at `resize`, `move`, `maximize`,
    `unmaximize`, `enter-full-screen`, `leave-full-screen` and `close`. `MainBrowserWindow` gains
    the methods they call.
  - `ProfileStore<L extends LayoutBase = LayoutFile>` is generic over its layout, so that a test
    gives it a stand-in dock member: `createProfileStore(dir, io, log, { defaults, parse })` makes
    it and `openProfileStore` calls it with `DEFAULT_LAYOUT_FILE` and `parseLayoutFile`, to which
    W02 adds its members. `parseLayoutFile` returns `{ kind: "layout", layout, notes }` or
    `{ kind: "refused", reason }`; a malformed `mainWindow` reads as `null`, with a note, and the
    store keeps the members the parser doesn't know (W01.T6's validation fixes, below).
  - The store writes synchronously through `ProfileStoreIo` (`readText`, `writeText`, `rename`,
    `remove`; `NODE_PROFILE_STORE_IO`); W06's `writeNow` and `keepAside` join `ProfileStore`
    itself, as W06's Provides has them. The temporary file is `<file>.tmp`, the debounce
    `WRITE_DEBOUNCE_MS`, and `main()` logs with `console.warn`.
  - `displayId` is any whole number: Linux's EDID-built IDs can pass 2^53 and are the same double
    each launch. T5 shows the menu bar (`autoHideMenuBar: false`).
  - In a pod, headless on a 1920 × 1080 Ozone screen (`--ozone-override-screen-size`): no record
    opens 1600 × 900 centred with a 1280 × 720 minimum; moved, resized and closed, `layout.json`
    has the box and a relaunch puts it back; closed maximized, it comes back maximized; a
    hand-broken file gives 1600 × 900 centred and one log line, and stays until the close rewrites
    it; on a 1280 × 800 screen the record is capped to it. Still to run: the floor and full screen
    under a window manager, i3 on the development machine and the owner's Mac.
- **Deviations in W01.T5, as built (2026-12-09).**
  - `MenuEntry` is `kind`-tagged: `submenu` (`label`, `role?: "help"`, `entries`), `role` (`role`
    of `template.ts`'s closed `MenuRole` union, which a new role joins; `label?`), `action`
    (`label`, `action`, `accelerator?`, `enabled` required) and `separator`. W02's checkbox and
    radio items are new kinds in `electronMenu.ts`'s `electronItem` switch, which returns
    `ElectronMenuItem` (Electron's options with a click taking nothing). `APP_NAME` is exported.
  - The dispatch is `electronMenu.ts`'s `menuDispatch(handlers, links = HELP_LINKS)`; W02's
    `command` and W03's `close-dev-console` join its switch. `open-settings` does nothing.
  - `electronMenu.ts`'s `installApplicationMenu(host)` draws the menu at once and again on focus,
    blur and any window's full-screen change, skipping a state equal to the last drawn
    (`sameMenuState`, which a new `MenuState` member joins), and returns `{ redraw() }`, which
    always draws, for W02's rebuild after a command. `index.ts`'s `setApplicationMenu` hands it
    Electron and sets the about panel (the name and `__APP_VERSION__`).
  - Help's pages hang off `links.ts`'s `REPOSITORY_URL`, `https://github.com/HarrisonTotty/hyperion`
    (the repository's own remote, confirmed by main 2026-12-09), the guide's page under
    `blob/HEAD/`.
  - In a pod, headless: a built run's menu on Linux is File, Edit, View and Help as the template
    gives it, the main window's bar shown and the console's hidden, and Development Console opens
    one console and raises it after. Still to run: the checks by hand on the owner's Mac and the
    development machine, which also show whether the Linux menu bar flickers at focus changes and
    whether macOS's about panel names Electron's version beside `__APP_VERSION__`.
- **Deviations in W01.T6, the validation's fixes (2026-12-09).**
  - `LayoutFileRead`'s `layout` variant carries `notes`, one line each for what the parser took as
    none or dropped, which the store logs as `profile store: layout.json: <note>`: W01's malformed
    `mainWindow` record, and W02.T8.a's refused dock part and dropped panels (W02's Design note 11).
  - The store keeps the members its parser doesn't know, a newer build's, as read, and writes them
    back after the known ones, a known member always winning, so an older build on a profile keeps
    W02's to W06's members at version 1. A member is known when it is a key of the parser's layout:
    W02's parser keeps each of its members there, `null` where it refuses one, as `mainWindow` is,
    or the file's value is kept and written back (`LayoutSchema`'s remarks).
  - `NODE_PROFILE_STORE_IO.writeText` opens, writes, syncs and closes, as `stills.ts`' writer
    does, and a failed write or rename removes the temporary file (`ProfileStoreIo.remove`), a
    failed removal passed over. A value JSON can't hold (`undefined`, a function, a symbol) is
    refused by `write` with a log line, and the file keeps its value.
- **W01.T6, the stack validation's fix (2026-12-09).** `ProfileStore.write` refuses a value that
  `JSON.stringify` can't hold, a BigInt and a cycle among them, and keeps JSON's copy of the rest,
  so `read` answers what the file holds: a function or `undefined` member is gone, a `Date` a
  string. W03's settings writer meets it first.
