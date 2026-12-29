// One client's page: finding them by part of their name or
// number, the ways to reach them, what waits on Tasks for them, their visits,
// pieces, payments and invite, their photographs, which are opened as one logged
// view, and their consents, which ops read and never change. The API is answered from e2e/ops/fixtures.ts,
// since no route seeds a client's pieces or photographs.

import type { Page } from "@playwright/test";
import { DISMISS } from "../../packages/ui/words.ts";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import {
  changedBy,
  CLIENT,
  fails,
  HAIR_PROFILE,
  json,
  NEW_RECORD,
  NO_HAIR_PROFILE,
  RECORD,
  type Call,
  type OpsReply,
} from "./fixtures.ts";
import {
  NO_CUSTOM_ORDERS,
  NO_STOCK_MATCH,
  RECORD_PATH,
  READ_RECORD,
  READ_HAIR_PROFILE,
  READ_STOCK_MATCH,
  openClient,
  visitRow,
  tabName,
} from "./clients-fixtures.ts";
import { expectTableFits } from "./table-fits.ts";
import * as opsCopy from "../../apps/ops/src/content.ts";
import { givenAddress } from "../../apps/ops/src/content/given-address.ts";
import { EDITING } from "../../apps/ops/src/content/common.ts";
import { stockMatch as matchCopy } from "../../apps/ops/src/content/stock-match.ts";
import { customOrders as customCopy } from "../../apps/ops/src/content/custom-orders.ts";
import { spokenOn } from "./spoken.ts";

const CORRECT_HAIR_PROFILE: Call = `POST ${RECORD_PATH}/hair-profile`;

const SUGGEST: Call = `POST ${RECORD_PATH}/address/suggestions`;

const SAVE_ADDRESS: Call = `POST ${RECORD_PATH}/address`;

