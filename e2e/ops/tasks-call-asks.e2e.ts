// Whether our assistant calls a number nobody has proved, decided on Tasks: on the task's row, in its drawer, on a phone
// and on the client's page (apps/ops/src/tasks/AskStep.tsx, docs/decisions/0446-who-may-be-called.md). Every name is
// made up.

import type { Locator, Page } from "@playwright/test";
import { axeViolations } from "../a11y.ts";
import { expect, test } from "../support.ts";
import { CLIENT, fails, json, type Answer } from "./fixtures.ts";
import { ASK, asking, ASKS, DECIDE, ROHIT, ROHITS, VIKRAM, type Stands } from "./fixtures/call-asks.ts";
import { EVERY_KIND, LONGEST } from "./fixtures/every-task.ts";
import { holding } from "./fixtures/whoami.ts";
import { detail, list, NO_ALERTS, open, row, rows } from "./tasks-fixtures.ts";
import { openClient, openTasks } from "./clients-fixtures.ts";
import { tasks, waiting } from "../../apps/ops/src/content.ts";
import { callAsks as copy } from "../../apps/ops/src/content/call-asks.ts";
import { said } from "../../apps/ops/src/content/said.ts";
import { SAID, states, withoutRetry } from "../../packages/ui/words.ts";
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
  await expect(callOf(rohit, ROHIT.name)).toHaveAttribute("aria-busy", "true");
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

/** The line said beneath a task's row, or beneath the task on a client's page. */
const beneath = (listed: Locator) => listed.locator("+ *");

/** What the message at the foot of the window says of an answer refused, by whose call it is. */
const refusedOf = (page: Page) => page.locator("[data-messages]").getByRole("alert");
const refusedWords = (who: string, words: string) => withoutRetry(`${who}: ${words}`, states.retry);

