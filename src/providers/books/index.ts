// Zoho Books, for the invoices and receipts a client sees in the app
// (docs/decisions/0032-fsm-mirror.md, 0044-payments-mirror.md). Documents are
// read from Books when a client opens one, never copied. Payments Razorpay
// took are recorded here, so Books issues their receipts. Clients become Books
// customers, keyed by our person ID, and the invoices we raise go on Books
// items. Callers use BooksProvider; only src/providers/books/zoho.ts knows
// Books' API.

import type { ZohoBooksSettings } from "../../config/settings.ts";
import { createZohoBooks } from "./zoho.ts";
import { createZohoJournals } from "./zoho-journals.ts";
import type { ZohoRequesterDependencies } from "../zoho-http.ts";
import { createStubBooks } from "./stub.ts";

/** The most pages of 200 items one read of Books' list takes. */
export { BOOKS_ITEM_PAGES } from "./zoho.ts";

export interface BooksInvoice {
  readonly id: string;
  /** Books' own number, e.g. "INV-000041". */
  readonly number: string;
  /** India's calendar date, YYYY-MM-DD. */
  readonly date: string;
  /** In paise. */
  readonly total: number;
  /** In paise: what is still owed on it. */
  readonly balance: number;
  /** Books' status word: draft, sent, paid, void and so on. */
  readonly status: string;
  /** The reference it was raised under: the appointment's ID on one we raised; null for none. */
  readonly reference: string | null;
}

/** Books' calls but payroll's journals, which ./zoho-journals.ts makes on the same client. */
export type BooksButJournals = Omit<BooksProvider, "accounts" | "createAccount" | "findJournal" | "recordJournal">;

/** An account in Books' chart of accounts. */
interface BooksAccount {
  readonly id: string;
  readonly name: string;
  /** Books' type, e.g. expense or other_current_liability. */
  readonly type: string;
}

/** A journal: its lines debit and credit accounts, in paise, and balance. */
export interface NewBooksJournal {
  /** India's date it is booked on. */
  readonly date: string;
  /** What finds it again, e.g. "Payroll 2026-12": a second journal is never made for it. */
  readonly reference: string;
  readonly notes: string;
  readonly lines: readonly {
    readonly accountId: string;
    readonly side: "debit" | "credit";
    readonly paise: number;
    readonly description: string;
  }[];
}

export interface BooksPdf {
  readonly body: ReadableStream<Uint8Array>;
  readonly contentType: "application/pdf";
}

/** A payment taken, to record against the client's customer record in Books. Amounts in paise. */
export interface NewBooksPayment {
  readonly customerId: string;
  /** How the client paid, as Books names it in its payment modes: the receipt prints it. */
  readonly mode: "Razorpay" | "UPI" | "Bank Transfer" | "Cash";
  readonly amount: number;
  /** India's calendar date it was taken. */
  readonly date: string;
  /** Ours, e.g. MM-7KQ3-9F2D: the receipt's reference. */
  readonly reference: string;
  /** For Books' own list: Razorpay's payment ID, or the UPI transaction's reference. The receipt does not print it. */
  readonly description: string;
  /** What the money was for, which the receipt prints as its description of supply. */
  readonly supply: string;
  /**
   * The account it is deposited to: Razorpay's own, which its refunds leave from and its settlements to the bank are
   * transferred out of, so Books holds what Razorpay owes us; null for Books' Undeposited Funds, as a UPI payment.
   */
  readonly depositAccountId: string | null;
}

/**
 * Money given back from a recorded payment, from the account Razorpay holds our money in, or the bank's for a refund
 * paid back by hand. Amounts in paise.
 */
export interface NewBooksRefund {
  readonly amount: number;
  readonly date: string;
  /** Razorpay's refund ID, or the bank's reference marked `manual:`. */
  readonly reference: string;
  readonly description: string;
  readonly fromAccountId: string;
}

/** Money moved between two of our accounts, as Razorpay's settlement to the bank. Amounts in paise. */
export interface NewBooksTransfer {
  readonly fromAccountId: string;
  readonly toAccountId: string;
  readonly amount: number;
  readonly date: string;
  /** The bank's reference for the payout, its UTR, else Razorpay's settlement ID. */
  readonly reference: string;
  readonly description: string;
}