// The client's hair profile, which no board draws, above the pieces (docs/decisions/0106-a-clients-hair-profile.md),
// each row corrected from its own Change as a new version of the whole.
test.describe("the client’s hair profile", () => {
  const words = opsCopy.clients.profile;
  const section = (page: Page) => page.getByRole("region", { name: words.title });
  const change = (page: Page, label: string) =>
    section(page).getByRole("button", { name: `${EDITING.change} ${label}`, exact: true });
  /** A row's value, beside its Change. */
  const shown = (page: Page, label: string) => change(page, label).locator("xpath=ancestor::*[@data-roomed][1]");

  /** The profile's history, opened from its head. */
  const history = async (page: Page) => {
    await section(page).getByRole("button", { name: words.history.title }).click();
    return page.getByRole("dialog", { name: words.history.title });
  };

  test("stands above the pieces with what is true now, each change in its history with who made it", async ({
    page,
  }) => {
    await openClient(page, `/clients/${CLIENT.id}/pieces`, { [READ_HAIR_PROFILE]: json(HAIR_PROFILE) });
    await expect(change(page, words.rows.norwood_stage)).toHaveAccessibleDescription(words.stages.IV);
    await expect(shown(page, words.rows.colour)).toContainText(words.colours["2"]);
    await expect(shown(page, words.rows.skin_and_allergies)).toContainText("Dry at the crown");
    // What it was crowds none of it.
    await expect(section(page)).not.toContainText(words.colours["1B"]);
    await expect(section(page).getByRole("listitem")).toHaveCount(0);
    await expect(page.getByRole("row").filter({ hasText: "MM-STD-4417-B" })).toBeVisible();
    expect(await axeViolations(page)).toEqual([]);

    const drawer = await history(page);
    const entries = drawer.getByRole("listitem");
    await expect(entries).toHaveCount(2);
    // The correction changed the colour alone.
    await expect(entries.first()).toContainText(words.byOps("Ops"));
    await expect(entries.first().getByRole("term")).toHaveText([words.rows.colour]);
    await expect(entries.first().getByRole("definition")).toHaveText(
      new RegExp(`${words.colours["1B"]}.*${words.colours["2"]}`),
    );
    // The first holds every value taken at the consultation, with nothing before it.
    await expect(entries.last()).toContainText(words.atVisit("Imran", opsCopy.dispatch.typeNames.consultation));
    await expect(entries.last()).toContainText(words.colours["1B"]);
    await expect(entries.last()).not.toContainText("→");
    expect(await axeViolations(page)).toEqual([]);
    await page.keyboard.press("Escape");
    await expect(section(page).getByRole("button", { name: words.history.title })).toBeFocused();
  });

  // Their answers to the questions before a visit (docs/decisions/0385-the-questions-before-a-visit.md), which another
  // record of theirs may have held (docs/decisions/0397-merging-two-clients.md).
  test("says what the client told us themselves, and nothing they left out as taken off", async ({ page }) => {
    const { latest, versions } = HAIR_PROFILE;
    const BLANK = {
      ...{ norwood_stage: null, base_width_in: null, base_length_in: null, colour: null, grey_percent: null },
      ...{ density_percent: null, product: null, product_name: null, attachment: null },
    };
    const BY_CLIENT = { recorded_by: { kind: "client" as const }, visit: null };
    /** What they answered on the other record, with nothing of ours. */
    const answered = {
      ...{ ...latest, ...BY_CLIENT, id: "44000000-0000-4000-8000-000000000003" },
      recorded_at: "2027-09-28T13:00:00.000Z",
      fit: { ...BLANK, norwood_stage: "V" as const },
      history: { remedies: ["finasteride" as const], transplant_year: null, skin_and_allergies: null },
    };
    /** The two put together as the records were, which says nothing new. */
    const joined = {
      ...{ ...latest, id: "44000000-0000-4000-8000-000000000004" },
      recorded_at: "2027-09-29T06:00:00.000Z",
    };
    const told = {
      ...HAIR_PROFILE,
      latest: joined,
      versions: [{ ...joined, ...BY_CLIENT }, answered, ...versions],
    };
    await openClient(page, `/clients/${CLIENT.id}/pieces`, { [READ_HAIR_PROFILE]: json(told) });
    const entries = (await history(page)).getByRole("listitem");
    await expect(entries).toHaveCount(3);
    const first = entries.first();
    await expect(first).toContainText(words.byClient);
    await expect(first).toContainText("28 Sep 2027, 6:30 pm", { useInnerText: true });
    await expect(first.getByRole("term")).toHaveText([words.rows.norwood_stage, words.rows.remedies]);
    await expect(first).not.toContainText(words.history.cleared);
    await expect(first).not.toContainText("→");
  });

  test("says what ops took off", async ({ page }) => {
    const { latest, versions } = HAIR_PROFILE;
    const cleared = {
      ...{ ...latest, id: "44000000-0000-4000-8000-000000000005", recorded_at: "2027-09-28T13:00:00.000Z" },
      history: { ...latest.history, skin_and_allergies: null },
    };
    const by = { recorded_by: { kind: "ops" as const, staff: "ops@maneman.in" }, visit: null };
    await openClient(page, `/clients/${CLIENT.id}/pieces`, {
      [READ_HAIR_PROFILE]: json({ ...HAIR_PROFILE, latest: cleared, versions: [{ ...cleared, ...by }, ...versions] }),
    });
    const first = (await history(page)).getByRole("listitem").first();
    await expect(first.getByRole("term")).toHaveText([words.rows.skin_and_allergies]);
    await expect(first.getByRole("definition")).toContainText("Dry at the crown");
    await expect(first.getByRole("definition")).toContainText(words.history.cleared);
  });

  test("offers no history where nothing was ever recorded", async ({ page }) => {
    await openClient(page, `/clients/${CLIENT.id}/pieces`);
    await expect(section(page)).toContainText(words.none);
    await expect(section(page).getByRole("button", { name: words.history.title })).toHaveCount(0);
  });

  // The custom range sells 130%: it read as a bare "130", and a correction could not keep it.
  test("reads a density of 130%, and its Change starts from it", async ({ page }) => {
    const at130 = {
      ...HAIR_PROFILE,
      latest: { ...HAIR_PROFILE.latest, fit: { ...HAIR_PROFILE.latest.fit, density_percent: 130 as const } },
    };
    await openClient(page, `/clients/${CLIENT.id}/pieces`, { [READ_HAIR_PROFILE]: json(at130) });
    await expect(shown(page, words.rows.density_percent)).toContainText(words.densities[130]);
    await change(page, words.rows.density_percent).click();
    await expect(page.getByRole("combobox", { name: words.rows.density_percent })).toHaveValue("130");
  });

  test("corrects a row as a new version of the whole, its box starting from the latest", async ({ page }) => {
    const corrected = {
      ...HAIR_PROFILE,
      latest: { ...HAIR_PROFILE.latest, fit: { ...HAIR_PROFILE.latest.fit, colour: "3" as const } },
    };
    const profile = changedBy(HAIR_PROFILE, corrected);
    await openClient(page, `/clients/${CLIENT.id}/pieces`, {
      [READ_HAIR_PROFILE]: profile.read,
      [CORRECT_HAIR_PROFILE]: profile.write,
    });
    await change(page, words.rows.colour).click();
    const colour = page.getByRole("combobox", { name: words.rows.colour });
    await expect(colour).toHaveValue("2");
    await expect(colour).toBeFocused();
    expect(await axeViolations(page)).toEqual([]);

    await colour.selectOption({ label: "#3" });
    const sent = page.waitForRequest(
      (request) => request.method() === "POST" && request.url().endsWith("/hair-profile"),
    );
    await page.getByRole("button", { name: words.save }).click();
    const body = (await sent).postDataJSON() as { fit: Record<string, unknown>; history: unknown; based_on: unknown };
    expect(body.fit).toEqual({ ...HAIR_PROFILE.latest.fit, colour: "3", product_name: undefined });
    expect(body.history).toEqual(HAIR_PROFILE.latest.history);
    // The version the row was read from, so a correction never silently replaces a newer one.
    expect(body.based_on).toBe(HAIR_PROFILE.latest.id);
    await expect(shown(page, words.rows.colour)).toContainText(words.colours["3"]);
    await expect(change(page, words.rows.colour)).toBeFocused();
  });

  test("records a first profile a row at a time, from no version at all", async ({ page }) => {
    const recorded = { ...HAIR_PROFILE, versions: HAIR_PROFILE.versions.slice(0, 1) };
    const profile = changedBy(NO_HAIR_PROFILE, recorded);
    await openClient(page, `/clients/${CLIENT.id}/pieces`, {
      [READ_HAIR_PROFILE]: profile.read,
      [CORRECT_HAIR_PROFILE]: profile.write,
    });
    await expect(section(page)).toContainText(words.none);
    await expect(shown(page, words.rows.colour)).toContainText(opsCopy.clients.unknown);

    await change(page, words.rows.colour).click();
    await page.getByRole("combobox", { name: words.rows.colour }).selectOption({ label: words.colours["2"] });
    const sent = page.waitForRequest(
      (request) => request.method() === "POST" && request.url().endsWith("/hair-profile"),
    );
    await page.getByRole("button", { name: words.save }).click();
    const body = (await sent).postDataJSON() as { fit: Record<string, unknown>; history: unknown; based_on: unknown };
    expect(body.based_on).toBeNull();
    expect(body.fit.colour).toBe("2");
    expect(body.history).toBeNull();
    await expect(shown(page, words.rows.colour)).toContainText(words.colours["2"]);
    await expect(section(page)).not.toContainText(words.none);
  });

  test("reads the profile again, saving nothing, when another version became the latest meanwhile", async ({
    page,
  }) => {
    const newer = {
      ...HAIR_PROFILE,
      latest: {
        ...HAIR_PROFILE.latest,
        id: "44000000-0000-4000-8000-000000000003",
        fit: { ...HAIR_PROFILE.latest.fit, colour: "4" as const },
      },
    } satisfies OpsReply<"/api/clients/{id}/hair-profile">;
    let reads = 0;
    await openClient(page, `/clients/${CLIENT.id}/pieces`, {
      [READ_HAIR_PROFILE]: (route) => {
        reads += 1;
        return json(reads === 1 ? HAIR_PROFILE : newer)(route);
      },
      [CORRECT_HAIR_PROFILE]: fails(409, "superseded"),
    });
    await change(page, words.rows.colour).click();
    await page.getByRole("combobox", { name: words.rows.colour }).selectOption({ label: "#3" });
    await page.getByRole("button", { name: words.save }).click();

    await expect(section(page).getByRole("alert")).toContainText(opsCopy.clients.profile.moved);
    await expect(shown(page, words.rows.colour)).toContainText(words.colours["4"]);
    // The row it was changed from went with the version it read, so the keyboard lands on what happened.
    await expect(
      section(page)
        .locator('[tabindex="-1"]')
        .filter({ has: page.getByRole("alert") }),
    ).toBeFocused();
  });

  // Each save reads the profile again, and a colleague's version may come in while the next row's box is open.
  test("shows a colleague's change after one of ours, and saves against the version the box opened on", async ({
    page,
  }) => {
    const version = (nth: number, fit: Partial<typeof HAIR_PROFILE.latest.fit>) => ({
      ...HAIR_PROFILE,
      latest: {
        ...HAIR_PROFILE.latest,
        id: `44000000-0000-4000-8000-00000000000${String(nth)}`,
        fit: { ...HAIR_PROFILE.latest.fit, ...fit },
      },
    });
    const ours = version(3, { grey_percent: 30 });
    const theirs = version(4, { grey_percent: 30, base_width_in: 7 });
    const { promise: meanwhile, resolve: answerRead } = Promise.withResolvers<undefined>();
    const based: unknown[] = [];
    let readAgain = false;
    await openClient(page, `/clients/${CLIENT.id}/pieces`, {
      [READ_HAIR_PROFILE]: async (route) => {
        readAgain = based.length > 0;
        if (readAgain) await meanwhile;
        await json(readAgain ? theirs : HAIR_PROFILE)(route);
      },
      [CORRECT_HAIR_PROFILE]: (route) => {
        based.push((route.request().postDataJSON() as { based_on: unknown }).based_on);
        return (based.length === 1 ? json(ours) : fails(409, "superseded"))(route);
      },
    });
    const save = page.getByRole("button", { name: words.save });
    await change(page, words.rows.grey_percent).click();
    await page.getByRole("textbox", { name: words.rows.grey_percent }).fill("30");
    await save.click();
    await expect.poll(() => readAgain).toBe(true);

    await change(page, words.rows.base_length_in).click();
    answerRead(undefined);
    await expect(shown(page, words.rows.base_width_in)).toContainText("7");
    await page.getByRole("textbox", { name: words.rows.base_length_in }).fill("9");
    await save.click();
    await expect(section(page).getByRole("alert")).toContainText(words.moved);
    expect(based).toEqual([HAIR_PROFILE.latest.id, ours.latest.id]);
  });

  test("opens a first grey at 0, takes what is typed in its place, and 0 again where it is left blank", async ({
    page,
  }) => {
    await openClient(page, `/clients/${CLIENT.id}/pieces`, { [CORRECT_HAIR_PROFILE]: json(HAIR_PROFILE) });
    await change(page, words.rows.grey_percent).click();
    const grey = page.getByRole("textbox", { name: words.rows.grey_percent });
    await expect(grey).toBeFocused();
    await expect(grey).toHaveValue("0");
    await page.keyboard.type("20");
    await expect(grey).toHaveValue("20");
    // Its first digit alone changed, as a recorded grey is corrected.
    await grey.press("Home");
    await grey.press("Delete");
    await page.keyboard.type("3");
    await expect(grey).toHaveValue("30");
    await grey.fill("");
    await expect(grey).toHaveValue("0");
    const sent = page.waitForRequest(
      (request) => request.method() === "POST" && request.url().endsWith("/hair-profile"),
    );
    await page.getByRole("button", { name: words.save }).click();
    expect((await sent).postDataJSON()).toMatchObject({ fit: { grey_percent: 0 } });
  });

  test("sends nothing while a figure is no number at all, and marks it", async ({ page }) => {
    let sent = 0;
    page.on("request", (request) => {
      if (request.method() === "POST" && request.url().endsWith("/hair-profile")) sent += 1;
    });
    await openClient(page, `/clients/${CLIENT.id}/pieces`, { [READ_HAIR_PROFILE]: json(HAIR_PROFILE) });
    await change(page, words.rows.grey_percent).click();
    const grey = page.getByRole("textbox", { name: words.rows.grey_percent });
    await grey.fill("twenty");
    await page.getByRole("button", { name: words.save }).click();
    await expect(grey).toHaveAttribute("aria-invalid", "true");
    await expect(page.getByRole("alert")).toHaveText(words.invalid);
    expect(sent).toBe(0);
  });

  test("marks the figure the API refused", async ({ page }) => {
    await openClient(page, `/clients/${CLIENT.id}/pieces`, {
      [READ_HAIR_PROFILE]: json(HAIR_PROFILE),
      [CORRECT_HAIR_PROFILE]: fails(400, "invalid_request", ["fit.base_width_in"]),
    });
    await change(page, words.rows.base_width_in).click();
    const width = page.getByRole("textbox", { name: words.rows.base_width_in });
    await width.fill("80");
    await page.getByRole("button", { name: words.save }).click();
    await expect(page.getByRole("alert")).toHaveText(words.invalid);
    await expect(width).toHaveAttribute("aria-invalid", "true");
  });

  test("names the row whose recorded value the API refused, where it is not the row changed", async ({ page }) => {
    await openClient(page, `/clients/${CLIENT.id}/pieces`, {
      [READ_HAIR_PROFILE]: json(HAIR_PROFILE),
      [CORRECT_HAIR_PROFILE]: fails(400, "invalid_request", ["fit.base_width_in"]),
    });
    await change(page, words.rows.colour).click();
    await page.getByRole("combobox", { name: words.rows.colour }).selectOption({ label: "#3" });
    await page.getByRole("button", { name: words.save }).click();
    await expect(page.getByRole("alert")).toHaveText(words.invalidIn([words.rows.base_width_in]));
  });
});

