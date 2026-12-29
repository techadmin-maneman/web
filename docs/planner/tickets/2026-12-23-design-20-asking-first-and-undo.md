# What asks first, and Undo for the rest

- **Asked:** "I want to set world class design rules across all surfaces and fix all inconsistencies" (22 December 2026)
- **Plan row:** 20
- **Area:** src (API), packages, ops, tech, app
- **Size:** L. One pull request, in four groups of commits (a, b, c, d), in that order
- **Needs first:** 1 (ten faults), 15 (messages and questions), 17 (facts and the edit step)
- **May change what a person sees:** Looks and behaviour only. No layout change. Eighteen acts that go at one press gain a question; eleven that ask or go in silence gain Undo.

## Means

An act that moves money or stock, sends someone a message, or cannot be put back asks one question, and its button repeats the act. Everything else happens at once, with one message and Undo. The list is in the code, and a test holds every screen to it.

## Now

- **Three ways to ask.** After row 15, `ConfirmSheet` draws them all; `DeleteAction` (34 places) and `CheckPanel` (9) are its older names.
- **No question** on 18 acts that need one, and a question on 11 that can be put back (the table in step 1).
- **Undo.** `Rules.tsx` offers it for one rule. Removals mark a row as removed and keep it, but no route brings it back.

All 43 places: `places/20.md`. Movement (its first group) is row 12's and 15's, and the overlays row 12's and 17's. Lines there are two commits old.

**Drawings**

- `P-b5`: the message, the question and its states. `S-acts`: each act and how it ends.
- `C-decide`, `C-pdecide`: the question in the console's drawer. `D-cancel`, `E-noshow`: in a sheet.

The drawings win on look; the code wins on words.

**Start from**

`packages/ui/ConfirmSheet.tsx`, `say.ts` (row 15), `DeleteAction.tsx`, `CheckPanel.tsx`; `src/routes/ops/spend.ts:145-212`, `demand-events.ts`, `staff-notes.ts`, `client-alerts.ts`, `technician-leave.ts`, `care-rota.ts`, `src/routes/tech/kit.items.ts`, `src/routes/client/number-change.ts`; the domain files in step 1; then `apps/ops/src/spend/SpendTable.tsx:140-200`, `settings/Rules.tsx:40-110`.

## Change

**The 55 acts.** Paths start at `apps/ops/src/`, `apps/tech/src/` and `apps/app/src/`. "Asks" and "Undo" say what each does when this is done; the third column is today.

