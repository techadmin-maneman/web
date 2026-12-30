# 0421. One campaign link a person, and ops' tag over it

- Status: accepted, on the owner's approval of 20 December 2026
- Date: 2026-12-20
- Topic: Platform
- Amends [0288](0288-attribution-and-conversions.md) on whose channel a client's is, and on who a link brought;
  [0351](0351-a-campaign-links-landing.md) on when a link may be deleted; and
  [0389](0389-how-they-heard-of-us-from-the-channel.md): what ops know of a client's link now replaces their channel,
  where what the client said stays beside it

## Context

A campaign link's People counted everyone who ever came through it, so a person who used two links counted on both and
the figures could not be added up; the figure opened the Clients list, whose length was another thing again. And a lead
from a society's stall who later searched for us read as Organic search, with no way for ops to put it right.

## Decision

1. **A person counts on one link at most:** the one ops tagged them to, else the one their first touch came through,
   else none. The schema holds it: a person has one `person_attribution` row, with one first touch and one
   `tagged_link_id`. Every figure and list reads it from `src/domain/attribution/person-link.ts` (`peopleOnLinkSql`), so
   a figure is as long as the list it opens, and the links' figures add up to the number of different people.
   Nobody erased counts, nor anyone marked not a client, nor a test record, as in every growth figure; and two records
   merged count once.
2. **The figure opens the people,** in a drawer beside the links, each going to their page. Their names ask Clients & Care · View in
   every place, as well as Growth · View; a login without it sees the figure alone.
3. **Ops tag a person to a link from How they found us,** a retired link too, as people still come in from a stall after
   its link is. Whoever may write down how a client heard of us may tag them. A tag can be changed, or taken off; each
   is on the audit log with who did it. Staff of some cities alone are offered the links of no one city, of theirs or
   that brought someone there, and the one the client is on already, as Clients' own filter names a link
   (`broughtWithinReachSql`, `src/domain/clients/places.ts`); any other is refused, but for the Undo of a tag just taken
   off this client ([0478](0478-what-is-taken-off-is-put-back.md)).
4. **The tag stands over their channel wherever the first touch's is read** (`clientChannelSql`,
   `src/policy/channels.ts`), through every later touch and code. A milestone already recorded keeps its channel and is
   counted under the tag's. Nothing recorded is written over, so taking the tag off puts everything back.
   How they heard of us stays by the recorded channel: what a client told us on a call is theirs, and a tag neither
   answers for them nor has Care ask again. `test/node/architecture/client-channel-readers.test.ts` lists the files that
   may read the recorded channel itself.
5. **They count on the day they first reached us,** not the day they were tagged: a tag made in January can add to
   December's figures. Someone with no touch counts on the day we first had their details.
6. **A tag moves nobody's credit:** a friend's, a partner's and a referrer's stay as they were, and what Google and Meta
   were sent is not sent again. Nor does it give the link's discount, which goes to who came through it.
7. **Under the links, the table places everyone else** (`src/domain/growth/unlinked-people.ts`): All links, Referrals,
   Neither, and Everyone, which is the first three added up. A person is in the first row that fits: on a link, else
   referred by a client (`referral_attributions`) or a partner (`channel_attributions`), else neither. Everyone is every
   lead and client we hold. The figures of Referrals and Neither open their people as a link's does. The rows show only
   while the table holds every link, with no search and no filter on.

## Consequences

- Some People figures fell the day this shipped, as later visits through a link no longer count.
- A link someone is tagged to cannot be deleted, only retired.
- The Clients list's own filter by link still keeps every client who ever came through it.
- A merge keeps the kept record's tag, else the other's.
- Tests: `test/worker/attribution/link-tag.test.ts`, `test/worker/attribution/tag-readers.test.ts`,
  `test/worker/attribution/unlinked-people.test.ts`,
  `test/dom/ops-attribution.test.ts`, `e2e/ops/campaign-links.e2e.ts` and `e2e/ops/link-tag.e2e.ts`.