// The record carried the address, the access notes and every visit, and the page showed none of them.
test("lists where visits go, and every visit to come and done", async ({ page }) => {
  await openClient(page, `/clients/${CLIENT.id}/visits`);
  await expect(page.getByText("House 1204, Sector 65, Gurgaon 122018")).toBeVisible();
  await expect(page.getByText("Gate 4417, bay B")).toBeVisible();

  const coming = visitRow(page, "25 Sep");
  await expect(coming).toContainText("25 Sep");
  await expect(coming).toContainText("9:00 am to 10:30 am");
  await expect(coming).toContainText(opsCopy.clients.visits.types.service);
  await expect(coming).toContainText("Imran Qureshi");
  await expect(coming.getByText(opsCopy.clients.visits.stages.booked, { exact: true })).toBeVisible();
  await expect(coming.getByText(opsCopy.clients.visits.prepaid, { exact: true })).toBeVisible();
  await expect(visitRow(page, "22 Aug 2027")).toBeVisible();
  // A visit to come opens on the dispatch board, on its week with its drawer open; a visit done does not.
  await expect(coming.getByRole("link", { name: "Move the visit of 25 Sep 2027 on the board" })).toHaveAttribute(
    "href",
    "/dispatch?from=2027-09-25&visit=33000000-0000-4000-8000-000000000002",
  );
  await expect(visitRow(page, "22 Aug 2027").getByRole("link", { name: /on the board/ })).toHaveCount(0);
  // Fixed, the technician is named and no more.
  await expect(coming).not.toContainText(opsCopy.clients.visits.draft);
});

