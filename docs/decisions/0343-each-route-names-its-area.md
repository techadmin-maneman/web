# 0343. Each route names its area alone

- Status: accepted
- Amends [0334](0334-the-areas.md), [0336](0336-the-roles-screens.md) and [0337](0337-the-switch.md)
- Date: 2026-11-30
- Topic: The ops console

## Context

[0334](0334-the-areas.md) put each ops route's area in a second table, `src/policy/route-areas.ts`. It sat beside
`ROUTE_NEEDS`, which named each route's department for grants. [0340](0340-grants-dropped.md) dropped grants, so a
route's department decides nothing. Every new route still had to go in both tables. On 30 November 2026 the owner
asked for this work, with the cleanup of [0342](0342-grants-dropped-before-launch.md).

## Decision

1. **One table.** `ROUTE_NEEDS` (`src/policy/console-routes.ts`) names each route's area and level, and `ownPlaces`
   where the route keeps to the caller's places. `route-areas.ts` and `ROUTE_AREAS` are gone, and no need names a
   department.
2. **Tasks and alerts** keep to each caller's own areas (`ownAreas`), and may be met in any area. So does closing a
   task. `ownAreas` takes the place of `OWN_AREAS` and `OWN_DEPARTMENTS`.
3. **Settings' rules.** Reading and changing them ask any rule's area (`RULES`), and each rule its own (`ruleNeed`),
   as before.
4. **Needs made inside routes** name only their area. These are waiving a no-show, refunding a dispute, leaving a
   technician without a city, and the checks in the ops routes' own files.
5. **The refused-call log** (`staff_access_would_refuse`, `staff_access_refused`) names what was asked by area, such
   as `clients_care:view`. Several areas are joined by `|`, and a route kept to the caller's own areas shows as `own`.
   Only tests read the field.
6. **`TASK_DEPARTMENTS` goes:** `TASK_AREAS` decides each group of tasks, and nothing else read it. Departments
   stay where a record still names one: a kind of alert (`alertDepartment`), and a task written on the board
   (`DEPARTMENT_AREAS`).

## Consequences

- **Nobody's access changes.** Each route asks the same area, level and places as before. A one-off script compared
  the new table with main's two tables, and found no differences. It covered 336 routes, 45 groups of tasks, and the
  alert needs over 18 kinds.
- **A new route goes in one place.** `test/node/policy/route-areas.test.ts` fails on a route with no area, and
  `test/node/policy/decide.test.ts` on one that Admin, given nationally, cannot open.
- **What they'll see** ([0336](0336-the-roles-screens.md)) now reads `ROUTE_NEEDS` and `RULES` in place of
  `ROUTE_AREAS`.
