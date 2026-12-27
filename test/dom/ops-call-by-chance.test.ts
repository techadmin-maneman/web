// One AI call changed by three people at once on its own page (apps/ops/src/calls/), by chance and the same for each seed.
// Every person and word is made up.

import { expect, it, vi } from "vitest";
import { calls } from "../../apps/ops/src/content/calls.ts";
import { said } from "../../apps/ops/src/content/said.ts";
import { forgetKept } from "../../packages/ui/useLoad.ts";
import { CLOSE } from "../../packages/ui/words.ts";
import {
  alertSaid,
  ARJUN,
  button,
  CALL,
  choose,
  drawnOn,
  KABIR,
  nameIn,
  NEHA,
  press,
  top,
  type,
  wordsOf,
} from "./ops-call-fixtures.ts";
import { callPage } from "./ops-call-page.ts";
import { review, server } from "./ops-call-server.ts";

const copy = calls.page;
const view = callPage();
const { show, leave } = view;

/**
 * Neha changes a line or the rules, agrees, writes a note or keeps a caller, while two others, and Neha in another tab,
 * change any of it, again and again; now and then an answer or a read is lost, and the page reads itself: what Neha says
 * is kept only of the call as the page showed it, nothing of the others' is written over that Neha was not told of, what
 * Neha left alone stays as it was put, and Neha is never told of a change of their own. A round ends with Neha's verdict
 * kept and the page gone on, or with the page drawing what the server holds, telling what others did, and offering the
 * call to agree with until a review of Neha's own is on it.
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
    /** What Neha said in another tab since the page was opened. */
    let elsewhere = 0;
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
        if (by === NEHA) elsewhere += 1;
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
      leave();
      forgetKept();
      [server.call, server.waiting, server.saves, server.mine, server.made] = [CALL, ["c-1"], 0, "", new Set()];
      window.history.replaceState(null, "", "/calls/c-1");
      if (pick(2) === 0) others();
      elsewhere = 0;
      await show();
      const wasOpen = server.call.reviewed === null;
      const [before, seen] = [stands(), server.call.reviews];
      const mine = new Map<string, string>();
      const doing = (["line", "line", "rules", "note", "keep", "agreed", "agreed"] as const)[pick(7)] ?? "line";
      const does = doing === "agreed" && button(copy.agree) === undefined ? "note" : doing;
      const own = does === "line" ? (server.call.lines[pick(server.call.lines.length)]?.question ?? "") : null;
      if (own !== null) {
        await press(copy.changeLabel(own));
        const words = copy.answers[ANSWERS[pick(4)] ?? "yes"];
        choose(words);
        if (words !== before.get(own)) mine.set(own, words);
      } else if (does === "rules") {
        await press(copy.changeLabel(server.call.never.find((rule) => rule.broken || rule.first)?.rule ?? copy.rules));
        server.call.never.forEach(({ rule }, nth) => {
          const words = pick(2) === 0 ? copy.broken : copy.notBroken;
          choose(words, nth);
          if (words !== before.get(rule)) mine.set(rule, words);
        });
      } else if (does === "note") {
        await press(copy.note.title);
        type("Ring in the evening.");
      } else if (does === "keep") {
        await press(copy.keep.title);
        ["Has to ask at home", "You have two minutes.", "It offers Sunday."].forEach((words, nth) => {
          type(words, nth);
        });
      }
      const presses = {
        line: copy.line.save,
        rules: copy.line.save,
        note: copy.note.title,
        keep: copy.keep.add,
        agreed: copy.agree,
      };
      // A note or a caller is no verdict: what others did meanwhile is told once its drawer is left.
      const isAside = does === "note" || does === "keep";
      // Kept, as the page says by going on or by closing its drawer.
      const isKept = () =>
        does === "agreed"
          ? window.location.pathname !== "/calls/c-1"
          : !isAside && document.querySelector("dialog") === null;
      /** Whether a review of Neha's own, made since the call was opened, is to be seen on it. */
      const isOwnSeen = () =>
        (server.call.reviews > seen && server.call.last?.by === NEHA) ||
        parts().some(({ change }) => change !== null && change.nth > seen && change.by === NEHA);
      // Drawn as reviewed by Neha, in another tab: nothing is left to agree with.
      const isOver = () => does === "agreed" && button(copy.agree) === undefined;
      const untold = (read: number) =>
        parts().filter(({ change }) => change !== null && change.nth > read && change.by !== NEHA);
      const asksNothing = () => /Choose another answer|Change a rule/.test(top().textContent);
      let [theirs, told, saved] = [before, seen, 0];
      for (let tries = 0; !isKept() && !isOver() && !asksNothing(); tries += 1) {
        // Another answer now and then, the one shown among them, where the last may or may not have been kept.
        if (own !== null && alertSaid() === copy.errors.unconfirmed && pick(3) > 0) {
          const shown = drawnOn(view.page).get(own);
          const words = shown !== undefined && pick(2) === 0 ? shown : copy.answers[ANSWERS[pick(4)] ?? "yes"];
          choose(words);
          mine.set(own, words);
        }
        // Now and then the page reads itself between two presses, as it does with no drawer open.
        if (does === "agreed" && tries > 0 && pick(2) === 0) {
          await view.readItself();
          // Its read may be the one that is lost: it says so then, and is read once more.
          if (button(copy.agree) === undefined) await view.readItself();
          if (server.call.reviews > told) isTold(told, null);
          told = server.call.reviews;
          if (isOver()) break;
        }
        server.first = () => {
          if (tries < 3) others();
          [theirs, saved] = [stands(), server.saves];
        };
        [server.isLost, server.deaf] = [tries < 3 && pick(3) === 0, tries < 3 && pick(3) === 0 ? 1 : 0];
        const [shown, isDeaf] = [drawnOn(view.page), server.deaf > 0];
        await press(presses[does]);
        if (isKept()) expect(stands(), "kept of the call as shown").toEqual(new Map([...shown, ...mine]));
        if (document.querySelector("[role=alert]") !== null) expect(alertSaid()).not.toContain("Neha");
        if (isKept()) expect(untold(told)).toEqual([]);
        else if (isAside) break;
        else if (server.call.reviews > told && (!isDeaf || server.deaf > 0)) {
          isTold(does === "agreed" ? told : seen, own);
          told = server.call.reviews;
        }
      }
      [server.isLost, server.deaf] = [false, 0];
      if (isOver() && !isKept()) {
        expect(isOwnSeen(), "nothing left to agree with").toBe(true);
        expect(drawnOn(view.page), "drawn as it stands").toEqual(stands());
      }
      if (asksNothing()) {
        expect(stands(), "nothing left to change").toEqual(new Map([...stands(), ...mine]));
        expect(drawnOn(view.page), "drawn as it stands").toEqual(stands());
      }
      const both = new Map([...theirs, ...(server.saves > saved ? mine : [])]);
      expect(stands(), `round ${String(round)}, ${does}`).toEqual(both);
      const heard = does === "agreed" || isKept() ? server.call.reviews : seen;
      if (document.querySelector("dialog") !== null) await press(CLOSE);
      if (document.querySelector("dialog") !== null) await press(said.unsaved.yes);
      // At rest, the others go on, and the page reads itself: it draws what stands, tells it, and offers what is left.
      others();
      await view.readItself();
      expect(drawnOn(view.page), "drawn as it stands").toEqual(stands());
      if (server.call.reviews > heard) isTold(heard, null);
      if (wasOpen && elsewhere === 0 && server.saves === 0) {
        expect(button(copy.agree), "still theirs to agree with").toBeDefined();
      }
      if (!wasOpen || isOwnSeen()) expect(button(copy.agree), "theirs no more").toBeUndefined();
    }
  },
);
