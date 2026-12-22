// Payments and refunds recorded in Books, where the pass makes each client's Books customer itself. Every name and
// number here is made up.

import { aRefund, anAdvance } from "../fixtures/index.ts";
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { createAlertOnce, createResolveAlert } from "../../../src/domain/platform/alerts.ts";
import { syncBooks, type BooksSyncSummary } from "../../../src/domain/books/books-sync.ts";
import { settledByHand, type BooksSyncOptions } from "../../../src/domain/books/books-pass.ts";
import { createCallBudget, type CallBudget } from "../../../src/lib/call-budget.ts";
import { createLogger } from "../../../src/log.ts";
import { type BooksProvider } from "../../../src/providers/books/index.ts";
import { createStubBooks, type StubBooks } from "../../../src/providers/books/stub.ts";
import { ZohoError } from "../../../src/providers/zoho-http.ts";
import { captureLogs, NOW } from "../helpers.ts";
import { RECHECK_AFTER_MS } from "../../../src/domain/books/vendor-pass.ts";
import {
  PERSON,
  VISIT,
  PAYMENT,
  optionsFor,
  PAYMENTS_TAB,
  payment,
  later,
  openAlerts,
  bothLooking,
  did,
  SECOND,
  secondPayment,
} from "./books-sync-fixtures.ts";

const REFUND = "55555555-5555-4555-8555-555555555555";

/** Where Razorpay's settlements post, the bank's account among them. */
const ACCOUNTS = { razorpay: "acct-razorpay", bank: "acct-kotak", fees: "acct-fees", feesGst: null };

/** Books' refusal kept on the refund, in its words. */
const refused = () =>
  env.DB.prepare("SELECT books_refused FROM refunds WHERE id = ?1").bind(REFUND).first<string | null>("books_refused");

/** What the pass told ops. */
let told: string[];

function depsFor(books: BooksProvider, now: Date) {
  const alert = (message: string) => {
    told.push(message);
    return Promise.resolve();
  };
  const alertOnce = createAlertOnce({ db: env.DB, alert, now: () => now, environment: "local", log: createLogger() });
  const resolveAlert = createResolveAlert({ db: env.DB, now: () => now });
  return { books, alertOnce, resolveAlert };
}

/** One pass. The client's Books customer is `booksCustomerId`, the one an earlier pass kept on them; null for none yet. */
async function pass(
  books: BooksProvider,
  booksCustomerId: string | null,
  now = NOW,
  overrides: Partial<BooksSyncOptions> = {},
  budget: CallBudget = createCallBudget(Infinity),
): Promise<BooksSyncSummary> {
  if (booksCustomerId !== null) {
    await env.DB.prepare("UPDATE people SET books_customer_id = ?1 WHERE id = ?2 AND books_customer_id IS NULL")
      .bind(booksCustomerId, PERSON)
      .run();
  }
  return syncBooks({
    db: env.DB,
    deps: depsFor(books, now),
    options: optionsFor(overrides),
    now,
    log: createLogger(),
    budget,
  });
}

beforeEach(async () => {
  told = [];
  await env.DB.prepare(
    "INSERT INTO people (id, created_at, mobile_e164, name) VALUES (?1, ?2, '+919810000001', 'Rohit Malhotra')",
  )
    .bind(PERSON, NOW.toISOString())
    .run();
  await env.DB.prepare(
    `INSERT INTO appointments (id, fsm_id, person_id, type, status, window_start, window_end, synced_at, service_city)
     VALUES (?1, ?1, ?2, 'first_fit', 'scheduled', '2026-09-25T04:30:00.000Z', '2026-09-25T07:30:00.000Z', ?3,
       'Gurgaon')`,
  )
    .bind(VISIT, PERSON, NOW.toISOString())
    .run();
});

