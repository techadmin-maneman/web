# Razorpay

Part of the [runbook](../runbook.md), whose opening says how its commands are written.

Razorpay is the record of money. We learn of each payment and refund from its webhook (ADR 0044). Where the webhook misses a payment, the cron's `razorpay_catch_up` job reads it from Razorpay (below). Production takes every payment through Razorpay's live account (ADR 0257). In an outage of booking, set `SELF_SERVE_BOOKING` to `"false"` and `OUTAGE_REQUESTS_ONLY` to `"true"` in production's vars: clients then ask for a time and ops confirm it, still paid by a Razorpay link; the Worker refuses self-serve booking off without it.

## Razorpay's webhook is not arriving

Symptoms: the alert "Payment … reached us only when we asked Razorpay" (key `razorpay_payment_unheard:<payment ID>`), or `razorpay_payment_unheard` in Workers Logs. Clients who pay wait longer than they should for their booking to confirm.

The cron's `razorpay_catch_up` job, every quarter hour, asks Razorpay about each payment the webhook may have missed:

- a hold paid at Checkout and never confirmed, from a quarter hour after its grace ended until three days after it ran out;
- a hold ops sent a payment link for, from an hour after it was made until three days after it ran out;
- a one visit's payment link, from an hour after it was sent until a week after it was made.

Each is asked about at most once an hour; holds and links take turns while the run's calls last, so a long list waits a few runs. A payment found is recorded as the webhook would have recorded it, and its hold is booked, or refunded in full if Razorpay made the payment after the hold and its grace ran out (ADR 0068). Ops get one alert per payment. Close it once the cause below is put right. "Booking … is paid for, but could not be booked or refunded" (key `razorpay_catch_up_not_booked:<hold ID>`) is a found payment that needs ops: book the visit for the client from the console, or refund the payment once in Razorpay's dashboard.

To see how far the webhook is behind:

```sql
SELECT event, COUNT(*) AS events, MAX(received_at) AS last FROM razorpay_events GROUP BY event;
SELECT id, person_id, razorpay_order_id, payment_checked_at FROM slot_holds
WHERE razorpay_order_id IS NOT NULL AND confirmed_at IS NULL AND created_at > '<since, ISO>' ORDER BY created_at;
```

The second lists the holds whose Checkout opened and whose payment we have not heard of, and when the cron last asked Razorpay about each.

The cause, from Workers Logs:

- the route answers 404: `RAZORPAY_WEBHOOK_SECRET` is not set on the Worker (step 11c, point 2);
- `razorpay_hook_unauthorized`: the secret in Razorpay's webhook is not the Worker's;
- nothing at all: Razorpay is not calling. The webhook is disabled (Razorpay disables one that has failed for 24 hours, and e-mails the account), its URL is wrong, it is set up in the other mode from the keys (test or live), or, on staging, Access is stopping `/api/hooks/` (step 12, point 3);
- `razorpay_hook_refund_early`, answered 409: a refund came before its payment, in an event that does not carry the payment. Razorpay sends it again; nothing is wrong.

Put the cause right, and re-enable the webhook in Razorpay's dashboard if it was disabled. Razorpay retries a delivery that failed for 24 hours. A capture that arrives late is judged by Razorpay's own time: paid within the hold's ten minutes and its two minutes' grace, the visit is booked; if the time has gone to another client meanwhile, the payment is refunded in full (ADR 0068). A payment the cron recorded first is not recorded again when its webhook arrives.