/**
 * The GST a line or an expense carries, by which Books' own tax is found: its rate, and whether it stays within one
 * state, as CGST and SGST (Books' GST group of the rate), or crosses one, as IGST.
 */
export interface BooksGst {
  readonly percent: number;
  readonly intraState: boolean;
}

/** An expense paid out of one of our accounts, as Razorpay's fee taken from a settlement. Amounts in paise. */
export interface NewBooksExpense {
  /** The expense account it is booked to. */
  readonly accountId: string;
  readonly paidThroughAccountId: string;
  /** GST included, where it carries GST. */
  readonly amount: number;
  readonly date: string;
  /** Razorpay's settlement ID. */
  readonly reference: string;
  readonly description: string;
  /**
   * The GST in it, claimed as input credit: the supplier's GSTIN and state, as its tax invoice to us names them, and
   * ours. Null where it carries none, or the supplier's GSTIN is not set, when the whole amount is the expense.
   */
  readonly gst:
    | (BooksGst & { readonly supplierGstin: string; readonly sourceState: string; readonly destinationState: string })
    | null;
}

/** A client as their Books customer holds them. */
export interface NewBooksCustomer {
  /** Ours, kept in the customer's "MM person ID", whose values Books keeps unique: what finds the customer again. */
  readonly personId: string;
  readonly name: string;
  /** E.164. */
  readonly mobile: string;
  readonly email: string | null;
  /**
   * The GST code of the client's state, e.g. HR, their place of contact. Null where the city is not one we know,
   * and while GST is off in Books, which then refuses one.
   */
  readonly stateCode: string | null;
  readonly address: {
    readonly street1: string;
    readonly street2: string | null;
    readonly city: string;
    readonly state: string | null;
    readonly pincode: string;
  } | null;
}

/** An invoice we raise for a visit: its line on the visit's Books item, then those beside it. Amounts in paise. */
export interface NewBooksInvoice {
  readonly customerId: string;
  /** The appointment's ID: what finds the invoice again. */
  readonly reference: string;
  /** India's calendar date, YYYY-MM-DD. */
  readonly date: string;
  /** The GST code of the visit's state; null while GST is off in Books, which then refuses one. */
  readonly placeOfSupply: string | null;
  /** The Books branch of the registration that supplies the visit; null for the organisation's own. */
  readonly branchId: string | null;
  readonly line: {
    readonly itemId: string;
    readonly name: string;
    readonly description: string;
    /** The price book's price on the day, GST included. */
    readonly rate: number;
    /** Taken off the rate, GST included, before Books works out the tax; 0 for none. */
    readonly discount: number;
    /** The GST in the rate; null while GST is off in Books, which then refuses a tax. */
    readonly tax: BooksGst | null;
  };
  /** Each add-on the client kept on the visit, and each custom order fitted at it, a line of its own after the visit's. */
  readonly addOns?: readonly BooksAddOnLine[];
}

/** An add-on's or a custom order's line on a visit's invoice: on no Books item, named and coded itself. In paise, GST included. */
export interface BooksAddOnLine {
  readonly name: string;
  readonly description: string;
  readonly rate: number;
  /** True for a custom order, which is goods; an add-on is a service. */
  readonly goods?: boolean;
  /** The HSN code goods are taxed under, or a service's SAC. */
  readonly gstCode: string;
  /** The GST in the rate; null while GST is off in Books. */
  readonly tax: BooksGst | null;
}

/** An item in Books, which an invoice's line is on. */
export interface BooksItem {
  readonly id: string;
  readonly name: string;
  /** Its selling price, in paise. */
  readonly rate: number;
  readonly active: boolean;
  /** The HSN or SAC code it is taxed under; null for none. */
  readonly gstCode: string | null;
}

/** An item to add, or to write over one. Its rate in paise; a code of null is left as Books has it. */
export interface BooksItemDetails {
  readonly name: string;
  readonly rate: number;
  readonly gstCode: string | null;
}