describe("payments and refunds", () => {
  describe("recording refunds", () => {
    async function refund(status: "created" | "processed") {
      await env.DB.prepare(
        `INSERT INTO refunds (id, payment_id, razorpay_refund_id, amount, status, speed, created_at, processed_at,
           updated_at)
         VALUES (?1, ?2, 'rfnd_test7', 3000000, ?3, 'normal', ?4, ?5, ?4)`,
      )
        .bind(
          REFUND,
          PAYMENT,
          status,
          "2026-09-20T21:00:00.000Z",
          status === "processed" ? "2026-09-21T05:00:00Z" : null,
        )
        .run();
    }

    const refundId = () =>
      env.DB.prepare("SELECT books_refund_id FROM refunds WHERE id = ?1")
        .bind(REFUND)
        .first<{ books_refund_id: string | null }>();

    it("records a processed refund of a recorded payment, from the refund account, once", async () => {
      await payment();
      await refund("processed");
      const books = createStubBooks();
      expect(await pass(books, "books-customer-9")).toEqual(did({ recorded: 1, refunded: 1 }));
      expect(books.made.refunds).toEqual([
        {
          paymentId: expect.stringMatching(/^stub-payment-/) as string,
          amount: 3000000,
          date: "2026-09-21",
          reference: "rfnd_test7",
          description: "Staging test: Razorpay refund rfnd_test7",
          fromAccountId: "bank-7",
        },
      ]);
      expect((await refundId())?.books_refund_id).toMatch(/^stub-refund-/);

      await pass(books, "books-customer-9", later(RECHECK_AFTER_MS * 2));
      expect(books.made.refunds).toHaveLength(1);
    });

    it.each([
      { of: "before any fit", fit: null },
      { of: "of a fit cancelled", fit: VISIT },
    ])("refunds the client's advance $of from its own payment in Books, set against no invoice", async ({ fit }) => {
      await env.DB.prepare("UPDATE appointments SET status = 'cancelled' WHERE id = ?1").bind(VISIT).run();
      const { payment: advance } = await anAdvance(
        { person_id: PERSON, fit_id: fit },
        { captured_at: "2026-09-20T20:00:00.000Z", status: "refunded", refunded_amount: 600_000 },
      );
      const back = {
        payment_id: advance.id ?? "",
        amount: 600_000,
        status: "processed",
        processed_at: NOW.toISOString(),
      };
      await aRefund(back);
      const books = createStubBooks();
      expect(await pass(books, "books-customer-9")).toEqual(did({ recorded: 1, refunded: 1 }));
      expect(books.made.refunds).toEqual([expect.objectContaining({ amount: 600_000 })]);
      expect(books.made.applied).toEqual([]);
      expect(told).toEqual([]);
    });

    it("finds by Razorpay's refund ID a refund Books recorded whose answer never came, rather than recording it twice", async () => {
      await payment();
      await refund("processed");
      const books = createStubBooks();
      books.loseAnswer("recordRefund");
      await pass(books, "books-customer-9");
      expect((await refundId())?.books_refund_id).toBeNull();

      await pass(books, "books-customer-9", later(RECHECK_AFTER_MS * 2));
      expect(books.made.refunds).toHaveLength(1);
      const recorded = books.made.refunds[0];
      expect((await refundId())?.books_refund_id).toBe(await books.findRefund(recorded?.paymentId ?? "", "rfnd_test7"));
    });

    describe("of a payment recorded in Books by hand, with no client", () => {
      const SETTLE = "UPDATE payments SET person_id = NULL, books_settled_at = ?1";
      const WORDS =
        "Record the refund of Rs. 30,000 of payment MM-2026-0841 in Books by hand, as the payment was: " +
        `Razorpay rfnd_test7. Refund ${REFUND}.`;

      /** Finance mark the refund's task done, as the console does. */
      const done = async (at: Date) => {
        const settled = settledByHand(env.DB, `books_refund_no_client:${REFUND}`, at);
        if (settled === null) throw new Error("Done keeps nothing on the refund");
        await env.DB.batch([settled, env.DB.prepare("UPDATE alerts SET resolved_at = ?1").bind(at.toISOString())]);
      };

      it("gives Finance one task, however often the job looks, until they mark it done", async () => {
        await payment();
        await env.DB.prepare(SETTLE).bind(NOW.toISOString()).run();
        await refund("processed");
        const books = createStubBooks();
        await pass(books, null, NOW, { refundAccountId: null });
        await pass(books, null, later(RECHECK_AFTER_MS * 2));
        expect(told).toEqual([expect.stringContaining(WORDS)]);
        await done(later(RECHECK_AFTER_MS * 3));
        await pass(books, null, later(RECHECK_AFTER_MS * 4));
        expect(told).toHaveLength(1);
        expect(books.made.refunds).toEqual([]);
      });

      it("gives them one for an erased client's too", async () => {
        await payment();
        await env.DB.batch([
          env.DB.prepare("UPDATE payments SET books_settled_at = ?1").bind(NOW.toISOString()),
          env.DB.prepare("UPDATE people SET erased_at = ?1, name = ''").bind(NOW.toISOString()),
        ]);
        await refund("processed");
        await pass(createStubBooks(), null);
        expect(told).toEqual([expect.stringContaining(WORDS)]);
      });

      it("gives none for one its payment's own task named", async () => {
        await payment();
        await env.DB.prepare("UPDATE payments SET person_id = NULL, refunded_amount = 3000000").run();
        await refund("processed");
        await pass(createStubBooks(), null);
        await env.DB.batch([
          env.DB.prepare(SETTLE).bind(NOW.toISOString()),
          env.DB.prepare("UPDATE alerts SET resolved_at = ?1").bind(NOW.toISOString()),
        ]);
        await pass(createStubBooks(), null, later(RECHECK_AFTER_MS * 2));
        expect(told).toEqual([expect.stringContaining("Rs. 30,000 of it was refunded.")]);
      });

      it("gives none for one that came back as the job ran, which its payment's own task named", async () => {
        await payment();
        await env.DB.prepare("UPDATE payments SET person_id = NULL, refunded_amount = 3000000").run();
        await refund("processed");
        await env.DB.prepare("UPDATE refunds SET processed_at = ?1").bind(later(1000).toISOString()).run();
        await pass(createStubBooks(), null);
        await env.DB.batch([
          env.DB.prepare(SETTLE).bind(NOW.toISOString()),
          env.DB.prepare("UPDATE alerts SET resolved_at = ?1").bind(NOW.toISOString()),
        ]);
        await pass(createStubBooks(), null, later(RECHECK_AFTER_MS * 2));
        expect(told).toEqual([expect.stringContaining("Rs. 30,000 of it was refunded.")]);
      });
    });

    it("records none until Razorpay has processed it, or while no refund account is set", async () => {
      await payment();
      await refund("created");
      const books = createStubBooks();
      await pass(books, "books-customer-9");
      expect(books.made.refunds).toEqual([]);

      await env.DB.prepare("UPDATE refunds SET status = 'processed' WHERE id = ?1").bind(REFUND).run();
      await pass(books, "books-customer-9", NOW, { refundAccountId: null });
      expect(books.made.refunds).toEqual([]);
    });

    it("logs a refund Books refuses, and waits an hour to try again", async () => {
      await payment();
      await refund("processed");
      let refusing = true;
      const stub = createStubBooks();
      const books = {
        ...stub,
        recordRefund: (paymentId: string, details: Parameters<StubBooks["recordRefund"]>[1]) =>
          refusing
            ? Promise.reject(new ZohoError(400, "1", "Involved account types are not applicable"))
            : stub.recordRefund(paymentId, details),
      };
      const logs = captureLogs();
      await pass(books, "books-customer-9");
      expect(logs.lines()).toContainEqual(expect.objectContaining({ event: "books_refund_refused", status: 400 }));
      expect(told).toEqual([
        `Books refused refund ${REFUND} (Razorpay rfnd_test7), saying "Involved account types are not applicable". It is asked again every hour. ${PAYMENTS_TAB}`,
      ]);
      expect(await refused()).toBe("Involved account types are not applicable");

      refusing = false;
      await pass(books, "books-customer-9", later(RECHECK_AFTER_MS / 2));
      expect(books.made.refunds).toEqual([]);
      await pass(books, "books-customer-9", later(RECHECK_AFTER_MS + 1000));
      expect(books.made.refunds).toHaveLength(1);
      expect(await openAlerts()).toEqual({ n: 0 });
      expect(await refused()).toBeNull();
    });

    it("records a refund once when two passes run at the same time", async () => {
      await payment();
      await refund("processed");
      const stub = createStubBooks();
      await pass(stub, "books-customer-9", NOW, { refundAccountId: null });
      const looked = bothLooking();
      const books = {
        ...stub,
        findRefund: async (paymentId: string, reference: string) => {
          await looked.wait();
          return stub.findRefund(paymentId, reference);
        },
      };
      await Promise.all([pass(books, "books-customer-9"), pass(books, "books-customer-9")]);
      expect(looked.times()).toBe(1);
      expect(stub.made.refunds).toHaveLength(1);
    });

    it("tells ops to settle by hand a payment refunded in part with nothing kept, once its refund is in Books", async () => {
      await payment("partially_refunded");
      await env.DB.prepare("UPDATE payments SET refunded_amount = 1000000 WHERE id = ?1").bind(PAYMENT).run();
      await refund("processed");
      await env.DB.prepare("UPDATE refunds SET amount = 1000000 WHERE id = ?1").bind(REFUND).run();
      const books = createStubBooks();
      await pass(books, "books-customer-9");
      expect(books.made.refunds).toHaveLength(1);
      expect(told).toEqual([
        expect.stringMatching(
          new RegExp(
            `^Settle payment ${PAYMENT} in Books by hand: it was refunded in part, so the sync sets the Rs\\. 20,000 ` +
              "left against no invoice\\. Set it against its invoice, refund it, or keep it as the client's credit\\. " +
              "Books payment stub-payment-",
          ),
        ) as string,
      ]);
      expect(told[0]).toContain(PAYMENTS_TAB);
      // Settled and marked done, then more of it refunded: it waits on ops again.
      await env.DB.batch([
        env.DB.prepare("UPDATE payments SET books_settled_at = ?1, refunded_amount = 1500000").bind(NOW.toISOString()),
        env.DB.prepare("UPDATE alerts SET resolved_at = ?1").bind(NOW.toISOString()),
        env.DB.prepare(
          `INSERT INTO refunds (id, payment_id, razorpay_refund_id, amount, status, speed, created_at, processed_at,
             updated_at) VALUES ('refund-more', ?1, 'rfnd_more', 500000, 'processed', 'normal', ?2, ?2, ?2)`,
        ).bind(PAYMENT, NOW.toISOString()),
      ]);
      await pass(books, "books-customer-9", later(RECHECK_AFTER_MS / 2));
      expect(told).toHaveLength(2);
      expect(told[1]).toContain("sets the Rs. 15,000 left");
      expect(await env.DB.prepare("SELECT books_settled_at FROM payments").first("books_settled_at")).toBeNull();
      // Its refund in full closes it, as any payment's left to ops does.
      await env.DB.prepare("UPDATE payments SET refunded_amount = amount, status = 'refunded' WHERE id = ?1")
        .bind(PAYMENT)
        .run();
      await pass(books, "books-customer-9", later(RECHECK_AFTER_MS * 2));
      expect(await openAlerts()).toEqual({ n: 0 });
    });
  });

  describe("money taken and given back by hand", () => {
    /** The second payment, recorded by hand as having come `method`, with the bank's reference UTR4471. */
    async function paidByHand(method: "upi" | "bank_transfer" | "cash") {
      await secondPayment();
      await env.DB.prepare("UPDATE payments SET razorpay_payment_id = 'manual:UTR4471', method = ?1 WHERE id = ?2")
        .bind(method, SECOND)
        .run();
    }

    /** A processed refund of `paymentId`, `minutes` after the first, paid back as `refundId`. */
    async function refundOf(paymentId: string, refundId: string, minutes: number) {
      const at = new Date(Date.parse("2026-09-20T21:00:00.000Z") + minutes * 60_000).toISOString();
      await env.DB.prepare(
        `INSERT INTO refunds (id, payment_id, razorpay_refund_id, amount, status, speed, created_at, processed_at,
           updated_at)
         VALUES (?1, ?2, ?3, 100000, 'processed', 'normal', ?4, ?4, ?4)`,
      )
        .bind(crypto.randomUUID(), paymentId, refundId, at)
        .run();
    }

    it.each([
      ["upi", "UPI"],
      ["bank_transfer", "Bank Transfer"],
      ["cash", "Cash"],
    ] as const)(
      "records a payment taken by hand as %s in Books as %s, kept in no Razorpay account",
      async (method, mode) => {
        await paidByHand(method);
        const books = createStubBooks();
        await pass(books, "books-customer-9");
        expect(books.made.payments.find((made) => made.reference === "MM-2026-0842")).toEqual(
          expect.objectContaining({
            mode,
            description: `Staging test: ${mode} payment UTR4471`,
            depositAccountId: null,
          }),
        );
      },
    );

    it("records a refund paid back by hand from the bank's account, under the bank's reference", async () => {
      await paidByHand("bank_transfer");
      await refundOf(SECOND, "manual:NEFT9902", 0);
      const books = createStubBooks();
      expect(await pass(books, "books-customer-9", NOW, { settlementAccounts: ACCOUNTS })).toEqual(
        did({ recorded: 1, refunded: 1 }),
      );
      expect(books.made.refunds).toEqual([
        expect.objectContaining({
          amount: 100000,
          reference: "manual:NEFT9902",
          description: "Staging test: Bank refund NEFT9902",
          fromAccountId: "acct-kotak",
        }),
      ]);
    });

    it("leaves refunds paid back by hand out while Books has no bank account, so Razorpay's still go", async () => {
      await payment();
      await paidByHand("cash");
      for (let n = 1; n <= 6; n += 1) await refundOf(SECOND, `manual:NEFT990${String(n)}`, n);
      await refundOf(PAYMENT, "rfnd_test8", 10);
      const books = createStubBooks();
      expect(await pass(books, "books-customer-9")).toEqual(did({ recorded: 2, refunded: 1 }));
      expect(books.made.refunds.map((made) => made.reference)).toEqual(["rfnd_test8"]);
      const unclaimed = await env.DB.prepare(
        "SELECT COUNT(*) AS n FROM refunds WHERE razorpay_refund_id LIKE 'manual:%' AND books_checked_at IS NULL",
      ).first<{ n: number }>();
      expect(unclaimed?.n).toBe(6);

      await pass(books, "books-customer-9", later(RECHECK_AFTER_MS * 2), { settlementAccounts: ACCOUNTS });
      await pass(books, "books-customer-9", later(RECHECK_AFTER_MS * 4), { settlementAccounts: ACCOUNTS });
      expect(books.made.refunds).toHaveLength(7);
    });
  });
});