test("keeps the visits to the page on a narrow screen, their time and technician beneath", async ({ page }) => {
  await openClient(page, `/clients/${CLIENT.id}/visits`);
  const table = page.getByRole("region", { name: tabName("visits"), exact: true }).getByRole("table");
  await expectTableFits(page, table);
  const coming = visitRow(page, "25 Sep");
  await expect(coming.getByText("9:00 am to 10:30 am").filter({ visible: true })).toHaveCount(1);
  await expect(coming.getByText("Imran Qureshi").filter({ visible: true })).toHaveCount(1);
});

// "9:30" stood at a line's end on a small phone, "am" alone beneath it.
test("keeps a visit's time whole on a small phone", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await openClient(page, `/clients/${CLIENT.id}/visits`);
  const visits = page.getByRole("region", { name: tabName("visits"), exact: true });
  await expect(visits).toContainText("25 Sep");
  expect(await visits.textContent()).toContain("9:00\u00a0am");
});

// Who takes a visit is a draft until the evening before (docs/decisions/0290-allotted-the-evening-before.md).
test("marks a visit whose technician is still a draft beneath the technician's name", async ({ page }) => {
  const drafted = RECORD.visits.upcoming.map((visit) => ({ ...visit, technician_pending: true }));
  await openClient(page, `/clients/${CLIENT.id}/visits`, {
    [READ_RECORD]: json({ ...RECORD, visits: { ...RECORD.visits, upcoming: drafted } }),
  });
  const coming = visitRow(page, "25 Sep");
  await expect(coming).toContainText("Imran Qureshi");
  await expect(coming.getByText(opsCopy.clients.visits.draft, { exact: true }).filter({ visible: true })).toHaveCount(
    1,
  );
  await expect(visitRow(page, "22 Aug 2027").getByText(opsCopy.clients.visits.draft, { exact: true })).toHaveCount(0);
});