test("says who decided first and what, on a line beneath the row, which stays as it was", async ({ page }) => {
  const api = asking();
  await open(page, ASKS, NO_ALERTS, {
    ...api.answers,
    [DECIDE]: api.stands({ outcome: "dont_call", decided_by: KARAN }),
  });
  const rohit = row(page, ROHIT.name);
  await expect(callOf(rohit, ROHIT.name)).toBeVisible();
  const before = await boxOf(rohit);
  await callOf(rohit, ROHIT.name).click();
  await expect(beneath(rohit)).toHaveText(copy.first("Karan", "dont_call"));
  await expect(callOf(rohit, ROHIT.name)).toHaveCount(0);
  await expect(dontCallOf(rohit, ROHIT.name)).toHaveCount(0);
  await expect(rohit.locator("th button")).toBeFocused();
  expect(await boxOf(rohit)).toEqual(before);
  // Opened after, it says so in full, with nothing left to do with it.
  const drawer = await detail(page, ROHIT.name);
  await expect(drawer.getByRole("status")).toHaveText(copy.first("Karan Bedi", "dont_call"));
  await expect(drawer.getByRole("button", { name: copy.call, exact: true })).toHaveCount(0);
  await expect(drawer.getByRole("button", { name: tasks.owner.give })).toHaveCount(0);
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

for (const hasTouch of [false, true])
  test.describe(`by ${hasTouch ? "a finger" : "a mouse"}`, () => {
    test.use({ hasTouch, isMobile: hasTouch, viewport: { width: 1440, height: 900 } });
    test("keeps a row's height as its buttons load", async ({ page }) => {
      let load = (): void => undefined;
      const held = new Promise<void>((done) => (load = done));
      await page.route("**/assets/AskDecision-*.js", async (route) => {
        await held;
        await route.continue();
      });
      await open(page, ASKS, NO_ALERTS, asking().answers);
      const rohit = row(page, ROHIT.name);
      await expect(rohit).toBeVisible();
      await expect(callOf(rohit, ROHIT.name)).toHaveCount(0);
      const before = await boxOf(rohit);
      load();
      await expect(callOf(rohit, ROHIT.name)).toBeVisible();
      expect(await boxOf(rohit)).toEqual(before);
    });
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
    await expect(beneath(row(page, ROHIT.name))).toHaveText(words);
    expect(await boxOf(row(page, ROHIT.name))).toEqual(before);
  });
}

// The answers stand at the drawer's foot; from the end of the script, or on a small phone, why it was too late is out of
// sight above or beneath.
for (const { width, height, from } of [
  { width: 320, height: 568, from: "the top" },
  { width: 390, height: 664, from: "the end of the script" },
  { width: 1440, height: 600, from: "the end of the script" },
])
  test(`brings why it was too late into sight at ${String(width)}, pressed from ${from}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const says = { ...ROHITS.says, en: Array.from({ length: 6 }, () => ROHITS.says.en).join("\n") };
    const api = asking({ ask: { ...ROHITS, says } });
    await open(page, ASKS, NO_ALERTS, {
      ...api.answers,
      [DECIDE]: api.stands({ outcome: "dont_call", decided_by: KARAN }),
    });
    const onPhone = list(page).getByRole("listitem").filter({ hasText: ROHIT.name }).getByRole("button").first();
    if (width < 1440) await onPhone.click();
    const drawer = width < 1440 ? page.getByRole("dialog") : await detail(page, ROHIT.name);
    const call = drawer.getByRole("button", { name: copy.call, exact: true });
    await expect(call).toBeVisible();
    const script = drawer.getByRole("heading", { name: copy.says }).locator("xpath=..");
    if (from !== "the top")
      await script.evaluate((node) => {
        node.scrollIntoView({ block: "end" });
      });
    await call.click();
    await expect(drawer.getByRole("status")).toHaveText(copy.first("Karan Bedi", "dont_call"));
    await expect(drawer.getByRole("status")).toBeInViewport({ ratio: 1 });
  });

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
  await expect(refusedOf(page)).toContainText(refusedWords(ROHIT.name, copy.errors.unconfirmed));
  await expect(callOf(rohit, ROHIT.name)).toBeEnabled();
  expect(await boxOf(rohit)).toEqual(before);
  cut = false;
  // It may have been done, so what it offers is a look: not decided, the task is still there to be pressed again.
  await page.locator("[data-messages]").getByRole("button", { name: SAID.check }).click();
  await expect(refusedOf(page)).toHaveCount(0);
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

/** Tasks with this client's own alone, as their page reads it. */
const theirs = (): typeof ASKS => ({
  ...ASKS,
  groups: ASKS.groups.slice(0, 1).map((group) => ({ ...group, count: 1, tasks: group.tasks.slice(0, 1) })),
});

const TOO_LATE = { reply: asking().stands({ outcome: "stopped", decided_by: null }), words: copy.ended.stopped };

/** Each page such a task stands on, opened with what a press there is answered: the task, and whose it is. */
const PAGES = {
  Tasks: async (page: Page, reply: Answer) => {
    await open(page, ASKS, NO_ALERTS, { ...asking().answers, [DECIDE]: reply });
    return [row(page, ROHIT.name), ROHIT.name] as const;
  },
  "the client's page": async (page: Page, reply: Answer) => {
    await openClient(page, `/clients/${CLIENT.id}/visits`, {
      ...asking({ board: theirs() }).answers,
      "GET /api/alerts": json(NO_ALERTS),
      [DECIDE]: reply,
    });
    const task = openTasks(page).getByRole("listitem").first();
    await expect(task.getByRole("button", { name: new RegExp(tasks.owner.take) })).toBeVisible();
    return [task, CLIENT.name] as const;
  },
};

/** Where a task and every part of it stand. */
const partsOf = (listed: Locator) =>
  listed.evaluate((node) =>
    [node, ...node.querySelectorAll("*")].map((part) => {
      const { x, y, width, height } = part.getBoundingClientRect();
      return `${part.tagName} ${[x, y, width, height].map((side) => side.toFixed(1)).join(" ")}`;
    }),
  );

/** Every width that has a table, with a mouse; and the two between a phone's and a laptop's by a finger. */
const WINDOWS = [
  { width: 1440, hasTouch: false },
  { width: 1280, hasTouch: false },
  { width: 1024, hasTouch: false },
  { width: 601, hasTouch: false },
  { width: 1024, hasTouch: true },
  { width: 820, hasTouch: true },
];

for (const { width, hasTouch } of WINDOWS)
  test.describe(`at ${String(width)}, by ${hasTouch ? "a finger" : "a mouse"}`, () => {
    test.use({ hasTouch, isMobile: hasTouch, viewport: { width, height: 900 } });
    for (const [where, opened] of Object.entries(PAGES))
      test(`says it was too late on a line beneath the task, no part of which moves, on ${where}`, async ({ page }) => {
        const [task, who] = await opened(page, TOO_LATE.reply);
        await expect(callOf(task, who)).toBeVisible();
        const before = await partsOf(task);
        await callOf(task, who).click();
        const line = beneath(task);
        await expect(line.getByRole("alert")).toHaveText(TOO_LATE.words);
        expect(await partsOf(task)).toEqual(before);
        expect((await boxOf(line)).width).toBe((await boxOf(task)).width);
        await expect(callOf(task, who)).toHaveCount(0);
        await expect(dontCallOf(task, who)).toHaveCount(0);
      });

    test("holds both answers inside their column", async ({ page }) => {
      const [rohit, who] = await PAGES.Tasks(page, TOO_LATE.reply);
      await expect(callOf(rohit, who)).toBeVisible();
      const [first, last, column] = await Promise.all(
        [callOf(rohit, who), dontCallOf(rohit, who), rohit.locator("td").last()].map((part) => part.boundingBox()),
      );
      if (!first || !last || !column) throw new Error("not on the page");
      expect(first.x).toBeGreaterThanOrEqual(column.x + 7.5);
      expect(last.x + last.width).toBeLessThanOrEqual(column.x + column.width - 19.5);
    });
  });

for (const [where, opened] of Object.entries(PAGES))
  test(`draws the line beneath a task with its words in it, never before them, on ${where}`, async ({ page }) => {
    const [task, who] = await opened(page, TOO_LATE.reply);
    await expect(callOf(task, who)).toBeVisible();
    const seen = await task.evaluateHandle((node) => {
      const texts: string[] = [];
      const look = () => texts.push(node.nextElementSibling?.textContent ?? "none");
      new MutationObserver(look).observe(node.parentElement ?? node, { childList: true, subtree: true });
      return texts;
    });
    await callOf(task, who).click();
    await expect(beneath(task)).toHaveText(TOO_LATE.words);
    const texts = await seen.jsonValue();
    expect(texts).toContain(TOO_LATE.words);
    expect(texts).not.toContain("");
  });

test("moves by the keys from a task past the line beneath it", async ({ page }) => {
  const [rohit, who] = await PAGES.Tasks(page, TOO_LATE.reply);
  await callOf(rohit, who).click();
  await expect(beneath(rohit)).toHaveText(TOO_LATE.words);
  await rohit.locator("th button").focus();
  await page.keyboard.press("j");
  await expect(row(page, VIKRAM.name).locator("th button")).toBeFocused();
  await page.keyboard.press("k");
  await expect(rohit.locator("th button")).toBeFocused();
});

for (const [why, [refusal, words]] of Object.entries(REFUSALS))
  for (const width of [1440, 390])
    test(`moves nothing as ${why}, and leaves both answers to press again, at ${String(width)}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await open(page, ASKS, NO_ALERTS, { ...asking().answers, [DECIDE]: refusal });
      const listed = list(page)
        .locator("tr, li")
        .filter({ has: callOf(page, ROHIT.name) });
      const ofRow = [
        ...[listed, callOf(listed, ROHIT.name), dontCallOf(listed, ROHIT.name)],
        callOf(list(page), VIKRAM.name),
      ];
      const places = (parts: readonly Locator[]) => Promise.all(parts.map((part) => part.boundingBox()));
      await expect(callOf(listed, ROHIT.name)).toBeVisible();
      const before = await places(ofRow);
      await callOf(listed, ROHIT.name).click();
      await expect(refusedOf(page)).toContainText(refusedWords(ROHIT.name, words));
      const isOffered = words !== copy.errors.not_permitted;
      const again = page.locator("[data-messages]").getByRole("button", { name: SAID.again });
      await expect(again).toHaveCount(isOffered ? 1 : 0);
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
      await expect(refusedOf(page)).toContainText(refusedWords(ROHIT.name, words));
      expect(await places(ofDrawer)).toEqual(opened);
      await expect(yes).toBeEnabled();
    });

