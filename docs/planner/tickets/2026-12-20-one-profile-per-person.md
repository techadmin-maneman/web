# One profile per person with a Timeline first; Growth sees leads only

- **Asked:** "One profile per person; Growth sees leads only" (the heading of ask 7 in the owner's tech plan for the
  week of 21 December 2026; the asks were confirmed one by one with the owner on 18–19 December)
- **Area:** console, API
- **Size:** M

## Means

Every person has one profile page, opened from both the Clients and the Leads lists, with a new Timeline tab first that
shows their whole story, newest first. The rest of the page stays as it is. Growth keeps a lead's profile but is
refused once the person is a client.

## Now

- A lead already opens the client page (`/clients/:id`, `apps/ops/src/route.ts`), with one extra tab, Follow-up, while
  they are a lead (`apps/ops/src/clients/ClientScreen.tsx`, line 154). The Leads page is a list, not a profile.
- The page has a head (name, stage, since when; Edit, Call, WhatsApp, Book a visit;
  `apps/ops/src/clients/ClientHead.tsx`),
  the journey steps, a booking panel, open tasks, tabs (Follow-up, Visits, Hair patches, Payments, Messages, How they
  found us, Consents, Photos, History) and a side column (current patch, At a glance, address, alerts, staff notes;
  `apps/ops/src/clients/ClientAside.tsx`).
- Since #1126 the head also flags a number not yet shown to be theirs, and a notice above the page names another
  record a mistyped number may have made, to open (`SameAs` in `apps/ops/src/clients/ClientHead.tsx`, ADR 0419).
- Each tab holds its own records, so nothing shows the whole story in order. The kit's `packages/ui/Timeline.tsx` has
  no newest-first order.
- The page's reads need `clients_care: view` (`src/policy/console-routes.ts`, line 142), which Growth holds today
  (`src/policy/roles.ts`, line 62). Who counts as a lead is `leadSql` (`src/domain/clients/leads.ts`).

## Change

- A Timeline tab, opened first for everyone: one list, newest first, of contacts logged, follow-ups set, stage changes,
  chats (one line a day with the last message), tasks opened and closed (ask 23), visits booked, moved, done or
  cancelled, payments and refunds, custom orders, try-ons (ask 39), consents and staff notes. Each line shows when,
  who and what, opens its record, and can be filtered by kind.
- Follow-up stays for leads; its contact history moves into the Timeline.
- The Clients and Leads lists both open this page. The rest of the page stays as it is.
- Growth loses `clients_care: view`. The page's reads let Growth open a person only while they are a lead (`leadSql`),
  so Growth keeps the lead profile and is refused once the person is a client.
- The `/api/clients/{id}/*` reads open to Growth for a lead (`orGrowthsLead("clients_care", "view")`,
  `src/policy/route-need.ts`): the record (`GET /api/clients/{id}`), the Timeline, consents (`/consents`), notes
  (`/notes`) and try-ons. Never open to Growth: export (`/export.html`), pieces (`/pieces`) and merge (`/merge`).
- On a lead's page a Growth login sees the same-person notice without the client's name or link once the other record
  is a client.
- Built from: "Person's page | New first tab, `Timeline`, newest first; each line opens its record" (the plan's screen
  by screen row for ask 7). New parts first: a newest-first order for `Timeline` goes into `packages/ui` and `/_kit`,
  in the light and dark themes, before any screen uses it.

## Not in scope

- Any other change to the page: the head, journey steps, booking panel, open tasks, the other tabs and the side column
  stay as they are.
- What any role other than Growth may open.

## Done when

- A test person shows a contact, a visit, a payment and a note in order on the Timeline.
- A Growth login opens a lead's page and is refused on a client's: a refusal test per `/api/clients/{id}/*` read for a
  client, and export, pieces and merge refused for a lead too.
- On a lead's page a Growth login sees the same-person notice with no client name or link once the other record is a
  client.

## Questions asked

1. Confirmed one by one with the owner on 18–19 December 2026 and written up as ask 7 of the tech plan for the week of
   21 December 2026. **Answer (the plan's heading for the ask):** "One profile per person; Growth sees leads only"
2. Said back: the Clients and Leads lists open one profile page whose first tab is a Timeline of everything that
   happened, newest first, each line opening its record. Growth opens a person only while they are a lead. Is that
   right? **Answer:** the owner approved the whole plan: "Implement this tech plan", then "Yes, two at a time" (20
   December 2026)

## Open

- Build order: PR 5 of the plan, with asks 21 and 39; needs nothing first. PRs 6 and 8 need it merged.
- Tasks opened and closed show their times from `task_spans` here; their how and who on the Timeline is finished in PR
  15, from ask 23's `task_exits` (built after this one). Try-ons come from ask 39 in this pull request.
- Default (from this ask's rule that Growth sees leads only): the same-person notice on a lead's page names no client to
  a Growth login. The worker confirms it with the owner.
