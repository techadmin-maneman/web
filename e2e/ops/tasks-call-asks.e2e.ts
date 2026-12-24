// Whether our assistant calls a number nobody has proved, decided on Tasks: on the task's row, in its drawer, on a phone
// and on the client's page (apps/ops/src/tasks/AskStep.tsx, docs/decisions/0446-who-may-be-called.md). Every name is
// made up.

import type { Locator, Page } from "@playwright/test";
import { axeViolations } from "../a11y.ts";
import { expect, test } from "../support.ts";
import { CLIENT, fails, json, type Answer } from "./fixtures.ts";
import { ASK, asking, ASKS, DECIDE, ROHIT, ROHITS, VIKRAM, type Stands } from "./fixtures/call-asks.ts";
import { holding } from "./fixtures/whoami.ts";
import { detail, list, NO_ALERTS, open, row, rows } from "./tasks-fixtures.ts";
import { openClient, openTasks } from "./clients-fixtures.ts";
import { tasks } from "../../apps/ops/src/content.ts";
import { callAsks as copy } from "../../apps/ops/src/content/call-asks.ts";
import { said } from "../../apps/ops/src/content/said.ts";
import { channelNamed } from "../../src/policy/channels.ts";

const KARAN = "karan.bedi@maneman.test";
const MINE = "ops@localhost";
const META = channelNamed("meta_ads");

const callOf = (within: Page | Locator, who: string) =>
  within.getByRole("button", { name: copy.callLabel(who), exact: true });
const dontCallOf = (within: Page | Locator, who: string) =>
  within.getByRole("button", { name: copy.dontCallLabel(who), exact: true });

/** Where a part is on the page, whole pixels. */
async function boxOf(part: Locator) {
  const box = await part.boundingBox();
  if (box === null) throw new Error("not on the page");
  return { top: Math.round(box.y), height: Math.round(box.height), width: Math.round(box.width) };
}

test("sends one yes from a row, however often it is pressed, and the task goes", async ({ page }) => {
  let answered = (): void => undefined;
  const until = new Promise<void>((done) => (answered = done));
  const api = asking();
  await open(page, ASKS, NO_ALERTS, {
    ...api.answers,
    [DECIDE]: api.stands({ outcome: "call", decided_by: MINE }, until),
  });
  const rohit = row(page, ROHIT.name);
  await expect(rohit).toContainText(tasks.subs.call_this_number(META));
  await expect(rohit).toContainText("New lead, First call");
  await expect(callOf(rohit, ROHIT.name)).toBeVisible();
  const before = await boxOf(rohit);
  await callOf(rohit, ROHIT.name).dblclick();
  await expect(callOf(rohit, ROHIT.name)).toBeDisabled();
  await expect(dontCallOf(rohit, ROHIT.name)).toBeDisabled();
  expect(await boxOf(rohit)).toEqual(before);
  answered();
  await expect(rohit).toHaveCount(0);
  await expect(row(page, VIKRAM.name)).toBeVisible();
  expect(api.sent).toEqual([{ decision: "call" }]);
});

test("shows in the drawer what one decides by, and sends a no from it", async ({ page }) => {
  const api = asking();
  await open(page, ASKS, NO_ALERTS, {
    ...api.answers,
    [DECIDE]: api.stands({ outcome: "dont_call", decided_by: MINE }),
  });
  const drawer = await detail(page, ROHIT.name);
  const factOf = (term: string) =>
    drawer
      .getByRole("term")
      .filter({ hasText: new RegExp(`^${term}$`) })
      .locator("+ dd");
  await expect(factOf(copy.rows.number)).toHaveText(/not\u00a0proved$/);
  await expect(factOf(copy.rows.from)).toHaveText(`${META}, Gurgaon hair patch`);
  await expect(factOf(copy.rows.left)).toHaveText("Today, 9:35 am, on the booking form");
  await expect(factOf(copy.rows.pincode)).toHaveText("122002, Gurgaon");
  await expect(factOf(copy.rows.flow).getByRole("link", { name: "New lead, First call" })).toHaveAttribute(
    "href",
    /\/settings\/flows\/new_lead#first_call$/,
  );
  await expect(drawer.getByText("Would you like a free demo at home?")).toBeVisible();
  await drawer.getByText(said.languages.hi, { exact: true }).click();
  await expect(drawer.locator("[lang=hi]")).toContainText("घर पर मुफ़्त डेमो");
  expect(await axeViolations(page)).toEqual([]);
  await drawer.getByRole("button", { name: copy.dontCall, exact: true }).click();
  await expect(drawer).toHaveCount(0);
  await expect(row(page, ROHIT.name)).toHaveCount(0);
  expect(api.sent).toEqual([{ decision: "dont_call" }]);
});

