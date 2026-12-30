// Settings · Care · Flows (docs/decisions/0436-flows-as-data.md): the list, a flow on its canvas or a phone's list, and
// what each part of it opens. Every flow, person and count is made up.

import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { focusRing } from "../focus-ring.ts";
import { answer, fails, json, type Answers } from "./fixtures.ts";
import {
  AFTER_THE_DEMO,
  callAsked,
  drafted,
  ENDS,
  FLOWS,
  FOR_YES,
  SWAPPED,
  WITH_WHATSAPP,
  withVersion,
  wordsAsked,
} from "./fixtures/flows.ts";
import { allBut } from "./fixtures/whoami.ts";
import { callSaid } from "../../apps/ops/src/content/call-said.ts";
import { drawers } from "../../apps/ops/src/content/flow-drawers.ts";
import {
  CHANGES,
  flowPage as copy,
  flows,
  OFTEN,
  PLACES,
  RESULTS,
  steps,
  tree,
} from "../../apps/ops/src/content/flows.ts";
import { shell } from "../../apps/ops/src/content.ts";
import { states } from "../../packages/ui/words.ts";

const ELSE = tree.everyoneElse;
const DEMO = AFTER_THE_DEMO.name;
const NO_LAUNCHES = PLACES["after.week_none"] ?? "";
const OWN = PLACES["after.week_own"] ?? "";
const LONG_NAME = shell.sections.referrals;
const PHONE = { width: 390, height: 844 };

const at = (page: Page, step: string) => page.locator(`[data-step="${step}"]`);
const canvasOf = (page: Page) => page.getByRole("region", { name: copy.region(DEMO) });
const drawerOf = (page: Page, name: string) => page.getByRole("dialog", { name });
/** A row of a drawer, by its label. */
const inDrawer = (drawer: Locator, words: string) => drawer.getByText(words, { exact: true });
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

async function open(page: Page, extra: Answers = {}): Promise<void> {
  await answer(page, {
    "GET /api/flows/{id}": json({ flow: AFTER_THE_DEMO }),
    "GET /api/message-words/{message}": (route) => json(wordsAsked(route.request().url()))(route),
    "GET /api/flows/{id}/calls/{step}/words": json(callAsked()),
    ...extra,
  });
  await page.goto("/settings/flows/after");
}
async function opened(page: Page): Promise<void> {
  await open(page);
  await expect(at(page, "follow_up")).toBeVisible();
}

const boxOf = async (part: Locator) => {
  const box = await part.boundingBox();
  if (box === null) throw new Error("not drawn");
  return box;
};
/** Whether all of a part is within its frame, to a pixel. */
async function isWithin(part: Locator, frame: Locator): Promise<boolean> {
  const [inner, outer] = [await boxOf(part), await boxOf(frame)];
  return (
    inner.x >= outer.x - 1 &&
    inner.y >= outer.y - 1 &&
    inner.x + inner.width <= outer.x + outer.width + 1 &&
    inner.y + inner.height <= outer.y + outer.height + 1
  );
}

