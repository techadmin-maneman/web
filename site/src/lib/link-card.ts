// The card a shared page shows: its address, and how wide the logo stands on it, on the ink. Chats keep a preview by its
// address, so a card drawn any other way needs a new version here (test/node/site/site-content.test.ts holds the logo,
// its width and the ink to the version).

export const LINK_CARD_VERSION = 2;
export const LINK_CARD = `/og.png?v=${String(LINK_CARD_VERSION)}`;

/** The logo's width on the card, in pixels of its 1,200. */
export const LINK_CARD_LOGO_WIDTH = 460;
