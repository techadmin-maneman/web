// Discount codes' Every use (docs/decisions/0338-every-use.md): the page's switch shows every use of every code, each
// client opening their page; a code or some days ask for those alone, older uses come a page at a time and keep what was
// asked, and a failed read leaves the filters as they were.

import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { answer, DISCOUNT_CODES, fails, json, type OpsReply } from "./fixtures.ts";
import { between } from "./period.ts";
import { expectRowsAlike, expectTableFits } from "./table-fits.ts";
import { tables } from "../../packages/ui/words.ts";
import { states } from "../../apps/ops/src/content.ts";
import { settings as settingsCopy } from "../../apps/ops/src/content/settings.ts";

const copy = settingsCopy.discountCodes;

const USES: OpsReply<"/api/discount-code-uses"> = {
  uses: [
    {
      id: "use-1",
      at: "2026-11-20T05:00:00.000Z",
      code: "FIRSTFIT300",
      person_id: "11111111-1111-4111-8111-111111116611",
      client: "Vihaan Sood",
      visit: "first_fit",
      amount_off: 30000,
      given_by: "client",
      given_by_id: "11111111-1111-4111-8111-111111116611",
    },
    {
      id: "use-2",
      at: "2026-11-19T05:00:00.000Z",
      code: "FIRSTFIT300",
      person_id: "22222222-2222-4222-8222-222222226611",
      client: "Rahul Bedi",
      visit: null,
      amount_off: null,
      given_by: "ops",
      given_by_id: "priya.nair@maneman.in",
    },
  ],
  next_cursor: "2026-11-19T05:00:00.000Z|use-2",
};

test("shows every use of every code, each client opening their page, older ones a page at a time", async ({ page }) => {
  const older = { uses: [{ ...USES.uses[0], id: "use-0", client: "Kabir Sethi" }], next_cursor: null };
  await answer(page, {
    "GET /api/discount-codes": json(DISCOUNT_CODES),
    "GET /api/discount-code-uses": (route) => {
      const asked = new URL(route.request().url()).searchParams;
      return json(asked.has("cursor") ? older : USES)(route);
    },
  });
  await page.goto("/settings/discount-codes");
  await page.getByRole("radio", { name: copy.shown.uses }).check();
  const panel = page.getByRole("region", { name: copy.uses.title });
  await expect(panel.getByRole("link", { name: "Vihaan Sood" })).toHaveAttribute(
    "href",
    "/clients/11111111-1111-4111-8111-111111116611/timeline",
  );
  await expect(panel.getByRole("row").filter({ hasText: "Rahul Bedi" })).toContainText(copy.uses.notBooked);
  expect(await axeViolations(page)).toEqual([]);

  // A button at a panel's foot keeps its own four corners, not the panel's lower two.
  const corners = await panel.getByRole("button", { name: copy.uses.older }).evaluate((button) => {
    const { borderTopLeftRadius, borderBottomLeftRadius, borderBottomRightRadius } = getComputedStyle(button);
    return [borderTopLeftRadius, borderBottomLeftRadius, borderBottomRightRadius];
  });
  expect(new Set(corners).size).toBe(1);

  await panel.getByRole("button", { name: copy.uses.older }).click();
  await expect(panel.getByRole("link", { name: "Kabir Sethi" })).toBeVisible();
  await expect(panel.getByRole("button", { name: copy.uses.older })).toHaveCount(0);
});

test("keeps the uses to the page at a laptop's widths, whoever applied the code", async ({ page }) => {
  const [first, second] = USES.uses;
  const long = {
    ...second,
    id: "use-3",
    client: "Venkata Subramaniam Iyer",
    given_by_id: "operations.manager@maneman.in",
  };
  await answer(page, {
    "GET /api/discount-codes": json(DISCOUNT_CODES),
    "GET /api/discount-code-uses": json({ uses: [first, second, long], next_cursor: null }),
  });
  await page.goto("/settings/discount-codes");
  await page.getByRole("radio", { name: copy.shown.uses }).check();
  const table = page.getByRole("region", { name: copy.uses.title }).getByRole("table");
  await expectRowsAlike(page, table);
  await expectTableFits(page, table, { to: 700 });
});

test("asks for one code's uses, or some days', and keeps asking for them page to page", async ({ page }) => {
  const asked: URLSearchParams[] = [];
  await answer(page, {
    "GET /api/discount-codes": json(DISCOUNT_CODES),
    "GET /api/discount-code-uses": (route) => {
      const query = new URL(route.request().url()).searchParams;
      asked.push(query);
      if (query.has("cursor")) return json({ uses: [], next_cursor: null })(route);
      return json(query.has("code") ? USES : { uses: [], next_cursor: null })(route);
    },
  });
  await page.goto("/settings/discount-codes");
  await page.getByRole("radio", { name: copy.shown.uses }).check();
  const panel = page.getByRole("region", { name: copy.uses.title });
  await expect(panel.getByText(copy.uses.none)).toBeVisible();
  const filters = page.getByRole("search", { name: copy.uses.narrow });
  const code = DISCOUNT_CODES.codes[0]?.code ?? "";
  await filters.getByLabel(copy.uses.code, { exact: true }).selectOption(code);
  await expect(panel.getByRole("link", { name: "Vihaan Sood" })).toBeVisible();
  expect(asked.at(-1)?.toString()).toBe(`code=${code}`);

  await panel.getByRole("button", { name: copy.uses.older }).click();
  await expect(panel.getByRole("button", { name: copy.uses.older })).toHaveCount(0);
  expect(Object.fromEntries(asked.at(-1) ?? [])).toEqual({ code, cursor: USES.next_cursor });

  await between(filters, { from: "2026-11-01", to: "2026-11-30" });
  await expect
    .poll(() => Object.fromEntries(asked.at(-1) ?? []))
    .toEqual({ code, from: "2026-11-01", to: "2026-11-30" });

  // Clear goes with what it took off, and the keyboard is left on the row's first box.
  await filters.getByRole("button", { name: tables.clear, exact: true }).press("Enter");
  await expect(filters.getByRole("searchbox")).toBeFocused();
  await expect.poll(() => Object.fromEntries(asked.at(-1) ?? [])).toEqual({});
});

test("keeps what was asked when the uses do not come", async ({ page }) => {
  await answer(page, {
    "GET /api/discount-codes": json(DISCOUNT_CODES),
    "GET /api/discount-code-uses": fails(503, "unavailable"),
  });
  await page.goto("/settings/discount-codes");
  await page.getByRole("radio", { name: copy.shown.uses }).check();
  const filters = page.getByRole("search", { name: copy.uses.narrow });
  await filters.getByRole("searchbox", { name: copy.uses.find }).fill("vihaan");
  await expect(page.getByRole("alert")).toContainText(states.failed);
  await expect(filters.getByRole("searchbox", { name: copy.uses.find })).toHaveValue("vihaan");
});
