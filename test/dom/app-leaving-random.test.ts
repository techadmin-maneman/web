// Closing the booking sheet over a time held (apps/app/src/booking/sheet-actions.ts, `useLeaving`), in random orders of
// what a client may do and of what may become of that time: its cross, Escape, No and Yes, a payment begun, Checkout up
// and put away, an order made, a press that no answer came to, the time run out, another held. Whatever the order, a time
// that closing would lose goes only on Yes, and one that a press may have booked only once the API says that it is gone;
// the question is only ever of the time held now, and Checkout's way is no closing.

import { act } from "react";
import { expect, it, vi } from "vitest";
import type { Hold } from "../../apps/app/src/api.ts";
import { useLeaving } from "../../apps/app/src/booking/sheet-actions.ts";
import { holdOf } from "./app-holds.ts";
import { renderHook } from "./render-hook.ts";

const SEEDS = 60;
const STEPS = 40;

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

/** What is so between two acts. */
interface World {
  readonly held: Hold | null;
  /** Paying from the tap on, with Checkout up or not yet. */
  readonly paying: "starting" | "checkout" | null;
  /** The held time has an order, which keeps it, or has run out: closing loses nothing. */
  readonly isKept: boolean;
  /** A press on it had no answer, and may still book it. */
  readonly mayLand: boolean;
  readonly isAsked: boolean;
  readonly isClosed: boolean;
}

function sheet() {
  let now: World = { held: null, paying: null, isKept: false, mayLand: false, isAsked: false, isClosed: false };
  let holds = 0;
  const [letGo, onClose] = [vi.fn<(hold: Hold) => void>(), vi.fn<(changed: boolean) => void>()];
  // What the API says of a time let go that a press may have booked.
  let fate: "gone" | "held" | "booked" = "gone";
  const leave = (_: Hold, go: () => void) => {
    if (fate === "gone") go();
    return Promise.resolve(fate === "held" ? "Not now." : null);
  };
  // A dialog says that it closed, whoever closed it.
  const close = () => {
    leaving.current().ways.onClose();
  };
  const props = () => ({
    dialog: { current: { close } as HTMLDialogElement },
    unpaid: now.held,
    busy: now.paying !== null,
    setProblem: () => undefined,
    pays: {
      letGo,
      leave,
      mayLand: () => now.mayLand,
      losesTime: () => !now.isKept,
      looksAgain: () => false,
      isAside: now.paying === "checkout",
      changed: { current: false },
    },
    onClose,
  });
  const leaving = renderHook(useLeaving, props());
  const becomes = (then: Partial<World>) => {
    now = { ...now, ...then };
    leaving.rerender(props());
  };
  /** What the cross and Escape come to: asked where the time would be lost, else closed. */
  const left = (): Partial<World> => {
    if (now.paying === "starting") return {};
    return now.held !== null && !now.isKept ? { isAsked: true } : { isClosed: true };
  };
  const cross = () => {
    const then = left();
    act(leaving.current().close);
    becomes(then);
  };
  const escape = () => {
    const then = left();
    // With no way of its own given, the browser closes the dialog; not one that is held.
    const { held, ways } = leaving.current();
    if (!held) act(ways.onCancel ?? close);
    becomes(then);
  };
  const choices = (): (readonly [string, () => void])[] => {
    if (now.isAsked)
      return [
        [
          "No",
          () => {
            act(leaving.current().answers.onNo);
            becomes({ isAsked: false });
          },
        ],
        ...(now.mayLand ? (["gone", "held", "booked"] as const) : (["gone"] as const)).map(
          (as) =>
            [
              `Yes, ${as}`,
              () => {
                fate = as;
                act(() => void leaving.current().answers.onYes());
                if (as === "gone") becomes({ isClosed: true });
                if (as === "booked") becomes({ held: null, isAsked: false });
              },
            ] as const,
        ),
        [
          "the time runs out",
          () => {
            becomes({ held: null, isAsked: false });
          },
        ],
      ];
    if (now.paying === "starting")
      return [
        ["cross", cross],
        ["Escape", escape],
        [
          "Checkout opens",
          () => {
            becomes({ paying: "checkout", isKept: true });
            act(close);
          },
        ],
        [
          "not started",
          () => {
            becomes({ paying: null });
          },
        ],
        [
          "no answer",
          () => {
            becomes({ paying: null, mayLand: true });
          },
        ],
      ];
    if (now.paying === "checkout")
      return [
        [
          "Checkout put away",
          () => {
            becomes({ paying: null });
          },
        ],
      ];
    const hold = () => {
      holds += 1;
      becomes({
        held: holdOf({ id: `a1b2c3d4-0000-4000-8000-${String(holds).padStart(12, "0")}` }),
        isKept: false,
        mayLand: false,
      });
    };
    if (now.held === null)
      return [
        ["a time held", hold],
        ["a time held", hold],
        ["cross", cross],
      ];
    return [
      ["cross", cross],
      ["Escape", escape],
      [
        "pay",
        () => {
          becomes({ paying: "starting" });
        },
      ],
      [
        "its last second",
        () => {
          becomes({ isKept: true });
        },
      ],
      [
        "the time runs out",
        () => {
          becomes({ held: null });
        },
      ],
    ];
  };
  return { choices, letGo, onClose, leaving, now: () => now };
}

it.each(Array.from({ length: SEEDS }, (_, seed) => seed + 1))(
  "lets a time go only on Yes, or where nothing is lost, seed %i",
  (seed) => {
    const next = numbers(seed);
    const { choices, letGo, onClose, leaving, now } = sheet();
    const done: string[] = [];
    for (let step = 0; step < STEPS && !now().isClosed; step += 1) {
      const all = choices();
      const [name, does] = all[Math.floor(next() * all.length)] ?? ["nothing", () => undefined];
      done.push(name);
      does();
      const order = done.join(", ");
      const { held, isAsked, isClosed } = now();
      expect(leaving.current().asks, order).toBe(isAsked);
      expect(onClose, order).toHaveBeenCalledTimes(isClosed ? 1 : 0);
      expect(letGo.mock.calls, order).toEqual(isClosed && held !== null ? [[held]] : []);
    }
    leaving.unmount();
  },
);
