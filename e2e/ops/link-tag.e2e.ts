// Tagging a client to a campaign link from How they found us (docs/decisions/0421-one-campaign-link-a-person.md): the
// links found and picked in a drawer, the first touch then saying the link, who tagged them and what was recorded; a
// link deleted meanwhile refused; and the tag taken off. Every name and number is made up.

import type { Page, Route } from "@playwright/test";
import { expect, test } from "../support.ts";
import { campaignLinks } from "../../apps/ops/src/content/campaign-links.ts";
import { EDITING } from "../../apps/ops/src/content/common.ts";
import { DISMISS } from "../../packages/ui/words.ts";
import { foundUs } from "../../apps/ops/src/content/found-us.ts";
import { openClient } from "./clients-fixtures.ts";
import { allBut } from "./fixtures/whoami.ts";
import { CLIENT, empty, fails, json, type Answers, type OpsReply } from "./fixtures.ts";

const copy = foundUs.tagging;
const STALL = "33333333-3333-4333-8333-333333333331";
const link = {
  id: STALL,
  name: "Palm Court",
  kind: "society",
  code: "PC2345",
  city: "Gurgaon",
  created_at: "2026-09-12T06:30:00.000Z",
  retired_at: null,
} as const;
const LINKS = {
  links: [
    link,
    { ...link, id: "33333333-3333-4333-8333-333333333332", name: "Lake View", code: "LV2345", city: "Delhi" },
    {
      ...link,
      id: "33333333-3333-4333-8333-333333333333",
      name: "Old Mill",
      code: "CM2345",
      retired_at: "2026-09-15T06:30:00.000Z",
    },
  ],
} satisfies OpsReply<"/api/clients/{id}/link-tag/links">;

type Found = OpsReply<"/api/clients/{id}/attribution">;

const FOUND: Found = {
  attributed_channel: "organic_search",
  last_touch_channel: null,
  first_touch: {
    at: "2026-09-14T06:30:00.000Z",
    via: "site",
    channel: "organic_search",
    utm_source: null,
    utm_medium: null,
    utm_campaign: null,
    landing_path: "/",
    referrer: null,
    link_name: null,
  },
  last_touch: null,
  touches: 1,
  tag: null,
  heard_from: null,
  heard_from_other: null,
  heard_from_at: null,
  sharing_stopped_at: null,
  became_lead_at: null,
  first_reply_at: null,
  qualified_at: null,
  attended_at: null,
  fitted_at: null,
  lost_reason: null,
  lost_reason_label: null,
  lost_objection: null,
  lost_at: null,
};
const TAGGED: Found = {
  ...FOUND,
  tag: {
    link_id: STALL,
    link_name: link.name,
    channel: "society",
    by: "asha@maneman.test",
    at: "2026-09-21T06:30:00.000Z",
    reached_at: "2026-09-14T06:30:00.000Z",
  },
};
const RECORDED = foundUs.touch("Organic search", null, "14 Sep");

/** The tab over an API that keeps the tag it is sent, and gives it back on the next read. */
async function openTab(page: Page, more: Answers = {}): Promise<unknown[]> {
  let found = FOUND;
  const sent: unknown[] = [];
  const keep = (next: Found) => async (route: Route) => {
    sent.push(route.request().postDataJSON());
    found = next;
    await empty()(route);
  };
  await openClient(page, `/clients/${CLIENT.id}/referrals`, {
    "GET /api/clients/{id}/attribution": async (route: Route) => {
      await json(found)(route);
    },
    "GET /api/clients/{id}/link-tag/links": json(LINKS),
    "POST /api/clients/{id}/link-tag": keep(TAGGED),
    "DELETE /api/clients/{id}/link-tag": keep(FOUND),
    ...more,
  });
  await expect(page.getByText(RECORDED)).toBeVisible();
  return sent;
}

const drawer = (page: Page) => page.getByRole("dialog");
const save = (page: Page) => drawer(page).getByRole("button", { name: copy.save });

