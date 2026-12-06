// Add pincodes by district (apps/ops/src/areas/OpenCity.tsx): Add stays greyed until a city is chosen, and says why
// beneath it, which a screen reader hears as Add's description.
import { expect, test } from "../support.ts";
import { json } from "./fixtures.ts";
import { expectFingerLines } from "./finger-lines.ts";
import { open } from "./settings-fixtures.ts";
import * as opsCopy from "../../apps/ops/src/content.ts";

const { directory } = opsCopy.areas;
const pin = (pincode: string, area: string) => ({
  pincode,
  district: "GHAZIABAD",
  area,
  offices: ["A SO"],
  latitude: null,
  longitude: null,
  held: null,
});

// Add stayed greyed with nothing to say why.
test("says a city is still to choose beneath a greyed Add, until one is chosen", async ({ page }) => {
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
  await expect(addButton).toBeDisabled();
  await expect(addButton).toHaveAccessibleDescription(directory.cityFirst);
  await page.getByLabel(directory.city).selectOption("Gurgaon");
  await expect(addButton).toBeEnabled();
  await expect(page.getByText(directory.cityFirst)).toHaveCount(0);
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