test("says who decided first and what, where the two were, and moves no other row", async ({ page }) => {
  const api = asking();
  await open(page, ASKS, NO_ALERTS, {
    ...api.answers,
    [DECIDE]: api.stands({ outcome: "dont_call", decided_by: KARAN }),
  });
  const rohit = row(page, ROHIT.name);
  const vikram = row(page, VIKRAM.name);
  await expect(callOf(vikram, VIKRAM.name)).toBeVisible();
  const before = [await boxOf(rohit), await boxOf(vikram)];
  await callOf(rohit, ROHIT.name).click();
  await expect(rohit).toContainText(copy.first("Karan", "dont_call"));
  await expect(callOf(rohit, ROHIT.name)).toHaveCount(0);
  await expect(dontCallOf(rohit, ROHIT.name)).toHaveCount(0);
  await expect(rohit.locator("th button")).toBeFocused();
  expect([await boxOf(rohit), await boxOf(vikram)]).toEqual(before);
  // Opened after, it says so in full, with nothing left to do with it.
  const drawer = await detail(page, ROHIT.name);
  await expect(drawer.getByRole("status")).toHaveText(copy.first("Karan Bedi", "dont_call"));
  await expect(drawer.getByRole("button", { name: copy.call, exact: true })).toHaveCount(0);
  await expect(drawer.getByRole("button", { name: tasks.owner.give })).toHaveCount(0);
});

/** How far the middle of `words` is from the middle of what holds them, in pixels. */
const offMiddle = async (words: Locator, holder: Locator) => {
  const [inner, outer] = [await words.boundingBox(), await holder.boundingBox()];
  if (inner === null || outer === null) throw new Error("not on the page");
  return Math.abs(inner.y + inner.height / 2 - (outer.y + outer.height / 2));
};

for (const outcome of ["dont_call", "let_go"] as const)
  test(`stands why it was too late in the middle of its row: ${outcome}`, async ({ page }) => {
    const api = asking();
    const decided_by = outcome === "let_go" ? null : KARAN;
    await open(page, ASKS, NO_ALERTS, { ...api.answers, [DECIDE]: api.stands({ outcome, decided_by }) });
    const rohit = row(page, ROHIT.name);
    await callOf(rohit, ROHIT.name).click();
    const words = rohit.getByText(outcome === "let_go" ? copy.ended.let_go : copy.first("Karan", outcome));
    await expect(words).toBeVisible();
    expect(await offMiddle(words, rohit)).toBeLessThanOrEqual(1.5);
  });

test("takes an answer that stands as theirs, though who is signed in is not read yet", async ({ page }) => {
  const api = asking();
  let read: () => void = () => undefined;
  const until = new Promise<void>((resolve) => (read = resolve));
  await open(page, ASKS, NO_ALERTS, {
    ...api.answers,
    "GET /api/whoami": async (route) => {
      await until;
      await holding("admin")(route);
    },
    [DECIDE]: api.stands({ outcome: "call", decided_by: MINE }),
  });
  await callOf(list(page), ROHIT.name).click();
  await expect(row(page, ROHIT.name)).toHaveCount(0);
  read();
});

const OVER: readonly { reply: Stands | "not_found"; words: string }[] = [
  { reply: { outcome: "proved", decided_by: null }, words: copy.ended.proved },
  { reply: { outcome: "stopped", decided_by: null }, words: copy.ended.stopped },
  { reply: { outcome: "passed", decided_by: null }, words: copy.ended.passed },
  { reply: { outcome: "let_go", decided_by: null }, words: copy.ended.let_go },
  { reply: "not_found", words: copy.ended.let_go },
  { reply: { outcome: "call", decided_by: MINE }, words: copy.first(copy.you, "call") },
];