| #   | Act                                                   | Code                                                                                                                        | Today                  | Becomes               |
| --- | ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ---------------------- | --------------------- |
| 1   | Approve an order, first or second                     | `purchasing/OrderPanel.tsx:144`                                                                                             | asks (row 1)           | Asks                  |
| 2   | Mark an order sent                                    | `purchasing/OrderPanel.tsx:154`                                                                                             | asks (row 1)           | Asks                  |
| 3   | Close an order short                                  | `purchasing/Receiving.tsx:80`                                                                                               | one press              | Asks                  |
| 4   | Cancel an order, or a custom order                    | `purchasing/OrderPanel.tsx:69`; `clients/CustomOrders.tsx:211`                                                              | asks                   | Asks                  |
| 5   | Send a month's pay                                    | `technician-pay/PayStatement.tsx:372`                                                                                       | asks (row 1)           | Asks                  |
| 6   | Charge a no-show                                      | `payments/NoShowsScreen.tsx:338`                                                                                            | asks                   | Asks                  |
| 7   | Waive a no-show                                       | `payments/NoShowsScreen.tsx:364`                                                                                            | one press              | Asks                  |
| 8   | Refund a payment, an order or a dispute               | `clients/RefundPayment.tsx:193`, `clients/CustomOrders.tsx:136`, `payments/Disputes.tsx`                                    | form, one press        | Asks                  |
| 9   | Record a payment by hand, or a partner's              | `clients/CustomOrderByHand.tsx:75`, `tasks/UpiPaymentAction.tsx:71`, `partner-commission/PayoutForm.tsx`                    | first asks             | Asks                  |
| 10  | Approve or decline free visits                        | `care/Remedies.tsx:262, 269`, `tasks/RemedyDecision.tsx:32`                                                                 | one press              | Asks                  |
| 11  | Refuse a held referral                                | `referrals/ReferralsScreen.tsx:165`                                                                                         | form, one press        | Asks                  |
| 12  | Approve a number change                               | `number-changes/ChangeRows.tsx:95`                                                                                          | one press              | Asks                  |
| 13  | Claim for a returned hair patch                       | `purchasing/ReturnedPieces.tsx:170`, `purchasing/ClaimSteps.tsx:169`                                                        | one press              | Asks                  |
| 14  | Withdraw a claim                                      | `purchasing/ClaimSteps.tsx:112`                                                                                             | asks                   | Asks                  |
| 15  | Raise or close a recall                               | `quality/Recall.tsx:348, 208`                                                                                               | first asks (row 1)     | Asks                  |
| 16  | Move, write off or count stock                        | `stock/StockForm.tsx:424`, `counts/CountTask.tsx`                                                                           | first asks             | Asks                  |
| 17  | Lost, or sent back                                    | `stock/InTransit.tsx:241, 267`, `technicians/KitPanels.tsx:229, 239`                                                        | one press              | Asks                  |
| 18  | Approve supply plan lines                             | `supply-plan/LineGroup.tsx:103`, `supply-plan/LineDrawer.tsx:129`                                                           | several ask            | Asks                  |
| 19  | Cancel or move a visit                                | `clients/CancelVisit.tsx:122`, `dispatch/MovePicker.tsx:208`                                                                | form, one press        | Asks                  |
| 20  | Message a cohort                                      | `cohorts/CohortSend.tsx:215`                                                                                                | asks                   | Asks                  |
| 21  | Send a payment or advance link                        | `clients/SendAdvance.tsx:65`, `tasks/PaymentLinkActions.tsx:52, 74`, `clients/CustomOrders.tsx:178`                         | one press              | Asks                  |
| 22  | Publish wording                                       | `words/WordsPublish.tsx:57`                                                                                                 | asks                   | Asks                  |
| 23  | Stop serving an area or a city, cancel a launch       | `areas/Chosen.tsx:218`, `cities/SwitchOff.tsx:117`, `areas/Launches.tsx:101`                                                | asks                   | Asks                  |
| 24  | Switch off a technician, revoke a phone               | `technicians/TechnicianSwitch.tsx:42`, `technicians/TechnicianPhones.tsx:60`                                                | asks                   | Asks                  |
| 25  | Erase a client                                        | `clients/Erase.tsx:71`, `deletion-requests/DeletionDecision.tsx:67`                                                         | asks, with ticks       | Asks                  |
| 26  | Delete a package, a template, a link                  | `apps/ops/src/packages/PackageFoot.tsx:136`, `kit-templates/KitTemplatesScreen.tsx:73`, `campaign-links/LinkRecord.tsx:166` | asks                   | Asks                  |
| 27  | Reply in a chat                                       | `care/Composer.tsx:183`                                                                                                     | at once                | At once               |
| 28  | Remove a spend entry                                  | `spend/SpendTable.tsx:180`, `:155` for several                                                                              | one press; several ask | Undo (R1)             |
| 29  | Remove a demand event                                 | `supply-plan/DemandEvents.tsx:186`                                                                                          | one press              | Undo (R2)             |
| 30  | Take off a note or an alert                           | `clients/StaffNotes.tsx:184`, `clients/ClientAlerts.tsx:103`                                                                | one press              | Undo (R3, R4)         |
| 31  | Take a code off a visit                               | `clients/VisitCode.tsx:79`                                                                                                  | one press              | Undo (R5)             |
| 32  | Withdraw a price to come                              | `prices/PriceRow.tsx:225`, `cities/CityPrices.tsx:40`                                                                       | one press; a city asks | Undo, today's API     |
| 33  | Cancel somebody's leave                               | `technicians/TechnicianLeave.tsx:131`, `care/CareTeam.tsx:130`                                                              | first asks             | Undo (R6, R7)         |
| 34  | Pause a partner, switch off a code, retire a supplier | `referrals/PartnerRecord.tsx:71`, `discount-codes/CodeRecord.tsx:77`, `suppliers/SupplierRecord.tsx:63`                     | asks                   | Undo (code: R8)       |
| 35  | Change a name, note, date or owner                    | row 17's edit step                                                                                                          | saves                  | Undo (row 17)         |
| 36  | Put a rule back to its default                        | `settings/Rules.tsx:54-100`                                                                                                 | own Undo beside it     | Undo, in the message  |
| 37  | Close and refund                                      | `steps/CannotService.tsx:83`                                                                                                | sheet, one press       | Asks when paid        |
| 38  | Close as no-show                                      | `job/DoorScreen.tsx:246`                                                                                                    | asks                   | Asks                  |
| 39  | Send the advance link                                 | `steps/Advance.tsx:126`                                                                                                     | asks                   | Asks                  |
| 40  | Send link and close                                   | `steps/Outcome.tsx:317`                                                                                                     | one press              | Asks                  |
| 41  | Fit today                                             | `steps/FitToday.tsx:166`                                                                                                    | one press              | Asks                  |
| 42  | Hand back stock, report it missing                    | `kit/KitScreen.tsx:179, 191`, `kit/Arriving.tsx:163, 234`                                                                   | one press              | Asks                  |
| 43  | Delete work not sent                                  | `waiting/WaitingScreen.tsx:271`                                                                                             | asks                   | Asks                  |
| 44  | Record an item used                                   | `steps/Consumables.tsx`                                                                                                     | at once                | At once               |
| 45  | Retake or remove a photo                              | `camera/CaptureScreen.tsx:368, 420, 426`                                                                                    | one press              | Undo, on the phone    |
| 46  | Cancel a kit request                                  | `kit/Requested.tsx:56`                                                                                                      | one press              | Undo (R9)             |
| 47  | Sign out                                              | `me/MeScreen.tsx:47`                                                                                                        | asks                   | Asks with work unsent |
| 48  | Cancel a visit                                        | `booking/ChangeSheet.tsx:116`                                                                                               | asks                   | Asks                  |
| 49  | Pay                                                   | Razorpay's page                                                                                                             | at once                | At once               |
| 50  | Delete my account                                     | `profile/DeletionCard.tsx:60`                                                                                               | asks                   | Asks                  |
| 51  | Say no to a hair patch                                | `home/FitApprovalPanel.tsx:222`                                                                                             | one press              | Asks                  |
| 52  | Sign out one device                                   | `profile/SessionsCard.tsx:86`                                                                                               | at once                | At once               |
| 53  | Withdraw a number change                              | `profile/NumberChangeCard.tsx:62`                                                                                           | one press              | Undo (R10)            |
| 54  | Switch a consent off                                  | `profile/ConsentList.tsx:118`                                                                                               | at once                | At once               |
| 55  | Close a booking before paying                         | `booking/BookingSheet.tsx:397`                                                                                              | goes at once           | Asks                  |

