# 0450. One design standard

- Status: accepted
- Date: 2026-12-24
- Topic: The ops console
- Amends [0071](0071-what-ops-see-before-a-setting-changes.md): Review and Confirm, and a question for every one-press act
- Amends [0077](0077-a-token-scale-written-once.md): the names of the text styles
- Amends [0212](0212-editing-in-place.md): a value changed in place, "Saved" beside it, a removal that asks in place
- Amends [0239](0239-technician-light-look.md): the technician app's corners, and the line over a button that waits
- Amends [0252](0252-client-app-redesign.md): the client app's square corners, and what its message at the foot is for
- Amends [0262](0262-the-sites-typeface-and-palette.md): the site's square corners
- Amends [0313](0313-the-settings-screens-to-the-22-november-redesign.md): the small dialog Change opens
- Amends [0314](0314-change-everywhere-and-forms-in-a-grid.md): where Change opens
- Amends [0316](0316-every-console-action-an-icon.md): every action an icon, and one that waits doing nothing when pressed
- Amends [0333](0333-the-last-screens-as-drawn.md): the words "Keep held"

## Context

The site, the client app, the technician app and the console were each drawn from a brief of their own, and each brief
set its own corners, buttons and ways to save. The rules since lie in records, READMEs and briefs that disagree, so the
same act looks and works one way on one screen and another way on the next. The records' index has no topic for all four
surfaces, so this one stands under the console, where most of the change is.

## Decision

1. **[The design standard](../design-standard.md) is the one written standard** for how every screen looks and works:
   its rules, what each action does, how numbers and dates are written, and what a shared part must pass. Where another
   page, a record or a brief says something else, the standard wins.
2. **What it changes in the records above:**
   - 0071: only money, stock, messages and permanent acts ask first. Everything else saves at once, with one message at
     the foot and Undo. No change is reviewed and then confirmed. A question asked today that no list names, such as the
     one before a colleague's role or a service's access is taken away, stays.
   - 0077: the text styles are eight: display, page title, section, card, body, secondary, caption and figure.
   - 0212: a value changes in a step in the right drawer, or a sheet on a phone. The message at the foot says it saved.
     A removal that can be put back goes at once, with Undo; one that cannot asks first, in the drawer.
   - 0239: corners are 10, 14 and 20 px. No line stands over a button: it stays live, and a press marks what is missing.
   - 0252: the same three corners. The message at the foot says what was saved or removed, with Undo where it can be put
     back, and what was refused after a single press. A form's refusal stays in the form.
   - 0262: the same three corners on the site, which keeps its layout, its headline sizes and its words.
   - 0313: Change opens that same step, never a dialog in the centre.
   - 0314: the step is the same on a page and in a drawer, where it has Back.
   - 0316: a page's or a drawer's one main button is in words. The rest keep their icon, one for each action, with its
     name. An action that waits for something marks it when pressed.
   - 0333: a held referral is refused, and the button says so. What it does, and the reason it asks, stay.
3. **The standard wins over the briefs** (`docs/prompts/`) on corners, cards, disabled buttons and the heights of
   controls. The briefs and the prototypes still show each screen's layout: which blocks it has, and in what order.
4. **Screens move one pull request at a time.** Until a screen has moved, its code and its tests say what it does today.
5. **A pull request says what a person will see change:** the approved layout changes, the new words, and pictures from
   before and after. Anything else a person would notice is asked about before it is built.

## Consequences

- `docs/patterns.md`, `packages/ui/README.md`, `docs/front-ends.md`, the pull request template and the rule for drawing
  a screen now say what the standard says, and link it. `test/node/architecture/design-standard.test.ts`
  holds the links, the rules and the template's boxes.
- The briefs, the prototypes and the older records are not rewritten.
- For a while a part may fall short of the standard. `docs/patterns.md` then names the part to use until it changes.
