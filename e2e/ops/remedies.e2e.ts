// The free visits given from a client's chat (docs/decisions/0143-remedies.md), on a laptop: no wider than the page, how
// many and the day beneath their neighbours where they have no column.

import { expect, test } from "../support.ts";
import { answer, fails, json, type OpsReply } from "./fixtures.ts";
import { expectTableFits } from "./table-fits.ts";
import { yesTo } from "./question.ts";
import { care } from "../../apps/ops/src/content/care.ts";
import { decidesVisits } from "../../apps/ops/src/content/common.ts";

const copy = care.remedy;

const WAITING = {
  id: "a4000000-0000-4000-8000-000000000001",
  person: { id: "11000000-0000-4000-8000-000000000001", name: "Venkataraman Subramaniam" },
  visits: 3,
  reason: "technician_late",
  note: "The technician came an hour late, and the front edge lifted the same evening.",
  given_by: "asha@maneman.test",
  given_at: "2027-09-20T06:00:00.000Z",
  state: "awaiting",
} as const;

const REMEDIES = {
  remedies: [WAITING, { ...WAITING, id: "a4000000-0000-4000-8000-000000000002", note: null, state: "given" }],
  more: false,
} satisfies OpsReply<"/api/remedies">;

test("keeps the remedies to the page on a narrow laptop, how many and the day beneath their neighbours", async ({
  page,
}) => {
  await answer(page, { "GET /api/remedies": json(REMEDIES) });
  await page.goto("/settings/remedies");
  const table = page.getByRole("main").getByRole("table");
  await expectTableFits(page, table, { to: 700 });
  const given = table.locator("tbody").getByRole("row").filter({ hasText: copy.states.given });
  await expect(given).toContainText(`${copy.columns[1]}: 3`, { useInnerText: true });
  await expect(given.getByText("Mon 20 Sep").filter({ visible: true })).toHaveCount(1);
});

test("keeps a client's name on one line, a long note beside it", async ({ page }) => {
  await answer(page, { "GET /api/remedies": json(REMEDIES) });
  await page.goto("/settings/remedies");
  const name = page.getByRole("main").getByRole("rowheader").getByText(WAITING.person.name).first();
  for (const width of [1440, 1024]) {
    await page.setViewportSize({ width, height: 900 });
    const lines = await name.evaluate((words) => new Set([...words.getClientRects()].map((line) => line.top)).size);
    expect(lines, `lines at ${String(width)}`).toBe(1);
  }
});

// A lead who wrote to us and gave no name is called by their number (docs/decisions/0396-whoever-writes-is-a-lead.md).
test("names one who has given no name by their number, and finds it however it is typed", async ({ page }) => {
  const nameless = {
    ...WAITING,
    id: "a4000000-0000-4000-8000-000000000003",
    person: { id: "11000000-0000-4000-8000-000000000003", name: "", mobile: "+919810007723" },
  };
  await answer(page, {
    "GET /api/remedies": json({ ...REMEDIES, remedies: [...REMEDIES.remedies, nameless] }),
  });
  await page.goto("/settings/remedies");
  const rows = page.getByRole("main").getByRole("table").locator("tbody").getByRole("row");
  await expect(rows).toHaveCount(3);
  for (const typed of ["98100 07723", "9810007723", "+919810007723"]) {
    await page.getByRole("searchbox", { name: copy.find }).fill(typed);
    await expect(rows).toHaveCount(1);
    await expect(rows.getByRole("rowheader")).toContainText("+91 98100 07723", { useInnerText: true });
  }
  await expect(rows.getByRole("button", { name: copy.approveLabel("+91 98100 07723") })).toBeVisible();
});

test("says why one could not be approved in its question, asked from far down the list", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const many = Array.from({ length: 20 }, (_, at) => ({
    ...WAITING,
    id: `a4000000-0000-4000-8000-0000000001${String(at).padStart(2, "0")}`,
  }));
  await answer(page, {
    "GET /api/remedies": json({ ...REMEDIES, remedies: many }),
    "POST /api/remedies/{id}/approve": fails(503, "unavailable"),
  });
  await page.goto("/settings/remedies");
  await page
    .getByRole("button", { name: copy.approveLabel(WAITING.person.name) })
    .last()
    .click();
  const yes = decidesVisits(true, WAITING.visits);
  await yesTo(page, { title: `${yes}?`, yes }).click();
  await expect(page.getByRole("alert")).toBeInViewport({ ratio: 1 });
});
