import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  APP_CUSTOM_SCHEME,
  APP_ORIGIN,
  appSchemeHandler,
  isRegularFileOnDisk,
  pageUrlOf,
  resolveAppRequest,
} from "./appScheme";

/** A temporary directory holding the renderer's directory and a file beside it. */
let root = "";
/** The renderer's output directory in it. */
let rendererDir = "";

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "hyperion-app-scheme-"));
  rendererDir = join(root, "renderer");
  await mkdir(join(rendererDir, "assets"), { recursive: true });
  await writeFile(join(rendererDir, "index.html"), "<!doctype html><title>HYPERION</title>");
  await writeFile(join(rendererDir, "assets", "index-abc.js"), "export {};\n");
  await writeFile(join(root, "secret.txt"), "not the renderer's");
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

/**
 * `net.fetch` of a `file:` URL, as the handler takes it: the file's bytes, under a policy header
 * the handler must not pass on.
 */
async function fetchFile(fileUrl: string): Promise<Response> {
  return new Response(await readFile(fileURLToPath(fileUrl)), {
    headers: { "Content-Security-Policy": "default-src 'none'" },
  });
}

function serve(url: string, method = "GET"): Promise<Response> {
  return appSchemeHandler(rendererDir, { isRegularFile: isRegularFileOnDisk, fetchFile })(
    new Request(url, { method }),
  );
}

