# Patterns

[The design standard](design-standard.md) says how every screen looks and works; this page says which part of `packages/ui` does each thing, and how to call it. Where a part falls short of the standard, the line says what to use until it changes.

Every part is in the kit: run a local console (`npm run dev:ops`, or the local build) and open `/_kit` to see each one in its states, on paper and on the ink. The nightly fidelity run shoots the kit, in the light theme and the dark, to `docs/fidelity/ops/`.

## The parts

Take every control and every recurring piece from `packages/ui`; a screen's own stylesheet sets only where a part stands, never its colour or size (`test/node/architecture/shared-controls.test.ts`, `test/node/front-ends/ui-package.test.ts`).

- **Text** is a named style, never a size. The standard has eight: display (site only), page title, section, card, body, secondary, caption, figure. Until the shared styles take those names, use `typeLook("title-3")` and the others in `packages/ui/type.ts`.
- **Colour** is a role where a part can stand on either ground: `--surface`, `--on-surface`, `--on-surface-muted`, `--border-subtle`, `--border-control`, `--status-*`. A screen on the ink says so with `data-ground="ink"` on its root, and every part beneath follows.
- **Sizes** come from the scale and the spaces in `packages/brand`; a size only one app draws is in that app's `src/styles/tokens.css`.

- **New parts first**: a part the kit lacks goes into `packages/ui` and `/_kit`, in the light and dark themes, before any screen uses it.
- **A period** is a `DateRange` (`DateRangeField` in a form), never two date boxes; **a time of day** is a `TimePicker`. A single day is a `DateInput`, and the booking grid keeps `DateStrip` and `TimeChoice`.

## Opening and changing

- **A row opens its record**, and the whole row is pressed: a client, a lead, a technician or a supplier opens a page, anything else the right drawer. `packages/ui/Table.tsx` holds both. An action on a row or a page opens a `FormDrawer` from the right, titled for what it does; a list of people behind a figure opens in a `Drawer` from the right too.
- **A value** reads as its name, its words and Change, and Change opens a step in the right drawer: the name, the box with its unit, the value now, Cancel and Save. Nothing you edit opens in the centre, and no value is edited straight in a table cell. Until the shared part changes, use `EditableRow`, which opens a dialog on a page and in place inside a drawer.
- **A button** in the console is in words where it is the page's or the drawer's one main button. The rest are their icon from `packages/brand/action-icons.ts`, one icon for each kind of action, with its name read aloud and shown on hover. Until the shared part changes, a `Button` given an `icon` draws that icon alone, the main button's too.
- **In the technician and client apps** a bottom `Sheet` takes the drawer's place, and an act that asks first asks in a `ConfirmSheet`.

## What asks first, and what saves with Undo

**Asks first.** One question, whose button repeats the act: "Refund Rs. 2,000". Cancel or No stands on the left. It asks in the right drawer on the console, and in a sheet in the apps. The lists here say which kinds of act, not every one: a question asked today that is on neither list, such as before a colleague's role or a service's access is taken away, goes on asking.

- **Money,** such as a refund, a payment recorded by hand, a charge or its waiver, free visits, a payment link, a month's pay, or an order approved.
- **Stock,** such as a move, a write-off, a count, a hand-back, a loss, a claim or a recall.
- **A message to a person,** such as a cohort's, or an act that tells the client: a visit moved or cancelled, a held referral refused. A chat reply does not ask.
- **Anything permanent,** such as deleting for good, erasing a client, approving a number change, publishing wording, revoking a phone, or switching a technician or a city off.

**Saves at once, with one message at the foot and Undo.**

- **A value changed,** as a name, a note, a date or an owner. It is not reviewed and then confirmed.
- **Something added.**
- **A removal that can be put back,** as a note, an alert or a price to come.
- **A pause or a switch off that can be switched on again,** as a partner's or a discount code's.

An item logged during a visit goes at once, and does not ask.

**The parts, until the shared ones change.** In Settings a write goes only from an `EditableRow`, an `AddForm`, a `DeleteAction`, an action on the rows chosen, or a list's own buttons (`test/node/apps/ops/ops-settings-writes.test.ts`).

