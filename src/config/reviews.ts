// Where a client leaves us a Google review: our Business Profile's own link, which its "Ask for reviews" gives. It is
// public, as the analytics IDs are. Were it null, the review request (src/domain/visits/nudges.ts) would wait.

export const GOOGLE_REVIEW_LINK: string | null = "https://g.page/r/CQiRxNlvu8N2EBM/review";