test("opens at the step a link names, its folded path with it, and as ever where the flow has no such step", async ({
  page,
}) => {
  await answer(page, { "GET /api/flows/{id}": json({ flow: AFTER_THE_DEMO }) });
  await page.goto("/settings/flows/after#last_nudge");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(at(page, "last_nudge")).toBeInViewport();
  await page.goto("/settings/flows");
  await page.goto("/settings/flows/after#gone");
  await expect(at(page, "follow_up")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("lists each flow with what starts it, who is in it and what there is to do, and opens one", async ({ page }) => {
  await answer(page, { "GET /api/flows": json(FLOWS), "GET /api/flows/{id}": json({ flow: AFTER_THE_DEMO }) });
  await page.goto("/settings/flows");
  const row = (name: string) =>
    page.getByRole("row").filter({ has: page.getByRole("rowheader", { name, exact: true }) });
  await expect(row(DEMO).getByRole("cell")).toHaveText([
    "A demo is done",
    "2 messages, 1 call",
    "6",
    flows.status.on,
    "",
  ]);
  // Nobody stays in a flow that waits for nothing, so it counts none.
  await expect(row("Sign-in code").getByRole("cell").nth(2)).toHaveText("");
  await expect(row("Sign-in code")).toContainText(flows.status.locked);
  await expect(row("Recall")).toContainText(flows.withWhatsApp(1));
  expect(await axeViolations(page)).toEqual([]);
  await page.getByRole("link", { name: DEMO, exact: true }).click();
  await expect(page).toHaveURL(/\/settings\/flows\/after$/);
  await expect(page.getByRole("heading", { level: 1, name: DEMO })).toBeVisible();
});

test("says of a flow never published that it isn't, what its first publish waits for, and no reach while empty", async ({
  page,
}) => {
  const [after] = FLOWS.flows;
  if (after === undefined) throw new Error("no flow to list");
  const unpublished = { ...after, on: false, in_it: null, version: null, published_at: null, made: true };
  const empty = { ...unpublished, id: "m1", name: "Second look", messages: [], calls: 0 };
  await answer(page, {
    "GET /api/flows": json({
      flows: [
        after,
        { ...empty, first_publish: "empty" },
        { ...unpublished, id: "m2", name: "Win-back", first_publish: "ready" },
        { ...unpublished, id: "m3", name: "Rebook", first_publish: "words", new_words: "refused" },
      ],
    }),
  });
  await page.goto("/settings/flows");
  const cells = (name: string) =>
    page
      .getByRole("row")
      .filter({ has: page.getByRole("rowheader", { name, exact: true }) })
      .getByRole("cell");
  const { unpublished: status } = flows.status;
  await expect(cells("Second look")).toHaveText(["A demo is done", "", "", status, flows.firstPublish.empty]);
  // Greyed as one that is off is, it would read as done with.
  const colourOf = (name: string) =>
    cells(name)
      .first()
      .evaluate((cell) => getComputedStyle(cell).color);
  expect(await colourOf("Win-back")).toBe(await colourOf(DEMO));
  await expect(cells("Win-back").nth(1)).toHaveText("2 messages, 1 call");
  await expect(cells("Win-back").last()).toHaveText(flows.firstPublish.ready);
  await expect(cells("Rebook").last()).toHaveText(flows.newWords.refused);
});

test("says which flow has new words to see to, on the list and on the message's card", async ({ page }) => {
  const listed = { flows: FLOWS.flows.map((flow) => (flow.id === "after" ? { ...flow, new_words: "draft" } : flow)) };
  const messages = AFTER_THE_DEMO.messages.map((said, at) => (at === 0 ? { ...said, new_words: "refused" } : said));
  await open(page, {
    "GET /api/flows": json(listed),
    "GET /api/flows/{id}": json({ flow: { ...AFTER_THE_DEMO, messages } }),
  });
  await expect(at(page, "follow_up")).toContainText(copy.refused);
  await page.goto("/settings/flows");
  await expect(page.getByRole("row").filter({ hasText: DEMO })).toContainText(flows.newWords.draft);
});

test("keeps the icon whole on a message's card that is changed and has words to approve", async ({ page }) => {
  const flow = drafted();
  flow.draft_state?.changes.push({ change: "goes", step: "follow_up" });
  const messages = flow.messages.map((said) => ({ ...said, new_words: "draft" }));
  await open(page, { "GET /api/flows/{id}": json({ flow: { ...flow, messages } }) });
  const card = at(page, "follow_up");
  await expect(card).toContainText(copy.toApprove);
  const icon = await boxOf(card.locator("svg").first());
  expect(icon.width).toBe(icon.height);
});

test("says which flow has a step out of order, on the list and on its page", async ({ page }) => {
  const problems = ["two_days leads to nowhere, which is missing"];
  const broken = { flows: FLOWS.flows.map((flow) => (flow.id === "after" ? { ...flow, problems } : flow)) };
  await answer(page, { "GET /api/flows": json(broken) });
  await open(page, { "GET /api/flows/{id}": json({ flow: withVersion({ problems }) }) });
  await expect(page.getByText(flows.hasOutOfOrder(DEMO))).toBeVisible();
  await expect(at(page, "follow_up")).toBeVisible();
  await page.goto("/settings/flows");
  await expect(page.getByText(flows.hasOutOfOrder(DEMO))).toBeVisible();
});

test("names the two waits a setting put out of order, and marks the one that comes too late", async ({ page }) => {
  await open(page, { "GET /api/flows/{id}": json({ flow: SWAPPED }) });
  await expect(page.getByText(flows.swapped("9 days after the demo", "7 days after the demo"))).toBeVisible();
  const [bad, good] = [at(page, "two_days"), at(page, "few_hours")];
  await expect(bad).toContainText(copy.isSwapped);
  await expect(good).not.toContainText(copy.isSwapped);
  const edge = (pill: Locator) => pill.evaluate((drawn) => getComputedStyle(drawn).borderTopColor);
  expect(await edge(bad)).not.toBe(await edge(good));
  expect(await axeViolations(page)).toEqual([]);
  await page.setViewportSize(PHONE);
  await expect(bad.getByText(copy.isSwapped)).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);
});

test("says a fall-off ends, with nowhere to press, where it leads to an end", async ({ page }) => {
  await open(page, { "GET /api/flows/{id}": json({ flow: ENDS }) });
  const any = at(page, "any");
  await expect(any).toContainText(steps.ends.done);
  await expect(any.getByRole("button")).toHaveCount(1);
});

test("draws a flow's steps with who is at each, a message, a call and what is off or locked", async ({ page }) => {
  await opened(page);
  await expect(page.getByText(flows.inItNow(6, 0))).toBeVisible();
  await expect(at(page, "few_hours")).toContainText(flows.waiting(1));
  await expect(at(page, "follow_up")).toContainText("Your demo is done. Any question, reply here.");
  await expect(at(page, "ring")).toContainText("How did your demo go?");
  await expect(at(page, "ring")).toContainText(copy.beingCalled(2));
  // A call has no name of its own yet, so its card says it is a call once.
  await expect(at(page, "ring").getByText(copy.kinds.call, { exact: true })).toHaveCount(1);
  await expect(page.getByText(copy.rightAfter)).toBeVisible();
  await expect(at(page, "going_ahead").getByRole("img", { name: copy.locked })).toBeVisible();
  await button(page, copy.openAll).click();
  await expect(at(page, "last_nudge")).toContainText(copy.off);
  expect(await axeViolations(page)).toEqual([]);
});

for (const zoom of [100, 50]) {
  test(`keeps a path's head where it was pressed as it opens and folds, at ${String(zoom)}%`, async ({ page }) => {
    await opened(page);
    while ((await page.getByText(copy.zoom(zoom), { exact: true }).count()) === 0)
      await button(page, copy.zoomOut).click();
    const head = at(page, "path:going_ahead:else");
    await expect(at(page, "folded:going_ahead:else")).toContainText(copy.stepCount(3));
    await head.scrollIntoViewIfNeeded();
    const was = await boxOf(head);
    for (const name of [copy.open(ELSE), copy.fold(ELSE)]) {
      await button(page, name).click();
      const now = await boxOf(head);
      // Folded again, a flow no wider than its frame has nowhere to scroll: only its height is held.
      expect(Math.abs(now.y - was.y)).toBeLessThanOrEqual(2);
      if (name === copy.open(ELSE)) expect(Math.abs(now.x - was.x)).toBeLessThanOrEqual(2);
    }
    await expect(at(page, "still_going_ahead")).toHaveCount(0);
  });
}

for (const size of [{ width: 1440, height: 900 }, PHONE]) {
  test(`keeps the keyboard by a path opened from its card, at ${String(size.width)} px`, async ({ page }) => {
    await page.setViewportSize(size);
    await opened(page);
    const fold = button(page, copy.fold(ELSE));
    if ((await fold.count()) > 0) await fold.click();
    await at(page, "folded:going_ahead:else").focus();
    // A card's shadow at rest leaves its ring seen, a step's as a folded path's.
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    expect(await focusRing(page)).toMatch(/^rgb/);
    await page.keyboard.press("Enter");
    await expect(fold).toBeFocused();
  });
}

for (const size of [{ width: 1440, height: 900 }, PHONE]) {
  test(`tells on a folded path of a message with WhatsApp, at ${String(size.width)} px`, async ({ page }) => {
    await page.setViewportSize(size);
    await open(page, { "GET /api/flows/{id}": json({ flow: WITH_WHATSAPP }) });
    const card = at(page, "folded:going_ahead:else");
    await expect(at(page, "follow_up")).toBeVisible();
    if ((await card.count()) === 0) await button(page, copy.fold(ELSE)).click();
    await expect(card).toContainText(`${flows.waiting(3)} · ${flows.withWhatsApp(1)}`);
  });
}

test("goes where a fall-off leads, opening the folded path it is in", async ({ page }) => {
  await opened(page);
  await expect(at(page, "week_none")).toHaveCount(0);
  await at(page, "path:going_ahead:0").getByRole("button", { name: NO_LAUNCHES }).click();
  await expect(at(page, "week_none")).toBeFocused();
  expect(await isWithin(at(page, "week_none"), canvasOf(page))).toBe(true);
});

test("zooms by steps, and fits the whole flow in its frame", async ({ page }) => {
  await opened(page);
  await button(page, copy.openAll).click();
  await expect(page.getByRole("img", { name: copy.map })).toBeVisible();
  await button(page, copy.fit).click();
  for (const step of ["start", "still_going_ahead", "last_nudge"]) {
    expect(await isWithin(at(page, step), canvasOf(page)), step).toBe(true);
  }
  await expect(page.getByRole("img", { name: copy.map })).toHaveCount(0);
  const fitted = await page.getByText(/^\d+%$/).innerText();
  const zoomIn = button(page, copy.zoomIn);
  while (await zoomIn.isEnabled()) await zoomIn.press("Enter");
  // At the last size the button keeps the keyboard, and a press does nothing.
  await expect(zoomIn).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByText(copy.zoom(150), { exact: true })).toBeVisible();
  const zoomOut = button(page, copy.zoomOut);
  while (await zoomOut.isEnabled()) await zoomOut.click();
  await expect(page.getByText(copy.zoom(25), { exact: true })).toBeVisible();
  // As large as it fits, from smaller as from larger.
  await button(page, copy.fit).click();
  await expect(page.getByText(fitted, { exact: true })).toBeVisible();
});

test("opens a message's words in each language, with where they stand with WhatsApp", async ({ page }) => {
  await opened(page);
  await at(page, "follow_up").click();
  const drawer = drawerOf(page, DEMO);
  await expect(drawer).toContainText("Hi Rohit, your demo is done.");
  await expect(inDrawer(drawer, "Open the app")).toBeVisible();
  await expect(inDrawer(drawer, drawers.passed)).toBeVisible();
  await expect(inDrawer(drawer, drawers.waits)).toBeVisible();
  await drawer.getByText(drawers.languages.hi, { exact: true }).click();
  await expect(drawer).toContainText("आपका डेमो हो गया");
  // The Hindi alone is read as Hindi, never the labels beside it.
  await expect(drawer.locator("[lang=hi]")).toHaveText(["नमस्ते Rohit, आपका डेमो हो गया।", "ऐप खोलें"]);
  // Its buttons and what follows them are one list: no line stands further down than the rest.
  const gaps = await inDrawer(drawer, "ऐप खोलें").evaluate((button) => {
    const words = button.closest('[class*="record"]');
    const next = words?.parentElement?.nextElementSibling;
    return words === null || next === null || next === undefined
      ? null
      : next.getBoundingClientRect().top - words.getBoundingClientRect().bottom;
  });
  expect(gaps).toBe(0);
  expect(await axeViolations(page)).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(drawer).toHaveCount(0);
  await expect(at(page, "follow_up")).toBeFocused();
});

test("opens a call: what it says, what it finds out, its tries and its hours", async ({ page }) => {
  await opened(page);
  await at(page, "ring").click();
  const drawer = drawerOf(page, "Call");
  await expect(drawer).toContainText("Hello, this is Mane Man.");
  const finds = drawer.getByRole("heading", { name: drawers.toFindOut }).locator("..");
  await expect(finds).toHaveCSS("border-top-width", "1px");
  await expect(finds).toContainText("Wants a fit");
  await expect(drawer).toContainText("Morning, Evening");
  await expect(inDrawer(drawer, callSaid.tries.value(3, 2))).toBeVisible();
  await expect(inDrawer(drawer, copy.fromTo("10 am", "7 pm"))).toBeVisible();
  await expect(inDrawer(drawer, DEMO).last()).toBeVisible();
  await drawer.getByText(drawers.languages.hi, { exact: true }).click();
  await expect(inDrawer(drawer, drawers.noHindiCall)).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);
});

