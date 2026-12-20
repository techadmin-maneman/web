// What marks an ad or a campaign as held back on the Marketing page (docs/decisions/0426-the-marketing-page.md).
// Ops set them in Settings; these are the values until they do.

export const AD_LIMIT_KEYS = ["budget_lost", "rank_lost", "seen_often", "weak_opening", "few_arrive"] as const;

/**
 * Google's searches missed for budget and for rank, in per cent, from which a campaign is marked; how many times on
 * average each person saw a Meta ad, from which it is marked; and the shares, in per cent, under which an opening is
 * weak and too few of those who clicked arrived.
 */
export type AdLimits = Readonly<Record<(typeof AD_LIMIT_KEYS)[number], number>>;

export const AD_LIMITS: AdLimits = { budget_lost: 20, rank_lost: 50, seen_often: 4, weak_opening: 25, few_arrive: 60 };
