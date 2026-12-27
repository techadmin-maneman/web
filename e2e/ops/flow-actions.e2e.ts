// What a flow's page does with the whole of it (docs/decisions/0436-flows-as-data.md): renamed, copied, deleted before
// it was ever published, and published or switched on beside another that starts from the same thing. Every flow is made up.

import type { Page, Route } from "@playwright/test";
import { axeViolations } from "../a11y.ts";
import { expect, test } from "../support.ts";
import { answer, fails, json, type Answers } from "./fixtures.ts";
import { AFTER_THE_DEMO, drafted, FLOWS, OPEN } from "./fixtures/flows.ts";
import { editing as words } from "../../apps/ops/src/content/flow-drawers.ts";
import { firstPublish, making, sharing } from "../../apps/ops/src/content/flow-making.ts";
import { flowPage as pageWords, flows as list } from "../../apps/ops/src/content/flows.ts";
import { trackHolds } from "../tracks.ts";

type Flow = typeof OPEN;

const [version] = AFTER_THE_DEMO.versions;
if (version === undefined) throw new Error("the fixture has lost its version");
/** One ops made and never published, from the same start as After the demo. */
const NEW: Flow = {
  ...OPEN,
  id: "second_look",
  name: "Second look",
  on: false,
  made: true,
  in_it: null,
  waiting: {},
  version: null,
  mark: "mark-1",
  versions: [{ ...version, published_at: null }],
  draft_state: { changes: [], faults: [], edited_by: null, edited_at: null },
};
/** The same as its first publish leaves it. */
const JUST_ON: Flow = {
  ...NEW,
  ...{ on: true, in_it: 0, nobody_yet: true, version: 1, versions: [version], draft_state: null },
};

const [AFTER_LISTED] = FLOWS.flows;
const DRAFTED = drafted();
const [draft, inForce] = DRAFTED.versions;
if (AFTER_LISTED === undefined || !draft?.definition || inForce === undefined) {
  throw new Error("the fixtures have lost a flow");
}
const CANCELLED = { event: "visit_cancelled", often: "once_a_subject" } as const;
/** One ops made that is in force, with a draft that starts from a cancelled visit too. */
const OWN_DRAFT: Flow = {
  ...DRAFTED,
  id: "second_look",
  name: "Second look",
  made: true,
  versions: [
    { ...draft, definition: { ...draft.definition, starts: [...draft.definition.starts, CANCELLED] } },
    inForce,
  ],
};

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const drawerOf = (page: Page, name: string) => page.getByRole("dialog", { name });

async function open(page: Page, flow: Flow, replies: Answers = {}): Promise<void> {
  await answer(page, {
    "GET /api/flows": json(FLOWS),
    "GET /api/flows/{id}": (route) =>
      json({ flow: [flow, NEW].find(({ id }) => route.request().url().endsWith(`/${id}`)) ?? flow })(route),
    ...replies,
  });
  await page.goto(`/settings/flows/${flow.id}`);
  await expect(button(page, making.rename)).toBeVisible();
}

const keeps =
  (sent: unknown[], reply: (route: Route) => Promise<void>) =>
  (route: Route): Promise<void> => {
    sent.push(route.request().postDataJSON());
    return reply(route);
  };

/** A first publish, which `reply` answers; the page then reads the flow as it is live. */
const firstPublished = (sent: unknown[], reply = json({ flow: JUST_ON })): Answers => ({
  "GET /api/flows/{id}": (route) => json({ flow: sent.length === 0 ? NEW : JUST_ON })(route),
  "POST /api/flows/{id}/publish": keeps(sent, reply),
});

