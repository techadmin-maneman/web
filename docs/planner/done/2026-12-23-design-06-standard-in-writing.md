# The design standard, in writing

- **Asked:** "I want to set world class design rules across all surfaces and fix all inconsistencies" (22 December 2026)
- **Plan row:** 6
- **Area:** docs
- **Size:** M
- **Needs first:** nothing
- **May change what a person sees:** nothing. No layout change, and no code.

## Means

The repo holds one written standard, and no other page tells a builder something else. Every pull request states its layout changes and new words, and shows before and after. Anything else a person would notice needs a yes before it is built.

## Now

The old rules are in five kinds of place. Each contradiction, with what replaces it:

**Pages to change**

| Path and line                              | Says today                                                                                                            | Standard                                                                                   |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `docs/patterns.md:9`                       | Nine text styles by other names                                                                                       | Rule 1: eight styles                                                                       |
| `docs/patterns.md:18`                      | A row opens "a page or a drawer"                                                                                      | Rule 7: people and suppliers a page, the rest the right drawer                             |
| `docs/patterns.md:19`                      | On a page, Change opens the small dialog                                                                              | Rule 8: a step in the right drawer; nothing you edit opens in the centre                   |
| `docs/patterns.md:20`                      | A console button is its icon                                                                                          | Rule 10: words on the one main button, icons with their name for the rest                  |
| `docs/patterns.md:21`                      | An act that cannot be undone asks                                                                                     | Rule 11: money, stock, messages to people and permanent acts ask                           |
| `docs/patterns.md:25, 27, 28, 30, 31, 32`  | Every write is checked before it goes: Review the change, a question for a pause or a switch, asking before a removal | Rules 11 and 12: the ask-first list asks; the rest saves at once with one message and Undo |
| `docs/patterns.md:34`                      | A refusal shows beneath the form                                                                                      | Rule 13: just above its buttons                                                            |
| `docs/patterns.md:38`                      | A saved line stands where the change was made                                                                         | Rule 12: one message at the foot, with Undo                                                |
| `docs/patterns.md:39`                      | An empty page's line is in the serif                                                                                  | Rule 1: IBM Plex Sans                                                                      |
| `docs/patterns.md:41`                      | A state badge in brass                                                                                                | Rules 3 and 19: gold is never a state                                                      |
| `packages/ui/README.md:171, 172, 178, 179` | Which acts ask, "Saved" beside a value, edits in place, Delete asks once                                              | Rules 8, 11, 12                                                                            |
| `packages/ui/README.md:181`                | An error stands beside its button                                                                                     | Rule 13                                                                                    |
| `packages/ui/README.md:182`                | The brass tone for a state                                                                                            | Rules 3 and 19                                                                             |
| `packages/ui/README.md:192`                | A screen's own class wins over a shared part                                                                          | Rule 25: a shared part takes no styling from a screen                                      |
| `docs/front-ends.md:114, 116`              | A departure from a board goes in ADR 0025; an app's screen is held against its redesign's prototype                   | The standard and the approved drawing come first; the old prototype shows the layout only  |
| `.claude/rules/designs.md:5`               | "Wording is never sent for approval."                                                                                 | Words change only as an approved list says                                                 |
| `.claude/rules/designs.md:14-16`           | A figure or button nobody acts on goes                                                                                | Rule 22: every page keeps its blocks, order and tabs                                       |
| `.claude/rules/designs.md:19-20, 24`       | Draw a better version than the ticket, and two options                                                                | A plan row with an approved drawing is built as drawn                                      |
| `.claude/skills/pr/SKILL.md:80-83`         | The description goes to a file, with no word of the template                                                          | It follows the template, and a thing nobody approved is asked about first                  |

**Decision records** (never rewritten: a later record changes them)