test("leaves nothing to do with a task whose number went before it was opened", async ({ page }) => {
  await open(page, ASKS, NO_ALERTS, { ...asking().answers, [ASK]: fails(404, "not_found") });
  const drawer = await detail(page, ROHIT.name);
  await expect(drawer.getByRole("status")).toHaveText(copy.ended.let_go);
  await expect(drawer.getByRole("button")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(beneath(row(page, ROHIT.name))).toHaveText(copy.ended.let_go);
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
  await expect(refusedOf(page)).toContainText(refusedWords(ROHIT.name, copy.errors.unknown));
  expect(await places()).toEqual(before);
});

for (const [why, [refusal, words]] of Object.entries(REFUSALS))
  test(`moves nothing on a phone's page of the client, as ${why}`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const [task, who] = await PAGES["the client's page"](page, refusal);
    await expect(callOf(task, who)).toBeVisible();
    const before = await partsOf(task);
    await callOf(task, who).click();
    await expect(refusedOf(page)).toContainText(refusedWords(who, words));
    expect(await partsOf(task)).toEqual(before);
  });

test("takes the buttons' line off a phone's page of the client once it was too late", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const [task, who] = await PAGES["the client's page"](page, TOO_LATE.reply);
  await expect(callOf(task, who)).toBeVisible();
  const words = task.getByText(tasks.groups.call_this_number);
  const before = await boxOf(words);
  await callOf(task, who).click();
  await expect(beneath(task).getByRole("alert")).toHaveText(TOO_LATE.words);
  await expect(task.getByRole("button")).toHaveCount(0);
  await expect(page.locator("#content")).toBeFocused();
  expect(await boxOf(words)).toEqual(before);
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

for (const { width, hasTouch } of [
  ...[601, 640, 700, 760, 820, 1024, 1280, 1440].map((width) => ({ width, hasTouch: false })),
  ...[601, 820, 1024].map((width) => ({ width, hasTouch: true })),
])
  test.describe(`at ${String(width)}, by ${hasTouch ? "a finger" : "a mouse"}, a task of every kind`, () => {
    test.use({ hasTouch, isMobile: hasTouch, viewport: { width, height: 900 } });
    test("keeps the words and buttons of each inside their own column", async ({ page }) => {
      await open(page, EVERY_KIND, NO_ALERTS, asking({ board: EVERY_KIND }).answers);
      await page.getByRole("button", { name: tasks.more(EVERY_KIND.groups.length - 50), exact: true }).click();
      await expect(rows(page)).toHaveCount(EVERY_KIND.groups.length);
      await expect(callOf(page, LONGEST)).toBeVisible();
      await expect(list(page)).toContainText(waiting.over(12));
      const over = await list(page)
        .locator("table")
        .evaluate(async (table) => {
          await document.fonts.ready;
          return [...table.querySelectorAll("th, td")].flatMap((cell) => {
            const drawn = [...cell.querySelectorAll("button, a")].map((each) => each.getBoundingClientRect());
            const texts = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
            for (let text = texts.nextNode(); text !== null; text = texts.nextNode()) {
              // An icon's name is read aloud from a box of a pixel, and never drawn.
              if ((text.parentElement?.getBoundingClientRect().width ?? 0) <= 1) continue;
              const words = document.createRange();
              words.selectNodeContents(text);
              drawn.push(...words.getClientRects());
            }
            const room = cell.getBoundingClientRect().right - parseFloat(getComputedStyle(cell).paddingRight);
            const past = Math.max(0, ...drawn.map(({ right }) => right)) - room;
            return past > 0.5 ? [`${cell.textContent}: ${past.toFixed(1)}`] : [];
          });
        });
      expect(over).toEqual([]);

      /** The words of these that run on to a second line partway through. */
      const broken = async (of: string) => {
        const found = await list(page)
          .locator(`tbody ${of}`)
          .evaluateAll((parts) =>
            parts.flatMap((part) => {
              const words: string[] = [];
              const texts = document.createTreeWalker(part, NodeFilter.SHOW_TEXT);
              for (let text = texts.nextNode(); text !== null; text = texts.nextNode())
                for (const { 0: word, index } of (text.textContent ?? "").matchAll(/[^ -]+/g)) {
                  const range = document.createRange();
                  range.setStart(text, index);
                  range.setEnd(text, index + word.length);
                  if (new Set([...range.getClientRects()].map(({ top }) => Math.round(top))).size > 1) words.push(word);
                }
              return words;
            }),
          );
        return [...new Set(found)];
      };
      const [what, who, whose] = ["th button > span:first-child", "td:nth-child(3)", "td:nth-child(5)"];
      const longNames = LONGEST.split(" ");
      // The narrowest table with two buttons a finger's size has no room for every name of a task.
      if (width > 601 || !hasTouch) {
        expect(await broken(what)).toEqual([]);
        expect((await broken(who)).filter((word) => width >= 700 || !longNames.includes(word))).toEqual([]);
      }
      if (width > 760 && width < 1280) expect(await broken(whose)).toEqual([]);
    });
  });
