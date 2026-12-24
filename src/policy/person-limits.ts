// How often the flows may reach one person in a day, whichever flows they are in; ops set each in the console.

/** Calls that came to a talk with them, calls nobody took, each try counted, and promotional messages. */
export const PERSON_LIMIT_KEYS = ["talks", "unanswered", "promotions"] as const;
export type PersonLimits = Readonly<Record<(typeof PERSON_LIMIT_KEYS)[number], number>>;
export const PERSON_LIMITS: PersonLimits = { talks: 1, unanswered: 3, promotions: 1 };
