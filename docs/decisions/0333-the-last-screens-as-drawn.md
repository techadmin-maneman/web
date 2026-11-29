# 0333. The last of the screens, as the redesign draws them

- Status: accepted
- Date: 2026-11-29
- Topic: The ops console
- Amends [0072](0072-ops-clients-and-queues.md), which stands except that a held referral reward released needs no
  reason
- Amends [0025](0025-phase-2-conflicts-register.md), whose "Every ruling carries its reason" stands except for a
  referral released

## Context

The 25 November design-vs-built audit's screen gaps (its item B) left these after the technicians
([0330](0330-technicians-and-their-pay-as-drawn.md)), a client's pages ([0331](0331-a-clients-pages-as-drawn.md)) and
Tasks, Dispatch and Chats ([0332](0332-the-rest-as-drawn.md)):

- More, on a phone, stopped at Settings. Who is signed in, the theme and the way out were only behind the initials at
  the top. Its rows had no icon or chevron, and its group names were caps.
- Packages listed retired packages among those on sale, and wrote a price not set as a dash.
- Discount codes had no chips for the live codes and the rest.
- The Console's storage was two lines of words, where the redesign draws meters.
- Areas added a pincode in a section beneath the table. The redesign adds it from the page's head.
- The Job sheet's items read as settings, name and value side by side, with the add under the list.
- A held referral reward was approved or rejected, each with a reason. On 25 November the owner ruled: "Release /
  Keep held, as designed (why on the row; reason only to keep held)."

## Decision

1. **More** ends with "You": the person signed in, every theme in sight, and Sign out. Its rows carry the navigation's
   icons and a chevron. Its group names are plain small words.
2. **Packages** opens on Current (sold or still to be), with Retired and All beside it, each counted. A price not set
   reads "Not priced" in the warning's colour. The notice of packages that can't be sold stands under the list, and not
   on Retired.
3. **Discount codes** opens on Live, with "Ended or off" and All beside it. They count the codes listed, the latest
   made or those found, so each chip counts what it shows. A chip with none says so. These chips replace the State
   filter; Applies to stays.
4. **The Console's storage** is a meter for each store: its name, what it holds of what it may, and a line filled that
   far.
5. **Areas** adds a pincode from the page's head, in a drawer.
6. **The Job sheet:**
   - Each item reads as the list itself: its name above its words, and Change at the row's end.
   - `EditableRow` takes `item` for this. Settings keep their row.
   - Add stands in each list's head.
7. **A held referral reward:**
   - Release grants it in one press, with no reason: the hold's signals, on the row, already say why it was held.
   - Keep held refuses it, for good, and asks why first. As a rejection did, it tells both clients, and the box says
     so. A reward waiting on the friend's payment stays held while nothing is pressed.
   - The server holds to the same rule: `src/policy/decision-reasons.ts` asks a reason of a rejection only. A release
     may still carry one, which is kept.
8. **A chat's messages** scroll in a box that takes the keyboard's focus, as a table's does. Since 0332, a chat opens
   by itself at a desk, and axe found its list could not be reached to scroll.

## Consequences

- Already met, so not changed here:
  - Quality's "Start a recall" stands in its head, its name the icon's. It waits, saying why, while there is no lot to
    recall.
  - The Areas upload is the shared file picker since [#991](https://github.com/techadmin-maneman/web/pull/991).
  - Words name each line's place in plain words since [#990](https://github.com/techadmin-maneman/web/pull/990).
- Left: Discount codes' "Every use" view. It lists each use of every code, and no route reads the uses together yet.
- A reward released is no longer explained in words, only by the signals it was held for.
- Tests:
  - `e2e/ops/phones.e2e.ts`, `e2e/ops/settings-services.e2e.ts`, `e2e/ops/settings-discount-codes.e2e.ts`,
    `e2e/ops/settings.e2e.ts`, `e2e/ops/settings-areas.e2e.ts` and `e2e/ops/job-sheet.e2e.ts`;
  - `test/node/policy/policy-decision-reasons.test.ts`, `test/worker/referrals/referral-grants-review.test.ts` and
    `e2e/ops/referrals.e2e.ts`;
  - `e2e/ops/console.e2e.ts`'s check of /messages.
