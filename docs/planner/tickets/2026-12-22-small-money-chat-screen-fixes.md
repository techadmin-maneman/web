# Small fixes left by PRs 22 and 26: refunds, chats, uploads and five screen faults

- **Asked:** "go with your recommendations on these 4 questions" (the owner, 22 December 2026, to PR 26's four), with the faults PR 22's UI review saw on
  screens older than it
- **Area:** money, WhatsApp chats, console, client app
- **Size:** M

## Means

Money given back is always recorded, two people's messages never share a chat, a file cannot change while it is being recorded, and five older screen
faults go.

## Now

- `refundsToRecord` reads only payments Books holds, so nobody is told to record the refund of one recorded there by hand.
- An automatic message to a number's new holder lands in the last holder's chat until they write (`messageInChat`,
  `src/domain/care/automatic-messages.ts`).

## Change

- A payment with no client, recorded in Books by hand and then refunded, gives Finance one task to record the refund in Books by hand
  (`refundsToRecord` reads only payments Books holds). Done takes it away, as PR 26's task for the payment does.
- A number that passes to a new person gets a chat of its own from our first automatic message to them, not from their first reply
  (`messageInChat`, `src/domain/care/automatic-messages.ts`): never in the last holder's chat.
  A login code's line is one of those messages (`keepLoginCode`).
- Upload movements and the ad spend import lock the file box while the rows are being recorded, as the claim's photo does.
- A lead who changes number with a question unanswered keeps it: when a stranger writes from the old number the old chat closes, and the question stays on Care's
  list, to answer on the new number, until someone does (the same where a client takes that number).
- ADR 0434 says that "Visit not begun" and "Late for the next visit" about a demo or a first fit go when the visit moves on, not by a logged call.
- ADR 0174 says that the Ledger names the client of a custom order's payment to anyone who may see Money there.

Left by PR 26's reviews:

- Logging a call never overwrites a task a colleague closed in the moment between (`src/domain/tasks/task-closures.ts`).
- When a client moves to a number, a chat its last holder left there keeps its words in that holder's issue log (`chatsFollowNumber`).
- The two alerts that give a custom order's internal ID give its CU number.
- Tasks' "Find by name or number" finds a custom order by its number for everyone, not only where its client is hidden.
- An alert with no link leaves no empty row under its words for a login that may only view.
- An older claim's or order's loading and failed lines come into view, not under the whole list (`Claims.tsx`, `PurchasingScreen.tsx`).
- A cell's second line takes its own line on a phone, whatever the first line's length (`SupplierClaimsTable.tsx`).
- Lesson M415 names the alerts' test (`ops-alerts.test.ts`) too. The cron allowance's comment (`scripts/lib/usage-budget.ts`) drops its old figure and says that each read added raises it, with its reason.
- Old words in two comments (`data-export.ts`, `content/clients.ts`), and `LotLabels.tsx` in `parity.md`, now `PrintLabels.tsx`.
- Pictures of a hidden client's task in Snoozed, in Mine and in the opened "Custom fit to book".

Added by the owner:

- Four more Supply chain tasks (`made_to_order_ask`, `replacement_order`, `stock_at_risk`, `consumables_short`) name the client, and link to them, only for a
  login that may see that client there (Clients & care, their city), as a custom order's tasks do (ADR 0174). Anyone else gets the order's, piece's or visit's
  own number, wherever the task shows, is searched, counted or exported, and a replacement order's piece code does not lead to its client. It is hidden in the
  server's answer, not only on the screen. Dispatch's tasks keep the name.

Drawn first, for the owner's yes, where the look or the words change:

- The app: a custom order's payment page is titled only "Payment"; a refund reads "Paid" until Razorpay confirms it.
- The console's Ledger: the "Collected today" tile is tight; "Partner commission" and "Custom order" wrap.
- The app: Home offers "Try again" where a held first fit cannot be read, as Visits does.
- Log a call shows the console's loading lines after "Spoke to them" while the client's tasks load.
- Check each on main first: PR 26 redraws the Payments table and the opened payment.

## Not in scope

- One tick in "Log a call" closing two tasks of a kind: stays so (the owner, the same answer).
- A console place to say a custom order was invoiced by hand (the owner, 22 December 2026 12:39: leave it).

## Done when

- Each line under Change has a test that fails without it, and each drawn part matches its approved picture at 390 and 1440.

## Questions asked

1. PR 26's four questions, each with a suggestion. **Answer:** "go with your recommendations on these 4 questions"
2. PR 26's next four, from its reviews: Try again on Home, loading lines in Log a call, a lead's question kept after a change of number (against the
   worker's suggestion), and no call on a lead's visit tasks. **Answer:** "GO with your recommendations"
3. Should four more Supply chain tasks hide their client's name from staff who may not see clients, as a custom order's do? Suggested: yes, those four only.
   **Answer:** "yes. Add it to PR 27"

## Open

None.