test("asks of the other flow with its start before the first publish, and sends both as one", async ({ page }) => {
  const sent: unknown[] = [];
  await open(page, NEW, firstPublished(sent));
  await expect(button(page, words.turn.on)).toHaveCount(0);
  await expect(button(page, words.discard.button)).toHaveCount(0);
  await button(page, words.publish.button).click();
  const drawer = drawerOf(page, words.publish.button);
  await expect(drawer).toContainText(firstPublish.fromNow);
  await expect(drawer).toContainText(sharing.also("a demo is done", 1));
  await drawer.getByRole("button", { name: words.publish.yes, exact: true }).click();
  await expect(drawer).toContainText(sharing.choose);
  expect(sent).toEqual([]);
  await drawer.getByRole("radio", { name: sharing.choices.off }).click();
  await expect(drawer).toContainText(sharing.finish(6));
  await expect(drawer).not.toContainText(sharing.choose);
  expect(await axeViolations(page)).toEqual([]);
  await drawer.getByRole("button", { name: words.publish.yes, exact: true }).click();
  await expect(page.getByText("Published. After the demo is off.", { exact: true })).toBeVisible();
  await expect(page.getByText(list.status.unpublished)).toHaveCount(0);
  await expect(page.getByText(list.nobodyYet, { exact: true })).toBeVisible();
  await expect(page.getByText(list.inItNow(0, 0))).toHaveCount(0);
  await expect(page.getByText(pageWords.inIt(0))).toHaveCount(0);
  expect(sent).toEqual([{ based_on: "mark-1", others: { after: "off" } }]);
});

test("goes to the first flow not chosen, and holds what was chosen while it is sent", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 });
  const names = ["Second look", "Third look", "Fourth look"];
  const beside = names.map((name, at) => ({ ...AFTER_LISTED, id: `beside_${String(at)}`, name }));
  const sent: unknown[] = [];
  const { promise: held, resolve: answer } = Promise.withResolvers<undefined>();
  await open(page, NEW, {
    "GET /api/flows": json({ flows: beside }),
    ...firstPublished(sent, async (route) => {
      await held;
      await json({ flow: JUST_ON })(route);
    }),
  });
  await button(page, words.publish.button).click();
  const drawer = drawerOf(page, words.publish.button);
  const yes = drawer.getByRole("button", { name: words.publish.yes, exact: true });
  const choice = (name: string, to: string) =>
    drawer.getByRole("radiogroup", { name }).getByRole("radio", { name: to });
  for (const [at, name] of names.entries()) {
    await yes.click();
    const first = choice(name, sharing.choices.on);
    await expect(first).toBeFocused();
    await expect(first).toBeInViewport({ ratio: 1 });
    await expect(drawer.getByText(sharing.choose)).toHaveCount(names.length - at);
    await expect(drawer.getByText(sharing.choose).first()).toBeInViewport({ ratio: 1 });
    await choice(name, sharing.choices.off).click();
  }
  expect(sent).toEqual([]);
  await yes.click();
  await expect(choice("Second look", sharing.choices.on)).toBeDisabled();
  answer(undefined);
  await expect(page.getByText(`${firstPublish.done} ${sharing.nowOff(names)}`, { exact: true })).toBeVisible();
  expect(sent).toEqual([{ based_on: "mark-1", others: { beside_0: "off", beside_1: "off", beside_2: "off" } }]);
});

test("says of one never published neither a version in force nor who is in it, and leaves no room for it", async ({
  page,
}) => {
  const height = async () => {
    const canvas = page.getByRole("region", { name: pageWords.region(NEW.name) });
    return (await canvas.boundingBox())?.height ?? 0;
  };
  await open(page, NEW);
  await expect(page.getByRole("radiogroup", { name: words.version })).toHaveCount(0);
  await expect(page.getByText(list.inItNow(0, 0))).toHaveCount(0);
  const alone = await height();
  await open(page, OWN_DRAFT);
  await expect(page.getByRole("radiogroup", { name: words.version })).toBeVisible();
  expect(alone - (await height())).toBe(50);
  await expect(page.getByText(list.inItNow(6, 0)).first()).toBeVisible();
});

