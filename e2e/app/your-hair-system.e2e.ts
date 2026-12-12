// Home's hair system, its own page, the four compared (apps/app/src/home/HairSystemBlock.tsx, HairSystemScreen.tsx,
// HairSystemsScreen.tsx), and the alerts under the bell (apps/app/src/alerts/AlertsScreen.tsx). The fitted client's
// Home is answered with the hair system they wear and an alert unread; each answer is held to the API's contract.

import type { Page } from "@playwright/test";
import { expect, expectUsage, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { fittedClient } from "./fitted.ts";
import { logIn, signIn } from "./signed-in.ts";
import * as appCopy from "../../apps/app/src/content.ts";
import { rupees } from "../../packages/web-kit/money.ts";
import { RANGE } from "../../packages/web-kit/range.ts";
import { assertInContract } from "../contract.ts";

/** Home, with the hair system fitted at the first fit and one alert unread. */
async function wearing(page: Page): Promise<{ next: string }> {
  const client = fittedClient();
  await logIn(page, client.mobile);
  await expect(page.getByRole("heading", { level: 2, name: appCopy.home.next.label })).toBeVisible();
  const me = await page.evaluate(
    async () => (await fetch("/api/me")).json() as Promise<{ next_visit: { id: string } }>,
  );
  const worn = {
    package: "essential",
    name: "Mane Man Essential",
    fitted_on: client.firstFit.date,
    replace_after_months: 6,
    due_on: client.piece.due,
    replacement_opens_on: `${client.piece.due.slice(0, 7)}-01`,
  };
  await page.route("**/api/me", (route) => route.fulfill({ json: { ...me, hair_system: worn, alerts_unread: 1 } }));
  await page.reload();
  return { next: me.next_visit.id };
}

test("Home shows the hair system worn, its own page every one worn, and the four compared", async ({ page }) => {
  await wearing(page);
  const copy = appCopy.hairSystems;
  await expect(page.getByRole("heading", { level: 2, name: appCopy.home.hairSystem.title })).toBeVisible();
  await expect(page.getByText(/^Month \d\sof 6$/)).toBeVisible();

  await page.getByRole("link", { name: appCopy.home.hairSystem.history }).click();
  await expect(page.getByRole("heading", { level: 1, name: appCopy.titles.hairSystem })).toBeVisible();
  await expect(page.getByText(copy.wearing)).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: "Mane Man Essential" })).toBeVisible();
  // The first fit fitted it, from its day to now.
  await expect(page.getByRole("link", { name: copy.fittingVisit })).toHaveAttribute(
    "href",
    `/visits/${fittedClient().firstFit.id}`,
  );
  expect(await axeViolations(page)).toEqual([]);

  await page.getByRole("link", { name: copy.compare }).click();
  await expect(page.getByRole("heading", { level: 1, name: appCopy.titles.hairSystems })).toBeVisible();
  const essential = page.getByRole("article", { name: "Mane Man Essential" });
  await expect(essential.getByText(copy.wearing)).toBeVisible();
  // A fitted client is priced: the replacement in its parts, and GST said once (ADR 0361).
  const { packages } = await page.evaluate(
    async () =>
      (await fetch("/api/packages")).json() as Promise<{
        packages: {
          code: string;
          replacement_parts: { hair_system: { amount: number }; service_visit: { amount: number } } | null;
        }[];
      }>,
  );
  const replacing = packages.find((each) => each.code === "essential")?.replacement_parts ?? null;
  expect(replacing).not.toBeNull();
  const line = copy.parts(rupees(replacing?.hair_system.amount ?? 0), rupees(replacing?.service_visit.amount ?? 0));
  await expect(essential.getByText(line, { exact: true })).toBeVisible();
  await expect(essential.getByText(copy.every(30), { exact: true })).toBeVisible();
  await expect(essential.getByText(appCopy.includingGst, { exact: true })).toHaveCount(0);
  await expect(page.getByText(appCopy.pricesIncludeGst)).toHaveCount(1);
  expect(await axeViolations(page)).toEqual([]);
});

// No price before the consultation, from the API itself (ADR 0361); and the range's three points on each of its own.
test("a lead compares the four with no price, quoted at the consultation, each with its three points", async ({
  page,
}) => {
  await signIn(page);
  const copy = appCopy.hairSystems;
  const real = await page.evaluate(
    async () => (await fetch("/api/packages")).json() as Promise<{ packages: { code: string; first_fit: unknown }[] }>,
  );
  expect(real.packages.length).toBeGreaterThan(0);
  expect(real.packages.every((each) => each.first_fit === null)).toBe(true);
  // The range's own codes, which the local database's packages do not use.
  const ranged = {
    packages: real.packages.map((each, at) => ({ ...each, code: RANGE[at]?.code ?? each.code })),
  };
  assertInContract("client", "GET", "/api/packages", 200, ranged);
  await page.route("**/api/packages", (route) => route.fulfill({ json: ranged }));
  await page.goto("/hair-patches");
  await expect(page.getByText(`${copy.lede} ${copy.ledeUnpriced}`, { exact: true })).toBeVisible();
  await expect(page.getByText(/Rs\./)).toHaveCount(0);
  await expect(page.getByText(appCopy.pricesIncludeGst)).toHaveCount(0);
  const first = page.getByRole("article").first();
  await expect(first.getByRole("listitem")).toHaveText(copy.points(RANGE[0].facts));
  expect(await axeViolations(page)).toEqual([]);
});

