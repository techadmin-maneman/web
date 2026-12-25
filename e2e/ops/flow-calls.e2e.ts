// A call's words in its drawer on its flow's page (docs/decisions/0441-calls-in-the-flows.md): changed, approved in both
// languages at once, discarded, left for the ones before, and tried on one of the team. No call is placed: every answer,
// person and flow is made up.

import type { Locator, Page, Route } from "@playwright/test";
import { callSaid } from "../../apps/ops/src/content/call-said.ts";
import { editing } from "../../apps/ops/src/content/flow-drawers.ts";
import { flowPage, flows } from "../../apps/ops/src/content/flows.ts";
import { said } from "../../apps/ops/src/content/said.ts";
import { timeline } from "../../apps/ops/src/content/timeline.ts";
import { CLOSE, DISMISS, EDITING } from "../../packages/ui/words.ts";
import { axeViolations } from "../a11y.ts";
import { expect, test } from "../support.ts";
import type { OpsReply } from "./answer.ts";
import { answer, fails, json, type Answers } from "./fixtures.ts";
import { drafted, FLOWS, KINDS, OPEN, wordsAsked } from "./fixtures/flows.ts";
import { holding } from "./fixtures/whoami.ts";
import { expectSending, heldBack } from "./form-drawer.ts";

type Call = OpsReply<"/api/flows/{id}/calls/{step}/words">["call"];
type Words = NonNullable<Call["going"]>["words"];
type Flow = OpsReply<"/api/flows/{id}">["flow"];
type Definition = NonNullable<Flow["versions"][number]["definition"]>;

const SIZES = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
];
const [GOING, NEWER] = ["0c0f3a52-6d1b-4c2e-9a41-5b7f1d2e3a06", "0c0f3a52-6d1b-4c2e-9a41-5b7f1d2e3a07"] as const;
const NEHA = { by: "neha.kapoor@maneman.test", at: "2027-08-31T06:00:00.000Z" };
const ARJUN = { by: "arjun.mehta@maneman.test", at: "2027-08-30T05:15:00.000Z" };

const saying = (en: string, hi: string): Words => ({
  call_kind: "demo_booking",
  script: { en, hi },
  asks: [{ key: "going_ahead", name: "Wants a fit", type: "yes_no" }],
  tries: 3,
  hours_apart: 2,
  longest: { days: 1 },
});
const HEARD = saying("Hello {{1}}, did you like the demo?", "नमस्ते {{1}}, डेमो कैसा लगा?");
const BEFORE = saying("Hello {{1}}, a word?", "नमस्ते {{1}}, बात करें?");
const NEW = saying("Hello {{1}}, do you have two minutes?", "नमस्ते {{1}}, क्या आपके पास दो मिनट हैं?");
const LIVE: Call = {
  locked: false,
  going: { words: HEARD, approved: ARJUN, revision: GOING },
  new: null,
  standing: null,
  leaves: null,
  history: [
    { words: HEARD, approved: ARJUN },
    { words: BEFORE, approved: NEHA },
  ],
  revision: GOING,
  longest: { script: 2000, name: 80 },
  calls_on: true,
};
const draftOf = (words: Words): Call => ({
  ...LIVE,
  new: { words, set: NEHA, approved: null, revision: NEWER },
  standing: "draft",
  leaves: "heard",
  revision: NEWER,
});
const DRAFT = draftOf(NEW);
const APPROVED: Call = {
  ...DRAFT,
  new: { words: NEW, set: NEHA, approved: ARJUN, revision: NEWER },
  standing: "approved",
};

const AT = "/api/flows/{id}/calls/{step}";
const ring = (page: Page) => page.locator('[data-step="ring"]');
const button = (within: Page | Locator, name: string) => within.getByRole("button", { name, exact: true });
/** The drawer open over the page, whichever it is: the call's, its approval or its test, each in the other's place. */
const drawerOf = (page: Page) => page.getByRole("dialog").last();

