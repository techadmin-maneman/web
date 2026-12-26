// Add pincodes by district (apps/ops/src/areas/OpenCity.tsx): Add pressed with no city chosen sends nothing, marks the
// city and goes to it.
import { expect, test } from "../support.ts";
import { expectMarkedChoices } from "./choice-marks.ts";
import { json } from "./fixtures.ts";
import { expectFingerLines } from "./finger-lines.ts";
import { open } from "./settings-fixtures.ts";
import * as areasCopy from "../../apps/ops/src/content/areas.ts";

const { directory } = areasCopy.areas;
const pin = (pincode: string, area: string) => ({
  pincode,
  district: "GHAZIABAD",
  area,
  offices: ["A SO"],
  latitude: null,
  longitude: null,
  held: null,
});

test("marks the city still to choose as Add is pressed, until one is chosen", async ({ page }) => {
  await open(page, "/settings/areas", {
    "GET /api/pincode-directory/states": json({ states: ["UTTAR PRADESH"] }),
    "GET /api/pincode-directory/districts": json({
      districts: [{ state: "UTTAR PRADESH", district: "GHAZIABAD", pincodes: 2, held: 0 }],
    }),
    "GET /api/pincode-directory/pincodes": json({
      pincodes: [pin("201010", "Indirapuram"), pin("201012", "Vaishali")],
    }),
  });
  const form = page.getByRole("group", { name: directory.title });
  await form.getByLabel(directory.state).selectOption("UTTAR PRADESH");
  await form.getByLabel(directory.district("Ghaziabad", 2, 0)).check();
  await form.getByRole("button", { name: directory.show }).click();
  // Shown, a district's free pincodes are all ticked.
  await expect(page.getByLabel(directory.tick("201010", "Indirapuram"))).toBeChecked();

  const addButton = page.getByRole("button", { name: directory.add(2) });
  const city = page.getByLabel(directory.city);
  await addButton.click();
  await expect(city).toBeFocused();
  await expect(city).toHaveAttribute("aria-invalid", "true");
  await city.selectOption("Gurgaon");
  await expect(city).not.toHaveAttribute("aria-invalid");
});

test("edges every district in red as Show is pressed with none ticked, until one is", async ({ page }) => {
  await open(page, "/settings/areas", {
    "GET /api/pincode-directory/states": json({ states: ["UTTAR PRADESH"] }),
    "GET /api/pincode-directory/districts": json({
      districts: ["GHAZIABAD", "MEERUT"].map((district) => ({
        state: "UTTAR PRADESH",
        district,
        pincodes: 2,
        held: 0,
      })),
    }),
  });
  const form = page.getByRole("group", { name: directory.title });
  await form.getByLabel(directory.state).selectOption("UTTAR PRADESH");
  const districts = form.getByRole("group", { name: directory.districts });
  await expectMarkedChoices(districts, 2, false);
  await form.getByRole("button", { name: directory.show }).click();
  await expect(districts.getByRole("checkbox").first()).toBeFocused();
  await expectMarkedChoices(districts, 2, true);
  await districts.getByLabel(directory.district("Meerut", 2, 0)).check();
  await expectMarkedChoices(districts, 2, false);
});

test.describe("under a finger", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  test("ticks a district by a press anywhere on its line, each line a finger's height", async ({ page }) => {
    const district = (name: string, pincodes: number) => ({
      state: "UTTAR PRADESH",
      district: name,
      pincodes,
      held: 0,
    });
    await open(page, "/settings/areas", {
      "GET /api/pincode-directory/states": json({ states: ["UTTAR PRADESH"] }),
      "GET /api/pincode-directory/districts": json({
        districts: [district("GHAZIABAD", 2), district("GAUTAM BUDDHA NAGAR", 41), district("MEERUT", 12)],
      }),
    });
    const form = page.getByRole("group", { name: directory.title });
    await form.getByLabel(directory.state).selectOption("UTTAR PRADESH");
    await expectFingerLines(form.getByRole("group", { name: directory.districts }));
  });
});
