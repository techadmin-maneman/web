// "Edit client" on a client's page: their name corrected, a second number taken off, and another record merged into one
// (docs/decisions/0397-merging-two-clients.md).

import type { Page, Route } from "@playwright/test";
import { phoneWords } from "../../apps/ops/src/lib/phone.ts";
import * as opsCopy from "../../apps/ops/src/content.ts";
import { clientEdit } from "../../apps/ops/src/content/client-edit.ts";
import { FAILED } from "../../apps/ops/src/content/common.ts";
import { askedIn, CLOSE, DISMISS, LIST_TOOLS, states } from "../../packages/ui/words.ts";
import { addressLine } from "../../packages/web-kit/address.ts";
import { axeViolations } from "../a11y.ts";
import { expect, test } from "../support.ts";
import { clientTab, FIND, NAME, openClient, READ_RECORD, RECORD_PATH, VIEW, VIEW_PHOTOS } from "./clients-fixtures.ts";
import { changedBy, CLIENT, fails, json, RECORD, type Answers, type Call, type OpsReply } from "./fixtures.ts";
import { MERGED, MERGED_INTO_OTHER, OTHER, OTHERS, TO_MERGE } from "./fixtures/merging.ts";
import { rolesOf } from "./fixtures/whoami.ts";
import { expectNoPanel } from "./panel-leaving.ts";

const { name: naming, merge: merging } = clientEdit;

const RENAME: Call = `POST ${RECORD_PATH}/name`;
const READ_TWO: Call = `GET ${RECORD_PATH}/merge/${OTHER.id}`;
const MERGE: Call = `POST ${RECORD_PATH}/merge`;
const MERGE_INTO_OTHER: Call = `POST /api/clients/${OTHER.id}/merge`;

const pencil = (page: Page) => page.getByRole("button", { name: clientEdit.open, exact: true });
const drawer = (page: Page) => page.getByRole("dialog");
const heading = (page: Page) => page.getByRole("heading", { level: 1 });

/** The page with the name's drawer open. */
async function edit(page: Page, over: Answers = {}) {
  await openClient(page, `/clients/${CLIENT.id}/visits`, over);
  await pencil(page).click();
  await expect(drawer(page).getByRole("heading", { name: clientEdit.open })).toBeVisible();
}

const ANSWERS = { [FIND]: json(OTHERS), [READ_TWO]: json(TO_MERGE) } satisfies Answers;

/** From the name's drawer, their other record looked for. */
async function lookFor(page: Page) {
  await page.getByRole("button", { name: new RegExp(`^${merging.open}`) }).click();
  await drawer(page).getByRole("searchbox", { name: merging.find }).fill("rohit");
}

/** Their other record picked from those found. */
const pickOther = (page: Page) =>
  drawer(page)
    .getByRole("button", { name: new RegExp(`^${OTHER.name} `) })
    .click();

/** The way to their other record, with what the search answers. */
async function find(page: Page, over: Answers = {}) {
  await edit(page, { ...ANSWERS, ...over });
  await lookFor(page);
}

/** The two records beside each other. */
async function both(page: Page, over: Answers = {}) {
  await find(page, over);
  await pickOther(page);
}

const keep = (page: Page, who: { name: string; mobile: string }) =>
  drawer(page).getByRole("radio", { name: new RegExp(`${who.name}.*${who.mobile.slice(-5)}`) });

const spoke = (page: Page) => drawer(page).getByRole("checkbox", { name: merging.spoke(true), exact: true });

/** Merge pressed, once staff say they spoke to the client. */
async function pressMerge(page: Page) {
  await spoke(page).check();
  await drawer(page).getByRole("button", { name: merging.send, exact: true }).click();
}

/** What a row under "After merging" holds. */
const after = (page: Page, row: string) =>
  drawer(page)
    .getByRole("term")
    .filter({ hasText: new RegExp(`^${row}$`) })
    .locator("+ dd");

