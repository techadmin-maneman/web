// What a flow's page does with the whole of it (docs/decisions/0436-flows-as-data.md): renamed, copied, deleted before
// it was ever published, and published or switched on beside another that starts from the same thing. Every flow is made up.

import type { Page, Route } from "@playwright/test";
import { axeViolations } from "../a11y.ts";
import { expect, test } from "../support.ts";
import { answer, fails, json, type Answers } from "./fixtures.ts";
import { AFTER_THE_DEMO, FLOWS, OPEN } from "./fixtures/flows.ts";
import { editing as words } from "../../apps/ops/src/content/flow-drawers.ts";
import { firstPublish, making, sharing } from "../../apps/ops/src/content/flow-making.ts";
import { flows as list } from "../../apps/ops/src/content/flows.ts";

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
  in_it: 0,
  version: null,
  mark: "mark-1",
  versions: [{ ...version, published_at: null }],
  draft_state: { changes: [], faults: [], edited_by: null, edited_at: null },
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

test("asks of the other flow with its start before the first publish, and sends both as one", async ({ page }) => {
  const sent: unknown[] = [];
  await open(page, NEW, {
    "POST /api/flows/{id}/publish": keeps(sent, json({ flow: { ...NEW, version: 1, on: true } })),
  });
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
  await expect(page.getByText(firstPublish.done, { exact: true })).toBeVisible();
  expect(sent).toEqual([{ based_on: "mark-1", others: { after: "off" } }]);
});

test("asks of the other flow at Switch on only once the server says one starts then too", async ({ page }) => {
  const sent: unknown[] = [];
  const off: Flow = { ...OPEN, id: "second_look", name: "Second look", made: true, on: false, in_it: 0 };
  await open(page, off, {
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
  await expect(name).toHaveValue("After the demo");
  await name.fill("Recall");
  await name.press("Enter");
  await expect(drawer).toContainText(making.renameErrors.name_taken);
  await expect(name).toHaveValue("Recall");
  await name.fill("After a demo");
  await name.press("Enter");
  await expect(page.getByText(making.renamed)).toBeVisible();
  expect(sent).toEqual([
    { was: "After the demo", name: "Recall" },
    { was: "After the demo", name: "After a demo" },
  ]);
});

test("copies a flow from its page under a name of its own, and opens the copy", async ({ page }) => {
  const sent: { name?: string }[] = [];
  await open(page, OPEN, { "POST /api/flows/{id}/copy": keeps(sent, json({ flow: NEW }, 201)) });
  await button(page, making.copy).click();
  await drawerOf(page, making.copy).getByRole("button", { name: making.copy, exact: true }).click();
  await expect(page).toHaveURL(/\/settings\/flows\/second_look$/);
  await expect(page.getByText(making.copied)).toBeVisible();
  expect(sent.map(({ name }) => name)).toEqual(["After the demo (copy)"]);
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
