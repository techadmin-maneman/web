// A page's arrow and the phone's own Back both return to the page the client came from, whichever page opened it; only a
// page opened by a link of its own goes to the one it sits under. The tests read the seeded clients and change nothing:
// what those clients do not have is faked in the page alone.

import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import { fittedClient } from "./fitted.ts";
import { nextVisitClients } from "./next-visit.ts";
import { logIn } from "./signed-in.ts";
import * as appCopy from "../../apps/app/src/content.ts";
import { DISMISS } from "../../packages/ui/words.ts";

const arrow = (page: Page) => page.getByRole("link", { name: DISMISS.back, exact: true });

async function signedIn(page: Page, mobile: string): Promise<void> {
  await logIn(page, mobile);
  await page.getByRole("navigation", { name: appCopy.shell.tabsLabel }).waitFor();
}

/** An answer of the API's own, changed before the page reads it, from the next page load on. */
async function answered(page: Page, path: string, change: (body: Record<string, unknown>) => Record<string, unknown>) {
  const body = await page.evaluate(
    async (from) => (await fetch(from)).json() as Promise<Record<string, unknown>>,
    path,
  );
  await page.route(`**${path}`, (route) =>
    route.request().method() === "GET" ? route.fulfill({ json: change(body) }) : route.fallback(),
  );
}

/** From `path`, opens the page `link` leads to and comes back, by the arrow and then by the phone. */
async function returns(page: Page, path: string, link: Locator, opens: RegExp): Promise<void> {
  for (const back of [() => arrow(page).click(), () => page.goBack()]) {
    await page.goto(path);
    await link.click();
    await expect(page).toHaveURL(opens);
    await expect(arrow(page)).toBeVisible();
    await back();
    await expect(page).toHaveURL((url) => url.pathname === path);
    await expect(link).toBeVisible();
  }
}

test("from Home: the four compared, before the first fit", async ({ page }) => {
  await signedIn(page, nextVisitClients().firstFit.mobile);
  await returns(page, "/", page.getByRole("link", { name: appCopy.hairSystems.compare }), /\/hair-patches$/);
});

test("from Home: an address to add, and an issue to report", async ({ page }) => {
  await signedIn(page, fittedClient().mobile);
  const main = page.getByRole("main");
  await returns(page, "/", main.locator('a[href="/profile/address"]'), /\/profile\/address$/);
  await returns(page, "/", page.getByRole("link", { name: appCopy.home.rows.report }), /\/visits\/issues\/new$/);
});

test("from Profile: the hair patch worn; from its page, the visit it was fitted at", async ({ page }) => {
  const client = fittedClient();
  await signedIn(page, client.mobile);
  await answered(page, "/api/me", (me) => ({
    ...me,
    hair_system: {
      package: "essential",
      name: "Mane Man Essential",
      fitted_on: client.firstFit.date,
      replace_after_months: 6,
      due_on: client.piece.due,
      replacement_opens_on: `${client.piece.due.slice(0, 7)}-01`,
      last_service_on: null,
      next_service_on: null,
    },
  }));
  const worn = page.getByRole("link", { name: appCopy.profileMenu.hairSystem });
  await returns(page, "/profile", worn, /\/hair-patch$/);
  const fitting = page.getByRole("link", { name: appCopy.hairSystems.fittingVisit });
  await returns(page, "/hair-patch", fitting, new RegExp(`/visits/${client.firstFit.id}$`));
});

test("from a visit: its guarantee, its rating and its own link, each to a report", async ({ page }) => {
  const { firstFit, mobile } = fittedClient();
  await signedIn(page, mobile);
  await answered(page, `/api/visits/${firstFit.id}`, (visit) => ({
    ...visit,
    guarantee_until: "2099-01-01",
    rating: { stars: 2, at: "2026-10-01T06:00:00.000Z", low: true },
    rateable: false,
  }));
  const path = `/visits/${firstFit.id}`;
  for (const name of [
    appCopy.visits.detail.notRight,
    appCopy.visits.detail.rating.report,
    appCopy.issues.page.reportVisit,
  ]) {
    await returns(page, path, page.getByRole("link", { name, exact: true }), /\/visits\/issues\/new\?/);
  }
});

test("from Notifications, a visit credited in Payments, and an issue: the visit each names", async ({ page }) => {
  const { mobile, service } = fittedClient();
  await signedIn(page, mobile);
  const at = "2026-10-01T06:00:00.000Z";
  await page.route("**/api/me/alerts", (route) =>
    route.fulfill({
      json: {
        alerts: [{ id: "a1", kind: "visit_reminder", visit_id: service.id, update: null, at, read: true }],
        push_key: null,
      },
    }),
  );
  await answered(page, "/api/payments", (body) => ({
    ...body,
    credits: [
      {
        id: "c1",
        date: service.date,
        event: "used",
        visits: -1,
        visit: { id: service.id, date: service.date, type: "service" },
        source: null,
        referral_side: null,
        no_show: null,
      },
    ],
  }));
  await answered(page, "/api/me/problems", () => ({
    issues: [
      {
        kind: "report",
        id: "p1",
        reference: "MM-ISS-9900",
        category: "itching",
        state: "open",
        raised_at: at,
        visit_id: service.id,
        text: "It itches along the hairline.",
        photos: 0,
        events: [{ at, kind: "you", name: null, text: "It itches along the hairline." }],
      },
    ],
  }));
  const visit = page.getByRole("main").locator(`a[href="/visits/${service.id}"]`);
  for (const path of ["/alerts", "/profile/payments", "/visits/issues/MM-ISS-9900"]) {
    await returns(page, path, visit, new RegExp(`/visits/${service.id}$`));
  }
});

test("opened by its own link, a page goes to the one it sits under, and never out of the app", async ({ page }) => {
  const { mobile, service } = fittedClient();
  await signedIn(page, mobile);
  await page.goto(`/visits/${service.id}`);
  await arrow(page).click();
  await expect(page).toHaveURL(/\/visits$/);
});

test("steps back after a reload two pages in", async ({ page }) => {
  await signedIn(page, fittedClient().mobile);
  await page.goto("/");
  await page.getByRole("link", { name: appCopy.home.rows.report }).click();
  await expect(page).toHaveURL(/\/visits\/issues\/new$/);
  await page.reload();
  await arrow(page).click();
  await expect(page).toHaveURL((url) => url.pathname === "/");
});
