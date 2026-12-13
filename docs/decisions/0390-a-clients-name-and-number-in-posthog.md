# 0390. A client's name and number in PostHog

- Status: accepted, on the owner's ruling of 13 December 2026
- Date: 2026-12-13
- Topic: Platform
- Amends [0365](0365-posthog.md) on what PostHog is told of a client, when the site hands out their key, and a lead who
  declined cookies

## Context

PostHog knew each client by a key alone, so nobody could look one up there. The owner asked to search it by a client's
name or number. Its search of people reads an e-mail, the property `name` and the person's IDs, and no other property.

## Decision

1. **`name` holds both:** "Ravi Kumar +919810012345", the number with no space, so a part of either finds them. Our server
   sets it, with the other facts. The site and the app still send neither, and recordings still hide both. A number given
   to another client takes itself off: the name stands alone.
2. **Within five minutes of the key being made,** rather than the next night: a lead is looked up on the day they come. A
   name or number changed goes that night.
3. **The code hands out the key** on /book and a city page's hero, which keep the person before their code. One who stops at
   the pincode is then known too, with what they did before it. The right code is asked for first, and only the number it
   went to is answered.
4. **Not a lead who declined cookies and has not booked**, with a milestone of theirs or without, until they leave us
   their details again or book: the site tells us of a Decline as it is tapped, and of an Accept only with those.
   Nor, as before, a test record, an erased client, or one who stopped sharing or turned "Help improve the app" off.
5. **The privacy policy, 1.05, says so,** in the release that brings this: it promised the opposite. A release puts the API
   live some minutes before the site, so a client keyed in between is named before the page says it.

## Consequences

- PostHog now holds personal data in the clear, for whoever signs in to it, in every city.
- The key is the reporting copy's too ([0146](0146-the-nightly-analytics-copy.md)): someone who reads both can put a name
  to a row of that copy, which on its own still names nobody.
- What PostHog was last told is kept beside the key, so that now holds the name and number, and an erasure blanks it.
- Erasing a client, or their turning "Help improve the app" off, deletes their person in PostHog, name included, as
  before. One who was named and only later declines cookies, or stops sharing with Google and Meta, keeps it as it last
  stood until then.
- Tests: `test/worker/analytics/usage-facts.test.ts`, `usage-sends.test.ts` beside it, `test/worker/site/number-codes.test.ts`, `e2e/usage.e2e.ts`.