for (const size of [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
]) {
  test(`tags a client to a link, says who did over what was recorded, and takes it off, at ${String(size.width)}`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    const sent = await openTab(page);
    await page.getByRole("button", { name: copy.open }).click();
    await expect(save(page)).toBeDisabled();
    await drawer(page).getByRole("searchbox").fill("pc23");
    await drawer(page).getByRole("radio", { name: link.name }).check();
    await save(page).click();

    await expect(page.getByText(copy.tagged(link.name))).toBeVisible();
    expect(sent).toEqual([{ link_id: STALL }]);
    await expect(page.getByText(foundUs.touch("Society activations", foundUs.link(link.name), "14 Sep"))).toBeVisible();
    await expect(page.getByText(copy.by("asha@maneman.test", "21 Sep"))).toBeVisible();
    await expect(page.getByText(copy.was(RECORDED))).toBeVisible();
    // What the channel they came by tells of how they heard of us is as it was.
    await expect(page.getByText(foundUs.byChannel("Google"))).toBeVisible();
    await expect(page.getByRole("button", { name: copy.again })).toBeFocused();

    await page.getByRole("button", { name: copy.again }).click();
    await expect(drawer(page).getByRole("radio", { name: link.name })).toBeChecked();
    await expect(save(page)).toBeDisabled();
    const { removing } = copy;
    await drawer(page)
      .getByRole("button", { name: /^Remove/ })
      .click();
    await expect(drawer(page).getByRole("group", { name: asks(RECORDED) })).toBeVisible();
    await drawer(page).getByRole("button", { name: removing.confirm, exact: true }).click();
    await expect(page.getByText(copy.removed)).toBeVisible();
    await expect(page.getByRole("button", { name: copy.open })).toBeVisible();
    await expect(page.getByText(copy.was(RECORDED))).toHaveCount(0);
  });
}

/** The question on taking the tag off, by its title alone. */
const asks = (recorded: string) => `${copy.removing.warning(recorded).split("?")[0] ?? ""}?`;

test("lets go of a link its search hides, and marks the retired ones", async ({ page }) => {
  await openTab(page);
  await page.getByRole("button", { name: copy.open }).click();
  const links = drawer(page).getByRole("radio");
  await expect(links).toHaveCount(3);
  await expect(drawer(page).getByText(campaignLinks.states.retired)).toHaveCount(1);
  await links.first().check();
  await expect(save(page)).toBeEnabled();
  await drawer(page).getByRole("searchbox").fill("delhi");
  await expect(links).toHaveCount(1);
  await expect(save(page)).toBeDisabled();
  await drawer(page).getByRole("searchbox").fill("");
  await expect(links.first()).not.toBeChecked();
});

test("says a link was deleted meanwhile, and keeps the drawer to choose another", async ({ page }) => {
  await openTab(page, { "POST /api/clients/{id}/link-tag": fails(400, "invalid_request", ["link_id"]) });
  await page.getByRole("button", { name: copy.open }).click();
  await drawer(page).getByRole("radio", { name: link.name }).check();
  await save(page).click();
  await expect(drawer(page).getByText(foundUs.errors.link_id)).toBeVisible();
  await drawer(page).getByRole("radio", { name: "Old Mill" }).check();
  await expect(drawer(page).getByText(foundUs.errors.link_id)).toHaveCount(0);
  await expect(save(page)).toBeEnabled();
});

/** A refusal stands whole above the drawer's foot, which starts above its button by its own edge and padding. */
async function expectClearOfFoot(page: Page) {
  const said = drawer(page).getByRole("alert");
  await expect(said).toBeInViewport({ ratio: 1 });
  const footTop = await save(page).evaluate(
    (button) => button.closest("[data-panel-foot]")?.getBoundingClientRect().top ?? 0,
  );
  const line = await said.boundingBox();
  expect((line?.y ?? 0) + (line?.height ?? 0)).toBeLessThanOrEqual(footTop);
}

