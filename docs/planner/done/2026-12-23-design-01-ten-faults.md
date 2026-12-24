# Ten faults that mislead people

- **Asked:** "I want to set world class design rules across all surfaces and fix all inconsistencies" (22 December 2026)
- **Plan row:** 1
- **Area:** site, app, tech, ops
- **Size:** M
- **Needs first:** nothing. Fault 6, the photo line, is its own ticket: `2026-12-23-design-01c-photo-notice.md`.
- **May change what a person sees:** the fixes below only. No layout change.

## Means

A failure is said where it happens and looks like one. Nothing says a thing was sent or saved when it was not. An act that spends money, stops stock or cannot be undone asks one question first.

## Now

Lines are as at 92c1f9f0. The audit's own list: `places/01.md`.

1. **Site, wrong code.** `site/src/islands/NumberCodeField.tsx:67` draws the failure in a plain `<div>` whose class only sets a margin. Its three callers are `invite/AboutYou.tsx:70`, `invite/Consultation.tsx:315` and `tryon/Gate.tsx:82`. The city hero is right already (`home/HeroForm.tsx:78-81`).
2. **Site, Terms and Privacy.** `site/src/islands/LegalLinks.tsx:24` and `:28` open in the same tab, on nine islands of Book, the invite page and the try-on. Every other link out of a form there has `newTab`.
3. **Site, AI-made pictures.** The five hair-loss stages (`site/src/content/site/media.ts:172`) and the try-on "after" (`media.ts:193`) wait with plan row 02.
4. **Customer app, Home.** `apps/app/src/home/CustomOrderCard.tsx:48` returns nothing when its read fails. `home/HeldBookingCard.tsx:54` does the same for any held visit but a first fit. `GET /api/me` says only `first_fit_held` (`src/routes/client/me.ts:326`), so Home cannot tell a client with something to pay from one with nothing.
5. **Customer app, a photo.** `apps/app/src/photos/PhotoSheet.tsx:107` always shows `photos.downloaded` ("Saved to your phone's photos.", `content/photos.ts:22`).
6. **Who sees photos.** Five lines, all in `2026-12-23-design-01c-photo-notice.md`.
7. **Technician app, payment link.** `apps/tech/src/steps/ClosedParts.tsx:62-66` works the state out from whether a link exists, so after a failed Resend it still reads "Sent · not paid". The failure is plain text at `:80`. `steps/Advance.tsx:85-101, 183-192` and `steps/AddOns.tsx:251-261, 339` draw their failures the same way.
8. **Console, no question.** Approve and Mark sent on an order (`apps/ops/src/purchasing/OrderPanel.tsx:131, 144, 154`), Recall it (`quality/Recall.tsx:303-351`), Send to payroll (`technician-pay/PayStatement.tsx:372`).
9. **Console, silent failures.** Withdraw a price to come (`prices/PriceRow.tsx:225-230`), take off a note (`clients/StaffNotes.tsx:151-154`), approve or decline free visits in the table (`care/Remedies.tsx:262, 269`). The same acts done right: `clients/ClientAlerts.tsx:85-90`, `tasks/RemedyDecision.tsx:22-29`.
10. **Console, held referral.** `apps/ops/src/content/referrals.ts:32, 34, 37` say "Keep held", "Why keep it held" and "Keep it held". The act is a refusal for good (`referrals/ReferralsScreen.tsx:141, 165`).

**Drawings**

- C-nine: Refuse and Release on a held referral. Take the words only; the drawer is row 24.
- D-approve is for row 32. Nothing from it here.

**Start from**

- `packages/ui/InlineMessage.tsx`, `Refusal.tsx`, `FormDrawer.tsx`, `CancelButton.tsx`
- `site/src/islands/PersonFields.tsx:32-46`
- `apps/app/src/home/HeldBookingCard.tsx`, `CustomOrderCard.tsx`, `HomeScreen.tsx:67-95`
- `src/routes/client/me.ts:262-330`, `src/domain/purchasing/custom-orders.ts:152`
- `apps/tech/src/steps/ClosedParts.tsx:25-85`, `Advance.tsx:77-101, 148-222`

## Change

One pull request, two groups of commits, in this order.

### Part a: site and customer app (faults 1, 2, 4, 5)

