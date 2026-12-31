// The discount code on Review (docs/decisions/0108-discount-codes.md), one thing at a time: typed in its sheet, going on or
// coming off, and why the last press came to nothing, until the next. An answer that never came is never taken for a no:
// the hold is read again, and shows the code as it was asked for, or as it was.

import { normalisedCode } from "@rules/policy/discount-codes.ts";
import { useState } from "react";
import { api, type Hold } from "../api.ts";
import { codeRefusal } from "./CodeSheet.tsx";

type Doing = "nothing" | "typing" | "applying" | "removing";

/** The sheet a code is typed in is up. */
export const isTyping = (doing: Doing): boolean => doing === "typing" || doing === "applying";

/** What the API judged of the code itself, so that the hold is as it was. */
const JUDGED: readonly string[] = ["code_not_applicable", "rate_limited"];

/**
 * `once`: the sheet's own guard, so that nothing else in it, a way out included, goes while a code is on its way. `say`:
 * the sheet's one line over Pay, which says why a code did not come off; why one did not go on is said where it is typed.
 */
export function useHoldCode(
  hold: Hold,
  onHold: (hold: Hold) => void,
  once: (work: () => Promise<void>) => Promise<void>,
  say: (why: string, of: Hold) => void,
) {
  const [{ doing, refused }, setStanding] = useState<{ doing: Doing; refused: string | null }>({
    doing: "nothing",
    refused: null,
  });
  const turnTo = (next: Doing, why: string | null = null) => {
    setStanding({ doing: next, refused: why });
  };

  /** Sends it; null once the hold has the code `asked`, null for none, or why it has not. */
  const change = async (asked: string | null): Promise<string | null> => {
    const answer = await (asked === null ? api.removeCode(hold.id) : api.enterCode(hold.id, asked));
    if (answer.ok) {
      onHold(answer.body);
      return null;
    }
    if (JUDGED.includes(answer.code)) return codeRefusal(answer.code);
    const now = await api.holdById(hold.id);
    if (now.ok && now.body.state === "held") {
      onHold(now.body);
      if ((now.body.discount?.code ?? null) === (asked === null ? null : normalisedCode(asked))) return null;
    }
    return codeRefusal(answer.status === 0 ? "unknown" : answer.code);
  };

  return {
    doing,
    refused,
    add: () => {
      turnTo("typing");
    },
    apply: (typed: string) =>
      once(async () => {
        turnTo("applying");
        const why = await change(typed);
        turnTo(why === null ? "nothing" : "typing", why);
      }),
    remove: () =>
      once(async () => {
        turnTo("removing");
        const why = await change(null);
        turnTo("nothing");
        if (why !== null) say(why, hold);
      }),
    /** The code's sheet closed with nothing sent. */
    leave: () => {
      turnTo("nothing");
    },
    retype: () => {
      turnTo("typing");
    },
  };
}
