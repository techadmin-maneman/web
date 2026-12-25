// The words of a kind of call marked against those before them (apps/ops/src/call-kinds/marks.ts). All made up.

import { describe, expect, it } from "vitest";
import { marksOf } from "../../../../apps/ops/src/call-kinds/marks.ts";

const said = (before: string, now: string) => marksOf(before, now).map(({ how, words }) => [how, words]);
const without = (gone: "new" | "gone", before: string, now: string) =>
  marksOf(before, now)
    .filter(({ how }) => how !== gone)
    .map(({ words }) => words)
    .join("");

describe("a text against the one before it", () => {
  it("has nothing marked where it is the same, and all of it where there was none", () => {
    expect(said("Ask one thing.", "Ask one thing.")).toEqual([["same", "Ask one thing."]]);
    expect(said("", "Ask one thing.")).toEqual([["new", "Ask one thing."]]);
    expect(said("Ask one thing.", "")).toEqual([["gone", "Ask one thing."]]);
    expect(said("", "")).toEqual([]);
  });

  it("marks what was added at its end alone", () => {
    expect(
      said("Book only from the times you are given.", "Book only from the times you are given. Say it back."),
    ).toEqual([
      ["same", "Book only from the times you are given."],
      ["new", " Say it back."],
    ]);
  });

  it("marks a rewritten line as one change, a word in common inside it included", () => {
    expect(said("Say you do not know the price.", "Say the technician tells them at the demo.")).toEqual([
      ["same", "Say "],
      ["gone", "you do not know the price."],
      ["new", "the technician tells them at the demo."],
    ]);
  });

  it("keeps two changes apart where a sentence between them stayed", () => {
    const stayed = " Find out what they want and answer it.";
    expect(said(`Hello.${stayed} Bye.`, `Good day.${stayed} See you.`).map(([how]) => how)).toEqual([
      ...["gone", "new", "same", "gone", "new"],
    ]);
  });

  it("gives back both texts whole, whatever changed (seeded)", () => {
    let state = 7;
    const next = (below: number) => {
      state = (state * 48271) % 2147483647;
      return state % below;
    };
    const words = ["ask", "one", "thing", "at", "a", "time.", "\n\n", "Then", "stop", "मैं"];
    const text = () => Array.from({ length: next(60) }, () => words[next(words.length)]).join(" ");
    for (let run = 0; run < 300; run += 1) {
      const [before, now] = [text(), text()];
      expect(without("gone", before, now)).toBe(now);
      expect(without("new", before, now)).toBe(before);
    }
  });

  it("is quick for the longest brief there may be", () => {
    const long = (word: string) => `${word} two three `.repeat(420);
    expect(without("gone", long("one"), long("uno"))).toBe(long("uno"));
  });
});
