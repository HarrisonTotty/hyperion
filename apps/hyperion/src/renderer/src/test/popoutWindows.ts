import type { DockviewApi, DockviewGroupPanel, IDockviewPanel } from "dockview-react";
import { expect, vi } from "vitest";

import { popOut } from "../dock/popouts";
import { secondWindow, type TestWindow } from "./secondWindow";

/** A window Dockview opened, as the stubbed `window.open` gave it (plan W03, W03.T2). */
export interface OpenedPopout {
  readonly url: string;
  readonly name: string;
  readonly features: string;
  readonly second: TestWindow;
  /** How many times the dock closed it, as its close button would. */
  readonly closes: () => number;
  /** Fires the `load` listeners {@link popoutWindows}' `holdLoad` kept back. */
  readonly load: () => void;
}

/** How {@link popoutWindows} answers. */
export interface PopoutWindowsOptions {
  /**
   * Keeps each window's `load` listeners until its {@link OpenedPopout.load}, as a window not yet
   * shown would: jsdom fires an iframe's own `load` soon after it is made.
   */
  readonly holdLoad?: boolean;
}

/**
 * Stubs `window.open` to answer with a second window, named as Dockview asks, as main's handler
 * would; a close of one runs its `beforeunload`, as a real window's does. Its `load` is the test's
 * to fire, as a real window fires it once shown. Its canvases answer no 2D context, and its focus
 * does nothing.
 */
export function popoutWindows(options: PopoutWindowsOptions = {}): {
  readonly opened: OpenedPopout[];
} {
  const opened: OpenedPopout[] = [];
  vi.stubGlobal("open", (url: string, name: string, features: string) => {
    const second = secondWindow();
    second.window.name = name;
    // Its dock document's canvas warm-up gets no context, as jsdom draws none (W03.T3), and
    // Dockview's raise of its window does nothing, as jsdom can't.
    vi.spyOn(second.window.HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    vi.spyOn(second.window, "focus").mockImplementation(() => undefined);
    const held: Array<() => void> = [];
    if (options.holdLoad === true) {
      const add = second.window.addEventListener.bind(second.window);
      Object.defineProperty(second.window, "addEventListener", {
        configurable: true,
        value: (
          type: string,
          listener: EventListenerOrEventListenerObject,
          listenerOptions?: boolean | AddEventListenerOptions,
        ) => {
          if (type === "load") {
            held.push(() => {
              const event = new Event("load");
              if (typeof listener === "function") {
                listener(event);
              } else {
                listener.handleEvent(event);
              }
            });
          } else {
            add(type, listener, listenerOptions);
          }
        },
      });
    }
    let closes = 0;
    Object.defineProperty(second.window, "close", {
      configurable: true,
      value: () => {
        closes += 1;
        second.window.dispatchEvent(new Event("beforeunload"));
      },
    });
    opened.push({
      url,
      name,
      features,
      second,
      closes: () => closes,
      load: () => {
        for (const fire of held.splice(0)) {
          fire();
        }
      },
    });
    return second.window;
  });
  return { opened };
}

/** The window Dockview opened `index`th, which must have been opened. */
export function nthPopout(opened: ReadonlyArray<OpenedPopout>, index: number): OpenedPopout {
  const popout = opened[index];
  if (popout === undefined) {
    throw new Error(`no popout window ${String(index)} was opened`);
  }
  return popout;
}

/** Pops `item` out through {@link popOut} and fires its window's `load`. */
export async function poppedOut(
  api: DockviewApi,
  item: IDockviewPanel | DockviewGroupPanel,
  opened: ReadonlyArray<OpenedPopout>,
): Promise<OpenedPopout> {
  const done = popOut(api, item);
  const popout = nthPopout(opened, opened.length - 1);
  popout.second.window.dispatchEvent(new Event("load"));
  expect(await done).toBe(true);
  return popout;
}

/**
 * What holds the focus in `popout`'s document: a tab, by its name, else the element's tag, as
 * `BODY` where the focus has gone to nothing. jest-dom's `toHaveFocus` takes no element of a second
 * window.
 */
export function focusIn(popout: OpenedPopout): string {
  const focused = popout.second.document.activeElement;
  return focused?.getAttribute("role") === "tab"
    ? `tab ${focused.getAttribute("aria-label") ?? ""}`
    : (focused?.tagName ?? "nothing");
}
