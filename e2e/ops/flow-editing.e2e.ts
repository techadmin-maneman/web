// A flow changed on its page (docs/decisions/0436-flows-as-data.md): its draft checked and published, discarded, the flow
// switched off and on, and what is added to it. Every flow, person and count is made up.

import type { Locator, Page, Route } from "@playwright/test";
import {
  fallAdded,
  fallChanged,
  fallRemoved,
  OWN,
  removed,
  waitAdded,
  waitPast,
} from "../../apps/ops/src/flows/flow-edit.ts";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { answer, empty, fails, json, type Answers } from "./fixtures.ts";
import { drafted, OPEN, wordsAsked } from "./fixtures/flows.ts";
import { holding } from "./fixtures/whoami.ts";
import { expectSending, heldBack } from "./form-drawer.ts";
import { UNCONFIRMED } from "../../apps/ops/src/content/common.ts";
import { drawers, editing as words, supersededBy } from "../../apps/ops/src/content/flow-drawers.ts";
import { flowChanges } from "../../src/policy/flow-diff.ts";
import { FlowDefinition } from "../../src/policy/flows.ts";
import { CHANGES, flowPage, flows, steps } from "../../apps/ops/src/content/flows.ts";
import { said } from "../../apps/ops/src/content/said.ts";
import { DISMISS, EDITING } from "../../packages/ui/words.ts";

type Flow = typeof OPEN;

const PHONE = { width: 390, height: 844 };
const LAPTOP = { width: 1440, height: 900 };

const at = (page: Page, step: string) => page.locator(`[data-step="${step}"]`);
const button = (page: Page | Locator, name: string) => page.getByRole("button", { name, exact: true });
const drawerOf = (page: Page, name: string) => page.getByRole("dialog", { name });
const box = (drawer: Locator, label: string) => drawer.getByRole("combobox", { name: label, exact: true });

/** The flow as the server has it, which a write may change before it is read again. */
interface Server {
  flow: Flow;
  readonly sent: unknown[];
}

async function open(page: Page, flow: Flow, extra: (server: Server) => Answers = () => ({})): Promise<Server> {
  const server: Server = { flow, sent: [] };
  await answer(page, {
    "GET /api/flows/{id}": (route) => json({ flow: server.flow })(route),
    "GET /api/message-words/{message}": (route) => json(wordsAsked(route.request().url()))(route),
    ...extra(server),
  });
  await page.goto("/settings/flows/after");
  await expect(at(page, "follow_up")).toBeVisible();
  return server;
}

const FOLLOW_UP = "https://ops.maneman.test/api/message-words/consultation_follow_up_v3";
const MARK = "11111111-1111-4111-8111-000000000001";
const NEHA = { by: "neha.kapoor@maneman.test", at: "2027-08-31T06:00:00.000Z" };
/** The follow-up with new words in both languages, nobody having approved them. */
function rewritten(): ReturnType<typeof wordsAsked>["message"] {
  const { message } = wordsAsked(FOLLOW_UP);
  const fresh = { text: "Hi {{1}}, thank you.", buttons: [], status: "draft" as const, reason: null, set: null };
  return { ...message, standing: "draft", new: { en: fresh, hi: fresh, approved: null, went_out: null } };
}

/** Takes a write: keeps what it sent, leaves the flow as given, and answers with it, or refuses it by a code. */
const takes =
  (server: Server, now: Flow, refused?: string) =>
  (route: Route): Promise<void> => {
    server.sent.push(route.request().postDataJSON());
    server.flow = now;
    return (refused === undefined ? json({ flow: now }) : fails(409, refused))(route);
  };

/** Whether a closed box cuts the words of what is chosen in it. */
const isCut = (box: Locator): Promise<boolean> =>
  box.evaluate((drawn: HTMLSelectElement) => {
    const probe = document.createElement("span");
    probe.style.cssText = `position:absolute;white-space:nowrap;font:${getComputedStyle(drawn).font}`;
    probe.textContent = drawn.selectedOptions[0]?.text ?? "";
    drawn.after(probe);
    const { width } = probe.getBoundingClientRect();
    probe.remove();
    return width > drawn.clientWidth - 40;
  });

