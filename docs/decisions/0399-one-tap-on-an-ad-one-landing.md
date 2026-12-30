# 0399. One tap on an ad is one landing

- Status: accepted, on the owner's yes of 13 December 2026
- Date: 2026-12-13
- Topic: Platform
- Amends [0288](0288-attribution-and-conversions.md), points 1 and 2, on which landings a campaign put something in
- Amended 2026-12-30: point 9, a page opened again, and what it tells where its landing was never on screen
- Amends [0148](0148-the-channel-rule.md), point 4, on a campaign's city

## Context

Production's first fortnight, read on 13 December 2026, showed what brought a visitor put down wrongly in six ways:

- The browser inside Instagram and Facebook writes the ad's own tags onto each page of ours opened after the landing,
  without Meta's click ID. One tap on an ad was kept as several, and a page opened a day later moved the last touch.
- Meta adds its click ID to any link tapped in its apps, a link a friend sent included. Such a visit counted as a
  campaign's, so it took a later payment's credit from the ad that had won the client.
- A visit from a campaign link of ours that kept the link's code and lost its tags counted as Direct.
- Google's own app names itself as the page before, `android-app://com.google.android.googlequicksearchbox`, and counted
  as another site, not as Google's search.
- Meta's machines opened our ads' page some 25 times on 10 December, while it looked over a new ad, and each was kept
  as a visitor from that ad.
- A campaign link is made for a city, but a campaign's city was read from its name alone, so ours, named `meta-launch`
  and the like, had none.

Phones also open old tabs again, their address still with its click ID. Each could be kept as a new touch, and move a
visitor's last touch back to an old ad.

## Decision

1. **A page opened from another page of ours carries no tags.** The site reads none there, and takes them off the
   address before the analytics tags load, so GA4 and PostHog see one campaign landing too. Codes of ours are still read.
2. **A page with the tags of the ad its visitor last landed from, and no click ID or code, is the same landing**, however
   it was opened. A tap on the ad brings a click ID, so a second tap is still a second landing.
3. **Meta's click ID alone is no campaign's.** It still makes the visit organic social, and is still kept, but it does
   not move the last touch.
4. **A link's code stands for its tags** where the tags were lost. A tag's `+` is the space it stands for, and a macro
   the ad platform left unfilled (`{{ad.name}}`) is no tag.
5. **An Android app is the site it belongs to**: Google's is search; YouTube, Facebook, Instagram, Threads, LinkedIn,
   Reddit, X and WhatsApp are social.
6. **A campaign's city is the one its name starts with, else its link's**, and none where the name starts with
   `national`, or where its links are not all for one city. Spend and the nightly copy read it from one place, `src/domain/money/campaign-cities.ts`.
7. **A robot is no visitor.** A search engine's or an ad platform's crawler, a page tester and an automated browser run
   the page's script as a person's does. One that says what it is is known by that; Meta's and Google's own machines,
   which open an ad's page as an ordinary phone, by the network Cloudflare saw them on. Google Cloud's network is not
   one of those, as some companies' staff browse through it. A landing or a batch of usage
   from one is answered, and is neither kept nor sent to PostHog (`src/policy/robots.ts`).
8. **The visits already kept are put right by the same rules**, with each client's last touch and each conversion's
   (migration 0276). No first touch moves, so no client changes channel but by point 5 and
   [ADR 0403](0403-the-other-ads.md).
9. **A page opened again with a click its visitor already landed by, and no code of ours, is the same landing**: no touch,
   no report, and the last touch stays. A landing's click is its gclid, or where it has none its fbclid; a gbraid or a
   wbraid is not one per click, so it is never matched. A new click is a new landing. The rule is kept once a side:
   - The API, in the touch's own insert (`src/domain/attribution/touches.ts`), so two tabs' reports arriving together are
     one touch. It compares with the visitor's landings, not with a lead's own touch, which can arrive before them.
   - The site, in `sameAd` (`site/src/lib/attribution.ts`), against the first and last touch the browser keeps and the
     clicks of those the last one replaced. A landing the API never answered still goes again, under its own key.
   - Where that landing was told as never on screen ([0288](0288-attribution-and-conversions.md), point 1), the page opened
     again tells it as seen once it is on screen, under the landing's own key: an app may load an ad's page out of sight
     and open it in another view, and a phone lets a hidden tab go and loads it again. No touch is made.

## Consequences

- Point 9 changes no touch already kept: days before it keep their counts.
- What was already sent to Meta and Google stands: neither takes a channel.
- The robots already kept as visitors cannot be told apart: a landing keeps no browser. They stay.
- Tests: `test/node/policy/policy-robots.test.ts`, `test/dom/site-visit.test.ts`, `test/dom/site-campaign-tags.test.ts`, `test/node/policy/channels.test.ts`,
  `test/worker/attribution/touches.test.ts`, `test/worker/attribution/landings-run.test.ts` (the site's answer against the API's), `test/node/database/migration-visits-put-right.test.ts`.