test("asks at a later publish only of the start it adds, and a locked flow stays on unasked", async ({ page }) => {
  const sent: unknown[] = [];
  await open(page, OWN_DRAFT, {
    "GET /api/flows": json({
      flows: [
        AFTER_LISTED,
        { ...AFTER_LISTED, id: "moves", name: "Moves and cancels", locked: true, starts: ["visit_cancelled"] },
        { ...AFTER_LISTED, id: "again", name: "Book again", starts: ["visit_cancelled"], in_it: 1 },
      ],
    }),
    "POST /api/flows/{id}/publish": keeps(sent, json({ flow: OWN_DRAFT })),
  });
  await button(page, words.publish.button).click();
  const drawer = drawerOf(page, words.publish.button);
  await expect(drawer).toContainText(sharing.also("a visit is cancelled", 2));
  await expect(drawer).toContainText(`Moves and cancels${sharing.staysOn}`);
  await expect(drawer).not.toContainText(OPEN.name);
  await drawer.getByRole("radio", { name: sharing.choices.on }).click();
  await drawer.getByRole("button", { name: words.publish.yes, exact: true }).click();
  await expect(page.getByText(words.publish.done, { exact: true })).toBeVisible();
  expect(sent).toEqual([{ based_on: "mark-2", others: { again: "on" } }]);
});

test("asks of a flow that came to start then too while the drawer stood open", async ({ page }) => {
  const sent: unknown[] = [];
  await open(page, NEW, {
    "GET /api/flows": (route) => json(sent.length === 0 ? { flows: [] } : FLOWS)(route),
    "GET /api/flows/{id}": (route) => json({ flow: sent.length < 2 ? NEW : JUST_ON })(route),
    "POST /api/flows/{id}/publish": keeps(sent, (route) =>
      sent.length === 1 ? fails(409, "shares_start")(route) : json({ flow: JUST_ON })(route),
    ),
  });
  await button(page, words.publish.button).click();
  const drawer = drawerOf(page, words.publish.button);
  await drawer.getByRole("button", { name: words.publish.yes, exact: true }).click();
  await expect(drawer).toContainText(words.errors.shares_start);
  await drawer.getByRole("radio", { name: sharing.choices.off }).click();
  await drawer.getByRole("button", { name: words.publish.yes, exact: true }).click();
  await expect(page.getByText(`${firstPublish.done} ${sharing.nowOff(["After the demo"])}`)).toBeVisible();
  expect(sent).toEqual([{ based_on: "mark-1" }, { based_on: "mark-1", others: { after: "off" } }]);
});

test("asks of the other flow at Switch on only once the server says one starts then too", async ({ page }) => {
  const sent: unknown[] = [];
  const off: Flow = { ...JUST_ON, on: false, nobody_yet: false };
  await open(page, off, {
    "GET /api/flows/{id}": (route) => json({ flow: { ...off, on: sent.length > 1 } })(route),
    "POST /api/flows/{id}/switch": keeps(sent, (route) =>
      sent.length === 1 ? fails(409, "shares_start")(route) : json({ flow: { ...off, on: true } })(route),
    ),
  });
  await button(page, words.turn.on).click();
  const drawer = drawerOf(page, words.turn.on);
  await drawer.getByRole("radio", { name: sharing.choices.on }).click();
  await drawer.getByRole("button", { name: words.turn.on, exact: true }).click();
  await expect(page.getByText(words.turn.done.on)).toBeVisible();
  expect(sent).toEqual([
    { on: true, stop_them: false },
    { on: true, stop_them: false, others: { after: "on" } },
  ]);
});

test("renames a flow, and says a name is taken with what was typed kept", async ({ page }) => {
  const sent: unknown[] = [];
  await open(page, OPEN, {
    "POST /api/flows/{id}/rename": keeps(sent, (route) =>
      sent.length === 1 ? fails(409, "name_taken")(route) : json({ flow: OPEN })(route),
    ),
  });
  await button(page, making.rename).click();
  const drawer = drawerOf(page, making.rename);
  const name = drawer.getByLabel(making.name);
  await expect(name).toHaveValue(OPEN.name);
  await name.fill("Recall");
  await name.press("Enter");
  await expect(drawer).toContainText(making.renameErrors.name_taken);
  await expect(name).toHaveValue("Recall");
  await name.fill("After a demo");
  await name.press("Enter");
  await expect(page.getByText(making.renamed)).toBeVisible();
  expect(sent).toEqual([
    { was: OPEN.name, name: "Recall" },
    { was: OPEN.name, name: "After a demo" },
  ]);
});

