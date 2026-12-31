// Operations · Purchasing, its claims (docs/decisions/0169-supplier-claims.md): claims on suppliers listed with their
// reason and value, a drafted one marked sent and a sent one settled as a credit; and returned pieces claimed while in
// warranty, or written off with why.

import type { Page } from "@playwright/test";
import { expect, test, TINY_JPEG } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { answer, changedBy, fails, jpeg, json, keeping, type Answers, type OpsReply } from "./fixtures.ts";
import { allBut } from "./fixtures/whoami.ts";
import { expectSending, heldBack } from "./form-drawer.ts";
import { pressTwice } from "./twice.ts";
import { expectDaysNarrow } from "./period.ts";
import { expectBadgeInColumn, expectTableFits } from "./table-fits.ts";
import { purchasing as copy } from "../../apps/ops/src/content/purchasing.ts";
import { booksStatus } from "../../apps/ops/src/content/books-status.ts";
import { CLOSE, DISMISS, firstShown, states } from "../../packages/ui/words.ts";
import { codeWhole } from "../../packages/web-kit/kept-whole.ts";
import { inCurrency } from "../../packages/web-kit/money.ts";
import { SUPPLIER_BOUNDS } from "../../src/policy/suppliers.ts";
import { BOOK as PURCHASING_BOOK, CLAIM, CLAIMS, PHOTO_ID, PIECE, posted } from "./purchasing-fixtures.ts";
import { yesTo } from "./question.ts";
import { trackHolds } from "../tracks.ts";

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

async function open(page: Page, extra: Answers = {}): Promise<void> {
  await answer(page, {
    "GET /api/purchase-orders": json(ORDERS),
    "GET /api/supplier-claims": json(CLAIMS),
    ...extra,
  });
  await page.goto("/purchasing?show=claims");
  await expect(page.getByRole("heading", { name: copy.claims.title })).toBeVisible();
}

/** The question's button, once a claim is to be marked sent. */
const sends = (page: Page) => yesTo(page, { title: copy.claims.askSend, yes: copy.claims.send });
/** Yes to claiming for a returned hair patch, or to writing it off, asked by the name its button is read out by. */
const settles = (page: Page, asked: string) => yesTo(page, { title: `${asked}?`, yes: asked });

/** One claim's drawer, named by its number. */
const claimDrawer = (page: Page, number: number) =>
  page.getByRole("dialog", { name: copy.claims.number(number), exact: true });

test("lists each claim with its reason and value, and marks a drafted one sent", async ({ page }) => {
  const sent = { ...CLAIMS, claims: [{ ...CLAIM, state: "sent" as const, note_sent: "Photos emailed." }] };
  const sending = changedBy(CLAIMS, sent);
  await open(page, { "GET /api/supplier-claims": sending.read, "POST /api/supplier-claims/{id}/send": sending.write });
  const claims = page.getByRole("region", { name: copy.claims.title });
  const row = claims.getByRole("row").filter({ hasText: "CL-0001" });
  await expect(row).toContainText("Lumina Hair Co");
  await expect(row).toContainText(copy.claims.reasons.damaged);
  await expect(row).toContainText("USD 5.00");

  await claims.getByRole("button", { name: copy.claims.open("CL-0001") }).click();
  const drawer = claimDrawer(page, 1);
  await drawer.getByLabel(copy.claims.note).fill("Photos emailed.");
  expect(await axeViolations(page)).toEqual([]);
  const request = posted(page, "/api/supplier-claims/cl-1/send");
  await drawer.getByRole("button", { name: copy.claims.send }).click();
  await sends(page).click();
  expect((await request).postDataJSON()).toEqual({ note: "Photos emailed.", photo_id: null });
  await expect(row).toContainText(copy.claims.states.sent);
  expect(await axeViolations(page)).toEqual([]);
});

