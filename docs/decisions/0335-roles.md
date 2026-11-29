# 0335. Roles: the built-in ones, the business's own, and who holds which

- Status: accepted
- Date: 2026-11-29
- Topic: The ops console

## Context

The roles design (`docs/ops-redesign/02-roles-and-access.md`), approved on 25 November 2026, gives each person roles,
each at a place. [0334](0334-the-areas.md) put every route, rule, task and alert in an area. This release adds the
roles themselves, who holds them, and the check that reads them. Grants still decide until the owner switches.

## Decision

1. **The built-in roles live in code** (`src/policy/roles.ts`): the design's ten, each a level per area, the owner's
   rulings applied. Only a release changes them, which the design asks for, and keeping them out of rows means they
   cannot drift from the release. Money is held by Finance, the City and Zone managers, and Admin alone.
2. **The business's own roles** are rows: `roles`, and `role_levels` for each role's level per area (migration 0242).
   The roles each member of staff holds are rows of `staff_roles`, each at a place. Its `role` is a built-in key or a
   role's id.
3. **What a person may do** under roles is the union of what each role gives (`rolesAllow`):
   - in each area, at each place, the highest level any of their roles gives there;
   - Reports and Settings · System reach a person only through a role given nationally.
4. **Who may change roles** (`src/policy/role-edits.ts`), as the Staff page's rules have it while grants decide:
   - giving or taking a role asks Admin MANAGE over the role's place;
   - only a national Admin adds, changes or deletes the business's own roles;
   - deleting one somebody holds asks for confirmation first, then takes it back from them;
   - nobody may take back the last Admin role held nationally by an active person.
5. **The routes:**
   - `GET /api/roles`, which reads roles held only at the caller's own places;
   - `POST /api/roles`, `PATCH /api/roles/{id}` and `DELETE /api/roles/{id}`;
   - `POST /api/staff/roles` and `POST /api/staff/roles/take`;
   - `GET /api/access/proposal`: each person's grants, with the built-in role nearest each, for the switch.
6. **Every change is audited:** `role.add`, `role.change`, `role.delete`, `staff.role_give` and `staff.role_take`.
7. **Grants still decide.** `staff_access_mode.model` stays `grants` until the switch, which comes with the Staff and
   Roles screens.

## Consequences

- The switch must also carry what [0334](0334-the-areas.md) lists: the national read, the checks made inside routes,
  and figures kept to Money.
- Tests:
  - `test/node/policy/roles.test.ts` and `test/node/policy/role-edits.test.ts`;
  - `test/worker/ops/roles.test.ts`;
  - `test/node/database/foreign-keys.test.ts`, for the new references.
