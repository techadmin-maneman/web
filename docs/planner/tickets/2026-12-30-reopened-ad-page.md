# A reopened ad page does not count as a new visit from an ad

The owner, 30 December 2026, in their own words. Checked in main at ecc95f049 the same day, and right: `recordVisit` keeps a touch for every
landing that carries a click ID and compares it with nothing kept before; `sameAd` answers no for any page that carries one.

Problem: phones reopen old tabs whose address still has a gclid. Each reopening can be stored as a new google_ads touch. The Marketing page
over-counts, and a visitor's last touch can move back to an old ad.

## Fix

- `src/domain/attribution/page-visit.ts`, `recordVisit`: if this visitor already has a touch with the same gclid, or the same fbclid, and the
  landing carries no code of ours (ref, soc, offer), record no touch and return the ref as now.
- Do not match on gbraid or wbraid: they are not one per click.
- `site/src/lib/visit.ts` and `attribution.ts`: apply the same rule against the kept first and last touch, so a reopening neither replaces
  mm_last_touch nor is reported. `sameAd` is there already: extend it or reuse it, and do not write a second rule beside it.
- Keep the resend of a landing the API never answered.
- A new click ID is still a new landing. A lead's own touch (`lead-touch.ts`) is unchanged.
- Amend ADR 0399 with this rule. Do not change past rows; say in the pull request that earlier days keep their old counts.

## Tests, written first and seen to fail (`test/worker/attribution/touches.test.ts`, `test/dom/site-visit.test.ts`)

- Same gclid a day later: no new touch.
- Same gclid after a later Meta ad: the last touch stays Meta.
- A new gclid: one new touch.
- Same fbclid with the ad's tags: no new touch.
- A landing with a code of ours: still kept.

## Finish

- `npm run gen` after a schema, migration, ADR or copy change. The owner asks for `npm run verify`; here its targeted parts run by name and CI
  runs it whole, as the repository's rule has it.
- No client names or numbers in code, tests, commits or pull request text: the repo is public. No production figures either.
- Do not touch production or its data.
- Finish by telling the owner what changed, which tests ran with their results, and anything not done.
