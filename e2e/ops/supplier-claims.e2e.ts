// Operations · Purchasing, its claims (docs/decisions/0169-supplier-claims.md): claims on suppliers listed with their
// reason and value, a drafted one marked sent and a sent one settled as a credit; and returned pieces claimed while in
// warranty, or written off with why.

import type { Page } from "@playwright/test";
import { expect, test, TINY_JPEG } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { answer, changedBy, fails, jpeg, json, keeping, type Answers, type OpsReply } from "./fixtures.ts";
import { expectDaysNarrow } from "./period.ts";
import { expectTableFits } from "./table-fits.ts";
import { purchasing as copy } from "../../apps/ops/src/content/purchasing.ts";
import { booksStatus } from "../../apps/ops/src/content/books-status.ts";
import { firstShown } from "../../packages/ui/words.ts";

const ORDERS = {
  orders: [],
  suppliers: [{ id: "sup-1", name: "Lumina Hair Co", currency: "USD", payment_terms_days: 0, items: [] }],
  consumables: [],
  second_approval_above_rupees: 0,
  acts_at: null,
  more: false,
  delivery_places: [
    { id: "central", kind: "warehouse", name: "National warehouse", active: true, delivery_address: null },
  ],
  receipt_checks: [],
  letterhead: null,
} satisfies OpsReply<"/api/purchase-orders">;

const CLAIM = {
  id: "cl-1",
  number: 1,
  supplier_id: "sup-1",
  consumable_code: "solvent",
  name: "Solvent",
  quantity: 2,
  reason: "damaged" as const,
  order_number: 3,
  piece_code: null,
  unit_price: 250,
  currency: "USD",
  state: "drafted" as const,
  outcome: null,
  credit_amount: null,
  note: null,
  drafted_at: "2026-09-21T06:30:00.000Z",
  sent_at: null,
  decided_at: null,
  photo_id: null,
  failed_points: null,
  books: "none" as const,
  books_refused: null,
};

const PHOTO_ID = "5b0c7a8e-3f1d-4c2b-9a6e-1d2f3a4b5c6d";

const PIECE = {
  id: "ret-1",
  piece_code: "MM-ESS-0000001-B",
  name: "Mane Man Essential 8x10 1B",
  reason: "Lifting at the front",
  returned_at: "2026-10-01T06:30:00.000Z",
  handed_in_at: "2026-10-02T06:30:00.000Z",
  handed_in_to: "Gurgaon stockroom",
  supplier_id: "sup-1",
  warranty_ends_on: "2026-12-20",
  in_warranty: true,
};

const CLAIMS = { claims: [CLAIM], more: false, returns: [PIECE] } satisfies OpsReply<"/api/supplier-claims">;

const SCORES = {
  suppliers: [
    {
      supplier_id: "sup-1",
      name: "Lumina Hair Co",
      currency: "USD",
      orders: 4,
      on_time_in_full_percent: 75,
      lead_days: 13.5,
      promised_days: 14,
      failed_check_percent: 6,
      damaged_percent: 2,
      claims_settled: 3,
      claims_accepted: 2,
      credited: 1250,
    },
  ],
} satisfies OpsReply<"/api/supplier-scorecard">;

async function open(page: Page, extra: Answers = {}): Promise<void> {
  await answer(page, {
    "GET /api/purchase-orders": json(ORDERS),
    "GET /api/supplier-claims": json(CLAIMS),
    "GET /api/supplier-scorecard": json(SCORES),
    ...extra,
  });
  await page.goto("/purchasing");
  await expect(page.getByRole("heading", { name: copy.claims.title })).toBeVisible();
}

const posted = (page: Page, path: string) =>
  page.waitForRequest((request) => request.url().endsWith(path) && request.method() === "POST");

