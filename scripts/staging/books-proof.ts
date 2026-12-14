// Proves the Books provider (src/providers/books/index.ts) against the real org: a customer, an invoice and an item,
// each read back, then the customer erased both ways and the invoice deleted. Every record is named "Staging test".
//
//   node --env-file=.env.books-scripts scripts/staging/books-proof.ts
//
// The file holds ZOHO_BOOKS_CLIENT_ID, ZOHO_BOOKS_CLIENT_SECRET, ZOHO_BOOKS_SCRIPTS_REFRESH_TOKEN (the scripts' own:
// scripts/lib/zoho-script-token.ts), ZOHO_BOOKS_ACCOUNTS_HOST, ZOHO_BOOKS_API_HOST and ZOHO_BOOKS_ORG_ID. No secret is
// printed. A run makes about 20 of the 2,000 calls a day Books allows the org, which staging and production share.
//
// The scripts' scopes cannot delete an item, so every run reuses one, "Staging test: proof item", and leaves it.

import { parseArgs } from "node:util";
import { NO_GST } from "../../src/config/gst.ts";
import type { ZohoBooksSettings } from "../../src/config/settings.ts";
import { indiaDate } from "../../src/lib/india-time.ts";
import { createBooksProvider, type NewBooksCustomer } from "../../src/providers/books/index.ts";
import { createZohoRequester, ZohoError } from "../../src/providers/zoho-http.ts";
import { callLogger, tokenTable } from "../lib/zoho-script-deps.ts";
import { requiredEnv } from "../lib/zoho-script-client.ts";
import { refreshTokenForScript } from "../lib/zoho-script-token.ts";

// --use-worker-token is read by refreshTokenForScript; it is named here so the parser takes it.
parseArgs({ options: { "use-worker-token": { type: "boolean", default: false } } });

const PROOF_ITEM = "Staging test: proof item";

const settings: ZohoBooksSettings = {
  clientId: requiredEnv("ZOHO_BOOKS_CLIENT_ID"),
  clientSecret: requiredEnv("ZOHO_BOOKS_CLIENT_SECRET"),
  refreshToken: refreshTokenForScript("books"),
  accountsHost: requiredEnv("ZOHO_BOOKS_ACCOUNTS_HOST"),
  apiHost: requiredEnv("ZOHO_BOOKS_API_HOST"),
  orgId: requiredEnv("ZOHO_BOOKS_ORG_ID"),
  expense: null,
  refundAccountId: null,
  bankAccountId: null,
  gatewayFeesAccountId: null,
  gateway: null,
  itemPush: false,
  billAccounts: null,
  gst: NO_GST,
};

/** Each call the provider made, by step and status, for the record. */
const callsMade: string[] = [];
const deps = { db: tokenTable(), fetch: globalThis.fetch, now: () => new Date(), log: callLogger(callsMade) };
const books = createBooksProvider("zoho", settings, deps);
const request = createZohoRequester("books", settings, deps);
const org = `organization_id=${encodeURIComponent(settings.orgId)}`;

function check(what: string, passed: boolean, detail: string): void {
  console.log(`${passed ? "PASS" : "FAIL"}  ${what}: ${detail}`);
  if (!passed) process.exitCode = 1;
}

/** The customer as Books now holds it, read past the provider; null once it is deleted. */
async function readCustomer(customerId: string) {
  try {
    const response = await request("read_customer", `/books/v3/contacts/${customerId}?${org}`);
    const { contact } = await response.json<{
      contact: { contact_name: string; status: string; mobile: string; contact_persons: unknown[] };
    }>();
    return contact;
  } catch (error) {
    if (error instanceof ZohoError && error.status === 404) return null;
    throw error;
  }
}

/** The item every run reuses, made by the first, and its rate now. */
async function proofItem(): Promise<{ id: string; rate: number }> {
  const held = (await books.items()).find((item) => item.name === PROOF_ITEM);
  if (held !== undefined) return held;
  return { id: await books.createItem({ name: PROOF_ITEM, rate: 200_000, gstCode: null }), rate: 200_000 };
}

