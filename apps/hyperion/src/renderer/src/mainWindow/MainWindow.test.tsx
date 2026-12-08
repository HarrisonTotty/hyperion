import { act, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { FakeLinkWorker } from "../test/FakeLinkWorker";
import { FakeWebSocket } from "../test/FakeWebSocket";
import { stubHyperionApi, TEST_GRAPHICS, TEST_SERVER_URL } from "../test/stubHyperionApi";
import { MainWindow } from "./MainWindow";

/** The header strip, which must stand. */
function headerStrip(): ReturnType<typeof within> {
  return within(screen.getByRole("banner"));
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

  it("has no navigation bar and an empty work area", () => {
    render(<MainWindow />);

    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
    expect(screen.getByRole("main")).toBeEmptyDOMElement();
  });
});
