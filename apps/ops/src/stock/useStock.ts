// The stock the Stock page draws (./StockScreen.tsx): read as the page opens, then whatever a movement or a change to
// the places answered, until it is read again.

import { useLoad } from "@maneman/ui/useLoad";
import { api } from "../api.ts";
import { useOnceSettled } from "../lib/access.ts";

export function useStock() {
  const [read, retry, setStock] = useLoad(api.stock);
  const loaded = useOnceSettled(read);
  /** The latest answer: a write's, or the page's own read; null until the read is in. */
  const current = loaded.state === "loaded" ? loaded.value : null;
  return { loaded, retry, current, setStock };
}
