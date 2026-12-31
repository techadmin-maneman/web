import { expectBoxRooms } from "../box-rooms.ts";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { signIn } from "./signed-in.ts";
import { loggedIn } from "./profile-fixtures.ts";
import * as appCopy from "../../apps/app/src/content.ts";
import { EDITING, SAID } from "../../packages/ui/words.ts";

test("opens from Home’s button, with the client’s name and a way back", async ({ page }) => {
  await loggedIn(page);
  await expect(page.getByRole("heading", { level: 1, name: "Rohit Malhotra" })).toBeVisible();
  await page.getByRole("link", { name: appCopy.profile.back }).click();
  await expect(page.getByRole("heading", { name: appCopy.home.consultation.label })).toBeVisible();
});

test("keeps the tabs at the foot of the screen, and scrolls only the page, however long it is", async ({ page }) => {
  // Home on a short screen, so the page is longer than it: the profile's pages have no tabs.
  await page.setViewportSize({ width: 390, height: 480 });
  await signIn(page);
  const tabs = await page.getByRole("navigation").boundingBox();
  expect((tabs?.y ?? 0) + (tabs?.height ?? 0)).toBe(480);
  const heights = await page.evaluate(() => ({
    document: document.documentElement.scrollHeight,
    page: document.querySelector("main")?.scrollHeight ?? 0,
  }));
  expect(heights.document).toBe(480);
  expect(heights.page).toBeGreaterThan(480);
});

test("shows the loading shape while the profile comes", async ({ page }) => {
  await signIn(page);
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/profile", async (route) => {
    await held;
    await route.continue();
  });
  await page.getByRole("link", { name: appCopy.titles.profile }).click();
  await page.getByRole("link", { name: appCopy.profileMenu.address }).click();
  await expect(page.getByRole("status").filter({ hasText: appCopy.states.loading })).toBeAttached();
  release();
  await expect(page.getByRole("dialog", { name: appCopy.profile.where })).toBeVisible();
});

test("takes an address and its access notes, and shows them", async ({ page }) => {
  await loggedIn(page, "address");
  // With none yet, the sheet opens as the page does; left, the page says so and has the way back to it.
  const sheet = page.getByRole("dialog", { name: appCopy.profile.where });
  await sheet.getByRole("button", { name: EDITING.cancel }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByText(appCopy.profile.noAddress)).toBeVisible();
  await expect(page.getByRole("textbox")).toHaveCount(0);
  await page.getByRole("button", { name: appCopy.profile.addAddress }).click();
  await page.getByLabel(appCopy.profile.form.flat).fill("House 4417");
  await page.getByLabel(appCopy.profile.form.line1).fill("Tower C");
  await page.getByLabel(appCopy.profile.form.locality).fill("Sector 65");
  await page.getByLabel(appCopy.profile.form.city).fill("Gurgaon");
  await page.getByLabel(appCopy.profile.form.pincode).fill("122018");
  await page.getByLabel(appCopy.profile.form.accessNotes).fill("Gate code 4417 · park in visitor bay B");
  // The profile read after the save is held: the page draws what was saved without it, and never that there is none.
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/profile", async (route) => {
    await held;
    await route.continue();
  });
  await page.getByRole("button", { name: appCopy.profile.form.save }).click();

  await expect(sheet).toHaveCount(0);
  await expect(page.getByText("House 4417, Tower C, Sector 65, Gurgaon 122018")).toBeVisible();
  await expect(page.getByText(appCopy.profile.noAddress)).toHaveCount(0);
  release();
  await expect(page.getByText("Gate code 4417 · park in visitor bay B")).toBeVisible();
  await expect(page.getByRole("button", { name: appCopy.profile.editAddress })).toBeVisible();

  // Home's consultation card now shows the address: back to the profile, then back to Home.
  await page.getByRole("link", { name: appCopy.profile.back }).click();
  await page.getByRole("link", { name: appCopy.profile.back }).click();
  await expect(page.getByText("Sector 65, Gurgaon 122018")).toBeVisible();
});

