/**
 * The `app://hyperion/` scheme, from which every built run loads its pages (plan W01, W01.T2;
 * Design notes 1 to 3).
 *
 * @remarks
 * A built run loaded its page with `loadFile`, whose `file:` origin is opaque, and Dockview
 * refuses a popout URL there (the brainstorm's "The `file:` problem"); Electron's security
 * checklist recommends a custom scheme over `file:` anyway. The scheme is registered as privileged
 * before `ready`, once a process, and served at `ready` from the renderer's output directory alone.
 * An unpackaged client on electron-vite's dev server keeps loading the dev server. The smoke
 * harness (`src/smoke/main.ts`) stays on `file:`.
 */

import { stat } from "node:fs/promises";
import { extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";

import { app, type CustomScheme, net, type Privileges, protocol } from "electron";

/** The scheme's name. */
export const APP_SCHEME = "app";

/** The one host the scheme serves: any other is answered 404. */
export const APP_HOST = "hyperion";

/**
 * The origin of a built run's pages: a tuple origin in Chromium, since the scheme is standard.
 *
 * @remarks
 * Node's URL parser knows no standard `app:` scheme, so in main `new URL(…).origin` of a page is
 * `"null"`: main matches pages by `pageOf` or their whole URL, never by `.origin`.
 */
export const APP_ORIGIN = "app://hyperion";

/** A page the renderer's build makes, by its entry. */
export type PageEntry = "index" | "popout";

/**
 * The scheme's privileges: the brainstorm's four and V8's code cache (Design note 1).
 *
 * @remarks
 * `standard` gives the tuple origin and relative URLs, which the built page's `./assets/` paths
 * and Dockview's popout check need; `secure` a secure context, which `navigator.gpu` and
 * `crypto.randomUUID()` require; `supportFetchAPI` serves the workers' fetches of the parts;
 * `stream` concerns only media elements; `codeCache` needs `standard`. Never `bypassCSP` or
 * `allowServiceWorkers`. `corsEnabled` stays off, every request being same-origin.
 */
export const APP_SCHEME_PRIVILEGES = {
  standard: true,
  secure: true,
  supportFetchAPI: true,
  stream: true,
  codeCache: true,
} as const satisfies Privileges;

/** The scheme as `protocol.registerSchemesAsPrivileged` takes it. */
export const APP_CUSTOM_SCHEME: Readonly<CustomScheme> = {
  scheme: APP_SCHEME,
  privileges: APP_SCHEME_PRIVILEGES,
};

/** The statuses of the scheme's refusals: a path that leaves, no file, another method. */
export type AppRefusalStatus = 400 | 404 | 405;

/** What the handler makes of a request: a file to serve, with its type, or a refusal. */
export type AppRequest =
  | {
      readonly kind: "file";
      /** The file's absolute path, inside the renderer's directory. */
      readonly path: string;
      /** Its `Content-Type`, by its extension. */
      readonly type: string;
    }
  | { readonly kind: "refused"; readonly status: AppRefusalStatus };

/** The methods the scheme answers. */
const ALLOWED_METHODS = "GET, HEAD";

/** The types by extension (Design note 2); any other file is `application/octet-stream`. */
const CONTENT_TYPES: ReadonlyMap<string, string> = new Map([
  [".html", "text/html"],
  // Module scripts and module workers are refused under any other type with `nosniff`.
  [".js", "text/javascript"],
  [".mjs", "text/javascript"],
  [".css", "text/css"],
  [".json", "application/json"],
  // So that `WebAssembly.instantiateStreaming` compiles as the bytes arrive.
  [".wasm", "application/wasm"],
  [".svg", "image/svg+xml"],
  [".png", "image/png"],
  [".jpg", "image/jpeg"],
  [".jpeg", "image/jpeg"],
  [".webp", "image/webp"],
  [".ico", "image/x-icon"],
  [".woff", "font/woff"],
  [".woff2", "font/woff2"],
  [".ttf", "font/ttf"],
  [".otf", "font/otf"],
]);

/** The type of a file served by the scheme, by its extension, whatever its case. */
function contentTypeOf(path: string): string {
  return CONTENT_TYPES.get(extname(path).toLowerCase()) ?? "application/octet-stream";
}

/** Where an entry's page is: its file in the renderer's output, and its path on the dev server. */
interface PagePlace {
  readonly file: string;
  /** After the dev server's URL; empty for the index, which it serves at its root. */
  readonly devServerPath: string;
}

/** Each entry's page. */
const PAGES: Readonly<Record<PageEntry, PagePlace>> = {
  // electron-vite's server serves the index at its root, as the launches before W01.T2 loaded it.
  index: { file: "index.html", devServerPath: "" },
  // Dockview's popout page (plan W03, Design note 1), a static file of the renderer's public
  // directory, which the dev server serves and the build copies as it is.
  popout: { file: "popout.html", devServerPath: "/popout.html" },
};

/**
 * Resolves a request to the scheme into the file it asks for, or the status that refuses it.
 *
 * @remarks
 * Pure: whether the file exists is the handler's question. Another host is 404 and a method but
 * `GET` and `HEAD` 405. The path is percent-decoded and resolved under `rendererDir`; one that
 * leaves it, holds a backslash (a separator on Windows) or a NUL, or fails to decode is 400, as
 * Electron's `protocol.handle` example refuses it.
 *
 * @param url - The request's URL, as Chromium gives it (its `..` segments already resolved).
 * @param rendererDir - The renderer's output directory, absolute.
 */
export function resolveAppRequest(url: string, method: string, rendererDir: string): AppRequest {
  if (!URL.canParse(url)) {
    return { kind: "refused", status: 400 };
  }
  const { host, pathname } = new URL(url);
  if (host !== APP_HOST) {
    return { kind: "refused", status: 404 };
  }
  if (method !== "GET" && method !== "HEAD") {
    return { kind: "refused", status: 405 };
  }
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return { kind: "refused", status: 400 };
  }
  if (decoded.includes("\\") || decoded.includes("\0")) {
    return { kind: "refused", status: 400 };
  }
  const root = resolve(rendererDir);
  const path = join(root, decoded);
  const inside = relative(root, path);
  if (inside === ".." || inside.startsWith(`..${sep}`) || isAbsolute(inside)) {
    return { kind: "refused", status: 400 };
  }
  return { kind: "file", path, type: contentTypeOf(path) };
}