// A fit closed with "Can't fit today" said only "Partly done" (docs/decisions/0270-the-design-checks-api-side.md).
test("says why a fit closed with Can’t fit today was not fitted", async ({ page }) => {
  const [done] = RECORD.visits.past;
  if (done === undefined) throw new Error("the record has a visit done");
  const notFitted = {
    ...done,
    type: "first_fit" as const,
    outcome: "partial" as const,
    not_fitted_reason: { code: "piece_damaged", label: "Hair patch damaged" },
  };
  await openClient(page, `/clients/${CLIENT.id}/visits`, {
    [READ_RECORD]: json({ ...RECORD, visits: { ...RECORD.visits, past: [notFitted] } }),
  });
  await expect(visitRow(page, "22 Aug 2027")).toContainText(opsCopy.clients.visits.notFitted("Hair patch damaged"));
});

// It said only "Partly done", beside a payment given back in full (docs/decisions/0406-service-your-own-patch.md).
test("says a patch we did not supply couldn’t be serviced", async ({ page }) => {
  const [done] = RECORD.visits.past;
  if (done === undefined) throw new Error("the record has a visit done");
  const unserviced = {
    ...done,
    service: "Service, your own hair patch",
    outcome: "partial" as const,
    cannot_service: true,
  };
  await openClient(page, `/clients/${CLIENT.id}/visits`, {
    [READ_RECORD]: json({ ...RECORD, visits: { ...RECORD.visits, past: [unserviced] } }),
  });
  const row = visitRow(page, "22 Aug 2027");
  await expect(row).toContainText(opsCopy.clients.visits.cannotService);
  await expect(row.getByRole("cell", { name: unserviced.service, exact: true })).toBeVisible();
});

