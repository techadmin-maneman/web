// A technician's record in Frappe HR, opened from their page (ADR 0339): one linked to an employee has Open in Frappe
// HR beside Call, in a new tab, at the address the roster gives; one not linked has none.

import { expect, test } from "../support.ts";
import { json } from "./answer.ts";
import { TECHNICIANS } from "./fixtures/technicians.ts";
import { open, pageOf, READ_ROSTER } from "./technicians-fixtures.ts";
import * as opsCopy from "../../apps/ops/src/content.ts";

const RECORD = "https://hr.example.frappe.cloud/app/employee/HR-EMP-00002";
const [linked, unlinked] = TECHNICIANS.technicians;
const roster = {
  ...TECHNICIANS,
  technicians: TECHNICIANS.technicians.map((each, at) => (at === 0 ? { ...each, frappe_url: RECORD } : each)),
};

test("opens a linked technician's record in Frappe HR in a new tab, and offers none for one not linked", async ({
  page,
}) => {
  if (linked === undefined || unlinked === undefined) throw new Error("the roster fixture holds two technicians");
  await open(page, { [READ_ROSTER]: json(roster) });
  await pageOf(page, linked.name);
  const frappe = page.getByRole("link", { name: opsCopy.technicians.head.frappe });
  await expect(frappe).toHaveAttribute("href", RECORD);
  await expect(frappe).toHaveAttribute("target", "_blank");
  const shots = process.env.LEAVE_SHOTS_DIR;
  for (const width of [360, 390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    if (shots !== undefined) await page.screenshot({ path: `${shots}/ops-technician-frappe-${String(width)}.png` });
  }
  await page.goto("/technicians");
  await pageOf(page, unlinked.name);
  await expect(page.getByRole("link", { name: opsCopy.technicians.head.frappe })).toHaveCount(0);
});
