// A thing taken off with one press whose removal answers what it took, which its Undo sends back untouched
// (docs/decisions/0478-what-is-taken-off-is-put-back.md, item 8).

import { savesFresh, sayKept } from "@maneman/ui/one-undo";
import { Button } from "@maneman/ui/Button";
import { RefusedPress } from "@maneman/ui/Refusal";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { SAID } from "@maneman/ui/words";
import { errorText } from "@maneman/web-kit/refusal";
import { useState, type ReactNode } from "react";
import type { Answer } from "../api.ts";
import { PUT_BACK } from "../content/put-back.ts";
import { undoOf } from "./put-back.ts";

export interface Removal<Body, Took, List> {
  readonly name: string;
  /** What is said as it goes, "Removed" where none is given. */
  readonly says?: string;
  /** The same by the list read after, where a colleague's removal may stand in place of this one. */
  readonly saysBy?: (list: List) => string | undefined;
  readonly send: () => Promise<Answer<Body>>;
  /** What the answer says went. An older API names nothing, and may answer with no body: there is then no Undo. */
  readonly took: (body: Partial<Body>) => Took | undefined;
  readonly putBack: (took: Took) => Promise<Answer<unknown>>;
  readonly read: () => Promise<Answer<List>>;
  readonly isOn: (list: List) => boolean;
  /** Shows the list as read. */
  readonly shows?: (list: List) => void;
}

/** Refused as it has gone, or its day has come: it is not sent again, and the list is read. */
const SETTLED: ReadonlySet<string> = new Set(["not_found", "invalid_request"]);

export function useTakeOff(errors: Readonly<Record<string, string | undefined>>): {
  readonly busy: boolean;
  readonly take: <Body, Took, List>(each: Removal<Body, Took, List>) => void;
  /** Why the last press took nothing off, for the row's parent to draw. */
  readonly refusal: ReactNode;
} {
  const [busy, once] = useOneAtATime();
  const [refused, setRefused] = useState<{ row: string; said: string; again: (() => void) | undefined } | null>(null);
  const why = { ...errors, unconfirmed: PUT_BACK.unconfirmed };
  // `last`: what the try before this one was refused with; sent again, it goes under the key it had.
  const take = <Body, Took, List>(each: Removal<Body, Took, List>, last?: string) =>
    once(async () => {
      setRefused(null);
      const gone = sayKept(each.name, each.says ?? SAID.removed);
      const answer = await (last === undefined ? savesFresh(each.send) : each.send());
      const refuse = (said: string, isSettled = false) => {
        setRefused({ row: each.name, said, again: isSettled ? undefined : () => void take(each, said) });
      };
      const isSettled = !answer.ok && SETTLED.has(answer.code);
      if (!answer.ok) refuse(errorText(why, answer), isSettled);
      if (!answer.ok && !isSettled) return;
      const now = await each.read();
      if (now.ok) each.shows?.(now.body);
      if (!answer.ok) return;
      // A lost answer sent again is answered as it was, though the thing may have been put back since.
      if (now.ok && each.isOn(now.body)) {
        refuse(last ?? errorText(why, { code: "unknown" }));
        return;
      }
      const took = each.took(answer.body ?? {});
      gone(
        took === undefined ? null : undoOf(() => each.putBack(took), each.read, each.isOn),
        now.ok ? each.saysBy?.(now.body) : undefined,
      );
    });
  return {
    busy,
    take: (each) => void take(each),
    refusal: refused !== null && <RefusedPress row={refused.row} said={refused.said} again={refused.again} />,
  };
}

/** The button of a record's foot that takes it off, and why it was refused. */
export function TakeOff<Body, Took, List>(props: {
  readonly icon: string;
  readonly label: string;
  readonly children: string;
  readonly errors: Parameters<typeof useTakeOff>[0];
  readonly removal: Removal<Body, Took, List>;
}) {
  const { busy, take, refusal } = useTakeOff(props.errors);
  const press = () => {
    take(props.removal);
  };
  return (
    <>
      <Button
        icon={props.icon}
        variant="secondary"
        tone="danger"
        size="small"
        busy={busy}
        aria-label={props.label}
        onClick={press}
      >
        {props.children}
      </Button>
      {refusal}
    </>
  );
}