test("says on a call and in its drawer who waits for a yes, with the way to Tasks for those who may give it", async ({
  page,
}) => {
  await open(page, { "GET /api/flows/{id}": json({ flow: FOR_YES }) });
  await expect(at(page, "ring")).toContainText(copy.beingCalled(1));
  await expect(at(page, "ring")).toContainText(copy.waitingForYes(2));
  await at(page, "ring").click();
  const drawer = drawerOf(page, "Call");
  await expect(drawer.getByText(drawers.forYes(2))).toBeVisible();
  const toTasks = drawer.getByRole("link", { name: drawers.openTasks, exact: true });
  await expect(toTasks).toHaveAttribute("href", "/tasks");
  await expect(toTasks).toHaveCSS("font-size", "13px");
  expect((await boxOf(toTasks)).height).toBeGreaterThanOrEqual(44);
  expect(await axeViolations(page)).toEqual([]);
});

test("says who waits for a yes with no way to Tasks for those who may not read what is asked", async ({ page }) => {
  await open(page, {
    "GET /api/flows/{id}": json({ flow: FOR_YES }),
    "GET /api/whoami": allBut((call) => call === "GET /api/call-asks/{id}"),
  });
  await at(page, "ring").click();
  const drawer = drawerOf(page, "Call");
  await expect(drawer.getByText(drawers.forYes(2))).toBeVisible();
  await expect(drawer.getByRole("link", { name: drawers.openTasks, exact: true })).toHaveCount(0);
});