// The building search (ADR 0054). The local API runs the stub provider, whose
// suggestions are synthetic Gurugram societies.
test("finds a building, keeps the flat separately, and shows the address as written", async ({ page }) => {
  await loggedIn(page, "address");

  const search = page.getByRole("combobox", { name: appCopy.profile.form.building.label });
  await search.fill("Sunrise");
  const options = page.getByRole("option");
  await expect(options).toHaveCount(1);
  await expect(options.first()).toContainText("Sunrise Greens");
  // Google's condition for showing their suggestions without a Google map.
  await expect(page.getByText(appCopy.profile.form.building.attribution)).toBeVisible();
  await options.first().click();
  await expect(search).toHaveValue("Sunrise Greens");

  await page.getByLabel(appCopy.profile.form.flat).fill("Flat 1203");
  await page.getByLabel(appCopy.profile.form.floor).fill("12");
  await page.getByLabel(appCopy.profile.form.tower).fill("Tower C");
  await page.getByLabel(appCopy.profile.form.landmark).fill("Opposite the sector market");
  // The chosen building is line one, so the free-text building field is gone.
  await expect(page.getByLabel(appCopy.profile.form.line1)).toBeHidden();
  await page.getByLabel(appCopy.profile.form.locality).fill("Sector 65");
  await page.getByLabel(appCopy.profile.form.city).fill("Gurgaon");
  await page.getByLabel(appCopy.profile.form.pincode).fill("122018");
  await page.getByRole("button", { name: appCopy.profile.form.save }).click();

  await expect(page.getByText("Flat 1203, 12, Tower C, Sunrise Greens, Sector 65, Gurgaon 122018")).toBeVisible();
  // As the client typed it, under its own label, never "Near Opposite the sector market".
  await expect(page.getByText(appCopy.profile.landmark, { exact: true })).toBeVisible();
  await expect(page.getByText("Opposite the sector market", { exact: true })).toBeVisible();
  await expect(page.getByText(/Near Opposite/)).toHaveCount(0);
});

test("the suggestion list works by keyboard alone", async ({ page }) => {
  await loggedIn(page, "address");

  const search = page.getByRole("combobox", { name: appCopy.profile.form.building.label });
  await search.fill("Sec");
  await expect(page.getByRole("option")).toHaveCount(3);
  await expect(search).toHaveAttribute("aria-expanded", "true");

  await search.press("ArrowDown");
  await expect(page.getByRole("option").first()).toHaveAttribute("aria-selected", "true");
  await search.press("ArrowDown");
  await expect(page.getByRole("option").nth(1)).toHaveAttribute("aria-selected", "true");
  await search.press("Enter");
  await expect(search).toHaveValue("Mayfield Towers");
  await expect(page.getByRole("option")).toHaveCount(0);

  // Escape closes the list without choosing.
  await search.fill("Sec");
  await expect(page.getByRole("option")).toHaveCount(3);
  await search.press("Escape");
  await expect(page.getByRole("option")).toHaveCount(0);
  await expect(search).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByRole("dialog", { name: appCopy.profile.where })).toBeVisible();
});

test("an address can still be typed when the search gives nothing", async ({ page }) => {
  await loggedIn(page, "address");

  // The stub answers this query with a 503, as a spent quota or an outage would.
  const search = page.getByRole("combobox", { name: appCopy.profile.form.building.label });
  await expect(search).not.toHaveAttribute("aria-describedby");
  await search.fill("mm-stub:down");
  await expect(page.getByText(appCopy.profile.form.building.unavailable)).toBeVisible();
  await expect(search).toHaveAccessibleDescription(appCopy.profile.form.building.unavailable);
  await expect(page.getByRole("option")).toHaveCount(0);

  // Whatever is in the box stands as words: no suggestion was chosen, so no pin.
  await search.fill("Sunrise Greens");
  await page.getByLabel(appCopy.profile.form.flat).fill("House 4417");
  await page.getByLabel(appCopy.profile.form.locality).fill("Sector 65");
  await page.getByLabel(appCopy.profile.form.city).fill("Gurgaon");
  await page.getByLabel(appCopy.profile.form.pincode).fill("122018");
  await page.getByRole("button", { name: appCopy.profile.form.save }).click();

  await expect(page.getByText("House 4417, Sunrise Greens, Sector 65, Gurgaon 122018")).toBeVisible();
});

