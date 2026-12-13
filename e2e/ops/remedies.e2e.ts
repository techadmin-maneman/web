// The free visits given from a client's chat (docs/decisions/0143-remedies.md), on a laptop: no wider than the page, how
// many and the day beneath their neighbours where they have no column.

import { expect, test } from "../support.ts";
import { answer, json, type OpsReply } from "./fixtures.ts";
import { expectTableFits } from "./table-fits.ts";
import { care } from "../../apps/ops/src/content/care.ts";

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
