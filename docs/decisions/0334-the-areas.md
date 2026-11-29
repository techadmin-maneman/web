# 0334. The areas: each route, rule, task and alert in one, before roles decide

- Status: accepted
- Date: 2026-11-29
- Topic: The ops console

## Context

The owner approved the roles design on 25 November 2026 (`docs/ops-redesign/02-roles-and-access.md`): finer areas
than today's five departments, built-in and custom roles with a level per area, given at a place. It is built in
four or five releases, and the first puts every route, settings rule, group of tasks and kind of alert in an area.
Grants stay in force until the owner switches, so nobody's access changes yet.

The design names some sections in two areas, and its Reports row holds figures in rupees. The owner ruled each on
29 November, so that no role sees money the design keeps it from.

## Decision

1. **The fifteen areas** are in `src/policy/areas.ts`:
   - Dispatch and field, Supply chain, Clients and Care, Money, Growth and Reports;
   - Settings · Business, Scheduling, Visits, Prices, Growth, Care, Inventory, Team and System.
2. **Each route's area** is in `src/policy/route-areas.ts`. It covers every route `ROUTE_NEEDS` lists except those
   anyone signed in may call, and no other.
   - Tasks and alerts keep to the caller's own areas (`OWN_AREAS`), as they keep to their own departments now.
   - So does closing a task, which closes Care's and Supply chain's groups as well as Dispatch's.
   - Reading and changing the settings rules take the rule's own area (`BY_RULE`).
3. **Each settings rule's area** (`SETTING_AREAS`) is the Settings group whose page shows it. The exception is purchase
   orders' approval (the second approver's limit, approving one's own, rupees to one), which Finance sets, in Money. A
   test holds the rest to their pages.
4. **Each group of tasks' area** is in `TASK_AREAS`, from its department. Stock and order groups go to Supply chain;
   admin's own tasks go to Settings · Team.
5. **Each kind of alert's area** is `alertArea`, from its department.
   - Stock's alerts (low stock, expiring, a transfer overdue) go to Supply chain.
   - The system's go to Settings · System.
6. **The owner's rulings of 29 November:**
   - **Revenue figures:** targets' progress (revenue and CAC by city) is Money. The funnel (spend and first-fit
     revenue) is Growth, which reads it today.
   - **Discount codes:** made and switched off under Settings · Prices. They are read with Money, as is applying one on
     a visit.
   - **The price list:** packages and services are read with Money, and changed under Settings · Prices.
   - **Technician pay,** its grades and rates, is Money, as the design's Money row has it.
   - **Unchanged from the design's rows:** partners are Growth's, and so are the service area, pincodes, launches and
     words. The Care team's running is Clients and Care's.
   - **Arrival checks** (QC points) are Supply chain's, as the design's row names them.
7. **Cities and Areas count active clients within the reader's reach**, through `activeWithinReach`, as Packages
   does ([0313](0313-the-settings-screens-to-the-22-november-redesign.md)). Both read nationally today, so nothing
   changes until a city role may open them.
8. **The department table still decides** every call, unchanged.
   - The role check, `can` read from a person's roles, moves to the next release, with the roles and their data.
   - The check is a function of data that release defines: roles, their levels by area, and where each is given.
     Writing it now would fix that data's shape before its tables and screens are made.

## Consequences

The next release, where roles decide, must also carry:

- **A national read.** The route's national-or-own-place reading (`ownPlaces` in `ROUTE_NEEDS`), which the area table
  doesn't hold. It keeps Activity, targets' progress and partner statements national.
- **Checks made inside routes,** which name a department and need an area:
  - Waiving a no-show and refunding a dispute: Money manage.
  - Leaving a technician with no city: Dispatch and field manage, nationally.
  - Serving a city that isn't ready: Admin only, as the owner ruled.
  - The checks in the ops routes' own files, each naming a department: `src/routes/ops/remedies.ts`,
    `src/routes/ops/field.ts`, `src/routes/ops/stock.read.ts`, `src/routes/ops/stock.ts`, `src/routes/ops/tasks.ts`,
    `src/routes/ops/waitlist.ts` and `src/routes/ops/packages.ts`.
- **Figures kept to Money.** A city's prices and GST registrations on Cities show only to someone with Money there, as
  the owner ruled.

The remaining calls are recorded above, for the owner to check: decisions 2 to 6.

Tests: `test/node/policy/route-areas.test.ts` and `test/node/apps/ops/dom/ops-setting-areas.test.ts`.
