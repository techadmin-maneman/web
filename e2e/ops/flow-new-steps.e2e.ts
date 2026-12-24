// A message and a call ops write, added to a flow on its page (docs/decisions/0436-flows-as-data.md): the words are kept
// first, then the step, and what is refused is said beside its box. Every flow, person and word is made up.

import type { Locator, Page, Route } from "@playwright/test";
import { callSaid } from "../../apps/ops/src/content/call-said.ts";
import { adding as copy } from "../../apps/ops/src/content/flow-add.ts";
import { drawers, editing as words, supersededBy } from "../../apps/ops/src/content/flow-drawers.ts";
import { said } from "../../apps/ops/src/content/said.ts";
import { FlowDefinition } from "../../src/policy/flows.ts";
import { DISMISS } from "../../packages/ui/words.ts";
import { axeViolations } from "../a11y.ts";
import { expect, test } from "../support.ts";
import type { OpsReply } from "./answer.ts";
import { answer, fails, json, type Answers } from "./fixtures.ts";
import { callAsked, drafted, OPEN, wordsAsked } from "./fixtures/flows.ts";
import { heldBack } from "./form-drawer.ts";

type Flow = typeof OPEN;
type Added = OpsReply<"/api/flow-messages", "post", 201>;

const SIZES = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
];
const DRAFT = "POST /api/flows/{id}/draft";
const CALL_WORDS = "PATCH /api/flows/{id}/calls/{step}/words";
const OWN = `own_${"7".repeat(24)}`;
const REVISION = "0c0f3a52-6d1b-4c2e-9a41-5b7f1d2e3a08";
const ADDED: Added = {
  message: {
    ...{ message: OWN, name: "Pick another day", kind: "promotional", kind_locked: false, copied_from: null },
    ...{ consent: "whatsapp_launches", about_visit: true, locked: false, revision: REVISION },
  },
};

const button = (within: Page | Locator, name: string) => within.getByRole("button", { name, exact: true });
const field = (drawer: Locator, name: string) => drawer.getByLabel(name, { exact: true });

/** What was sent, call by call, in the order it was. */
interface Sent {
  readonly to: "words" | "step";
  readonly path: string;
  readonly body: unknown;
}

const noting =
  (sent: Sent[], to: Sent["to"], reply: (route: Route) => Promise<void>) =>
  (route: Route): Promise<void> => {
    sent.push({ to, path: new URL(route.request().url()).pathname, body: route.request().postDataJSON() });
    return reply(route);
  };

async function open(page: Page, answers: Answers): Promise<void> {
  await answer(page, {
    "GET /api/flows/{id}": json({ flow: OPEN }),
    "GET /api/message-words/{message}": (route) => json(wordsAsked(route.request().url()))(route),
    ...answers,
  });
  await page.goto("/settings/flows/after");
  await expect(page.locator('[data-step="follow_up"]')).toBeVisible();
}

async function add(page: Page, kind: "message" | "call"): Promise<Locator> {
  const opener = page.getByRole("button", { name: new RegExp(`^(${words.add.here}: .+|${words.add.step})$`) }).first();
  await opener.click();
  await button(opener.locator(".."), words.add.kinds[kind]).click();
  return page.getByRole("dialog", { name: words.add[kind] });
}

async function fillMessage(drawer: Locator): Promise<void> {
  await field(drawer, copy.name).fill("Pick another day");
  await field(drawer, copy.kind).selectOption({ label: copy.kinds.promotional });
  await field(drawer, copy.words).fill("Hi {first name}, sorry this day didn’t work out.");
}

async function fillCall(drawer: Locator): Promise<void> {
  await field(drawer, copy.name).fill("First call");
  await field(drawer, copy.words).fill("Hello {first name}, is now a good time?");
  await field(drawer, callSaid.finds.title).fill("Wants a demo");
}

/** Once it has slid in: what is measured before that moves. */
const stoodStill = (drawer: Locator) =>
  drawer.evaluate((each) =>
    Promise.all(each.getAnimations({ subtree: true }).map(({ finished }) => finished.catch(() => null))),
  );

/** How far down the middle of it stands. */
async function middle(of: Locator): Promise<number> {
  const box = await of.boundingBox();
  if (box === null) throw new Error("not drawn");
  return box.y + box.height / 2;
}

const steps = (body: unknown) => FlowDefinition.parse((body as { definition: unknown }).definition).steps;

