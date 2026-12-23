// How often the flows may promote to one person (docs/decisions/0439-the-flow-engine.md).

/** How many promotional messages a person gets in a day, across every flow. */
export const PROMOTIONS_A_DAY = 1;

/**
 * What a day is here: a whole one, from the message before. Counted by the date, one held back would go at midnight.
 */
export const PROMOTIONS_APART_MS = 86_400_000;
