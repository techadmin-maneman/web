// What came of the last write of a step's words, by WhatsApp or by phone (./useMessageWords.ts, ./useCallWords.ts).

import { useState } from "react";

/** What is said of it in the approval, over the words and in the foot; `start` clears it for the next. */
export function useOutcome() {
  const [moved, setMoved] = useState<string | null>(null);
  const [late, setLate] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const start = () => {
    setMoved(null);
    setLate(null);
    setRefusal(null);
  };
  return { moved, setMoved, late, setLate, refusal, setRefusal, start };
}