for (const size of SIZES) {
  test.describe(`at ${String(size.width)} px`, () => {
    test.use({ viewport: size });

    test("keeps a new message's words, then puts it in the flow", async ({ page }) => {
      const sent: Sent[] = [];
      const kept = heldBack(noting(sent, "words", json(ADDED, 201)));
      await open(page, {
        "POST /api/flow-messages": kept.reply,
        [DRAFT]: noting(sent, "step", json({ flow: drafted() })),
      });
      const drawer = await add(page, "message");
      await fillMessage(drawer);
      // Its kind brings its consent, which no box asks for, and a promotional one its stop button.
      await expect(drawer.getByText(drawers.consents.whatsapp_launches, { exact: true })).toBeVisible();
      await expect(drawer.getByText(copy.stop.en, { exact: true })).toBeVisible();
      expect(await axeViolations(page)).toEqual([]);
      await button(drawer, words.add.message).click();
      await expect(button(drawer, words.add.message)).toHaveAttribute("aria-busy", "true");
      await expect(button(drawer, DISMISS.cancel)).toBeDisabled();
      kept.release();
      await expect(drawer).toHaveCount(0);
      expect(sent.map(({ to }) => to)).toEqual(["words", "step"]);
      expect(sent[0]?.body).toEqual({
        ...{ flow: "after", name: "Pick another day", kind: "promotional" },
        words: { en: { text: "Hi {{1}}, sorry this day didn’t work out.", button: null }, hi: null },
      });
      expect(steps(sent[1]?.body).filter((step) => step.kind === "message" && step.template === OWN)).toHaveLength(1);
    });

    test("keeps a new call's words, then puts it in the flow with none to say yet", async ({ page }) => {
      const sent: Sent[] = [];
      await open(page, {
        [CALL_WORDS]: noting(sent, "words", json(callAsked())),
        [DRAFT]: noting(sent, "step", json({ flow: drafted() })),
      });
      const drawer = await add(page, "call");
      await fillCall(drawer);
      expect(await axeViolations(page)).toEqual([]);
      await button(drawer, words.add.call).click();
      await expect(drawer).toHaveCount(0);
      expect(sent.map(({ to }) => to)).toEqual(["words", "step"]);
      const added = steps(sent[1]?.body).find((step) => step.kind === "call" && step.name === "First call");
      // Nobody is rung with words nobody approved: they reach the step as they are approved.
      expect(added).toMatchObject({ script: { en: "", hi: "" }, asks: [] });
      expect(sent[0]?.path).toBe(`/api/flows/after/calls/${added?.id ?? ""}/words`);
      expect(sent[0]?.body).toMatchObject({
        words: { script: { en: "Hello {{1}}, is now a good time?", hi: "" }, asks: [{ name: "Wants a demo" }] },
        revision: null,
      });
    });

    test("stands a call's tries level with their words", async ({ page }) => {
      await open(page, {});
      const drawer = await add(page, "call");
      await stoodStill(drawer);
      for (const [name, says] of [
        [callSaid.tries.label, callSaid.tries.atMost],
        [callSaid.tries.apart, callSaid.tries.hoursApart],
      ] as const) {
        const words = await middle(drawer.getByText(says, { exact: true }));
        expect(Math.abs(words - (await middle(field(drawer, name))))).toBeLessThanOrEqual(1);
      }
    });

    test("stands a consent beside its kind where there is room, and the count on one line", async ({ page }) => {
      await open(page, {});
      const drawer = await add(page, "message");
      await field(drawer, copy.kind).selectOption({ label: copy.kinds.visit });
      await stoodStill(drawer);
      const kind = await drawer.getByText(copy.kind, { exact: true }).boundingBox();
      const consent = await drawer.getByText(drawers.consent, { exact: true }).boundingBox();
      if (kind === null || consent === null) throw new Error("not drawn");
      if (size.width === 1440) {
        expect(consent.y).toBe(kind.y);
        const says = await middle(drawer.getByText(drawers.consents.whatsapp_visits, { exact: true }));
        expect(Math.abs(says - (await middle(field(drawer, copy.kind))))).toBeLessThanOrEqual(1);
      } else expect(consent.y).toBeGreaterThan(kind.y);
      const count = drawer.getByText(/characters left$/);
      expect(await count.evaluate((each) => each.getClientRects().length)).toBe(1);
      const line = await count.evaluate((each) => Number.parseFloat(getComputedStyle(each).lineHeight));
      expect((await count.boundingBox())?.height).toBeLessThan(line * 1.5);
    });
  });
}