- `0071:62-68` Review, Confirm and a question for every one-press act.
- `0077:59` the names of the text styles.
- `0212:14, 15, 18` a value changed in place, "Saved" beside it, a delete that asks in place.
- `0239:23, 26, 32-33, 40` the technician app's 4 px and 2 px corners, and the line over a dim button.
- `0252:22, 30` square corners, and what a toast is for. `0262:31` square corners on the site.
- `0313:27-32` and `0314:29` the small dialog.
- `0316:17, 32` every action an icon alone, and a waiting action that a tap does nothing to.
- `0333:46` "Keep held".

**Briefs** (word for word, never edited: `docs/prompts/README.md`)

- `tech-redesign.md:19` no cards with borders; `:22, 136, 174` a disabled button with a helper line; `:49` corners; `:286`.
- `client-redesign.md:45, 72-74, 115, 228, 317` square corners and no bordered cards; `:80, 197` a disabled button's line.
- `site-redesign.md:21, 48, 227` square corners.
- `ops-redesign.md:56` 6 px corners; `:62` 34 px controls; `:181` "9 am".
- `phase2-frontend.md:150, 198, 225, 236` sizes and buttons that stay disabled. Its hash is pinned by `test/node/architecture/briefs-and-designs.test.ts`.

The rule against cards stands only in those two briefs. `design/brand/README.md` and `packages/brand/README.md` have none.

**Comments and tests in the code** are true of the code as it is, so they stay until the row that changes the code: `packages/ui/icon-actions.ts:1-3`, `Button.tsx:109`, `ActionContent.tsx:1` and `test/node/architecture/console-action-icons.test.ts` (row 11); `Missing.tsx:1`, `ActionBar.tsx:1-3` (rows 15, 18); `change-in-dialog.ts:1`, `EditableRow.tsx:2`, `Drawer.tsx:5` and `test/node/apps/ops/ops-settings-writes.test.ts` (row 17); `apps/app/src/styles/look.css:4, 48`, `site/src/styles/tokens-site.css:10` (row 07).

**Drawings**

None.

**Start from**

- `STANDARD.md`
- `docs/patterns.md`, whole. `packages/ui/README.md:163-196`
- `docs/decisions/0314-change-everywhere-and-forms-in-a-grid.md`, `0316-every-console-action-an-icon.md`
- `.claude/rules/designs.md`, `.github/pull_request_template.md`, `.claude/skills/pr/SKILL.md:77-90`
- `scripts/lib/adr-index.ts:31-60`

## Change

1. **`design-standard.md` in `docs/` (new).** From `STANDARD.md`, in this order: the 25 rules, "What each action does" (the Console and Both apps columns only), "Numbers and dates", "The bar", and "How it stays this way". Leave out names, the plan, the day counts, the audit's findings, the lines that name a workbook, and the Today columns. Open with two lines:
   - "How every screen of the site, the client app, the technician app and the console looks and works. Where another page says something else, this one wins."
   - "Screens move to it one pull request at a time. Until a screen has moved, its code and its tests say what it does today."
     Add under the rules: buttons at the foot of a question or a drawer stand with Cancel or No on the left and the act on the right; a share is whole from 10% up, with one decimal below 10%; the site keeps its layout, its headline sizes and its words; a phone's buttons are never under 48 px.
