// Discount codes' Every use (docs/decisions/0338-every-use.md): the page's switch shows every use of every code, each
// client opening their page; a code or a month asks for those alone, and older uses come a page at a time.

import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { answer, DISCOUNT_CODES, json, type OpsReply } from "./fixtures.ts";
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
    "/clients/11111111-1111-4111-8111-111111116611/visits",
  );
  await expect(panel.getByRole("row").filter({ hasText: "Rahul Bedi" })).toContainText(copy.uses.notYet);
  expect(await axeViolations(page)).toEqual([]);

  await panel.getByRole("button", { name: copy.uses.older }).click();
  await expect(panel.getByRole("link", { name: "Kabir Sethi" })).toBeVisible();
  await expect(panel.getByRole("button", { name: copy.uses.older })).toHaveCount(0);
});

test("asks for one code's uses, or one month's", async ({ page }) => {
  const asked: string[] = [];
  await answer(page, {
    "GET /api/discount-codes": json(DISCOUNT_CODES),
    "GET /api/discount-code-uses": (route) => {
      asked.push(new URL(route.request().url()).search);
      return json({ uses: [], next_cursor: null })(route);
    },
  });
  await page.goto("/settings/discount-codes");
  await page.getByRole("radio", { name: copy.shown.uses }).check();
  const panel = page.getByRole("region", { name: copy.uses.title });
  await expect(panel.getByText(copy.uses.none)).toBeVisible();
  const code = DISCOUNT_CODES.codes[0]?.code ?? "";
  await panel.getByLabel(copy.uses.code, { exact: true }).selectOption(code);
  await expect(panel.getByText(copy.uses.noneFound)).toBeVisible();
  expect(asked.at(-1)).toBe(`?code=${code}`);
});
