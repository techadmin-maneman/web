# Roles: access to the ops console by role, area and place

Status: approved by Adwate on 25 November 2026, as written. Built in the releases under Size; the first is
[0334](../decisions/0334-the-areas.md). The answers it rests on were given on 24 November 2026: finer areas with
roles, several roles a person, a City manager sees all of their city's money, and today's access mapped to roles for
Adwate to confirm.

## Why

The owner is hiring city and zone managers and a supply-chain person, wants who sees money tightened, and wants a new
hire given access in one step, with anyone's access readable at a glance. Today a person is given access grant by grant:
one of five departments (Operations, Customer Care, Finance, Growth, Admin) at a level (view, act, manage) over a place
(national, a zone, a city). Three things in that model stop the hiring:

- Stock, purchasing, suppliers and the supply plan sit inside Operations with dispatch, so a supply-chain person can't
  be given them without dispatch, or a dispatcher kept out of purchasing.
- Every setting sits inside Admin, so a city manager can't set their own city's rules without every setting.
- Payments and pay are read from several departments, so money can't be kept to Finance and the managers who run a
  place.

## Goals

1. Roles: a named bundle of access, given to a person with a place. Built-in roles for the jobs Mane Man hires for, and
   roles the owner defines.
2. Finer areas than today's departments, so each job's access is exactly its work.
3. A person may hold several roles, each in its own place; what they may do is everything their roles give together.
4. Money kept to the roles that need it: Finance nationally, a City or Zone manager for their own place, the founder.
5. Readable: who can do what, a person's access in a sentence, and a preview of what a person sees before it is saved.
6. Every change to a role or to a person's roles audited, and shown on Activity.
7. A switch-over that changes nobody's access until the owner confirms it.

## Non-goals

- Per-action ticking (the owner chose areas × level over a grid of ~320 actions).
- Access for the client app or the technician app: they sign in as the client or technician, as today.
- Sign-in itself: Cloudflare Access still names the person; the console decides what they may do.
- Time-limited or approval-based access requests (a later step, if wanted).

## Anti-goals

- Anyone locked out by the switch: the founder and admins keep full access through it, and the console says why a page
  is refused and whom to ask.
- A role that silently widens: a built-in role's areas change only by a release with an ADR; a custom role's only by an
  admin, audited.
- Two sources of truth: once roles take over, grants are no longer read.

## Approaches considered

1. **Roles over today's departments.** Named bundles of the 5 departments × level. Fastest, but supply chain can't be
   separated and money stays visible to Operations and Care. Doesn't meet goals 2 and 4.
2. **Finer areas + roles (chosen by the owner, 24 Nov).** Split the console into areas, give each role a level per area,
   and assign roles with a place.
3. **Per-action grid.** A role ticks each of ~320 actions. Most control, heaviest to set up, easiest to get wrong.

## The areas

Each of the console's routes, pages and settings belongs to exactly one area (today `ROUTE_NEEDS` in
`src/policy/console-routes.ts` names a department; it will name an area). Levels stay view < act < manage.

