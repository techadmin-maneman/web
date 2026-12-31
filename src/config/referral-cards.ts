// A client's referral card (docs/decisions/0048-referrals.md): the size the API makes it at
// (src/providers/cards.ts) and the invite's page shows it at, and the rule between its two halves.

export const CARD_WIDTH = 1200;
export const CARD_HEIGHT = 630;
export const RULE_WIDTH = 2;

/** Each photograph's half: the width either side of the rule. */
export const HALF_WIDTH = (CARD_WIDTH - RULE_WIDTH) / 2;

/** Where every card is kept. */
export const CARDS_UNDER = "cards/";

/** Where a code's cards are kept. */
export const cardsOf = (code: string): string => `${CARDS_UNDER}${code}/`;

/** The code a card's file is kept under. */
export const cardCodeOf = (key: string): string => key.slice(CARDS_UNDER.length).split("/", 1)[0] ?? "";
