// The card a shared page shows, and its address. Chats keep a preview by its address, so a new picture needs a new
// version here (test/node/site/site-content.test.ts holds the two together).

export const LINK_CARD_VERSION = 2;
export const LINK_CARD = `/og.png?v=${String(LINK_CARD_VERSION)}`;