test("Your hair system gives its service visit's price", async ({ page }) => {
  await wearing(page);
  const me = await page.evaluate(
    async () => (await fetch("/api/me")).json() as Promise<{ booking: { services: { type: string; tier: string }[] } }>,
  );
  const price = { amount: 236_000, amount_ex_gst: 200_000, gst_percent: 18 };
  const essential = {
    type: "service",
    tier: "essential",
    name: "Service visit",
    description: null,
    minutes: 90,
    price,
    parts: null,
  };
  const others = me.booking.services.filter((each) => !(each.type === "service" && each.tier === "essential"));
  const body = { ...me, booking: { ...me.booking, services: [...others, essential] } };
  assertInContract("client", "GET", "/api/me", 200, body);
  await page.unroute("**/api/me");
  await page.route("**/api/me", (route) => route.fulfill({ json: body }));
  await page.goto("/hair-patch");
  await expect(page.getByText(appCopy.hairSystems.perVisit(rupees(236_000)), { exact: true })).toBeVisible();
});

test("the bell counts the alerts unread, and the inbox opens what each is about, marking them read", async ({
  page,
  usage,
}) => {
  const { next } = await wearing(page);
  const alerts = [
    { id: "a1", kind: "visit_reminder", visit_id: next, update: null, at: new Date().toISOString(), read: false },
    { id: "a2", kind: "payment_receipt", visit_id: null, update: null, at: "2026-10-01T06:00:00.000Z", read: true },
  ];
  let read = false;
  await page.route("**/api/me/alerts", (route) => route.fulfill({ json: { alerts, push_key: null } }));
  await page.route("**/api/me/alerts/read", async (route) => {
    read = true;
    await route.fulfill({ status: 204 });
  });

  await page.getByRole("link", { name: appCopy.shell.alerts(1) }).click();
  await expect(page.getByRole("heading", { level: 1, name: appCopy.titles.alerts })).toBeVisible();
  const today = page.getByRole("region", { name: appCopy.alerts.today });
  await expect(today.getByText(appCopy.ALERTS.visit_reminder?.title ?? "")).toBeVisible();
  await expect(today.getByText(appCopy.alerts.unread)).toBeVisible();
  const earlier = page.getByRole("region", { name: appCopy.alerts.earlier });
  await expect(earlier.getByText(appCopy.ALERTS.payment_receipt?.title ?? "")).toBeVisible();
  await expect.poll(() => read).toBe(true);
  expect(await axeViolations(page)).toEqual([]);

  await today.getByRole("link").first().click();
  await expect(page).toHaveURL(new RegExp(`/visits/${next}$`));
  await expectUsage(usage, ["alert_opened"]);
});

// "Caring for your hair patch" filled its line on a narrow phone, and its mark stood alone on the next.
test("keeps an unread alert's mark beside its title's last word, at any width", async ({ page }) => {
  await wearing(page);
  const kinds = ["recall_notice", "fit_aftercare", "first_check_in"] as const;
  const alerts = kinds.map((kind) => ({
    id: kind,
    kind,
    visit_id: null,
    update: null,
    at: new Date().toISOString(),
    read: false,
  }));
  await page.route("**/api/me/alerts", (route) => route.fulfill({ json: { alerts, push_key: null } }));
  await page.route("**/api/me/alerts/read", (route) => route.fulfill({ status: 204 }));
  await page.getByRole("link", { name: appCopy.shell.alerts(1) }).click();
  const today = page.getByRole("region", { name: appCopy.alerts.today });
  await expect(today.getByRole("listitem")).toHaveCount(kinds.length);

  for (let width = 200; width <= 420; width += 4) {
    await page.setViewportSize({ width, height: 844 });
    const alone = await today.getByText(appCopy.alerts.unread).evaluateAll((hidden) =>
      hidden.flatMap((words) => {
        const mark = words.parentElement?.getBoundingClientRect();
        const title = words.closest("li")?.querySelector("a span span") ?? null;
        if (mark === undefined || title === null) return ["not drawn"];
        const texts = document.createTreeWalker(title, NodeFilter.SHOW_TEXT);
        const beside = [];
        while (texts.nextNode() !== null) {
          if (words.contains(texts.currentNode)) continue;
          const range = document.createRange();
          range.selectNodeContents(texts.currentNode);
          beside.push(
            ...[...range.getClientRects()].filter((line) => line.top < mark.bottom && line.bottom > mark.top),
          );
        }
        return beside.length === 0 ? [title.textContent] : [];
      }),
    );
    expect(alone, `at ${String(width)} px`).toEqual([]);
  }
});
