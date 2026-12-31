// What stands of the client's invite: the invite, and the card its link shows, by one read of the API. The share sheet
// (./share-flow.ts) draws and sends from this alone, so what is on the screen, what goes and what the link shows are one.
//
// It is read as the sheet opens, as the app is come back to over the preview, and every QUIET_MS while the preview stays
// in view. Where a read is not answered it is not known, and nothing can be sent.

import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { api, storedCard, type Refer } from "../api.ts";
import { inviteFile } from "./share.ts";

/** How long the preview stays in view before it is read again. */
export const QUIET_MS = 10_000;

/** A card of theirs, as a file to send, and the address the page draws that same file from. */
interface Own {
  readonly file: File;
  readonly url: string;
}

/** The invite, and the card its link shows: null, the example. */
export interface Stands {
  readonly invite: Refer;
  readonly own: Own | null;
}

/** Whether the card held is the one the invite still shows, so it need not be fetched again. */
const isSame = (now: Refer, had: Refer) =>
  now.code === had.code && now.card.version === had.card.version && now.card.consented === had.card.consented;

/** What stands now, or null where that is not known. The API answers the card exactly where the link shows it. */
export async function readStands(had: Stands | null): Promise<Stands | null> {
  const read = await api.refer();
  if (!read.ok) return null;
  const invite = read.body;
  if (invite.card.state !== "personal") return { invite, own: null };
  if (had?.own && isSame(invite, had.invite)) return { invite, own: had.own };
  const card = await storedCard(invite.code, invite.card.version);
  if (card.ok) return { invite, own: { file: inviteFile(card.body), url: URL.createObjectURL(card.body) } };
  return card.status === 404 ? { invite, own: null } : null;
}

/**
 * What stands, while the sheet is open. `isInView`: the preview is; `busy` and `once`, the sheet's own one thing at a time.
 * `onTheirs`: a card made on another phone was found over the example picked here, and must not take its place unasked.
 */
export function useStands(
  isInView: boolean,
  busy: boolean,
  once: (work: () => Promise<void>) => Promise<void>,
  onTheirs: () => void,
) {
  // What the last read that was answered found, and whether the last one was: none has gone unanswered as it opens.
  const [read, setRead] = useState<{ stands: Stands | null; isKnown: boolean }>({ stands: null, isKnown: true });
  const { stands, isKnown } = read;
  const own = stands?.own ?? null;
  useEffect(
    () => () => {
      if (own !== null) URL.revokeObjectURL(own.url);
    },
    [own],
  );

  function draw(now: Stands | null) {
    setRead({ stands: now ?? stands, isKnown: now !== null });
    if (stands?.own === null && now !== null && now.own !== null) onTheirs();
  }

  // To be read: as the sheet opens, and each time the app is come back to, kept until the sheet is free to.
  const unread = useRef(true);
  const [, setReturns] = useState(0);
  useEffect(() => {
    const back = () => {
      if (document.visibilityState !== "visible") return;
      unread.current = true;
      setReturns((before) => before + 1);
    };
    document.addEventListener("visibilitychange", back);
    return () => {
      document.removeEventListener("visibilitychange", back);
    };
  }, []);
  const look = () =>
    once(async () => {
      unread.current = false;
      draw(await readStands(null));
    });
  // Before the page is painted, so no way to send is ever seen live ahead of it.
  useLayoutEffect(() => {
    if (unread.current && !busy && (isInView || stands === null)) void look();
  });

  // While the preview stays in view, quietly: an answer that comes after the sheet began anything else is dropped.
  const quietly = useEffectEvent(async (isWanted: () => boolean) => {
    const now = await readStands(stands);
    if (isWanted()) draw(now);
  });
  useEffect(() => {
    if (!isInView || busy) return undefined;
    let isWanted = true;
    const timer = setTimeout(() => {
      if (document.visibilityState === "visible") void quietly(() => isWanted);
    }, QUIET_MS);
    return () => {
      isWanted = false;
      clearTimeout(timer);
    };
    // Each read is a new value, so each begins the next wait.
  }, [read, isInView, busy]);

  return {
    stands,
    isKnown,
    look,
    /** What an act ended on, read after its last write. */
    settle: (now: Stands) => {
      setRead({ stands: now, isKnown: true });
    },
  };
}