2. **A decision record (new),** "One design standard", with the next free number (0443 on main today). Topic: The ops console, as no topic covers all four. It amends 0071, 0077, 0212, 0239, 0252, 0262, 0313, 0314, 0316 and 0333, one line each on what changes. It says that the standard wins over the briefs on corners, cards, disabled buttons and control heights, and that the briefs and prototypes still show each screen's layout. Then `npm run adr-index`.
3. **`docs/patterns.md`.** Start with a link to the standard. Rewrite the lines in the table above in the standard's words, a line each. Keep every line that names a part and how to call it, and name no part that does not exist yet: where today's part falls short of the rule, say "until the shared part changes, use `EditableRow`". Replace the section "Sending a change" with the two lists: what asks first, and what saves with Undo.
4. **`packages/ui/README.md`,** the lines above only. The table of parts changes with each part. The words "Saving", "Deleting", "Nothing to show", "An error", "A status" and "A chosen option" stay as names: `ui-readme.test.ts` looks for them.
5. **`docs/front-ends.md:114, 116` and `docs/README.md`:** as the table says; add a row for the standard under "Start".
6. **`.claude/rules/designs.md`.** Line 5 becomes "Words change only as an approved list says." At the head of "Before any drawing" add: "A row of the design standard's plan has its drawing already: build that, and skip to After the yes. Nothing here lets a screen gain, lose or move a block." The rest stays for new designs.
7. **`.github/pull_request_template.md`.** After "How it was tested", add:

   ```
   ## What a person will see change

   <!-- One of: "No layout change", or the approved change numbers, a line each: what moved, and where. -->

   <!-- New words on screen, a line each, and the approved list each is in. "No new words" if none. -->

   <!-- Before and after pictures of every screen touched, side by side, invented people only: 390 px, and 1440 px where there is a laptop page. "Nothing on screen" if none is. -->
   ```

   and in "Before marking it ready", after the title's line:

   ```
   - [ ] Layout changes only as the approved change numbers above say. Every other screen keeps its blocks, order, tabs and columns
   - [ ] Words change only as an approved list says, and each new word is on one
   - [ ] Nothing else a person would notice changed: nothing moved, added or removed, and no other price, rule or message. Anything more was asked about before it was built, and the owner's yes is quoted above, with today beside the new
   - [ ] Every part comes from `packages/ui`, and follows the [design standard](../docs/design-standard.md)
   ```

   The template's own last box, about a label, stays as it is.

8. **`.claude/skills/pr/SKILL.md`,** step 7. What it says of opening it ready and of the labels stays word for word. Add three sentences before "Open it ready":
   - "The description follows `.github/pull_request_template.md`: every heading filled in and every box ticked, but the one about a label, which is the owner's."
   - "Do not build what a person would notice and the ticket does not give, a new word on screen included: set `Status: question` with today's and the new side by side, and stop."
   - "Where the ticket's Open says the owner looks first, set `Status: question` with the paths of today's and the new pictures, side by side, and wait for the yes before opening."
9. **`CONTRIBUTING.md`,** "When a person must look": one line more. "A change a person would notice, beyond the approved change numbers and word lists, is not built before the owner's yes, whatever it touches."

## Not in scope

- Any change to a stylesheet, a component, a guard test or a comment in code.
- Editing a brief, a prototype, `design/` or an old decision record.
- The ask-first list act by act: row 20 writes it as code and links it here.
- A check in CI that reads the description.
- The WhatsApp flows page, whose rules are its own.

## Done when

- No line in the first table says what it said. A search of `docs/patterns.md`, `docs/front-ends.md`, `packages/ui/README.md` and `.claude/` for "small dialog", "Review the change", "square corners", "icon alone" and "never sent for approval" finds only text that the standard agrees with.
- The new record shows under "Changed by" on all ten.
- This pull request uses the new template itself and says "No layout change".

**Checks by name**

- `test/node/tooling/adr-index.test.ts`, `docs-paths.test.ts`, `planner.test.ts`
- `test/node/front-ends/ui-readme.test.ts`
- `test/node/architecture/adr-citations.test.ts`, `cited-paths.test.ts`, `briefs-and-designs.test.ts`, `start-here-map.test.ts`, `they-not-he.test.ts`
- `design-standard.test.ts` in `test/node/architecture/` (new): the standard has rules 1 to 25; `docs/patterns.md`, `packages/ui/README.md`, `docs/README.md` and the pull request template link it; the template has the three boxes on layout, words and anything else.

## Questions asked

1. May the layout change? **Answer:** "Ensure that the layout changes only in these spots"

## Open

- A written rule not listed here that the standard contradicts and that decides more than looks (who may do an act, a price, a message, a consent): none found.
- For row 20: `0299:46` says one tap books a fit today, with no question after. The approved list makes it ask, so the pull request that builds the question amends that record.
