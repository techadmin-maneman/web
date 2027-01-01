// Which Home the phone keeps, in the browser with the real service worker (apps/app/sw/sw.ts): an answer asked for
// before the client signed out, or before what they just did, comes late and is not kept over it. Every order of answers,
// presses and openings is tried in test/dom/app-home-drawn.test.ts, on a phone's cache made for the test.

import { createServer, request, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import type { Page } from "@playwright/test";
import { PORTS } from "../../scripts/lib/local-stack.ts";
import { expect, test as base } from "../support.ts";
import { loggedIn } from "./profile-fixtures.ts";
import * as appCopy from "../../apps/app/src/content.ts";

const HOME = "/api/me";
const HOST = `app.localhost:${String(PORTS.app)}`;

/** The network between the phone and the app's server. */
interface Network {
  readonly origin: string;
  /** The API answers the next Home at once, and its answer waits on its way. The ones after it go through. */
  readonly holdNextHome: () => void;
  readonly isHolding: () => boolean;
  /** Sends the held answer on, and waits until it is sent. */
  readonly letGo: () => Promise<void>;
}

/** The app's server's answer to a request, asked for on the app's own host. */
function answered(asked: IncomingMessage): Promise<{ readonly from: IncomingMessage; readonly body: Buffer }> {
  return new Promise((resolve, reject) => {
    const headers = { ...asked.headers, host: HOST };
    if (headers.origin !== undefined) headers.origin = `http://${HOST}`;
    const { method, url } = asked;
    const onward = request({ host: "127.0.0.1", port: PORTS.app, path: url, method, headers }, (from) => {
      const parts: Buffer[] = [];
      from.on("data", (part: Buffer) => parts.push(part));
      from.on("end", () => {
        resolve({ from, body: Buffer.concat(parts) });
      });
    });
    onward.on("error", reject);
    asked.pipe(onward);
  });
}

/**
 * A server of the test's own and no route of Playwright's: with any route set, Playwright turns off the browser's cache,
 * where Chromium holds a second read of an address behind one not yet answered.
 */
const test = base.extend<{ network: Network }>({
  network: async ({ browserName: _ }, use) => {
    let holdsNext = false;
    let held: (() => Promise<void>) | null = null;
    const server = createServer((asked, res) => {
      const isHeld = holdsNext && asked.url === HOME;
      if (isHeld) holdsNext = false;
      answered(asked).then(
        ({ from, body }) => {
          const send = () =>
            new Promise<void>((sent) => {
              delete from.headers["transfer-encoding"];
              res.writeHead(from.statusCode ?? 502, from.headers).end(body, sent);
            });
          if (isHeld) held = send;
          else void send();
        },
        () => res.destroy(),
      );
    });
    await new Promise<void>((ready) => {
      server.listen(0, "127.0.0.1", ready);
    });
    await use({
      origin: `http://app.localhost:${String((server.address() as AddressInfo).port)}`,
      holdNextHome: () => {
        holdsNext = true;
      },
      isHolding: () => held !== null,
      letGo: async () => {
        await held?.();
      },
    });
    server.closeAllConnections();
    server.close();
  },
  baseURL: async ({ network }, use) => {
    await use(network.origin);
  },
});

test.use({ serviceWorkers: "allow" });

/** Whether the client is measured, as the Home kept on the phone has it; null with none kept. */
function keptMeasured(page: Page): Promise<boolean | null> {
  return page.evaluate(async (path) => {
    const kept = await caches.match(path);
    return kept === undefined ? null : ((await kept.json()) as { usage_measured: boolean }).usage_measured;
  }, HOME);
}

/** Home kept by the service worker, then read again, as when the connection comes back, with that answer held. */
async function keptAndReadAgain(page: Page, network: Network): Promise<void> {
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  // The login's stand-in for Turnstile (e2e/support.ts) is done with, and the browser has its cache back.
  await page.unrouteAll();
  await page.context().unrouteAll();
  await page.reload();
  // Drawn, so the app hears the connection come back; the Home kept before the page was loaded again says nothing of it.
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect.poll(() => keptMeasured(page)).toBe(true);
  network.holdNextHome();
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect.poll(network.isHolding).toBe(true);
}

test("signed out with Home on its way, the app opens with no signal on the login", async ({ page, network }) => {
  await loggedIn(page);
  await keptAndReadAgain(page, network);

  await page.getByRole("button", { name: appCopy.profile.logout }).click();
  const login = page.getByRole("heading", { level: 1, name: appCopy.login.mobile.title });
  await expect(login).toBeVisible();
  await network.letGo();

  await page.context().setOffline(true);
  await page.goto("/");
  await expect(login).toBeVisible();
  expect(await keptMeasured(page)).toBeNull();
});

test("measurement turned off with Home on its way is kept as off at once, and stays off", async ({ page, network }) => {
  await loggedIn(page, "privacy");
  await keptAndReadAgain(page, network);

  const measured = page.getByRole("switch", { name: appCopy.profile.usage.name });
  await measured.click();
  await expect(measured).toHaveAttribute("aria-checked", "false");
  // Read again though the older read has no answer yet.
  await expect.poll(() => keptMeasured(page)).toBe(false);
  await network.letGo();

  await page.context().setOffline(true);
  await page.goto("/");
  await expect(page.getByRole("status").filter({ hasText: appCopy.states.offline })).toBeVisible();
  await expect(page.getByRole("heading", { name: appCopy.home.consultation.label })).toBeVisible();
  expect(await keptMeasured(page)).toBe(false);
});

/** Every load of the page from here on, by its address. */
function loadsOf(page: Page): string[] {
  const loads: string[] = [];
  page.on("domcontentloaded", () => loads.push(new URL(page.url()).pathname));
  return loads;
}

test("another window's log out loads this one afresh on the login, once, with no signal too", async ({ page }) => {
  await loggedIn(page, "account");
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await page.getByRole("button", { name: appCopy.profile.change.start }).click();
  const typed = page.getByRole("textbox", { name: appCopy.profile.change.newNumber });
  await typed.fill("98");
  const other = await page.context().newPage();
  await other.goto("/profile");
  await expect(other.getByRole("button", { name: appCopy.profile.logout })).toBeVisible();
  const loads = loadsOf(page);
  await page.context().setOffline(true);
  // The mark as Log out writes it (apps/app/src/lib/signed-out.ts), pressed there just before the signal went.
  await other.evaluate(() => {
    localStorage.setItem("mm-app-signed-out", "owed:1");
  });

  await expect(page.getByRole("heading", { level: 1, name: appCopy.login.mobile.title })).toBeVisible();
  await expect(page.getByRole("textbox")).toHaveValue("");
  await page.bringToFront();
  await page.evaluate(() => window.dispatchEvent(new Event("storage")));
  await expect(page.getByRole("heading", { level: 1, name: appCopy.login.mobile.title })).toBeVisible();
  expect(loads).toEqual(["/"]);
});

test("the next person signed in in another window has this one loaded afresh on their Home", async ({ page }) => {
  await loggedIn(page, "account");
  const other = await page.context().newPage();
  await other.goto("/profile");
  await other.getByRole("button", { name: appCopy.profile.logout }).click();
  await expect(page.getByRole("heading", { level: 1, name: appCopy.login.mobile.title })).toBeVisible();
  const mobile = await loggedIn(other, "account");
  const masked = `${mobile.slice(0, 2)}xxx\u00a0x${mobile.slice(-4)}`;
  await expect(other.getByText(masked)).toBeVisible();
  await expect(page.getByRole("link", { name: appCopy.titles.profile })).toBeVisible();
  await page.goto("/profile/account");
  await expect(page.getByText(masked)).toBeVisible();
});
