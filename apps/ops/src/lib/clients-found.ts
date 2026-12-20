// The clients a search box finds as its words are typed, for the header's search (../frame/Search.tsx) and Activity's
// (../activity/Narrow.tsx), and for a client's other record (../clients/EditClient.tsx): the API is asked once the
// typing rests, and an answer overtaken is let go.

import { useCallback, useEffect, useState } from "react";
import { api, type ClientsFound } from "../api.ts";

/** Two letters of a name, or four digits of a number, as the client search asks. */
export const searchable = (text: string): boolean => /\p{L}.*\p{L}/u.test(text) || text.replace(/\D/g, "").length >= 4;

interface Found {
  readonly clients: ClientsFound["clients"];
  /** More match than are listed. */
  readonly more: boolean;
  /** Asked and not answered yet, or asked and not answered at all. */
  readonly state: "settled" | "finding" | "failed";
  /** The failed call's reference. */
  readonly requestId: string | null;
}

const NONE: Found = { clients: [], more: false, state: "settled", requestId: null };

/**
 * The clients the words find, once they are words a search takes; none while they are not. `beside`, a client whose
 * other record is looked for, is left out, and each found says whether they share an address. `retry` asks again, as
 * where no answer came.
 */
export function useClientsFound(
  text: string,
  mayFind: boolean,
  beside?: string,
): Found & { readonly retry: () => void } {
  const [found, setFound] = useState(NONE);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (!mayFind || !searchable(text)) {
      setFound(NONE);
      return;
    }
    let current = true;
    setFound((shown) => ({ ...shown, state: "finding" }));
    const timer = setTimeout(() => {
      void api.findClients(text.trim(), beside === undefined ? {} : { beside }).then((answer) => {
        if (!current) return;
        setFound(answer.ok ? { ...NONE, ...answer.body } : { ...NONE, state: "failed", requestId: answer.requestId });
      });
    }, 250);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [text, mayFind, beside, tries]);
  const retry = useCallback(() => {
    setTries((count) => count + 1);
  }, []);
  return { ...found, retry };
}
