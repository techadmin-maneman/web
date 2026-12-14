// The board's data for the week and city asked for. While open it asks every minute, and when the tab comes back,
// whether anything changed, and reads itself again only then, so another user's move shows up unasked; a quiet read
// keeps the board, its scroll and the keyboard's place.

import { keeperOf, keptBody, type Loaded } from "@maneman/ui/useLoad";
import { useCallback, useEffect, useRef, useState } from "react";
import { type Board, type BoardQuery } from "../api.ts";
import { dispatchApi } from "./dispatch-api.ts";
import { apiNow } from "@maneman/web-kit/clock";

/** How often the open board asks whether anything on it has changed, while nothing is in hand. */
export const POLL_MS = 60_000;
/** How often the open board reads itself in full, for what the version does not watch: a client's name, a badge. */
export const FULL_READ_MS = 10 * 60_000;
/** A look this soon after the last one is skipped, so switching tabs back and forth reads nothing more. */
export const LOOK_GAP_MS = 30_000;

interface BoardData {
  readonly loaded: Loaded<Board>;
  /** The last board that loaded, kept while the next week or city loads, so the controls stay in reach. */
  readonly last: Board | null;
  /** Whether the board shown was read since this week and city opened, not the one kept from before. */
  readonly fresh: boolean;
  /** Reads the board again without showing the loading state; the new board, or null if the read failed. */
  readonly refresh: () => Promise<Board | null>;
  /** After a failed first load, loads it again. */
  readonly retry: () => void;
}

/**
 * The last board read for each week and city, kept with every page's last answer, so a session's end forgets it: the
 * board opened on one again shows it at once, and reads itself behind it (docs/decisions/0350-the-consoles-speed.md).
 */
const boardKey = (from: string | null, city: string | null) => `dispatch board ${from ?? ""} ${city ?? ""}`;

/** What the board was last read as for this week and city, or loading where it has not been read. */
const heldOr = (key: string): Loaded<Board> => {
  const held = keptBody(key) as Board | undefined;
  return held === undefined ? { state: "loading" } : { state: "loaded", value: held };
};

/** `paused`: a job is in hand or a panel is open, so the board is not redrawn under ops' hands. */
export function useBoard(query: BoardQuery, paused: boolean): BoardData {
  const key = boardKey(query.from, query.city);
  const [loaded, setLoaded] = useState<Loaded<Board>>(() => heldOr(key));
  const [fresh, setFresh] = useState(false);
  /** Whether a read has answered since this week and city opened, for the read callback, which outlives a render. */
  const readHere = useRef(false);
  const [last, setLast] = useState<Board | null>(null);
  const [attempt, setAttempt] = useState(0);
  /** Each read's number, so an answer that comes back after a later one's is dropped. */
  const reads = useRef(0);
  /** The version of the board on screen. */
  const shownVersion = useRef<number | null>(null);
  /** When the board was last read, and when it last looked at all: read itself or asked its version. */
  const lastReadAt = useRef(0);
  const lastLookAt = useRef(0);
  const { from, city } = query;

  const read = useCallback(async (): Promise<Board | null> => {
    reads.current += 1;
    const mine = reads.current;
    lastReadAt.current = apiNow();
    lastLookAt.current = lastReadAt.current;
    const keep = keeperOf(boardKey(from, city));
    const answer = await dispatchApi.board({ from, city });
    if (mine !== reads.current) return null;
    if (!answer.ok) {
      const failed = { state: "failed", notFound: answer.status === 404, requestId: answer.requestId } as const;
      // A board read in this opening stands through a failed read again; one kept from before is not passed off as now.
      setLoaded((held) => (held.state === "loaded" && readHere.current ? held : failed));
      return null;
    }
    shownVersion.current = answer.body.version;
    keep(answer.body);
    setLoaded({ state: "loaded", value: answer.body });
    readHere.current = true;
    setFresh(true);
    setLast(answer.body);
    return answer.body;
  }, [from, city]);

  /** Reads the board again if it has changed, or if it has gone ten minutes without a read. */
  const look = useCallback(async (): Promise<void> => {
    if (document.visibilityState !== "visible") return;
    const now = apiNow();
    if (now - lastLookAt.current < LOOK_GAP_MS) return;
    if (now - lastReadAt.current >= FULL_READ_MS) {
      await read();
      return;
    }
    lastLookAt.current = now;
    const readsBefore = reads.current;
    const answer = await dispatchApi.boardVersion();
    // A read started meanwhile, for this week or another, has the newer board.
    if (readsBefore !== reads.current) return;
    if (answer.ok && answer.body.version !== shownVersion.current) await read();
  }, [read]);

  useEffect(() => {
    setLoaded(heldOr(key));
    readHere.current = false;
    setFresh(false);
    void read();
  }, [read, attempt, key]);

  useEffect(() => {
    if (paused) return undefined;
    const quietly = () => {
      void look();
    };
    const timer = window.setInterval(quietly, POLL_MS);
    document.addEventListener("visibilitychange", quietly);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", quietly);
    };
  }, [paused, look]);

  const retry = useCallback(() => {
    setAttempt((count) => count + 1);
  }, []);
  return { loaded, last, fresh, refresh: read, retry };
}