| Area                  | What it holds (today's department)                                                                                                                                                                           |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Dispatch & field      | Dispatch, visits, technicians, their week, leave, phones, SOS, held bookings, driving (Operations)                                                                                                           |
| Supply chain          | Stock, counts, purchasing, supplier claims, returned pieces, quality and recalls, supply plan, usage, items, suppliers (Operations; Admin's suppliers, consumables, arrival checks, job sheet's consumables) |
| Clients & Care        | Clients, chats, grievances, number changes, deletion requests, remedies, custom orders, Care team (Customer Care)                                                                                            |
| Money                 | Payments, refunds, payment links, no-show charges, credits, technician pay, partner commission, prices, discount codes, standard costs, GST (Finance)                                                        |
| Growth                | Referrals, waitlist, service area and launches, campaign links, spend, words (Growth)                                                                                                                        |
| Reports               | Care numbers, funnel, driving report, targets' figures (each read today from its department)                                                                                                                 |
| Settings · Business   | Cities, zones, areas, targets (Admin)                                                                                                                                                                        |
| Settings · Scheduling | Day times, closed days, booking rules (Admin)                                                                                                                                                                |
| Settings · Visits     | Moves, field, reminders, job sheet (Admin)                                                                                                                                                                   |
| Settings · Prices     | Packages, services and fees, discount codes' rules (Admin)                                                                                                                                                   |
| Settings · Growth     | Referral rules, partners, try-on, words (Admin)                                                                                                                                                              |
| Settings · Care       | Care team, care hours, remedy limit, quick replies (Admin)                                                                                                                                                   |
| Settings · Inventory  | Stock, purchasing and supply-plan rules (Admin)                                                                                                                                                              |
| Settings · Team       | Staff, roles, pay grades, access switch, Activity (who did what, everywhere; national only) (Admin)                                                                                                          |
| Settings · System     | Console, limits, reports, storage (Admin)                                                                                                                                                                    |

Tasks keep their own rule (a task is seen by the area its kind belongs to, `TASK_DEPARTMENTS` becoming `TASK_AREAS`).

## Built-in roles

Place: each role is given at national, a zone, or a city. "Own place" below means the place the role is given at.

| Role                | Dispatch & field            | Supply chain | Clients & Care | Money  | Growth | Reports | Settings                                          |
| ------------------- | --------------------------- | ------------ | -------------- | ------ | ------ | ------- | ------------------------------------------------- |
| City manager (city) | manage                      | act          | manage         | manage | view   | view    | Business, Scheduling, Visits: manage (own city's) |
| Zone manager (zone) | manage                      | act          | manage         | manage | view   | view    | as City manager, for the zone's cities            |
| Dispatcher          | act                         | view         | view           | none   | none   | view    | none                                              |
| Care agent          | view                        | none         | act            | none   | none   | none    | none                                              |
| Care manager        | view                        | none         | manage         | none   | none   | view    | Care: manage                                      |
| Finance             | view                        | view         | view           | manage | view   | view    | Prices: manage                                    |
| Supply chain        | view                        | manage       | none           | none   | none   | view    | Inventory: manage                                 |
| Growth              | none                        | none         | view           | none   | manage | view    | Growth: manage                                    |
| Viewer              | view                        | view         | view           | none   | view   | view    | none                                              |
| Admin               | manage everything, national |              |                |        |        |         | all                                               |

The owner ruled a City manager sees everything of money in their city: payments, refunds, technician pay and margins
(24 Nov). Built-in roles are fixed by release; the owner can copy one into a custom role and change it.

A level is for a whole area; no role holds part of one. So a Care manager or Care agent sees a client's own payments on
the client's record, which is Clients & Care's as it is today, and nothing else of Money; Growth's spend is Growth's, as
today, and partner payouts stay Money's, as today.

## Custom roles

An admin with Settings · Team manage makes a role: its name, and a level (none, view, act, manage) for each area. It is
given like a built-in one. Deleting a role that people hold asks first and names them.

## People and their roles

- A person holds one or more roles, each with a place: "City manager · Gurgaon", "Supply chain · national".
- What they may do is the union: in each area, at each place, the highest level any of their roles gives there.
- A role whose area is place-bound (Dispatch, Supply chain, Clients & Care, Money, the place-bound Settings) applies in
  its place; areas with no place (Reports' national figures, Settings · System) apply only to a role given nationally.
- Service tokens keep their own list, as today.

## Screens (Settings › Team)

- **Staff**: each person, their roles in one line ("City manager · Gurgaon, Supply chain · national"), Change to give
  or take a role. Add a person names the person and their first role.
- **Roles**: the built-in and custom roles, each a row with the people holding it; a role opens to its levels by area,
  a grid of none / view / act / manage, read-only for a built-in one, with Copy as a custom role.
- **What they see**: on a person, a preview of their access: the sections they open, by place, and the money they see,
  in words; shown before a change is saved, with what it adds and takes away.
- **Switch-over**: a banner on Staff while roles aren't yet in force: each person's grants matched to a role and place,
  to confirm or change, then "Use roles", which switches the console to roles. Until then grants decide, as today.

## Data

- `roles` (id, name, built_in, created_by/at, changed_by/at); `role_levels` (role_id, area, level).
- `staff_roles` (email, role_id, geography, place, given_by, given_at).
- `staff_access_mode` gains a `model` column: `grants` until the owner confirms, then `roles`.
- `staff_grants` stays until a later release removes it, unread once roles are in force.
- Every write audited: `role.add`, `role.change`, `role.delete`, `staff.role_give`, `staff.role_take`,
  `access.model_switch`.

## How access is decided

`ROUTE_NEEDS` names an area and level per route (and, for Settings, the rule's group); `can(caller, area, level,
place)` reads the caller's roles. `reachOf`/`withinReach` keep their shape, reading roles. The console's `mayCall`
mirrors the API from the same table, so a section or button a person may not use is not drawn. A test holds every route
to an area, as today's holds every route to a department.

A route a city role can now read counts within that person's reach, never nationally. Today `GET /api/cities` and
`GET /api/service-area` need a national grant, so their active-client counts are already the reader's reach (open
point 191); once a City manager or Zone manager may read them, they pass `reachBinding(await reachOf(...))` to
`activeClientsBy`, as Packages does (ADR 0313). PR (1) does this for both.

## Switch-over

1. Release with roles built and grants still in force; Staff shows the proposed role and place for each person.
2. The owner reviews, changes any, and presses Use roles; the switch is audited and can be undone for a week.
3. A later release drops the grants table.

## Left to the builder

- Exact area of each of the ~320 routes (the table above is by section; edge routes are the builder's call, listed in
  the PR for the owner).
- The preview's wording, under the console's copy rules.
- Which existing tests move from departments to areas.

## Calls made in writing this, for the owner to check

- No role holds part of an area. A client's own payments are read on their record (Clients & Care), so Care sees them
  without Money; Growth keeps spend, and partner payouts stay with Money.
- Activity, everyone's actions everywhere, stays a national read under Settings · Team, as today's admin-only read.
- Cities' and Areas' active-client counts are counted within the reader's reach once a city role can read them.

## Size

A project: about 4–5 PRs. (1) areas in the policy table and the decision code, behind grants still in force; (2) roles,
staff roles, switch-over data and API; (3) Staff and Roles screens with the preview; (4) the switch and Activity; (5)
grants removed after the owner has switched.
