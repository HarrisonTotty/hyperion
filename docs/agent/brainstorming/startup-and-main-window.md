# Startup and the Main Window

Brainstorm for what HYPERION opens into: a main window with a standard application menu and a
docking work area of instrument panels, in place of today's development console. This is a design
exploration, not a plan. Recommendations are marked **Lean**. The owner's rulings, and the ones
the owner delegated, are collected under [Decisions](#decisions); none is left open.

It anchors on [the panel system](../../frontend/panel-system.md), which is the current design of
the panels and of stations as layout presets. Where this document meets the UX guide's "Layout"
section, which predates the panel system, it says what the guide needs to change; see
[The guide's revisions](#the-guides-revisions).

## Goal and scope

A launch opens the main window. It has a standard application menu (File, Edit, View, Help), the
guide's header strip, and a [Dockview](https://dockview.dev) container that hosts the instrument
panels. The work here is the system the panels live in, not the panels. Three requirements come
from the owner:

1. A panel can be dragged out of the main window and onto another monitor or workspace.
2. Every panel has an entry under **View > Instrument Panels** that shows or hides it.
3. **View > Lock View** stops the panels being manipulated: resized, moved, hidden and so on.

In scope:

- The ordinary launch's startup, in the main process and the renderer.
- The main window, its frame and its application menu, and the split of work between the menu
  (main process) and the dock (renderer).
- The dock: Dockview, the panel registry and the contract every panel is written against.
- Popout windows, dragging out to other monitors, and GPU-drawn panels in them.
- Showing and hiding panels, and locking the layout.
- Saving and restoring layouts, and layout presets as the hook for stations.
- Where today's development displays go, and the test panels that prove the system.

Out of scope, each with a hook here:

- The real panels in the panel system. The registry and the contract are what they plug into.
- The session flow from launch to play (connecting, hosting, choosing a ship). That gets its own
  outline. The main window only needs a state for "no session yet", which the panels' data states
  already give.
- The settings dialog. The menu holds its entry.
- Shared-instrument control and the Main Viewer's push, which are server-side and come with
  their panels.
- Keeping one crew's layouts in step across clients.

## What exists today

- **The main process** (`apps/hyperion/src/main/index.ts`): `createWindow` makes one 1600×900
  window with `autoHideMenuBar`. It never sets an application menu, so Electron's default one
  stands. It denies every `window.open`, blocks navigation away from the page, and loads the page
  from the dev server, or with `loadFile` in a built run. The check launches (`--views-check`,
  `--descent-spike`, `--perf-run`) open the same page with their own flags.
- **The renderer** (`renderer/src/main.tsx`) picks `PerfApp`, `SpikeApp` or `App`. `App` is the
  development console: `ConsoleFrame`'s header strip and its navigation bar of five displays
  (`LINK`, `GALAXY`, `SYSTEM`, `VIEW`, `PLANET VIEWER`) on F1 to F5, each kept alive under
  `<Activity>`. It holds the one server connection (its socket on a worker), the universe and
  scene providers, the graphics status and the check harness's runner.
- **The rendering design already chose how instruments reach other monitors.** In
  [the rendering brainstorm](rendering-and-planets.md#several-views-in-one-client), one
  `GPUDevice` in the opener draws canvases in same-origin child windows, which Electron keeps in
  the opener's process. R01.T13 proved this in a hidden window. R07.T21 added the rule for
  releasing a closing child's view (`holdChildView` in `renderer/src/smoke/childWindow.ts`) and a
  harness for a second display (`just child-window-check`). That on-screen check has not been run
  yet, because no second display was to hand. Dockview's popouts are this same design: a
  same-origin window, with the opener's React tree portalled into it.
- **Today's display code assumes one document.** About 40 renderer files reach `document`
  directly, 21 schedule work from the global `requestAnimationFrame`, and 5 read
  `window.devicePixelRatio`. `watchStrokeProperties` sets the stroke widths on the main
  document only. That is fine in the development console, but not for a panel that may be moved
  into a popout.

## What to take from the references

| Reference                         | Take                                                                                                                                                                                                                                       | Leave                                                                                                     |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------- |
| Dockview 8.11                     | Grids of tabbed groups, drag and drop that works across windows, popout windows that hold their own nested layouts, one `toJSON`/`fromJSON` that reopens the popouts, and `locked` and `disableDnd`, which can both be toggled at runtime. | Floating groups over the grid ([Decisions](#decisions)). Its default look: the guide's tokens replace it. |
| VS Code's floating editor windows | Dragging a tab past the window's edge opens it in a new window there, and the layout of every window is restored at the next start.                                                                                                        | One window per editor: HYPERION's popouts hold whole layouts, as Dockview's do.                           |
| Flight simulators' pop-out panels | Instruments moved onto other monitors and kept there between sessions, with one cockpit driving them all.                                                                                                                                  | Pop-outs that need a key chord to open: here dragging is the main way, and the menu the accessible one.   |
| Artemis                           | Nothing for the layout itself. Its fixed stations become presets here.                                                                                                                                                                     | Screens fixed per station.                                                                                |

## The startup sequence

An ordinary launch, with no check flags:

1. The main process parses its arguments, prepares the graphics switches, points `userData` at
   the launch's profile (see [Profiles](#profiles)) and registers the page's scheme (see
   [The `file:` problem](#the-file-problem)), all before `ready`, as it does today for the
   switches.
2. At `ready` it denies permissions as it does now, sets the application menu, and reads the
   saved window bounds and layout (see [Layouts](#layouts-saving-restoring-and-presets)).
3. It creates the main window at the saved bounds, clamped onto a connected display, hidden, on
   the console background (`#05080d`). It shows the window at `ready-to-show`, so it never
   flashes white.
4. The renderer connects to the server as it does now. It restores the layout, which reopens
   any saved popouts, and renders the dock.

The check launches don't change: they open the development console, as today's launches do (see
[Where today's displays go](#where-todays-displays-go)).

**Lean:** one page and one bundle for both surfaces. The preload passes a `surface` switch (`main`
or `dev-console`) as it passes the other launch switches, and `main.tsx` chooses the root from it,
as it already chooses between `PerfApp`, `SpikeApp` and `App`. The only new HTML entry is the
blank popout page.

Before a session there's no ship, so the panels show their no-link and no-data states (see the
guide's "Data states"). The header strip shows the link's status. The main window adds no splash
screen or loading screen of its own; the guide's "Never" list rules out "Loading…".

Closing the main window quits the app fully, on every platform, macOS included
([Decisions](#decisions)). Its popouts can't outlive it anyway, because they live in its
renderer, and a bridge client has nothing to show with the dock gone.

## The main window

The window's frame, top to bottom:

1. **The OS title bar**, and on Windows and Linux the menu bar. **Lean:** the main window shows
   its menu bar, where today's window hides it.
2. **The header strip**, unchanged from the guide. It holds the ship's name and the station
   title, which becomes the active preset's name, `CUSTOM` once the layout has changed. It also
   holds the always-visible status area (labelled ship time, link state and alert counts) and the
   mode banners.
3. **The work area**, which is the dock.

There is no navigation bar: the panels and presets take the place of the station's fixed
displays. The window's minimum size is the guide's console floor, 80 × 45 rem.

### The application menu

Built in the main process, rebuilt whenever the state the renderer reports changes:

| Menu             | Items                                                                                                                                                                                                                                            |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| HYPERION (macOS) | About HYPERION; Settings… (⌘,); Services; Hide HYPERION, Hide Others, Show All; Quit HYPERION. macOS expects this menu, so it stands beside the four the owner named.                                                                            |
| File             | Import Layout…; Export Layout…; Close Window (⌘W / Ctrl+W), which closes a focused popout and is disabled on the main window; Settings… and Exit on Windows and Linux. The session flow adds its own items here later.                           |
| Edit             | Undo, Redo, Cut, Copy, Paste, Delete and Select All, as Electron's roles. Text fields depend on them: on macOS, ⌘C and ⌘V do nothing in an input without an Edit menu.                                                                           |
| View             | Instrument Panels ▸, Station Layouts ▸, Lock View, then Actual Size, Zoom In and Zoom Out (the guide's interface scale, 80% to 150%; HYPERION's own items, not Electron's zoom roles), Enter Full Screen, and Developer ▸ in development builds. |
| Help             | HYPERION Help; Keyboard Shortcuts; Report an Issue (each `https:` link goes through `shell.openExternal`'s existing check); About HYPERION on Windows and Linux.                                                                                 |

- **View > Instrument Panels** has one submenu per category of the panel system (Photorealistic /
  Rendered, Navigation, Scientific, Flight Instruments, Communications & Diplomacy, Tactical &
  Military, Engineering, Operations & Logistics, Miscellaneous, Debug). Each panel is a checkbox,
  checked while it is shown. A category with no panels built yet is left out. Debug panels appear
  only in development builds.
- **View > Station Layouts** lists the presets as radio items, then Save Layout As…, Delete
  Layout…, Reset to Default and Restore Previous Layout (see
  [Layouts](#layouts-saving-restoring-and-presets)).
- **View > Developer** has Development Console, Reload and Toggle Developer Tools.
- **Lean:** no Window menu. Instrument Panels already finds a panel wherever it is: choosing a
  panel that is already shown focuses its window and its tab (see
  [Showing and hiding panels](#showing-and-hiding-panels)).
- On Windows and Linux, Electron puts the application menu on every window. **Lean:** popouts
  keep it with the bar hidden (`autoHideMenuBar`, so Alt reveals it), which keeps the
  accelerators working in every window. On macOS the menu is global anyway.
- **The interface scale** is the root font size of every HYPERION document, 16 px at 100%, in steps
  of 80, 90, 100, 110, 125 and 150% ([Decisions](#decisions)). Actual Size, Zoom In and Zoom Out
  are HYPERION's own items, not Electron's zoom roles: each sends the renderer a command, and the
  renderer sets the size in the main window and in each popout. Chromium's own zoom is held at
  100% in the main window and every popout (main sets the zoom mode `disabled` on each). So the
  device-pixel ratio stays the display's, as the guide's stroke widths, the GPU views and the
  checks' Retina stand-in (`zoomFactor`, in the check launches' hidden windows) all take it. A CSS
  pixel also stays the OS's own unit, so popout boxes and the tear-out need no zoom factor. The
  scale is one setting of the client, saved in its profile and not in layouts. The dock's theme
  gives its sizes in `rem`, so the tabs scale with the panels. No scale per window is built: a
  display of another density already has its own ratio, and a room-sized screen sizes its text for
  the room.

### Who owns what

The renderer owns the layout, since Dockview lives in the main window's renderer and its popouts
are that renderer's child windows. The main process owns the menu and the OS windows. Following
the Electron rules (`.claude/rules/typescript-dev.md`), the preload exposes two narrow
functions, one per operation:

- `reportDock(state)`, which the renderer calls on each of Dockview's layout changes. It sends
  every panel's ID, whether it is shown, and whether it can be shown at all (registered, and
  allowed in this build), plus the lock, the presets and the active preset. Main validates it as
  `unknown`, checks `event.senderFrame` is the main window's top frame, and rebuilds the menu.
- `onMenuCommand(listener)`, which hands the renderer a closed set of commands: toggle a panel,
  open a further copy of one, set the lock, set the interface scale, apply, save or delete a
  preset, reset, restore the previous layout, import or export a layout, and close a popout.

The menu holds no layout state of its own. It is drawn from the last report, so the two can't
disagree for longer than one round trip.

## The dock

Dockview 8.11, through its React package (`dockview-react`, MIT, React 19 among its peers), on
these options:

- `theme` built from the guide's tokens: `--surface-0`, `--line` borders 1px wide, corners of
  2px or less, B612 for titles and tabs, and no status colour on the drop overlays.
- `groupIdGenerator: () => crypto.randomUUID()`. Groups move between windows, and Dockview's
  own counter is unique only within one instance.
- `keyboardNavigation: true`, for the guide's keyboard rules: Ctrl+] and Ctrl+[ switch tabs, F6
  moves between groups, and Ctrl+M docks a panel without the mouse.
- `getTabContextMenuItems` returning Pop Out, Dock Back and Hide, and nothing while locked.
- `disableFloatingGroups: true`: no group floats over the grid ([Decisions](#decisions)).
- Panels that draw with the GPU use `renderer: "always"`, which keeps their canvas mounted in a
  background tab. They stop drawing while hidden instead of losing their context.

### The panel registry

The registry is a constant list, as `lib/displays.ts` is for the displays today, and the View menu
is generated from it:

```ts
interface PanelDefinition {
  readonly id: PanelId; // stable: saved layouts name panels by it
  readonly title: string; // upper case, unique: the tab and the menu entry
  readonly category: PanelCategory; // the panel system's sections
  readonly minimum: { readonly widthRem: number; readonly heightRem: number };
  readonly draws: "dom" | "gpu"; // a GPU panel follows the extra rules below
  readonly build: "all" | "development";
  readonly copies: "one" | "several"; // copies a client may show at once
  readonly component: ComponentType<PanelProps>;
}
```

**Copies.** Most panels, and every important one, allow one copy per client at a time. Some may
allow several ([Decisions](#decisions)). Which ones is decided panel by panel as they are built,
and `"one"` is the default. The panel system already puts many choices inside the panels: one
External Camera switches between cameras, and a second Window runs on another client.

A panel that allows several copies gives each copy an instance ID. The first copy takes the panel's
own ID, so a saved layout stays valid if the panel's `copies` changes, and each further copy takes
`<panel id>:<n>`, with the lowest free `n` from 2. Layouts and the state stores are keyed by that
ID, and the tab title carries the number (`<TITLE> 2`). In its category's submenu the panel keeps
one checkbox, its first copy's, which shows and hides as a one-copy panel's does and keeps its place
when hidden. Each further copy that is shown has its own checkbox directly below it, and New
`<TITLE>` follows them. Hiding a further copy discards it and its state, so the menu never fills
with hidden copies. A submenu for each such panel was weighed and dropped: it would put a copy five
actions deep, one past the guide's limit, and make the panel's first entry unlike every other
panel's.

### The panel contract

A panel can be moved into another window at any time, so it is written against the host it's
given, never against the global `window` or `document`:

- `PanelProps.host` gives the panel's own window and document, its device-pixel ratio and its rem,
  each with a watch on it, a frame scheduler driven by its own window's `requestAnimationFrame`,
  whether it is visible (shown, and the active tab of its group), whether the layout is locked, and
  its size. A change of interface scale fires no `resize`, so the rem's watch is how a panel hears
  of it.
- Listeners go on the panel's own document, and portals and overlays go into it. Focus, key
  handling and pointer capture follow it as well. Dockview's popout notes say the same of its own
  overlays.
- The interface scale's root font size, the stroke-width properties (`watchStrokeProperties`) and
  the canvas warm-up are set or run once in every window's document, not just the opener's.
  Dockview copies the opener's stylesheets into a popout, but not the inline style of its root.
- A panel's state lives outside its component, in a store keyed by its ID, so a panel that is
  hidden, moved or re-docked comes back as it was. State shared by the crew, such as an
  instrument's pointing, lives on the server.
- A lint rule, or a test that walks the panel modules, keeps globals out of panel code, so the
  contract doesn't rest on review alone.

## Panels on other monitors

### Popout windows

A Dockview popout is a `window.open` of a blank same-origin page, named `<dock id>-<group id>`, at a
given position and size. Dockview copies the opener's stylesheets into it and portals the panels
into its body. The popout runs none of its own script: everything in it runs in the opener's
JavaScript context, so the server link, the stores and the one `GPUDevice` are shared as they are.

In the main process:

- The window-open handler allows exactly one thing: the popout page's URL with a name that has
  the dock's prefix. Everything else is denied as it is now, and web links still go to the
  browser. `overrideBrowserWindowOptions` gives the popout the console background, a minimum size
  from its panels, `backgroundThrottling: false`, and the same `sandbox`, `contextIsolation` and
  `nodeIntegration`.
- `did-create-window` hands main each popout's `BrowserWindow`. Main tracks them to lock them,
  close them and clamp their bounds, and puts the same `will-navigate` guard on each.
- Restored bounds that fall on a display that is no longer connected are moved onto the
  primary display's work area.
- In a desktop webview, Dockview's `window.close()` may not close the real window, so
  `onWillClosePopoutWindow` asks main to close it.
- `popout.html` is an empty page with the same Content Security Policy as `index.html` and no
  script.

Closing a popout window puts its panels back into the main window ([Decisions](#decisions)).
That is Dockview's default: it makes "a best attempt to place it back in its original location".
Hiding a panel is a separate act, from the menu or the tab's close button, so closing a window
never loses a panel.

### The `file:` problem

Dockview refuses a popout URL on the `file:` scheme (`getPopoutUrlError`: `file:` "has no origin
to check"), and the built client loads its page with `loadFile`. On the dev server the page and
the popout are both `http://localhost`, so popouts work in development and would fail in every
built run.

**Lean:** a built run serves the renderer from a privileged custom scheme, `app://hyperion/`.
That means `protocol.registerSchemesAsPrivileged` (standard, secure, `supportFetchAPI`, `stream`)
before `ready`, and `protocol.handle` serving the built files, confined to the renderer's output
directory, with the right MIME types. Electron's security checklist recommends a custom scheme
over `file:` anyway. Under the new scheme, the module workers, the WebAssembly in them and WebGPU
must all be checked to load and run as they do now.

### Dragging out

Dockview moves tabs and groups between its windows by HTML5 drag and drop, which works across
same-origin windows under `dndStrategy: "auto"`. The `"pointer"` strategy would lose that. What
it doesn't have is a tear-out: a tab dropped outside every window just goes back where it was.
HYPERION adds that:

1. A drag of a tab or a group header that ends with `dataTransfer.dropEffect === "none"` was
   dropped where nothing took it.
2. The renderer asks main for `screen.getCursorScreenPoint()` and whether that point is outside
   every HYPERION window. A drop cancelled inside a window (over the tab strip, say) does
   nothing.
3. If it is outside, the renderer calls `addPopoutGroup` with a box at the panel's current size,
   under the cursor, clamped to that display's work area. Dragging a tab is the panel alone;
   dragging a group's header is the whole group.
4. Pop Out in the tab's context menu and on the group's header, and Ctrl+M's docking, do the same
   without dragging. That is the path for the keyboard and for accessibility.

Risks to check by hand:

- The drag must carry only a private data type, so that no other application accepts the drop.
- On macOS a cancelled drag may slide back before `dragend` arrives, so the popout opens a
  moment after the drop.
- Electron's screen coordinates across monitors with different scale factors, on Windows.
- Wayland ignores positions that clients ask for. `just client` already forces X11 there.

### GPU panels in a popout

These rules carry the rendering brainstorm's design into the dock:

- **One device.** Every GPU panel, in any window, configures its canvas's context against the
  opener's one `GPUDevice`. Pipelines, tables and caches are built once.
- **Each window paces its own views.** A view in a popout is drawn from its own window's
  animation frames, which Chromium paces from that window's display. The opener's frames stop
  while the main window is minimized, and a popout on another monitor must keep drawing. Whether
  `backgroundThrottling: false` also keeps a minimized opener's frames running is to be checked;
  the design doesn't depend on it.
- **A move is a close followed by an open.** When Dockview moves a panel into another window, its
  canvas changes document. **Lean:** the view releases its context under R07.T21's rule and
  configures a new one on a canvas in the new document, rather than relying on a context
  surviving the move. Dockview 8.9 fixed a related bug: it releases a panel's render overlay when
  the panel moves between windows.
- **Per display.** Each view reads its own window's device-pixel ratio and refresh rate. Budgets
  stay per view, as the rendering brainstorm sets them.
- **First, run the check that is waiting.** R07.T21's on-screen run on a second display shows
  whether a child window is paced by its own display. It needs a machine with two displays, so
  it waits for the owner's hardware.

## Showing and hiding panels

- **Shown** means in the layout: in any window, in any group, even as a background tab.
  **Hidden** means not in the layout. A panel's checkbox under View > Instrument Panels shows
  which it is.
- **Hiding** a panel, from the menu, its tab's close button or the context menu, removes it from
  Dockview and records where it was: its group, its index in the tab strip, a neighbouring panel
  as a fallback reference, and its window.
- **Showing** a panel puts it back where it was: as a tab in its old group if that group still
  exists, else beside the neighbour it had, else on the right of the main grid. If it was in a
  popout that has since closed, **Lean:** it opens in a new popout at the old bounds when that
  display is connected, and in the main window otherwise.
- **Choosing a panel that is already shown** hides it, as a checkbox does. Focusing a panel (its
  window raised, its tab brought forward) is a separate command, for the keyboard shortcuts.
- A panel's own state survives being hidden (see
  [The panel contract](#the-panel-contract)).

## Lock View

Lock View is a checkbox. While it is set:

| Blocked                               | How                                                                                                                             |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Resizing groups                       | `locked: true`, which disables every splitter in the main grid and in each popout's nested grid                                 |
| Dragging tabs and groups, tearing out | `disableDnd: true`; the tear-out handler sees no drags                                                                          |
| Hiding panels                         | No close button on the tabs (a custom tab component); the Instrument Panels items are disabled                                  |
| Popping out, docking back, maximizing | An empty tab context menu and no header actions; keyboard docking (Ctrl+M) is turned off                                        |
| Changing the layout wholesale         | Station Layouts, Import Layout and Reset to Default are disabled                                                                |
| Moving, resizing or closing a popout  | Main calls `setMovable(false)`, `setResizable(false)` and `setClosable(false)` on every popout; File > Close Window is disabled |

Still allowed: everything inside a panel, switching tabs within a group ([Decisions](#decisions);
choosing which tab shows doesn't change the layout), focusing windows, and full screen. The main
window stays resizable, and its panels keep their proportions as it resizes.

The lock is saved with the layout, so a locked bridge stays locked after a restart. It is a local
preference of the client, not a permission, and no server can set it ([Decisions](#decisions)):
anyone at the client can unlock it from the menu. While it is set, a mark in the
header strip says so, alongside the menu's checkmark (a UX call; see
[The guide's revisions](#the-guides-revisions)).

Electron's `setMovable` and `setClosable` work on macOS and Windows only. On Linux a locked popout
can still be moved by the window manager, and closing it docks its panels back as usual.

## Layouts: saving, restoring and presets

- **What is saved:** Dockview's `toJSON()`, which includes each popout group and its window's
  box, plus HYPERION's own part: a schema version, the hidden panels' last places, the lock, the
  active preset and the main window's bounds (position, size, maximized, full screen, display).
- **Where:** main writes it to the app's `userData` directory. Writes are debounced on
  Dockview's `onDidLayoutChange` and flushed at quit. The renderer is sandboxed and has no file
  access, so it goes through the same preload pair.
- **Restoring:** main validates the file before the renderer gets it. Unknown panel IDs (a
  development panel in a built run, or a panel since removed) are dropped. A file that fails to
  parse or has an unknown version gives the default layout and a line in the log, never a crash.
  `fromJSON` reopens the popouts, and in Electron there's no popup blocker to stop them.
- **Presets** are the stations' hook in the panel system. A preset is a saved layout with a name.
  The app ships a built-in DEFAULT, and the station presets (helm, navigation, science and so
  on) arrive with their panels. Users save, apply and delete their own. Applying one replaces
  the whole layout, popouts included, clamped onto the displays that are connected.
- **Import and export** write the same file, so a crew can hand a bridge's layout between
  machines.
- **The previous layout.** Applying a preset, Reset to Default and Import Layout each keep the
  layout they replace, all of it (Dockview's part with its popouts, and HYPERION's own part), and
  Station Layouts > Restore Previous Layout puts it back. It is one deep, saved with the layout,
  and disabled under the lock with the other wholesale changes. There is no other layout undo:
  each smaller change has its own inverse (Show puts a hidden panel back where it was, closing a
  popout docks its panels, and a drag is undone by another), and Dockview's `layoutHistory` stays
  off. It clears its stacks on `fromJSON` by default, so it can't undo a wholesale change, and it
  records the app's own API calls, such as the menu's show and hide and the tear-out, only when
  told to. Nor does it know HYPERION's part.

### Profiles

Several clients on one machine aren't expected, but they cost little to allow
([Decisions](#decisions)). A launch's `--profile <name>` selects the profile, and without it the
launch uses `default`:

- Before `ready`, main points `userData` at the profile's own directory (`profiles/<name>/` under
  the app's data directory; `default` keeps the ordinary path). Each profile then has its own
  layout, presets, lock and window bounds. It also gets its own Chromium stores, including the
  GPU shader cache, which two running instances couldn't safely share.
- Main then takes Electron's single-instance lock, which is held on the `userData` directory, so
  it applies per profile (to be checked on each platform). A second launch of the same profile
  raises the running instance's main window from its `second-instance` event and exits. Launches
  of different profiles run side by side.
- The profile's name goes in the main window's title whenever it isn't `default`, so two clients
  on one screen can be told apart.

## Where today's displays go

**Lean:** the development console stays as it is, in a window of its own. It opens from View >
Developer > Development Console in development builds, or in any build launched with
`--dev-console`. The check launches go straight to it, so their harnesses don't change. It keeps
`LINK`, `GALAXY`, `SYSTEM`, `VIEW` and the `PLANET VIEWER`, with their F1 to F5 keys. As a window
of its own it has its own renderer, server connection and GPU device. That is acceptable for a
development tool, but it should be closed for frame-rate runs of the main window.

The alternative, wrapping each display as a panel straight away, would put code that assumes one
document into windows it would break in. The displays become panels later, one at a time, as the
panel system's real panels are built against the contract.

Development builds register three **test panels** under Debug. They prove the system with no real
panel:

- `TEST PATTERN`: a DOM panel that shows its window, display, device-pixel ratio, size and focus,
  and echoes keys typed into it. It checks the contract in every window.
- `GPU TEST`: R07.T21's scene as a panel, a view of the opener's engine with a marker and a
  post-process, with its frame intervals shown against its display's period. It checks one
  device across windows, the pacing and the release on a move.
- `LIST TEST`: a long list with the guide's position and total (`12-24 of 87`), for scrolling and
  keyboard focus in a popout.

## The guide's revisions

These are UX calls, to be ruled on when the work is planned:

- **Layout:** the fixed frame becomes the header strip and the dock work area, with no
  navigation bar. "Each display has a unique title in the same place" becomes each panel's tab
  title.
- **The dock's look:** tabs, the active-tab mark (not colour alone, as the current tabs use
  `aria-current` and a top rule), splitters, drop overlays and the empty-dock watermark.
- **Popout windows:** **Lean:** each popout carries a compact status line (ship time, link state,
  alert counts and the mode banner), since the person at another monitor may not see the main
  window.
- **The lock's mark** in the header strip.
- **The menu's labels and accelerators**, and the conflicts among the panels' keys, Dockview's
  keyboard navigation and the OS's.

## Decisions

The owner's rulings, 2026-12-07:

1. **Closing a popout window puts its panels back** into the main window. Hiding stays a separate
   act.
2. **No floating groups.** Dockview's floating panels over the grid stay disabled.
3. **Copies of a panel.** Some panels may be duplicated, but every important panel allows only one
   copy at a time per client. The registry's `copies` field carries this, with `"one"` as the
   default, and each panel's value is set as it is built.
4. **Tabs switch under the lock.** Choosing which tab of a group shows stays allowed while the view
   is locked.
5. **Closing the main window quits the app fully**, on every platform, macOS included.
6. **Lock View is a local preference** of the client. No server or crew role sets it.
7. **Several clients on one machine are allowed for.** They aren't expected, but `--profile`
   keeps them apart (see [Profiles](#profiles)).

Rulings the owner delegated, 2026-12-08:

8. **Copies in the menu.** A panel that allows several copies keeps one checkbox, its first copy's,
   which shows and hides as a one-copy panel's does. Each further copy that is shown has its own
   checkbox below it, and New `<TITLE>` adds one more. Hiding a further copy discards it. Lock View
   disables them all, New `<TITLE>` included.
9. **One interface scale, as the root font size.** The scale (80, 90, 100, 110, 125 or 150%) is one
   setting of the client, saved in its profile and not in layouts. The renderer sets it as the root
   font size of the main window's document and of each popout's. Chromium's zoom is held at 100% in
   every window, so the device-pixel ratio stays the display's.
10. **No layout undo; wholesale changes keep the layout they replace.** Dockview's `layoutHistory`
    stays off, and Edit > Undo and Redo stay Electron's roles for text fields. Applying a preset,
    Reset to Default or Import Layout first keeps the layout it replaces, and Station Layouts >
    Restore Previous Layout puts it back, popouts included. It is one deep.

## Open questions

None. The last three were ruled on 2026-12-08: see [Decisions](#decisions), 8 to 10.

## Suggested order of attack

1. **Electron groundwork.** The `app://` scheme for built runs, checked with the workers,
   WebAssembly and WebGPU. The application menu's skeleton with the Edit roles. `--profile` and
   the single-instance lock. Saving and restoring the main window's bounds. The `surface` switch,
   and the development console in its own window, with the check launches pointed at it.
2. **The dock in the main window.** Dockview themed from the guide, the panel registry, the test
   panels, the header strip without the navigation bar, View > Instrument Panels with show and
   hide, and saving and restoring the layout.
3. **Popouts.** The popout page, the window-open allow-list, tracking, clamping and closing the
   popout windows, docking back, the cross-window drag checked, the tear-out, the interface scale
   in every window, and the panel contract with its lint.
4. **Lock View**, across the dock and the popout windows.
5. **GPU panels in popouts.** `GPU TEST` in a popout, the release on a move, and pacing from each
   window's own frames. R07.T21's on-screen run, when two displays are to hand.
6. **Presets and the guide's revisions.** Station Layouts with Restore Previous Layout, import and
   export, and the UX rulings.
