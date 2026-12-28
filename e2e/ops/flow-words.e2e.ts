// A message's words on its flow's page (docs/decisions/0442-new-wording-goes-to-whatsapp.md): changed, approved, tested
// and gone back to in its drawer, and what they hold up as the flow is published. Every person and word is made up.

import type { Locator, Page } from "@playwright/test";
import { linesOfLastTwo } from "../holds.ts";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { answer, empty, fails, json, type Answers } from "./fixtures.ts";
import { drafted, FLOWS, OPEN, wordsAsked } from "./fixtures/flows.ts";
import { holding } from "./fixtures/whoami.ts";
import { drawers, editing } from "../../apps/ops/src/content/flow-drawers.ts";
import { flowPage } from "../../apps/ops/src/content/flows.ts";
import { said } from "../../apps/ops/src/content/said.ts";
import { CLOSE, DISMISS, EDITING } from "../../packages/ui/words.ts";
import { trackHolds } from "../tracks.ts";

const PHONE = { width: 390, height: 844 };

const at = (page: Page, step: string) => page.locator(`[data-step="${step}"]`);
const button = (page: Page | Locator, name: string) => page.getByRole("button", { name, exact: true });
const drawerOf = (page: Page, name: string) => page.getByRole("dialog", { name });
const testTo = (page: Page) =>
  drawerOf(page, said.test.title).getByRole("combobox", { name: said.test.to, exact: true });

async function open(page: Page, flow: typeof OPEN, answers: Answers = {}): Promise<void> {
  await answer(page, {
    "GET /api/flows/{id}": json({ flow }),
    "GET /api/message-words/{message}": (route) => json(wordsAsked(route.request().url()))(route),
    ...answers,
  });
  await page.goto("/settings/flows/after");
  await expect(at(page, "follow_up")).toBeVisible();
}

const FOLLOW_UP = "https://ops.maneman.test/api/message-words/consultation_follow_up_v3";
const MARK = "11111111-1111-4111-8111-000000000001";
const NEHA = { by: "neha.kapoor@maneman.test", at: "2027-08-31T06:00:00.000Z" };
const TESTERS = json({ people: [NEHA.by] });

/** The follow-up with new words in both languages, nobody having approved them. */
function rewritten(): ReturnType<typeof wordsAsked>["message"] {
  const { message } = wordsAsked(FOLLOW_UP);
  const fresh = { text: "Hi {{1}}, thank you.", buttons: [], status: "draft" as const, reason: null, set: null };
  return { ...message, standing: "draft", new: { en: fresh, hi: fresh, approved: null, went_out: null } };
}

test("opens the words to approve from where the flow is published, and comes back to it", async ({ page }) => {
  await open(page, drafted([{ check: "new_words", step: "follow_up", standing: "draft" }]), {
    "GET /api/message-words/{message}": json({ message: rewritten() }),
  });
  await button(page, editing.publish.button).click();
  const drawer = drawerOf(page, editing.publish.button);
  await expect(button(drawer, editing.publish.yes)).toHaveCount(0);
  await button(drawer, said.approve.title).click();
  const approval = drawerOf(page, said.approve.title);
  await expect(button(approval, said.approve.both)).toBeVisible();
  await button(approval, DISMISS.cancel).click();
  await expect(button(drawer, said.approve.title)).toBeFocused();
});

