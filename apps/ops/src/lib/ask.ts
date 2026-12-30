// Whether a screen's question (@maneman/ui/ConfirmSheet) is asked now, asking it, and No to it; and what its act answers.

import { dataChanged } from "@maneman/ui/useLoad";
import { errorText, type Failure } from "@maneman/web-kit/refusal";
import { useState } from "react";
import type { Answer } from "../api.ts";

const LOST: Failure = { code: "unconfirmed" };

/**
 * For an act the server cannot tell from one done already, as each press makes something new: whether its answer never
 * came. Its form's boxes are held while it did not, so only the same press goes again, under the key it went with
 * (packages/web-kit/api.ts), and the page is read again, to show whether it landed. `lost` is what the form says
 * meanwhile (@maneman/ui/Refusal), whatever becomes of the question; null while a question still `asking` says it.
 */
export function useUnsure(asking = false) {
  const [unsure, setUnsure] = useState(false);
  const [isSaid, setIsSaid] = useState(false);
  if (isSaid && !asking) setIsSaid(false);
  const heard = async <Body>(sent: Promise<Answer<Body>>): Promise<Answer<Body>> => {
    const answer = await sent;
    const isLost = !answer.ok && answer.code === "unconfirmed";
    setUnsure(isLost);
    setIsSaid(isLost);
    if (isLost) dataChanged();
    return answer;
  };
  return { unsure, lost: unsure && !isSaid ? LOST : null, heard };
}

export function useAsk() {
  const [asking, setAsking] = useState(false);
  return {
    asking,
    ask: () => {
      setAsking(true);
    },
    close: () => {
      setAsking(false);
    },
  };
}

/** Null once the act is done, which `onDone` is told, or why it was refused, for the question to say. */
export async function whyRefused<Body>(
  errors: Readonly<Record<string, string | undefined>>,
  sent: Promise<Answer<Body>>,
  onDone: (answer: Answer<Body> & { readonly ok: true }) => void,
): Promise<string | null> {
  const answer = await sent;
  if (!answer.ok) return errorText(errors, answer);
  onDone(answer);
  return null;
}
