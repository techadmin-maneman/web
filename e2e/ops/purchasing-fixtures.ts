// Operations · Purchasing's book of one drafted order, and the page opened on it, as its browser tests share them.

import type { Locator, Page } from "@playwright/test";
import { expect } from "../support.ts";
import { answer, json, type Answers, type OpsReply } from "./fixtures.ts";
import { BOOK, ORDER } from "./purchasing-book.ts";
import { yesTo } from "./question.ts";
import { purchasing as copy } from "../../apps/ops/src/content/purchasing.ts";

export { BOOK, ORDER };

/** One claim drafted and one returned hair patch, as Claims lists them. */
export const CLAIM = {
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
  note_sent: null,
  note_settled: null,
  note_withdrawn: null,
  drafted_at: "2026-09-21T06:30:00.000Z",
  sent_at: null,
  decided_at: null,
  photo_id: null,
  failed_points: null,
  books: "none" as const,
  books_refused: null,
};

export const PHOTO_ID = "5b0c7a8e-3f1d-4c2b-9a6e-1d2f3a4b5c6d";

export const PIECE = {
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

export const CLAIMS = { claims: [CLAIM], more: false, returns: [PIECE] } satisfies OpsReply<"/api/supplier-claims">;

export async function open(page: Page, extra: Answers = {}): Promise<void> {
  await answer(page, {
    "GET /api/purchase-orders": json(BOOK),
    "GET /api/supplier-claims": json({ claims: [], more: false, returns: [] }),
    ...extra,
  });
  await page.goto("/purchasing");
  await expect(page.getByRole("heading", { level: 1, name: copy.title })).toBeVisible();
}

export const posted = (page: Page, path: string) =>
  page.waitForRequest((request) => request.url().endsWith(path) && request.method() === "POST");

/** Everything the page has sent since: nothing, while a form still lacks something. */
export function sends(page: Page): readonly string[] {
  const urls: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST") urls.push(request.url());
  });
  return urls;
}

/** The form that drafts an order, opened from the page's head. */
export async function newOrder(page: Page) {
  await page.getByRole("button", { name: copy.draft.title }).click();
  return page.getByRole("dialog", { name: copy.draft.title });
}

/** PO-0003 closed short from its button, and answered: the question's own button, which stays where it is refused. */
export async function closeShort(page: Page, close: Locator): Promise<Locator> {
  await close.click();
  const yes = yesTo(page, { title: copy.receive.askClose("PO-0003"), yes: copy.receive.close });
  await yes.click();
  return yes;
}
