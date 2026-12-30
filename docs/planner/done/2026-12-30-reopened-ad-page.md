# A reopened ad page does not count as a new visit from an ad

- **Asked:** "phones reopen old tabs whose address still has a gclid. Each reopening can be stored as a new google_ads touch. The Marketing page over-counts, and a visitor's last touch can move back to an old ad." (30 December 2026)

## Means

- If this visitor already has a touch with the same gclid, or the same fbclid, and the landing carries no code of ours (ref, soc, offer), record no touch and return the ref as now.
- A new click ID is still a new landing.

## Now

- Checked in main at ecc95f049 on 30 December 2026: `recordVisit` keeps a touch for every landing that carries a click ID and compares it with nothing kept before; `sameAd` answers no for any page that carries one.

## Change

- `src/domain/attribution/page-visit.ts`, `recordVisit`: the rule above.
- Do not match on gbraid or wbraid: they are not one per click.
- `site/src/lib/visit.ts` and `attribution.ts`: apply the same rule against the kept first and last touch, so a reopening neither replaces mm_last_touch nor is reported. `sameAd` is there already: extend it or reuse it, and do not write a second rule beside it.
- Keep the resend of a landing the API never answered.
- Amend ADR 0399 with this rule. Do not change past rows; say in the pull request that earlier days keep their old counts.

## Not in scope

- A lead's own touch (`lead-touch.ts`) is unchanged.
- Production and its data are not touched.
- No client names or numbers in code, tests, commits or pull request text: the repo is public. No production figures either.

## Done when

Tests, written first and seen to fail (`test/worker/attribution/touches.test.ts`, `test/dom/site-visit.test.ts`):

- Same gclid a day later: no new touch.
- Same gclid after a later Meta ad: the last touch stays Meta.
- A new gclid: one new touch.
- Same fbclid with the ad's tags: no new touch.
- A landing with a code of ours: still kept.

And `npm run gen` after a schema, migration, ADR or copy change; the checks run by name, CI the whole; the owner told what changed, which tests ran with their results, and anything not done.

## Questions asked

1. None: the owner wrote this ticket whole. **Answer:** none was needed.

## Open

- Nothing.
