# 0403. The ads neither Google nor Meta sells, and e-mail

- Status: accepted, on the owner's ask of 13 December 2026
- Date: 2026-12-13
- Topic: Platform
- Amends [0288](0288-attribution-and-conversions.md), point 3, on the channels and the campaign tags

## Context

The channel rule knew two sellers of ads, Google and Meta. We now buy ads on ChatGPT and Reddit too. A visit from the
ChatGPT ad, tagged `chatgpt` and `cpc`, counted as Direct; one from a Reddit ad tagged `reddit` would have counted as
an unpaid Reddit post, and from Bing, as Bing's search. Growth › Campaign links had no ChatGPT or Reddit to pick, so
the Reddit ad's link was made as a partner's. An e-mail of ours counted as Direct.

## Decision

1. **Four channels join the list**: ChatGPT Ads, Reddit Ads and Other ads in the Paid group, and E-mail in Direct,
   beside WhatsApp and Phone. Spend is typed under any of them, so each has its own cost for a lead and a client.
2. **A paid tag is always an ad's.** `utm_source` says whose: YouTube's ads are Google's, WhatsApp's and Threads' are
   Meta's, and a source the rule does not know is Other ads. Without a paid tag nothing changes: a link ChatGPT gives
   in an answer is still another site's.
3. **`utm_medium=email` is E-mail**, whatever its source.
4. **ChatGPT and Reddit are sources a campaign link is made for**, and a caller may be put under any of the three.
   "How they heard of us" has no answer for them, so ops ask those clients, as ADR
   [0389](0389-how-they-heard-of-us-from-the-channel.md) has it for a channel that does not tell.
5. **The visits already kept are put right**, with the clients and conversions that read them, and the Reddit ad's
   link now says `reddit` (migration 0276).

## Consequences

- An ad on a new platform counts as paid from its first visit, under Other ads, until it has a channel of its own.
- Tests: `test/node/policy/channels.test.ts`, `test/node/policy/heard-from.test.ts`,
  `test/node/database/migration-visits-put-right.test.ts`.

## Amended 21 December 2026: the Reddit link was a post

The link `reddit-launch-offer` was an unpaid post in a city's subreddit, not an ad: point 5 took it for one. Migration
0294 makes it `reddit` and `social`, counts the visits it brought as Organic social, and reads again the channels of the
people they brought, as 0276 reads them; someone tagged to it comes by Organic social. A person who came by an ad
before it keeps the ad's channel. Nothing is sent to the ad platforms again. Reddit Ads stays in the list for a real
Reddit ad. A visit by the link from now on is a post by itself, as its tags are the link's. Test:
`test/node/database/migration-reddit-post.test.ts`.
