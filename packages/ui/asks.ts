// What asks first (docs/design-standard.md, "What each action does"): each act that moves money or stock, tells someone, or
// cannot be put back, by the surface that asks and why it does. Everything else goes at once, with Undo. A question names
// its act (`act`, ./ConfirmSheet.tsx), and test/node/architecture/ask-first.test.ts holds the screens to this list.

interface Asks {
  readonly surface: "app" | "ops" | "tech";
  readonly why: "money" | "stock" | "message" | "permanent";
}

export const ASKS = {
  "add-on.remove": { surface: "tech", why: "permanent" },
  "advance.send": { surface: "tech", why: "message" },
  "demo.to-service": { surface: "tech", why: "permanent" },
  "no-show.close": { surface: "tech", why: "permanent" },
  "sign-out": { surface: "tech", why: "permanent" },
  "unsent.delete": { surface: "tech", why: "permanent" },
} as const satisfies Readonly<Record<string, Asks>>;

/** An act that asks first. */
export type Act = keyof typeof ASKS;