test("gives the keyboard back to what opened the approval, and the test", async ({ page }) => {
  const server = { message: rewritten() };
  await open(page, OPEN, {
    "GET /api/message-words/{message}": (route) => json(server)(route),
    "GET /api/step-testers": TESTERS,
  });
  await at(page, "follow_up").click();
  await button(page, said.approve.title).click();
  await button(drawerOf(page, said.approve.title), DISMISS.cancel).click();
  await expect(button(page, said.approve.title)).toBeFocused();
  // Its foot is always in sight, so the drawer opens at its top, not down by where the foot would stand.
  expect(await page.getByRole("dialog").evaluate((drawer) => drawer.scrollTop)).toBe(0);
  server.message = wordsAsked(FOLLOW_UP).message;
  await page.reload();
  await at(page, "follow_up").click();
  await button(page, said.test.title).click();
  await expect(testTo(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(button(page, said.test.title)).toBeFocused();
});

for (const [why, refusal, says] of [
  ["somebody changed them first", fails(409, "superseded"), said.discard.moved],
  ["a wait denies them", fails(400, "invalid_request", ["text.untrue"]), said.history.untrueElsewhere],
] as const) {
  test(`says in sight why words were not gone back to, asked for from the drawer's end, as ${why}`, async ({
    page,
  }) => {
    await page.setViewportSize(PHONE);
    const { message } = wordsAsked(FOLLOW_UP);
    const { en, hi } = message.going;
    const history = [NEHA, null, null].map((approved) => ({ en, hi, approved }));
    await open(page, OPEN, {
      "GET /api/message-words/{message}": json({
        message: { ...message, going: { ...message.going, revision: MARK }, history },
      }),
      "POST /api/message-words/{message}/go-back": refusal,
    });
    await at(page, "follow_up").click();
    const use = page.getByRole("button", { name: /^Use the words of/ });
    await use.scrollIntoViewIfNeeded();
    const told = page.getByText(says, { exact: true });
    await use.click();
    await button(page, said.history.yes).click();
    await expect(told).toBeInViewport();
    // The whole of its box, clear of the head pinned over the drawer's top.
    const notice = await told.locator("../..").boundingBox();
    const head = await button(page, CLOSE).locator("../..").boundingBox();
    if (notice === null || head === null) throw new Error("the notice or the head is not drawn");
    expect(notice.y).toBeGreaterThanOrEqual(head.y + head.height);
    // Over the words, as in the foot it would cover the row that was pressed.
    const words = await page.getByRole("dialog").getByText(said.words, { exact: true }).first().boundingBox();
    expect(notice.y).toBeLessThan(words?.y ?? 0);
  });
}

test("says who a test went to in the foot, which stays as tall as it was", async ({ page }) => {
  await open(page, OPEN, {
    "GET /api/step-testers": TESTERS,
    "POST /api/message-words/{message}/test": empty(),
  });
  await at(page, "follow_up").click();
  const opener = button(page, said.test.title);
  const foot = opener.locator("..");
  await expect(opener).toBeVisible();
  const { height = 0 } = (await foot.boundingBox()) ?? {};
  await opener.click();
  await testTo(page).selectOption(NEHA.by);
  await button(drawerOf(page, said.test.title), said.test.send).click();
  await expect(foot.getByText(said.test.sent("Neha Kapoor"))).toBeVisible();
  expect((await foot.boundingBox())?.height).toBe(height);
});

test("keeps what was typed, and Cancel where it was, as Save goes once WhatsApp has the words", async ({ page }) => {
  const server = { message: rewritten() };
  await open(page, OPEN, {
    "GET /api/message-words/{message}": (route) => json(server)(route),
    "PATCH /api/message-words/{message}": (route) => {
      server.message = { ...server.message, standing: "with_whatsapp" };
      return fails(409, "superseded")(route);
    },
  });
  await at(page, "follow_up").click();
  await page.getByRole("button", { name: `${EDITING.change} ${said.words}` }).click();
  const words = page.getByRole("textbox", { name: said.words });
  await words.fill("Hi {first name}, half a sentence");
  const cancel = button(page, EDITING.cancel);
  const place = await cancel.boundingBox();
  await button(page, EDITING.save).click();
  await expect(page.getByText(said.errors.template_awaiting, { exact: true })).toBeVisible();
  await expect(button(page, EDITING.save)).toHaveCount(0);
  await expect(words).toBeFocused();
  await expect(words).toHaveValue("Hi {first name}, half a sentence");
  expect((await cancel.boundingBox())?.x).toBe(place?.x);
});

test("asks before Back or Escape loses what is typed, and leaves by Back once told to", async ({ page }) => {
  await answer(page, { "GET /api/flows": json(FLOWS) });
  await open(page, OPEN);
  await page.goto("/settings/flows");
  await page.getByRole("link", { name: OPEN.name, exact: true }).click();
  const change = page.getByRole("button", { name: `${EDITING.change} ${said.words}` });
  const words = page.getByRole("textbox", { name: said.words });
  const asks = page.getByRole("group", { name: said.unsaved.asks });
  await at(page, "follow_up").click();
  await change.click();
  await words.fill("Hi {first name}, half a sentence");
  await page.keyboard.press("Escape");
  await button(asks, said.unsaved.no).click();
  await expect(words).toBeFocused();
  await page.goBack();
  await expect(asks).toBeVisible();
  await page.goBack();
  await expect(asks).toHaveCount(0);
  await expect(words).toHaveValue("Hi {first name}, half a sentence");
  await page.keyboard.press("Escape");
  // Escape leaves the drawer, as the cross does.
  await button(asks, said.unsaved.yes).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await at(page, "follow_up").click();
  await change.click();
  await words.fill("Hi {first name}, half a sentence");
  await page.goBack();
  await button(asks, said.unsaved.yes).click();
  await expect(page).toHaveURL(/\/settings\/flows$/);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("counts what is left of the words at the box's start, where nothing is missing from it", async ({ page }) => {
  await open(page, OPEN);
  await at(page, "follow_up").click();
  await page.getByRole("button", { name: `${EDITING.change} ${said.words}` }).click();
  const words = page.getByRole("textbox", { name: said.words });
  const count = page.getByText(/characters left$/);
  await expect(count).toBeVisible();
  expect((await count.boundingBox())?.x).toBe((await words.boundingBox())?.x);
});

test("keeps the count on one line on a phone, beside a button for each detail not said", async ({ page }) => {
  await page.setViewportSize(PHONE);
  const { message } = wordsAsked(FOLLOW_UP);
  const friend = { number: 2, name: "friend’s name", en: "Kabir", hi: "कबीर" };
  const first = {
    ...{ ...rewritten(), details: [...message.details, friend] },
    going: { en: null, hi: null, approved: null, revision: null },
  };
  await open(page, OPEN, { "GET /api/message-words/{message}": json({ message: first }) });
  await at(page, "follow_up").click();
  await page.getByRole("button", { name: `${EDITING.change} ${said.words}` }).click();
  await page.getByRole("textbox", { name: said.words }).fill("Hi, thank you.");
  await expect(button(page, said.add(friend.name))).toBeVisible();
  expect(await linesOfLastTwo(page.getByText(/characters left$/))).toBe(1);
});

test("warns on the wait that makes a message's words untrue, and on no other step", async ({ page }) => {
  await open(page, drafted([{ check: "untrue", step: "follow_up", word: "tomorrow", wait: "two_days" }]));
  const warning = page.getByText(drawers.untrue.change(1));
  await at(page, "two_days").click();
  await expect(drawerOf(page, drawers.titles.wait)).toContainText("says “tomorrow”.");
  await expect(warning).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);
  await page.keyboard.press("Escape");
  await at(page, "few_hours").click();
  await expect(drawerOf(page, drawers.titles.wait)).toContainText("3 hours after the demo");
  await expect(warning).toHaveCount(0);
});

test("says the hours a promotional message goes in, and who waits for them, and neither of any other", async ({
  page,
}) => {
  const [version] = OPEN.versions;
  if (!version?.definition) throw new Error("the fixture has lost its version");
  const { definition } = version;
  const steps = definition.steps.map((step) =>
    step.id === "last_nudge" && step.kind === "message" ? { ...step, goes: "any_time" as const } : step,
  );
  await open(page, {
    ...OPEN,
    versions: [{ ...version, definition: { ...definition, steps } }],
    promotion_hours: { opens: 600, closes: 1200, now: false },
    waiting: { ...OPEN.waiting, last_nudge: 3 },
  });
  // It is on a path folded as the page opens.
  await button(page, flowPage.openAll).click();
  await at(page, "last_nudge").click();
  const drawer = page.getByRole("dialog");
  await expect(drawer).toContainText(flowPage.fromTo("10 am", "8 pm"));
  await expect(drawer.getByRole("link", { name: drawers.changeHours })).toHaveAttribute("href", /promotion_hours/);
  await expect(drawer).toContainText(drawers.waitingUntil(3, "10 am"));
  await page.keyboard.press("Escape");
  await at(page, "follow_up").click();
  await expect(drawer).toContainText(drawers.consent);
  await expect(drawer).not.toContainText(flowPage.fromTo("10 am", "8 pm"));
  await expect(drawer).not.toContainText(drawers.waitingNow);
});

test("only reads a message's words, new and past, for a Care manager", async ({ page }) => {
  const past = (text: string) => ({ en: { text, buttons: [] }, hi: null, approved: null });
  const history = [past("Hi {{1}}, your demo is done."), past("Hi {{1}}, how was the demo?")];
  const server = { message: { ...rewritten(), history } };
  await open(page, OPEN, {
    "GET /api/whoami": holding("care_manager"),
    "GET /api/message-words/{message}": (route) => json(server)(route),
  });
  await at(page, "follow_up").click();
  const drawer = page.getByRole("dialog");
  await expect(drawer).toContainText("thank you.");
  await expect(drawer).toContainText("how was the demo?");
  await expect(drawer.getByRole("button")).toHaveCount(1);
  server.message = { ...wordsAsked(FOLLOW_UP).message, history };
  await page.reload();
  await at(page, "follow_up").click();
  await expect(drawer).toContainText("how was the demo?");
  await expect(drawer.getByRole("button")).toHaveCount(1);
});

test("holds a step's versions and languages at every width and text size", async ({ page }) => {
  await open(page, OPEN, { "GET /api/message-words/{message}": json({ message: rewritten() }) });
  await at(page, "follow_up").click();
  const drawer = page.getByRole("dialog");
  for (const name of [said.version, said.language]) await trackHolds(drawer.getByRole("radiogroup", { name }), name);
});
