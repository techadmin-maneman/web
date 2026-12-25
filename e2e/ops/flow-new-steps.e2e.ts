// A message and a call ops write, added to a flow on its page (docs/decisions/0436-flows-as-data.md): the words are kept
// first, then the step, and what is refused is said beside its box. Every flow, person and word is made up.

import type { Locator, Page, Route } from "@playwright/test";
import { callSaid } from "../../apps/ops/src/content/call-said.ts";
import { adding as copy } from "../../apps/ops/src/content/flow-add.ts";
import { addAgainBy, drawers, editing as words } from "../../apps/ops/src/content/flow-drawers.ts";
import { said } from "../../apps/ops/src/content/said.ts";
import { FlowDefinition } from "../../src/policy/flows.ts";
import { CLOSE, DISMISS } from "../../packages/ui/words.ts";
import { axeViolations } from "../a11y.ts";
import { expect, test } from "../support.ts";
import type { OpsReply } from "./answer.ts";
import { answer, fails, json, type Answers } from "./fixtures.ts";
import { callAsked, drafted, FLOWS, KINDS, OPEN, wordsAsked } from "./fixtures/flows.ts";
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
  await field(drawer, callSaid.kind.label).selectOption({ label: "Demo booking" });
  await field(drawer, copy.name).fill("Hello call");
  await field(drawer, copy.words).fill("Hello {first name}, is now a good time?");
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
      const added = steps(sent[1]?.body).find((step) => step.kind === "call" && step.name === "Hello call");
      // Nobody is rung with words nobody approved: they reach the step as they are approved.
      expect(added).toMatchObject({ call_kind: "demo_booking", script: { en: "", hi: "" }, asks: KINDS[0]?.finds });
      expect(sent[0]?.path).toBe(`/api/flows/after/calls/${added?.id ?? ""}/words`);
      expect(sent[0]?.body).toMatchObject({
        words: { call_kind: "demo_booking", script: { en: "Hello {{1}}, is now a good time?", hi: "" }, asks: [] },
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
  await drawer.getByText(said.languages.hi, { exact: true }).click();
  await field(drawer, copy.words).fill("नमस्ते {first name}, डेमो ₹500 में।");
  await drawer.getByText(said.languages.en, { exact: true }).click();
  await button(drawer, words.add.message).click();
  await expect(field(drawer, copy.words)).toHaveAccessibleDescription(said.errors.price);
  await expect(field(drawer, copy.words)).toHaveValue("नमस्ते {first name}, डेमो ₹500 में।");
  await drawer.getByText(said.languages.en, { exact: true }).click();
  await expect(field(drawer, copy.words)).toHaveValue("Hi {first name}, sorry this day didn’t work out.");
  await expect(field(drawer, copy.words)).not.toHaveAttribute("aria-invalid", "true");
});

/** The draft as the server takes it: an edit made from any mark but the flow's own is refused. */
const takenFrom =
  (standing: () => Flow, taken: Flow) =>
  (route: Route): Promise<void> => {
    const { based_on: from } = route.request().postDataJSON() as { based_on: string };
    return (from === standing().mark ? json({ flow: taken }) : fails(409, "superseded"))(route);
  };

test("keeps the same words once, though the step they are for is refused and sent again", async ({ page }) => {
  const sent: Sent[] = [];
  const theirs: Flow = { ...drafted(), mark: "mark-3" };
  let flow: Flow = OPEN;
  await open(page, {
    "GET /api/flows/{id}": (route) => json({ flow })(route),
    "POST /api/flow-messages": noting(sent, "words", json(ADDED, 201)),
    [DRAFT]: noting(
      sent,
      "step",
      takenFrom(() => flow, theirs),
    ),
  });
  const drawer = await add(page, "message");
  await fillMessage(drawer);
  flow = theirs;
  await button(drawer, words.add.message).click();
  await expect(drawer).toContainText(addAgainBy("Neha"));
  await expect(field(drawer, copy.name)).toHaveValue("Pick another day");
  await button(drawer, words.add.message).click();
  await expect(drawer).toHaveCount(0);
  expect(sent.map(({ to }) => to)).toEqual(["words", "step", "step"]);
});

test("asks for a call's kind and its name together, then shows what the kind finds out and is told", async ({
  page,
}) => {
  await open(page, {});
  const drawer = await add(page, "call");
  await button(drawer, words.add.call).click();
  await expect(field(drawer, callSaid.kind.label)).toHaveAccessibleDescription(callSaid.errors.kind);
  await expect(field(drawer, copy.name)).toHaveAccessibleDescription(copy.missing.name);
  await expect(drawer).not.toContainText(callSaid.finds.title);
  await field(drawer, callSaid.kind.label).selectOption({ label: "Demo booking" });
  await expect(drawer).toContainText("Morning, Evening");
  await expect(drawer).toContainText("First name, Language, Area, Whether we serve it");
});

