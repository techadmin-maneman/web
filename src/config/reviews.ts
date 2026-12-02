// Where a client leaves us a Google review: our Business Profile's own link, which its "Ask for reviews" gives. It is
// public, as the analytics IDs are. Null until it is set: the review request (src/domain/visits/nudges.ts) waits.

export const GOOGLE_REVIEW_LINK: string | null = null;
