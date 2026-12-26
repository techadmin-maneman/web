# 0460. The main act in words, the rest one icon a verb

- Status: accepted, on the owner's answer of 23 December 2026: "Words on the main button"
- Date: 2026-12-25
- Topic: The ops console
- Supersedes [0316](0316-every-console-action-an-icon.md)
- Amends [0076](0076-one-ui-layer-and-one-api-client.md), which names more looks and other heights for the shared button

## Context

Every action in the console was its icon alone, Save included. The icons drifted: one act had several (a call logged was a
clipboard on a client and a phone on a lead), and one icon stood for several acts (a paper plane sent, claimed, issued
and published). On the two phone apps, words that act were underlined like links.

## Decision

1. **The main act of a page or a drawer is in words on the console**, as is the last press of what cannot be undone:
   `Button`'s `primary`, `gold` and `destructive`. Cancel, Keep it and Back are always in words. One main button a page,
   one a drawer. A chat's Send, beside what is typed, is neither: it is its icon, by `words={false}`.
2. **Any other act there is the icon of its verb, from `VERBS`** (`packages/brand/action-icons.ts`), its words its name
   and its tip. No two verbs share an icon. A verb with none, such as withdraw, uphold or release, is in words:
   `words` on the button. So is one that shares a verb's word and not its meaning, as erasing a person or closing an order:
   `console-action-icons.test.ts` names each.
3. **Confirming takes the look of the act.** It is in words; red, white on red, only when it cannot be undone.
4. **At a foot, Cancel comes first and the main act last**, in the markup too, so the keyboard meets them in that order. A drawer
   with boxes to fill has its Cancel at the foot; given nothing else to do, it closes the drawer. Remove stands between
   the two.
5. **Whatever does something has a box, on every surface.** Underlined words go to another page. A `TextButton` is a
   record's name in a list, or a piece of content, that opens it, and nothing else. The site's wait for its own redesign.
6. **One that cannot act yet keeps saying what it waits for.** On the console it is `aria-disabled` rather than
   `disabled`, so the pointer and the keyboard still reach it, and its tip says what is missing.
7. **Only the button pressed turns busy.** Busy is never disabled. The others that wait on it send nothing meanwhile and
   keep their look and the keyboard (`packages/ui/usePressed.ts`). One that sends nothing itself, and only opens or
   steps back, may go off as it did: `busy-buttons.test.ts` lists each.
8. The icons stay Lucide's, each joined into one path.
9. **The buttons of one row are one height.** Small in a table's row, a card, a panel's or a chat's head, a chat's
   foot, where they share a phone's line with the switch, a task's own drawer, and the flow builder's; the usual size at
   any other drawer's foot and in a page's head.
   One stands smaller on purpose: Clear on the bar of what is chosen, quieter than what is done with those.

## Consequences

- A new act on the console takes a verb there is, adds one with an icon of its own, or is in words.
- The flows' screens keep their own icons, and at a foot their main act first and Cancel last, until they are drawn again.
- Tests: `test/node/architecture/console-action-icons.test.ts`, `test/node/architecture/bare-words.test.ts`,
  `test/node/architecture/busy-buttons.test.ts`, `test/node/packages/brand-verbs.test.ts`,
  `test/node/architecture/cancel-size.test.ts`, `test/dom/ui-button.test.ts`, `test/dom/sent-once.test.ts`, `e2e/ops/action-tips.e2e.ts`.