describe("the app://hyperion/ scheme's handler", () => {
  it("serves a file under the renderer's directory with its type", async () => {
    const page = await serve("app://hyperion/index.html");
    const script = await serve("app://hyperion/assets/index-abc.js?v=1");
    expect([page.status, page.headers.get("content-type"), await page.text()]).toEqual([
      200,
      "text/html",
      "<!doctype html><title>HYPERION</title>",
    ]);
    expect([script.status, script.headers.get("content-type"), await script.text()]).toEqual([
      200,
      "text/javascript",
      "export {};\n",
    ]);
    expect(page.headers.get("x-content-type-options")).toBe("nosniff");
  });

  it("refuses a path that leaves it, plain, percent-encoded or with backslashes", async () => {
    // The URL parser resolves a plain `..` before the handler sees it, so it stays inside.
    const plain = await serve("app://hyperion/../secret.txt");
    const leaving = await Promise.all(
      [
        "app://hyperion/..%2fsecret.txt",
        "app://hyperion/%2e%2e%2fsecret.txt",
        "app://hyperion/assets/..%2f..%2fsecret.txt",
        "app://hyperion/..%5csecret.txt",
        "app://hyperion/assets%5c..%5c..%5csecret.txt",
        "app://hyperion/index.html%00.js",
        "app://hyperion/%E0%A4%A",
      ].map(async (url) => (await serve(url)).status),
    );
    expect(plain.status).toBe(404);
    expect(leaving).toEqual([400, 400, 400, 400, 400, 400, 400]);
  });

  it("answers 404 for a missing file and for a directory such as app://hyperion/assets/", async () => {
    const statuses = await Promise.all(
      [
        "app://hyperion/missing.js",
        "app://hyperion/assets/",
        "app://hyperion/assets",
        "app://hyperion/",
      ].map(async (url) => (await serve(url)).status),
    );
    expect(statuses).toEqual([404, 404, 404, 404]);
  });

  it("answers 404 for a file gone after its check, passing on none of the fetch's headers", async () => {
    const gone = (fetch: (fileUrl: string) => Promise<Response>): Promise<Response> =>
      appSchemeHandler(rendererDir, {
        isRegularFile: () => Promise.resolve(true),
        fetchFile: fetch,
      })(new Request("app://hyperion/index.html"));
    const responses = await Promise.all([
      gone(() => Promise.reject(new Error("net::ERR_FILE_NOT_FOUND"))),
      gone(() =>
        Promise.resolve(
          new Response("x", {
            status: 500,
            headers: { "Content-Security-Policy": "default-src *" },
          }),
        ),
      ),
    ]);
    expect(
      responses.map((response) => [
        response.status,
        response.headers.get("x-content-type-options"),
        response.headers.get("content-security-policy"),
      ]),
    ).toEqual([
      [404, "nosniff", null],
      [404, "nosniff", null],
    ]);
  });

  it("refuses another host, and a method but GET and HEAD", async () => {
    const hosts = await Promise.all(
      ["app://other/index.html", "app://hyperion:8080/index.html"].map(
        async (url) => (await serve(url)).status,
      ),
    );
    const methods = await Promise.all(
      ["POST", "PUT", "DELETE", "OPTIONS"].map(
        async (method) => (await serve("app://hyperion/index.html", method)).status,
      ),
    );
    const post = await serve("app://hyperion/index.html", "POST");
    const head = await serve("app://hyperion/index.html", "HEAD");
    expect(hosts).toEqual([404, 404]);
    expect(methods).toEqual([405, 405, 405, 405]);
    expect(post.headers.get("allow")).toBe("GET, HEAD");
    expect([head.status, head.headers.get("content-type"), head.body]).toEqual([
      200,
      "text/html",
      null,
    ]);
  });

  it("types JavaScript, WebAssembly, CSS, fonts and the parts' binaries", () => {
    const types = [
      "assets/index-abc.js",
      "assets/surface.worker-abc.js",
      "assets/hyperion_surface_bg-abc.wasm",
      "assets/index-abc.css",
      "assets/plex-mono-abc.woff2",
      "assets/plex-mono-abc.woff",
      "assets/kdist-h2o-abc.bin",
      "assets/INDEX-ABC.JS",
    ].map((file) => {
      const request = resolveAppRequest(`app://hyperion/${file}`, "GET", rendererDir);
      return request.kind === "file" ? request.type : request.status;
    });
    expect(types).toEqual([
      "text/javascript",
      "text/javascript",
      "application/wasm",
      "text/css",
      "font/woff2",
      "font/woff",
      "application/octet-stream",
      "text/javascript",
    ]);
  });

  it("sends no Content-Security-Policy", async () => {
    const responses = await Promise.all([
      serve("app://hyperion/index.html"),
      serve("app://hyperion/assets/index-abc.js"),
      serve("app://hyperion/missing.js"),
      serve("app://hyperion/index.html", "POST"),
    ]);
    expect(responses.map((response) => response.headers.get("content-security-policy"))).toEqual([
      null,
      null,
      null,
      null,
    ]);
  });
});

describe("the scheme's registration and pages", () => {
  it("registers the brainstorm's privileges and the code cache", () => {
    expect(APP_CUSTOM_SCHEME).toEqual({
      scheme: "app",
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        stream: true,
        codeCache: true,
      },
    });
    expect(APP_ORIGIN).toBe("app://hyperion");
  });

  it("gives a dev server's page to an unpackaged client, and the scheme's to every other", () => {
    expect([
      pageUrlOf("index", "http://localhost:5173", false),
      pageUrlOf("index", undefined, false),
      pageUrlOf("index", "http://localhost:5173", true),
      pageUrlOf("index", undefined, true),
    ]).toEqual([
      "http://localhost:5173",
      "app://hyperion/index.html",
      "app://hyperion/index.html",
      "app://hyperion/index.html",
    ]);
  });

  it("gives the popout page at its path on the dev server, and as the scheme's file", () => {
    expect([
      pageUrlOf("popout", "http://localhost:5173", false),
      pageUrlOf("popout", undefined, false),
      pageUrlOf("popout", "http://localhost:5173", true),
      pageUrlOf("popout", undefined, true),
    ]).toEqual([
      "http://localhost:5173/popout.html",
      "app://hyperion/popout.html",
      "app://hyperion/popout.html",
      "app://hyperion/popout.html",
    ]);
  });
});