A payment older than the cron looks (a hold three days past, a one visit's link a week old) is not found by it: look it up in Razorpay's dashboard, and refund it there, then ask the client to book again. That refund's own event carries the payment, so both are recorded then, nothing is booked for it, and ops get one alert per payment ("Payment … was refunded in Razorpay before we heard it was paid", key `razorpay_refund_unheard:<payment ID>`). Close it once the client has been told. The same alert for a refund no one here made means the webhook is missing payments: work through this section.

## A payment link

A consultation and fit in one visit is paid by the link its close makes (ADR 0105), and a paid visit ops book in the console by the link the booking makes. Razorpay texts the link to the client, with reminders. On staging it texts only a number on `MESSAGING_ALLOWLIST`: for any other number the link is made but not texted, the Worker logs `payment_link_not_texted`, and the link is on the client's Payments tab to send by hand.

A one visit's link takes payment until midnight in India at the end of the day it was sent (half an hour at least), since the one visit is paid the same day, or of the days after it ops allow in Settings (Payment links); a console booking's closes with its hold. A one visit's link that closed unpaid stays on Tasks as "link closed unpaid", and reads "Closed unpaid" on the client's Payments tab.

The Worker cancels a link at Razorpay when the client is erased, when the visit is paid by another link, such as one you made by hand, when it is recorded as paid by UPI, and when a visit changed from a demo can't be serviced. One Razorpay will not cancel raises an alert with the link's ID (`erased_link:<link>`, `paid_elsewhere_link:<link>` or `unserviced_link:<link>`), or, for a visit that can't be serviced whose link Razorpay could not say it had made, with its reference (`unserviced_link:<reference>`). For a visit paid by UPI it closes every link under the visit, those made by hand too, tries again every 5 minutes, and closes its own alert (`paid_elsewhere_link:<visit>`) once they are shut. A link that can't be serviced and shows as paid needs nothing: its payment goes back by itself.

By hand, in Razorpay's dashboard, under Payment Links:

- **A new link** for a one visit whose link closed unpaid or was never made: create a payment link for the amount on the Tasks line, with the visit's ID as its reference. Its payment finds the visit.
- **Cancel a link** that should no longer take payment, for a wrong price or a visit settled another way: find it by its reference (`MM-…`) and cancel it. For a one visit, then send the right one as above.
- **Paid twice:** if the client paid two links for one visit, or a link and by UPI, refund one of the payments. Look first whether one has gone back: what you send back by UPI is not recorded here.
- **Paid in part:** a link made by hand may allow it. Razorpay does not cancel a link paid in part, so if the visit was then paid by UPI, refund the part and ask the client not to pay the rest. You are told again if they do.

## A refund that failed

"The refund of Rs. _n_ for visit _id_ … failed" (`cancel_refund_failed` for a cancel, the client's or ops', `no_show_refund_failed` for a no-show's waiver, charge or dispute). Nothing tries it again. In Razorpay's dashboard, find the payment the alert names, check it shows no refund of that amount, refund it once, and close the alert. The refund's webhook records it, and the client's Payments tab shows it.

"Booking _id_ owes back payment _id_ …" (`hold_refund_failed`): a payment made too late, or for a hold already let go, that Razorpay would not refund. One still held is asked for again every half hour; once it is let go nothing tries it again, and Tasks lists it under "Payment to refund" until another refund of the payment is made. Refund the sum the alert names once from Razorpay's dashboard, then close the alert; where it says Razorpay did not answer, check first that no refund of it shows.

"… Razorpay failed a refund of Rs. _n_ …" (`refund_failed`): a refund Razorpay accepted and then failed; the client's app says their refund is being redone. Nothing tries it again, but for two that failed before what they paid for was called off: a fit's advance, when the fit is cancelled, and an add-on paid by its own link, when it comes off its visit or the visit can't be serviced. Each then goes back once more by itself, all that is left of it; one that fails after that is not tried again. Tasks lists the payment under "Payment to refund" until as much has been sent as failed. The alert says which refund failed, never how much is still to send, and stays until it is closed by hand.

- **A task lists the payment:** refund what it says is left, once however many alerts name the payment, then close them. After a refund smaller than the one that failed, the task and the client's app say what is left: send the rest, or, where the client has agreed to less, close the task with why.
- **No task lists it:** send nothing yet. Look with all cities chosen, on the Snoozed tab too, and press "Show them" where lapsed tasks are left out. A cancel's or a no-show's is listed once our own record of its refund settles, so leave the alert open and look again within the hour.
- **Still none:** look at the payment's refunds in Razorpay's dashboard, and at Done in Tasks, which opens on "Last 7 days": choose the days since it failed. A task closed for less reads "Closed by hand" there. Where all that failed has been sent since, or Done shows the task closed for less, close the alert and send nothing. Otherwise leave the alert open, and ask Finance before anything is sent.
- **The payment has no client:** no task ever lists it, and its alert says so. In Razorpay's dashboard, look for a refund sent since for each one that failed: one sent makes good only one that failed, and a second try that failed too is the same debt, not another. Send only what has none, then close the alert. Where it is unclear which is still owed, send nothing, leave the alert open and ask Finance.

A payment partly refunded in Razorpay's dashboard, whose hold is then given back, has the rest refunded with it.

## A refund that waits

A refund the system owes waits while another of the same payment is being asked for, or had no answer in the last two minutes (ADR 0100). So does one whose Worker stopped before it was sent. None of these is an alert at first: the cron's `cancel_refunds` job asks for each again every quarter of an hour, under its own receipt, until it is sent or left to Finance. A cancel's is kept on `visit_changes`, a no-show ruling's on `no_show_refunds`, and an add-on's, a cancelled fit's advance and a visit closed with its work not done on `refunds_owed`. The log says `cancel_refunds_settled`, `no_show_refunds_settled` or `refunds_owed_settled`.

"Do not refund … by hand" (`refund_waiting:<refund>`): one has waited over an hour. It is still asked for, so a refund by hand could make it twice. The alert closes itself once the refund is sent or left to Finance. Where it says the client has not been told the visit is cancelled, or the decision on their no-show, that message goes then too. Still open the next day, look in the log for `owed_refund_left`, `cancel_refund_owed` or `no_show_refund_left_owed`, which say why each run could not send it.

One that may have been asked for before, and is then refused, is told as "may have been made": refund it by hand only if the payment shows no refund of that amount.

## A payout's fee is not read

Symptoms: the alert "Record Razorpay's fee on payout _id_ … in Books by hand" (key `payout_fee:<payout>`), which gives the reason, or `razorpay_fee_unread` in Workers Logs.

Razorpay takes its fee from each payment and names none on the payout, so each hour we read its report of the payments in the payout and keep the fee only where they come to the amount paid out (ADR 0402). A fee the report has not given in 48 hourly readings is asked for no more, and the alert is raised. The payout itself is in Books either way.

- **The reason names a status** (`401`, `5xx`): Razorpay refused the key or is down. Check its status page, and that the live key still works; then have the fee asked for again: `UPDATE razorpay_settlements SET fee_tries = 0 WHERE id = '<payout>'`.
- **"Its … line(s) come to … of …":** open the payout in Razorpay's dashboard under Settlements and read the fee and GST of the payments in it. Record the fee in Books as an expense paid through Razorpay Clearing, with the payout's ID (`setl_…`) as its reference: a later reading finds that expense and records no second one.

---
