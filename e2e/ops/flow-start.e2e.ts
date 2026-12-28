// What starts a flow ops made and whom it is for, changed in its drawer (docs/decisions/0436-flows-as-data.md). Every
// flow and link is made up.

import type { Locator, Page, Route } from "@playwright/test";
import type { OnlyFor } from "../../src/policy/flows.ts";
import { axeViolations } from "../a11y.ts";
import { expect, test } from "../support.ts";
import { answer, json, type Answers } from "./fixtures.ts";
import { AFTER_THE_DEMO, FLOWS, OPEN } from "./fixtures/flows.ts";
import { holding } from "./fixtures/whoami.ts";
import { editing } from "../../apps/ops/src/content/flow-drawers.ts";
import { startRows as copy, startWords } from "../../apps/ops/src/content/flow-making.ts";
import { AUDIENCE, flowPage } from "../../apps/ops/src/content/flows.ts";
import { EDITING } from "../../apps/ops/src/content/common.ts";

type Flow = typeof OPEN;
type Starts = NonNullable<Flow["versions"][number]["definition"]>["starts"];
interface Kept {
  definition: { starts: Starts; only_for: OnlyFor[] };
}

const [version] = AFTER_THE_DEMO.versions;
if (!version?.definition) throw new Error("the fixture has lost its version");
const { definition } = version;
const LINK = { id: "link-1", name: "Green Valley Towers" };

/** One ops made and never published, from the same start as After the demo. */
const made = (changed: Partial<Kept["definition"] & Pick<typeof definition, "steps">> = {}): Flow => ({
  ...OPEN,
  id: "second_look",
  name: "Second look",
  on: false,
  made: true,
  in_it: null,
  waiting: {},
  version: null,
  mark: "mark-1",
  campaign_links: [LINK],
  versions: [{ ...version, published_at: null, definition: { ...definition, ...changed } }],
  draft_state: { changes: [], faults: [], edited_by: null, edited_at: null },
});

/** Opens the start's drawer; what is kept is what the flow then reads as. */
async function open(page: Page, flow: Flow, replies: Answers = {}): Promise<{ drawer: Locator; sent: Kept[] }> {
  const sent: Kept[] = [];
  let stands = flow;
  await answer(page, {
    "GET /api/flows": json(FLOWS),
    "GET /api/flows/{id}": (route: Route) => json({ flow: stands })(route),
    "POST /api/flows/{id}/draft": (route: Route) => {
      const kept = route.request().postDataJSON() as Kept;
      sent.push(kept);
      stands = made(kept.definition);
      return json({ flow: stands })(route);
    },
    ...replies,
  });
  await page.goto(`/settings/flows/${flow.id}`);
  await page.locator('[data-step="start"]').click();
  const drawer = page.getByRole("dialog");
  await expect(drawer).toContainText(copy.onlyFor);
  return { drawer, sent };
}

const button = (within: Locator, name: string) => within.getByRole("button", { name, exact: true });
const change = (drawer: Locator, row: string) => button(drawer, `${EDITING.change} ${row}`);
const find = (drawer: Locator) => drawer.getByPlaceholder(startWords.find);
const starts = (drawer: Locator) => drawer.getByRole("listbox", { name: startWords.find }).getByRole("option");
const startsOf = (sent: readonly Kept[]) => sent.map((kept) => kept.definition.starts);

test("changes a start where it reads, and says which flow starts then too", async ({ page }) => {
  const { drawer, sent } = await open(page, made());
  await expect(drawer).toContainText(startWords.too(["After the demo"]));
  await change(drawer, copy.when).click();
  await find(drawer).fill("nothing of the kind");
  await button(drawer, EDITING.save).click();
  await expect(drawer).toContainText(copy.wrong.starts);
  await find(drawer).fill("cancel");
  await starts(drawer).filter({ hasText: "A visit is cancelled" }).click();
  await drawer.getByLabel(copy.often).selectOption("once_a_person");
  await button(drawer, EDITING.save).click();
  await expect(drawer).toContainText("A visit is cancelled");
  await expect(drawer).not.toContainText(startWords.too(["After the demo"]));
  expect(startsOf(sent)).toEqual([[{ event: "visit_cancelled", often: "once_a_person" }]]);
});

test("keeps the start moved to in sight, and shuts its list alone on Escape", async ({ page }) => {
  const { drawer } = await open(page, made());
  await button(drawer, copy.add).click();
  await find(drawer).click();
  await expect(starts(drawer)).toHaveCount(31);
  for (let press = 0; press < 25; press += 1) await find(drawer).press("ArrowDown");
  await expect(starts(drawer).and(page.locator("[aria-selected=true]"))).toBeInViewport({ ratio: 1 });
  await find(drawer).press("Escape");
  await expect(starts(drawer)).toHaveCount(0);
  await expect(drawer).toBeVisible();
});

test("in a start's row, names its box by the row, says who starts then too, and shuts its list alone", async ({
  page,
}) => {
  const { drawer, sent } = await open(page, made());
  await change(drawer, copy.when).click();
  const box = find(drawer);
  await expect(box).toHaveAccessibleName(copy.when);
  const now = `${EDITING.now} A demo is done, once a visit`;
  await expect(box).toHaveAccessibleDescription(`${now} ${startWords.too(["After the demo"])}`);
  await box.fill("cancel");
  await expect(box).toHaveAccessibleDescription(now);
  await box.press("Escape");
  await expect(starts(drawer)).toHaveCount(0);
  await expect(box).toHaveValue("cancel");
  expect(sent).toEqual([]);
});