test("lists each claim with its reason and value, and marks a drafted one sent", async ({ page }) => {
  const sent = { ...CLAIMS, claims: [{ ...CLAIM, state: "sent" as const, note: "Photos emailed." }] };
  const sending = changedBy(CLAIMS, sent);
  await open(page, { "GET /api/supplier-claims": sending.read, "POST /api/supplier-claims/{id}/send": sending.write });
  const claims = page.getByRole("region", { name: copy.claims.title });
  const row = claims.getByRole("row").filter({ hasText: "CL-0001" });
  await expect(row).toContainText("Lumina Hair Co");
  await expect(row).toContainText(copy.claims.reasons.damaged);
  await expect(row).toContainText("USD 5.00");

  await claims.getByRole("button", { name: copy.claims.open("CL-0001") }).click();
  await expect(claims).toContainText(copy.claims.from("PO-0003"));
  await claims.getByLabel(copy.claims.note).fill("Photos emailed.");
  const request = posted(page, "/api/supplier-claims/cl-1/send");
  await claims.getByRole("button", { name: copy.claims.send }).click();
  expect((await request).postDataJSON()).toEqual({ note: "Photos emailed.", photo_id: null });
  await expect(row).toContainText(copy.claims.states.sent);
  expect(await axeViolations(page)).toEqual([]);
});