test("opens the claim a link names in its drawer, and leaves the keyboard on its row as it closes", async ({
  page,
}) => {
  await answer(page, {
    "GET /api/purchase-orders": json(ORDERS),
    "GET /api/supplier-claims": json(CLAIMS),
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/purchasing#claim-cl-1");
  const drawer = claimDrawer(page, 1);
  await expect(drawer).toBeFocused();
  // The row is out of sight behind it on a phone, so what the claim is of reads above its steps.
  await expect(drawer).toContainText(copy.claims.from("PO-0003"));
  for (const fact of ["Solvent", copy.claims.reasons.damaged, copy.claims.states.drafted, "USD 5.00"]) {
    await expect(drawer).toContainText(fact);
  }
  await expect(drawer.getByLabel(copy.claims.note)).toBeVisible();
  await drawer.getByRole("button", { name: DISMISS.cancel }).click();
  await expect(drawer).toHaveCount(0);
  const row = page.getByRole("button", { name: copy.claims.open("CL-0001") });
  await expect(row).toBeFocused();
  await expect(row).toBeInViewport();
});

test("opens a claim its link names past the list's end, and leaves the keyboard on the list's title", async ({
  page,
}) => {
  const old = { ...CLAIM, id: "cl-0", number: 9, state: "rejected" as const };
  await answer(page, {
    "GET /api/purchase-orders": json(ORDERS),
    "GET /api/supplier-claims": (route) => {
      const asked = new URL(route.request().url()).searchParams.get("id");
      return json(asked === "cl-0" ? { ...CLAIMS, claims: [old] } : { ...CLAIMS, more: true })(route);
    },
  });
  await page.goto("/purchasing#claim-cl-0");
  const drawer = claimDrawer(page, 9);
  await expect(drawer).toContainText(copy.claims.states.rejected);
  await page.keyboard.press("Escape");
  await expect(drawer).toHaveCount(0);
  await expect(page.getByRole("heading", { name: copy.claims.title, exact: true })).toBeFocused();
});

test("says a claim its link names is loading, then that it did not load, and opens it once tried again", async ({
  page,
}) => {
  const old = { ...CLAIM, id: "cl-0", number: 9, state: "rejected" as const };
  const first = heldBack((route) => route.abort("internetdisconnected"));
  let tries = 0;
  await answer(page, {
    "GET /api/purchase-orders": json(ORDERS),
    "GET /api/supplier-claims": (route) => {
      if (new URL(route.request().url()).searchParams.get("id") === null) return json({ ...CLAIMS, more: true })(route);
      tries += 1;
      return tries === 1 ? first.reply(route) : json({ ...CLAIMS, claims: [old] })(route);
    },
  });
  await page.goto("/purchasing#claim-cl-0");
  await expect(page.getByRole("heading", { name: copy.claims.title, exact: true })).toBeVisible();
  // Its drawer opens at once and says so in view, holding the keyboard, however far down the page the claims stand.
  const waiting = page.getByRole("dialog", { name: copy.claims.columns[0], exact: true });
  await expect(waiting).toBeInViewport();
  await expect(waiting).toBeFocused();
  await expect(waiting.getByText(states.loading, { exact: true })).toHaveCount(1);
  await expect(page.getByText(states.loading, { exact: true })).toHaveCount(1);
  await waiting.evaluate((drawer) => {
    drawer.dataset.opened = "once";
  });
  first.release();
  await expect(waiting.getByText(states.failed, { exact: true })).toBeInViewport();
  await expect(page.getByText(states.loading, { exact: true })).toHaveCount(0);
  await waiting.getByRole("button", { name: states.retry, exact: true }).click();
  await expect(claimDrawer(page, 9)).toContainText(copy.claims.states.rejected);
  // The claim comes into the drawer already open: another would slide in over it.
  await expect(claimDrawer(page, 9)).toHaveAttribute("data-opened", "once");
  await expect(claimDrawer(page, 9).getByRole("heading", { level: 2 }).first()).toBeFocused();
  await expect(waiting).toHaveCount(0);
  await expect(page.getByText(states.failed, { exact: true })).toHaveCount(0);
});

// One it may not see and one since gone answer alike: an empty list.
for (const more of [true, false]) {
  test(`says in its drawer that a claim its link names is not there, the list ${more ? "cut short" : "whole"}`, async ({
    page,
  }) => {
    await answer(page, {
      "GET /api/purchase-orders": json(ORDERS),
      "GET /api/supplier-claims": (route) => {
        const asked = new URL(route.request().url()).searchParams.get("id");
        return json(asked === null ? { ...CLAIMS, more } : { ...CLAIMS, claims: [] })(route);
      },
    });
    await page.goto("/purchasing#claim-cl-0");
    const drawer = page.getByRole("dialog", { name: copy.claims.columns[0], exact: true });
    await expect(drawer.getByRole("alert")).toHaveText(copy.claims.missing);
    await expect(drawer).toBeFocused();
    await expect(drawer.getByRole("button", { name: states.retry, exact: true })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(drawer).toHaveCount(0);
    await expect(page.getByRole("heading", { name: copy.claims.title, exact: true })).toBeFocused();
  });
}

test("shows someone who may only look what a drafted claim says, with nothing to fill in", async ({ page }) => {
  // A login of one city, who may not open the photograph either.
  const refused = (call: string) => call.startsWith("POST /api/supplier-claims") || call.includes("/api/stock-photos");
  await open(page, {
    "GET /api/whoami": allBut(refused),
    "GET /api/supplier-claims": json({ ...CLAIMS, claims: [{ ...CLAIM, photo_id: PHOTO_ID }], returns: [] }),
  });
  await page.getByRole("button", { name: copy.claims.open("CL-0001") }).click();
  const drawer = claimDrawer(page, 1);
  await expect(drawer).toContainText(copy.claims.reasons.damaged);
  await expect(drawer.locator("input, select, textarea")).toHaveCount(0);
  await expect(drawer.getByRole("button")).toHaveCount(1);
  await expect(drawer.getByRole("link")).toHaveCount(0);
});

test("holds a claim's drawer while it sends, says a refusal in it, and sends again", async ({ page }) => {
  const sent = { ...CLAIMS, claims: [{ ...CLAIM, state: "sent" as const }] };
  const sending = changedBy(CLAIMS, sent);
  const first = heldBack(fails(403, "not_permitted"));
  let tries = 0;
  await open(page, {
    "GET /api/supplier-claims": sending.read,
    "POST /api/supplier-claims/{id}/send": (route) => {
      tries += 1;
      return tries === 1 ? first.reply(route) : sending.write(route);
    },
  });
  await page.getByRole("button", { name: copy.claims.open("CL-0001") }).click();
  const drawer = claimDrawer(page, 1);
  await drawer.getByRole("button", { name: copy.claims.send }).click();
  await pressTwice(sends(page));
  await expectSending(drawer);
  first.release();
  await expect(drawer.getByText(copy.errors.not_permitted, { exact: true })).toBeVisible();
  expect(tries).toBe(1);
  // Withdrawing asked for instead: the refusal was of the sending, so it is not left standing under it.
  await drawer.getByRole("button", { name: DISMISS.cancel }).click();
  await drawer.getByRole("button", { name: copy.claims.withdraw, exact: true }).click();
  await expect(drawer.getByText(copy.errors.not_permitted, { exact: true })).toHaveCount(0);
  await drawer.getByRole("button", { name: DISMISS.keep }).click();
  await drawer.getByRole("button", { name: copy.claims.send }).click();
  await sends(page).click();
  await expect(drawer).toHaveCount(0);
  await expect(page.getByText(copy.claims.sentSaid)).toBeVisible();
});

test("closes a linked claim's drawer when it has moved on, the page saying so", async ({ page }) => {
  const sent = { ...CLAIMS, claims: [{ ...CLAIM, state: "sent" as const }] };
  const movedOn = changedBy(CLAIMS, sent, fails(409, "claim_state"));
  await answer(page, {
    "GET /api/purchase-orders": json(ORDERS),
    "GET /api/supplier-claims": movedOn.read,
    "POST /api/supplier-claims/{id}/send": movedOn.write,
  });
  await page.goto("/purchasing#claim-cl-1");
  const drawer = claimDrawer(page, 1);
  await drawer.getByRole("button", { name: copy.claims.send }).click();
  await sends(page).click();
  await expect(page.locator("#content").getByText(copy.errors.claim_state)).toBeVisible();
  await expect(drawer).toHaveCount(0);
  await expect(page.getByRole("row").filter({ hasText: "CL-0001" })).toContainText(copy.claims.states.sent);
});

test("withdraws a drafted claim once asked why, and keeps it on Keep it", async ({ page }) => {
  const withdrawn = {
    ...CLAIMS,
    claims: [{ ...CLAIM, state: "withdrawn" as const, note_withdrawn: "Counted twice." }],
  };
  const withdrawing = changedBy(CLAIMS, withdrawn);
  const first = heldBack(fails(403, "not_permitted"));
  let tries = 0;
  await open(page, {
    "GET /api/supplier-claims": withdrawing.read,
    "POST /api/supplier-claims/{id}/withdraw": (route) => {
      tries += 1;
      return tries === 1 ? first.reply(route) : withdrawing.write(route);
    },
  });
  await page.getByRole("button", { name: copy.claims.open("CL-0001") }).click();
  const drawer = claimDrawer(page, 1);
  await drawer.getByRole("button", { name: copy.claims.withdraw, exact: true }).click();
  const confirm = drawer.getByRole("button", { name: copy.claims.confirmWithdraw });
  const why = drawer.getByLabel(copy.claims.why, { exact: true });
  await expect(drawer.getByRole("button", { name: DISMISS.keep })).toBeFocused();
  await confirm.click();
  await expect(why).toHaveAttribute("aria-invalid", "true");
  await expect(why).toBeFocused();
  await expect(drawer.getByRole("button", { name: copy.claims.send })).toHaveCount(0);

  await drawer.getByRole("button", { name: DISMISS.keep }).click();
  await expect(drawer.getByRole("button", { name: copy.claims.send })).toBeEnabled();
  const withdraw = drawer.getByRole("button", { name: copy.claims.withdraw, exact: true });
  await expect(withdraw).toBeFocused();
  // What was typed to send it with is not the reason it is withdrawn for.
  await drawer.getByLabel(copy.claims.note).fill("Photos emailed.");
  await withdraw.click();
  await expect(why).toHaveValue("");
  await why.fill("Counted twice.");
  expect(await axeViolations(page)).toEqual([]);

  await pressTwice(confirm);
  await expectSending(drawer);
  first.release();
  await expect(drawer.getByText(copy.errors.not_permitted, { exact: true })).toBeVisible();
  expect(tries).toBe(1);
  const request = posted(page, "/api/supplier-claims/cl-1/withdraw");
  await confirm.click();
  expect((await request).postDataJSON()).toEqual({ note: "Counted twice." });
  await expect(drawer).toHaveCount(0);
  await expect(page.getByText(copy.claims.withdrawnSaid, { exact: true })).toBeVisible();
  const row = page.getByRole("region", { name: copy.claims.title }).getByRole("row").filter({ hasText: "CL-0001" });
  await expect(row).toContainText(copy.claims.states.withdrawn);
});

test("keeps a claim from being sent, or withdrawn, while its photograph is on its way", async ({ page }) => {
  const photo = heldBack(json({ photo_id: PHOTO_ID }, 201));
  await open(page, { "POST /api/stock-photos": photo.reply, "GET /api/stock-photos/{id}": jpeg(TINY_JPEG.buffer) });
  await page.getByRole("button", { name: copy.claims.open("CL-0001") }).click();
  const drawer = claimDrawer(page, 1);
  await drawer.getByLabel(copy.photo.claim).setInputFiles(TINY_JPEG);
  await expect(drawer.getByText(copy.photo.storing)).toBeVisible();
  const steps = [copy.claims.send, copy.claims.withdraw].map((name) => drawer.getByRole("button", { name }));
  for (const step of steps) await expect(step).toBeDisabled();
  photo.release();
  await expect(drawer.getByRole("img", { name: copy.photo.alt })).toBeVisible();
  for (const step of steps) await expect(step).toBeEnabled();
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
    { kept: row(codeWhole(PIECE.piece_code)), gone: row(codeWhole(spring.piece_code)) },
  );
});

test("names what a hair system's pieces failed on a claim for its failed check", async ({ page }) => {
  const failed = { ...CLAIM, reason: "qc_failed" as const, failed_points: ["Colour against the ring", "Hair density"] };
  await open(page, { "GET /api/supplier-claims": json({ ...CLAIMS, claims: [failed] }) });
  const row = page.getByRole("region", { name: copy.claims.title }).getByRole("row").filter({ hasText: "CL-0001" });
  await expect(row).toContainText(copy.claims.reasons.qc_failed);
  await expect(row).toContainText("Colour against the ring, Hair density");
});

test("says all a claim's row says in its drawer, with each note and photo, and leaves a settled one nothing to fill in", async ({
  page,
}) => {
  const patch = { ...CLAIM, name: PIECE.name, quantity: 1, reason: "warranty" as const, piece_code: PIECE.piece_code };
  const failed = {
    ...CLAIM,
    id: "cl-2",
    number: 2,
    name: PIECE.name,
    reason: "qc_failed" as const,
    failed_points: ["Colour against the ring", "Hair density"],
    state: "sent" as const,
    note_sent: "Two pieces a shade lighter than the ring.",
    photo_id: PHOTO_ID,
  };
  const credited = {
    ...failed,
    id: "cl-3",
    number: 3,
    state: "accepted" as const,
    outcome: "credit" as const,
    credit_amount: 500,
    note_settled: "Set against the next order.",
  };
  const older = { ...credited, id: "cl-4", number: 4, note: "Asked by phone.", note_sent: null, note_settled: null };
  const claims = [patch, failed, credited, older];
  await open(page, { "GET /api/supplier-claims": json({ ...CLAIMS, claims }) });
  const openClaim = async (number: number) => {
    await page.getByRole("button", { name: copy.claims.open(copy.claims.number(number)) }).click();
    return claimDrawer(page, number);
  };
  const ofPatch = await openClaim(1);
  for (const fact of [PIECE.name, PIECE.piece_code, copy.claims.reasons.warranty]) {
    await expect(ofPatch).toContainText(fact);
  }
  await ofPatch.getByRole("button", { name: DISMISS.cancel }).click();

  const ofFailed = await openClaim(2);
  await expect(ofFailed).toContainText("Colour against the ring, Hair density");
  await expect(ofFailed.getByText(copy.claims.sentWith, { exact: true })).toBeVisible();
  await expect(ofFailed.getByText(failed.note_sent, { exact: true })).toBeVisible();
  await expect(ofFailed.getByRole("link", { name: copy.photo.view })).toHaveAttribute(
    "href",
    `/api/stock-photos/${PHOTO_ID}`,
  );
  expect(await axeViolations(page)).toEqual([]);
  await ofFailed.getByRole("button", { name: DISMISS.cancel }).click();

  const settled = await openClaim(3);
  await expect(settled).toContainText(copy.claims.outcomes.credit);
  for (const words of [copy.claims.sentWith, credited.note_sent, copy.claims.settledWith, credited.note_settled]) {
    await expect(settled.getByText(words, { exact: true })).toBeVisible();
  }
  await expect(settled.locator("input, select, textarea")).toHaveCount(0);
  await settled.getByRole("button", { name: CLOSE }).click();

  const before = await openClaim(4);
  await expect(before.getByText(copy.claims.noted, { exact: true })).toBeVisible();
  await expect(before.getByText(older.note, { exact: true })).toBeVisible();
});

test("keeps the returned hair patches to the page on a narrow laptop", async ({ page }) => {
  await open(page);
  const pieces = page.getByRole("region", { name: copy.returns.title, exact: true }).getByRole("table");
  await expectTableFits(page, pieces, { to: 700 });
  await expect(pieces.getByText(PIECE.handed_in_to).filter({ visible: true })).toHaveCount(1);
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

test("lists the claims and the returned hair patches as rows on a phone, each opening or settled from its own", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const credited = {
    ...CLAIM,
    id: "cl-2",
    number: 2,
    state: "accepted" as const,
    outcome: "credit" as const,
    credit_amount: 400,
    books: "refused" as const,
  };
  await open(page, { "GET /api/supplier-claims": json({ ...CLAIMS, claims: [credited, CLAIM] }) });
  const claims = page.getByRole("region", { name: copy.claims.title, exact: true });
  const row = (number: string) => claims.getByRole("listitem").filter({ hasText: number });
  // Its status stands alone at the end; what Books says is among the rest.
  await expect(row("CL-0002").getByText(copy.claims.outcomes.credit, { exact: true })).toBeVisible();
  await expect(row("CL-0002")).toContainText(`${copy.claims.reasons.damaged} · ${booksStatus.refused} · USD 4.00`);
  await expect(row("CL-0001")).toContainText(
    `Lumina Hair Co · Solvent × 2 · ${copy.claims.reasons.damaged} · USD 5.00`,
  );
  await expect(claims.locator("tfoot")).toContainText("USD 9.00");
  await claims.getByRole("button", { name: copy.claims.open("CL-0001") }).click();
  await claimDrawer(page, 1).getByRole("button", { name: DISMISS.cancel }).click();
  await expect(claims.getByRole("button", { name: copy.claims.open("CL-0001") })).toBeFocused();

  const piece = page.getByRole("region", { name: copy.returns.title, exact: true }).getByRole("listitem");
  // The place stays whole where the line wraps.
  expect(await piece.textContent()).toContain(PIECE.handed_in_to.replaceAll(" ", "\u00a0"));
  await expect(piece).toContainText(copy.returns.until("Sun 20 Dec"));
  await expect(piece.getByRole("button", { name: copy.returns.claimLabel(PIECE.piece_code) })).toBeVisible();
  await piece.getByRole("button", { name: copy.returns.writeOffLabel(PIECE.piece_code) }).click();
  await expect(page.getByRole("dialog", { name: copy.returns.writeOffLabel(PIECE.piece_code) })).toBeVisible();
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
  const held = heldBack(settling.write);
  await open(page, {
    "GET /api/supplier-claims": settling.read,
    "POST /api/supplier-claims/{id}/decide": held.reply,
  });
  const claims = page.getByRole("region", { name: copy.claims.title });
  await claims.getByRole("button", { name: copy.claims.open("CL-0001") }).click();
  const credit = claimDrawer(page, 1).getByLabel(copy.claims.credit("USD"));
  await expect(credit).toHaveValue("5");
  // Out of range, the box says so, and empty, Credited marks it: neither is sent.
  const record = claimDrawer(page, 1).getByRole("button", { name: copy.claims.credited });
  const upTo = claimDrawer(page, 1).getByText(copy.claims.creditUpTo(inCurrency(SUPPLIER_BOUNDS.claimCredit, "USD")), {
    exact: true,
  });
  for (const wrong of ["0", "100000000.01", "four", ""]) {
    // Were it sent, its box could not be typed in again.
    await credit.fill(wrong);
    await expect(upTo).toHaveCount(wrong === "" ? 0 : 1);
    await record.click();
    await expect(credit).toHaveAttribute("aria-invalid", "true");
    await expect(credit).toBeFocused();
  }
  await credit.fill("4");
  const request = posted(page, "/api/supplier-claims/cl-1/decide");
  await claimDrawer(page, 1).getByRole("button", { name: copy.claims.credited }).click();
  expect((await request).postDataJSON()).toEqual({ outcome: "credit", credit_amount: 400, note: null });
  await expectSending(claimDrawer(page, 1));
  held.release();
  const row = claims.getByRole("row").filter({ hasText: "CL-0001" });
  await expect(row).toContainText(copy.claims.outcomes.credit);
  await expect(row).toContainText(booksStatus.next_sync);
});

test("says why a claim was not settled in its drawer, and on the page once it has moved on", async ({ page }) => {
  const sentClaim = { ...CLAIM, state: "sent" as const };
  const replaced = { ...sentClaim, state: "accepted" as const, outcome: "replacement" as const };
  const movedOn = changedBy(
    { ...CLAIMS, claims: [sentClaim] },
    { ...CLAIMS, claims: [replaced] },
    fails(409, "claim_state"),
  );
  let tries = 0;
  await open(page, {
    "GET /api/supplier-claims": movedOn.read,
    "POST /api/supplier-claims/{id}/decide": (route) => {
      tries += 1;
      return tries === 1 ? fails(403, "not_permitted")(route) : movedOn.write(route);
    },
  });
  await page.getByRole("button", { name: copy.claims.open("CL-0001") }).click();
  const drawer = claimDrawer(page, 1);
  await drawer.getByLabel(copy.claims.note).fill("Agreed by email.");
  await drawer.getByRole("button", { name: copy.claims.rejected }).click();
  await expect(drawer.getByText(copy.errors.not_permitted, { exact: true })).toBeVisible();
  await expect(drawer.getByLabel(copy.claims.note)).toHaveValue("Agreed by email.");
  await drawer.getByRole("button", { name: copy.claims.rejected }).click();
  await expect(drawer).toHaveCount(0);
  await expect(page.getByText(copy.errors.claim_state)).toBeVisible();
  await expect(page.getByRole("row").filter({ hasText: "CL-0001" })).toContainText(copy.claims.outcomes.replacement);
});

test("says Books refused a claim's vendor credit, in Books' own words once opened", async ({ page }) => {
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
  const table = claims.getByRole("table");
  await expect(table).not.toContainText("The bill this credit is applied to is void.");
  await expectBadgeInColumn(page, table, copy.claims.columns[5], booksStatus.refused);
  await expectTableFits(page, table);
  await claims.getByRole("button", { name: copy.claims.open("CL-0001") }).click();
  await expect(claimDrawer(page, 1)).toContainText(booksStatus.refused);
  await expect(claimDrawer(page, 1)).toContainText("“The bill this credit is applied to is void.”");
  expect(await axeViolations(page)).toEqual([]);
});

test("runs a long supplier's name on to a second line before the claims scroll past their Value", async ({ page }) => {
  const long = {
    id: "sup-2",
    name: "Qingdao Premium Hair Products Co",
    currency: "USD",
    payment_terms_days: 0,
    items: [],
  };
  const credited = { ...CLAIM, state: "accepted" as const, outcome: "credit" as const, credit_amount: 400 };
  const theirs = { ...credited, id: "cl-2", number: 2, supplier_id: long.id, books: "refused" as const };
  await open(page, {
    "GET /api/purchase-orders": json({ ...ORDERS, suppliers: [...ORDERS.suppliers, long] }),
    "GET /api/supplier-claims": json({ ...CLAIMS, claims: [{ ...credited, books: "applied" as const }, theirs] }),
  });
  const claims = page.getByRole("region", { name: copy.claims.title }).getByRole("table");
  await expectTableFits(page, claims);
  // On the narrowest the supplier has no column of its own: the name is beneath the claim's number.
  const first = claims.getByRole("row").filter({ hasText: "CL-0001" });
  await expect(first.getByRole("rowheader")).toContainText("Lumina Hair Co");
  await expect(claims.getByRole("columnheader", { name: copy.claims.columns[1] })).toBeHidden();
  // With a column, a supplier's name as short as an amount keeps to its one line.
  await page.setViewportSize({ width: 768, height: 900 });
  const lines = await claims.getByRole("cell", { name: "Lumina Hair Co", exact: true }).evaluate((cell) => {
    const words = document.createRange();
    words.selectNodeContents(cell);
    return new Set([...words.getClientRects()].map((rect) => Math.round(rect.top))).size;
  });
  expect(lines, "lines Lumina Hair Co takes at 768 px").toBe(1);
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
  await expect(pieces.getByRole("row").filter({ hasText: codeWhole(PIECE.piece_code) })).toContainText(
    copy.returns.until("Sun 20 Dec"),
  );
  const lateRow = pieces.getByRole("row").filter({ hasText: codeWhole(late.piece_code) });
  await expect(lateRow.getByRole("button", { name: copy.returns.claim })).toHaveCount(0);

  const claim = posted(page, "/api/returned-pieces/ret-1/claim");
  await pieces
    .getByRole("row")
    .filter({ hasText: codeWhole(PIECE.piece_code) })
    .getByRole("button", { name: copy.returns.claim })
    .click();
  await settles(page, copy.returns.claimLabel(PIECE.piece_code)).click();
  await claim;
  await expect(page.getByRole("region", { name: copy.claims.title })).toContainText("CL-0002");
  await expect(pieces.getByRole("heading", { name: copy.returns.title })).toBeFocused();

  await lateRow.getByRole("button", { name: copy.returns.writeOff }).click();
  // Written off in a drawer beside the list, with why and a photograph.
  const drawer = page.getByRole("dialog", { name: copy.returns.writeOffLabel(late.piece_code) });
  await drawer.getByLabel(copy.returns.why).fill("Torn base");
  await drawer.getByRole("button", { name: copy.returns.confirmWriteOff }).click();
  await expect(drawer.getByLabel(copy.photo.writeOff)).toBeFocused();
  await drawer.getByLabel(copy.photo.writeOff).setInputFiles(TINY_JPEG);
  await expect(drawer.getByRole("img", { name: copy.photo.alt })).toBeVisible();
  const writeOff = posted(page, "/api/returned-pieces/ret-2/write-off");
  await drawer.getByRole("button", { name: copy.returns.confirmWriteOff }).click();
  await settles(page, copy.returns.writeOffLabel(late.piece_code)).click();
  expect((await writeOff).postDataJSON()).toEqual({ reason: "Torn base", photo_id: PHOTO_ID });
  // With none left, the list is not drawn at all, as the redesign's Purchasing draws neither list empty.
  await expect(pieces).toHaveCount(0);
  await expect(page.getByRole("heading", { name: copy.claims.title, exact: true })).toBeFocused();
});

test("claims a returned hair patch once, however often its answer is pressed", async ({ page }) => {
  const claimed = {
    ...CLAIMS,
    claims: [{ ...CLAIM, id: "cl-2", number: 2, piece_code: PIECE.piece_code }],
    returns: [],
  };
  const claiming = changedBy(CLAIMS, claimed);
  const held = heldBack(claiming.write);
  let sent = 0;
  await open(page, {
    "GET /api/supplier-claims": claiming.read,
    "POST /api/returned-pieces/{id}/claim": (route) => {
      sent += 1;
      return held.reply(route);
    },
  });
  await page.getByRole("button", { name: copy.returns.claimLabel(PIECE.piece_code) }).click();
  const claim = settles(page, copy.returns.claimLabel(PIECE.piece_code));
  await pressTwice(claim);
  await expect(claim).toHaveAttribute("aria-busy", "true");
  held.release();
  await expect(page.getByRole("region", { name: copy.claims.title })).toContainText("CL-0002");
  expect(sent).toBe(1);
});

// A refusal is said where it is seen: in the drawer that asked.
test("says why a write-off was refused in its drawer, and why a claim was, with no claims listed", async ({ page }) => {
  const late = { ...PIECE, id: "ret-2", piece_code: "MM-ESS-0000002-C", in_warranty: false };
  await answer(page, {
    "GET /api/purchase-orders": json(ORDERS),
    "GET /api/supplier-claims": json({ claims: [], more: false, returns: [PIECE, late] }),
    "POST /api/returned-pieces/{id}/claim": fails(403, "not_permitted"),
    "POST /api/returned-pieces/{id}/write-off": fails(403, "not_permitted"),
    "POST /api/stock-photos": json({ photo_id: PHOTO_ID }, 201),
    "GET /api/stock-photos/{id}": jpeg(TINY_JPEG.buffer),
  });
  await page.goto("/purchasing?show=claims");
  const pieces = page.getByRole("region", { name: copy.returns.title });
  await expect(page.getByRole("region", { name: copy.claims.title })).toHaveCount(0);
  await pieces
    .getByRole("row")
    .filter({ hasText: codeWhole(PIECE.piece_code) })
    .getByRole("button", { name: copy.returns.claim })
    .click();
  await settles(page, copy.returns.claimLabel(PIECE.piece_code)).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toHaveText(copy.errors.not_permitted);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await pieces
    .getByRole("row")
    .filter({ hasText: codeWhole(late.piece_code) })
    .getByRole("button", { name: copy.returns.writeOff })
    .click();
  const drawer = page.getByRole("dialog", { name: copy.returns.writeOffLabel(late.piece_code) });
  await drawer.getByLabel(copy.returns.why).fill("Torn base");
  await drawer.getByLabel(copy.photo.writeOff).setInputFiles(TINY_JPEG);
  await expect(drawer.getByRole("img", { name: copy.photo.alt })).toBeVisible();
  await drawer.getByRole("button", { name: copy.returns.confirmWriteOff }).click();
  await settles(page, copy.returns.writeOffLabel(late.piece_code)).click();
  await expect(drawer.getByText(copy.errors.not_permitted, { exact: true })).toBeVisible();
});

test("counts a claim sent and a piece settled in the figure and on the switch, and says when there are none", async ({
  page,
}) => {
  const written = keeping(CLAIMS);
  await open(page, {
    "GET /api/purchase-orders": json({ ...PURCHASING_BOOK, suppliers: ORDERS.suppliers }),
    "GET /api/supplier-claims": written.read,
    "POST /api/returned-pieces/{id}/claim": written.to({ claims: [], more: false, returns: [] }),
  });
  const figure = page.getByRole("link", { name: new RegExp(`^${copy.figures.claims}`) });
  const views = page.getByRole("radiogroup", { name: copy.show });
  const claims = views.getByRole("radio", { name: new RegExp(`^${copy.claims.title}`) });
  await expect(figure).toHaveText(`${copy.figures.claims}1${copy.figures.toSettle(1)}`);
  await expect(claims).toBeChecked();
  await expect(views.getByText("2", { exact: true })).toBeVisible();

  await page
    .getByRole("region", { name: copy.returns.title })
    .getByRole("button", { name: copy.returns.claim })
    .click();
  await settles(page, copy.returns.claimLabel(PIECE.piece_code)).click();
  await expect(page.getByRole("region", { name: copy.claims.title })).toContainText(copy.claims.none);
  await expect(figure).toHaveText(`${copy.figures.claims}0`);
  await expect(views.getByText("2", { exact: true })).toHaveCount(0);
});

test("holds its two views' words and counts at every width and text size", async ({ page }) => {
  await open(page, { "GET /api/purchase-orders": json(PURCHASING_BOOK) });
  const track = page.getByRole("radiogroup", { name: copy.show });
  await expect(track.getByText(/^\d+$/)).toHaveCount(2);
  await trackHolds(track, "Purchasing");
});
