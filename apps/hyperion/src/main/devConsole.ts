/**
 * The development console in a window of its own (plan W01, Design note 10): today's displays,
 * `LINK` to the `PLANET VIEWER`, on the `dev-console` surface, with their own renderer, server
 * connection and GPU device.
 *
 * @remarks
 * It is offered on a development build, and on any build launched with `--dev-console`, which also
 * opens it at launch beside the main window. One stands at a time: asking again raises it, and
 * once it has closed the next ask opens a new one. Closing it never quits; only the main window's
 * closing does. The check launches open today's window themselves and take none of this. Electron
 * is reached through the narrow window of `profileLaunch.ts`, so that this is tested on fakes.
 */

import type { ClientArgs } from "./cli";
import { profileTitle } from "./profile";
import { holdTitle, raiseWindow, type RaisedWindow, type TitledWindow } from "./profileLaunch";

/** The console's title, before its profile's name (Design note 8). */
export const DEV_CONSOLE_TITLE = "HYPERION DEVELOPMENT CONSOLE";

/** Whether a launch offers the console, and whether it opens it at launch. */
export interface DevConsoleOffer {
  /** Offered, as View ▸ Developer's item (T5): on a development build, or with `--dev-console`. */
  readonly offered: boolean;
  /** Opened beside the main window at launch: with `--dev-console` alone. */
  readonly openAtLaunch: boolean;
}

/**
 * The console's offer to an ordinary launch.
 *
 * @param packaged - `app.isPackaged`: a development build is one that is not.
 */
export function devConsoleOffer(
  args: Pick<ClientArgs, "devConsole">,
  packaged: boolean,
): DevConsoleOffer {
  const asked = args.devConsole === true;
  return { offered: !packaged || asked, openAtLaunch: asked };
}

/** The part of a `BrowserWindow` that {@link DevConsole} reaches. */
export interface ConsoleWindow extends TitledWindow, RaisedWindow {
  isDestroyed(): boolean;
  close(): void;
  once(event: "closed", listener: () => void): unknown;
}

/** The one development console of a launch: opened on demand, raised when asked again. */
export class DevConsole<W extends ConsoleWindow> {
  readonly #open: () => W;
  readonly #title: string;
  #window: W | null = null;

  /**
   * @param open - Opens the console's window, today's window on the `dev-console` surface, which
   *   shows itself at `ready-to-show`.
   * @param profile - The launch's profile, which the title names unless it is `default`.
   */
  constructor(open: () => W, profile: string) {
    this.#open = open;
    this.#title = profileTitle(DEV_CONSOLE_TITLE, profile);
  }

  /** The console's window while one stands, else `null`. */
  get window(): W | null {
    return this.#window;
  }

  /** Opens the console, or raises the one that stands. */
  show(): void {
    const standing = this.#window;
    if (standing !== null && !standing.isDestroyed()) {
      raiseWindow(standing);
      return;
    }
    const opened = this.#open();
    holdTitle(opened, this.#title);
    opened.once("closed", () => {
      if (this.#window === opened) {
        this.#window = null;
      }
    });
    this.#window = opened;
  }

  /**
   * Closes the console's window where one stands (File > Close Window, plan W03, Design note 18);
   * its closing never quits.
   */
  close(): void {
    const standing = this.#window;
    if (standing !== null && !standing.isDestroyed()) {
      standing.close();
    }
  }
}
