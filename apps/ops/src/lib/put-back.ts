// The Undo of a thing taken off (docs/decisions/0478-what-is-taken-off-is-put-back.md): its restore sent once a press, and what a
// refusal says. One whose answer never came is offered again; that try may find the first went through, so what the page
// lists is read before it is said that the thing can't be put back.

import type { Undo } from "@maneman/ui/say";
import { errorText } from "@maneman/web-kit/refusal";
import type { Answer } from "../api.ts";
import { PUT_BACK } from "../content/put-back.ts";

/** Refusals that stay so however often they are asked. */
const SETTLED: ReadonlySet<string> = new Set([
  "not_found",
  "not_changeable",
  "invalid_request",
  "not_permitted",
  "signed_out",
]);

/** `restore` puts it back; `read` lists such things, and `isIn` finds it among them. */
export function undoOf<Body>(
  restore: () => Promise<Answer<unknown>>,
  read: () => Promise<Answer<Body>>,
  isIn: (body: Body) => boolean,
): Undo {
  const tries =
    (isAgain: boolean): Undo =>
    async () => {
      const answer = await restore();
      if (answer.ok) return null;
      let code: string = answer.code;
      if (isAgain && code === "not_found") {
        const now = await read();
        if (now.ok && isIn(now.body)) return null;
        if (!now.ok) ({ code } = now);
      }
      const words = errorText(PUT_BACK, { code });
      return SETTLED.has(code) ? words : { words, undo: tries(true) };
    };
  return tries(false);
}