test("brings a refusal into view above the drawer's foot, however long the list of links", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const many = Array.from({ length: 14 }, (_, nth) => ({
    ...link,
    id: `33333333-3333-4333-8333-3333333334${String(nth).padStart(2, "0")}`,
    name: `Stall ${String(nth + 1)}`,
  }));
  await openTab(page, {
    "GET /api/clients/{id}/attribution": json(TAGGED),
    "GET /api/clients/{id}/link-tag/links": json({ links: [...many, link] }),
    "POST /api/clients/{id}/link-tag": fails(500, "internal_error"),
  });
  await page.getByRole("button", { name: copy.again }).click();
  await drawer(page).getByRole("radio").first().check();
  await save(page).click();
  await expectClearOfFoot(page);

  // The question on taking the tag off takes the refusal's place, and its answers the foot's; kept, a save is refused again.
  const remove = drawer(page).getByRole("button", { name: copy.removing.label(CLIENT.name) });
  const question = drawer(page).getByRole("group", { name: asks(RECORDED) });
  await remove.click();
  await expect(question).toBeVisible();
  // One Cancel: the question's own.
  await expect(drawer(page).getByRole("button", { name: DISMISS.cancel, exact: true })).toHaveCount(1);
  await expect(drawer(page).getByRole("alert")).toHaveCount(0);
  await expect(save(page)).toHaveCount(0);
  await question.getByRole("button", { name: DISMISS.cancel, exact: true }).click();
  await expect(question).toHaveCount(0);
  await save(page).click();
  await expectClearOfFoot(page);

  await remove.click();
  await drawer(page).getByRole("radio").nth(1).check();
  await expect(question).toHaveCount(0);
  await expect(drawer(page).getByRole("button", { name: DISMISS.cancel, exact: true })).toHaveCount(1);
});

test("has Cancel first at its foot, then Remove, and Save last, on one line; Cancel closes it", async ({ page }) => {
  await openTab(page, {
    "GET /api/clients/{id}/attribution": json(TAGGED),
    "GET /api/clients/{id}/link-tag/links": json({ links: [link] }),
  });
  await page.getByRole("button", { name: copy.again }).click();
  const foot = [
    drawer(page).getByRole("button", { name: DISMISS.cancel, exact: true }),
    drawer(page).getByRole("button", { name: copy.removing.label(CLIENT.name) }),
    save(page),
  ];
  await expect(save(page)).toBeVisible();
  const boxes = await Promise.all(foot.map((button) => button.boundingBox()));
  const [first, second, last] = boxes.map((box) => box ?? { x: 0, y: 0, height: 0 });
  expect([first?.x, second?.x, last?.x]).toEqual([...boxes.map((box) => box?.x ?? 0)].sort((a, b) => a - b));
  expect(new Set(boxes.map((box) => box?.y)).size).toBe(1);
  expect(new Set(boxes.map((box) => box?.height)).size).toBe(1);
  await foot[0]?.click();
  await expect(drawer(page)).toHaveCount(0);
});

test("draws the first touch's pencil as the pencil of the row beneath it", async ({ page }) => {
  await openTab(page);
  const drawn = (name: string) =>
    page.getByRole("button", { name, exact: true }).evaluate((button) => {
      const { width, height, right } = button.getBoundingClientRect();
      const { backgroundColor, borderRadius } = getComputedStyle(button);
      return { width, height, right, backgroundColor, borderRadius };
    });
  await expect(page.getByRole("button", { name: copy.open, exact: true })).toBeVisible();
  expect(await drawn(copy.open)).toEqual(await drawn(`${EDITING.change} ${foundUs.rows.heardFrom}`));
});

test("offers no tag to who may not make one", async ({ page }) => {
  await openTab(page, { "GET /api/whoami": allBut((call) => call === "POST /api/clients/{id}/link-tag") });
  await expect(page.getByRole("button", { name: copy.open })).toHaveCount(0);
});