test("refuses an address without a six-digit pincode", async ({ page }) => {
  await loggedIn(page, "address");
  await page.getByLabel(appCopy.profile.form.flat).fill("House 1");
  await page.getByLabel(appCopy.profile.form.line1).fill("Palm Grove Society");
  await page.getByLabel(appCopy.profile.form.locality).fill("Sector 65");
  await page.getByLabel(appCopy.profile.form.city).fill("Gurgaon");
  await page.getByLabel(appCopy.profile.form.pincode).fill("1220");
  await page.getByRole("button", { name: appCopy.profile.form.save }).click();
  await expect(page.getByRole("alert")).toHaveText(appCopy.profile.form.invalid);
  // The field that is wrong is marked, named by the error, and given the focus.
  const pincode = page.getByLabel(appCopy.profile.form.pincode);
  await expect(pincode).toHaveAttribute("aria-invalid", "true");
  await expect(pincode).toHaveAccessibleDescription(appCopy.profile.form.invalid);
  await expect(pincode).toBeFocused();
  // Red while it is typed in too, or the box that is wrong is the one box that does not look it.
  const edge = await pincode.evaluate((box) => [
    getComputedStyle(box).outlineColor,
    getComputedStyle(box).borderTopColor,
  ]);
  expect(edge[0]).toBe(edge[1]);
  await expectBoxRooms(page, 9);
  await expect(page.getByLabel(appCopy.profile.form.city)).not.toHaveAttribute("aria-invalid", "true");
  await expect(page.getByLabel(appCopy.profile.form.city)).toHaveAttribute("required", "");
});

// FSM's work order must name the door (docs/open-points.md, item 45).
test("refuses an address without the flat or house number, and says so on the flat", async ({ page }) => {
  await loggedIn(page, "address");
  await page.getByLabel(appCopy.profile.form.line1).fill("Palm Grove Society");
  await page.getByLabel(appCopy.profile.form.locality).fill("Sector 65");
  await page.getByLabel(appCopy.profile.form.city).fill("Gurgaon");
  await page.getByLabel(appCopy.profile.form.pincode).fill("122018");
  await page.getByRole("button", { name: appCopy.profile.form.save }).click();
  await expect(page.getByRole("alert")).toHaveText(appCopy.profile.form.invalid);
  const flat = page.getByLabel(appCopy.profile.form.flat);
  await expect(flat).toHaveAttribute("aria-invalid", "true");
  await expect(flat).toHaveAttribute("required", "");
  await expect(flat).toBeFocused();
});

// Saved, the form closes on its own heading, so the client lands where they were rather than mid-page.
// An address the client gave ops on the phone, which ops saved for them (docs/decisions/0092-task-owners.md).
test("says an address was given to us on the phone, so the client can check it", async ({ page }) => {
  await signIn(page);
  // Only the browser resolves app.localhost, so the profile is answered whole rather than fetched and changed.
  await page.route("**/api/profile", async (route) => {
    await route.fulfill({
      json: {
        name: "Rohit Malhotra",
        mobile: "+91 98xxx x4417",
        consents: [],
        number_change: null,
        number_change_decided: null,
        deletion: null,
        deletion_rejected: null,
        grievances: [],
        address: {
          line1: "Sunrise Greens",
          line2: null,
          locality: "Sector 65",
          city: "Gurgaon",
          pincode: "122018",
          access_notes: null,
          building: "Sunrise Greens",
          flat: "Flat 1203",
          floor: null,
          tower: null,
          landmark: null,
          place_id: null,
        },
        care_person: null,
        care_hours: { opens: 9, closes: 21, opens_minute: 540, closes_minute: 1260, first_reply: 60 },
        address_given_to_ops: "2026-09-21T06:30:00.000Z",
        address_pinned: true,
      },
    });
  });
  await page.getByRole("link", { name: appCopy.titles.profile }).click();
  await page.getByRole("link", { name: appCopy.profileMenu.address }).click();
  await expect(page.getByText("Flat 1203, Sunrise Greens, Sector 65, Gurgaon 122018")).toBeVisible();
  await expect(page.getByText(appCopy.profile.givenToOps("21 Sep 2026"))).toBeVisible();
  await expect(page.getByRole("button", { name: appCopy.profile.editAddress })).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);
});