/** The call as the server has it, which a write may change before it is read again. */
interface Server {
  call: Call;
  readonly sent: unknown[];
}

async function open(page: Page, call: Call, extra: (server: Server) => Answers = () => ({})): Promise<Server> {
  const server: Server = { call, sent: [] };
  await answer(page, {
    "GET /api/flows/{id}": json({ flow: OPEN }),
    [`GET ${AT}/words`]: (route: Route) => json({ call: server.call })(route),
    "GET /api/step-testers": json({ people: [NEHA.by] }),
    ...extra(server),
  });
  await page.goto("/settings/flows/after");
  await ring(page).click();
  await expect(drawerOf(page).getByText(said.words, { exact: true }).first()).toBeVisible();
  return server;
}

/** Takes a write: keeps what it sent, leaves the call as given, and answers with it, or refuses it by a code. */
const takes =
  (server: Server, now: Call, refused?: string) =>
  (route: Route): Promise<void> => {
    server.sent.push(route.request().postDataJSON());
    server.call = now;
    return (refused === undefined ? json({ call: now }) : fails(409, refused))(route);
  };

for (const size of SIZES) {
  test(`changes a call's words, approves both languages, and offers the test, at ${String(size.width)} px`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    const oneChanged = draftOf(saying(NEW.script.en, HEARD.script.hi));
    const server = await open(page, LIVE, (on) => ({
      [`PATCH ${AT}/words`]: takes(on, oneChanged),
      [`POST ${AT}/words/approve`]: takes(on, APPROVED),
    }));
    const drawer = drawerOf(page);
    await expect(button(drawer, said.approve.title)).toHaveCount(0);
    await button(drawer, `${EDITING.change} ${said.words}`).click();
    await drawer.getByRole("textbox", { name: said.words }).fill("Hello {first name}, do you have two minutes?");
    await button(drawer, EDITING.save).click();
    const { en, hi } = said.languages;
    await expect(drawer).toContainText(said.notes.one(en, hi));
    // While the new words wait for a yes, a test would go in the old ones.
    await expect(button(drawer, said.test.title)).toHaveCount(0);
    expect(await axeViolations(page)).toEqual([]);
    await button(drawer, said.approve.title).click();
    await expect(drawerOf(page)).toContainText("do you have two minutes?");
    expect(await axeViolations(page)).toEqual([]);
    await button(drawerOf(page), said.approve.both).click();
    await expect(drawerOf(page)).toContainText(callSaid.notes.approved);
    await expect(button(drawerOf(page), said.test.title)).toBeVisible();
    await expect(button(drawerOf(page), said.approve.title)).toHaveCount(0);
    expect(server.sent).toEqual([
      { words: { ...HEARD, script: { ...HEARD.script, en: NEW.script.en } }, revision: GOING },
      { revision: NEWER },
    ]);
  });
}

test("holds the approval still while it is sent, and gives the keyboard back where it is left", async ({ page }) => {
  const { reply, release } = heldBack(json({ call: APPROVED }));
  await open(page, DRAFT, () => ({ [`POST ${AT}/words/approve`]: reply }));
  await button(page, said.approve.title).click();
  await button(drawerOf(page), DISMISS.cancel).click();
  await expect(button(page, said.approve.title)).toBeFocused();
  await button(page, said.approve.title).click();
  await button(drawerOf(page), said.approve.both).click();
  await expectSending(drawerOf(page));
  release();
  await expect(drawerOf(page)).toContainText(callSaid.notes.approved);
});