1. **Fault 1.** In `NumberCodeField.tsx`, give the `<div id={errorId}>` the class `messageLook({ tone: "error", ground: onInk ? "ink" : "paper", className: classes.error })` from `@maneman/ui/InlineMessage`, as `PersonFields.tsx:39` does. Keep the `aria-live="polite"` wrapper and add no `role`. Callers do not change.
2. **Fault 2.** Add `newTab` to both `TextLink`s in `LegalLinks.tsx`. It then holds on the finished screens too. The words stay.
3. **Fault 4, the API.** In `src/routes/schemas/me.ts`, after `first_fit_held`, add two booleans (new): `visit_held`, true while any booking ops made waits on its payment link, and `custom_order_to_pay`, true while a custom order has the status `awaiting_payment`. Fill them in `src/routes/client/me.ts`: the first from the `heldToPay` read already there, the second from `customOrdersOf(db, personId)`, started beside `heldToPay`. Run `npm run openapi`.
4. **Fault 4, Home.** Move `HeldFailed` from `HeldBookingCard.tsx` to `ReadFailed.tsx` in `apps/app/src/home/` (new), with a `line` prop for its words. Its look, Try again, busy state and focus stay as they are.
   - `HeldBookingCard` takes `held` (`me.visit_held`) beside `fitHeld`. It draws `ReadFailed` when the read fails and either is true: "Your first fit didn't load." for `fitHeld`, else "Your held visit didn't load." (new, `home.heldBooking.failedVisit`).
   - `CustomOrderCard` takes `toPay` (`me.custom_order_to_pay`) and `offline`. It draws `ReadFailed` when the read fails and `toPay` is true: "Your hair patch order didn't load." (new, `home.customOrder.failed`). Once it reads, focus goes to the link to pay, as the held card's does.
   - Where neither is true, or a Home kept on the phone lacks the field, it still draws nothing.
5. **Fault 5.** Delete the line at `PhotoSheet.tsx:107`, `.gallery` in `photo-sheet.module.css:23-30` and `photos.downloaded`. Nothing takes its place. Download stays as it is.

### Part b: technician app and console (faults 7, 8, 9, 10)

6. **Fault 7.** In `PaymentLink` (`ClosedParts.tsx`) hold whether the last press failed.
   - Failed means: `not_texted`, `refused`, an outcome not known, `offline`, or any other refusal. `closed`, `paid`, `sent` and `resent` are not failures.
   - After a failure the state line reads "Not sent" (`closeOut.advance.notSent`, in the Hindi catalogue already) and the message takes `messageLook({ tone: "error" })` on the same `<p role="status">`. The element stays in the page, so each answer is still heard.
   - After `rate_limited` the state keeps "Sent · not paid", since the link did go today. The message takes the error look.
   - The next good answer puts both back.
   - `Advance.tsx`: do the same for a failed Resend, state and message. `AddOns.tsx`: the error look on the failed message only.
7. **Fault 8.** Each opens a question in the right drawer: `FormDrawer`, one or two lines, and its buttons in the `foot` prop, `CancelButton` first on the left and the act last on the right. The drawer closes on Cancel, the cross and Escape, and gives the focus back to the button that opened it. While it sends, the act's `Button` is `busy` and the drawer stays (`busy`). A refusal shows just above the buttons with `FormRefusal` or `Refusal` and the drawer stays open. Success closes it and says today's message.

   | Act                                        | Title                              | Lines                                                  | Button                                                         |
   | ------------------------------------------ | ---------------------------------- | ------------------------------------------------------ | -------------------------------------------------------------- |
   | Approve an order, first or second approval | Approve PO-0012?                   | The supplier, then `totalWords(…)` as the panel has it | Approve Rs. XX,XXX (`inCurrency(order.total, order.currency)`) |
   | Mark sent                                  | Mark PO-0012 sent?                 | The supplier, then `totalWords(…)`                     | Mark PO-0012 sent                                              |
   | Recall a lot                               | Recall Essential 8x10 · BAD-0921?  | "The lot is blocked." and the reason typed             | Recall BAD-0921                                                |
   | Send a month's pay                         | Send November 2026 pay to payroll? | "3 technicians · Rs. XX,XXX" from the month's lines    | Send November 2026 pay                                         |

   A recall is in a drawer already: its question is a second step in the same drawer, with `BackButton` in Cancel's place on the left, and Back keeps the lot and the reason. The other three open one drawer. Put the new words in each page's content file. Buttons keep an `icon`, as every console button does today; row 11 gives the main one its words.