// A typed address Google could not place has no pin: the technician's arrival is not checked against it.
test("asks for the building when the address is not on the map", async ({ page }) => {
  await signIn(page);
  await page.route("**/api/profile", async (route) => {
    await route.fulfill({
      json: {
        name: "Rohit Malhotra",
        mobile: "+91 98xxx x4417",
        consents: [],
        number_change: null,
        number_change_decided: null,
        deletion: null,
        deletion_rejected: null,
        grievances: [],
        address: {
          line1: "House 22, Block D",
          line2: null,
          locality: "Sector 15",
          city: "Gurgaon",
          pincode: "122001",
          access_notes: null,
          building: null,
          flat: "22",
          floor: null,
          tower: null,
          landmark: null,
          place_id: null,
        },
        care_person: null,
        care_hours: { opens: 9, closes: 21, opens_minute: 540, closes_minute: 1260, first_reply: 60 },
        address_given_to_ops: null,
        address_pinned: false,
      },
    });
  });
  await page.getByRole("link", { name: appCopy.titles.profile }).click();
  await page.getByRole("link", { name: appCopy.profileMenu.address }).click();
  await expect(page.getByText(appCopy.profile.unpinned)).toBeVisible();
  await page.getByRole("button", { name: appCopy.profile.findBuilding }).click();
  await expect(page.getByRole("combobox", { name: appCopy.profile.form.building.label })).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);
});

test("lands on where we come once the address is saved", async ({ page }) => {
  await loggedIn(page, "address");
  await page.getByLabel(appCopy.profile.form.flat).fill("House 4417");
  await page.getByLabel(appCopy.profile.form.line1).fill("Palm Grove Society");
  await page.getByLabel(appCopy.profile.form.locality).fill("Sector 65");
  await page.getByLabel(appCopy.profile.form.city).fill("Gurgaon");
  await page.getByLabel(appCopy.profile.form.pincode).fill("122018");
  await page.getByRole("button", { name: appCopy.profile.form.save }).click();
  // Its sheet, of the same name, gone first.
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const heading = page.getByRole("heading", { name: appCopy.profile.where });
  await expect(heading).toBeFocused();
  await expect(heading).toBeInViewport();
});

test("an address changed is shown at once, and put back by Undo", async ({ page }) => {
  await loggedIn(page, "address");
  const sheet = page.getByRole("dialog", { name: appCopy.profile.where });
  await sheet.getByLabel(appCopy.profile.form.flat).fill("House 4417");
  await sheet.getByLabel(appCopy.profile.form.line1).fill("Palm Grove Society");
  await sheet.getByLabel(appCopy.profile.form.locality).fill("Sector 65");
  await sheet.getByLabel(appCopy.profile.form.city).fill("Gurgaon");
  await sheet.getByLabel(appCopy.profile.form.pincode).fill("122018");
  await sheet.getByRole("button", { name: appCopy.profile.form.save }).click();
  await expect(page.getByText("House 4417, Palm Grove Society, Sector 65, Gurgaon 122018")).toBeVisible();
  // A first address has nothing to go back to.
  await expect(page.getByRole("button", { name: SAID.undo })).toHaveCount(0);

  const edit = page.getByRole("button", { name: appCopy.profile.editAddress });
  await edit.click();
  await sheet.getByLabel(appCopy.profile.form.flat).fill("House 9");
  await sheet.getByRole("button", { name: appCopy.profile.form.save }).click();
  await expect(page.getByText("House 9, Palm Grove Society, Sector 65, Gurgaon 122018")).toBeVisible();
  await expect(edit).toBeFocused();
  await page.getByRole("button", { name: SAID.undo }).click();
  await expect(page.getByText("House 4417, Palm Grove Society, Sector 65, Gurgaon 122018")).toBeVisible();
});