test("shows the words again where someone changed them before the approval, and approves none", async ({ page }) => {
  const theirs = draftOf(saying("Hello {{1}}, is this a good time?", NEW.script.hi));
  const at = "2027-08-31T07:30:00.000Z";
  const now: Call = { ...theirs, new: theirs.new && { ...theirs.new, set: { by: ARJUN.by, at } } };
  await open(page, DRAFT, (on) => ({ [`POST ${AT}/words/approve`]: takes(on, now, "superseded") }));
  await button(page, said.approve.title).click();
  await button(drawerOf(page), said.approve.both).click();
  await expect(drawerOf(page)).toContainText(said.approve.changed("Arjun Mehta", said.languages.en, at));
  await expect(drawerOf(page)).toContainText("is this a good time?");
  await expect(button(drawerOf(page), said.approve.both)).toBeEnabled();
});

test("discards the new words once asked, and says so where they were published first", async ({ page }) => {
  const published: Call = { ...LIVE, going: { words: NEW, approved: ARJUN, revision: NEWER }, revision: NEWER };
  const server = await open(page, DRAFT, (on) => ({
    [`POST ${AT}/words/give-up`]: (route: Route) =>
      takes(on, on.sent.length === 0 ? LIVE : published, on.sent.length === 0 ? undefined : "superseded")(route),
  }));
  const discard = async () => {
    await button(drawerOf(page), said.discard.button).click();
    const sheet = page.getByRole("alertdialog").or(page.getByRole("dialog")).last();
    await expect(sheet).toContainText(callSaid.discard.body);
    await button(sheet, said.discard.button).click();
  };
  await discard();
  await expect(button(page, said.discard.button)).toHaveCount(0);
  await expect(button(page, said.test.title)).toBeVisible();
  server.call = APPROVED;
  await page.reload();
  await ring(page).click();
  await discard();
  await expect(page.getByRole("alert").filter({ hasText: callSaid.discard.late })).toBeVisible();
  expect(server.sent).toEqual([{ revision: NEWER }, { revision: NEWER }]);
});

test("goes back to the words before once asked, naming those heard now", async ({ page }) => {
  const back: Call = {
    ...LIVE,
    new: { words: BEFORE, set: NEHA, approved: NEHA, revision: NEWER },
    standing: "approved",
    revision: NEWER,
  };
  const server = await open(page, LIVE, (on) => ({ [`POST ${AT}/words/go-back`]: takes(on, back) }));
  await drawerOf(page)
    .getByRole("button", { name: /^Use the words of/ })
    .click();
  const sheet = page.getByRole("alertdialog").or(page.getByRole("dialog")).last();
  await expect(sheet).toContainText(callSaid.back(false));
  await button(sheet, said.history.yes).click();
  await expect(drawerOf(page)).toContainText(callSaid.notes.approved);
  expect(server.sent).toEqual([{ revision: GOING, going_revision: GOING }]);
});

for (const size of SIZES) {
  test(`rings one of the team with the approved words and tells what it came to, at ${String(size.width)} px`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    const { reply, release } = heldBack(
      json({
        state: "ended",
        result: "done",
        seconds: 74,
        note: "Liked the look.",
        found: [{ name: "Wants a fit", type: "yes_no", answer: true }],
        transcript: [
          { who: "assistant", said: "Hello Neha, did you like the demo?" },
          { who: "person", said: "Yes, very much." },
        ],
      }),
    );
    const sent: unknown[] = [];
    await open(page, LIVE, () => ({
      [`POST ${AT}/test`]: (route: Route) => {
        sent.push(route.request().postDataJSON());
        return json({ state: "calling", call: "test-1" })(route);
      },
      [`GET ${AT}/test/{call}`]: reply,
    }));
    await button(page, said.test.title).click();
    await drawerOf(page).getByRole("combobox", { name: said.test.to }).selectOption(NEHA.by);
    await button(drawerOf(page), said.test.send).click();
    await expect(
      drawerOf(page)
        .getByRole("status")
        .filter({ hasText: callSaid.test.calling("Neha") }),
    ).toBeVisible();
    await expectSending(drawerOf(page));
    release();
    const drawer = drawerOf(page);
    await expect(drawer).toContainText(timeline.call.cameTo("done", 74));
    await expect(drawer).toContainText("Yes, very much.");
    expect(await axeViolations(page)).toEqual([]);
    expect(sent).toEqual([{ to: NEHA.by, language: "en", revision: GOING }]);
    await button(drawer, callSaid.test.again).click();
    await expect(button(drawerOf(page), said.test.send)).toBeVisible();
  });
}

