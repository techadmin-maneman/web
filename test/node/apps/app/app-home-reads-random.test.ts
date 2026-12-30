// Which answer to a read of Home is drawn (apps/app/src/lib/home-reads.ts), in seeded random orders of presses, reads,
// late answers, copies the phone kept, choices on their way, and a phone's clock put forward and back. Whatever the order, Home never goes back, never shows
// a time before the last press answered, changes nothing under a choice, and ends on what the API holds.

import { afterEach, expect, it, vi } from "vitest";
import { homeReads } from "../../../../apps/app/src/lib/home-reads.ts";

const randomOf = (seed: number) => () => {
  seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
  return seed / 2_147_483_648;
};

/** A read of Home: when it was asked for, and what the API held then. */
interface Read {
  readonly asked: number;
  readonly held: number;
}

afterEach(() => {
  vi.restoreAllMocks();
});

it("draws none from before the last press or the one drawn, in any order", () => {
  for (let seed = 1; seed <= 200; seed += 1) {
    const random = randomOf(seed);
    const pick = <T>(from: readonly T[]): T => from[Math.floor(random() * from.length)] as T;
    let clock = 1_800_000_000_000;
    vi.spyOn(Date, "now").mockImplementation(() => (clock += 1));
    const reads = homeReads();
    /** How many presses the API holds, and how many of them the page has the answer to. */
    let done = 0;
    let known = 0;
    let shown = 0;
    let letGo: (() => void) | null = null;
    const out: Read[] = [];
    const kept: Read[] = [];
    const ask = (): Read => ({ asked: reads.ask(), held: done });
    reads.first(reads.ask());

    const answered = (read: Read, at: string) => {
      if (!reads.draws(read.asked)) return;
      expect(letGo, `${at}: drawn under a choice`).toBeNull();
      expect(read.held, `${at}: from before the last press`).toBeGreaterThanOrEqual(known);
      expect(read.held, `${at}: went back`).toBeGreaterThanOrEqual(shown);
      shown = read.held;
    };
    const pressed = () => {
      const read = ask();
      known = done;
      reads.pressed(read.asked);
      out.push(read);
    };
    const steps: Readonly<Record<string, (at: string) => void>> = {
      timer: () => out.push(ask()),
      clock: () => {
        clock += pick([-7_200_000, -60_000, 60_000, 7_200_000]);
      },
      press: () => {
        done += 1;
        pressed();
      },
      elsewhere: () => {
        done += 1;
      },
      answer: (at) => {
        const [read] = out.splice(Math.floor(random() * out.length), 1);
        if (read === undefined) return;
        kept.push(read);
        answered(read, at);
      },
      copy: (at) => {
        if (kept.length === 0) return;
        const read = pick(kept);
        // By the name it was kept under, as a copy says nothing else of when.
        answered({ ...read, asked: reads.readOf({ cached: true, read: reads.nameOf(read.asked) }, 0) }, at);
      },
      choose: () => {
        letGo ??= reads.hold();
      },
      chosen: () => {
        if (letGo === null) return;
        letGo();
        letGo = null;
        done += 1;
        pressed();
      },
    };
    const names: string[] = [];
    for (let step = 0; step < 40; step += 1) {
      names.push(pick(Object.keys(steps)));
      steps[names.at(-1) ?? ""]?.(`seed ${String(seed)}, ${names.join(" ")}`);
    }
    const at = `seed ${String(seed)}, ${names.join(" ")}, then all answered`;
    steps.chosen?.(at);
    pressed();
    while (out.length > 0) steps.answer?.(at);
    expect(shown, `${at}: as the API holds it`).toBe(done);
  }
});