- **A value on its own row** is an `EditableRow`, sent by Enter or Save; **something added** is an `AddForm`, sent by its own Add; **several boxes changed together** are a form in a `FormDrawer` with its own Cancel and Save.
- **The foot of a form** is `FormRefusal`, then `CancelButton`, then `SubmitButton`. Until they change, most of the console's forms, `AddForm`, `DeleteAction` and an `EditableRow` opened in a drawer put the act before Cancel and a refusal beneath both, and a `CheckPanel` puts the act before Cancel. Never copy that order into a new form.
- **A question** is a `ConfirmSheet`. Until the shared part changes, it is a sheet at the foot of the screen, on the console too, and its answers stand one above the other. In the client and technician apps it takes `onPaper` and not `safeLast`, which puts No on top. The console never passes `onPaper`, whose words cannot be read in its dark theme; there the act is on top and No beneath. For a removal it is a `DeleteAction`, which names what goes; for a form's act on the first list, a `CheckPanel`, as `apps/ops/src/cities/SwitchOff.tsx` does, each change in it read as "Field: was → now", with no full stop. A `CheckPanel` still says Confirm, not the act.
- **Archive and Restore** copy `apps/ops/src/items/Retirement.tsx` (retiring asks for a day, restoring is one press) or `DeleteAction`'s archive, never `CheckPanel`.
- **A drawer stays open** until its write is answered ([ADR 0405](decisions/0405-a-write-holds-its-drawer.md)).
- **A refusal** shows just above the form's buttons, in the form's own words for its code, with the form still open to send again or go back. Use `FormRefusal`, above the buttons.

## Saying what happened

- **What was saved** is one message at the foot, with Undo where it can be put back. Until the shared part changes, use `Toast`, which has no Undo, with `fullWidth` in the client and technician apps.
- **An error** in a form stands just above its buttons, and a box's own goes in its `Field`, which ties it to the box. An error after a single press is in the message at the foot; until the shared part changes, use an `InlineMessage` with the `error` tone. It is said at once (an alert), a saved line when the reader is next free (a status).
- **A note** is an `InlineMessage` with the `note` tone.
- **Nothing to show** is an `EmptyState`: on a page, a line and one beneath it, in IBM Plex Sans as every line is; in a console panel or table, a glyph in a ring and one line (`look="panel"`); in a narrow card at a page's side, one muted line (`look="line"`). Say the state, never how the system works: "Nothing to count today", not "Tasks come round each morning".
- **Loading and a failed load** are `Loading` and `Failed` (`packages/ui/States.tsx`, through each app's `frame/`), with the call's reference beneath a failure.
- **A state beside what it is about** ("Prepaid", "At visit") is a badge in the colour of its state, the same on every screen: red for wrong, green for done, amber for waiting, grey for nothing to do, never gold. Until the shared tones change, use `Badge` with `attention` for waiting, which still draws brass on the console and navy in the apps, and `done`, which is not yet green in the technician app.

## Console pages

- **A list page** is one `Panel` with its title and count, `TableTools` above a `Table` (search, filters, sorting by `SortButton`, Show more), and an `EmptyState` in the panel when nothing matches. Example: Referrals (`apps/ops/src/referrals/ReferralsScreen.tsx`).
- **A detail page** is a head naming the record, `Tabs` for its parts, and a `Panel` a part; an action that changes the record opens in a `Drawer` from the right. Example: a client's page (`apps/ops/src/clients/ClientScreen.tsx`).
- **A settings page** is a `Panel` per subject, each rule an `EditableRow`. Example: Rules (`apps/ops/src/settings/Rules.tsx`).
- **Sections of one job** are a group (`SECTION_GROUPS`, `apps/ops/src/route.ts`): Inventory, Care and Data requests each have one entry in the navigation, and each of their pages is headed by the group's sections as tabs. A new section of such a job joins its group.
- **Ctrl K** (or ⌘K) opens Go to, from any page: the pages the person may open, by name, and clients by name or four digits of their number.
- **Words** are in `apps/<app>/src/content/`: staff copy says the state and the action only.
