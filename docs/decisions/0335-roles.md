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
   - giving or taking a role asks Admin MANAGE over the role's place, and a person: never a service token;
   - only a national Admin, a person, adds, changes or deletes the business's own roles, or reads the proposal. This is
     asked even while the list is not enforced, as running access is;
   - deleting one somebody holds asks for confirmation first, then takes it back from them;
   - nobody may take back the last Admin role held nationally by an active person. That includes taking someone off
     the Staff list or switching them off; that, and switching them on, also asks Admin MANAGE over each role they hold
     (`src/http/roles-may-go.ts`);
   - the design's place-bound roles: Admin is given only nationally, a City manager at a city, and a Zone manager at a
     zone.
   - Renaming a city or zone moves the roles held there, and one a role names is not deleted, as with grants.
5. **The routes:**
   - `GET /api/roles`, which reads roles held only at the caller's own places;
   - `POST /api/roles`, `PATCH /api/roles/{id}` and `DELETE /api/roles/{id}`;
   - `POST /api/staff/roles` and `POST /api/staff/roles/take`;
   - `GET /api/access/proposal`: each person's grants, with the built-in role nearest each, for the switch.
6. **Every change is audited, with what it was:**
   - `role.add`, `role.change` and `role.delete` keep the role's name and levels, and the change's `was_` ones;
   - `role.delete` also keeps who held it;
   - `staff.role_give` is written only when the role was new to them;
   - `staff.role_take` is written for each role taken back;
   - `staff.delete` keeps the roles they held, each by role and place.
7. **Grants still decide.** `staff_access_mode.model` stays `grants` until the switch, which comes with the Staff and
   Roles screens.

## Consequences

- **The proposal** maps each grant to the nearest built-in role. It proposes no Money nationally that a grant did not
  hold, and Money in a place only as that place's City or Zone manager, as the design gives it:
  - Operations ACT anywhere, a national Operations MANAGE, or Admin short of MANAGE is proposed Dispatcher and Supply
    chain at the grant's place: Supply chain MANAGE where Operations ACT was held;
  - a place's Operations or Admin MANAGE is proposed that place's City or Zone manager;
  - some proposals narrow (Finance VIEW becomes Viewer), and the switch's preview shows what each adds and takes away.
- Two national Admins taking each other's Admin role at the same moment could both pass the last-Admin check, as on the
  Staff list today. The switch release closes both.
- The switch must also carry what [0334](0334-the-areas.md) lists: the national read, the checks made inside routes,
  and figures kept to Money.
- Tests:
  - `test/node/policy/roles.test.ts` and `test/node/policy/role-edits.test.ts`;
  - `test/worker/ops/roles.test.ts`;
  - `test/node/database/foreign-keys.test.ts`, for the new references.