for (const { reply, words } of OVER) {
  const how = reply === "not_found" ? reply : reply.outcome;
  test(`says why nothing was left to decide: ${how}`, async ({ page }) => {
    const api = asking();
    await open(page, ASKS, NO_ALERTS, { ...api.answers, [DECIDE]: api.stands(reply) });
    const before = await boxOf(row(page, ROHIT.name));
    const drawer = await detail(page, ROHIT.name);
    await drawer.getByRole("button", { name: copy.dontCall, exact: true }).click();
    await expect(drawer.getByRole("status")).toHaveText(words);
    await expect(drawer.getByRole("button", { name: copy.dontCall, exact: true })).toHaveCount(0);
    await expect(drawer).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(drawer).toHaveCount(0);
    await expect(row(page, ROHIT.name)).toContainText(words);
    expect(await boxOf(row(page, ROHIT.name))).toEqual(before);
  });
}

test("keeps both answers after one that did not get through, and says so", async ({ page }) => {
  const api = asking();
  let cut = true;
  await open(page, ASKS, NO_ALERTS, {
    ...api.answers,
    [DECIDE]: (route) =>
      cut ? route.abort("connectionreset") : api.stands({ outcome: "call", decided_by: MINE })(route),
  });
  const rohit = row(page, ROHIT.name);
  const before = await boxOf(rohit);
  await callOf(rohit, ROHIT.name).click();
  await expect(rohit.getByRole("alert")).toHaveText(copy.errors.unknown);
  await expect(callOf(rohit, ROHIT.name)).toBeEnabled();
  expect(await boxOf(rohit)).toEqual(before);
  cut = false;
  await callOf(rohit, ROHIT.name).click();
  await expect(rohit).toHaveCount(0);
});

const REFUSALS = {
  "the server fails": [fails(500, "internal_error"), copy.errors.unknown],
  "a Wi-Fi's own page answers": [
    (route) => route.fulfill({ contentType: "text/html", body: "<p>Sign in</p>" }),
    copy.errors.offline,
  ],
  "their access has changed": [fails(403, "not_permitted"), copy.errors.not_permitted],
} satisfies Record<string, [Answer, string]>;

/** Whether `words` stand over a button, or over what is written in `cell`, its empty room left out. */
const covers = async (words: Locator, cell: Locator) => {
  const said = await words.boundingBox();
  if (said === null) throw new Error("not on the page");
  const written = await cell.evaluate((node) => {
    const range = document.createRange();
    if (node instanceof HTMLButtonElement) range.selectNode(node);
    else range.selectNodeContents(node);
    const { left, right, top, bottom } = range.getBoundingClientRect();
    return { left, right, top, bottom };
  });
  const across = said.x < written.right && said.x + said.width > written.left;
  return across && said.y < written.bottom && said.y + said.height > written.top;
};

/** A row's own cells but its last: what it is, who, when it is due and whom it is assigned to. */
const cellsOf = (listed: Locator) => listed.locator("th[scope=row], td:not(:first-child):not(:last-child)").all();

for (const width of [1280, 1100, 1024])
  for (const [how, reply, words] of [
    ["refused", fails(403, "not_permitted"), copy.errors.not_permitted],
    ["too late", asking().stands({ outcome: "stopped", decided_by: null }), copy.ended.stopped],
  ] as const)
    test(`says it under the row's own words on a narrower desk: ${how}, at ${String(width)}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await open(page, ASKS, NO_ALERTS, { ...asking().answers, [DECIDE]: reply });
      const rohit = row(page, ROHIT.name);
      const before = [await boxOf(rohit), await boxOf(row(page, VIKRAM.name))];
      await callOf(rohit, ROHIT.name).click();
      const said = rohit.getByText(words, { exact: true });
      await expect(said).toBeVisible();
      expect([await boxOf(rohit), await boxOf(row(page, VIKRAM.name))]).toEqual(before);
      for (const cell of await cellsOf(rohit)) expect(await covers(said, cell)).toBe(false);
      for (const button of await rohit.locator("td:last-child button").all())
        expect(await covers(said, button)).toBe(false);
      const [line, own] = [await said.boundingBox(), await rohit.boundingBox()];
      expect((line?.y ?? 0) + (line?.height ?? 0)).toBeLessThanOrEqual((own?.y ?? 0) + (own?.height ?? 0) + 0.5);
    });

for (const [why, [refusal, words]] of Object.entries(REFUSALS))
  for (const width of [1440, 1420, 1280, 1100, 390])
    test(`moves nothing as ${why}, and leaves both answers to press again, at ${String(width)}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await open(page, ASKS, NO_ALERTS, { ...asking().answers, [DECIDE]: refusal });
      const listed = list(page)
        .locator("tr, li")
        .filter({ has: callOf(page, ROHIT.name) });
      const next = callOf(list(page), VIKRAM.name);
      const ofRow = [listed, callOf(listed, ROHIT.name), dontCallOf(listed, ROHIT.name), next];
      const places = (parts: readonly Locator[]) => Promise.all(parts.map((part) => part.boundingBox()));
      await expect(callOf(listed, ROHIT.name)).toBeVisible();
      const before = await places(ofRow);
      await callOf(listed, ROHIT.name).click();
      await expect(listed.getByRole("alert")).toHaveText(words);
      expect(await places(ofRow)).toEqual(before);
      await page.getByRole("button").filter({ hasText: tasks.groups.call_this_number }).first().click();
      const drawer = page.getByRole("dialog");
      const yes = drawer.getByRole("button", { name: copy.call, exact: true });
      const ofDrawer = [
        yes,
        drawer.getByRole("button", { name: copy.dontCall, exact: true }),
        drawer.getByText(copy.says),
      ];
      await expect(yes).toBeVisible();
      await expect.poll(async () => (await yes.boundingBox())?.x).toBeLessThan(width);
      const opened = await places(ofDrawer);
      await yes.click();
      await expect(drawer.getByRole("alert")).toHaveText(words);
      expect(await places(ofDrawer)).toEqual(opened);
      await expect(yes).toBeEnabled();
    });

