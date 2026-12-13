# 0398. Staging sends Meta nothing

- Status: accepted, on the owner's yes of 13 December 2026
- Date: 2026-12-13
- Topic: Platform
- Amends [0288](0288-attribution-and-conversions.md), point 10: staging no longer sends Meta its events in test mode
- Amends [0355](0355-converted-clients-audiences.md): staging no longer writes to its own Meta list
- Amends [0362](0362-tryon-look-shared.md): staging's try-on signals no longer reach Meta

## Context

We have one Meta dataset, the live site's. Staging sent its events there under a test code, which shows them in Test
Events, but the dataset takes them in all the same: its figures counted staging's bookings and payments with clients',
and its match quality was worked out on made-up numbers. Meta has no mode that checks an event and drops it, as Google's
`validateOnly` does.

## Decision

`META_CAPI_PROVIDER` is `stub` on staging, as it is on a developer's machine: conversions, click-to-WhatsApp chats,
try-on signals and the Converted clients list are all answered by the stand-in. Production is unchanged, and staging's
Google sends stay as they were, `validateOnly`.

## Consequences

- A change to what Meta is sent is proved by the tests of `src/providers/conversions/meta.ts`, then by production's first
  event, read in Events Manager.
- Staging's Meta secrets stay set. Only the lists' token is used, to read what our ads cost
  ([0400](0400-ad-spend-from-the-ad-accounts.md)). What staging sent before 13 December 2026 stays in the dataset.
