// A picture's room (packages/ui/Photo.tsx) in random orders of what can happen to it: a new address, the same one read
// again, none, the caller's own word that it did not come, one that loads, is slow to decode or fails, and a press. A
// picture that is here stays until another is whole, and a room is never both a picture and words that it did not come.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Photo } from "../../packages/ui/Photo.tsx";
import { states } from "../../packages/ui/words.ts";
import { NOT_RECORDED } from "../../packages/web-kit/usage.ts";

const SEEDS = 40;
const STEPS = 80;
const ADDRESSES = ["/one", "/two", "/three"];

/** Numbers from 0 to 1 that are the same for a seed each time (mulberry32). */
function numbers(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}

/** One asking: an address, and which try it is. */
interface Asked {
  readonly address: string;
  readonly tries: number;
}
const isSame = (one: Asked | null, other: Asked | null) =>
  one?.address === other?.address && one?.tries === other?.tries;

let page: HTMLDivElement;
let root: Root;
/** Pictures that have loaded and are still being decoded. */
let decoding: { readonly image: HTMLImageElement; readonly whole: Asked; readonly done: () => void }[];
/** How often Try again has been pressed: it asks for the same address afresh. */
let tries: number;

const pictures = () => [...page.querySelectorAll("img")];
const addressOf = (image: HTMLImageElement) => image.getAttribute("src") ?? "";

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  decoding = [];
  tries = 0;
  Object.defineProperty(HTMLImageElement.prototype, "decode", {
    configurable: true,
    value(this: HTMLImageElement) {
      return new Promise<void>((done) => {
        decoding.push({ image: this, whole: { address: addressOf(this), tries }, done });
      });
    },
  });
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
});
afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
});

it.each(Array.from({ length: SEEDS }, (_, seed) => seed))(
  "keeps its room true to what happened, seed %i",
  async (seed) => {
    const next = numbers(seed + 1);
    const [onOpen, onRetry, onFailed] = [vi.fn(), vi.fn(), vi.fn()];
    const told = { opened: 0, retried: 0, failed: 0 };
    // What a person has seen: the last picture that was whole, and the last asking known not to come. That one is not
    // asked for again out of the same reading, as its link would be the same.
    const known: { shown: Asked | null; lost: (Asked & { readonly read: number }) | null } = {
      shown: null,
      lost: null,
    };
    let props = { src: ADDRESSES[0] as string | null, read: 0, failed: false };

    const draw = () => {
      act(() => {
        root.render(createElement(Photo, { ...props, alt: "Front", shape: "3/4", onOpen, onRetry, onFailed }));
      });
    };
    const asked = (): Asked | null => (props.src === null ? null : { address: props.src, tries });
    const isLost = () => known.lost?.read === props.read && isSame(known.lost, asked());
    const isComing = () => !isSame(asked(), known.shown) && !isLost();
    /** The picture on its way, drawn last. */
    const coming = () => (isComing() ? pictures().at(-1) : undefined);
    const events: Record<string, () => Promise<void> | void> = {
      "another address": () => {
        const src = ADDRESSES[Math.floor(next() * ADDRESSES.length)] ?? null;
        props = { ...props, src };
        draw();
      },
      "read again": () => {
        props = { ...props, read: props.read + 1 };
        draw();
      },
      "drawn again": draw,
      "no address": () => {
        props = { ...props, src: null };
        draw();
      },
      "the caller's word": () => {
        props = { ...props, failed: !props.failed };
        draw();
      },
      loads: () => {
        act(() => {
          coming()?.dispatchEvent(new Event("load"));
        });
      },
      fails: () => {
        const [image, now] = [coming(), asked()];
        if (image === undefined || now === null) return;
        decoding = decoding.filter((each) => each.image !== image);
        act(() => {
          image.dispatchEvent(new Event("error"));
        });
        known.lost = { ...now, read: props.read };
        told.failed += 1;
      },
      decoded: async () => {
        const slow = decoding.shift();
        if (slow === undefined) return;
        // One let go of meanwhile changes nothing.
        if (slow.image.isConnected) known.shown = slow.whole;
        await act(async () => {
          slow.done();
          await Promise.resolve();
        });
      },
      press: () => {
        const isFailed = page.textContent.includes(states.failed);
        act(() => page.querySelector("button")?.click());
        if (!isFailed) told.opened += 1;
        else {
          told.retried += 1;
          tries += 1;
        }
      },
    };

    draw();
    const names = Object.keys(events);
    const past: string[] = [];
    for (let step = 0; step < STEPS; step += 1) {
      const name = names[Math.floor(next() * names.length)] ?? "loads";
      past.push(name);
      await events[name]?.();
      const said = past.slice(-8).join(", ");

      expect(page.firstElementChild?.classList.contains(NOT_RECORDED), said).toBe(true);
      const isFailed = props.failed || (known.shown === null && isLost());
      expect(page.textContent.includes(states.failed), said).toBe(isFailed);
      const whole = isFailed || props.src === null ? [] : [known.shown?.address, isComing() ? props.src : undefined];
      expect(pictures().map(addressOf), said).toEqual(whole.filter((each) => each !== undefined));
      expect(
        [onOpen, onRetry, onFailed].map((each) => each.mock.calls.length),
        said,
      ).toEqual([told.opened, told.retried, told.failed]);
    }
  },
);
