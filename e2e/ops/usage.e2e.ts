// Operations · Usage (docs/decisions/0186-usage-and-shrinkage.md): the figures at the top, a flagged technician opened in
// place to their items, and a kit's losses. Every name and figure is made up.

import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { answer, json, type OpsReply } from "./fixtures.ts";
import { stockPlaces } from "../../apps/ops/src/content/stock-places.ts";
import { usage as copy } from "../../apps/ops/src/content/usage.ts";

const USAGE = {
  since: "2026-08-24",
  technicians: [
    {
      technician_id: "t-1",
      name: "Imran Qureshi",
      visits: 22,
      expected_value: 880_000,
      used_value: 1_144_000,
      over_percent: 30,
      flagged: true,
      items: [
        { consumable_code: "solvent", name: "Solvent", unit: "ml", expected: 1100, used: 1450, over_percent: 32 },
        { consumable_code: "tape", name: "Tape strips", unit: "strip", expected: 440, used: 432, over_percent: -2 },
      ],
    },
    {
      technician_id: "t-2",
      name: "Sunil Rawat",
      visits: 1,
      expected_value: 0,
      used_value: 0,
      over_percent: null,
      flagged: false,
      items: [],
    },
  ],
  places: [
    {
      place_id: "t-1",
      place: "Imran Qureshi",
      kind: "kit",
      left_value: 600_000,
      lost_value: 150_000,
      write_offs: 3,
      shrinkage_percent: 25,
      count_accuracy_percent: 80,
      flagged: true,
    },
    {
      place_id: "central",
      place: "Warehouse",
      kind: "warehouse",
      left_value: 1_400_000,
      lost_value: 10_000,
      write_offs: 0,
      shrinkage_percent: 0.7,
      count_accuracy_percent: null,
      flagged: false,
    },
  ],
} satisfies OpsReply<"/api/stock/usage">;

const { figures } = copy;

test("says at the top how far use ran over, what was lost and who is flagged", async ({ page }) => {
  await answer(page, { "GET /api/stock/usage": json(USAGE) });
  await page.goto("/usage");
  const main = page.getByRole("main");
  await expect(main).toContainText(figures.over);
  await expect(main).toContainText(figures.overOn(copy.over(30), "Rs. 8,800"));
  await expect(main).toContainText(figures.shrinkage(copy.percent(8)));
  await expect(main).toContainText(figures.flagged(1, 1));
});

test("opens a flagged technician in place to their items, each in its unit", async ({ page }) => {
  await answer(page, { "GET /api/stock/usage": json(USAGE) });
  await page.goto("/usage");
  const technicians = page.getByRole("region", { name: copy.technicians });
  const row = technicians.getByRole("row").filter({ hasText: "Imran Qureshi" });
  await expect(row).toContainText(copy.overValue(264_000));
  await expect(row).toContainText(copy.flagged);
  const opener = technicians.getByRole("button", { name: "Imran Qureshi" });
  await opener.click();
  await expect(opener).toHaveAttribute("aria-expanded", "true");
  const solvent = technicians.getByRole("row").filter({ hasText: "Solvent" });
  await expect(solvent).toContainText(copy.amount(1450, "ml"));
  await expect(solvent).toContainText(copy.overAmount(350, "ml"));
  await expect(technicians.getByRole("row").filter({ hasText: "Tape strips" })).toContainText(
    copy.overAmount(-8, "strip"),
  );
  // With no item expected or used there is nothing to open.
  await expect(technicians.getByRole("row").filter({ hasText: "Sunil Rawat" })).toBeVisible();
  await expect(technicians.getByRole("button", { name: "Sunil Rawat" })).toHaveCount(0);
  await expect(technicians.locator("tfoot")).toContainText(copy.over(30));
  expect(await axeViolations(page)).toEqual([]);
  await opener.click();
  await expect(solvent).toHaveCount(0);
});

test("says what kind of place lost stock, and marks the write-offs that flag a kit", async ({ page }) => {
  await answer(page, { "GET /api/stock/usage": json(USAGE) });
  await page.goto("/usage");
  const places = page.getByRole("region", { name: copy.places });
  const kit = places.getByRole("row").filter({ hasText: stockPlaces.kinds.kit });
  await expect(kit).toContainText(copy.percent(25));
  const colourOf = (count: string) =>
    places
      .locator("tbody")
      .getByText(count, { exact: true })
      .evaluate((figure) => getComputedStyle(figure).color);
  expect(await colourOf("3")).not.toBe(await colourOf(copy.percent(25)));
  await expect(places.getByRole("row").filter({ hasText: "Rs. 100" })).toContainText(stockPlaces.kinds.warehouse);
  await expect(places.locator("tfoot")).toContainText(copy.percent(8));
});

test("opens a technician in place on a phone, and adds up what its rows leave out", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await answer(page, { "GET /api/stock/usage": json(USAGE) });
  await page.goto("/usage");
  const technicians = page.getByRole("region", { name: copy.technicians });
  await technicians.getByRole("button", { name: "Imran Qureshi" }).click();
  await expect(technicians.getByRole("list", { name: copy.items("Imran Qureshi") })).toContainText(
    copy.phone.usedOf(copy.amount(1450, "ml"), copy.amount(1100, "ml")),
  );
  await expect(technicians.locator("tfoot")).toContainText("Rs. 11,440");
  const places = page.getByRole("region", { name: copy.places });
  await expect(places).toContainText(copy.phone.writeOffs(3));
  await expect(places.locator("tfoot")).toContainText("Rs. 1,600");
  expect(await axeViolations(page)).toEqual([]);
});

test("keeps every figure inside its column from a small tablet up", async ({ page }) => {
  await answer(page, { "GET /api/stock/usage": json(USAGE) });
  await page.goto("/usage");
  const technicians = page.getByRole("region", { name: copy.technicians });
  await technicians.getByRole("button", { name: "Imran Qureshi" }).click();
  for (const width of [620, 768, 900, 1024, 1280, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const spilt = await technicians
      .locator("table")
      .evaluate((table) =>
        [...table.querySelectorAll<HTMLElement>("th, td")]
          .filter((cell) => cell.offsetWidth > 0 && cell.scrollWidth > cell.clientWidth)
          .map((cell) => cell.textContent),
      );
    expect(spilt, `at ${String(width)} px`).toEqual([]);
  }
});
