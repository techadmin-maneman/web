# 0340. Grants dropped: roles decide alone

- Status: accepted. Amended 30 November 2026 by [0342](0342-grants-dropped-before-launch.md): the table, the columns and the fields kept for a release go before launch.
- Date: 2026-11-30
- Topic: The ops console

## Context

[0337](0337-the-switch.md) let roles decide once a national Admin pressed Use roles, with a week to switch back. The
owner approved this last release of the access work on 30 November 2026 ("Yes, build PR 5"). It is merged only once
roles have decided for that week. Three things still read grants after the switch: the Care team, the lead alerts and
the reporting copy's access table. The last-Admin rule still read whether the holder was active before its guarded
write.

## Decision

1. **Roles decide every call** (`src/policy/decide.ts`). Grants, the switch, switching back and the proposal from
   grants are gone, with `POST /api/access/roles` and `GET /api/access/proposal`. Departments stay as teams: a written
   task and an alert name one, and each route names one beside its area.
2. **Who may change the Staff list** is read from roles (`src/policy/role-edits.ts`).
   - Seeing someone asks Settings · Team VIEW where they hold a role.
   - Adding, switching on or off and taking off ask Team MANAGE over each of their roles' places.
   - Running access asks Team MANAGE given nationally.
3. **A person is added with their first role** (`POST /api/staff`, `first_role`). A role must exist, at a place it
   may be given. Someone already listed is switched on or off there, and given more roles from their record.
4. **The last national Admin is read in the write** (`src/domain/ops/last-admin.ts`). A change that may take Admin
   is written only while the person is not an active national Admin, or another active person is. Whether they are
   active is read by the write itself, so nothing is read before it.
5. **The Care team** (first chats, lead alerts) holds a Care role, Care agent or Care manager, or one of the business's
   own roles that reaches Clients & Care at Act, given nationally (`CARE_ROLES`). Admin and the managers reach Care too
   but are not given clients.
6. **The reporting copy's access table** keeps its shape: each department a person works in, at their highest level in
   its areas (`DEPARTMENT_AREAS`), at each place a role is given. Admin's rows come from Settings · Team and System
   alone, the areas only Admin's own work reaches, so a role that changes one page of Settings is not an Admin there.
7. **Today's home** is read from roles. One city for every role opens the City head's home. Otherwise the first of
   Dispatch, Clients & Care and Money held at Act or above opens Dispatch, Care or Finance.

## Consequences

- It is merged only where roles already decide and each person holds the roles they should: in an environment where
  grants were never switched to roles, nobody would be on the Care team, so first chats and lead alerts would reach
  nobody, and the reporting copy's access rows would be empty. The `hold-for-review` label held it until then on
  staging, where each person was given the roles nearest their grants on 30 November 2026; production, whose Staff list
  holds nobody yet but its bootstrap admins, takes it only with the owner's go.
- A service token reads the Staff list and the roles held as nobody: their reads ask a person's Settings · Team.
- No migration. `staff_grants`, and `staff_access_mode`'s `model` and `roles_since`, are no longer read or written,
  except that removing someone still clears their grant rows, which name them. whoami still sends `grants: []` and
  `model: "roles"` for the console of the release before. Each goes in a later release (`docs/migrations.md`).
- Who is on the Care team, and so is given clients, is ruled here for the owner to confirm.
- Tests:
  - `test/worker/ops/last-admin.test.ts`, with an inactive Admin taken off and an Admin switched on since anyone
    looked;
  - `test/worker/ops/ops-staff.test.ts` and `test/worker/ops/roles.test.ts`;
  - `test/node/policy/role-edits.test.ts`, `decide.test.ts` and `policy-access.test.ts`;
  - `e2e/ops/staff.e2e.ts`;
  - the Staff fixture (`test/worker/ops/staff-fixtures.ts`) now gives each department, or area, a role.