// On 25 Oct, a 20 Oct visit nobody arrived for sat under "To come".
test("puts a visit past its day and not closed first, ahead of those to come", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2027-09-24T06:00:00.000Z"));
  const [coming] = RECORD.visits.upcoming;
  if (coming === undefined) throw new Error("the record has a visit to come");
  const missed = { ...coming, id: "33000000-0000-4000-8000-000000000009", date: "2027-09-20" };
  await openClient(page, `/clients/${CLIENT.id}/visits`, {
    [READ_RECORD]: json({ ...RECORD, visits: { ...RECORD.visits, upcoming: [missed, coming] } }),
  });
  const rows = page.getByRole("region", { name: tabName("visits"), exact: true }).getByRole("row");
  await expect(rows.nth(1)).toContainText("20 Sep");
  await expect(rows.nth(2)).toContainText("25 Sep");
});

// Two empty panels said there was no visit to come and none done.
test("says so when there is no address, and that nothing is booked, with the way to book", async ({ page }) => {
  await openClient(page, `/clients/${CLIENT.id}/visits`, { [READ_RECORD]: json(NEW_RECORD) });
  await expect(page.getByText(opsCopy.clients.visits.noAddress)).toBeVisible();
  await expect(page.getByText(opsCopy.clients.visits.nothingBooked, { exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: tabName("visits"), exact: true })).toHaveCount(0);
});