test("leaves nothing to do with a task whose number went before it was opened", async ({ page }) => {
  await open(page, ASKS, NO_ALERTS, { ...asking().answers, [ASK]: fails(404, "not_found") });
  const drawer = await detail(page, ROHIT.name);
  await expect(drawer.getByRole("status")).toHaveText(copy.ended.let_go);
  await expect(drawer.getByRole("button")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(row(page, ROHIT.name)).toContainText(copy.ended.let_go);
  await expect(callOf(list(page), ROHIT.name)).toHaveCount(0);
  await expect(callOf(list(page), VIKRAM.name)).toBeVisible();
});

test("gives no answer to one who only sees it", async ({ page }) => {
  await open(page, ASKS, NO_ALERTS, { ...asking().answers, "GET /api/whoami": holding("viewer") });
  await expect(rows(page)).toHaveCount(2);
  const drawer = await detail(page, ROHIT.name);
  await expect(drawer.getByText(copy.says)).toBeVisible();
  await expect(drawer.getByRole("button", { name: copy.call, exact: true })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(callOf(list(page), ROHIT.name)).toHaveCount(0);
  await expect(dontCallOf(list(page), ROHIT.name)).toHaveCount(0);
});

test("is decided on a phone beneath the words, by a finger, with the row as tall after", async ({ page }) => {
  const api = asking();
  await page.setViewportSize({ width: 390, height: 844 });
  const listed = page.getByRole("listitem").filter({ hasText: ROHIT.name });
  await open(page, ASKS, NO_ALERTS, {
    ...api.answers,
    [DECIDE]: api.stands({ outcome: "call", decided_by: KARAN }),
  });
  await expect(listed).toContainText(`${ROHIT.name} · ${tasks.subs.call_this_number(META)}`);
  for (const button of [callOf(listed, ROHIT.name), dontCallOf(listed, ROHIT.name)]) {
    const { height, width } = await boxOf(button);
    expect(Math.min(height, width)).toBeGreaterThanOrEqual(44);
  }
  const before = await boxOf(listed);
  await dontCallOf(listed, ROHIT.name).click();
  await expect(listed).toContainText(copy.first("Karan", "call"));
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(await boxOf(listed)).toEqual(before);
});

test("leaves both answers where they were on a phone after a refusal", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, ASKS, NO_ALERTS, { ...asking().answers, [DECIDE]: fails(500, "internal_error") });
  const listed = page.getByRole("listitem").filter({ hasText: ROHIT.name });
  const places = async () => [
    await listed.boundingBox(),
    await callOf(listed, ROHIT.name).boundingBox(),
    await dontCallOf(listed, ROHIT.name).boundingBox(),
  ];
  await expect(callOf(listed, ROHIT.name)).toBeVisible();
  const before = await places();
  await callOf(listed, ROHIT.name).click();
  await expect(listed.getByRole("alert")).toHaveText(copy.errors.unknown);
  expect(await places()).toEqual(before);
});

/** Tasks with this client's own alone, as their page reads it. */
const theirs = (): typeof ASKS => ({
  ...ASKS,
  groups: ASKS.groups.slice(0, 1).map((group) => ({ ...group, count: 1, tasks: group.tasks.slice(0, 1) })),
});