/** What a closed box shows of each of its choices, in whole words: no two may read the same, though a long one is cut. */
async function tellsApart(select: Locator): Promise<void> {
  const shown = await select.evaluate((drawn: HTMLSelectElement) => {
    const pen = document.createElement("canvas").getContext("2d");
    if (pen === null) throw new Error("nothing to measure with");
    pen.font = getComputedStyle(drawn).font;
    const fits = (words: string) => pen.measureText(words).width <= drawn.clientWidth - 40;
    return [...drawn.options].map(({ text }) => {
      const words = text.split(" ");
      while (words.length > 1 && !fits(words.join(" "))) words.pop();
      return words.join(" ");
    });
  });
  expect(shown.length).toBeGreaterThan(1);
  expect(shown.filter((words, at) => shown.indexOf(words) !== at)).toEqual([]);
}

async function add(page: Page, kind: keyof typeof words.add.kinds): Promise<void> {
  const opener = page.getByRole("button", { name: new RegExp(`^(${words.add.here}: .+|${words.add.step})$`) }).first();
  await opener.click();
  await button(opener.locator(".."), words.add.kinds[kind]).click();
}

test("publishes a draft whose checks are met, and shows it as it is live", async ({ page }) => {
  const server = await open(page, drafted(), (on) => ({
    "POST /api/flows/{id}/publish": takes(on, { ...OPEN, on_older: 5 }),
  }));
  await expect(page.getByText(flows.notPublished(1), { exact: true })).toBeVisible();
  await button(page, words.publish.button).click();
  const drawer = drawerOf(page, words.publish.button);
  await expect(drawer).toContainText(words.publish.finish(6));
  await expect(drawer).toContainText(words.checks.waits);
  expect(await axeViolations(page)).toEqual([]);
  await button(drawer, words.publish.yes).click();
  await expect(page.getByText(words.publish.done)).toBeVisible();
  await expect(drawer).toHaveCount(0);
  await expect(page.getByText(flows.notPublished(1), { exact: true })).toHaveCount(0);
  await expect(button(page, words.publish.button)).toHaveCount(0);
  await expect(page.getByText("6 clients in it now, 5 on an older version", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
  expect(server.sent).toEqual([{ based_on: "mark-2" }]);
});

test("holds the drawer still while it publishes", async ({ page }) => {
  const { reply, release } = heldBack(json({ flow: OPEN }));
  await open(page, drafted(), () => ({ "POST /api/flows/{id}/publish": reply }));
  await button(page, words.publish.button).click();
  const drawer = drawerOf(page, words.publish.button);
  await button(drawer, words.publish.yes).click();
  await expectSending(drawer);
  release();
  await expect(page.getByText(words.publish.done)).toBeVisible();
});

test("publishes nothing while a check is not met, and says which", async ({ page }) => {
  await open(page, drafted([{ check: "approved", step: "follow_up" }]));
  await button(page, words.publish.button).click();
  const drawer = drawerOf(page, words.publish.button);
  await expect(drawer).toContainText(words.faults.approved(OPEN.name));
  await expect(drawer).not.toContainText(words.checks.approved);
  await expect(button(drawer, words.publish.yes)).toHaveCount(0);
});

test("opens the words to approve from where the flow is published, and comes back to it", async ({ page }) => {
  await open(page, drafted([{ check: "new_words", step: "follow_up", standing: "draft" }]), () => ({
    "GET /api/message-words/{message}": json({ message: rewritten() }),
  }));
  await button(page, words.publish.button).click();
  const drawer = drawerOf(page, words.publish.button);
  await expect(button(drawer, words.publish.yes)).toHaveCount(0);
  await button(drawer, said.approve.title).click();
  const approval = drawerOf(page, said.approve.title);
  await expect(button(approval, said.approve.both)).toBeVisible();
  await button(approval, DISMISS.cancel).click();
  await expect(button(drawer, said.approve.title)).toBeFocused();
});

test("gives the keyboard back to what opened the approval, and the test", async ({ page }) => {
  const server = { message: rewritten() };
  await open(page, OPEN, () => ({
    "GET /api/message-words/{message}": (route) => json(server)(route),
    "GET /api/step-testers": json({ people: ["neha.kapoor@maneman.test"] }),
  }));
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
  await expect(box(drawerOf(page, said.test.title), said.test.to)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(button(page, said.test.title)).toBeFocused();
});

test("says in sight why words were not gone back to, though asked for from the drawer's end", async ({ page }) => {
  await page.setViewportSize(PHONE);
  const { message } = wordsAsked(FOLLOW_UP);
  const { en, hi } = message.going;
  const history = [NEHA, null, null].map((approved) => ({ en, hi, approved }));
  await open(page, OPEN, () => ({
    "GET /api/message-words/{message}": json({
      message: { ...message, going: { ...message.going, revision: MARK }, history },
    }),
    "POST /api/message-words/{message}/go-back": fails(409, "superseded"),
  }));
  await at(page, "follow_up").click();
  const use = page.getByRole("button", { name: /^Use the words of/ });
  await use.scrollIntoViewIfNeeded();
  const told = page.getByText(said.discard.moved, { exact: true });
  await use.click();
  await button(page, said.history.yes).click();
  await expect(told).toBeInViewport();
});

test("says who a test went to in the foot, which stays as tall as it was", async ({ page }) => {
  await open(page, OPEN, () => ({
    "GET /api/step-testers": json({ people: ["neha.kapoor@maneman.test"] }),
    "POST /api/message-words/{message}/test": empty(),
  }));
  await at(page, "follow_up").click();
  const opener = button(page, said.test.title);
  const foot = opener.locator("..");
  await expect(opener).toBeVisible();
  const { height = 0 } = (await foot.boundingBox()) ?? {};
  await opener.click();
  const drawer = drawerOf(page, said.test.title);
  await box(drawer, said.test.to).selectOption("neha.kapoor@maneman.test");
  await button(drawer, said.test.send).click();
  await expect(foot.getByText(said.test.sent("Neha Kapoor"))).toBeVisible();
  expect((await foot.boundingBox())?.height).toBe(height);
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

test("shows the changes and checks as they are now where someone changed the flow first", async ({ page }) => {
  const theirs: Flow = { ...drafted([{ check: "approved", step: "follow_up" }]), mark: "mark-3" };
  await open(page, drafted(), (on) => ({ "POST /api/flows/{id}/publish": takes(on, theirs, "superseded") }));
  await button(page, words.publish.button).click();
  const drawer = drawerOf(page, words.publish.button);
  await button(drawer, words.publish.yes).click();
  await expect(drawer.getByRole("alert")).toContainText(
    words.publish.movedBy("Neha", theirs.draft_state?.edited_at ?? ""),
  );
  await expect(drawer).toContainText(words.faults.approved(OPEN.name));
  await expect(button(drawer, words.publish.yes)).toHaveCount(0);
});

test("says on the page that someone else published the draft, with no drawer left", async ({ page }) => {
  await open(page, drafted(), (on) => ({ "POST /api/flows/{id}/publish": takes(on, OPEN, "superseded") }));
  await button(page, words.publish.button).click();
  await button(drawerOf(page, words.publish.button), words.publish.yes).click();
  await expect(page.getByRole("alert").filter({ hasText: words.publish.gone })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("switches a flow off, those in it stopped too where asked, and on again", async ({ page }) => {
  const off: Flow = { ...OPEN, on: false, in_it: 0 };
  let next = off;
  const server = await open(page, OPEN, (on) => ({
    "POST /api/flows/{id}/switch": (route) => {
      const reply = takes(on, next)(route);
      next = OPEN;
      return reply;
    },
  }));
  await button(page, words.turn.off).click();
  const drawer = drawerOf(page, words.turn.off);
  await expect(drawer).toContainText(words.turn.inIt(6));
  expect(await axeViolations(page)).toEqual([]);
  await drawer.getByText(words.turn.choices.stop, { exact: true }).click();
  await button(drawer, words.turn.off).click();
  await expect(drawer).toHaveCount(0);
  await expect(page.getByText(flows.status.off, { exact: true })).toBeVisible();
  await expect(page.getByText(words.turn.done.off)).toBeVisible();
  await button(page, words.turn.on).click();
  await expect(button(page, words.turn.off)).toBeVisible();
  await expect(page.getByText(words.turn.done.on)).toBeVisible();
  expect(server.sent).toEqual([
    { on: false, stop_them: true },
    { on: true, stop_them: false },
  ]);
});

test("asks once before a flow nobody is in goes off, and before a draft is discarded", async ({ page }) => {
  const empty: Flow = { ...drafted(), in_it: 0 };
  const server = await open(page, empty, (on) => ({
    "POST /api/flows/{id}/discard": takes(on, { ...OPEN, in_it: 0 }),
  }));
  await button(page, words.turn.off).click();
  await expect(page.getByText(words.turn.asks)).toBeVisible();
  await button(page, words.turn.keep).click();
  await button(page, words.discard.button).click();
  await expect(page.getByText(words.discard.asks(1))).toBeVisible();
  await button(page.getByRole("alertdialog").or(page.getByRole("dialog")), words.discard.button).click();
  await expect(button(page, words.discard.button)).toHaveCount(0);
  await expect(page.getByText(words.discard.done)).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
  expect(server.sent).toEqual([{ based_on: "mark-2" }]);
});

/** How far what is around the canvas scrolls, furthest. */
async function scrollsAround(page: Page): Promise<number> {
  const over = await at(page, "follow_up").evaluate((step) => {
    const canvas = step.closest("[role=region]");
    const around: number[] = [];
    for (let each = canvas?.parentElement ?? null; each !== null; each = each.parentElement)
      if (each === document.documentElement || /auto|scroll/.test(getComputedStyle(each).overflowY))
        around.push(each.scrollHeight - each.clientHeight);
    return around;
  });
  expect(over.length).toBeGreaterThan(0);
  return Math.max(...over);
}

test("fits the window under a draft, so that the canvas alone scrolls", async ({ page }) => {
  await page.setViewportSize(LAPTOP);
  await open(page, drafted());
  expect(await scrollsAround(page)).toBeLessThanOrEqual(0);
});

test("fits the window where a wait far down is out of order, which it says aloud alone", async ({ page }) => {
  await page.setViewportSize(LAPTOP);
  const flow = drafted();
  const read = {
    id: flow.id,
    definition: FlowDefinition.parse(flow.versions[0]?.definition),
    links: [],
    reminder_hour: 18,
  };
  // Three more, one under another, on the way everyone goes: a path's own are held by the path.
  const definition = ["added_wait_1", "added_wait_2", "added_wait_3"].reduce((was, id) => {
    const wait = { id, counted: { side: "after", moment: "visit" }, past: "on", unit: "days", many: 2 } as const;
    return waitAdded({ ...read, definition: was }, "two_days", wait) ?? was;
  }, read.definition);
  const changed = { definition, swapped: [{ step: "added_wait_1", before: "week_none" }], problems: ["Out of order"] };
  await open(page, { ...flow, versions: flow.versions.map((each, n) => (n === 0 ? { ...each, ...changed } : each)) });
  const said = at(page, "added_wait_1").getByText(flowPage.isSwapped);
  expect(await said.evaluate((words) => words.getBoundingClientRect().top)).toBeGreaterThan(LAPTOP.height);
  expect(await scrollsAround(page)).toBeLessThanOrEqual(0);
});

for (const size of [LAPTOP, PHONE]) {
  test(`marks a fall-off that changed with a dot, and says one with no step yet ends, at ${String(size.width)} px`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    const was = drafted();
    const [draft] = was.versions;
    const now = FlowDefinition.parse(draft?.definition);
    const falls = { at: "going_ahead:0", happens: "own_patch_unmarked", to: "still_going_ahead" } as const;
    const added = { at: "going_ahead:0", happens: "first_fit_booked", to: OWN } as const;
    const definition = fallAdded(fallChanged(now, "going_ahead.unmarked", falls, "added_end_2"), added, {
      fall: "added_fall_1",
      end: "added_end_1",
    });
    const changes = flowChanges(now, definition);
    const versions = was.versions.map((version, at) => (at === 0 ? { ...version, definition } : version));
    await open(page, { ...was, versions, draft_state: was.draft_state && { ...was.draft_state, changes } });
    const head = at(page, "path:going_ahead:0");
    const dots = head.getByRole("img");
    await expect(dots).toHaveCount(2);
    for (const dot of await dots.all()) expect(await dot.boundingBox()).toMatchObject({ width: 8, height: 8 });
    await expect(head.getByText(steps.ends.done, { exact: true })).toBeVisible();
    await expect(head).not.toContainText("0 steps");
  });
}

test("keeps the key to what changed where a fall-off taken out leaves nothing to mark", async ({ page }) => {
  await page.setViewportSize(LAPTOP);
  const was = drafted();
  const now = FlowDefinition.parse(was.versions[0]?.definition);
  const definition = fallRemoved(now, "going_ahead.unmarked");
  const changes = flowChanges(now, definition);
  const versions = was.versions.map((version, at) => (at === 0 ? { ...version, definition } : version));
  await open(page, { ...was, versions, draft_state: was.draft_state && { ...was.draft_state, changes } });
  await expect(page.getByText(flowPage.changed, { exact: true })).toBeVisible();
  await expect(page.getByRole("img", { name: flowPage.changed })).toHaveCount(1);
});

test("gives the keyboard to the heading once a step is removed", async ({ page }) => {
  const was = drafted();
  const versions = was.versions.map((version) =>
    version.published_at === null && version.definition !== null
      ? { ...version, definition: removed(version.definition, "follow_up") }
      : version,
  );
  const without: Flow = { ...was, versions };
  await open(page, OPEN, (on) => ({ "POST /api/flows/{id}/draft": takes(on, without) }));
  await at(page, "follow_up").click();
  await button(page, words.remove.step).click();
  await button(
    page.getByRole("alertdialog").or(page.getByRole("dialog", { name: words.remove.asks })),
    words.remove.step,
  ).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
});

for (const size of [LAPTOP, PHONE]) {
  test(`says in sight that an end was refused, till something else is opened, at ${String(size.width)} px`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    const server = await open(page, OPEN, (on) => ({
      "POST /api/flows/{id}/draft": takes(on, OPEN, "not_changeable"),
    }));
    const refused = page.getByRole("alert").filter({ hasText: words.errors.not_changeable });
    const end = async () => {
      await add(page, "end");
      if (size === PHONE) await button(drawerOf(page, words.add.end), words.add.end).click();
      await button(page, words.end.yes).click();
    };
    await end();
    await expect(refused).toBeInViewport({ ratio: 1 });
    if (size === LAPTOP) expect(await scrollsAround(page)).toBeLessThanOrEqual(0);
    await end();
    await expect(refused).toBeInViewport({ ratio: 1 });
    expect(server.sent).toHaveLength(2);
    await at(page, "follow_up").click();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(refused).toHaveCount(0);
  });
}

test("lets a path's name of the greatest length be changed again", async ({ page }) => {
  const longest = "Lost, ".repeat(10);
  const versions = OPEN.versions.map((version) => ({
    ...version,
    definition: version.definition && {
      ...version.definition,
      asides: version.definition.asides?.map((aside) => ({ ...aside, name: longest })),
    },
  }));
  await open(page, { ...OPEN, versions });
  await at(page, "path:aside:lost_path").getByRole("button").first().click();
  await expect(page.getByRole("dialog").getByRole("button", { name: new RegExp(drawers.name) })).toBeVisible();
});

test("adds a wait where it was asked for, and gives the keyboard back", async ({ page }) => {
  const server = await open(page, OPEN, (on) => ({ "POST /api/flows/{id}/draft": takes(on, drafted()) }));
  await add(page, "wait");
  const drawer = drawerOf(page, words.add.wait);
  await button(drawer, words.add.wait).click();
  await expect(drawer.getByRole("paragraph").filter({ hasText: words.length(0, 365) })).toBeVisible();
  expect(server.sent).toEqual([]);
  await box(drawer, drawers.comesAfter).selectOption({ label: drawers.theStart });
  await drawer.getByRole("textbox").or(drawer.getByRole("spinbutton")).fill("4");
  await button(drawer, words.add.wait).click();
  await expect(drawer).toHaveCount(0);
  await expect(page.getByText(flows.notPublished(1), { exact: true })).toBeVisible();
  // The plus that was pressed: the first there is.
  await expect(page.getByRole("button", { name: `${words.add.here}: ` }).first()).toBeFocused();
  const [kept] = server.sent as { based_on: string; definition: Flow["versions"][number]["definition"] }[];
  expect(kept?.based_on).toBe("mark-1");
  const added = kept?.definition?.steps.find((step) => step.kind === "wait" && step.next === "few_hours");
  expect(added).toMatchObject({ until: { by: { days: 4 } } });
});

for (const size of [LAPTOP, PHONE]) {
  test(`keeps the keyboard on a branch's boxes as they come and go, each in line, at ${String(size.width)} px`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    await open(page, OPEN);
    await add(page, "branch");
    const drawer = drawerOf(page, words.add.branch);
    await box(drawer, drawers.if).selectOption({ index: 1 });
    await button(drawer, words.add.condition).click();
    const second = box(drawer, drawers.orIf);
    await expect(second).toBeFocused();
    const [asks, leads, cross] = [second, box(drawer, drawers.then).nth(1), button(drawer, words.removeAsk)];
    const middle = async (part: Locator) => {
      const found = await part.boundingBox();
      return found === null ? 0 : Math.round(found.y + found.height / 2);
    };
    // The cross stands by the condition it takes off, and where that leads is beneath, each as wide as the form.
    expect(await middle(cross)).toBe(await middle(asks));
    expect(await middle(leads)).toBeGreaterThan(await middle(asks));
    await second.selectOption({ label: "WhatsApp about launches not given" });
    expect(await isCut(asks)).toBe(false);
    expect(await axeViolations(page)).toEqual([]);
    await cross.click();
    await expect(second).toHaveCount(0);
    await expect(drawer.getByRole("combobox").first()).toBeFocused();
  });
}

test("offers another condition before the first is chosen, and asks for the first left blank", async ({ page }) => {
  const server = await open(page, OPEN);
  await add(page, "branch");
  const drawer = drawerOf(page, words.add.branch);
  await button(drawer, words.add.condition).click();
  await expect(box(drawer, drawers.orIf)).toBeFocused();
  await button(drawer, words.add.branch).click();
  await expect(box(drawer, drawers.if)).toHaveAttribute("aria-invalid", "true");
  await expect(box(drawer, drawers.orIf)).not.toHaveAttribute("aria-invalid", "true");
  expect(server.sent).toEqual([]);
});

test("says why a branch that nobody goes on from is not added", async ({ page }) => {
  const server = await open(page, OPEN);
  await add(page, "branch");
  const drawer = drawerOf(page, words.add.branch);
  await box(drawer, drawers.comesAfter).selectOption({ label: drawers.theStart });
  await box(drawer, drawers.if).selectOption({ index: 1 });
  const later = { label: "After the demo" };
  await box(drawer, drawers.then).selectOption(later);
  await box(drawer, words.add.otherwise).selectOption(later);
  await button(drawer, words.add.branch).click();
  await expect(drawer.getByText(words.add.skips)).toBeVisible();
  expect(server.sent).toEqual([]);
});

test("ends the flow from a phone's one button, at the place chosen", async ({ page }) => {
  await page.setViewportSize(PHONE);
  const server = await open(page, OPEN, (on) => ({ "POST /api/flows/{id}/draft": takes(on, drafted()) }));
  await button(page, words.add.step).click();
  await button(page, words.add.kinds.end).click();
  const drawer = drawerOf(page, words.add.end);
  await box(drawer, drawers.comesAfter).selectOption({ label: drawers.theStart });
  await button(drawer, words.add.end).click();
  await expect(drawer).toHaveCount(0);
  expect(server.sent).toEqual([]);
  await button(page, words.end.yes).click();
  await expect(page.getByText(flows.notPublished(1), { exact: true })).toBeVisible();
  const [kept] = server.sent as { definition: { steps: { kind: string }[] } }[];
  expect(kept?.definition.steps[0]?.kind).toBe("end");
});

test("keeps the keyboard on a condition's boxes in its row, and as Add condition opens and closes", async ({
  page,
}) => {
  await open(page, OPEN);
  await at(page, "going_ahead").click();
  const drawer = page.getByRole("dialog");
  await button(drawer, words.add.condition).click();
  await expect(box(drawer, drawers.if)).toBeFocused();
  await button(drawer, "Cancel").click();
  await expect(button(drawer, words.add.condition)).toBeFocused();
  await drawer
    .getByRole("button", { name: /^(Edit|Change)/ })
    .first()
    .click();
  await button(drawer, words.orAnother).click();
  await expect(box(drawer, drawers.orIf)).toBeFocused();
});

test("gives Or another a finger's height on a phone", async ({ page }) => {
  await open(page, OPEN);
  await page.setViewportSize({ width: 390, height: 844 });
  await at(page, "going_ahead").click();
  const drawer = page.getByRole("dialog");
  await drawer
    .getByRole("button", { name: /^(Edit|Change)/ })
    .first()
    .click();
  const { height = 0 } = (await button(drawer, words.orAnother).boundingBox()) ?? {};
  expect(height).toBeGreaterThanOrEqual(44);
});

test("says who changed the flow first where a row or an added step is refused, and keeps what was typed", async ({
  page,
}) => {
  const theirs: Flow = { ...drafted(), mark: "mark-3" };
  await open(page, OPEN, (on) => ({ "POST /api/flows/{id}/draft": takes(on, theirs, "superseded") }));
  await at(page, "few_hours").click();
  const row = drawerOf(page, drawers.titles.wait);
  await row
    .getByRole("button", { name: /^(Edit|Change)/ })
    .first()
    .click();
  const many = row.getByRole("textbox").or(row.getByRole("spinbutton"));
  await many.fill("5");
  await button(row, "Save").click();
  await expect(row).toContainText(supersededBy("Neha"));
  await expect(many).toHaveValue("5");
  await page.reload();
  await add(page, "wait");
  const added = drawerOf(page, words.add.wait);
  await added.getByRole("textbox").or(added.getByRole("spinbutton")).fill("4");
  await button(added, words.add.wait).click();
  await expect(added).toContainText(supersededBy("Neha"));
});

test("says an edit whose answer never came may have saved, and keeps what was typed", async ({ page }) => {
  await open(page, OPEN, () => ({ "POST /api/flows/{id}/draft": (route) => route.abort("connectionreset") }));
  await at(page, "few_hours").click();
  const row = drawerOf(page, drawers.titles.wait);
  await row
    .getByRole("button", { name: /^(Edit|Change)/ })
    .first()
    .click();
  const many = row.getByRole("textbox").or(row.getByRole("spinbutton"));
  await many.fill("5");
  await button(row, "Save").click();
  await expect(row).toContainText(UNCONFIRMED);
  await expect(many).toHaveValue("5");
});

test("only reads for a Care manager", async ({ page }) => {
  await open(page, drafted(), () => ({ "GET /api/whoami": holding("care_manager") }));
  for (const name of [words.publish.button, words.discard.button, words.turn.off, words.add.at(drawers.theStart)])
    await expect(button(page, name)).toHaveCount(0);
  await at(page, "few_hours").click();
  const drawer = drawerOf(page, drawers.titles.wait);
  await expect(drawer).toContainText("3 hours after the demo");
  // Its Close alone: no row to change, nothing to remove.
  await expect(drawer.getByRole("button")).toHaveCount(1);
});

test("only reads a message's words, new and past, for a Care manager", async ({ page }) => {
  const past = (text: string) => ({ en: { text, buttons: [] }, hi: null, approved: null });
  const history = [past("Hi {{1}}, your demo is done."), past("Hi {{1}}, how was the demo?")];
  const server = { message: { ...rewritten(), history } };
  await open(page, OPEN, () => ({
    "GET /api/whoami": holding("care_manager"),
    "GET /api/message-words/{message}": (route) => json(server)(route),
  }));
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

test("offers no two places that read alike to a fall-off, new or there already", async ({ page }) => {
  const readAlike = async (drawer: Locator) => {
    const names = (await box(drawer, drawers.theyGoTo).locator("option").allTextContents()).filter(Boolean);
    expect(names.length).toBeGreaterThan(3);
    return names.filter((name, at) => names.indexOf(name) !== at);
  };
  await open(page, OPEN);
  await add(page, "fall");
  expect(await readAlike(drawerOf(page, words.add.fall))).toEqual([]);
  await page.reload();
  await at(page, "path:going_ahead:0").getByRole("button").first().click();
  await drawerOf(page, drawers.titles.path).getByRole("button", { name: CHANGES.own_patch_unmarked }).click();
  const drawer = drawerOf(page, drawers.titles.fall);
  await button(drawer, `Change ${drawers.theyGoTo}`).click();
  expect(await readAlike(drawer)).toEqual([]);
  await tellsApart(box(drawer, drawers.theyGoTo));
});

test("offers a fall-off with steps of its own the flow's one end, once", async ({ page }) => {
  const read = FlowDefinition.parse(OPEN.versions[0]?.definition);
  const own = { at: "going_ahead:0", happens: "own_patch_unmarked", to: OWN } as const;
  const definition = fallChanged(read, "going_ahead.unmarked", own, "added_end_1");
  await open(page, { ...OPEN, versions: OPEN.versions.map((each) => ({ ...each, definition })) });
  await at(page, "path:going_ahead:0").getByRole("button").first().click();
  await drawerOf(page, drawers.titles.path).getByRole("button", { name: CHANGES.own_patch_unmarked }).click();
  const drawer = drawerOf(page, drawers.titles.fall);
  await button(drawer, `Change ${drawers.theyGoTo}`).click();
  const ends = box(drawer, drawers.theyGoTo).locator("option", { hasText: new RegExp(`^${steps.ends.done}$`) });
  await expect(ends).toHaveCount(1);
  await expect(ends).toHaveAttribute("value", "end");
});

test("offers the next wait only where everyone comes to the same one", async ({ page }) => {
  await open(page, OPEN);
  const drawer = drawerOf(page, drawers.titles.wait);
  for (const [wait, skips] of [
    ["few_hours", [drawers.skips]],
    // A branch follows it, with a wait on each path.
    ["two_days", []],
  ] as const) {
    await at(page, wait).click();
    await button(drawer, `Change ${drawers.ifPast}`).click();
    const offered = box(drawer, drawers.ifPast).locator("option");
    await expect(offered).toHaveText([drawers.goesStraightOn, ...skips, drawers.leaves]);
    await page.reload();
  }
});

test("names the wait a skip leads to past the next one, and offers the next one", async ({ page }) => {
  const live = FlowDefinition.parse(OPEN.versions[0]?.definition);
  const read = { id: OPEN.id, links: [], reminder_hour: 18 };
  const skips = waitPast(live, "few_hours", "skip");
  const wait = {
    id: "nearer",
    counted: { side: "after", moment: "visit" },
    past: "on",
    unit: "days",
    many: 1,
  } as const;
  const definition = waitAdded({ ...read, definition: skips }, "few_hours", wait);
  if (definition === null) throw new Error("no such edit");
  await page.setViewportSize(LAPTOP);
  const flow = { ...OPEN, versions: OPEN.versions.map((each) => ({ ...each, definition })) };
  const server = await open(page, flow, (on) => ({ "POST /api/flows/{id}/draft": takes(on, drafted()) }));
  await at(page, "few_hours").click();
  const drawer = drawerOf(page, drawers.titles.wait);
  await expect(drawer).toContainText(drawers.skipsTo("2 days after the demo"));
  await button(drawer, `Change ${drawers.ifPast}`).click();
  const past = box(drawer, drawers.ifPast);
  await expect(past.locator("option:checked")).toHaveText(drawers.skipsTo("2 days after the demo"));
  // Its box under its name, the whole line wide.
  const [name, held] = [
    await drawer.getByText(drawers.ifPast, { exact: true }).boundingBox(),
    await past.boundingBox(),
  ];
  expect(held?.x).toBe(name?.x);
  await past.selectOption({ label: drawers.skips });
  await button(drawer, "Save").click();
  await expect.poll(() => server.sent.length).toBe(1);
  const [kept] = server.sent as { definition: { steps: { id: string; until?: { if_past?: string } }[] } }[];
  expect(kept?.definition.steps.find(({ id }) => id === "few_hours")?.until?.if_past).toBe("nearer");
});

test("gives a row's long choices its whole line while it is changed, and leaves short ones beside the name", async ({
  page,
}) => {
  await page.setViewportSize(LAPTOP);
  await open(page, OPEN);
  const changing = async (drawer: Locator, label: string) => {
    await button(drawer, `Change ${label}`).click();
    const select = box(drawer, label);
    // The name's words, without the room its own padding gives beneath them.
    const words = drawer.getByText(label, { exact: true });
    const under = await words.evaluate((each) => parseFloat(getComputedStyle(each).paddingBottom));
    const [name, held] = [await words.boundingBox(), await select.boundingBox()];
    if (name === null || held === null) throw new Error(`no box for ${label}`);
    return { select, below: Math.round(held.y - (name.y + name.height - under)), beside: Math.round(held.x - name.x) };
  };
  await at(page, "follow_up").click();
  const message = drawerOf(page, "After the demo");
  for (const label of [drawers.goes, drawers.howLate]) {
    expect((await changing(message, label)).beside, label).toBeGreaterThan(100);
    await page.keyboard.press("Escape");
  }
  const after = await changing(message, drawers.comesAfter);
  // As far beneath its name as any field's box.
  expect([after.beside, after.below]).toEqual([0, 8]);
  await tellsApart(after.select);
  await page.reload();
  await at(page, "few_hours").click();
  expect((await changing(drawerOf(page, drawers.titles.wait), drawers.ifPast)).beside).toBeGreaterThan(100);
  await page.reload();
  await button(page, flowPage.openAll).click();
  await at(page, "path:may_follow:0").getByRole("button").first().click();
  const path = drawerOf(page, drawers.titles.path);
  const then = await changing(path, drawers.then);
  expect(then.beside).toBe(0);
  await tellsApart(then.select);
  await page.reload();
  await at(page, "path:going_ahead:0").getByRole("button").first().click();
  await path.getByRole("button", { name: CHANGES.own_patch_unmarked }).click();
  for (const label of [drawers.whileOn, drawers.if, drawers.theyGoTo]) {
    const { select, beside } = await changing(drawerOf(page, drawers.titles.fall), label);
    expect(beside, label).toBe(0);
    await tellsApart(select);
    await page.keyboard.press("Escape");
  }
});