test("opens the claim a link names, as a supplier's page links each of its claims", async ({ page }) => {
  await answer(page, {
    "GET /api/purchase-orders": json(ORDERS),
    "GET /api/supplier-claims": json(CLAIMS),
    "GET /api/supplier-scorecard": json(SCORES),
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/purchasing#claim-cl-1");
  const claims = page.getByRole("region", { name: copy.claims.title });
  await expect(claims).toContainText(copy.claims.from("PO-0003"));
  // Below the orders and the table, it is brought into view as it takes the keyboard.
  const opened = claims.getByRole("group", { name: copy.claims.number(1) });
  await expect(opened).toBeFocused();
  await expect(opened).toBeInViewport();
  await expect(claims.getByLabel(copy.claims.note)).toBeVisible();
  await expect(claims.getByRole("button", { name: copy.claims.open("CL-0001") })).toHaveAttribute(
    "aria-expanded",
    "true",
  );
});

test("brings a claim opened by its row into view, the keyboard on it", async ({ page }) => {
  const second = { ...CLAIM, id: "cl-2", number: 2 };
  await answer(page, {
    "GET /api/purchase-orders": json(ORDERS),
    "GET /api/supplier-claims": json({ ...CLAIMS, claims: [CLAIM, second] }),
    "GET /api/supplier-scorecard": json(SCORES),
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/purchasing#claim-cl-1");
  const claims = page.getByRole("region", { name: copy.claims.title });
  await expect(claims.getByRole("group", { name: copy.claims.number(1) })).toBeFocused();
  await claims.getByRole("button", { name: copy.claims.open("CL-0002") }).click();
  const opened = claims.getByRole("group", { name: copy.claims.number(2) });
  await expect(opened).toBeFocused();
  await expect(opened).toBeInViewport();
  await expect(claims.getByRole("group", { name: copy.claims.number(1) })).toHaveCount(0);
});

test("narrows the claims to the days they were drafted on, and the pieces to the days they came back", async ({
  page,
}) => {
  const march = { ...CLAIM, id: "cl-2", number: 2, drafted_at: "2026-03-04T06:30:00.000Z" };
  const spring = {
    ...PIECE,
    id: "ret-2",
    piece_code: "MM-ESS-0000002-B",
    returned_at: "2026-04-01T06:30:00.000Z",
  };
  await open(page, {
    "GET /api/supplier-claims": json({ claims: [CLAIM, march], more: false, returns: [PIECE, spring] }),
  });
  const row = (text: string) => page.getByRole("row").filter({ hasText: text });
  await expectDaysNarrow(
    page.getByRole("search", { name: copy.claims.find }),
    { from: "2026-09-01", to: "2026-09-30" },
    { kept: row("CL-0001"), gone: row("CL-0002") },
  );
  await expectDaysNarrow(
    page.getByRole("search", { name: copy.returns.find }),
    { from: "2026-10-01", to: "2026-10-01" },
    { kept: row(PIECE.piece_code), gone: row(spring.piece_code) },
  );
});

test("names what a hair system's pieces failed on a claim for its failed check", async ({ page }) => {
  const failed = { ...CLAIM, reason: "qc_failed" as const, failed_points: ["Colour against the ring", "Hair density"] };
  await open(page, { "GET /api/supplier-claims": json({ ...CLAIMS, claims: [failed] }) });
  const row = page.getByRole("region", { name: copy.claims.title }).getByRole("row").filter({ hasText: "CL-0001" });
  await expect(row).toContainText(copy.claims.reasons.qc_failed);
  await expect(row).toContainText("Colour against the ring, Hair density");
});

test("keeps the returned hair patches and the suppliers' scores to the page on a narrow laptop", async ({ page }) => {
  await open(page);
  const tableOf = (title: string) => page.getByRole("region", { name: title, exact: true }).getByRole("table");
  const pieces = tableOf(copy.returns.title);
  await expectTableFits(page, pieces, { to: 700 });
  await expect(pieces.getByText(PIECE.handed_in_to).filter({ visible: true })).toHaveCount(1);
  const scores = tableOf(copy.scorecard.title);
  await expectTableFits(page, scores, { to: 700 });
  for (const beneath of ["Orders: 4", "Damaged: 2%", "Credited: USD 12.50"]) {
    await expect(scores.getByRole("row").last()).toContainText(beneath, { useInnerText: true });
  }
});

test("draws the claims' total whole on a narrow phone, its long name on two lines", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  const rupees = { ...CLAIM, id: "cl-2", number: 2, currency: "INR", unit_price: 1_234_567 };
  const rejected = { ...CLAIM, id: "cl-3", number: 3, state: "rejected" as const };
  await open(page, { "GET /api/supplier-claims": json({ ...CLAIMS, claims: [CLAIM, rupees, rejected] }) });
  const claims = page.getByRole("region", { name: copy.claims.title }).getByRole("table");
  const total = claims.locator("tfoot");
  await expect(total).toContainText(copy.claims.totalOn);
  // Two at USD 2.50, and two at Rs. 12,345.67; the one rejected adds nothing.
  await expect(total).toContainText(/Rs\.\s24,691\.34 \+ USD\s5/);
  const past = await claims.evaluate((table) => {
    const room = (table.parentElement ?? table).getBoundingClientRect().right;
    return (
      Math.max(...[...table.querySelectorAll("tfoot td")].map((cell) => cell.getBoundingClientRect().right)) - room
    );
  });
  expect(past).toBeLessThanOrEqual(0);
});

test("gives no total of claims cut short, and says how many are shown", async ({ page }) => {
  await open(page, { "GET /api/supplier-claims": json({ ...CLAIMS, more: true }) });
  const claims = page.getByRole("region", { name: copy.claims.title });
  await expect(claims.getByText(firstShown(1), { exact: true })).toBeVisible();
  await expect(claims.locator("tbody tr")).toHaveCount(1);
  await expect(claims.locator("tfoot")).toHaveCount(0);
});

test("settles a sent claim as the credit the supplier gave", async ({ page }) => {
  const sentClaim = { ...CLAIM, state: "sent" as const };
  const credited = {
    ...CLAIMS,
    claims: [
      {
        ...sentClaim,
        state: "accepted" as const,
        outcome: "credit" as const,
        credit_amount: 400,
        books: "next_sync" as const,
      },
    ],
  };
  const settling = changedBy({ ...CLAIMS, claims: [sentClaim] }, credited);
  await open(page, {
    "GET /api/supplier-claims": settling.read,
    "POST /api/supplier-claims/{id}/decide": settling.write,
  });
  const claims = page.getByRole("region", { name: copy.claims.title });
  await claims.getByRole("button", { name: copy.claims.open("CL-0001") }).click();
  const credit = claims.getByLabel(copy.claims.credit("USD"));
  await expect(credit).toHaveValue("5.00");
  await credit.fill("4");
  const request = posted(page, "/api/supplier-claims/cl-1/decide");
  await claims.getByRole("button", { name: copy.claims.credited }).click();
  expect((await request).postDataJSON()).toEqual({ outcome: "credit", credit_amount: 400, note: null });
  const row = claims.getByRole("row").filter({ hasText: "CL-0001" });
  await expect(row).toContainText(copy.claims.outcomes.credit);
  await expect(row).toContainText(booksStatus.next_sync);
});

test("says Books refused a claim's vendor credit, in Books' own words", async ({ page }) => {
  const refused = {
    ...CLAIM,
    state: "accepted" as const,
    outcome: "credit" as const,
    credit_amount: 400,
    books: "refused" as const,
    books_refused: "The bill this credit is applied to is void.",
  };
  await open(page, { "GET /api/supplier-claims": json({ ...CLAIMS, claims: [refused] }) });
  const claims = page.getByRole("region", { name: copy.claims.title });
  const row = claims.getByRole("row").filter({ hasText: "CL-0001" });
  await expect(row).toContainText(booksStatus.refused);
  await expect(row).toContainText("“The bill this credit is applied to is void.”");
  await expectTableFits(page, claims.getByRole("table"));
  // On a narrow laptop it stands beneath the status, drawn as its column draws it.
  const badge = row.getByText(booksStatus.refused, { exact: true });
  const tone = await badge.filter({ visible: true }).evaluate((shown) => getComputedStyle(shown).backgroundColor);
  await page.setViewportSize({ width: 1024, height: 768 });
  await expect(row.getByText(`${copy.claims.columns[5]}:`).filter({ visible: true })).toBeVisible();
  await expect(badge.filter({ visible: true })).toHaveCSS("background-color", tone);
  const { past, lines } = await badge.filter({ visible: true }).evaluate((drawn) => {
    const cell = drawn.closest("td");
    const box = drawn.getBoundingClientRect();
    return {
      past: cell === null ? Infinity : box.right - cell.getBoundingClientRect().right,
      lines: box.height > parseFloat(getComputedStyle(drawn).minHeight) + 1 ? 2 : 1,
    };
  });
  expect(past, "px the badge runs past its cell").toBeLessThanOrEqual(0);
  expect(lines, "lines the badge takes").toBe(1);
  await expect(row.getByText("“The bill this credit is applied to is void.”").filter({ visible: true })).toBeVisible();
  await expectTableFits(page, claims.getByRole("table"));
});

test("claims a returned hair patch inside its warranty, and writes off another with why", async ({ page }) => {
  const late = { ...PIECE, id: "ret-2", piece_code: "MM-ESS-0000002-C", in_warranty: false };
  const claimed = {
    claims: [{ ...CLAIM, id: "cl-2", number: 2, reason: "warranty" as const, piece_code: PIECE.piece_code }, CLAIM],
    more: false,
    returns: [late],
  };
  const kept = keeping({ ...CLAIMS, returns: [PIECE, late] });
  await open(page, {
    "GET /api/supplier-claims": kept.read,
    "POST /api/returned-pieces/{id}/claim": kept.to(claimed),
    "POST /api/returned-pieces/{id}/write-off": kept.to({ ...claimed, returns: [] }),
    "POST /api/stock-photos": json({ photo_id: PHOTO_ID }, 201),
    "GET /api/stock-photos/{id}": jpeg(TINY_JPEG.buffer),
  });
  const pieces = page.getByRole("region", { name: copy.returns.title });
  await expect(pieces.getByRole("row").filter({ hasText: PIECE.piece_code })).toContainText(
    copy.returns.until("Sun 20 Dec"),
  );
  const lateRow = pieces.getByRole("row").filter({ hasText: late.piece_code });
  await expect(lateRow.getByRole("button", { name: copy.returns.claim })).toHaveCount(0);

  const claim = posted(page, "/api/returned-pieces/ret-1/claim");
  await pieces
    .getByRole("row")
    .filter({ hasText: PIECE.piece_code })
    .getByRole("button", { name: copy.returns.claim })
    .click();
  await claim;
  await expect(page.getByRole("region", { name: copy.claims.title })).toContainText("CL-0002");

  await lateRow.getByRole("button", { name: copy.returns.writeOff }).click();
  // Written off in a drawer beside the list, with why and a photograph.
  const drawer = page.getByRole("dialog", { name: copy.returns.writeOffLabel(late.piece_code) });
  await drawer.getByLabel(copy.returns.why).fill("Torn base");
  await expect(drawer.getByRole("button", { name: copy.returns.confirmWriteOff })).toBeDisabled();
  await drawer.getByLabel(copy.photo.writeOff).setInputFiles(TINY_JPEG);
  await expect(drawer.getByRole("img", { name: copy.photo.alt })).toBeVisible();
  const writeOff = posted(page, "/api/returned-pieces/ret-2/write-off");
  await drawer.getByRole("button", { name: copy.returns.confirmWriteOff }).click();
  expect((await writeOff).postDataJSON()).toEqual({ reason: "Torn base", photo_id: PHOTO_ID });
  // With none left, the list is not drawn at all, as the redesign's Purchasing draws neither list empty.
  await expect(pieces).toHaveCount(0);
});

// A refusal is said where it is seen: in the drawer it came from, or above the pieces while no claim is listed.
test("says why a write-off was refused in its drawer, and why a claim was, with no claims listed", async ({ page }) => {
  const late = { ...PIECE, id: "ret-2", piece_code: "MM-ESS-0000002-C", in_warranty: false };
  await answer(page, {
    "GET /api/purchase-orders": json(ORDERS),
    "GET /api/supplier-claims": json({ claims: [], more: false, returns: [PIECE, late] }),
    "GET /api/supplier-scorecard": json(SCORES),
    "POST /api/returned-pieces/{id}/claim": fails(403, "not_permitted"),
    "POST /api/returned-pieces/{id}/write-off": fails(403, "not_permitted"),
    "POST /api/stock-photos": json({ photo_id: PHOTO_ID }, 201),
    "GET /api/stock-photos/{id}": jpeg(TINY_JPEG.buffer),
  });
  await page.goto("/purchasing");
  const pieces = page.getByRole("region", { name: copy.returns.title });
  await expect(page.getByRole("region", { name: copy.claims.title })).toHaveCount(0);
  await pieces
    .getByRole("row")
    .filter({ hasText: PIECE.piece_code })
    .getByRole("button", { name: copy.returns.claim })
    .click();
  await expect(page.getByRole("main").getByText(copy.errors.not_permitted, { exact: true })).toBeVisible();

  await pieces
    .getByRole("row")
    .filter({ hasText: late.piece_code })
    .getByRole("button", { name: copy.returns.writeOff })
    .click();
  const drawer = page.getByRole("dialog", { name: copy.returns.writeOffLabel(late.piece_code) });
  await drawer.getByLabel(copy.returns.why).fill("Torn base");
  await drawer.getByLabel(copy.photo.writeOff).setInputFiles(TINY_JPEG);
  await expect(drawer.getByRole("img", { name: copy.photo.alt })).toBeVisible();
  await drawer.getByRole("button", { name: copy.returns.confirmWriteOff }).click();
  await expect(drawer.getByText(copy.errors.not_permitted, { exact: true })).toBeVisible();
});

test("scores each supplier’s year: on time in full, lead time against promised, quality and claims", async ({
  page,
}) => {
  await open(page);
  const scores = page.getByRole("region", { name: copy.scorecard.title });
  const row = scores.getByRole("row").filter({ hasText: "Lumina Hair Co" });
  for (const figure of ["75%", "13.5 days (promised 14)", "6%", "2%", "2 of 3", "USD 12.50"]) {
    await expect(row).toContainText(figure);
  }
  expect(await axeViolations(page)).toEqual([]);
});
