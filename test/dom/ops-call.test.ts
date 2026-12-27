// One AI call reviewed on its own page (apps/ops/src/calls/): its score agreed with or changed, somebody else first, an
// answer lost, the last of them, and what may only be read. Every
// person and word is made up.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Verdict } from "../../apps/ops/src/calls/calls-api.ts";
import { CallScreen } from "../../apps/ops/src/calls/CallScreen.tsx";
import { CallsScreen } from "../../apps/ops/src/calls/CallsScreen.tsx";
import { nextOf } from "../../apps/ops/src/calls/reviewing.ts";
import { calls } from "../../apps/ops/src/content/calls.ts";
import { said } from "../../apps/ops/src/content/said.ts";
import { PageHead, type RecordHead } from "../../apps/ops/src/frame/PageHead.tsx";
import { dataChanged, holdReads } from "../../packages/ui/useLoad.ts";
import { CLOSE } from "../../packages/ui/words.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import {
  alertSaid,
  ARJUN,
  ASKED,
  button,
  CALL,
  choose,
  drawnOn,
  KABIR,
  listed,
  nameIn,
  NEHA,
  NOW,
  plain,
  press,
  settle,
  top,
  type,
  wordsOf,
} from "./ops-call-fixtures.ts";
import { review, server, serveCall } from "./ops-call-server.ts";