test("says calls are off, with no test to send and the words still changeable", async ({ page }) => {
  await open(page, { ...LIVE, calls_on: false });
  await expect(drawerOf(page)).toContainText(callSaid.off);
  await expect(button(page, said.test.title)).toHaveCount(0);
  await expect(button(page, `${EDITING.change} ${said.words}`)).toBeVisible();
});

test("shows the words and nothing to press to who may only look", async ({ page }) => {
  await open(page, DRAFT, () => ({ "GET /api/whoami": holding("care_manager") }));
  const drawer = drawerOf(page);
  await expect(drawer).toContainText("do you have two minutes?");
  await expect(drawer.getByRole("button", { name: new RegExp(`^${EDITING.change}`) })).toHaveCount(0);
  for (const name of [said.approve.title, said.discard.button, said.test.title])
    await expect(button(drawer, name)).toHaveCount(0);
});

test("marks a call with words to approve on its card and its flow in the list", async ({ page }) => {
  const listed = { flows: FLOWS.flows.map((flow) => (flow.id === "after" ? { ...flow, new_words: "draft" } : flow)) };
  await answer(page, {
    "GET /api/flows": json(listed),
    "GET /api/flows/{id}": json({ flow: { ...OPEN, calls_to_approve: ["ring"] } }),
  });
  await page.goto("/settings/flows/after");
  await expect(ring(page)).toContainText(flowPage.toApprove);
  await page.goto("/settings/flows");
  await expect(page.getByRole("row").filter({ hasText: OPEN.name })).toContainText(flows.newWords.draft);
});

test("approves a message's words and a call's together from where the flow is published", async ({ page }) => {
  const FOLLOW_UP = "https://ops.maneman.test/api/message-words/consultation_follow_up_v3";
  const { message } = wordsAsked(FOLLOW_UP);
  const fresh = { text: "Hi {{1}}, thank you.", buttons: [], status: "draft" as const, reason: null, set: null };
  const revision = "0c0f3a52-6d1b-4c2e-9a41-5b7f1d2e3a08";
  const rewritten = {
    ...message,
    standing: "draft" as const,
    new: { en: fresh, hi: fresh, approved: null, went_out: null },
    revision,
  };
  const sent: unknown[] = [];
  const server = {
    flow: drafted([
      { check: "new_words", step: "follow_up", standing: "draft" },
      { check: "new_words", step: "ring", standing: "draft" },
    ]),
  };
  await answer(page, {
    "GET /api/flows/{id}": (route) => json(server)(route),
    [`GET ${AT}/words`]: json({ call: DRAFT }),
    "GET /api/message-words/{message}": json({ message: rewritten }),
    "POST /api/message-words/{message}/approve": (route) => {
      sent.push(["message", route.request().postDataJSON()]);
      return json({ message: { ...rewritten, standing: "approved" } })(route);
    },
    [`POST ${AT}/words/approve`]: (route: Route) => {
      sent.push(["call", route.request().postDataJSON()]);
      server.flow = drafted();
      return json({ call: APPROVED })(route);
    },
  });
  await page.goto("/settings/flows/after");
  await button(page, editing.publish.button).click();
  const publish = page.getByRole("dialog", { name: editing.publish.button });
  await expect(button(publish, editing.publish.yes)).toHaveCount(0);
  await button(publish, said.approve.title).click();
  const approval = page.getByRole("dialog", { name: said.approve.title });
  await expect(approval).toContainText("thank you.");
  await expect(approval).toContainText("do you have two minutes?");
  expect(await axeViolations(page)).toEqual([]);
  await button(approval, said.approve.all).click();
  await expect(button(publish, editing.publish.yes)).toBeVisible();
  expect(sent).toEqual([
    ["message", { revision }],
    ["call", { revision: NEWER }],
  ]);
});