test("asks for what a new message is missing, and sends nothing", async ({ page }) => {
  const sent: Sent[] = [];
  await open(page, { "POST /api/flow-messages": noting(sent, "words", json(ADDED, 201)) });
  const drawer = await add(page, "message");
  await button(drawer, words.add.message).click();
  await expect(field(drawer, copy.name)).toHaveAccessibleDescription(copy.missing.name);
  await field(drawer, copy.name).fill("Pick another day");
  await button(drawer, words.add.message).click();
  await expect(field(drawer, copy.kind)).toHaveAccessibleDescription(copy.missing.kind);
  await field(drawer, copy.kind).selectOption({ label: copy.kinds.visit });
  await button(drawer, words.add.message).click();
  await expect(field(drawer, copy.words)).toHaveAccessibleDescription(said.errors.empty);
  expect(sent).toEqual([]);
});

test("says a refusal of the Hindi beside the Hindi, and keeps what was typed", async ({ page }) => {
  await open(page, { "POST /api/flow-messages": fails(400, "invalid_request", ["hi.text.price"]) });
  const drawer = await add(page, "message");
  await fillMessage(drawer);
  await drawer.getByText("Hindi", { exact: true }).click();
  await field(drawer, copy.words).fill("नमस्ते {first name}, डेमो ₹500 में।");
  await drawer.getByText("English", { exact: true }).click();
  await button(drawer, words.add.message).click();
  await expect(field(drawer, copy.words)).toHaveAccessibleDescription(said.errors.price);
  await expect(field(drawer, copy.words)).toHaveValue("नमस्ते {first name}, डेमो ₹500 में।");
  await drawer.getByText("English", { exact: true }).click();
  await expect(field(drawer, copy.words)).toHaveValue("Hi {first name}, sorry this day didn’t work out.");
});

test("keeps the same words once, though the step they are for is refused and sent again", async ({ page }) => {
  const sent: Sent[] = [];
  const theirs: Flow = { ...drafted(), mark: "mark-3" };
  let flow: Flow = OPEN;
  await open(page, {
    "GET /api/flows/{id}": (route) => json({ flow })(route),
    "POST /api/flow-messages": noting(sent, "words", json(ADDED, 201)),
    [DRAFT]: noting(sent, "step", (route) => {
      const isFirst = flow === OPEN;
      flow = theirs;
      return (isFirst ? fails(409, "superseded") : json({ flow }))(route);
    }),
  });
  const drawer = await add(page, "message");
  await fillMessage(drawer);
  await button(drawer, words.add.message).click();
  await expect(drawer).toContainText(supersededBy("Neha"));
  await expect(field(drawer, copy.name)).toHaveValue("Pick another day");
  await button(drawer, words.add.message).click();
  await expect(drawer).toHaveCount(0);
  expect(sent.map(({ to }) => to)).toEqual(["words", "step", "step"]);
});

test("says what is wrong with an answer beside that answer", async ({ page }) => {
  await open(page, { [CALL_WORDS]: fails(400, "invalid_request", ["asks.1.name.asked_twice"]) });
  const drawer = await add(page, "call");
  await fillCall(drawer);
  await button(drawer, callSaid.finds.add).click();
  const second = field(drawer, callSaid.finds.answer(2));
  await expect(second).toBeFocused();
  await second.fill("Wants a demo");
  await button(drawer, words.add.call).click();
  await expect(second).toHaveAccessibleDescription(callSaid.errors.asked_twice);
  await expect(second).toHaveAttribute("aria-invalid", "true");
  await expect(field(drawer, callSaid.finds.title)).not.toHaveAttribute("aria-invalid", "true");
});

test("names a call ops wrote on its card", async ({ page }) => {
  const [version] = OPEN.versions;
  if (!version?.definition) throw new Error("the flow has no version");
  const named = version.definition.steps.map((step) => (step.id === "ring" ? { ...step, name: "First call" } : step));
  const definition = { ...version.definition, steps: named };
  await open(page, { "GET /api/flows/{id}": json({ flow: { ...OPEN, versions: [{ ...version, definition }] } }) });
  await expect(page.locator('[data-step="ring"]').getByText("First call", { exact: true })).toBeVisible();
});