8. **Fault 9.** Hold the refusal in state and draw `Refusal` with `errorText(...)`:
   - `PricesToCome`: beneath the list, words from `packagesCopy.errors`.
   - `StaffNotes` `NoteList`: beneath the list, as `ClientAlerts.tsx:112-116` draws it, words from `staffNotes.errors`.
   - `RemediesTable`: above the table, naming the client: "{name}: {why}". Words from `care.remedy.errors`. Read the list again only when the answer is ok or `not_found`. Put one `useOneAtATime` on the pair, so a second press waits.
     Clear the refusal on the next press. Undo for a price and a note is row 20's, not this row's.
9. **Fault 10.** `referrals.queue`: rename `keepHeld` to `refuse`, "Refuse"; `reason.label`, "Why refuse"; `reason.confirm`, "Refuse". Rename `KeepHeldReason`, `keepButton` and their comments to match. `reason.final` keeps its meaning; row 05 shortens it. The buttons keep their places.

## Not in scope

- Fault 3, and any other word on the site.
- The photo line, in the app and on the notices page: `2026-12-23-design-01c-photo-notice.md`. Leave all five as they are.
- Moving held referrals, orders or charges into drawers (change 6: rows 24 and 26). The questions of step 7 are the only new drawers.
- Asking first anywhere else on the ask-first list, and Undo: row 20.
- New shared parts, or a change to `ConfirmSheet`, `DeleteAction` or `InlineMessage`.
- The designs in `design/`, which keep the old photo line.

## Done when

- Each of the eight faults built here has a test that fails on the commit before it.
- At 390 px: the wrong code is red on Book, the invite page and the try-on. Home names an order it could not read.
- At 1440 px: approving an order, marking it sent, recalling a lot and sending pay each show one question, and its button is named with the sum, the order, the lot or the month.
- The description lists the ten faults with the two that wait (3 and 6), says "No layout change", names the new lines (steps 4 and 7) and shows today beside the new for each.

**Checks by name**

Each new test fails on today's code. Update the ones named "today asserts".

- Step 1: `e2e/book-number.e2e.ts:328` and `e2e/try-flow.e2e.ts:303`: the wrong code's line has the same colour as the shared error under the name box.
- Step 2: `e2e/legal-links.e2e.ts`: on `/book?state=served`, `/r/ROHIT123` and `/try?state=gate`, every link to `/terms` and `/privacy` inside `main` has `target="_blank"`.
- Step 4: `test/dom/app-custom-order.test.ts:80` today asserts nothing is shown: with `toPay` it says so and offers Try again; without it, nothing. `test/dom/app-held-booking.test.ts`: a held service visit that fails to load says so. `test/worker/app/client-visits-me.test.ts`: both new fields, true and false.
- Step 5: `e2e/app/fitted-records.e2e.ts:88` today asserts the line: the sheet never says a photo is saved.
- Step 7: `e2e/tech/closed.e2e.ts:148`: after no signal, the state is "Not sent" and the message has the error look; after `rate_limited` the state stays. Then `closed.e2e.ts:65, 98, 627` and `steps-add-ons.e2e.ts:98` unchanged.
- Step 8: `e2e/ops/purchasing.e2e.ts:247`, `e2e/ops/quality.e2e.ts:95, 117`, `test/dom/ops-quality.test.ts:210`, `e2e/ops/technician-pay.e2e.ts:245, 283, 312` press the act once today: nothing is sent on the first press, Cancel sends nothing, the second press sends once.
- Step 9: `e2e/ops/staff-notes.e2e.ts`, `e2e/ops/settings-services.e2e.ts`, `test/dom/ops-messages.test.ts:493-509`: each refused write says why, and the row stays.
- Step 10: `e2e/ops/referrals.e2e.ts:73, 94, 246`: the names change with the content keys; the button reads "Refuse".

Also: `test/node/tooling/api-types.test.ts`, `test/node/database/query-plans.test.ts`, `test/node/front-ends/tech-hindi.test.ts`, `test/node/architecture/console-action-icons.test.ts`.

## Questions asked

1. May "Keep held" become "Refuse", and the photo line become "Only you and our team see them"? **Answer:** "ok with both"
2. May the layout change? **Answer:** "Ensure that the layout changes only in these spots"

## Open

- New words, listed in `words/new-words.md`: use them only once that list says approved. Two in the app (step 4), and the questions and buttons of step 7.
- Anything else a person would notice that no approved change covers: do not build it. Set `Status: question` with today's and the new pictures side by side, and wait.
- `src/routes/client/me` is in `SENSITIVE_PATHS`, so the pull request waits for the `reviewed` label.