test("says in sight why the words before were not gone back to, though asked for from the drawer's end", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, LIVE, (on) => ({ [`POST ${AT}/words/go-back`]: takes(on, DRAFT, "superseded") }));
  await drawerOf(page)
    .getByRole("button", { name: /^Use the words of/ })
    .first()
    .click();
  await button(page, said.history.yes).last().click();
  await expect(page.getByRole("alert").filter({ hasText: said.discard.moved })).toBeInViewport({ ratio: 1 });
});

for (const size of SIZES)
  test(`changes a call's kind, and names the branch that leaves with nothing to ask, at ${String(size.width)} px`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    const [version] = OPEN.versions;
    if (!version?.definition) throw new Error("the flow has no version");
    const { definition } = version;
    const asked = {
      ...{ id: "wants_fit", kind: "branch" as const, otherwise: "two_days" },
      paths: [{ when: [{ step: "ring", answer: "going_ahead", is: true as const }], next: "two_days" }],
    };
    const steps = (call_kind: string): Definition["steps"] => [
      ...definition.steps.map((step) => (step.kind === "call" ? { ...step, call_kind, next: "wants_fit" } : step)),
      asked,
    ];
    const flowOf = (kind: string): Flow => ({
      ...OPEN,
      versions: [{ ...version, definition: { ...definition, steps: steps(kind) } }],
    });
    const service = { ...HEARD, call_kind: "service_due", asks: KINDS[1]?.finds ?? [] };
    let [flow, call]: [Flow, Call] = [flowOf("demo_booking"), LIVE];
    const sent: unknown[] = [];
    await open(page, call, () => ({
      "GET /api/flows/{id}": (route: Route) => json({ flow })(route),
      [`GET ${AT}/words`]: (route: Route) => json({ call })(route),
      [`PATCH ${AT}/words`]: (route: Route) => {
        sent.push(route.request().postDataJSON());
        const next = { words: service, set: NEHA, approved: null, revision: NEWER };
        call = { ...call, new: next, standing: "draft", leaves: "heard", revision: NEWER };
        flow = flowOf("service_due");
        return json({ call })(route);
      },
    }));
    const drawer = drawerOf(page);
    await expect(drawer.getByRole("link", { name: "Demo booking" })).toBeVisible();
    // First under the drawer's head while nothing is said over it, with neither room nor a line above.
    const row = drawer.locator('[role="status"]:first-child + *');
    await expect(row).toContainText(callSaid.kind.label);
    await expect(row).toHaveCSS("border-top-width", "0px");
    const top = async (of: Locator) => (await of.boundingBox())?.y;
    expect(await top(row)).toBe(await top(drawer.locator("[data-drawer-body]")));
    await button(drawer, `${EDITING.change} ${callSaid.kind.label}`).click();
    await drawer.getByRole("combobox", { name: callSaid.kind.label }).selectOption({ label: "Service due" });
    await button(drawer, EDITING.save).click();
    const lost = [{ answer: "Wants a fit", choice: null }];
    await expect(drawer).toContainText(callSaid.kind.notes.lost("Service due", lost, 1, "Demo booking"));
    await expect(row).toHaveCSS("border-top-width", "1px");
    expect(sent).toMatchObject([{ words: { call_kind: "service_due", script: HEARD.script }, revision: GOING }]);
    await expect(drawer).toContainText("Wants a service");
    expect(await axeViolations(page)).toEqual([]);
    await button(drawer, CLOSE).click();
    await expect(page.locator('[data-step="wants_fit"]')).toContainText(flowPage.answerGone);
  });
