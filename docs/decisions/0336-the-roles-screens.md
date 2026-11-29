# 0336. The roles screens: Roles, a person's roles on Staff, and what they'll see

- Status: accepted
- Date: 2026-11-29
- Topic: The ops console

## Context

[0335](0335-roles.md) added roles, who holds them, and the routes that change them. The roles design
(`docs/ops-redesign/02-roles-and-access.md`, "Screens") asks for a Roles page and each person's roles on Staff, with a
preview of what a person sees. The owner ruled the screens be built from the written design with the shared parts, with
no mock-up first. Grants still decide until the switch.

## Decision

1. **Settings › Team › Roles** (`apps/ops/src/roles/`):
   - a table of the built-in roles and the business's own, each with how many hold it at the viewer's places;
   - a row opens the role beside the list ([0212](0212-editing-in-place.md)):
     - a built-in one reads its level in each area, and is copied to start one of the business's own;
     - one of the business's own changes its name or one area's level at a time, and its delete names who holds it;
   - Add a role sits in the page's head. Adding, copying, changing and deleting are offered only where
     `POST /api/roles` goes ahead, which is a national Admin.
2. **Staff:**
   - a Roles column reads each person's roles in one line: "City manager · Gurgaon, Supply chain · National".
   - Their record gains Roles: each one held with Take back, and Give a role. The place box offers only a city for a
     City manager, only a zone for a Zone manager, and no place for Admin, as the API holds them.
3. **What they'll see** (`apps/ops/src/lib/role-preview.ts`) is worked out in the console from the same tables the API
   will decide by: `ROUTE_AREAS`, `ROUTE_NEEDS`, `SETTING_AREAS` and `rolesAllow`.
   - **What opens.** A section of the navigation opens where the call one of its pages opens with goes ahead at that
     place. A page of Settings rules opens where any of its rules' areas goes ahead there.
   - **Each place.** It is said once for each place the person holds a role: the widest first, then each narrower
     place with only what it adds.
   - **Settings.** A group is named where every page of it opens, and the pages themselves where only some do. A Viewer
     opens Areas, Words and the Care team, which are Growth's and Clients and Care's, so "Settings · Business" would say
     too much.
   - **Money** is said as its level: sees, takes payments, or manages.
   - **On a change.** Before a role is given, the form says what it adds. Taking one back says what it takes away.
4. **Until the switch**, the Roles page says that roles take over then, and Staff's grants decide.

## Consequences

- The preview follows the policy tables, so a route given a new area changes what it says with no change here.
- The switch release adds its banner, the proposal's preview (what each proposed role adds and takes away), and roles
  deciding.
- Tests:
  - `test/node/apps/ops/dom/ops-role-preview.test.ts`, for the preview;
  - `e2e/ops/settings-roles.e2e.ts`, for the Roles page and roles on Staff.