const reference = `staging-proof-${crypto.randomUUID()}`;
const mobile = `+919${String(Math.floor(Math.random() * 1e9)).padStart(9, "0")}`;
const address = {
  street1: "Flat 1, Staging test",
  street2: null,
  city: "Gurgaon",
  state: "Haryana",
  pincode: "122002",
};
const customer: NewBooksCustomer = {
  personId: crypto.randomUUID(),
  name: "Staging test",
  mobile,
  email: null,
  stateCode: null,
  address,
};

let customerId: string | null = null;
let invoiceId: string | null = null;

async function deleteInvoice(id: string): Promise<void> {
  await request("delete_invoice", `/books/v3/invoices/${id}?${org}`, { method: "DELETE" });
}

try {
  customerId = await books.upsertCustomer(customer);
  check("customer added under its person ID", customerId !== "", customerId);
  const again = await books.upsertCustomer({ ...customer, address: { ...address, street1: "Flat 2, Staging test" } });
  check("the same person ID finds the same customer", again === customerId, again);

  const newMobile = `+919${String(Math.floor(Math.random() * 1e9)).padStart(9, "0")}`;
  await books.updateCustomer(customerId, { ...customer, mobile: newMobile });
  check("a new number is written over it", (await readCustomer(customerId))?.mobile === newMobile, "read back");

  // GST is on in the org (docs/decisions/0274-gst-on.md): a client's customer takes a place of contact.
  try {
    await books.upsertCustomer({ ...customer, stateCode: "DL" });
    check("a place of contact is taken now GST is on", true, "DL");
  } catch (error) {
    const code = error instanceof ZohoError ? error.code : String(error);
    check("a place of contact is taken now GST is on", false, `refused, code ${code}`);
  }

  const { id: itemId, rate: rateBefore } = await proofItem();
  const rate = rateBefore === 200_000 ? 250_000 : 200_000;
  await books.updateItem(itemId, { name: PROOF_ITEM, rate, gstCode: null });
  const item = (await books.items()).find((each) => each.id === itemId);
  const moved = `${itemId} from ${String(rateBefore)} to ${String(item?.rate)} paise`;
  check("a new rate is written over the proof item", item?.rate === rate, moved);

  check("no invoice under a new reference", (await books.findInvoice(reference)) === null, reference);
  const line = {
    itemId,
    name: "Staging test: first fit",
    description: "Staging test",
    rate: 200_000,
    discount: 15_000,
    // GST is on in the org, which refuses a line with no tax: 18% within Delhi, where it is registered.
    tax: { percent: 18, intraState: true },
  };
  const date = indiaDate(new Date());
  const invoice = await books.createInvoice({ customerId, reference, date, placeOfSupply: "DL", branchId: null, line });
  invoiceId = invoice.id;
  // Books takes a discount before tax and adds the line's 18% to it: ₹2,000 less ₹177.
  const total = `${invoice.number} ${invoice.status}`;
  check("a draft for ₹2,000 less ₹150 before GST totals ₹1,823", invoice.total === 182_300, total);
  const found = await books.findInvoice(reference);
  check("the invoice is found by its reference", found?.id === invoice.id, String(found?.number));

  const kept = await books.eraseCustomer(customerId);
  const blanked = await readCustomer(customerId);
  const blank = blanked?.contact_name === "Erased client" && blanked.mobile === "" && blanked.status === "inactive";
  check("a customer an invoice names is blanked and inactive", kept === "blanked" && blank, kept);

  await deleteInvoice(invoice.id);
  invoiceId = null;
  const gone = await books.eraseCustomer(customerId);
  check("with no invoice left, it is deleted", gone === "deleted" && (await readCustomer(customerId)) === null, gone);
  customerId = null;
} finally {
  if (invoiceId !== null) await deleteInvoice(invoiceId);
  if (customerId !== null) await books.eraseCustomer(customerId);
  console.log(`\nCalls made: ${callsMade.join(", ")}`);
}