/** A supplier as Books keeps it: a vendor, found again by its name (docs/decisions/0168-bills-in-books.md). */
export interface NewBooksVendor {
  readonly name: string;
  /** India's GST number; null for a supplier abroad or not registered. */
  readonly gstin: string | null;
  /** ISO 4217: the currency its bills are in. */
  readonly currency: string;
  /** Whether it is in India, which decides its GST treatment. */
  readonly inIndia: boolean;
  /** Whether GST is on in the org: Books refuses a GST treatment while it is off, as for customers. */
  readonly gstOn: boolean;
  readonly email: string | null;
  readonly phone: string | null;
  readonly paymentTermsDays: number;
}

/** A bill as Books holds it. */
export interface BooksBill {
  readonly id: string;
  readonly reference: string | null;
}

/** A receipt's bill: the supplier's invoice, line by line, each on the account its stock code goes to. */
export interface NewBooksBill {
  readonly vendorId: string;
  /** Our receipt's ID, which a bill is looked for by before another is made. */
  readonly reference: string;
  /** The supplier's invoice number, or our receipt's where they gave none. */
  readonly billNumber: string;
  /** India's date it was received, and the day it falls due by the supplier's terms. */
  readonly date: string;
  readonly dueDate: string;
  /** Rupees to one unit of the bill's currency: 1 for rupees. */
  readonly exchangeRate: number;
  /** The bill's currency (ISO 4217), which says how many decimal places its prices' smallest unit has. */
  readonly currency: string;
  readonly lines: readonly {
    readonly description: string;
    readonly accountId: string;
    /** One SKU's price before GST, in the bill's currency, in its smallest unit. */
    readonly unitPrice: number;
    readonly quantity: number;
    /** The GST charged on it, claimed as input credit; null on a bill whose supplier charges none. */
    readonly tax: BooksGst | null;
  }[];
  /** The supplier's GSTIN, and the GST codes of their state and ours; null on a bill whose supplier charges no GST. */
  readonly supply: { readonly gstin: string; readonly source: string; readonly destination: string } | null;
}

/**
 * A claim's credit from its supplier: a vendor credit on the receipt's accounts, found again by our claim's ID
 * (docs/decisions/0171-vendor-credits.md). Books numbers it.
 */
export type NewBooksVendorCredit = Omit<NewBooksBill, "billNumber" | "dueDate"> & {
  /** Our claim's number, as Books numbers no vendor credit itself. */
  readonly creditNumber: string;
};

/** What erasing a customer left: nothing, or a blank, inactive customer a document or payment still names. */
export type BooksErasure = "deleted" | "blanked";

