// The API as the share sheet meets it, for its tests: one client's card, as src/domain/referrals/referral-cards.ts keeps
// it, asked for by calls that wait until a test answers them, refuses them, or loses them before or after they were kept.
// A picture is told by its size: card 4 is 4 bytes, and the example EXAMPLE of them.

import { createElement, type ContextType, type ReactNode } from "react";
import { vi } from "vitest";
import type { Refer } from "../../apps/app/src/api.ts";
import { SessionContext } from "../../apps/app/src/session.ts";

export const EXAMPLE = 1000;
export const LINK = "https://maneman.test/r/AB12CD34";
const LOST = { ok: false, status: 0 } as const;

/** `late` is lost to the app, and kept by the API only once the test says it lands. */
export type How = "answered" | "refused" | "lost before" | "lost after" | "late";
type Asked = "refer" | "card" | "yes" | "make" | "down";

export interface Call {
  readonly asks: Asked;
  readonly end: (how: How) => void;
}

export class ShareApi {
  card = { state: "house" as "house" | "personal", version: 3, agreed: true, consented: true };
  /** Whether the card's file is there. */
  isKept = true;
  calls: Call[] = [];
  /** Every call the sheet made, in order. */
  readonly made: Asked[] = [];
  /** What was lost to the app as `late`, still to be kept. */
  landing: { readonly asks: Asked; readonly land: () => void }[] = [];
  /** Goes up at each change no read has been answered since. */
  changes = 0;

  /** What the invite's link shows. */
  link(): number {
    return this.card.state === "personal" && this.card.agreed && this.isKept ? this.card.version : EXAMPLE;
  }

  change(next: Partial<ShareApi["card"]>): void {
    this.card = { ...this.card, ...next };
    this.changes += 1;
  }

  takeDown(also: Partial<ShareApi["card"]> = {}): void {
    this.change({ state: "house", version: this.card.version + 1, ...also });
  }

  makeElsewhere(): void {
    this.isKept = true;
    this.change({ state: "personal", version: this.card.version + 1, agreed: true, consented: true });
  }

  /** Answers the call waiting longest; what it was, or null with none. */
  next(how: How = "answered"): Asked | null {
    const call = this.calls.shift();
    call?.end(how);
    return call?.asks ?? null;
  }

  private wait(asks: Asked, keep: () => number | null, body: () => unknown): Promise<unknown> {
    this.made.push(asks);
    const { promise, resolve } = Promise.withResolvers<unknown>();
    const end = (how: How) => {
      if (how === "lost before") resolve(LOST);
      else if (how === "refused") resolve({ ok: false, status: asks === "make" ? 503 : 429 });
      else if (how === "late") {
        this.landing.push({ asks, land: () => void keep() });
        resolve(LOST);
      } else {
        const refused = keep();
        if (how === "lost after") resolve(LOST);
        else resolve(refused === null ? { ok: true, body: body() } : { ok: false, status: refused });
      }
    };
    this.calls.push({ asks, end });
    return promise;
  }

  readonly refer = () => {
    const invite = () =>
      ({
        ...{ code: "AB12CD34", link: LINK, named: false, invite_credits: null, fitted: [] },
        card: { state: this.card.state, version: this.card.version, consented: this.card.consented },
        credits: { visits: 0, earliest_expiry: null },
      }) as unknown as Refer;
    return this.wait(
      "refer",
      () => {
        this.changes = 0;
        return null;
      },
      invite,
    );
  };

  readonly storedCard = () =>
    this.wait(
      "card",
      () => (this.link() === EXAMPLE ? 404 : null),
      () => new Blob(["x".repeat(this.card.version)]),
    );

  readonly switchConsent = () =>
    this.wait(
      "yes",
      () => {
        this.change({ agreed: true, consented: true });
        return null;
      },
      () => ({}),
    );

  readonly revokeCard = () =>
    this.wait(
      "down",
      () => {
        this.takeDown();
        return null;
      },
      () => null,
    );

  readonly makeCard = () => {
    const { version, agreed } = this.card;
    let stands = version + 1;
    return this.wait(
      "make",
      () => {
        if (!agreed) return 409;
        if (this.card.version === version) this.makeElsewhere();
        else if (this.card.state === "house") return 503;
        stands = this.card.version;
        return null;
      },
      () => ({ version: stands }),
    );
  };
}

const session = { me: { referral_reward: null } } as unknown as ContextType<typeof SessionContext>;
export const signedIn = (children: ReactNode) => createElement(SessionContext, { value: session }, children);

/** The page's own addresses for the files it draws, by the size of each still held. */
export function filesDrawn(): Map<string, number> {
  const held = new Map<string, number>();
  let made = 0;
  vi.spyOn(URL, "createObjectURL").mockImplementation((file) => {
    const url = `blob:${String((made += 1))}`;
    held.set(url, (file as Blob).size);
    return url;
  });
  vi.spyOn(URL, "revokeObjectURL").mockImplementation((url) => void held.delete(url));
  return held;
}

/** The phone's own share sheet and its clipboard, each doing as `answers` says; what each was handed. */
export function phoneThatShares(answers: () => Promise<void>) {
  const handed: (number | undefined)[] = [];
  const copied: string[] = [];
  const has = (name: string, value: unknown) => {
    Object.defineProperty(navigator, name, { configurable: true, value });
  };
  has("canShare", () => true);
  has("share", (data?: ShareData) => {
    handed.push(data?.files?.[0]?.size);
    return answers();
  });
  has("clipboard", {
    writeText: (words: string) => {
      copied.push(words);
      return answers();
    },
  });
  const putBack = () => {
    for (const name of ["canShare", "share", "clipboard"]) Reflect.deleteProperty(navigator, name);
  };
  return { handed, copied, putBack };
}
