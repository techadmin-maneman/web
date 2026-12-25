# The console's approved words

- **Asked:** "Also, do a copy pass. I don't want overexplanations and generic AI slop. Be very precise and don't overexplain simple stuff" (23 December 2026)
- **Plan row:** 5
- **Area:** ops
- **Size:** L
- **Needs first:** nothing. If ticket 1 is open, let it land first: they share `apps/ops/src/content/referrals.ts`.
- **May change what a person sees:** words only, exactly as `words/console.json` gives them. No layout change.

## Means

The console says each thing once, in fewer words. 657 lines change: 113 go and 544 get shorter or clearer.

## Now

- 654 rows are in 55 files under `apps/ops/src/content/`, two in `src/policy/ops-settings-stock.ts`, one in `packages/ui/words.ts`.
- Matched against main on 23 December 2026: 620 stand on or within 15 lines of the line given. 97 rows of `content/tasks.ts` have moved down by 13 to 49 lines; the words are the same.
- Three rows are split by `\u00a0` in the code: `areas.ts:210`, `client-edit.ts:90, 91`. So is `packages/ui/words.ts:40`.
- One row's words have changed since: `tasks.ts:210`, "Erased here, still in Zoho", now reads "Erased here, still to finish by hand".

**Drawings**

None. Words only.

**Start from**

- `words/console.json`
- `apps/ops/src/content.ts`, then each file of the group
- `apps/ops/src/today/Needs.tsx:60-80`, `apps/ops/src/content/tasks.ts:205-270`
- `packages/ui/words.ts:20-45`, `packages/ui/Refusal.tsx`, `packages/ui/Missing.tsx`

## Change

Read and apply each row as ticket 03 says, "How to read a row", "How to apply a changed line" and "How to apply a cut".

### 1. One pull request, four groups of commits, in this order

| Group | Files under `apps/ops/src/content/`                                                                                                                                                                                                                       | Rows |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- |
| a     | `tasks`, `dispatch`, `activity`, `activity-sentences`, `shell`, `common`, `counts`, and `packages/ui/words.ts`                                                                                                                                            | 160  |
| b     | `clients`, `client-*`, `current-patch`, `given-address`, `service-every`, `erasure`, `decisions`, `referrals`, `no-shows`, `found-us`, `leads`, `care`, `quality`, `technicians`, `technician-pay`, `driving`, `partners`, `partner-commission`, `ledger` | 172  |
| c     | `stock`, `stock-*`, `item-kept`, `kits`, `purchasing`, `supply-plan`, `custom-orders`, `usage`, `tools`, and `src/policy/ops-settings-stock.ts`                                                                                                           | 119  |
| d     | `settings`, `areas`, `campaign-links`, `marketing`, `words`, `spend`, `cohorts`, `packages`, `cities`, `roles`, `site-use`, `funnel`, `targets`                                                                                                           | 206  |

### 2. Five lines have two answers

`tasks.ts` was read twice, before and after it moved, so five lines are listed twice with different new words. **The shorter one that is still true wins:**

| Today                                                                      | Use                                                           | Not                                                                               |
| -------------------------------------------------------------------------- | ------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Moved, and the client not told                                             | cut (`:200`)                                                  | The client hasn’t been told (`:194`)                                              |
| Moved to another day, not yet answered                                     | cut (`:201`)                                                  | Moved to another day (`:195`)                                                     |
| Leave them out                                                             | Hide them (`:375`), the pair of "Show them"                   | Hide lapsed (`:381`)                                                              |
| That reason is no longer listed, or no hair patch of the fit is on record. | Reason no longer listed, or no hair patch on record. (`:726`) | That reason is no longer listed, or the fit has no hair patch on record. (`:697`) |
| Oldest {shown} of {count}.                                                 | Oldest {shown} of {count} (`:845`)                            | Showing the oldest {shown} of {count}. (`:816`)                                   |

The first two go with the whole `why` map, below. The other rows listed twice agree, so do them once.

### 3. Rows that need care

