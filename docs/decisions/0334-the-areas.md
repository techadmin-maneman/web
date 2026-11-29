# 0334. The areas: each route, rule and task in one, before roles decide

- Status: accepted
- Date: 2026-11-29
- Topic: The ops console

## Context

The owner approved the roles design on 25 November 2026 (`docs/ops-redesign/02-roles-and-access.md`): finer areas
than today's five departments, built-in and custom roles with a level per area, given at a place. It is built in
four or five releases, and the first puts every route, settings rule and group of tasks in an area. Grants stay in
force until the owner switches, so nobody's access changes yet.

## Decision

1. **The fifteen areas** are in `src/policy/areas.ts`:
   - Dispatch and field, Supply chain, Clients and Care, Money, Growth and Reports;
   - Settings · Business, Scheduling, Visits, Prices, Growth, Care, Inventory, Team and System.
2. **Each route's area** is in `src/policy/route-areas.ts`. It covers every route `ROUTE_NEEDS` lists except those
   anyone signed in may call, and no other.
   - Tasks and alerts keep to the caller's own areas (`OWN_AREAS`), as they keep to their own departments now.
   - Reading and changing the settings rules take the rule's own area (`BY_RULE`).
3. **Each settings rule's area** (`SETTING_AREAS`) is the Settings group whose page shows it. A test holds the two
   together.
4. **Each group of tasks' area** is in `TASK_AREAS`, from its department. The ones about stock and orders go to Supply
   chain, and admin's own tasks to Settings · Team.
5. **Cities and Areas count active clients within the reader's reach**, through `activeWithinReach`, as Packages
   does ([0313](0313-the-settings-screens-to-the-22-november-redesign.md)). Both read nationally today, so nothing
   changes until a city role may open them.
6. **The department table still decides** every call, and is unchanged. Roles, their data and the switch come next.

## Consequences

- Calls made in mapping, for the owner to check. The design names some sections in two places; each went to one:
  - **Words:** Growth, the design's area row, not Settings · Growth.
  - **The service area, pincodes and launches:** Growth, the area row, not Settings · Business.
  - **The Care team's shifts, leave, days off and names:** Clients and Care. Quick replies are read there and changed
    under Settings · Care.
  - **Pay grades:** Settings · Team, with grade rates. A technician's grade, and their pay, are Money.
  - **Suppliers, consumables, hair systems and service usage:** Supply chain. QC points: Settings · Inventory.
  - **Reports:** the driving report, Care numbers, the funnel's acquisition figures and targets' progress. Targets
    themselves: Settings · Business.
  - **A client's credits and a custom order's refund:** Money. A referral attached to a client: Growth. Held
    bookings: Dispatch and field.
- Tests: `test/node/policy/route-areas.test.ts` and `test/node/apps/ops/dom/ops-setting-areas.test.ts`.