test.describe("a client's name", () => {
  test("is corrected from the pencil in the head, which says so and is left with the keyboard", async ({ page }) => {
    let read: object = RECORD;
    await edit(page, {
      [READ_RECORD]: (route) => json(read)(route),
      [RENAME]: (route) => {
        read = { ...RECORD, name: "Rohit Mehrotra" };
        return json({ name: "Rohit Mehrotra" })(route);
      },
    });
    const box = drawer(page).getByRole("textbox", { name: naming.label });
    await expect(box).toHaveValue(CLIENT.name);
    expect(await axeViolations(page)).toEqual([]);
    await box.fill("  Rohit Mehrotra ");
    const sent = page.waitForRequest((request) => request.url().endsWith("/name"));
    await drawer(page).getByRole("button", { name: naming.save, exact: true }).click();
    expect((await sent).postDataJSON()).toEqual({ name: "Rohit Mehrotra" });
    await expect(heading(page)).toHaveText("Rohit Mehrotra");
    await expect(page.getByText(naming.saved)).toBeVisible();
    await expect(drawer(page)).toHaveCount(0);
    await expect(pencil(page)).toBeFocused();
    const recent = await page.evaluate(() => sessionStorage.getItem("ops.recent-clients"));
    expect(recent).toContain("Rohit Mehrotra");
    expect(recent).not.toContain(CLIENT.name);
  });

  test("sends nothing where it was not changed", async ({ page }) => {
    let sent = 0;
    page.on("request", (request) => {
      if (request.url().endsWith("/name")) sent += 1;
    });
    await edit(page);
    await drawer(page).getByRole("button", { name: naming.save, exact: true }).click();
    await expect(drawer(page)).toHaveCount(0);
    await expect(pencil(page)).toBeFocused();
    await expect(page.getByText(naming.saved)).toHaveCount(0);
    expect(sent).toBe(0);
  });

  test("marks the box when the API will not take it, and keeps what was typed", async ({ page }) => {
    await edit(page, { [RENAME]: fails(400, "invalid_request", ["name"]) });
    const box = drawer(page).getByRole("textbox", { name: naming.label });
    await box.fill("4417");
    await drawer(page).getByRole("button", { name: naming.save, exact: true }).click();
    await expect(box).toHaveAttribute("aria-invalid", "true");
    await expect(drawer(page)).toContainText(naming.errors.name);
    await expect(box).toHaveValue("4417");
    await expect(heading(page)).toHaveText(CLIENT.name);
  });

  test("stays open while it is being saved, however ops try to leave it", async ({ page }) => {
    const { promise: sent, resolve: letGo } = Promise.withResolvers<undefined>();
    const named = { name: "Rohit Mehrotra" };
    const record = changedBy(RECORD, { ...RECORD, ...named }, json(named));
    await edit(page, {
      [READ_RECORD]: record.read,
      [RENAME]: async (route) => {
        await sent;
        await record.write(route);
      },
    });
    await drawer(page).getByRole("textbox", { name: naming.label }).fill("Rohit Mehrotra");
    await drawer(page).getByRole("button", { name: naming.save, exact: true }).click();
    await expect(drawer(page).getByRole("button", { name: naming.saving })).toBeVisible();
    await expect(drawer(page).getByRole("button", { name: CLOSE })).toHaveCount(0);
    await expect(drawer(page).getByRole("button", { name: DISMISS.cancel, exact: true })).toBeDisabled();
    await expect(drawer(page).getByRole("button", { name: new RegExp(`^${merging.open}`) })).toBeDisabled();
    await page.keyboard.press("Escape");
    await expect(drawer(page)).toBeVisible();
    letGo(undefined);
    await expect(page.getByText(naming.saved)).toBeVisible();
    await expect(heading(page)).toHaveText("Rohit Mehrotra");
  });

  test("is kept as typed while another record is looked for", async ({ page }) => {
    await edit(page, ANSWERS);
    const box = drawer(page).getByRole("textbox", { name: naming.label });
    await box.fill("Rohit Mehrotra");
    await page.getByRole("button", { name: new RegExp(`^${merging.open}`) }).click();
    await expect(drawer(page).getByRole("searchbox", { name: merging.find })).toBeFocused();
    await drawer(page).getByRole("button", { name: DISMISS.back, exact: true }).click();
    await expect(box).toHaveValue("Rohit Mehrotra");
    await expect(drawer(page).getByRole("button", { name: new RegExp(`^${merging.open}`) })).toBeFocused();
  });

  test("is empty for someone who has given none, whose number heads their page", async ({ page }) => {
    await edit(page, { [READ_RECORD]: json({ ...RECORD, name: "" }) });
    await expect(heading(page)).toHaveText(phoneWords(CLIENT.mobile));
    await expect(drawer(page).getByRole("textbox", { name: naming.label })).toHaveValue("");
  });

  test("is offered for correction to nobody who may only read", async ({ page }) => {
    await openClient(page, `/clients/${CLIENT.id}/visits`, {
      "GET /api/whoami": json({
        signed_in_as: "view@maneman.in",
        sign_out: "/cdn-cgi/access/logout",
        cities: [],
        every_city: true,
        staff: {
          enforced: true,
          listed: true,
          roles: rolesOf([{ department: "operations", level: "view", geography: "national", place: null }]),
          may_call: ["GET /api/health", "GET /api/whoami", "POST /api/clients/find", "GET /api/clients/{id}"],
        },
      } satisfies OpsReply<"/api/whoami">),
    });
    await expect(page.getByRole("heading", NAME)).toBeVisible();
    await expect(pencil(page)).toHaveCount(0);
  });
});