### Parts a and b: putting back, in the API

1. Add one route for each line, `POST`, the removal's own path with `restore` in place of its last word (R7, R8: `…/leave/{id}/restore`, `…/{id}/on`). No migration is needed. Each gives `{ ok: true }`, 404 `not_found` where nothing was removed, and 409 `not_changeable` where it can no longer go back.

   |     | Undoes                     | Code today                                     | What the server does                                                                                                                                                                                                                                 |
   | --- | -------------------------- | ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
   | R1  | spend entry                | `src/domain/money/spend.ts:171`                | clears `removed_by`, `removed_at`                                                                                                                                                                                                                    |
   | R2  | demand event               | `src/domain/purchasing/demand-events.ts:91`    | clears `deleted_at`                                                                                                                                                                                                                                  |
   | R3  | staff note                 | `src/domain/clients/staff-notes.ts:69`         | clears `taken_off_at`, `taken_off_by`; 409 where another note took its place                                                                                                                                                                         |
   | R4  | client alert               | `src/domain/clients/client-alerts.ts:82`       | clears `taken_off_at`, `taken_off_by`                                                                                                                                                                                                                |
   | R5  | code on a visit            | `src/domain/money/discount-code-visits.ts:137` | clears `removed_at`, `removed_by`, `removed_by_id` on the use last taken off that visit, with the checks of `useStatement` (`discount-code-uses.ts:155`): visit still open, code on and within its limits, no other code there                       |
   | R6  | technician's leave         | `src/domain/dispatch/leave.ts:237`             | clears `cancelled_at`, `cancelled_by`; sets `hr_queued_at` to now and clears `hr_synced_at`, `hr_error`, then `pushLeaveSoon`; gives back the visits left on those days, as `recordLeave` does; leave that overlaps other leave is allowed, as today |
   | R7  | Care leave                 | `src/domain/care/cover.ts:234` deletes the row | the delete's answer gives back the row, `leave_type` too; restore writes it again under the same id, clears `cancel_queued_at` on its `hr_leave_links` row, sets `hr_queued_at`, then `pushLeaveSoon`                                                |
   | R8  | discount code switched off | `src/domain/money/discount-codes.ts:371`       | clears `switched_off_by`, `switched_off_at`                                                                                                                                                                                                          |
   | R9  | kit request                | `src/domain/inventory/kit-requests.ts:212`     | clears `settled_at` and `outcome` where it is the technician's own and `cancelled`; 409 where they have opened another                                                                                                                               |
   | R10 | number change              | `src/domain/clients/number-change.ts:176`      | back to `awaiting_ops` where both numbers are checked, else `verifying`; clears `decided_at`; 409 where a newer change exists or its codes have run out                                                                                              |

   Prices to come (32), a partner (34), a supplier (34) and a rule (36) need none: `POST /api/prices`, `POST /api/cities/{name}/prices`, `pausePartner(id, false)`, `restoreSupplier` and the rule's own save put them back today. A photo (45) is on the phone: read the frame before `dropFrame` (`store/outbox.ts:234`), and put it back with `keepFrame` (`:189`).

