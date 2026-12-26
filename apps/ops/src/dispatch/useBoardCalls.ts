// What the dispatch board does beyond moving a job (./DispatchScreen.tsx): the visit a link asked for brought into
// view, a client called about a move they had not heard of, and a move to another day taken back.

import { say } from "@maneman/ui/say";
import { isUnconfirmed } from "@maneman/ui/words";
import { errorText } from "@maneman/web-kit/refusal";
import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { api, type Board } from "../api.ts";
import { dispatch } from "../content.ts";
import { blockOn, type Job } from "./job.ts";
import type { Notice } from "./landing.ts";
import { dispatchApi } from "./dispatch-api.ts";

interface Shown {
  readonly board: Board | null;
  /** Whether the board was read since it opened: a visit asked for is never looked for on one kept from before. */
  readonly fresh: boolean;
  /** The visit a link asked for ("?visit=…"), until the first board read shows it. */
  readonly visit: string | null;
  readonly area: RefObject<HTMLDivElement | null>;
  readonly opener: { current: HTMLElement | null };
  readonly setOpened: (job: Job | null) => void;
  readonly setNotice: (notice: Notice | null) => void;
}

/** Brings the visit a link asked for into view: its block with its drawer open, or its place in the tray. */
export function useAskedVisit({ board, fresh, visit, area, opener, setOpened, setNotice }: Shown): void {
  const asked = useRef(visit);

  /** Its block, with its drawer open, or its place in the tray; else says it is not here. */
  const showVisit = useCallback(
    (on: Board, wanted: string) => {
      const element = area.current?.querySelector<HTMLElement>(`[data-appointment="${wanted}"]`) ?? null;
      element?.scrollIntoView({ block: "center", inline: "nearest" });
      // The keyboard goes to the visit first, so the browser gives it back there when the drawer closes.
      element?.focus();
      const job = blockOn(on, wanted);
      if (job !== null) {
        opener.current = element;
        setOpened(job);
        return;
      }
      const inTray = on.unassigned.find((each) => each.appointment_id === wanted);
      if (inTray === undefined) {
        setNotice({ tone: "refusal", text: dispatch.landing.notOnBoard, call: null });
        return;
      }
      opener.current = element;
      setOpened({ kind: "unassigned", job: inTray });
    },
    [area, opener, setNotice, setOpened],
  );

  useEffect(() => {
    const wanted = asked.current;
    if (board === null || !fresh || wanted === null) return;
    asked.current = null;
    showVisit(board, wanted);
  }, [board, fresh, showVisit]);
}

/** Ops called a client who had not heard of a move, or took back a move the client was asked to confirm. */
export function useClientCalls(
  refresh: () => Promise<Board | null>,
  notice: Notice | null,
  setNotice: (notice: Notice | null) => void,
) {
  const stands = useRef(notice);
  useLayoutEffect(() => {
    stands.current = notice;
  });

  /** Its task leaves the Tasks board. Another call left to make meanwhile keeps its line over the board. */
  const told = useCallback(
    async (moveId: string, name: string) => {
      const send = async (): Promise<void> => {
        const answer = await api.toldByPhone(moveId);
        const isOthers = stands.current !== null && stands.current.call?.moveId !== moveId;
        if (!answer.ok) {
          const why = errorText(dispatch.landing.toldErrors, { code: answer.code });
          const words = `${name}: ${why}`;
          // A call already recorded leaves nothing to retry.
          const isOver = answer.code === "not_found";
          const again = isOver || isUnconfirmed(why) ? undefined : () => void send();
          if (isOthers) say({ words, tone: "failed", again });
          else setNotice({ tone: "refusal", text: words, call: isOver ? null : { moveId, name } });
          return;
        }
        if (isOthers) say({ words: dispatch.landing.toldDone(name) });
        else setNotice({ tone: "done", text: dispatch.landing.toldDone(name), call: null });
        await refresh();
      };
      await send();
    },
    [refresh, setNotice],
  );

  /** The visit stays where it is. */
  const withdraw = useCallback(
    async (proposalId: string, name: string) => {
      const send = async (): Promise<void> => {
        const answer = await dispatchApi.withdrawProposal(proposalId);
        if (answer.ok) say({ words: dispatch.landing.withdrawn(name) });
        else {
          const why = errorText(dispatch.landing.withdrawErrors, { code: answer.code });
          // One the client has answered leaves nothing to try again, and one that may have gone is seen on the board, read
          // again now.
          const isOver = answer.code === "not_found" || isUnconfirmed(why);
          const again = isOver ? undefined : () => void send();
          say({ words: `${name}: ${why}`, tone: "failed", again });
        }
        await refresh();
      };
      await send();
    },
    [refresh],
  );

  return { told, withdraw };
}