export interface BooksProvider {
  invoice(id: string): Promise<BooksInvoice | null>;
  /**
   * Marks a draft sent, which is what makes it a valid tax invoice
   * (ADR 0056). Only `raiseInvoices` calls it, and only for an invoice it has
   * just raised: an issued invoice can be undone only with a credit note.
   */
  issueInvoice(id: string): Promise<void>;
  /** Null while Books has no such invoice, which the app shows as "Document unavailable". */
  invoicePdf(id: string): Promise<BooksPdf | null>;
  /** The payment Books holds for this customer under our reference; null if it holds none. */
  findPayment(customerId: string, reference: string): Promise<string | null>;
  /** Records a payment; returns Books' ID for it. */
  recordPayment(payment: NewBooksPayment): Promise<string>;
  /** A recorded payment's receipt; null if Books has no such payment. */
  receiptPdf(paymentId: string): Promise<BooksPdf | null>;
  /** Applies a recorded payment, taken in advance, to the visit's invoice. */
  applyToInvoice(paymentId: string, invoiceId: string, amount: number): Promise<void>;
  /** What of a recorded payment is already set against the invoice, in paise; 0 for none of it. */
  appliedToInvoice(paymentId: string, invoiceId: string): Promise<number>;
  /** The refund of a recorded payment Books holds under this reference, Razorpay's refund ID; null if none. */
  findRefund(paymentId: string, reference: string): Promise<string | null>;
  /** Records money given back from a payment; returns Books' ID for the refund. */
  recordRefund(paymentId: string, refund: NewBooksRefund): Promise<string>;
  /** A transfer out of `fromAccountId` under `reference`; null for none. */
  findTransfer(fromAccountId: string, reference: string): Promise<string | null>;
  recordTransfer(transfer: NewBooksTransfer): Promise<string>;
  /** An expense under `reference`; null for none. */
  findExpense(reference: string): Promise<string | null>;
  /** Every account in the chart of accounts. */
  accounts(): Promise<BooksAccount[]>;
  /** Makes an account, e.g. a payable payroll owes; its ID. */
  createAccount(account: {
    readonly name: string;
    readonly type: "other_current_liability" | "expense";
  }): Promise<string>;
  /** The journal recorded under the reference; null for none. */
  findJournal(reference: string): Promise<string | null>;
  /** Records the journal; its ID. */
  recordJournal(journal: NewBooksJournal): Promise<string>;
  recordExpense(expense: NewBooksExpense): Promise<string>;
  /** The person's customer, added, or found by their person ID and brought up to date; Books' ID for it. */
  upsertCustomer(customer: NewBooksCustomer): Promise<string>;
  /** Writes a client's details as they now are over their customer. */
  updateCustomer(customerId: string, customer: NewBooksCustomer): Promise<void>;
  /**
   * The CRM Contact Books' own CRM integration made of the customer (ADR 0110), which an erasure must reach as well;
   * null until it has synced, or where Books has no such customer.
   */
  crmContactOf(customerId: string): Promise<string | null>;
  /**
   * Deletes the customer. Books keeps one a document or payment names, so that one is renamed "Erased client", its
   * contact person, number, e-mail and addresses cleared, and marked inactive. One call, or three for that one.
   */
  eraseCustomer(customerId: string): Promise<BooksErasure>;
  /** The invoice Books holds under our reference, whatever its status; null if it holds none. */
  findInvoice(reference: string): Promise<BooksInvoice | null>;
  /** Raises a draft; answers it with the total Books worked out. */
  createInvoice(invoice: NewBooksInvoice): Promise<BooksInvoice>;
  /** Every item, active or not: one call a page, BOOKS_ITEM_PAGES at most. */
  items(): Promise<BooksItem[]>;
  /** Adds a service item; returns Books' ID for it. */
  createItem(item: BooksItemDetails): Promise<string>;
  updateItem(itemId: string, item: BooksItemDetails): Promise<void>;
  /** The vendor of this name, found or added; Books' ID for it. */
  upsertVendor(vendor: NewBooksVendor): Promise<string>;
  /** The bill Books holds under our reference; null if it holds none. */
  findBill(reference: string): Promise<BooksBill | null>;
  createBill(bill: NewBooksBill): Promise<BooksBill>;
  /** The vendor credit Books holds under our reference; null if it holds none. */
  findVendorCredit(reference: string): Promise<BooksBill | null>;
  createVendorCredit(credit: NewBooksVendorCredit): Promise<BooksBill>;
}

export function createBooksProvider(
  provider: string | undefined,
  settings: ZohoBooksSettings | null,
  deps: ZohoRequesterDependencies,
): BooksProvider {
  if (provider === "zoho" && settings !== null) {
    return { ...createZohoBooks(settings, deps), ...createZohoJournals(settings, deps) };
  }
  if (provider === "stub") return createStubBooks();
  const off = () => Promise.reject(new Error("Books is not connected here (BOOKS_PROVIDER is none)"));
  return {
    invoice: off,
    issueInvoice: off,
    accounts: off,
    createAccount: off,
    findJournal: off,
    recordJournal: off,
    invoicePdf: off,
    findPayment: off,
    recordPayment: off,
    receiptPdf: off,
    applyToInvoice: off,
    appliedToInvoice: off,
    findRefund: off,
    recordRefund: off,
    findTransfer: off,
    recordTransfer: off,
    findExpense: off,
    recordExpense: off,
    upsertCustomer: off,
    updateCustomer: off,
    crmContactOf: off,
    eraseCustomer: off,
    findInvoice: off,
    createInvoice: off,
    items: off,
    createItem: off,
    updateItem: off,
    upsertVendor: off,
    findBill: off,
    createBill: off,
    findVendorCredit: off,
    createVendorCredit: off,
  };
}