2. For each route: the removal's own permission in `src/policy/console-routes.ts` (R9 and R10 use their app's own sign-in, as the removal does); an action in `src/domain/platform/audit-actions.ts` named as its pair (`spend.restore`), written in the same batch; its words in `apps/ops/src/content/activity.ts` and `activity-sentences.ts`, its area in `src/domain/ops/activity-areas.ts`; then `npm run gen`. An audit entry holds ids, never a note's words.
3. **Group a** is R2, R3, R4, R6, R9 and R10. **Group b** is R1, R5, R7 and R8: they are in `src/domain/money/` and `src/domain/care/`, which `SENSITIVE_PATHS` names, so the pull request waits for the `reviewed` label.

### Part c: the list, its test and the console

4. **`asks.ts` in `packages/ui/`** (new): `ASKS`, a typed map with a key for each act that asks (`"order.approve"`), its surface, and its reason: `money`, `stock`, `message` or `permanent`. Add the acts of step 7 that keep their question. `ConfirmSheet`, `DeleteAction` and `CheckPanel` take `act` (new, required, one of its keys). No app imports it, so it is not exported. In `design-standard.md` in `docs/` (row 6), under "What each action does", link the file.
5. **`ask-first.test.ts` in `test/node/architecture/`** (new). It fails when a key has no question in its surface; when a question has no key; and when an API call named against a key (`calls` in the test) is made from a file that neither asks with that key nor is opened by one that does. Its lists are in the test, with no exceptions but `apps/ops/src/flows/`.
6. **The console's questions** (3, 7 to 13, 15 to 19, 21) use row 15's `ConfirmSheet` in the right drawer, after the form's own checks. The button repeats the act, with its sum or its name. Row 1's four move to it with their words. A question that exists keeps its words. The ones that have none today take these (new words):
   One pattern: the title is the act and its object with a question mark, the button is the same words without it.
   - Close {PO} short · Waive this no-show · Refund {sum} to {name} · Record {sum} to {name} · Approve {n} free visits · Decline {n} free visits · Refuse this reward · Approve the new number
   - Send this claim · Close this recall · Mark {item} lost · Send {item} back · Cancel this visit · Move to {day}, {time} · Send a {sum} link
     Beneath each, one line only where the screen has it today: who is told, what is charged. The names of files, bodies and errors do not change.
7. **`DeleteAction`'s 34 places.** These become one press with Undo, by a call that exists: `apps/ops/src/packages/HairSystems.tsx:87` and `apps/ops/src/packages/PackageFoot.tsx:124` (restore), `stock/PlacesPanel.tsx:173`, `settings/Blackouts.tsx:264`, `settings/WindowTimes.tsx:167`, `suppliers/SupplierItems.tsx:138`, `clients/TagToLink.tsx:159` (the same thing set again), and acts 32 and 34. Every other one asks, since nothing brings it back: the deletes, `campaign-links/LinkRecord.tsx:151`, `care/QuickReplies.tsx:211`, `clients/FoundUs.tsx:153`, `partner-commission/PartnerCommission.tsx:150`. The button stays where it is and keeps its icon and name.
8. **Undo on the console.** `put-back.ts` in `apps/ops/src/lib/` (new): sends the removal, reads the list again, and calls `say({ words: SAID.removed, undo })`; `undo` calls the restore, reads again, and gives back its refusal's words. A removal that fails says so with Try again, and the row stays. Use it for 28 to 34 and step 7. Several at once (row 16's bar) put every row back. `Rules.tsx` loses its own Undo and "was reset" line for the message.
   A drawer that shows the thing removed closes; Undo brings the row back to its list and does not open the drawer.

