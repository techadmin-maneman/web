// An alert's first words on Tasks (apps/ops/src/tasks/alert-headline.ts): what to do, with the system IDs left to Details.

import { describe, expect, it } from "vitest";
import { ALERT_WORDS } from "../../../src/config/alert-words.ts";
import { alertDrawn, headlineOf } from "../../../apps/ops/src/tasks/alert-headline.ts";

describe("an alert's headline", () => {
  it("is its first sentence, without UUIDs, vendor numbers or Razorpay IDs", () => {
    expect(
      headlineOf(
        "Leave invoice INV-000091 (4242595000000597263) as a draft in Books. Visit b1f78e74-4c55-4fac-b8b1-eff9ebbb6af6.",
      ),
    ).toBe("Leave invoice INV-000091 as a draft in Books.");
    expect(
      headlineOf(
        "Books refused refund 616588bd-1111-4111-8111-111111111111 (Razorpay rfnd_TnFaWt08eJm3cD), saying no.",
      ),
    ).toBe("Books refused refund, saying no.");
    expect(headlineOf("Razorpay 400 BAD_REQUEST_ERROR: amount exceeds maximum amount allowed..")).toBe(
      "Razorpay 400 BAD_REQUEST_ERROR: amount exceeds maximum amount allowed.",
    );
  });

  it("reads whole for the alerts of ad spend, a payout's fee and a one visit's fit", () => {
    const id = "b1f78e74-4c55-4fac-b8b1-eff9ebbb6af6";
    const { ad_spend_unread, payout_fee_unread, payment_link_stopped, invoice_undecided, fit_undone } = ALERT_WORDS;
    expect([
      headlineOf(ad_spend_unread({ account: "Meta", error: "Meta 400 190" })),
      headlineOf(payout_fee_unread({ payout: "setl_TnFaWt08eJm3cD", amount: 450_000, why: "no report" })),
      headlineOf(payment_link_stopped({ visit: id })),
      headlineOf(invoice_undecided({ visit: id })),
      headlineOf(fit_undone({ visit: id })),
    ]).toEqual([
      "Import Meta's ad spend by CSV if this stays open: the ad account has given no figures for six hours.",
      "Record Razorpay's fee on its payout of Rs. 4,500 in Books by hand: its report of the payments in it has not given the fee in two days.",
      "Send the client a payment link from Razorpay's dashboard, if their Payments tab shows neither a payment nor a link for the visit just closed by hand.",
      "Find out what was fitted, then bill the visit in Books by hand: it closed as done with no hair patch recorded, so its client was not asked to pay and it is not invoiced.",
      "Check the hair patch is back in the kit: it was recorded as fitted, but the visit now says no fit today, so nothing will be charged.",
    ]);
  });

  it("reads whole for each way a visit's payment link was not sent", () => {
    const visit = "b1f78e74-4c55-4fac-b8b1-eff9ebbb6af6";
    const { payment_link_not_made, payment_link_refused, payment_link_failed } = ALERT_WORDS;
    const words = [
      payment_link_not_made({ visit, product: "Mane Natural", why: "unpriced" }),
      payment_link_not_made({ visit, product: "Mane Natural", why: "code_changing" }),
      payment_link_refused({ visit, amount: 4_500_000, reason: "Razorpay 400 BAD_REQUEST_ERROR" }),
      payment_link_failed({ visit, times: 3, reason: "timed out" }),
    ];
    expect(words.map((each) => headlineOf(each))).toEqual([
      "Price Mane Natural in the price book, then send the client a payment link from Razorpay's dashboard: the fit has no price for its day.",
      "Send the client a payment link from Razorpay's dashboard for the fit with Mane Natural: a discount code went on or came off each time theirs was written.",
      "Send the client a payment link of Rs. 45,000 from Razorpay's dashboard: Razorpay would not make theirs (Razorpay 400 BAD_REQUEST_ERROR).",
      "Send the client a payment link from Razorpay's dashboard if they are waiting: Razorpay could not be asked for theirs 3 times (timed out).",
    ]);
    for (const each of words) expect(each).toContain(`Use the visit's reference, ${visit}.`);
  });

  it("reads whole for a visit paid another way, its links open or not found, and for a link paid too", () => {
    const visit = "b1f78e74-4c55-4fac-b8b1-eff9ebbb6af6";
    const [id, reason] = ["plink_TnFaWt08eJm3cD", "Razorpay 502"];
    const { paid_elsewhere_link, paid_link_too } = ALERT_WORDS;
    const open = [[{ id }], [{ reference: visit }], [{ reference: "MM-2026-0841" }, { id }]].map((links) =>
      paid_elsewhere_link({ visit, links, reason }),
    );
    expect(open.map((each) => headlineOf(each))).toEqual(
      open.map(
        () =>
          "Cancel any payment link still open for the visit in Razorpay's dashboard, and refund one payment if the " +
          "client paid twice, unless one has gone back already: the visit was paid another way, and Razorpay did not " +
          "confirm that its links are closed (Razorpay 502).",
      ),
    );
    expect(open[2]).toContain(`Links: reference MM-2026-0841, ${id}. Visit ${visit}.`);
    const too = [false, true].map((isPart) => paid_link_too({ visit, link: id, isPart }));
    expect(too.map((each) => headlineOf(each))).toEqual([
      "Refund one payment, unless one has gone back already: the client paid a payment link as well as by UPI.",
      "Refund what the client paid on a payment link, unless it has gone back already: they paid part of the link, and " +
        "the whole price by UPI.",
    ]);
    for (const each of too) expect(each).toContain(`Payment link ${id}. Visit ${visit}.`);
  });

  it("reads whole for a refund that failed, with a client and with none", () => {
    const failed = { refund: "rfnd_TnFaWt08eJm3cD", payment: "pay_TnFaWt08eJm3cE", amount: 50_000 };
    const words = [true, false].map((hasClient) => ALERT_WORDS.refund_failed({ ...failed, hasClient }));
    expect(words.map((each) => headlineOf(each))).toEqual([
      "Send what Payment to refund in Tasks says is left, from Razorpay's dashboard: Razorpay failed a refund of Rs. 500.",
      "Look at the payment's refunds in Razorpay's dashboard, and send again what failed: Razorpay failed a refund of Rs. 500, and no task lists a payment with no client.",
    ]);
    for (const each of words) expect(each).toContain(`Refund ${failed.refund} of payment ${failed.payment}.`);
  });

  it("says of a cancelled visit's waiting refund that the client has not been told", () => {
    const waits = { what: "Rs. 500 for a cancelled visit", payment: "pay_TnFaWt08eJm3cE", about: "Visit visit-1" };
    expect(headlineOf(ALERT_WORDS.refund_waiting({ ...waits, untold: "cancelled" }))).toBe(
      "Do not refund payment by hand: the refund of Rs. 500 for a cancelled visit has waited over an hour, and the client has not been told the visit is cancelled.",
    );
  });

  it("reads whole for a custom order its fit's invoice was sent, or drafted, without", () => {
    const { books_order_left_off, invoice_draft } = ALERT_WORDS;
    const uuid = "6a000000-0000-4000-8000-000000000008";
    const long = "9000000000000412345";
    expect(headlineOf(books_order_left_off({ payment: uuid, order: "CU-0042", invoice: long, books: long }))).toBe(
      "Invoice custom order CU-0042 in Books by hand, and set its payment against it: its fit's invoice was sent without it.",
    );
    const draft = { invoice: `INV-000412 (${long})`, visit: uuid, total: 3_000_000, soldFor: 6_500_000 };
    expect(headlineOf(invoice_draft({ ...draft, held: "price_differs", orders: ["CU-0042"] }))).toBe(
      "Correct invoice INV-000412 in Books to Rs. 65,000, what the visit was sold for with custom order CU-0042: " +
        "it totals Rs. 30,000, so it is held as a draft until it matches.",
    );
  });

  it("reads past the stop of Rs. before an amount, and leaves out a code's own name", () => {
    expect(
      headlineOf("Correct invoice INV-000092 in Books to Rs. 2,200: it was raised at Rs. 2,000. Then send it."),
    ).toBe("Correct invoice INV-000092 in Books to Rs. 2,200: it was raised at Rs. 2,000.");
    expect(headlineOf("Messages failed (link_paid). Replay them.")).toBe("Messages failed.");
  });

  it("is drawn with no line ending in no or not, and its values whole", () => {
    expect(alertDrawn("it is not invoiced: the visit now says no fit today")).toBe(
      "it is not\u00a0invoiced: the visit now says no\u00a0fit today",
    );
    expect(alertDrawn("Nothing was sent: note no. 3. Not paid")).toBe("Nothing was sent: note no. 3. Not\u00a0paid");
    expect(alertDrawn("Asked 3 times for Rs. 45,000, for the visit on Mon 21 Sep 2026")).toBe(
      "Asked 3\u00a0times for Rs.\u00a045,000, for the visit on Mon\u00a021\u00a0Sep\u00a02026",
    );
    expect(alertDrawn("expired on Saturday, 12-Dec-26 10:00:00 PST")).toBe(
      "expired on Saturday, 12-\u2060Dec-\u206026 10:00:00\u00a0PST",
    );
    expect(alertDrawn("Razorpay 400 BAD_REQUEST_ERROR, for 3 visits")).toBe(
      "Razorpay 400 BAD_REQUEST_ERROR, for 3\u00a0visits",
    );
    expect(alertDrawn("Zoho 400 invalid_client_secret, 2 times")).toBe("Zoho 400 invalid_client_secret, 2\u00a0times");
  });

  it("goes on to the end of a vendor's own words in brackets, however many sentences they are", () => {
    const said = "Send it by hand: Meta refused it (the session has expired. The current time is 10:20). It is kept.";
    expect(headlineOf(said)).toBe(
      "Send it by hand: Meta refused it (the session has expired. The current time is 10:20).",
    );
    expect(headlineOf("Meta refused it (the session expired. The time")).toBe(
      "Meta refused it (the session expired. The time",
    );
  });
});