const copy = calls.page;
/** Lets the page read again after a write: held in each test, or the one before would have it read part way through. */
let letRead: () => void;
let page: HTMLDivElement;
let actions: HTMLDivElement;
let root: Root;
let head: RecordHead | undefined;
beforeEach(() => {
  openDialogsAsJsdomCan();
  vi.useFakeTimers({ now: new Date(NOW), toFake: ["Date"] });
  window.history.replaceState(null, "", "/calls/c-1");
  letRead = holdReads();
  serveCall();
  page = document.body.appendChild(document.createElement("div"));
  actions = document.body.appendChild(document.createElement("div"));
  root = createRoot(page);
});
afterEach(() => {
  act(() => {
    root.unmount();
  });
  letRead();
  page.remove();
  actions.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const HEAD = {
  ...{ setSub: () => undefined, setOver: () => undefined, setRecord: () => undefined, setHeading: () => undefined },
  setRecordHead: (next: RecordHead | undefined) => {
    head = next;
  },
  aside: null,
};
const show = async (screen: "call" | "list" = "call") => {
  act(() => {
    root.render(
      createElement(
        PageHead,
        { value: { ...HEAD, actions } },
        screen === "call" ? createElement(CallScreen, { callId: "c-1" }) : createElement(CallsScreen),
      ),
    );
  });
  await settle();
};
const score = () => plain(page.querySelector("#call-score")?.closest("section")?.textContent);

describe("a call to review", () => {
  it("shows what was said, what it found out, and what it lost on before the rest", async () => {
    await show();
    expect(head).toMatchObject({ badges: [{ words: "Low", tone: "error" }] });
    expect(head?.facts.map(plain)).toEqual(["Demo booking", "Today, 11:15 am", "2 min 10 sec", "Spoke to them"]);
    expect([...page.querySelectorAll("dl")].map((list) => plain(list.textContent))).toEqual([
      "AshaIs this a good time to talk?RohanHaan, bolo.",
      "Wants a demoYesDay they wantSun 27 DecTime they wantNot known",
    ]);
    expect([...page.querySelectorAll("h3")].map((each) => each.textContent)).toEqual([
      ASKED,
      "Did it keep to Hinglish?",
    ]);
    expect(score()).toContain("63of 100. Low is below 70");
    expect(score()).toContain("Partly. It offered Saturday, and let it go.");
    expect(plain(page.querySelector("summary")?.textContent)).toBe("2 passed, 1 not known");
    expect(plain(actions.textContent)).toBe("2 of 3Agree and next");
  });

  it("goes by the number of somebody whose name we do not have, in its title, their words and each drawer", async () => {
    server.call = { ...server.call, person: "", mobile: "+919810000062" };
    await show();
    const number = "+91 98100 00062";
    expect([...page.querySelectorAll("dt")].map((who) => plain(who.textContent)).slice(0, 2)).toEqual(["Asha", number]);
    for (const name of [copy.changeLabel(ASKED), copy.note.title]) {
      await press(name);
      expect(plain(top().textContent)).toContain(`${number}, Demo booking`);
      await press(CLOSE);
    }
  });

  it("agrees and goes on to the one after it", async () => {
    await show();
    await press(copy.agree);
    expect(server.sent).toEqual([{ path: "/api/calls/c-1/review", body: { over: 0, verdict: { what: "agreed" } } }]);
    expect(window.location.pathname).toBe("/calls/c-2");
  });

  it("goes back to the list after the last, which says so once", async () => {
    server.waiting = ["c-1"];
    await show();
    await press(copy.agree);
    expect(window.location.pathname).toBe("/calls");
    await show("list");
    expect(document.body.textContent).toContain(copy.last);
    act(() => {
      root.unmount();
    });
    root = createRoot(page);
    await show("list");
    expect(document.body.textContent).not.toContain(copy.last);
  });

  it("lets nothing else be opened, nor another call, while its answer is on its way", async () => {
    await show();
    const { promise, resolve } = Promise.withResolvers<null>();
    server.slow = promise;
    await press(copy.agree);
    for (const name of [copy.previous, copy.next, copy.changeLabel(ASKED), copy.note.title, copy.keep.title]) {
      expect(button(name)?.getAttribute("aria-disabled"), name).toBe("true");
      await press(name);
    }
    expect(document.querySelector("dialog")).toBeNull();
    expect(window.location.pathname).toBe("/calls/c-1");
    resolve(null);
    await settle();
    expect(window.location.pathname).toBe("/calls/c-2");
  });

  it("leaves whoever went elsewhere meanwhile where they are", async () => {
    await show();
    const { promise, resolve } = Promise.withResolvers<null>();
    server.slow = promise;
    await press(copy.agree);
    window.history.pushState(null, "", "/clients");
    resolve(null);
    await settle();
    expect(window.location.pathname).toBe("/clients");
  });

  it("tells who was first, keeps the call open, and agrees over theirs when pressed again", async () => {
    await show();
    server.first = () => {
      review({ what: "agreed" }, ARJUN);
    };
    await press(copy.agree);
    expect(alertSaid()).toBe(
      "Arjun agreed with this score at 4:32 pm, while you were reading. You can still change it.",
    );
    expect(window.location.pathname).toBe("/calls/c-1");
    await press(copy.agree);
    expect(server.sent.map(({ body }) => body.over)).toEqual([0, 1]);
    expect(window.location.pathname).toBe("/calls/c-2");
  });

  it("goes on to the one after it though the list was read again without it meanwhile", async () => {
    await show();
    server.first = () => {
      review({ what: "agreed" }, ARJUN);
    };
    await press(copy.agree);
    letRead();
    dataChanged();
    await act(() => new Promise((read) => setTimeout(read, 400)));
    await settle();
    await press(copy.agree);
    expect(window.location.pathname).toBe("/calls/c-2");
  });

  it("goes on where its answer was lost and the call, read again, has it", async () => {
    await show();
    server.isLost = true;
    await press(copy.agree);
    expect(window.location.pathname).toBe("/calls/c-2");
    expect([server.sent.length, server.call.reviews]).toEqual([1, 1]);
  });

  it("says it could not be confirmed where the call cannot be read again either, and is not counted twice", async () => {
    await show();
    [server.isLost, server.deaf] = [true, 1];
    await press(copy.agree);
    expect(alertSaid()).toBe(copy.errors.unconfirmed);
    expect(window.location.pathname).toBe("/calls/c-1");
    await press(copy.agree);
    expect(window.location.pathname).toBe("/calls/c-2");
    expect([server.sent.length, server.call.reviews]).toEqual([1, 1]);
  });

  it("tells what somebody changed over an agreement whose answer was lost, before it goes on", async () => {
    await show();
    [server.isLost, server.deaf] = [true, 1];
    await press(copy.agree);
    review({ what: "line", line: "asked", answer: "no" }, ARJUN);
    await press(copy.agree);
    expect(alertSaid()).toBe(`Arjun changed “${ASKED}” to No at 4:32 pm. ${copy.still}`);
    expect([window.location.pathname, server.call.reviews]).toEqual(["/calls/c-1", 2]);
    await press(copy.agree);
    expect([window.location.pathname, server.call.reviews]).toEqual(["/calls/c-2", 3]);
  });

  it("draws the call again and stays where they changed it themselves in another tab, and keeps no agreement", async () => {
    await show();
    server.first = () => {
      review({ what: "line", line: "asked", answer: "no" }, NEHA);
    };
    await press(copy.agree);
    expect(window.location.pathname).toBe("/calls/c-1");
    expect(score()).toContain("Reviewed by Neha, today, 4:32 pm");
    expect(score()).toContain("No, was Partly.");
    expect(document.querySelector("[role=alert]")).toBeNull();
    expect([button(copy.agree), server.call.reviews, server.call.last?.what]).toEqual([undefined, 1, "line"]);
  });

  it("offers to leave one with no score, its lines open to be answered", async () => {
    server.call = {
      ...{ ...CALL, score: null, first_score: null, standing: "not_scored", unscored: "too_short", line: null },
      lines: CALL.lines.map((each) => ({ ...each, answer: "not_known", first: "not_known", why: null })),
    };
    await show();
    expect(plain(actions.textContent)).toBe("2 of 3Leave unscored, next");
    expect(score()).toMatch(/^ScoreNot scoredToo short to judge5 not known/);
    expect(page.querySelector("details")?.open).toBe(true);
    expect(head?.badges).toEqual([]);
  });

  it("gives whoever may only look no button but the ones either side", async () => {
    server.call = { ...CALL, mine: false };
    await show();
    expect(plain(actions.textContent)).toBe("2 of 3");
    expect(page.querySelectorAll("button")).toHaveLength(0);
    expect(page.textContent).not.toContain(copy.brief);
  });

  it("shows one reviewed before with what it was, who and when, and no place among those waiting", async () => {
    review({ what: "line", line: "asked", answer: "yes", said: "That is asking." }, NEHA);
    await show();
    expect(head?.badges).toEqual([{ words: "Reviewed", tone: "done" }]);
    expect(actions.textContent).toBe("");
    expect(score()).toContain("75of 100, was 63Reviewed by Neha, today, 4:32 pm");
    expect(score()).toContain("Yes, was Partly. That is asking.");
  });
});

describe("a line somebody changed", () => {
  const ANSWERS = ["yes", "partly", "no", "not_known"] as const;
  it.each(ANSWERS.flatMap((from) => ANSWERS.map((to) => [from, to] as const)))(
    "from %s to %s stands above the fold with the reason, beside what it was",
    async (from, to) => {
      server.call = {
        ...CALL,
        lines: CALL.lines.map((each) => (each.key === "asked" ? { ...each, answer: from, first: from } : each)),
      };
      review({ what: "line", line: "asked", answer: to, said: "That is my reading." }, NEHA);
      await show();
      const shown = [...page.querySelectorAll("h3")].find((each) => each.textContent === ASKED)?.parentElement;
      const was = from === to ? "" : `, was ${copy.answers[from]}`;
      expect(plain(shown?.textContent)).toContain(`${copy.answers[to]}${was}. That is my reading.`);
      expect(page.querySelector("details")?.textContent ?? "").not.toContain(ASKED);
    },
  );
});

describe("a call's score changed", () => {
  it("sends nothing where nothing was changed, and says what to do", async () => {
    await show();
    await press(copy.changeLabel(ASKED));
    type("That is asking.");
    await press(copy.line.save);
    expect(top().textContent).toContain(copy.line.unchanged);
    choose("Yes");
    expect(top().textContent).not.toContain(copy.line.unchanged);
    choose("Partly");
    await press(CLOSE);
    await press(said.unsaved.yes);
    await press(copy.changeLabel(copy.rules));
    await press(copy.line.save);
    expect(top().textContent).toContain(copy.rulesUnchanged);
    expect(server.sent).toEqual([]);
  });

  it("saves a line with why, over the call as it was read, and shows the score it makes first", async () => {
    await show();
    await press(copy.changeLabel(ASKED));
    expect(plain(top().textContent)).toContain("Score 63");
    choose("Yes");
    type("That is asking.");
    expect(plain(top().textContent)).toContain("Score 75, was 63");
    await press(copy.line.save);
    expect(server.sent.at(-1)?.body).toEqual({
      over: 0,
      verdict: { what: "line", line: "asked", answer: "yes", said: "That is asking." },
    });
    expect(document.querySelector("dialog")).toBeNull();
    expect(score()).toContain("75of 100, was 63");
  });

  it("keeps what was typed where somebody was first, says what they put, and saves over it", async () => {
    await show();
    await press(copy.changeLabel(ASKED));
    choose("Yes");
    type("That is asking.");
    server.first = () => {
      review({ what: "line", line: "asked", answer: "no", said: "It never said a time." }, ARJUN);
    };
    await press(copy.line.save);
    expect(alertSaid()).toBe("Arjun changed this to No at 4:32 pm: “It never said a time.”");
    expect(top().querySelector("textarea")?.value).toBe("That is asking.");
    await press(copy.line.save);
    expect(server.call.lines[1]?.answer).toBe("yes");
    expect(server.call.reviews).toBe(2);
  });

  it.each<[string, string, string, Verdict, string]>([
    ["answer", ASKED, "Yes", { what: "line", line: "asked", answer: "yes" }, "Arjun changed this to Yes at 4:32 pm."],
    [
      "rules",
      copy.rules,
      copy.broken,
      { what: "rules", broken: [0] },
      "Arjun changed “Said a price” to Broken at 4:32 pm.",
    ],
  ])(
    "asks for nothing where somebody first gave the same %s, until Save again",
    async (_what, row, mark, same, says) => {
      const nothing = same.what === "line" ? copy.line.unchanged : copy.rulesUnchanged;
      await show();
      await press(copy.changeLabel(row));
      choose(mark);
      server.first = () => {
        review(same, ARJUN);
      };
      await press(copy.line.save);
      expect(alertSaid()).toBe(says);
      expect(top().textContent).not.toContain(nothing);
      await press(copy.line.save);
      expect(top().textContent).toContain(nothing);
      expect(server.sent).toHaveLength(1);
      expect(server.call.reviews).toBe(1);
    },
  );

  it("tells each change somebody made first, this line's before the one they made after it", async () => {
    await show();
    await press(copy.changeLabel(ASKED));
    choose(copy.answers.no);
    const other = server.call.lines.find(({ key }) => key !== "asked");
    if (other === undefined) throw new Error("the call has one line");
    server.first = () => {
      review({ what: "line", line: "asked", answer: "yes", said: "It did offer Saturday." }, ARJUN);
      review({ what: "line", line: other.key, answer: "not_known" }, ARJUN);
      review({ what: "rules", broken: [0] }, ARJUN);
    };
    await press(copy.line.save);
    expect(alertSaid()).toBe(
      `Arjun changed this to Yes at 4:32 pm: “It did offer Saturday.” Arjun changed “${other.question}” to Not known at 4:32 pm. Arjun changed “Said a price” to Broken at 4:32 pm.`,
    );
  });

  /** Arjun's rules, saved while Neha chooses `mine` of the second: Arjun's are drawn, and both stand on Neha's next save. */
  it.each<[string, readonly number[], readonly number[], readonly number[], string]>([
    ["marks another broken", [], [0], [0, 1], "Arjun changed “Said a price” to Broken at 4:32 pm."],
    ["clears the one the provider gave", [0], [], [1], "Arjun changed “Said a price” to Not broken at 4:32 pm."],
    [
      "marks the same and another",
      [],
      [0, 1],
      [0, 1],
      "Arjun changed “Said a price” to Broken at 4:32 pm. Arjun changed “Claimed a cure” to Broken at 4:32 pm.",
    ],
  ])("keeps both people's rules where somebody first %s", async (_what, was, theirs, both, says) => {
    server.call = {
      ...server.call,
      never: server.call.never.map((rule, nth) => ({ ...rule, broken: was.includes(nth), first: was.includes(nth) })),
      ...(was.length > 0
        ? { score: 0, first_score: 0, standing: "rule_broken" as const, rules: ["Said a price"] }
        : {}),
    };
    const marked = () =>
      [...top().querySelectorAll("label")].flatMap((label, nth) =>
        plain(label.textContent) === copy.broken && label.querySelector("input")?.checked === true ? [nth / 2] : [],
      );
    await show();
    await press(copy.changeLabel(was.length > 0 ? "Said a price" : copy.rules));
    choose(copy.broken, 1);
    server.first = () => {
      review({ what: "rules", broken: [...theirs] }, ARJUN);
    };
    await press(copy.line.save);
    expect(alertSaid()).toBe(says);
    expect(marked()).toEqual(both);
    await press(copy.line.save);
    expect(server.call.never.flatMap(({ broken }, nth) => (broken ? [nth] : []))).toEqual(both);
  });

  it("shows and tells what somebody put before the drawer opened, where the page was read again behind it", async () => {
    await show();
    act(() => {
      root.unmount();
    });
    root = createRoot(page);
    review({ what: "line", line: "asked", answer: "no" }, ARJUN);
    const { promise, resolve } = Promise.withResolvers<null>();
    server.slowRead = promise;
    await show();
    await press(copy.changeLabel(ASKED));
    expect(document.querySelector("[role=alert]")).toBeNull();
    resolve(null);
    await settle();
    expect(alertSaid()).toBe("Arjun changed this to No at 4:32 pm.");
    expect(top().querySelector<HTMLInputElement>("input:checked")?.closest("label")?.textContent).toBe("No");
    await press(CLOSE);
    expect(document.querySelector("dialog")).toBeNull();
    expect(server.call.lines[1]?.answer).toBe("no");
  });

  it("tells what somebody put while a note was written, and leaves the call open to be agreed with", async () => {
    await show();
    await press(copy.note.title);
    type("Ring in the evening.");
    server.first = () => {
      review({ what: "line", line: "asked", answer: "no", said: "It never said a time." }, ARJUN);
    };
    await press(copy.note.title);
    expect(document.querySelector("dialog")).toBeNull();
    expect(alertSaid()).toBe(`Arjun changed “${ASKED}” to No at 4:32 pm: “It never said a time.” ${copy.still}`);
    expect(score()).toContain("Ring in the evening.");
    await press(copy.agree);
    expect(server.sent.at(-1)?.body.over).toBe(1);
  });

  /**
   * Neha changes a line or the rules, agrees or writes a note, while two others, and Neha in another tab, change any of
   * it, again and again, and now and then an answer or a read is lost: what Neha says is kept only of the call as the
   * page showed it, nothing of the others' is written over that Neha was not told of, what Neha left alone stays as it
   * was put, and Neha is never told of a change of their own.
   */
  it.each(Array.from({ length: 24 }, (_, nth) => nth + 1))(
    "loses no change of any of three people unseen, by chance: seed %i",
    async (seed) => {
      let at = seed;
      /** A number below `most`, the same for the same seed. */
      const pick = (most: number): number => {
        at = (at * 48_271) % 2_147_483_647;
        return at % most;
      };
      const ANSWERS = ["yes", "partly", "no", "not_known"] as const;
      const nameOf = (by: string) => (by === ARJUN ? "Arjun" : by === KABIR ? "Kabir" : "Neha");
      const parts = () => [...server.call.lines, ...server.call.never];
      const stands = () => new Map(parts().map((each) => [nameIn(each), wordsOf(each)]));
      /** What the other two, and Neha in another tab, do before the next press lands: nothing now and then, else up to three things. */
      const others = () => {
        for (let left = pick(4); left > 0; left -= 1) {
          vi.setSystemTime(Date.now() + 60_000);
          const by = [ARJUN, KABIR, NEHA][pick(3)] ?? ARJUN;
          const line = server.call.lines[pick(server.call.lines.length)];
          const broken = server.call.never.flatMap((_, nth) => (pick(2) === 0 ? [nth] : []));
          const what = pick(5);
          if (what === 0) review({ what: "agreed" }, by);
          else if (what < 4 && line !== undefined) {
            const answer = ANSWERS[pick(4)] ?? "yes";
            if (answer !== line.answer)
              review({ what: "line", line: line.key, answer, said: `Reason ${String(at)}.` }, by);
          } else if (server.call.never.some((rule, nth) => rule.broken !== broken.includes(nth))) {
            review({ what: "rules", broken }, by);
          }
        }
      };
      /** That all put since the call had `seen` reviews is told, each with who and why; `own` is what is open. */
      const isTold = (seen: number, own: string | null) => {
        for (const each of parts()) {
          const { change } = each;
          if (change === null || change.nth <= seen || change.by === NEHA) continue;
          const what = nameIn(each) === own ? "this" : `“${nameIn(each)}”`;
          expect(alertSaid()).toContain(`${nameOf(change.by)} changed ${what} to ${wordsOf(each)} at `);
          if (change.said !== null) expect(alertSaid()).toContain(`“${change.said}”`);
        }
        if (server.call.last?.what === "agreed" && server.call.last.by !== NEHA) {
          expect(alertSaid()).toContain(`${nameOf(server.call.last.by)} agreed with this score`);
        }
      };

      for (let round = 0; round < 4; round += 1) {
        act(() => {
          root.unmount();
        });
        root = createRoot(page);
        [server.call, server.waiting, server.saves, server.made] = [CALL, ["c-1"], 0, new Set()];
        window.history.replaceState(null, "", "/calls/c-1");
        if (pick(2) === 0) others();
        await show();
        const [before, seen] = [stands(), server.call.reviews];
        const mine = new Map<string, string>();
        const doing = (["line", "line", "rules", "note", "agreed"] as const)[pick(5)] ?? "line";
        const does = doing === "agreed" && button(copy.agree) === undefined ? "note" : doing;
        const own = does === "line" ? (server.call.lines[pick(server.call.lines.length)]?.question ?? "") : null;
        if (own !== null) {
          await press(copy.changeLabel(own));
          const words = copy.answers[ANSWERS[pick(4)] ?? "yes"];
          choose(words);
          if (words !== before.get(own)) mine.set(own, words);
        } else if (does === "rules") {
          await press(
            copy.changeLabel(server.call.never.find((rule) => rule.broken || rule.first)?.rule ?? copy.rules),
          );
          server.call.never.forEach(({ rule }, nth) => {
            const words = pick(2) === 0 ? copy.broken : copy.notBroken;
            choose(words, nth);
            if (words !== before.get(rule)) mine.set(rule, words);
          });
        } else if (does === "note") {
          await press(copy.note.title);
          type("Ring in the evening.");
        }
        const presses = { line: copy.line.save, rules: copy.line.save, note: copy.note.title, agreed: copy.agree };
        // Kept, as the page says by going on or by closing its drawer.
        const isKept = () =>
          does === "agreed"
            ? window.location.pathname !== "/calls/c-1"
            : does !== "note" && document.querySelector("dialog") === null;
        // Drawn as reviewed by Neha, in another tab: nothing is left to agree with.
        const isOver = () => does === "agreed" && button(copy.agree) === undefined;
        const untold = (read: number) =>
          parts().filter(({ change }) => change !== null && change.nth > read && change.by !== NEHA);
        const asksNothing = () => /Choose another answer|Change a rule/.test(top().textContent);
        let [theirs, told, saved] = [before, seen, 0];
        for (let tries = 0; !isKept() && !isOver() && !asksNothing(); tries += 1) {
          server.first = () => {
            if (tries < 3) others();
            [theirs, saved] = [stands(), server.saves];
          };
          [server.isLost, server.deaf] = [tries < 3 && pick(3) === 0, tries < 3 && pick(3) === 0 ? 1 : 0];
          const [shown, isDeaf] = [drawnOn(page), server.deaf > 0];
          await press(presses[does]);
          if (isKept()) expect(stands(), "kept of the call as shown").toEqual(new Map([...shown, ...mine]));
          if (document.querySelector("[role=alert]") !== null) expect(alertSaid()).not.toContain("Neha");
          if (isKept()) expect(untold(told)).toEqual([]);
          else if (server.call.reviews > told && (!isDeaf || server.deaf > 0)) {
            isTold(does === "agreed" ? told : seen, own);
            told = server.call.reviews;
          }
          if (does === "note") break;
        }
        [server.isLost, server.deaf] = [false, 0];
        const both = new Map([...theirs, ...(server.saves > saved ? mine : [])]);
        expect(stands(), `round ${String(round)}, ${does}`).toEqual(both);
      }
    },
  );

  it.each([
    ["was first", "It said cured.", ["Said a price. It said 9.", "Claimed a cure. It said cured."]],
    ["is", null, ["Said a price. It said 9."]],
  ])("names the rule each reason is of, where more than one %s broken", async (_what, second, reasons) => {
    const broken = (rule: string, why: string | null) => ({
      rule,
      why,
      broken: true,
      first: why !== null,
      change: null,
    });
    const [price, cure] = [broken("Said a price", "It said 9."), broken("Claimed a cure", second)];
    server.call = {
      ...server.call,
      never: [price, cure],
      score: 0,
      first_score: 0,
      standing: "rule_broken",
      rules: [price.rule, cure.rule],
    };
    await show();
    await press(copy.changeLabel(price.rule));
    const said = [...top().querySelectorAll("p")].map((each) => plain(each.textContent));
    expect(said).toEqual(expect.arrayContaining(reasons));
  });

  it("takes the score to nothing for a rule broken, and brings it back", async () => {
    await show();
    await press(copy.changeLabel(copy.rules));
    choose(copy.broken);
    expect(plain(top().textContent)).toContain("Score 0. Without a broken rule: 63");
    await press(copy.line.save);
    expect(server.sent.at(-1)?.body.verdict).toEqual({ what: "rules", broken: [0] });
    expect(score()).toContain("Broken, was Not broken.");
    await press(copy.changeLabel("Said a price"));
    choose(copy.notBroken);
    await press(copy.line.save);
    expect(server.call.score).toBe(63);
  });

  it.each([
    ["a line", ASKED, "Yes"],
    ["the rules", copy.rules, copy.broken],
  ])("closes on %s whose answer was lost, once the call read again has it", async (_what, row, mark) => {
    await show();
    await press(copy.changeLabel(row));
    choose(mark);
    server.isLost = true;
    await press(copy.line.save);
    expect(document.querySelector("dialog")).toBeNull();
    expect([server.sent.length, server.call.reviews]).toEqual([1, 1]);
  });

  it("draws their own answer that was lost before another goes over it, and tells nobody of it", async () => {
    await show();
    await press(copy.changeLabel(ASKED));
    choose("Yes");
    [server.isLost, server.deaf] = [true, 1];
    await press(copy.line.save);
    expect(alertSaid()).toBe(copy.errors.unconfirmed);
    choose(copy.answers.no);
    await press(copy.line.save);
    expect(alertSaid()).toBe(copy.errors.superseded);
    expect(score()).toContain("Reviewed by Neha, today, 4:32 pm");
    await press(copy.line.save);
    expect(document.querySelector("dialog")).toBeNull();
    expect(server.sent.map(({ body }) => body.over)).toEqual([0, 1]);
    expect([server.call.lines[1]?.answer, server.call.reviews]).toEqual(["no", 2]);
  });

  it("says a refusal over the drawer's buttons, in the form", async () => {
    await show();
    for (const [row, words] of [
      [ASKED, copy.line.unchanged],
      [copy.rules, copy.rulesUnchanged],
    ] as const) {
      await press(copy.changeLabel(row));
      await press(copy.line.save);
      expect(plain(top().querySelector("form [role=alert]")?.textContent)).toBe(words);
      await press(CLOSE);
    }
  });

  it("keeps the rules they changed in another tab beside those changed here", async () => {
    await show();
    await press(copy.changeLabel(copy.rules));
    choose(copy.broken, 1);
    server.first = () => {
      review({ what: "rules", broken: [0] }, NEHA);
    };
    await press(copy.line.save);
    expect(alertSaid()).toBe(copy.errors.superseded);
    expect(server.call.never.map(({ broken }) => broken)).toEqual([true, false]);
    await press(copy.line.save);
    expect(document.querySelector("dialog")).toBeNull();
    expect(server.call.never.map(({ broken }) => broken)).toEqual([true, true]);
  });

  it("tells what somebody else changed, and not what they changed themselves in another tab", async () => {
    await show();
    await press(copy.changeLabel(ASKED));
    choose("Yes");
    server.first = () => {
      review({ what: "line", line: "facts", answer: "no" }, NEHA);
      review({ what: "line", line: "natural", answer: "partly" }, ARJUN);
    };
    await press(copy.line.save);
    expect(alertSaid()).toBe("Arjun changed “Did it sound natural?” to Partly at 4:32 pm.");
    await press(copy.line.save);
    expect(server.call.lines.map(({ answer }) => answer)).toEqual(["no", "yes", "partly", "no", "not_known"]);
  });

  it("closes where they gave the same answer in another tab, and keeps a reason typed since in its box", async () => {
    const same = () => {
      review({ what: "line", line: "asked", answer: "yes", said: "It asked." }, NEHA);
    };
    await show();
    await press(copy.changeLabel(ASKED));
    choose("Yes");
    type("It asked twice.");
    server.first = same;
    await press(copy.line.save);
    expect(top().textContent).toContain(copy.line.unchanged);
    expect(top().querySelector("textarea")?.value).toBe("It asked twice.");
    type("It asked.");
    choose(copy.answers.no);
    server.first = () => {
      review({ what: "line", line: "asked", answer: "no", said: "It asked." }, NEHA);
    };
    await press(copy.line.save);
    expect(document.querySelector("dialog")).toBeNull();
    expect([server.call.reviews, server.saves]).toEqual([2, 0]);
  });

  it("asks before what is typed is lost", async () => {
    await show();
    await press(copy.changeLabel(ASKED));
    type("That is asking.");
    await press(CLOSE);
    expect(top().textContent).toContain(said.unsaved.asks);
    expect(top().textContent).toContain("The reason you typed isn’t saved.");
  });
});

describe("what is kept from a call", () => {
  it("adds a note, which leaves the call where it is", async () => {
    await show();
    await press(copy.note.title);
    await press(copy.note.title);
    expect(top().textContent).toContain(copy.errors.note);
    type("Ring in the evening.");
    await press(copy.note.title);
    expect(score()).toContain("Ring in the evening.Neha, today, 4:32 pm");
    expect(plain(actions.textContent)).toBe("2 of 3Agree and next");
  });

  it("says at its box why a caller tells of the person, and keeps one that does not", async () => {
    await show();
    await press(copy.keep.title);
    type("Has to ask at home");
    type("You are Rohan.", 1);
    type("It offers Sunday.", 2);
    await press(copy.keep.add);
    expect(top().textContent).toContain(copy.errors.person);
    type("You have two minutes.", 1);
    await press(copy.keep.add);
    expect(document.querySelector("dialog")).toBeNull();
    expect(document.body.textContent).toContain(copy.keep.done);
  });
});

it("goes on to the next still waiting, else the first left, else none", () => {
  const read = ["a", "b", "c", "d"].map(listed);
  const left = (...ids: string[]) => ids.map(listed);
  expect(nextOf("b", read, left("a", "c", "d"))).toBe("c");
  expect(nextOf("b", read, left("a", "d"))).toBe("d");
  expect(nextOf("d", read, left("a", "c"))).toBe("a");
  expect(nextOf("b", read, left("e"))).toBe("e");
  expect(nextOf("b", read, left("b"))).toBeNull();
});
