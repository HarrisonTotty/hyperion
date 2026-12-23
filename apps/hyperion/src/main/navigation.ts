const EXTERNAL_PROTOCOLS: ReadonlySet<string> = new Set(["https:", "http:"]);

function parseUrl(url: string): URL | undefined {
  return URL.canParse(url) ? new URL(url) : undefined;
}

/**
 * Whether `url` may be handed to the operating system's browser.
 *
 * @remarks
 * `shell.openExternal` can launch arbitrary protocol handlers, so only web links are allowed.
 */
export function isSafeExternalUrl(url: string): boolean {
  const parsed = parseUrl(url);
  return parsed !== undefined && EXTERNAL_PROTOCOLS.has(parsed.protocol);
}

/**
 * Whether navigating from `currentUrl` to `targetUrl` stays on the same document.
 *
 * @remarks
 * The bridge is a single page, so the only legitimate navigations are reloads and fragment
 * changes. Anything else would replace the application with foreign content.
 */
export function isSameDocument(targetUrl: string, currentUrl: string): boolean {
  const target = parseUrl(targetUrl);
  const current = parseUrl(currentUrl);
  if (target === undefined || current === undefined) {
    return false;
  }
  target.hash = "";
  current.hash = "";
  return target.href === current.href;
}

/**
 * The part of a window's `webContents` that {@link guardWindow} guards, which Electron's
 * `WebContents` meets.
 */
export interface GuardedContents {
  setWindowOpenHandler(handler: (details: { readonly url: string }) => { action: "deny" }): void;
  on(
    event: "will-navigate",
    listener: (event: { preventDefault(): void }, url: string) => void,
  ): unknown;
  getURL(): string;
}

/**
 * A window-open handler that denies every window, handing a web link to the operating system's
 * browser through `openExternal` and logging anything else (plan W01, T4.b; a popout's, W03).
 *
 * @param openExternal - `shell.openExternal`; a failure is logged, never thrown.
 */
export function externalLinksOnly(
  openExternal: (url: string) => Promise<void>,
): (details: { readonly url: string }) => { action: "deny" } {
  return ({ url }) => {
    if (isSafeExternalUrl(url)) {
      void openExternal(url).catch((error: unknown) => {
        console.error("failed to open external link:", error);
      });
    } else {
      console.warn("blocked attempt to open unsafe url:", url);
    }
    return { action: "deny" };
  };
}

/**
 * Keeps a window on its own page (plan W01, T4.b): every `window.open` is denied, a web link handed
 * to the operating system's browser through `openExternal`, and every navigation but a reload or a
 * fragment change is blocked.
 *
 * @remarks
 * The main window and the development console both take it. W03 replaces the main window's
 * window-open handler after it, for the popouts.
 *
 * @param openExternal - `shell.openExternal`; a failure is logged, never thrown.
 */
export function guardWindow(
  contents: GuardedContents,
  openExternal: (url: string) => Promise<void>,
): void {
  // Never open foreign pages inside the bridge; hand web links to the OS browser.
  contents.setWindowOpenHandler(externalLinksOnly(openExternal));

  // The bridge is a single page: anything but a reload would replace it with foreign content.
  contents.on("will-navigate", (event, url) => {
    if (!isSameDocument(url, contents.getURL())) {
      event.preventDefault();
      console.warn("blocked navigation to:", url);
    }
  });
}
