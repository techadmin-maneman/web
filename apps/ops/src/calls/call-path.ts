// Where a call's own page is: what was said on it, its score and its reviews.

export const callPath = (callId: string): string => `/calls/${callId}`;

/** A kind's own weeks, up to the one that begins on this Monday. */
export const kindWeeksPath = (kind: string, monday: string): string => `/calls/weeks/${kind}?week=${monday}`;
