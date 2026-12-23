import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { LayoutAnswer, SavedLayout } from "../../../preload/api";
import { fakeDock, type FakeDock } from "../test/fakeDock";
import { helmPreset } from "../test/presetFixtures";
import { FakeLinkWorker } from "../test/FakeLinkWorker";
import { FakeWebSocket } from "../test/FakeWebSocket";
import { nthPopout, popoutWindows } from "../test/popoutWindows";
import { statusLine } from "../test/statusLine";
import { stubHyperionApi, TEST_GRAPHICS, TEST_SERVER_URL } from "../test/stubHyperionApi";
import { MainWindow } from "./MainWindow";

/** A layout main kept: LIST TEST alone, under CUSTOM. */
const LIST_TEST_ALONE: SavedLayout = {
  version: 1,
  dockview: {
    grid: {
      root: {
        type: "branch",
        data: [
          {
            type: "leaf",
            data: { id: "alone", views: ["list-test"], activeView: "list-test" },
            size: 1000,
          },
        ],
        size: 1000,
      },
      width: 1000,
      height: 1000,
      orientation: "HORIZONTAL",
    },
    panels: { "list-test": { id: "list-test", contentComponent: "list-test", title: "LIST TEST" } },
  },
  hiddenPlaces: {},
  activePreset: null,
  locked: false,
  basePreset: null,
  previous: null,
};

/** The header strip, which must stand. */
function headerStrip(): ReturnType<typeof within> {
  return within(screen.getByRole("banner"));
}

/**
 * Waits for the main window to take the dock that `Dock`'s `onReady` gives it, a render after the
 * dock's tabs stand: until then a menu command finds no listener, and the header strip holds the
 * loading title.
 */
async function dockTaken(main: FakeDock): Promise<void> {
  await waitFor(() => {
    expect(main.listeners()).toBe(1);
  });
}

