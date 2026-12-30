// What the technician app's first script holds (docs/decisions/0462-one-sheet-one-drawer-one-menu.md): the SOS with its
// sheet, which is said and can be held again whatever else of the app does not load, the sign-in too. The rest comes
// behind the sign-in, so whoever signs in waits for nothing more.

import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import { LOCAL_LOGIN_CODE } from "../../scripts/lib/local-stack.ts";
import * as techCopy from "../../apps/tech/src/content.ts";
import { fakeTech, type Fake } from "./fake-tech.ts";
import { JOB_ID, ME } from "./fixtures.ts";

const { safety } = techCopy;
const sheet = (page: Page) => page.getByRole("dialog", { name: safety.title });
const failed = (page: Page) => sheet(page).getByRole("alert").filter({ hasText: safety.failed });

/** An SOS the phone marked and nobody answered for, as the app was closed on it. */
const markUnsent = (page: Page) =>
  page.addInitScript(
    (mark) => {
      if (localStorage.getItem("mm-tech-unsent-sos") === null)
        localStorage.setItem("mm-tech-unsent-sos", JSON.stringify(mark));
    },
    { at: new Date().toISOString(), job_id: JOB_ID, technician_id: ME.id, place: null, read: false },
  );

/** Every script but the two the page names is refused, as on a signal that goes while the app opens. */
async function onlyTheFirst(page: Page): Promise<string[]> {
  const refused: string[] = [];
  const named = readFileSync("apps/tech/dist/local/index.html", "utf8");
  await page.route("**/assets/*.js", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (named.includes(path)) return route.fallback();
    refused.push(path);
    return route.abort("internetdisconnected");
  });
  return refused;
}

for (const [where, signedIn] of [
  ["signed in", true],
  ["at the sign-in", false],
] as const) {
  test(`an SOS that did not go is said ${where}, where nothing else of the app loads`, async ({ page }) => {
    const fake: Fake = await fakeTech(page);
    fake.signedIn = signedIn;
    await markUnsent(page);
    const refused = await onlyTheFirst(page);
    await page.goto("/");
    await expect(failed(page)).toContainText(/Not sent, \d{1,2}:\d{2}\s[ap]m/);
    await expect(sheet(page).getByRole("link", { name: safety.call112 })).toBeVisible();
    await expect.poll(() => refused.length).toBeGreaterThan(0);
    await expect(failed(page)).toBeVisible();

    if (!signedIn) return;
    await page.getByRole("button", { name: new RegExp(`^${safety.sos}`) }).hover();
    await page.mouse.down();
    await page.waitForTimeout(3400);
    await page.mouse.up();
    await expect(sheet(page)).toContainText(safety.sentBody);
    expect(fake.writes.find((write) => write.path === "/api/tech/sos")?.body).toMatchObject({ job_id: JOB_ID });
  });
}

test("the rest comes behind the sign-in, and whoever signs in waits for nothing more", async ({ page }) => {
  const fake = await fakeTech(page);
  fake.signedIn = false;
  const rest = page.waitForResponse("**/assets/SignedIn-*.js");
  await page.goto("/");
  await page.getByRole("textbox", { name: techCopy.signIn.mobileLabel }).fill("9811000000");
  await (await rest).finished();
  await onlyTheFirst(page);
  await page.getByRole("button", { name: techCopy.signIn.sendCode }).click();
  await page.getByRole("textbox", { name: techCopy.signIn.codeLabel }).fill(LOCAL_LOGIN_CODE);
  await expect(page.getByRole("heading", { name: "3 jobs today" })).toBeVisible();
});