for (const width of [1440, 390])
  for (const [why, [refusal, words]] of Object.entries(REFUSALS))
    test(`moves nothing on the client's page as ${why}, at ${String(width)}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await openClient(page, `/clients/${CLIENT.id}/visits`, {
        ...asking({ board: theirs() }).answers,
        "GET /api/alerts": json(NO_ALERTS),
        [DECIDE]: refusal,
      });
      const task = openTasks(page).getByRole("listitem");
      const parts = [
        task,
        task.getByRole("button", { name: new RegExp(tasks.owner.take) }),
        callOf(task, CLIENT.name),
        dontCallOf(task, CLIENT.name),
      ];
      for (const part of parts) await expect(part).toBeVisible();
      const places = () => Promise.all(parts.map((part) => part.boundingBox()));
      const before = await places();
      await callOf(task, CLIENT.name).click();
      await expect(task.getByRole("alert")).toHaveText(words);
      expect(await places()).toEqual(before);
    });

for (const width of [1440, 390])
  test(`keeps the task on the client's page as tall once it was too late, at ${String(width)}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const api = asking({ board: theirs() });
    await openClient(page, `/clients/${CLIENT.id}/visits`, {
      ...api.answers,
      "GET /api/alerts": json(NO_ALERTS),
      [DECIDE]: api.stands({ outcome: "proved", decided_by: null }),
    });
    const task = openTasks(page).getByRole("listitem");
    await expect(task.getByRole("button", { name: new RegExp(tasks.owner.take) })).toBeVisible();
    const before = await boxOf(task);
    await callOf(task, CLIENT.name).click();
    await expect(task).toContainText(copy.ended.proved);
    expect(await boxOf(task)).toEqual(before);
  });

test("keeps a number not proved on one line of its task, however long the flow's name", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openClient(page, `/clients/${CLIENT.id}/visits`, {
    ...asking({ board: theirs() }).answers,
    "GET /api/alerts": json(NO_ALERTS),
  });
  const task = openTasks(page).getByRole("listitem");
  await expect(callOf(task, CLIENT.name)).toBeVisible();
  // At each width a name of any length could leave it, the two words are on one line.
  const broken = await task.evaluate((node) => {
    const words = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    while (words.nextNode()) {
      const text = words.currentNode;
      const found = /Not\sproved/.exec(text.textContent ?? "");
      const line = text.parentElement;
      if (found === null || line === null) continue;
      const range = document.createRange();
      range.setStart(text, found.index);
      range.setEnd(text, found.index + found[0].length);
      const at: number[] = [];
      line.style.display = "block";
      for (let wide = 120; wide <= 320; wide += 4) {
        line.style.width = `${String(wide)}px`;
        if (new Set([...range.getClientRects()].map(({ top }) => Math.round(top))).size > 1) at.push(wide);
      }
      return at;
    }
    return null;
  });
  expect(broken).toEqual([]);
});

test("is decided on the client's own page", async ({ page }) => {
  const api = asking({ board: theirs() });
  await openClient(page, `/clients/${CLIENT.id}/visits`, {
    ...api.answers,
    "GET /api/alerts": json(NO_ALERTS),
    [DECIDE]: api.stands({ outcome: "call", decided_by: MINE }),
  });
  await callOf(openTasks(page), CLIENT.name).click();
  await expect(openTasks(page)).toHaveCount(0);
  await expect(page.locator("#content")).toBeFocused();
  expect(api.sent).toEqual([{ decision: "call" }]);
});

test("reads a dash for what was never kept of them, and one language with nothing to switch", async ({ page }) => {
  const ask = {
    ...ROHITS,
    ...{ campaign: null, left: null, pincode: null, city: null, loss_extent: null },
    says: { en: ROHITS.says.en, hi: null },
  };
  await open(page, ASKS, NO_ALERTS, asking({ ask }).answers);
  const drawer = await detail(page, ROHIT.name);
  await expect(drawer.getByText("Would you like a free demo at home?")).toBeVisible();
  await expect(drawer.getByText(said.languages.hi, { exact: true })).toHaveCount(0);
  await expect(drawer.getByText(META, { exact: true })).toBeVisible();
  for (const term of [copy.rows.left, copy.rows.pincode, copy.rows.hairLoss])
    await expect(
      drawer
        .getByRole("term")
        .filter({ hasText: new RegExp(`^${term}$`) })
        .locator("+ dd"),
    ).toContainText("—");
});