describe("MainWindow", () => {
  beforeEach(() => {
    vi.stubGlobal("WebSocket", FakeWebSocket);
  });

  it("titles the header strip DEFAULT beside the link's status", () => {
    render(<MainWindow />);
    act(() => {
      FakeWebSocket.latest().serverWelcomes();
    });

    const strip = headerStrip();
    expect([
      strip.getByRole("heading", { level: 1 }).textContent,
      strip.getByRole("status", { name: "Server link" }).textContent,
    ]).toEqual(["DEFAULT", "LINK NOMINAL"]);
  });

  it("titles the header strip CUSTOM once a panel is closed in its tab strip", async () => {
    vi.stubGlobal("hyperion", { ...window.hyperion, developmentBuild: true });
    const user = userEvent.setup();
    render(<MainWindow />);
    const heading = headerStrip().getByRole("heading", { level: 1 });
    const before = heading.textContent;

    await user.click(within(screen.getByRole("main")).getByRole("tab", { name: "LIST TEST" }));
    await user.keyboard("{Delete}");

    expect([before, heading.textContent]).toEqual(["DEFAULT", "CUSTOM"]);
  });

  it("hides a panel on the menu's toggle", async () => {
    const main = fakeDock();
    vi.stubGlobal("hyperion", { ...window.hyperion, developmentBuild: true, dock: main.api });
    render(<MainWindow />);
    const work = within(screen.getByRole("main"));
    await dockTaken(main);
    work.getByRole("tab", { name: "LIST TEST" });

    act(() => {
      main.send({ kind: "toggle-panel", panel: "list-test" });
    });

    expect(work.queryByRole("tab", { name: "LIST TEST" })).toBeNull();
  });

  it("lets the menu's commands go once it is gone", async () => {
    const main = fakeDock();
    vi.stubGlobal("hyperion", { ...window.hyperion, developmentBuild: true, dock: main.api });
    const { unmount } = render(<MainWindow />);
    await dockTaken(main);
    unmount();

    expect(main.listeners()).toBe(0);
  });

  it("mounts the dock once the layout is loaded", async () => {
    let answer: ((layout: LayoutAnswer) => void) | undefined;
    const main = fakeDock({
      layout: new Promise<LayoutAnswer>((resolve) => {
        answer = resolve;
      }),
    });
    vi.stubGlobal("hyperion", { ...window.hyperion, developmentBuild: true, dock: main.api });
    render(<MainWindow />);
    const work = within(screen.getByRole("main"));
    const before = work.queryAllByRole("tab").length;
    answer?.({ kind: "saved", layout: LIST_TEST_ALONE });

    expect([
      before,
      (await work.findAllByRole("tab")).map((tab) => tab.getAttribute("aria-label")),
    ]).toEqual([0, ["LIST TEST"]]);
  });

  it("builds the dock locked from the answered layout's lock", async () => {
    const main = fakeDock({
      layout: { kind: "saved", layout: { ...LIST_TEST_ALONE, locked: true } },
    });
    vi.stubGlobal("hyperion", { ...window.hyperion, developmentBuild: true, dock: main.api });
    render(<MainWindow />);
    const tab = await within(screen.getByRole("main")).findByRole("tab", { name: "LIST TEST" });

    expect(tab.closest<HTMLElement>(".dv-tab")?.draggable).toBe(false);
  });

  it("refuses the menu's hide once the menu has set the lock", async () => {
    const main = fakeDock();
    vi.stubGlobal("hyperion", { ...window.hyperion, developmentBuild: true, dock: main.api });
    render(<MainWindow />);
    const work = within(screen.getByRole("main"));
    await dockTaken(main);

    act(() => {
      main.send({ kind: "set-lock", locked: true });
      main.send({ kind: "toggle-panel", panel: "list-test" });
    });

    expect(work.getByRole("tab", { name: "LIST TEST" })).toBeInTheDocument();
  });

  it("titles the dock with a restored preset main's presets hold", async () => {
    const main = fakeDock({
      layout: {
        kind: "saved",
        layout: { ...LIST_TEST_ALONE, activePreset: "HELM", basePreset: "HELM" },
      },
      presets: [helmPreset()],
    });
    vi.stubGlobal("hyperion", { ...window.hyperion, developmentBuild: true, dock: main.api });
    render(<MainWindow />);
    await dockTaken(main);

    expect([
      headerStrip().getByRole("heading", { level: 1 }).textContent,
      main.reports.map((report) => report.activePreset),
    ]).toEqual(["HELM", main.reports.map(() => "HELM")]);
  });

  it("titles CUSTOM a restored preset beside a presets file kept aside, its name kept as the base", async () => {
    // A presets.json main kept aside answers no presets.
    const main = fakeDock({
      layout: {
        kind: "saved",
        layout: { ...LIST_TEST_ALONE, activePreset: "HELM", basePreset: "HELM" },
      },
      presets: [],
    });
    vi.stubGlobal("hyperion", { ...window.hyperion, developmentBuild: true, dock: main.api });
    render(<MainWindow />);
    await dockTaken(main);
    const title = headerStrip().getByRole("heading", { level: 1 }).textContent;
    const activePresets = main.reports.map((report) => report.activePreset);
    // A change saves the layout, its base preset with it.
    act(() => {
      main.send({ kind: "toggle-panel", panel: "list-test" });
    });
    await vi.waitFor(() => {
      expect(main.saved.length).toBeGreaterThan(0);
    });

    expect([title, activePresets, main.saved.at(-1)?.basePreset]).toEqual([
      "CUSTOM",
      activePresets.map(() => null),
      "HELM",
    ]);
  });

  it("titles CUSTOM a restored preset a hand's edit took out of the presets file", async () => {
    const science = { ...helmPreset(), name: "SCIENCE" };
    const main = fakeDock({
      layout: {
        kind: "saved",
        layout: { ...LIST_TEST_ALONE, activePreset: "HELM", basePreset: "HELM" },
      },
      presets: [science],
    });
    vi.stubGlobal("hyperion", { ...window.hyperion, developmentBuild: true, dock: main.api });
    render(<MainWindow />);
    await dockTaken(main);
    const title = headerStrip().getByRole("heading", { level: 1 }).textContent;
    // A change saves the layout, its base preset with it.
    act(() => {
      main.send({ kind: "toggle-panel", panel: "list-test" });
    });
    await vi.waitFor(() => {
      expect(main.saved.length).toBeGreaterThan(0);
    });

    expect([title, main.saved.at(-1)?.basePreset]).toEqual(["CUSTOM", "HELM"]);
  });

  it("keeps a restored preset's title, the built-ins alone listed, where main gives no presets", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const main = fakeDock({
      layout: {
        kind: "saved",
        layout: { ...LIST_TEST_ALONE, activePreset: "HELM", basePreset: "HELM" },
      },
    });
    vi.stubGlobal("hyperion", {
      ...window.hyperion,
      developmentBuild: true,
      dock: { ...main.api, loadPresets: () => Promise.reject(new Error("refused")) },
    });
    render(<MainWindow />);
    await dockTaken(main);

    expect([
      headerStrip().getByRole("heading", { level: 1 }).textContent,
      main.reports.at(-1)?.presets,
      warn.mock.calls.map(([line]) => line),
    ]).toEqual([
      "HELM",
      [{ name: "DEFAULT", builtIn: true }],
      ["dock: main gave no presets, so Station Layouts lists the built-ins alone"],
    ]);
  });

  it("saves no layout over the profile's where main could not read them", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const main = fakeDock();
    vi.stubGlobal("hyperion", {
      ...window.hyperion,
      developmentBuild: true,
      dock: { ...main.api, loadPresets: () => Promise.reject(new Error("refused")) },
    });
    const user = userEvent.setup();
    render(<MainWindow />);
    await dockTaken(main);
    act(() => {
      main.send({ kind: "save-preset" });
    });
    await user.type(screen.getByRole("textbox", { name: "NAME" }), "science{Enter}");

    expect([
      (await screen.findByText(/^LAYOUT NOT SAVED:/u)).closest("output")?.textContent,
      main.presetWrites,
    ]).toEqual(["LAYOUT NOT SAVED: the profile's layouts could not be read", []]);
  });

  it("opens the layout bar under the header strip on the menu's Save Layout As", async () => {
    const main = fakeDock();
    vi.stubGlobal("hyperion", { ...window.hyperion, developmentBuild: true, dock: main.api });
    render(<MainWindow />);
    await dockTaken(main);
    act(() => {
      main.send({ kind: "save-preset" });
    });
    const bar = screen.getByRole("form", { name: "SAVE LAYOUT AS" });

    expect([
      bar.compareDocumentPosition(screen.getByRole("banner")) & Node.DOCUMENT_POSITION_PRECEDING,
      bar.compareDocumentPosition(screen.getByRole("main")) & Node.DOCUMENT_POSITION_FOLLOWING,
    ]).toEqual([Node.DOCUMENT_POSITION_PRECEDING, Node.DOCUMENT_POSITION_FOLLOWING]);
  });

  it("opens Delete Layout's bar on the menu's Delete Layout, which states a failed write", async () => {
    const main = fakeDock({
      presets: [helmPreset()],
      writePresets: () =>
        Promise.resolve({
          kind: "failed",
          reason: "presets.json could not be written: access denied",
        }),
    });
    vi.stubGlobal("hyperion", { ...window.hyperion, developmentBuild: true, dock: main.api });
    const user = userEvent.setup();
    render(<MainWindow />);
    await dockTaken(main);
    act(() => {
      main.send({ kind: "delete-preset" });
    });
    await user.click(
      within(screen.getByRole("region", { name: "DELETE LAYOUT" })).getByRole("button", {
        name: "DELETE HELM",
      }),
    );

    expect([
      (await screen.findByText(/^LAYOUT NOT DELETED:/u)).closest("output")?.textContent,
      main.presetWrites,
    ]).toEqual([
      "LAYOUT NOT DELETED: the profile's layouts could not be written: access denied",
      [[]],
    ]);
  });

  it("states an import that left a panel out in the layout bar", async () => {
    const main = fakeDock({
      importLayout: () =>
        Promise.resolve({
          kind: "imported",
          fileName: "helm.json",
          layout: { ...LIST_TEST_ALONE, basePreset: "HELM" },
          leftOut: 1,
        }),
    });
    vi.stubGlobal("hyperion", { ...window.hyperion, developmentBuild: true, dock: main.api });
    render(<MainWindow />);
    await dockTaken(main);
    act(() => {
      main.send({ kind: "import-layout" });
    });

    expect((await screen.findByText(/^LAYOUT IMPORTED:/u)).closest("output")?.textContent).toBe(
      "LAYOUT IMPORTED: helm.json, 1 panel not in this build left out",
    );
  });

  it("states a failed apply in the layout bar", async () => {
    const main = fakeDock();
    vi.stubGlobal("hyperion", { ...window.hyperion, developmentBuild: true, dock: main.api });
    render(<MainWindow />);
    await dockTaken(main);
    act(() => {
      main.send({ kind: "apply-preset", name: "GONE" });
    });

    expect((await screen.findByText(/^LAYOUT NOT APPLIED:/u)).closest("output")?.textContent).toBe(
      "LAYOUT NOT APPLIED: no layout is named GONE",
    );
  });

  it("opens on the default when main gives no layout", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const main = fakeDock({ layout: Promise.reject(new Error("no layout")) });
    vi.stubGlobal("hyperion", { ...window.hyperion, developmentBuild: true, dock: main.api });
    render(<MainWindow />);
    const tabs = await within(screen.getByRole("main")).findAllByRole("tab");

    expect(tabs.map((tab) => tab.getAttribute("aria-label"))).toEqual([
      "TEST PATTERN",
      "LIST TEST",
    ]);
  });

  it("links to the launch's server", () => {
    stubHyperionApi("ws://10.0.0.5:9100/ws");
    render(<MainWindow />);
    const socket = FakeWebSocket.latest();
    act(() => {
      socket.serverOpens();
    });

    expect([socket.url, socket.sent]).toEqual([
      "ws://10.0.0.5:9100/ws",
      [{ type: "hello", client_version: __APP_VERSION__ }],
    ]);
  });

  it("reads the server link's socket in a worker, off the page's thread", () => {
    FakeLinkWorker.instances = [];
    vi.stubGlobal("Worker", FakeLinkWorker);

    render(<MainWindow />);

    // As the development console's, so that a long task of the page's never leaves the server's
    // frames unread past its write timeout (fix-night-sky-stars).
    expect([
      FakeWebSocket.instances.length,
      FakeLinkWorker.instances.flatMap((worker) => worker.posted),
    ]).toEqual([0, [{ kind: "open", url: TEST_SERVER_URL }]]);
  });

  it("states the graphics safe mode in the header strip", () => {
    stubHyperionApi(TEST_SERVER_URL, { ...TEST_GRAPHICS, launchMode: "safe" });
    render(<MainWindow />);

    expect(headerStrip().getByRole("status", { name: "Graphics mode" })).toHaveTextContent(
      /^GRAPHICS SAFE MODE$/,
    );
  });

  it("has no navigation bar", () => {
    render(<MainWindow />);

    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
  });

  it("mounts an empty dock in a built run", () => {
    render(<MainWindow />);

    const work = within(screen.getByRole("main"));
    expect([
      work.queryAllByRole("tab"),
      work.getByText(statusLine("NO PANELS BUILT: this build has none yet")),
    ]).toEqual([[], expect.anything()]);
  });

  it("mounts the dock in its work area", () => {
    vi.stubGlobal("hyperion", { ...window.hyperion, developmentBuild: true });
    render(<MainWindow />);

    // Each panel's tab, and the panel its frame renders from the registry.
    const work = within(screen.getByRole("main"));
    expect([
      work.getByRole("tab", { name: "TEST PATTERN" }),
      work.getByRole("tab", { name: "LIST TEST" }),
      work.getByRole("region", { name: "Test pattern" }),
      work.getByRole("listbox", { name: "Rows" }),
    ]).toHaveLength(4);
  });

  it("shows the strip's link status in a popout's status line, as the link drops", async () => {
    vi.stubGlobal("hyperion", { ...window.hyperion, developmentBuild: true });
    const user = userEvent.setup();
    const { opened } = popoutWindows({ holdLoad: true });
    render(<MainWindow />);
    act(() => {
      FakeWebSocket.latest().serverWelcomes();
    });
    const [popOut] = within(screen.getByRole("main")).getAllByRole("button", { name: "POP OUT" });
    if (popOut === undefined) {
      throw new Error("a group of the main grid offers POP OUT");
    }
    await user.click(popOut);
    const popout = nthPopout(opened, 0);
    await act(async () => {
      popout.load();
      await Promise.resolve();
    });
    const line = await within(popout.second.window.document.body).findByRole("region", {
      name: "Status area",
    });
    const before = within(line).getByRole("status", { name: "Server link" }).textContent;
    act(() => {
      FakeWebSocket.latest().close();
    });

    expect([
      before,
      within(line).getByRole("status", { name: "Server link" }).textContent,
      headerStrip().getByRole("status", { name: "Server link" }).textContent,
    ]).toEqual(["LINK NOMINAL", "NO CARRIER", "NO CARRIER"]);
  });
});