- **The line under each kind on Today** (`tasks.ts`, the whole `why` map, now at `:211-269`): every kind loses it. Delete the map, and `meta` at `apps/ops/src/today/Needs.tsx:66`. Two kinds came after the list was made (`asked_for_person`, `call_not_known`) and go with the map, as does the reworded `erasure_follow_up`. Name the three in the pull request: they are not in the list. `tasks.itemsAsked.why`, `message-banner`'s `why` and any other `why` stay.
- **"Here's the latest."** (`packages/ui/words.ts:40`): delete `LATEST`. Where a line was `${said} ${LATEST}` it is `said`: `packages/ui/Refusal.tsx:9, 17`, `ChosenActions.tsx:241`, `apps/ops/src/tasks/BulkActions.tsx:84`, `tasks/PaymentLinkActions.tsx:55`, `kit-templates/IssueKit.tsx:135`, `content/purchasing.ts:260`, and the re-export in `content/common.ts:14`. The page still reads itself again. Lines that write those words out themselves change only if they are in the list (`clients.ts:771` is).
- **Settings' names** (`src/policy/ops-settings-stock.ts:142, 161`): only `title` changes. The setting's `name`, `note` and keys stay. Run `npm run settings`, which writes `docs/settings.md`.
- **Activity's sentences** (`activity-sentences.ts`): a verb phrase with no full stop, the keys as they are. A curly apostrophe in `{name}’s` is the whole change on three rows.
- **A charge's question** (`no-shows.ts:187`): `who` no longer needs the name or the day. Drop its arguments and `noDay` if nothing else reads it. The group keeps `aria-describedby`.
- **A placeholder in a box** (`no-shows.ts:165, 250`): pass no `placeholder`. The box keeps its label.
- **A held referral** (`referrals.ts:36`): "Refuses the reward for good. Both clients are told.", under ticket 1's new labels.
- **Launch alerts** (`areas.ts`): the message shown to clients is not in the list. `ops-content.test.ts` holds it to what is sent.

### 4. Rows that wait

Each is the only thing that says why a greyed button is greyed. Leave these eighteen, and list them in the pull request. Ticket 15 takes them out as it keeps the button live.

- Group a: `common.ts:61, 62`, `dispatch.ts:246`, `tasks.ts:671` (now `:691`).
- Group b: `care.ts:319` (two), `found-us.ts:90, 91, 92, 93`.
- Group c: `kits.ts:120`, `purchasing.ts:238`, `stock.ts:191, 192`.
- Group d: `areas.ts:119`, `campaign-links.ts:79, 80, 81`.

Check each by its use: a cut that feeds `Missing`, a form's `missing` or a line under a greyed button waits. The shorter hints beside them change now.

### 5. After the words

As ticket 03, "After the words". Also:

- `npm run settings` in group c. `docs/settings.md` is the only generated file this row writes. If `src/config/words.json` changes, you have touched something outside this row.
- Every map named `errors` keeps `offline`, `not_permitted` and `unknown`: a cut never takes one.
- The pull request gives: rows changed, cut, waiting, listed twice, not found. They add up to 657.

## Not in scope

- `apps/ops/src/flows/`, `content/flows.ts` and any word of the WhatsApp flows page.
- Changes 7 to 10: "No technician", "demo" on Dispatch, "On leave", "Nobody yet". They come with rows 23, 28 and 29.
- The order of a drawer's buttons, words on main buttons, and boxes around bare words: rows 11 to 18.
- WhatsApp messages, job sheet lines and reasons that ops write in the console.
- Any line not in the list, but for the three named under "The line under each kind on Today".

## Done when

- Every row is changed, cut, waiting or listed as not found.
- Each page touched is pictured before and after at 1440 px, and at 390 px where the console has a phone page: no empty row, no doubled rule, nothing moved but up.
- `docs/settings.md` matches its source.

**Checks by name**

- `test/node/apps/ops/ops-content.test.ts`, `ops-error-maps.test.ts`, `activity-sentences.test.ts`, `marketing-words.test.ts`, `ops-settings.test.ts`, `ops-dispatch-reasons.test.ts`, `ops-dates-and-names.test.ts`
- `test/node/apps/ops/dom/ops-today-homes.test.ts`, `ops-rule-refusals.test.ts`, `ops-task-views.test.ts`
- `test/dom/ui-chosen-actions.test.ts:330` and `test/dom/ops-form-refusal.test.ts` read `LATEST`: they look for the refusal alone.
- `e2e/ops/today.e2e.ts:119-126` reads `tasks.why`: the row names its kind, its count and when it is due.
- `test/node/tooling/settings-doc.test.ts`, `test/node/policy/policy-small-rules.test.ts`, `test/worker/purchasing/purchase-orders.test.ts`
- `test/node/front-ends/sent-words.test.ts`, `css-module-classes.test.ts`
- `test/node/architecture/copy-typography.test.ts`, `copy-lint.test.ts`, `they-not-he.test.ts`, `console-action-icons.test.ts`, `test/node/tooling/e2e-copy.test.ts`
- The `e2e/ops/` and `test/dom/ops-*` tests of each page touched.

No path here is in `SENSITIVE_PATHS`.

## Questions asked

1. Are the new words right? **Answer:** "Approve all the words"
2. May the layout change? **Answer:** "Ensure that the layout changes only in these spots"

## Open

- A cut that would leave a button, a box or a drawer with no name: leave the line, and list it in the pull request.
- A row whose new words are untrue of what the code does today: leave the line, and list it.
- Words that are neither today's nor in the list: write none.