test.describe("a client's other record", () => {
  test("is looked for beside the client, each found told apart by their number and where they live", async ({
    page,
  }) => {
    const asked: unknown[] = [];
    page.on("request", (request) => {
      if (request.url().includes("/clients/find")) asked.push(request.postDataJSON());
    });
    await find(page);
    await expect(drawer(page).getByRole("heading", { name: merging.with(CLIENT.name) })).toBeVisible();
    const rows = drawer(page).getByRole("list", { name: merging.found }).getByRole("button");
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(0)).toContainText(`${phoneWords(OTHER.mobile)} · ${merging.sameAddress}`);
    await expect(rows.nth(0)).toContainText(opsCopy.clients.stages.lead);
    await expect(rows.nth(1)).toContainText(`${phoneWords("+919810006622")} · Delhi`);
    // Their number stands for the name they have not given, and is not said twice.
    await expect(rows.nth(2).getByText(phoneWords("+919810007723"))).toHaveCount(1);
    expect(asked).toEqual([{ text: "rohit", beside: CLIENT.id }]);
    expect(await axeViolations(page)).toEqual([]);
  });

  test("says so where nobody matches, more match than are listed, or the search fails", async ({ page }) => {
    await find(page, { [FIND]: json({ clients: [], more: false }) });
    const said = drawer(page).getByRole("status");
    await expect(said).toContainText(opsCopy.clients.find.none("rohit"));
    const box = drawer(page).getByRole("searchbox", { name: merging.find });
    await page.route("**/api/clients/find", json({ ...OTHERS, more: true }));
    await box.fill("rohit m");
    await expect(said).toContainText(opsCopy.clients.find.more);
    await page.route("**/api/clients/find", fails(503, "unavailable"));
    await box.fill("rohit ma");
    await expect(drawer(page).getByRole("alert")).toContainText(states.failed);
    await expect(drawer(page).getByRole("list", { name: merging.found })).toHaveCount(0);
    // The same words are asked again, with none of them typed again.
    await page.route("**/api/clients/find", json(OTHERS));
    await drawer(page).getByRole("button", { name: states.retry }).click();
    await expect(drawer(page).getByRole("list", { name: merging.found }).getByRole("button")).toHaveCount(3);
    await expect(said).toContainText(LIST_TOOLS.matching(3));
    await expect(drawer(page).getByRole("alert")).toHaveCount(0);
  });

  test("is read beside theirs, with the client as they will be under whichever is kept", async ({ page }) => {
    await both(page);
    await expect(drawer(page).getByRole("heading", { name: merging.title })).toBeVisible();
    await expect(keep(page, CLIENT)).toBeChecked();
    await expect(after(page, merging.rows.name)).toHaveText(CLIENT.name);
    await expect(after(page, merging.rows.signsIn)).toHaveText(phoneWords(CLIENT.mobile));
    await expect(after(page, merging.rows.second)).toHaveText(phoneWords(OTHER.mobile));
    await expect(after(page, merging.rows.address)).toHaveText(addressLine(RECORD.address), { useInnerText: true });
    await expect(after(page, merging.rows.visits)).toHaveText("3");
    await expect(after(page, merging.rows.paid)).toHaveText("Rs. 55,900");
    await expect(after(page, merging.rows.messages)).toHaveText(merging.chats[2]);
    await expect(after(page, merging.rows.invoices)).toHaveText(merging.unchanged);
    await expect(drawer(page)).toContainText(merging.holds(3, 12, "Rs. 55,900"));
    await expect(drawer(page)).toContainText(merging.holds(0, 1, null));
    await expect(drawer(page)).toContainText(merging.forGood);
    expect(await axeViolations(page)).toEqual([]);

    await keep(page, OTHER).check();
    await expect(after(page, merging.rows.name)).toHaveText(OTHER.name);
    await expect(after(page, merging.rows.signsIn)).toHaveText(phoneWords(OTHER.mobile));
    await expect(after(page, merging.rows.second)).toHaveText(phoneWords(CLIENT.mobile));
  });

  test("goes back to the search with what was typed and found still there", async ({ page }) => {
    await both(page);
    await expect(drawer(page).getByRole("heading", { level: 2 }).first()).toBeFocused();
    await drawer(page).getByRole("button", { name: DISMISS.back, exact: true }).click();
    await expect(drawer(page).getByRole("searchbox", { name: merging.find })).toHaveValue("rohit");
    await expect(drawer(page).getByRole("list", { name: merging.found }).getByRole("button")).toHaveCount(3);
  });

  test("is merged into the client, whose page is read again and says so", async ({ page }) => {
    let read: object = RECORD;
    await both(page, {
      [READ_RECORD]: (route) => json(read)(route),
      [MERGE]: (route) => {
        read = MERGED;
        return json({ id: CLIENT.id })(route);
      },
    });
    const sent = page.waitForRequest((request) => request.method() === "POST" && request.url().endsWith("/merge"));
    await pressMerge(page);
    expect((await sent).postDataJSON()).toEqual({ other: OTHER.id, spoke_to_client: true });
    await expect(page.getByText(merging.done)).toBeVisible();
    await expect(drawer(page)).toHaveCount(0);
    await expect(heading(page).locator("xpath=..").getByText(phoneWords(OTHER.mobile))).toBeVisible();
    await expect(heading(page)).toBeFocused();
    expect(new URL(page.url()).pathname).toBe(`/clients/${CLIENT.id}/visits`);
  });

  test("is kept in the client's place where ops choose it, and its page opened instead of theirs", async ({ page }) => {
    await both(page, {
      [MERGE_INTO_OTHER]: json({ id: OTHER.id }),
      [`GET /api/clients/${OTHER.id}`]: json(MERGED_INTO_OTHER),
    });
    await keep(page, OTHER).check();
    const sent = page.waitForRequest((request) => request.method() === "POST" && request.url().endsWith("/merge"));
    await pressMerge(page);
    expect((await sent).postDataJSON()).toEqual({ other: CLIENT.id, spoke_to_client: true });
    await expect(heading(page)).toHaveText(OTHER.name);
    await expect(page).toHaveURL(new RegExp(`/clients/${OTHER.id}/visits$`));
    await expect(page.getByText(merging.done)).toBeVisible();
    await expect(heading(page)).toBeFocused();
    // The record that went is offered nowhere.
    const recent = await page.evaluate(() => sessionStorage.getItem("ops.recent-clients"));
    expect(recent).toContain(OTHER.id);
    expect(recent).not.toContain(CLIENT.id);
  });

  test("leaves ops on the page they went back to while it was being sent", async ({ page }) => {
    const { promise: sent, resolve: letGo } = Promise.withResolvers<undefined>();
    await openClient(page, `/clients/${CLIENT.id}/visits`, {
      ...ANSWERS,
      [MERGE_INTO_OTHER]: async (route) => {
        await sent;
        await json({ id: OTHER.id })(route);
      },
      [`GET /api/clients/${OTHER.id}`]: json(MERGED_INTO_OTHER),
    });
    // Kept among those opened once their page is read.
    await expect(page.getByRole("heading", NAME)).toBeVisible();
    await page.getByRole("link", { name: opsCopy.clients.title, exact: true }).first().click();
    await page
      .getByRole("region", { name: opsCopy.clients.find.recent })
      .getByRole("link", { name: new RegExp(CLIENT.name) })
      .click();
    await pencil(page).click();
    await lookFor(page);
    await pickOther(page);
    await keep(page, OTHER).check();
    await pressMerge(page);
    await expect(drawer(page).getByRole("button", { name: merging.sending })).toBeVisible();
    for (const who of [CLIENT, OTHER]) await expect(keep(page, who)).toBeDisabled();
    await page.goBack();
    await expect(drawer(page)).toHaveCount(0);
    const answered = page.waitForResponse((response) => response.url().endsWith("/merge"));
    letGo(undefined);
    await answered;
    // The record that went is offered nowhere, which is the last thing the answer does.
    await expect.poll(() => page.evaluate(() => sessionStorage.getItem("ops.recent-clients"))).not.toContain(CLIENT.id);
    await expect(page).toHaveURL(/\/clients$/);
    await expect(heading(page)).toHaveText(opsCopy.clients.title);
    await expect(page.getByText(merging.done)).toHaveCount(0);
  });

  test("stays to be merged where the answer never came or the API fails, saying why", async ({ page }) => {
    await both(page, { [MERGE]: fails(500, "internal_error") });
    await pressMerge(page);
    await expect(drawer(page).getByRole("alert")).toContainText(FAILED);
    await expect(keep(page, CLIENT)).toBeChecked();
    await page.route("**/merge", (route) => route.abort());
    await pressMerge(page);
    await expect(drawer(page).getByRole("alert")).toContainText(merging.errors.unconfirmed);
    await expect(page.getByText(merging.done)).toHaveCount(0);
  });

  // Both with visits booked in different cities; a visit that would go to the other's address, in another city; and the
  // database being restored.
  for (const [code, status] of [
    ["visit_booked", 409],
    ["address_required", 409],
    ["unavailable", 503],
  ] as const)
    test(`says why they could not be merged: ${code}`, async ({ page }) => {
      // A phone with its browser's bars drawn, where the drawer is longer than the screen.
      await page.setViewportSize({ width: 390, height: 664 });
      await both(page, { [MERGE]: fails(status, code) });
      const send = drawer(page).getByRole("button", { name: merging.send, exact: true });
      await pressMerge(page);
      const said = drawer(page).getByRole("alert");
      await expect(said).toContainText(merging.errors[code]);
      // Said where it is in view, above the button pressed.
      await expect(said).toBeInViewport();
      await expect(drawer(page).getByText(merging.forGood)).toBeInViewport();
      await expect(send).toBeEnabled();
      await expect(page.getByText(merging.done)).toHaveCount(0);
    });

  test("brings its own photographs, so those open are locked, to be opened with them", async ({ page }) => {
    let views = 0;
    await openClient(page, `/clients/${CLIENT.id}/photos`, {
      ...ANSWERS,
      [MERGE]: json({ id: CLIENT.id }),
      [VIEW_PHOTOS]: (route) => {
        views += 1;
        return json(VIEW)(route);
      },
    });
    await page.getByRole("button", { name: opsCopy.clients.photos.open }).click();
    await expect(page.getByRole("img").first()).toBeVisible();
    await pencil(page).click();
    await page.getByRole("button", { name: new RegExp(`^${merging.open}`) }).click();
    await drawer(page).getByRole("searchbox", { name: merging.find }).fill("rohit");
    await drawer(page)
      .getByRole("button", { name: new RegExp(`^${OTHER.name} `) })
      .click();
    await pressMerge(page);
    await expect(page.getByText(merging.done)).toBeVisible();
    await expect(page.getByText(opsCopy.clients.photos.locked)).toBeVisible();
    await expect(page.getByRole("img")).toHaveCount(0);
    expect(views).toBe(1);
  });

  test("has the page read again where either record changed meanwhile, as it is picked or merged", async ({ page }) => {
    await both(page, { [MERGE]: fails(404, "not_found") });
    await pressMerge(page);
    const said = page.getByText(merging.errors.not_found);
    // The drawer says it too, until it has gone.
    await expectNoPanel(page);
    await expect(said).toBeVisible();
    await expect(page.getByRole("heading", NAME)).toBeVisible();
    await both(page, { [READ_TWO]: fails(404, "not_found") });
    await expectNoPanel(page);
    await expect(said).toBeVisible();
  });

  test("offers no merge until the two are read, and reads them again when asked", async ({ page }) => {
    let reads = 0;
    await both(page, {
      [READ_TWO]: (route) => {
        reads += 1;
        return reads === 1 ? fails(503, "unavailable")(route) : json(TO_MERGE)(route);
      },
    });
    const send = drawer(page).getByRole("button", { name: merging.send, exact: true });
    await expect(drawer(page).getByRole("button", { name: states.retry })).toBeVisible();
    await expect(send).toBeDisabled();
    await drawer(page).getByRole("button", { name: states.retry }).click();
    await spoke(page).check();
    await expect(send).toBeEnabled();
  });

  test("waits for staff to say they spoke to the client, and asks again for another record", async ({ page }) => {
    let sent = 0;
    await both(page, {
      [MERGE]: (route) => {
        sent += 1;
        return json(MERGED)(route);
      },
    });
    const send = drawer(page).getByRole("button", { name: merging.send, exact: true });
    await send.click();
    await expect(spoke(page)).toBeFocused();
    await expect(spoke(page)).toHaveAttribute("aria-invalid", "true");
    await spoke(page).check();
    await expect(spoke(page)).not.toHaveAttribute("aria-invalid", "true");
    await keep(page, OTHER).check();
    await expect(spoke(page)).toBeChecked();

    await drawer(page).getByRole("button", { name: DISMISS.back, exact: true }).click();
    await pickOther(page);
    await expect(spoke(page)).not.toBeChecked();
    await send.click();
    await expect(spoke(page)).toBeFocused();
    expect(sent).toBe(0);
  });

  // The tick's press area is taller than its line, and lay over the buttons' top edge.
  test("leaves Merge and Back to a press anywhere on them, at a desk and on a phone", async ({ page }) => {
    await both(page);
    await spoke(page).check();
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 800 });
      for (const name of [merging.send, DISMISS.back]) {
        const button = drawer(page).getByRole("button", { name, exact: true });
        const isItsOwn = await button.evaluate((drawn) => {
          const { left, top, width: wide } = drawn.getBoundingClientRect();
          return drawn.contains(document.elementFromPoint(left + wide / 2, top + 1));
        });
        expect(isItsOwn, `${name} at ${String(width)}`).toBe(true);
      }
    }
  });

  test("asks whether staff spoke to them, and not on both numbers, where a record has none", async ({ page }) => {
    const [first, second] = TO_MERGE.records;
    const numberless = { ...second, mobile: `released:${OTHER.id}` };
    await both(page, { [READ_TWO]: json({ records: [first, numberless] }) });
    await expect(drawer(page).getByRole("checkbox", { name: merging.spoke(false), exact: true })).toBeVisible();
    await expect(spoke(page)).toHaveCount(0);
  });
});