test("adds a start, offering none it has, and takes one out", async ({ page }) => {
  const { drawer, sent } = await open(page, made());
  await expect(button(drawer, copy.remove("A demo is done"))).toHaveCount(0);
  await button(drawer, copy.add).click();
  await find(drawer).click();
  await expect(starts(drawer)).toHaveCount(31);
  await expect(drawer.getByLabel(copy.often)).toHaveValue("once_a_subject");
  await button(drawer, copy.add).click();
  await expect(drawer).toContainText(copy.wrong.starts);
  await drawer.getByLabel(copy.often).selectOption("every_time");
  await find(drawer).fill("cancel");
  await starts(drawer).filter({ hasText: "A visit is cancelled" }).click();
  expect(await axeViolations(page)).toEqual([]);
  await button(drawer, copy.add).click();
  await expect(drawer).toContainText(copy.orWhen);
  await button(drawer, copy.remove("A demo is done")).click();
  await expect(button(drawer, copy.remove("A visit is cancelled"))).toHaveCount(0);
  await expect(change(drawer, copy.when)).toBeFocused();
  const cancelled = { event: "visit_cancelled", often: "every_time" };
  expect(startsOf(sent)).toEqual([[...definition.starts, cancelled], [cancelled]]);
});

test("is only for people of each kind chosen, each box offering what may be true with the others", async ({ page }) => {
  const { drawer, sent } = await open(page, made({ only_for: [{ came_by: LINK.id }] }));
  await expect(drawer).toContainText(startWords.cameBy(LINK.name));
  await change(drawer, copy.onlyFor).click();
  await button(drawer, copy.andAnother).click();
  const second = drawer.getByLabel(copy.andAnother, { exact: true }).and(drawer.getByRole("combobox"));
  await expect(second).toBeFocused();
  await button(drawer, EDITING.save).click();
  await expect(drawer).toContainText(copy.wrong.who);
  // The empty one is marked, not the first.
  await expect(second).toHaveAttribute("aria-invalid", "true");
  await expect(second).toHaveAccessibleDescription(`${copy.wrong.who} ${EDITING.now} ${startWords.cameBy(LINK.name)}`);
  await expect(drawer.getByLabel(copy.onlyFor, { exact: true })).not.toHaveAttribute("aria-invalid", "true");
  await second.selectOption(AUDIENCE.lead);
  await button(drawer, EDITING.save).click();
  await expect(change(drawer, copy.onlyFor)).toBeFocused();
  await change(drawer, copy.onlyFor).click();
  await button(drawer, editing.removeAsk).first().click();
  await drawer.getByLabel(copy.onlyFor, { exact: true }).selectOption(flowPage.everyone);
  await button(drawer, EDITING.save).click();
  await expect(drawer).toContainText(flowPage.everyone);
  expect(sent.map((kept) => kept.definition.only_for)).toEqual([[{ came_by: LINK.id }, "lead"], []]);
});

test("refuses a start about no visit while it is only for people with one", async ({ page }) => {
  const { drawer, sent } = await open(page, made({ only_for: ["demo"] }));
  await button(drawer, copy.add).click();
  await find(drawer).fill("number");
  await starts(drawer).first().click();
  await button(drawer, copy.add).click();
  await expect(drawer).toContainText(copy.wrong.visits);
  expect(sent).toEqual([]);
});

test("keeps a start that a step asks about, taken out or changed for another", async ({ page }) => {
  const first = definition.steps[0]?.id ?? "";
  const which = {
    ...{ id: "which", kind: "branch" as const, otherwise: first },
    paths: [{ when: [{ event: "visit_cancelled" as const }], next: first }],
  };
  const both: Starts = [...definition.starts, { event: "visit_cancelled", often: "every_time" }];
  const { drawer, sent } = await open(page, made({ starts: both, steps: [which, ...definition.steps] }));
  await button(drawer, copy.remove("A visit is cancelled")).click();
  await expect(drawer).toContainText(copy.wrong.asked);
  await expect(drawer).toContainText("A visit is cancelled");
  expect(sent).toEqual([]);
  // The other start is asked about by nothing.
  await button(drawer, copy.remove("A demo is done")).click();
  await expect(drawer).not.toContainText(copy.wrong.asked);
  await expect.poll(() => startsOf(sent)).toEqual([[both[1]]]);
  await change(drawer, copy.when).click();
  await find(drawer).fill("number");
  await starts(drawer).first().click();
  await button(drawer, EDITING.save).click();
  await expect(drawer).toContainText(copy.wrong.asked);
  expect(sent).toHaveLength(1);
});

test("only reads for one who may not change it", async ({ page }) => {
  const { drawer } = await open(page, made(), { "GET /api/whoami": holding("care_manager") });
  await expect(drawer).toContainText("A demo is done");
  await expect(change(drawer, copy.when)).toHaveCount(0);
  await expect(change(drawer, copy.onlyFor)).toHaveCount(0);
  await expect(button(drawer, copy.add)).toHaveCount(0);
});
