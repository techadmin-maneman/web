# 0342. Grants dropped before launch

- Status: accepted
- Amends [0340](0340-grants-dropped.md)
- Date: 2026-11-30
- Topic: The ops console

## Context

[0340](0340-grants-dropped.md) stopped grants deciding and kept, for one release, the grants table, the switch's two
columns on `staff_access_mode`, and the fields the console of the release before read. Those were to go once
production had run that release, as `docs/migrations.md` rule 2 (expand now, contract later) has it. Production holds
nobody on its Staff list but its bootstrap admins, from config, and its schema is several releases behind. On
30 November 2026 the owner ruled: "merge cleanup. There is nothing in production now, so it is better to cleanup right
now, before the launch."

## Decision

1. **Migration 0246** drops `staff_grants`, and `staff_access_mode`'s `model` and `roles_since`, without waiting for
   production to run 0340's release.
2. **The API** sends neither whoami's `grants` and `model` nor each Staff person's `grants`.
3. **The deployed code's check** (`scripts/ci/old-code-on-new-schema.ts`) skips, by name, the six tests of the code
   before that this drop rightly breaks: five take someone off the list, which still clears grant rows, and one sets
   `model` by hand.

## Consequences

- Between a deploy's migration and its Worker, the Worker before cannot take anyone off the Staff list: the whole
  batch fails, so they stay listed. On staging that is seconds.
- Production's release that carries this also carries 0340. Its Worker before reads the grants table on every ops call,
  and outside the console too: in giving a client a Care person, after their chat or their photo of a problem; in the
  lead alerts' pushes; and in the reporting copy's access rows. Each of those fails until the new Worker serves, and
  again if that release is rolled back. Nobody is let in by them. With nobody on production's list, the owner accepts
  it.
- The six skipped names may come off the check's list in the next change with a migration.