/** What the handler reads through: the file system and `net.fetch`, or a test's. */
export interface AppSchemeFiles {
  /** Whether `path` is a regular file: `false` for a missing one, a directory or anything else. */
  readonly isRegularFile: (path: string) => Promise<boolean>;
  /** The body of the file at a `file:` URL, as `net.fetch` gives it. */
  readonly fetchFile: (fileUrl: string) => Promise<Response>;
}

/** Whether `path` is a regular file on disk, following a link. */
export async function isRegularFileOnDisk(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isFile();
  } catch {
    return false;
  }
}

/** A refusal: no body, and the methods it takes where the method was refused. */
function refusal(status: AppRefusalStatus): Response {
  return new Response(null, {
    status,
    headers: {
      "X-Content-Type-Options": "nosniff",
      ...(status === 405 ? { Allow: ALLOWED_METHODS } : {}),
    },
  });
}

/**
 * The scheme's request handler over `rendererDir` (Design note 2).
 *
 * @remarks
 * A file is served with its type and `nosniff`, its body `files.fetchFile`'s of its `file:` URL; a
 * `HEAD` gets the headers alone. Anything but a regular file is 404: a missing file, and a
 * directory, as `app://hyperion/assets/` is. No response carries a `Content-Security-Policy`: the
 * page's stays its `<meta>` tag, and a worker's script arrives with none, as from `file:`, so that
 * it compiles WebAssembly (R04 Design note 16).
 */
export function appSchemeHandler(
  rendererDir: string,
  files: AppSchemeFiles,
): (request: Request) => Promise<Response> {
  return async (request) => {
    const resolved = resolveAppRequest(request.url, request.method, rendererDir);
    if (resolved.kind === "refused") {
      return refusal(resolved.status);
    }
    if (!(await files.isRegularFile(resolved.path))) {
      return refusal(404);
    }
    const headers = { "Content-Type": resolved.type, "X-Content-Type-Options": "nosniff" };
    if (request.method === "HEAD") {
      return new Response(null, { status: 200, headers });
    }
    let file: Response;
    try {
      file = await files.fetchFile(pathToFileURL(resolved.path).href);
    } catch {
      // Gone since the check: the same answer as a missing file.
      return refusal(404);
    }
    if (!file.ok) {
      await file.body?.cancel();
      return refusal(404);
    }
    return new Response(file.body, { status: 200, headers });
  };
}

/**
 * Registers the scheme as privileged (Design note 1).
 *
 * @remarks
 * Before `ready`, on every launch, and once a process: Electron takes one
 * `registerSchemesAsPrivileged` call, so another privileged scheme joins this one's.
 */
export function registerAppScheme(): void {
  protocol.registerSchemesAsPrivileged([APP_CUSTOM_SCHEME]);
}

/**
 * Serves the scheme from the renderer's output directory, on the default session.
 *
 * @remarks
 * At `ready`, before any window loads a page from it.
 *
 * @param rendererDir - The renderer's output directory: `out/renderer` beside the main process's.
 */
export function serveAppScheme(rendererDir: string): void {
  protocol.handle(
    APP_SCHEME,
    appSchemeHandler(rendererDir, {
      isRegularFile: isRegularFileOnDisk,
      fetchFile: (fileUrl) => net.fetch(fileUrl),
    }),
  );
}

/**
 * The URL of an entry's page (Design note 3): the dev server's on an unpackaged client with one,
 * else the scheme's.
 *
 * @param devServerUrl - `ELECTRON_RENDERER_URL`, which electron-vite's dev server sets.
 * @param packaged - `app.isPackaged`.
 */
export function pageUrlOf(
  entry: PageEntry,
  devServerUrl: string | undefined,
  packaged: boolean,
): string {
  const page = PAGES[entry];
  return !packaged && devServerUrl !== undefined
    ? `${devServerUrl}${page.devServerPath}`
    : `${APP_ORIGIN}/${page.file}`;
}

/**
 * The URL a window loads for an entry's page, against which the handlers check their senders.
 */
export function pageUrl(entry: PageEntry): string {
  return pageUrlOf(entry, process.env["ELECTRON_RENDERER_URL"], app.isPackaged);
}
