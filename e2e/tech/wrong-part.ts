// The technician app served as Cloudflare serves it in the minutes of a release: where a part's file is not on the network,
// the app's page answers for it, for the browser to keep a year (packages/web-kit/headers.ts). A server of the test's own,
// since a browser keeps nothing in its cache on a page Playwright routes.

import { once } from "node:events";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, type Page, type Route } from "@playwright/test";
import * as techCopy from "../../apps/tech/src/content.ts";
import { PORTS } from "../../scripts/lib/local-stack.ts";
import { fakeTech } from "./fake-tech.ts";

const TECH = `http://127.0.0.1:${String(PORTS.tech)}`;
const KIT = "/assets/KitPart-";

/** One request as the fake API reads it from a page's route, answered on the wire. */
const routed = (request: IncomingMessage, response: ServerResponse): Route =>
  ({
    request: () => ({
      url: () => `${TECH}${request.url ?? "/"}`,
      method: () => request.method ?? "GET",
      headers: () => request.headers,
      postDataJSON: () => ({}),
    }),
    fulfill: ({ status = 200, json }: { status?: number; json?: unknown }) => {
      response.writeHead(status, { "Content-Type": "application/json" });
      response.end(json === undefined ? undefined : JSON.stringify(json));
      return Promise.resolve();
    },
  }) as unknown as Route;

/** The kit's part missing as the phone first asks for it, then there again, as after a release rolled back. */
export async function expectKitMends(page: Page): Promise<void> {
  let isGone = true;
  let answer: (route: Route) => unknown = () => undefined;
  const api = { route: (_path: string, handler: typeof answer) => Promise.resolve(void (answer = handler)) };
  await fakeTech(page, false, api as unknown as Page);
  const server = createServer((request, response) => {
    const path = request.url ?? "/";
    if (path.startsWith("/api/")) return void answer(routed(request, response));
    void (async () => {
      const isWrong = isGone && path.startsWith(KIT);
      const file = await fetch(`${TECH}${isWrong ? "/" : path}`);
      const kept = path.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache";
      const type = file.headers.get("Content-Type") ?? "";
      response.writeHead(file.status, {
        "Content-Type": type,
        "Cache-Control": kept,
        "X-Content-Type-Options": "nosniff",
      });
      response.end(Buffer.from(await file.arrayBuffer()));
    })();
  });
  await once(server.listen(0, "127.0.0.1"), "listening");
  try {
    const app = `http://tech.localhost:${String((server.address() as AddressInfo).port)}`;
    const held = page.getByRole("heading", { name: techCopy.kit.held.title });
    const failed = page.getByRole("alert").filter({ hasText: techCopy.kit.failed });
    await page.goto(app);
    await expect(page.getByRole("heading", { name: "3 jobs today" })).toBeVisible();
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null, undefined, { timeout: 30_000 });

    await page.goto(`${app}/kit`);
    await expect(failed).toBeVisible();
    isGone = false;
    await page.getByRole("button", { name: techCopy.kit.retry }).click();
    await expect(held).toBeVisible();

    // And by itself, with nothing pressed, as the app is next opened.
    await page.goto(`${app}/kit`);
    await expect(held).toBeVisible();
    await expect(failed).toHaveCount(0);
  } finally {
    server.closeAllConnections();
    server.close();
  }
}