test("names a call ops wrote on its card", async ({ page }) => {
  const [version] = OPEN.versions;
  if (!version?.definition) throw new Error("the flow has no version");
  const named = version.definition.steps.map((step) => (step.id === "ring" ? { ...step, name: "Hello call" } : step));
  const definition = { ...version.definition, steps: named };
  await open(page, { "GET /api/flows/{id}": json({ flow: { ...OPEN, versions: [{ ...version, definition }] } }) });
  await expect(page.locator('[data-step="ring"]').getByText("Hello call", { exact: true })).toBeVisible();
});

test("asks before typed words are left, and not where nothing was typed", async ({ page }) => {
  await open(page, {});
  for (const kind of ["message", "call"] as const) {
    const drawer = await add(page, kind);
    await button(drawer, CLOSE).click();
    await expect(drawer).toHaveCount(0);
    await add(page, kind);
    await field(drawer, copy.words).fill("Hello, is now a good time?");
    // The Hindi's box takes the English one's place, and what was typed in that is still asked about.
    await drawer.getByText(said.languages.hi, { exact: true }).click();
    const leaves = [
      () => button(drawer, CLOSE).click(),
      () => page.keyboard.press("Escape"),
      () => button(drawer, DISMISS.cancel).click(),
      () => page.goBack(),
    ];
    for (const leave of leaves) {
      await leave();
      await expect(page.getByText(said.unsaved.body([said.unsaved.of.en]))).toBeVisible();
      await button(page, said.unsaved.no).click();
      await expect(page.getByText(said.unsaved.asks)).toHaveCount(0);
    }
    await drawer.getByText(said.languages.en, { exact: true }).click();
    await expect(field(drawer, copy.words)).toHaveValue("Hello, is now a good time?");
    await button(drawer, DISMISS.cancel).click();
    await button(page, said.unsaved.yes).click();
    await expect(drawer).toHaveCount(0);
  }
});

for (const kind of ["message", "call"] as const)
  test(`goes back a page by Back from a new ${kind}, once told to leave its words`, async ({ page }) => {
    await open(page, { "GET /api/flows": json(FLOWS) });
    await page.goto("/settings/flows");
    await page.getByRole("link", { name: OPEN.name, exact: true }).click();
    const drawer = await add(page, kind);
    await field(drawer, copy.words).fill("Hello, is now a good time?");
    await page.goBack();
    await button(page.getByRole("dialog", { name: said.unsaved.asks }), said.unsaved.yes).click();
    await expect(page).toHaveURL(/\/settings\/flows$/);
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

test("keeps the form open where someone makes a draft first, though what is live was being read", async ({ page }) => {
  let flow: Flow = drafted();
  await open(page, {
    "GET /api/flows/{id}": (route) => json({ flow })(route),
    "POST /api/flows/{id}/discard": (route) => {
      flow = OPEN;
      return json({ flow })(route);
    },
    "POST /api/flow-messages": json(ADDED, 201),
    [DRAFT]: takenFrom(() => flow, flow),
  });
  await page.getByText(words.versions.live, { exact: true }).click();
  await button(page, words.discard.button).click();
  await button(page.getByRole("alertdialog").or(page.getByRole("dialog")), words.discard.button).click();
  await expect(button(page, words.discard.button)).toHaveCount(0);
  const drawer = await add(page, "message");
  await fillMessage(drawer);
  flow = { ...drafted(), mark: "mark-3" };
  await button(drawer, words.add.message).click();
  await expect(drawer).toContainText(addAgainBy("Neha"));
  await expect(field(drawer, copy.name)).toHaveValue("Pick another day");
});

test("leaves the keyboard on Add after a refusal, and on the page once it is added", async ({ page }) => {
  let isRefused = true;
  await open(page, {
    "POST /api/flow-messages": (route) =>
      (isRefused ? fails(400, "invalid_request", ["en.text.price"]) : json(ADDED, 201))(route),
    [DRAFT]: json({ flow: drafted() }),
  });
  const drawer = await add(page, "message");
  await fillMessage(drawer);
  await button(drawer, words.add.message).click();
  await expect(field(drawer, copy.words)).toHaveAttribute("aria-invalid", "true");
  await expect(button(drawer, words.add.message)).toBeFocused();
  isRefused = false;
  await page.keyboard.press("Enter");
  await expect(drawer).toHaveCount(0);
  expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe("BODY");
});