test("gives up the name the flow has now, once someone else has renamed it", async ({ page }) => {
  const sent: unknown[] = [];
  await open(page, OPEN, {
    "GET /api/flows/{id}": (route) =>
      json({ flow: sent.length === 0 ? OPEN : { ...OPEN, name: "Demo aftercare" } })(route),
    "POST /api/flows/{id}/rename": keeps(sent, (route) =>
      sent.length === 1 ? fails(409, "superseded")(route) : json({ flow: OPEN })(route),
    ),
  });
  await button(page, making.rename).click();
  const drawer = drawerOf(page, making.rename);
  const name = drawer.getByLabel(making.name);
  await name.fill("After a demo");
  await name.press("Enter");
  await expect(drawer).toContainText(making.renameErrors.superseded);
  await expect(drawer).toContainText("Demo aftercare");
  await expect(name).toHaveValue("After a demo");
  await name.press("Enter");
  await expect(page.getByText(making.renamed)).toBeVisible();
  expect(sent).toEqual([
    { was: OPEN.name, name: "After a demo" },
    { was: "Demo aftercare", name: "After a demo" },
  ]);
});

test("copies a flow from its page under a name of its own, and opens the copy", async ({ page }) => {
  const sent: { name?: string }[] = [];
  await open(page, OPEN, { "POST /api/flows/{id}/copy": keeps(sent, json({ flow: NEW }, 201)) });
  await button(page, making.copy).click();
  await drawerOf(page, making.copy).getByRole("button", { name: making.copy, exact: true }).click();
  await expect(page).toHaveURL(/\/settings\/flows\/second_look$/);
  await expect(page.getByText(making.copied)).toBeVisible();
  expect(sent.map(({ name }) => name)).toEqual([`${OPEN.name} (copy)`]);
});

test("offers no copy of a flow with a locked step, and deletes only one never published", async ({ page }) => {
  await open(page, AFTER_THE_DEMO);
  await expect(button(page, making.copy)).toHaveCount(0);
  await expect(button(page, making.remove.button)).toHaveCount(0);
  await open(page, NEW, { "DELETE /api/flows/{id}": (route) => route.fulfill({ status: 204 }) });
  await button(page, making.remove.button).click();
  await expect(page.getByText(making.remove.asks("Second look"))).toBeVisible();
  await button(page, making.remove.button).last().click();
  await expect(page.getByRole("heading", { name: list.title }).first()).toBeVisible();
  await expect(page.getByText(making.remove.done)).toBeVisible();
});

test("keeps a flow someone published as it was being deleted, and says it changed", async ({ page }) => {
  let isPublished = false;
  await open(page, NEW, {
    "GET /api/flows/{id}": (route) => json({ flow: isPublished ? { ...OWN_DRAFT, draft_state: null } : NEW })(route),
    "DELETE /api/flows/{id}": (route) => {
      isPublished = true;
      return fails(409, "not_changeable")(route);
    },
  });
  await button(page, making.remove.button).click();
  await expect(page.getByText(making.remove.asks("Second look"))).toBeVisible();
  await button(page, making.remove.button).last().click();
  await expect(page.getByText(words.publish.gone)).toBeVisible();
  await expect(button(page, words.turn.off)).toBeVisible();
  await expect(button(page, making.remove.button)).toHaveCount(0);
});

test("holds the words of what the other flow does at every width and text size", async ({ page }) => {
  await open(page, NEW);
  await button(page, words.publish.button).click();
  const track = drawerOf(page, words.publish.button).getByRole("radiogroup");
  await trackHolds(track, "the other flow");
});