// An address a client gives ops on the phone, saved as theirs and marked as given to ops (ADR 0092; open point 62).
test("records an address the client gives on the phone, with the building found, and says whose it was", async ({
  page,
}) => {
  const saved: unknown[] = [];
  const searched: unknown[] = [];
  const GIVEN = {
    line1: "Sunrise Greens",
    line2: null,
    locality: "Sector 65",
    city: "Gurgaon",
    pincode: "122018",
    access_notes: null,
    building: "Sunrise Greens",
    flat: "Flat 1203",
    floor: null,
    tower: "Tower C",
    landmark: null,
    given_to_ops: { by: "ops@localhost", at: "2027-09-22T05:12:00.000Z" },
  } satisfies OpsReply<"/api/clients/{id}/address", "post">;
  const record = changedBy(NEW_RECORD, { ...NEW_RECORD, address: GIVEN }, json(GIVEN));
  await openClient(page, `/clients/${CLIENT.id}/visits`, {
    [READ_RECORD]: record.read,
    [SUGGEST]: async (route) => {
      searched.push(route.request().postDataJSON());
      await json({
        suggestions: [{ place_id: "stub-place-sunrise", primary: "Sunrise Greens", secondary: "Sector 65, Gurugram" }],
        attribution: "Google Maps",
      })(route);
    },
    [SAVE_ADDRESS]: async (route) => {
      saved.push(route.request().postDataJSON());
      await record.write(route);
    },
  });
  await page.getByRole("button", { name: givenAddress.open }).click();
  const form = page.getByRole("form", { name: givenAddress.title });
  await form.getByLabel(givenAddress.pincode).fill("122018");
  await form.getByRole("combobox", { name: givenAddress.building.label }).fill("Sunrise");
  await form.getByRole("option", { name: /Sunrise Greens/ }).click();
  // Buildings are looked for near the pincode typed.
  expect(searched).toEqual([{ q: "Sunrise", session: expect.any(String), pincode: "122018" }]);
  await form.getByLabel(givenAddress.flat).fill("Flat 1203");
  await form.getByLabel(givenAddress.tower).fill("Tower C");
  await form.getByLabel(givenAddress.locality).fill("Sector 65");
  await form.getByLabel(givenAddress.city).fill("Gurgaon");
  await form.getByLabel(givenAddress.pincode).fill("122018");
  expect(await axeViolations(page)).toEqual([]);
  await page.getByRole("dialog").getByRole("button", { name: givenAddress.save }).click();

  await expect(page.getByText("Flat 1203, Tower C, Sunrise Greens, Sector 65, Gurgaon 122018")).toBeVisible();
  await expect(page.getByText("To ops@localhost, 22 Sep 2027")).toBeVisible();
  await expect(spokenOn(page)).toContainText(givenAddress.saved);
  expect(saved).toEqual([
    expect.objectContaining({
      line1: "Sunrise Greens",
      building: "Sunrise Greens",
      place_id: "stub-place-sunrise",
      flat: "Flat 1203",
      pincode: "122018",
      session_token: expect.any(String),
    }),
  ]);
});

test("asks for what an address cannot do without before it sends one", async ({ page }) => {
  let sent = 0;
  await openClient(page, `/clients/${CLIENT.id}/visits`, {
    [READ_RECORD]: json(NEW_RECORD),
    [SAVE_ADDRESS]: async (route) => {
      sent += 1;
      await fails(400, "invalid_request")(route);
    },
  });
  await page.getByRole("button", { name: givenAddress.open }).click();
  const form = page.getByRole("form", { name: givenAddress.title });
  await page.getByRole("dialog").getByRole("button", { name: givenAddress.save }).click();
  await expect(form.getByRole("alert")).toContainText(givenAddress.invalid);
  // The building search is the one building box, and it leads the form, so it takes the keyboard first.
  const building = form.getByRole("combobox", { name: givenAddress.building.label });
  await expect(building).toBeFocused();
  await expect(building).toHaveAttribute("aria-invalid", "true");
  await expect(form.getByLabel(givenAddress.flat)).toHaveAttribute("required", "");
  expect(sent).toBe(0);
  await page.getByRole("dialog").getByRole("button", { name: DISMISS.cancel }).click();
  await expect(page.getByRole("button", { name: givenAddress.open })).toBeFocused();
});

// Replace address opened empty, all eleven boxes to retype to fix one, and asked for the building twice.
test("opens a phone address on the one they have, the building asked once", async ({ page }) => {
  await openClient(page, `/clients/${CLIENT.id}/visits`);
  await page.getByRole("button", { name: givenAddress.change }).click();
  const form = page.getByRole("form", { name: givenAddress.title });
  await expect(form.getByRole("combobox", { name: givenAddress.building.label })).not.toHaveValue("");
  await expect(form.getByLabel(givenAddress.pincode)).toHaveValue("122018");
  await expect(form.getByLabel(givenAddress.line1, { exact: true })).toHaveCount(0);
});