### Part d: the two apps

9. **Technician:** 37, 40, 41 and 42 ask in `ConfirmSheet`, a sheet, No at the left, `yes` naming the act. Titles and lines come from words on the screen already: 37 today's refund line, 40 and 41 the amount, 42 the act and the item. 45 and 46 go at once with Undo. 47 asks only with work unsent or a phone that cannot be read; else it signs out. `AddOns.tsx:268` and `ServiceInstead.tsx:141` still ask; `CannotFit.tsx:59` does not ask twice.
10. **Customer:** 48, 50 and "Sign out everywhere else" (`SessionsCard.tsx:108`) use `ConfirmSheet` with today's words. 51: "Not this one?", "Choose another with {technician}." (new words). 55: "Let this time go?", "Keep it", "Let it go" (new words); not asked while Checkout opens, once paid, or once the time has run out. 53 goes at once with Undo. Rows 32 to 39 lay these screens out and keep these questions.

Exports after this ticket: `ConfirmSheet`, `DeleteAction` and `CheckPanel` take `act`. Nothing else in `packages/ui` changes.

## Not in scope

- A question on anything neither the table nor step 7 names: releasing a held referral, upholding a dispute, retiring a package. Moving forms into drawers: rows 24 to 30.
- An "Undo" for a message sent, money moved or a client erased. Restoring old removals from a list.
- Any WhatsApp message, and `apps/ops/src/flows/`.

## Done when

- `ask-first.test.ts` passes with 55 acts settled: those that ask, and no others.
- On the test site, each act marked Undo is removed and put back, and Activity shows both.
- At 390 and 1440 px no question opens in the page or the centre.

**Checks by name**

- Parts a and b, a restore, a second restore and a 409 in each: `test/worker/reports/spend.test.ts`, `purchasing/demand-events.test.ts`, `ops/ops-staff-notes.test.ts`, `ops/ops-client-alerts.test.ts`, `money/discount-codes.test.ts`, `care/cover.test.ts`, `dispatch/dispatch-landing.test.ts`, `inventory/kit-deliveries.test.ts`, `app/client-number-change.test.ts`. Run `ops/audit-with-action.test.ts`, `test/node/policy/console-routes.test.ts`, `test/node/apps/ops/activity-sentences.test.ts`, `test/node/tooling/api-types.test.ts`, `test/node/front-ends/fakes-contract.test.ts`.
- Part c: `test/dom/ops-refund-payment.test.ts`, `ops-custom-orders.test.ts`, `ops-claim-drawer.test.ts`, `ops-supply-plan.test.ts`, `ops-messages.test.ts`; `e2e/ops/spend`, `supply-plan`, `staff-notes`, `client-alerts`, `clients-money`, `care-team`, `technicians-kit-leave`, `purchasing`, `no-shows-cases`, `remedies`, `number-changes`, `supplier-claims`, `quality`, `partners`, `suppliers` (`.e2e.ts` each).
- Part d: `test/dom/tech-asks.test.ts`, `app-booking-steps-back.test.ts`, `test/node/front-ends/tech-hindi.test.ts`; `e2e/tech/kit`, `kit-items`, `camera`, `me`, `outbox`, `steps`; `e2e/app/fit-approval`, `booking-payment`, `changes`, `profile-data` (`.e2e.ts` each).
- New for every act that asks: the first press sends nothing, No sends nothing, the second sends once. New for every Undo: the thing is back as it was, and a refused Undo says why.

## Questions asked

1. Which acts ask first? **Answer:** "Only the ones that matter"
2. May the layout change? **Answer:** "Ensure that the layout changes only in these spots"

## Open

- Anything a person would notice that no approved change covers: do not build it. Set `Status: question` with today's and the new pictures side by side, and stop.
- New words, listed in `words/new-words.md`: use them only once that list says approved. Here: the 15 questions in step 6 and the two in step 10.
- Five questions that are on neither list go on asking, as today: `cities/Registrations.tsx:147`, `staff/Staff.tsx:68` and `:311`, `staff/StaffRoles.tsx:254`, `clients/EditClient.tsx:129`.
- `src/domain/money/` and `src/domain/care/` change, so the pull request waits for the `reviewed` label.
- The technician app's questions use words it already has in both languages. One that needs a new Hindi line waits for the reader.
