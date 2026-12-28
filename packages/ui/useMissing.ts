// What a form still needs, by box. Its button stays live: pressed with a box empty it sends nothing, marks each such box
// and goes to the first, and each mark goes as its box is filled. Greyed is only for sending, no signal and a clock.
//
//   const missing = useMissing({ reason: reason.trim() === "" ? WAITING_FOR.reason : null }, refused);
//   <Field label={copy.reason} error={missing.at("reason")}>…</Field>
//   <Button onClick={missing.press(send)}>{copy.send}</Button>

import { useEffect, useState, type SyntheticEvent } from "react";
import { goToMarked, goToUnread } from "./marked.ts";

/** The words for each box not filled yet, or "" to mark it with none; null for one that is. */
export type Needs<Box extends string> = Readonly<Record<Box, string | null>>;

const NOT_REFUSED = () => null;

export function useMissing<Box extends string>(
  needs: Needs<Box>,
  /** What the API refused a box for, said once nothing is missing there. */
  refused: (box: string) => string | null = NOT_REFUSED,
) {
  /** What was pressed with a box still empty: a new one each time, so each press goes to the box again. */
  const [pressed, setPressed] = useState<{ readonly on: Element } | null>(null);
  useEffect(() => {
    if (pressed !== null) goToMarked(pressed.on);
  }, [pressed]);
  const words = new Map<string, string | null>(Object.entries<string | null>(needs));
  const waits = [...words.values()].some((each) => each !== null);
  return {
    /** What a box says: that it is empty, once a press has found it so, else its refusal. */
    at: (box: string): string | null => {
      const empty = pressed === null ? undefined : words.get(box);
      return empty ?? refused(box);
    },
    /** The button's press, or its form's submit: `act` where nothing is missing, and no day or time is left unread. */
    press: (act: () => unknown) => (event: SyntheticEvent) => {
      event.preventDefault();
      if (waits) {
        setPressed({ on: event.currentTarget });
        return;
      }
      setPressed(null);
      if (!goToUnread(event.currentTarget)) act();
    },
  };
}