test.describe("a client's second number", () => {
  const SECOND = "+919810005521";
  const THIRD = "+919810005522";
  const REMOVE: Call = `POST ${RECORD_PATH}/second-number/release`;
  const { second } = clientEdit;

  /** The name's drawer of a client with two second numbers, until one is taken off. */
  async function withTwo(page: Page, over: Answers = {}) {
    const read = { ...RECORD, second_numbers: [SECOND, THIRD] };
    await edit(page, {
      [READ_RECORD]: (route) => json(read)(route),
      [REMOVE]: (route: Route) => {
        read.second_numbers = [THIRD];
        return json({ second_numbers: [THIRD] })(route);
      },
      ...over,
    });
    await expect(drawer(page).getByText(second.label)).toHaveCount(2);
  }
  const remove = (page: Page, number: string) =>
    drawer(page).getByRole("button", { name: second.removing.label(phoneWords(number)), exact: true });
  const confirm = (page: Page) => drawer(page).getByRole("button", { name: second.removing.confirm, exact: true });
  /** The question on taking one off: its title, and what follows it. */
  const asks = (number: string) => askedIn(second.removing.warning(phoneWords(number)));
  const answers = (page: Page, number: string) => drawer(page).getByRole("group", { name: asks(number)[0] });

  test("is taken off once ops say so twice, and named nowhere after, the drawer left open with the keyboard", async ({
    page,
  }) => {
    await withTwo(page);
    await remove(page, SECOND).click();
    for (const said of asks(SECOND)) await expect(drawer(page).locator("[data-question]")).toContainText(said ?? "");
    // "lead." stood alone beneath the question on a laptop.
    expect(await drawer(page).textContent()).toContain("a\u00a0new\u00a0lead.");
    expect(await axeViolations(page)).toEqual([]);
    const sent = page.waitForRequest((request) => request.url().endsWith("/second-number/release"));
    await confirm(page).click();
    expect((await sent).postDataJSON()).toEqual({ mobile: SECOND });
    await expect(drawer(page).getByText(second.removed)).toBeVisible();
    await expect(remove(page, SECOND)).toHaveCount(0);
    await expect(remove(page, THIRD)).toBeVisible();
    await expect(drawer(page)).toBeFocused();

    await drawer(page).getByRole("button", { name: DISMISS.cancel, exact: true }).click();
    await expect(page.getByText(opsCopy.clients.head.second(phoneWords(THIRD)))).toBeVisible();
    await expect(page.getByText(opsCopy.clients.head.second(phoneWords(SECOND)))).toHaveCount(0);
  });

  // Save, or the merge's own step, would take the refusal away with it; and two answers may come in either order.
  test("has everything else in the drawer wait until it is answered, so why it was refused is said", async ({
    page,
  }) => {
    const { promise: answered, resolve: answer } = Promise.withResolvers<true>();
    await withTwo(page, {
      [REMOVE]: async (route: Route) => {
        await answered;
        await fails(503, "unavailable")(route);
      },
    });
    await remove(page, THIRD).click();
    await remove(page, SECOND).click();
    // One question at a time: asking of another is No to the first.
    await expect(drawer(page).locator("[data-question]")).toHaveCount(1);
    await expect(answers(page, THIRD)).toHaveCount(0);
    const yes = answers(page, SECOND).getByRole("button", { name: second.removing.confirm, exact: true });
    await yes.click();
    await expect(answers(page, SECOND).locator("[aria-busy=true]")).toHaveCount(1);
    const others = [
      answers(page, SECOND).getByRole("button", { name: DISMISS.cancel, exact: true }),
      drawer(page).getByRole("button", { name: new RegExp(`^${merging.open}`) }),
      remove(page, THIRD),
    ];
    for (const other of others) await expect(other).toBeDisabled();
    // The question has the drawer's foot, so the name's own Save is out of view until it is answered.
    const save = drawer(page).getByRole("button", { name: naming.save, exact: true });
    await expect(save).toHaveCount(0);
    await drawer(page).getByRole("textbox", { name: naming.label }).press("Enter");
    answer(true);
    await expect(drawer(page).getByRole("alert")).toContainText(FAILED);
    for (const other of others) await expect(other).toBeEnabled();
    await answers(page, SECOND).getByRole("button", { name: DISMISS.cancel, exact: true }).click();
    await expect(save).toBeEnabled();
  });

  test("waits to be taken off while the name is saved, which closes the drawer", async ({ page }) => {
    await withTwo(page, { [RENAME]: () => new Promise<void>(() => undefined) });
    await drawer(page).getByRole("textbox", { name: naming.label }).fill("Rohit Mehrotra");
    await drawer(page).getByRole("button", { name: naming.save, exact: true }).click();
    for (const number of [SECOND, THIRD]) await expect(remove(page, number)).toBeDisabled();
  });

  test("stays theirs where ops think again, and where the API fails, which says why", async ({ page }) => {
    await withTwo(page, { [REMOVE]: fails(503, "unavailable") });
    await remove(page, SECOND).click();
    // The question is read as it opens, on its Cancel, and the keyboard goes back to Remove.
    const asked = answers(page, SECOND);
    const cancel = asked.getByRole("button", { name: DISMISS.cancel, exact: true });
    await expect(cancel).toBeFocused();
    await cancel.click();
    await expect(asked).toHaveCount(0);
    await expect(remove(page, SECOND)).toBeFocused();
    await remove(page, SECOND).click();
    await confirm(page).click();
    await expect(drawer(page).getByRole("alert")).toContainText(FAILED);
    // Refused, the question stays with the keyboard still on its answer.
    await expect(asked.getByRole("button", { name: second.removing.confirm, exact: true })).toBeFocused();
    await expect(page.getByText(second.removed)).toHaveCount(0);
    await cancel.click();
    await expect(remove(page, SECOND)).toBeFocused();
  });
});

test("opens the client a record was merged into from that record's own address", async ({ page }) => {
  await openClient(page, `/clients/${OTHER.id}/payments`, { [`GET /api/clients/${OTHER.id}`]: json(MERGED) });
  await expect(page.getByRole("heading", NAME)).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/clients/${CLIENT.id}/payments$`));
  await expect(clientTab(page, "Payments")).toHaveAttribute("aria-current", "page");
});