test("says nothing of a yes on a call nobody waits at for one", async ({ page }) => {
  await opened(page);
  await expect(at(page, "ring")).not.toContainText(copy.waitingForYes(0).slice(1));
  await at(page, "ring").click();
  await expect(drawerOf(page, "Call")).toContainText("Hello, this is Mane Man.");
  await expect(drawerOf(page, "Call").getByText(drawers.waitingNow, { exact: true })).toHaveCount(0);
});

test("draws the path of a call not made, and names it in the check's drawer", async ({ page }) => {
  await open(page, { "GET /api/flows/{id}": json({ flow: FOR_YES }) });
  await expect(at(page, "path:ended:1")).toContainText(String(RESULTS.not_called));
  await at(page, "ended").click();
  await expect(page.getByRole("dialog").getByRole("listitem").nth(1)).toContainText(String(RESULTS.not_called));
});

test("opens a branch, then a path, and from it the path's fall-off", async ({ page }) => {
  await opened(page);
  await at(page, "going_ahead").click();
  const branch = drawerOf(page, "Nudge them?");
  await expect(branch).toContainText(drawers.locks.others);
  await expect(branch).toContainText(OWN);
  await page.keyboard.press("Escape");
  const head = at(page, "path:going_ahead:0").getByRole("button", { name: OWN, exact: true });
  await head.click();
  const fall = drawerOf(page, drawers.titles.path).getByRole("button", { name: CHANGES.own_patch_unmarked });
  await fall.click();
  await expect(drawerOf(page, drawers.titles.fall)).toContainText(NO_LAUNCHES);
  // A drawer opened from a drawer is read from its name, as any is.
  await expect(drawerOf(page, drawers.titles.fall)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(head).toBeFocused();
});

test("lists a flow's steps on a phone, no wider than it, and rings the one gone to", async ({ page }) => {
  await page.setViewportSize(PHONE);
  await opened(page);
  await expect(canvasOf(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: copy.openAll })).toHaveCount(0);
  await expect(at(page, "ring")).toContainText(copy.beingCalled(2));
  // A fall-off's row is one button, a finger's height; where it goes is gone to from its drawer.
  const row = at(page, "path:going_ahead:0").getByRole("button", { name: NO_LAUNCHES });
  await expect(row).toContainText(copy.if("they stop wearing their own hair patch"));
  expect((await boxOf(row)).height).toBeGreaterThanOrEqual(44);
  await row.click();
  const place = drawerOf(page, drawers.titles.fall).getByRole("button", { name: NO_LAUNCHES });
  expect((await boxOf(place)).height).toBeGreaterThanOrEqual(44);
  await place.click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const gone = at(page, "week_none");
  await expect(gone).toBeInViewport({ ratio: 1 });
  await expect(gone).toBeFocused();
  const edge = (step: string) => at(page, step).evaluate((row) => getComputedStyle(row).outlineStyle);
  expect([await edge("week_none"), await edge("two_days")]).toEqual(["solid", "none"]);
  // A path's name is a finger's height, its bar no taller.
  const bar = at(page, "path:going_ahead:else");
  expect((await boxOf(bar.getByRole("button", { name: ELSE, exact: true }))).height).toBeGreaterThanOrEqual(44);
  expect((await boxOf(bar.locator("> div").first())).height).toBeLessThanOrEqual(37);
  // Its head stays where it is as the path opens.
  const head = at(page, "path:going_ahead:else");
  await button(page, copy.fold(ELSE)).click();
  await button(page, copy.open(ELSE)).scrollIntoViewIfNeeded();
  const was = await boxOf(head);
  await button(page, copy.open(ELSE)).click();
  expect(Math.abs((await boxOf(head)).y - was.y)).toBeLessThanOrEqual(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(PHONE.width);
  expect(await axeViolations(page)).toEqual([]);
});

test("keeps a name's longest word whole on a phone at text a third larger", async ({ page }) => {
  await page.setViewportSize({ width: 300, height: 650 });
  await open(page, { "GET /api/flows/{id}": json({ flow: { ...AFTER_THE_DEMO, name: LONG_NAME } }) });
  const title = page.getByRole("heading", { level: 1, name: LONG_NAME });
  const lines = await title.locator("> span").evaluate((drawn) => {
    const words = document.createRange();
    words.selectNodeContents(drawn);
    return new Set([...words.getClientRects()].map(({ top }) => top)).size;
  });
  expect(lines).toBe(1);
});

test("draws a flow's name at its full size on a phone, over two lines", async ({ page }) => {
  // As narrow as a phone's page is beside a scroll bar.
  await page.setViewportSize({ width: 375, height: 844 });
  await open(page, { "GET /api/flows/{id}": json({ flow: AFTER_THE_DEMO }) });
  const title = page.getByRole("heading", { level: 1, name: AFTER_THE_DEMO.name });
  await expect(title.locator("> span")).toHaveCSS("font-size", "24px");
});

test("lists the flows on a phone, each opening its page", async ({ page }) => {
  await page.setViewportSize(PHONE);
  await answer(page, { "GET /api/flows": json(FLOWS), "GET /api/flows/{id}": json({ flow: AFTER_THE_DEMO }) });
  await page.goto("/settings/flows");
  const row = page.getByRole("link", { name: /^After the demo/ });
  await expect(row).toContainText(flows.inItShort(6));
  await row.click();
  await expect(at(page, "start")).toBeVisible();
});

test("tries again when the list fails to load, and says it loads until the answer comes", async ({ page }) => {
  await answer(page, { "GET /api/flows": fails(500, "internal_error") });
  await page.goto("/settings/flows");
  await expect(page.getByText(states.failed)).toBeVisible();
  let letGo = (): void => undefined;
  const held = new Promise<void>((resolve) => (letGo = resolve));
  await answer(page, {
    "GET /api/flows": async (route) => {
      await held;
      await json(FLOWS)(route);
    },
  });
  await button(page, states.retry).click();
  await expect(page.getByRole("main").getByText(states.loading)).toBeVisible();
  letGo();
  await expect(page.getByRole("rowheader", { name: DEMO, exact: true })).toBeVisible();
});

test("opens the start, a wait and a flow locked whole", async ({ page }) => {
  await opened(page);
  await at(page, "start").click();
  const start = drawerOf(page, drawers.titles.start);
  await expect(start).toContainText(OFTEN.once_a_subject);
  await expect(start).toContainText(drawers.clients(6));
  await page.keyboard.press("Escape");
  await at(page, "few_hours").click();
  const wait = drawerOf(page, drawers.titles.wait);
  await expect(wait).toContainText("3 hours after the demo");
  await expect(inDrawer(wait, drawers.clients(1))).toBeVisible();

  await open(page, { "GET /api/flows/{id}": json({ flow: { ...AFTER_THE_DEMO, locked: true } }) });
  await expect(page.getByText(flows.status.locked, { exact: true })).toBeVisible();
  await at(page, "follow_up").click();
  await expect(drawerOf(page, DEMO)).toContainText(drawers.locks.flow(DEMO));
});

test("says none of a message whose template is not known, and that locks it can't read are out of order", async ({
  page,
}) => {
  const problems = ["its locks cannot be read"];
  const flow = { ...AFTER_THE_DEMO, messages: [], step_locks: null, problems };
  await open(page, { "GET /api/flows/{id}": json({ flow }) });
  await expect(page.getByText(flows.hasOutOfOrder(DEMO))).toBeVisible();
  await expect(at(page, "follow_up")).not.toContainText(copy.code);
  await at(page, "follow_up").click();
  const drawer = drawerOf(page, DEMO);
  await expect(drawer).toContainText(drawers.locks.flow(DEMO));
  await expect(drawer).not.toContainText(copy.code);
  await expect(drawer).toContainText(drawers.comesAfter);
});

test("tries again when a flow fails to load, and says when a link names none or its steps cannot be read", async ({
  page,
}) => {
  await open(page, { "GET /api/flows/{id}": fails(500, "internal_error") });
  await expect(page.getByText(states.failed)).toBeVisible();
  await answer(page, { "GET /api/flows/{id}": json({ flow: AFTER_THE_DEMO }) });
  await button(page, states.retry).click();
  await expect(at(page, "follow_up")).toBeVisible();

  await open(page, { "GET /api/flows/{id}": fails(404, "not_found") });
  await expect(page.getByRole("heading", { name: copy.missing })).toBeVisible();
  await expect(page.getByRole("link", { name: copy.find })).toHaveAttribute("href", "/settings/flows");

  await open(page, { "GET /api/flows/{id}": json({ flow: withVersion({ definition: null }) }) });
  await expect(page.getByText(copy.unreadable)).toBeVisible();
});
