// What a screen last said it did, for its Toast, and which saying it was: the same words said again are shown again.
//
//   const [said, say] = useSaid();
//   {said !== null && <Toast key={said.nth}>{said.words}</Toast>}

import { useCallback, useState } from "react";

interface Said {
  readonly words: string;
  readonly nth: number;
}

export function useSaid(): readonly [Said | null, (words: string | null) => void] {
  const [said, setSaid] = useState<Said | null>(null);
  const say = useCallback((words: string | null) => {
    setSaid((last) => (words === null ? null : { words, nth: (last?.nth ?? 0) + 1 }));
  }, []);
  return [said, say];
}