// The stock the client's profile matches, beneath it (docs/decisions/0173-matching-a-client-to-stock.md).
test.describe("the client’s match to stock", () => {
  const section = (page: Page) => page.getByRole("region", { name: matchCopy.title });

  test("names the code made exactly to the profile and where its pieces are, their city first", async ({ page }) => {
    const stocked = {
      kind: "stocked" as const,
      missing: [],
      code: "hs_essential_8x10_1b_g20_d100",
      name: "Mane Man Essential · 10 × 8 in · #1B · 20% grey · 100% density",
      city: "Gurgaon",
      held: [
        { place_id: "imran", name: "Imran Qureshi", kind: "kit", city: "Gurgaon", pieces: 1, reserved: 0 },
        { place_id: "central", name: "National warehouse", kind: "warehouse", city: null, pieces: 4, reserved: 1 },
      ],
      in_transit: 2,
    } satisfies OpsReply<"/api/clients/{id}/stock-match">;
    await openClient(page, `/clients/${CLIENT.id}/pieces`, { [READ_STOCK_MATCH]: json(stocked) });
    const match = section(page);
    await expect(match).toContainText(matchCopy.matched(stocked.name));
    await expect(match).toContainText(matchCopy.held(1, "Imran Qureshi", "Gurgaon", 0));
    await expect(match).toContainText(matchCopy.held(4, "National warehouse", null, 1));
    await expect(match).toContainText(matchCopy.inTransit(2));
    expect(await axeViolations(page)).toEqual([]);
  });

  test("says what the profile lacks, or that theirs is a custom order", async ({ page }) => {
    const incomplete = {
      ...NO_STOCK_MATCH,
      kind: "incomplete" as const,
      missing: ["grey_percent" as const, "density_percent" as const],
    };
    await openClient(page, `/clients/${CLIENT.id}/pieces`, { [READ_STOCK_MATCH]: json(incomplete) });
    await expect(section(page)).toContainText(matchCopy.incomplete(["grey_percent", "density_percent"]));
  });
});

// A hair system made for the client, paid in full before it is ordered (docs/decisions/0174-custom-orders.md).
test.describe("the client’s custom orders", () => {
  test("raises one to their profile, its price in rupees, and shows its link while unpaid", async ({ page }) => {
    const raised = {
      ...NO_CUSTOM_ORDERS,
      orders: [
        {
          id: "co-1",
          number: 1,
          product: "essential",
          base_width_in: 7.5,
          base_length_in: 9,
          colour: "1B",
          grey_percent: 30,
          density_percent: 120,
          note: null,
          supplier_id: "sup-1",
          supplier_price: 15000,
          currency: "USD",
          amount: 4500000,
          promised_on: "2027-10-20",
          status: "awaiting_payment" as const,
          short_url: "https://rzp.io/i/abc",
          link_sent_at: "2027-09-22T05:12:00.000Z",
          paid_at: null,
          paid_by: null,
          po_number: null,
          po_id: null,
          piece_at: null,
          refund_reason: null,
          raised_at: "2027-09-22T05:12:00.000Z",
          may_cancel: true,
        },
      ],
    } satisfies OpsReply<"/api/clients/{id}/custom-orders">;
    const raising = changedBy(NO_CUSTOM_ORDERS, raised);
    await openClient(page, `/clients/${CLIENT.id}/pieces`, {
      [`GET ${RECORD_PATH}/custom-orders`]: raising.read,
      [`POST ${RECORD_PATH}/custom-orders`]: raising.write,
    });
    const section = page.getByRole("region", { name: customCopy.title });
    await section.getByRole("button", { name: customCopy.raise.open }).click();
    // Raising opens in a right drawer, as every adding in the console does.
    const drawer = page.getByRole("dialog", { name: customCopy.raise.title });
    await drawer.getByLabel(customCopy.raise.supplierPrice("USD")).fill("150");
    await drawer.getByLabel(customCopy.raise.amount).fill("45000");
    const sent = page.waitForRequest(
      (request) => request.method() === "POST" && request.url().endsWith("/custom-orders"),
    );
    await drawer.getByRole("button", { name: customCopy.raise.send }).click();
    expect((await sent).postDataJSON()).toEqual({
      supplier_id: "sup-1",
      supplier_price: 15000,
      amount: 4500000,
      promised_on: null,
      note: null,
    });
    const row = section.getByRole("row").filter({ hasText: "CU-0001" });
    await expect(row).toContainText("9 × 7.5 in · #1B · 30% grey · 120% density");
    await expect(row).toContainText(customCopy.statuses.awaiting_payment);
    await expect(row.getByRole("link", { name: customCopy.link })).toHaveAttribute("href", "https://rzp.io/i/abc");
    expect(await axeViolations(page)).toEqual([]);
  });
});
