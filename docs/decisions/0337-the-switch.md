# 0337. The switch: roles decide, with a week to switch back

- Status: accepted. Amended 30 November 2026 by [0340](0340-grants-dropped.md): grants are dropped, so the switch and the week to switch back are gone; the rest stands.
- Date: 2026-11-29
- Topic: The ops console

## Context

[0335](0335-roles.md) added roles and who holds them, and [0336](0336-the-roles-screens.md) the screens. Grants still
decided. This release makes roles decide once a national Admin switches, and carries what [0334](0334-the-areas.md)
left for it. The owner ruled on 29 November 2026:

- Settings · Business, Scheduling and Visits, and Messages' chats and Care team, read the person's own city or zone.
- "Use roles" also turns access control on.
- Someone with no role at the switch is allowed, and sees nothing once access control is on.
- Each proposal that narrows a person's access says what they lose, and may be changed before switching.
- Grants may decide again for a week; access control stays on if they do.

## Decision

1. **One decision** (`src/policy/decide.ts`). A need names its department for grants and its area for roles.
   - **Route needs:** take their area from `ROUTE_AREAS`. A route kept to each caller's areas may be met in any area;
     a page of rules in any rule's area.
   - **Needs inside routes:** each names its own area. Waiving a no-show and refunding a dispute ask Money. Leaving a
     technician without a city asks Dispatch and field, nationally. Serving a city that isn't ready asks Settings ·
     Business MANAGE nationally, which among the built-in roles only Admin holds.
   - **Where it is met:** `meetsNeed`, `reached` and `routesOpen` ask grants until the caller's access carries roles,
     then the roles. A read not kept to the caller's places asks a role given nationally.
   - **The Staff list's own rules** (who may see, change and run it) read Settings · Team at each place as Admin there
     (`teamCaller`).
   - **Service tokens** keep their own list under either.
2. **Roles are read per call** (`callerAccessOf`) once `staff_access_mode.model` is `roles`: a built-in role's levels
   from the release, the business's own from `role_levels`. A bootstrap admin holds Admin nationally.
3. **Own-place reads** (ruling 18). These apply under grants too, since the routes now narrow what they return.
   - Read from any place, being the same everywhere: Settings' rules, day times, the job sheet, the Care team rota.
   - Narrowed to the reader's cities: Cities (its zones and rules with it), closed days, the service area, and the
     Care inbox.
   - A chat is its client's city's, checked at the chat route's own level: reading it asks View there, answering it
     Act there. A stranger's names no city and is reached only from everywhere. This narrows
     [0129](0129-the-care-inbox.md)'s one central team to each city's Care where Care is given by city.
   - Under roles, Settings lists only the rules in areas the reader reaches (every rule while the list is not
     enforced), and a rule changes only with its own area's MANAGE, nationally. The console opens a page of rules,
     and offers each rule's Change, the same way.
   - A city's prices, and its state's GST registration, show on Cities only where the reader has Money.
   - Activity, targets' progress and partner statements stay national, as 0334 has them.
4. **The switch** (`POST /api/access/roles`, migration 0243).
   - Only whoever runs access, a person, makes it, even while the list is not enforced: Admin MANAGE nationally under
     grants, Settings · Team MANAGE given nationally under roles, which among the built-in roles only Admin holds.
   - "Use roles" gives the roles the admin confirmed from the proposal, makes roles decide, and turns access control
     on, in one batch, audited `access.roles_use`.
   - It is refused when nobody active would hold Admin nationally.
   - For a week after (`roles_since`), "Switch back" lets grants decide again, audited `access.roles_back`; access
     control stays on. After the week it is refused (`window_passed`), and the last access release drops grants.
5. **The last national Admin is kept in the write itself** (`src/domain/ops/last-admin.ts`). Taking back a national
   Admin role, switching off or removing someone who holds Admin, and dropping an Admin grant are each written only
   while another active person holds Admin nationally. Every statement of the batch carries that test, which the change
   itself cannot alter, so two admins acting at once cannot both pass.
6. **The console** decides by roles where whoami says roles decide (`model`, and the caller's `roles`).
   - Staff shows the switch to whoever runs access: everyone listed, those switched off too (their roles are given,
     for when they are let in again), each person's proposal ticked to be given, and where a level would move, by area
     and place. One holding no role and offered none is told they will see nothing.
   - Use roles asks for ROLES to be typed. For the week after, Staff says when roles took over and offers Switch back.

## Consequences

- Until a national Admin switches, nothing changes for anyone but what ruling 18 opens and the money ruling hides.
- What a person loses is worked out from their grants' departments, each as its areas (`DEPARTMENT_AREAS`), against
  the roles ticked for them.
- Left for later:
  - The service area's map, reach and stop-impact reads, and every change of a city's own settings, stay national.
  - A city's own rules are read in its city, and changed nationally, until the owner asks otherwise.
  - Three things still read grants after the switch, until the last access release moves them to roles with dropping
    grants: who is on the Care team and gets a client's first chat (`src/domain/care/care-people.ts`), the lead alerts
    pushed to Care on shift (`src/domain/leads/lead-alerts.ts`), and the Zoho dashboards each person is shared
    (`src/domain/analytics/access.ts`).
  - A service token acting as a person (staging) holds that person's roles alone, never a bootstrap admin's.
- Tests:
  - `test/node/policy/decide.test.ts`, including the table test that gives every route an area;
  - the switch's own tests, which [0340](0340-grants-dropped.md) took out with it, and
    `test/worker/ops/last-admin.test.ts`;
  - the own-place reads in `test/worker/ops/own-place-reads.test.ts`, `staff-access.test.ts` and
    `growth-places.test.ts`;
  - the console under roles in `test/node/apps/ops/dom/ops-access.test.ts`, and what a person would lose in
    `ops-role-preview.test.ts`.
