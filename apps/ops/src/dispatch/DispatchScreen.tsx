// The dispatch board: active technicians down, and their day along the hours (./DayBoard.tsx), which it opens on, or
// seven days across; and the jobs nobody holds in a tray (src/policy/dispatch.ts). A job is moved from its drawer: the board lists only the technicians' days it would land on,
// the sheet its starts there and a reason, and the server checks again (docs/decisions/0034-clash-check.md,
// 0069-dispatch-under-concurrency.md). The address keeps the week, city, search and visit (./address.ts).

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { EmptyState } from "@maneman/ui/EmptyState";
import { addDays, indiaDate, todayInIndia } from "@maneman/web-kit/dates";
import { useCallback, useMemo, useRef, useState, type RefObject } from "react";
import type { Board, BoardQuery, BoardRow } from "../api.ts";
import { PageActions, useHeaderSub } from "../frame/PageHead.tsx";
import { dispatch } from "../content.ts";
import { useAccess } from "../lib/access.ts";
import { useCity } from "../lib/city.ts";
import { PanelLoading, PanelFailed } from "@maneman/ui/States";
import { useMinute } from "@maneman/ui/useMinute";
import { AddressKeeps } from "./address.ts";
import styles from "./dispatch-screen.module.css";
import { Grid } from "./Grid.tsx";
import { dispatchAsked } from "../route.ts";
import { idOf, type Job, type Target } from "./job.ts";
import { MoveBar, type InHand } from "./MoveBar.tsx";
import { MovePicker } from "./MovePicker.tsx";
import { Toolbar } from "./Toolbar.tsx";
import { Tray } from "./Tray.tsx";
import { useBoard } from "./useBoard.ts";
import { useSearch, weekOf } from "./board-view.ts";
import { anyOfKind, boardOfKind, rowsOfKind, type BoardKind } from "./kinds.ts";
import { ChangePanel } from "./ChangePanel.tsx";
import { CallToMake } from "./CallToMake.tsx";
import { useOver, type Over } from "./over.ts";
import { OpenedDrawer } from "./OpenedDrawer.tsx";
import { DayRoutes } from "./DayRoutes.tsx";
import { BoardControls } from "./BoardControls.tsx";
import { PhoneDay } from "./PhoneDay.tsx";
import { PhoneTools } from "./PhoneTools.tsx";
import { PhoneWeek } from "./PhoneWeek.tsx";
import { useIsPhone } from "../lib/media.ts";
import { DayBoard, firstView, shownDay, type BoardView } from "./DayBoard.tsx";
import { isBlackout, kmFrom, startsFrom, daysFrom } from "./rooms.ts";
import { useAskedVisit, useClientCalls } from "./useBoardCalls.ts";
import { useMove, type Move } from "./useMove.ts";
import { apiNow } from "@maneman/web-kit/clock";
import { BookAVisit } from "./BookAVisit.tsx";

type Moving = ReturnType<typeof useMove>;

/** What stands over the board: a block's drawer, a day's routes, the panel a change opened, and the reason a move asks. */
function BoardOverlays(props: {
  over: Over;
  set: ReturnType<typeof useOver>[1];
  access: ReturnType<typeof useAccess>;
  city: BoardQuery["city"];
  technicians: readonly BoardRow[];
  drawer: {
    close: () => void;
    take: (job: Job, clearingCheckIn?: boolean) => void;
    assign: (job: Job, to: Target) => void;
    told: (moveId: string, name: string) => Promise<void>;
    withdraw: (proposalId: string, name: string) => Promise<void>;
    restore: () => void;
    refresh: () => Promise<Board | null>;
  };
  onChanged: (done: boolean) => Promise<void>;
  picking: (Move & { to: NonNullable<Move["to"]> }) | null;
  moving: Pick<Moving, "rooms" | "unpick" | "send">;
}) {
  const { over, set, access, city, drawer, onChanged, picking, moving } = props;
  const { opened, changing, routesOn } = over;
  return (
    <>
      {opened !== null && (
        <OpenedDrawer
          opened={opened}
          access={access}
          onClose={drawer.close}
          onTake={drawer.take}
          onAssignTo={drawer.assign}
          technicians={props.technicians}
          onTold={(moveId, name) => {
            set.opened(null);
            void drawer.told(moveId, name).then(drawer.restore);
          }}
          onWithdraw={(proposalId, name) => {
            set.opened(null);
            void drawer.withdraw(proposalId, name).then(drawer.restore);
          }}
          onChange={set.changing}
          refresh={drawer.refresh}
          onReread={set.reread}
          step={changing !== null && <ChangePanel changing={changing} onClose={(done) => void onChanged(done)} />}
        />
      )}
      {routesOn !== null && (
        <DayRoutes
          date={routesOn}
          city={city}
          onClose={() => {
            set.routesOn(null);
          }}
        />
      )}
      {picking !== null && (
        <MovePicker
          job={picking.job}
          onCancel={moving.unpick}
          onSend={(sent) => {
            moving.send(sent);
          }}
          sending={picking.sending}
          clearingCheckIn={picking.clearingCheckIn}
          to={picking.to}
          starts={startsFrom(moving.rooms, picking.to)}
          blackout={isBlackout(moving.rooms, picking.to.date)}
        />
      )}
    </>
  );
}

/** The day's line beside the title: its visits, the technicians working, and the visits nobody is on. */
function daySub(board: Board, date: string): string {
  const blocks = board.technicians.map((row) => row.days.find((day) => day.date === date)?.blocks ?? []);
  const nobody = board.unassigned.filter((job) => (job.date ?? indiaDate(job.starts_at)) === date).length;
  const visits = blocks.reduce((sum, each) => sum + each.length, 0);
  return dispatch.day.sub(visits, blocks.filter((each) => each.length > 0).length, nobody);
}

/** The line beside the title: the day's, or the week; its room held while the board is read, so nothing under it moves. */
function subOf(board: Board | null, dates: readonly string[], view: BoardView, day: string | undefined): string {
  if (view === "week" && dates.length > 0) return weekOf(dates) ?? NO_LINE;
  return board === null || day === undefined ? NO_LINE : daySub(board, day);
}

const NO_LINE = "\u00a0";

/**
 * The technician a phone shows: the one chosen, else of those the address's search found, or of every one, the first
 * with a visit that day, else in the week, so the day and the week open on the same one.
 */
function technicianShown(
  rows: readonly BoardRow[],
  found: readonly BoardRow[],
  chosen: string | null,
  date: string | undefined,
): BoardRow | undefined {
  const first = found.length > 0 ? found : rows;
  const busy = (row: BoardRow, on?: string) =>
    row.days.some((day) => (on === undefined || day.date === on) && day.blocks.length > 0);
  return (
    rows.find((row) => row.technician_id === chosen) ??
    first.find((row) => busy(row, date)) ??
    first.find((row) => busy(row)) ??
    first[0]
  );
}

/** The board itself, by the day or the week; what the search keeps of it, or why none. */
function BoardBody(props: {
  board: Board;
  search: ReturnType<typeof useSearch> & { readonly kind: BoardKind };
  view: BoardView;
  day: string | undefined;
  /** The technician a phone lists; undefined at a desk, which draws every one. */
  shown: BoardRow | undefined;
  inHand: InHand | null;
  onOpen: (job: Job, from: HTMLElement) => void;
  onLand: (to: Target) => void;
  onRoutes: ((date: string) => void) | null;
}) {
  const { board, search, view, day, shown, inHand, onOpen, onLand } = props;
  const { rows, kind } = search;
  const now = useMinute(apiNow);
  if (shown !== undefined && day !== undefined) {
    const list = {
      board: boardOfKind(board, kind),
      row: shown,
      narrowed: kind !== "all",
      now,
      found: search.found,
      onOpen,
    };
    return view === "day" ? <PhoneDay {...list} date={day} /> : <PhoneWeek {...list} onRoutes={props.onRoutes} />;
  }
  return (
    <div className={styles.scroll}>
      {board.technicians.length === 0 && <EmptyState look="panel" line={dispatch.board.empty} />}
      {board.technicians.length > 0 && rows.length === 0 && (
        <EmptyState look="panel" icon={ACTION_ICONS.search} line={dispatch.tools.nothingFound(search.settled.trim())} />
      )}
      {rows.length > 0 && !anyOfKind(board, rows, kind, view === "day" ? day : undefined) && (
        <EmptyState look="panel" line={dispatch.kinds.none} />
      )}
      {rows.length > 0 && view === "day" && day !== undefined && (
        <DayBoard
          board={board}
          rows={rows}
          kind={kind}
          date={day}
          inHand={inHand}
          now={now}
          onOpen={onOpen}
          onLand={onLand}
        />
      )}
      {rows.length > 0 && view === "week" && (
        <Grid
          board={boardOfKind(board, kind)}
          rows={rowsOfKind(rows, kind)}
          found={search.found}
          now={now}
          onOpen={onOpen}
          onRoutes={props.onRoutes}
        />
      )}
    </div>
  );
}

/**
 * The week and the visit the board was asked for, for the city chosen in the header (ADR 0225), whatever an older
 * link's address names.
 */
function useBoardQuery(asked: { from: string | null; visit: string | null }) {
  const [query, setQuery] = useState<BoardQuery>({ from: asked.from, city: null, visit: asked.visit });
  const { city } = useCity();
  const withCity = useMemo(() => ({ ...query, city }), [query, city]);
  return [withCity, setQuery] as const;
}

/** The drawer's ways into a move: taking its job up to place, and putting a tray job on a technician chosen. */
function drawerMoves(
  take: (job: Job, from: HTMLElement | null, clearingCheckIn?: boolean) => void,
  land: (to: Target) => void,
  opener: { readonly current: HTMLElement | null },
) {
  return {
    take: (job: Job, clearingCheckIn?: boolean) => {
      take(job, opener.current, clearingCheckIn);
    },
    assign: (job: Job, to: Target) => {
      take(job, opener.current, false);
      land(to);
    },
  };
}

/** What the address asked of the board, and what is asked of it since: the week, the search, Day or Week. */
function useAsked() {
  const [asked] = useState(() => dispatchAsked(window.location.search));
  const [query, setQuery] = useBoardQuery(asked);
  const [find, setFind] = useState(asked.find);
  const [view, setView] = useState<BoardView>(() => firstView(asked));
  const [kind, setKind] = useState<BoardKind>("all");
  const onWeek = (from: string | null) => {
    setQuery({ ...query, from });
  };
  return { asked, query, onWeek, find, setFind, view, setView, kind, setKind };
}

/** The week's days, known from its first before the board is read, and the one the Day view shows. */
function useDays(board: Board | null, from: string | null) {
  const [chosen, setDay] = useState<string | null>(null);
  const asked = from === null ? [] : Array.from({ length: 7 }, (_, index) => addDays(from, index));
  const dates = board?.dates ?? asked;
  const today = todayInIndia(apiNow());
  return { dates, today, day: shownDay(dates, chosen, today), setDay };
}

/**
 * The board's tools, narrowing what it shows: in its head at a desk, the kinds and the search beneath; on a phone the
 * head keeps Book a visit alone, and the rest stands over the visits.
 */
function BoardTools(props: {
  asked: ReturnType<typeof useAsked>;
  days: ReturnType<typeof useDays>;
  board: Board | null;
  reading: boolean;
  technicians: Pick<Parameters<typeof PhoneTools>[0], "rows" | "shown" | "onTechnician"> | null;
  onBooked: () => void;
}) {
  const { view, setView, onWeek, find, setFind, kind, setKind } = props.asked;
  const { dates, today, day, setDay } = props.days;
  useHeaderSub(subOf(props.board, dates, view, day));
  const controls = dates.length > 0 && (
    <BoardControls view={view} onView={setView} day={day} dates={dates} today={today} onDay={setDay} onWeek={onWeek} />
  );
  return (
    <>
      <PageActions>
        <BookAVisit onBooked={props.onBooked} />
        {props.technicians === null && controls}
      </PageActions>
      {props.technicians === null ? (
        <Toolbar day={view === "day"} find={find} onFind={setFind} kind={kind} onKind={setKind} />
      ) : (
        <PhoneTools controls={controls} kind={kind} onKind={setKind} reading={props.reading} {...props.technicians} />
      )}
    </>
  );
}

/**
 * On a phone, the technicians to choose between and the one shown; null at a desk, which draws every one. A phone has no
 * search box, so a search its address asks for chooses a technician and leaves the rest to choose.
 */
function usePhoneTechnicians(rows: BoardRow[], found: BoardRow[], kind: BoardKind, day: string | undefined) {
  const phone = useIsPhone();
  const [chosen, setChosen] = useState<string | null>(null);
  if (!phone) return null;
  const shown = technicianShown(rowsOfKind(rows, kind), rowsOfKind(found, kind), chosen, day);
  return { rows, shown, onTechnician: setChosen };
}

/** Gives the keyboard back to what the drawer or the move was opened from, else to the board. */
function useRestore(opener: RefObject<HTMLElement | null>, area: RefObject<HTMLDivElement | null>) {
  return useCallback(() => {
    const from = opener.current;
    opener.current = null;
    if (from?.isConnected === true) from.focus();
    else area.current?.focus();
  }, [opener, area]);
}

/** The job in hand while the board lists where it may land, and the move its sheet asks about once a place is chosen. */
function useInHand(move: Move | null, choosing: boolean, rooms: Moving["rooms"]) {
  const inHand = useMemo(
    (): InHand | null =>
      choosing && move !== null ? { job: move.job, startsAt: daysFrom(rooms), kmAt: kmFrom(rooms) } : null,
    [choosing, move, rooms],
  );
  const chosen = move?.to ?? null;
  return { inHand, picking: move === null || chosen === null ? null : { ...move, to: chosen } };
}

/** What is drawn of the board: what the search keeps of it, its days, and on a phone the one technician listed. */
function useDrawn(data: ReturnType<typeof useBoard>, { query, find, kind }: ReturnType<typeof useAsked>) {
  const board = data.loaded.state === "loaded" ? data.loaded.value : null;
  // While another week or city is read, a phone's list of technicians keeps the last one's; one that failed has none.
  const read = data.loaded.state === "failed" ? null : (board ?? data.last);
  const search = useSearch(read, find);
  const days = useDays(board, query.from);
  const technicians = usePhoneTechnicians(read?.technicians ?? [], search.rows, kind, days.day);
  return { search: { ...search, rows: technicians?.rows ?? search.rows, kind }, days, technicians };
}

export function DispatchScreen() {
  const asking = useAsked();
  const { asked, query, find, view, kind } = asking;
  const [over, set] = useOver();
  const { opened, notice } = over;
  const [move, setMove] = useState<Move | null>(null);
  const data = useBoard(query, move !== null || opened !== null);
  const { loaded, fresh, refresh, retry } = data;
  const board = loaded.state === "loaded" ? loaded.value : null;
  const access = useAccess();
  /** What the drawer or the move was opened from, so the keyboard comes back to it. */
  const opener = useRef<HTMLElement | null>(null);
  const area = useRef<HTMLDivElement>(null);

  useAskedVisit({ board, fresh, visit: asked.visit, area, opener, setOpened: set.opened, setNotice: set.notice });
  const { told, withdraw } = useClientCalls(refresh, notice, set.notice);

  const restore = useRestore(opener, area);

  const { rooms, choosing, bar, take, land, unpick, stop, send } = useMove([move, setMove], {
    weekFrom: board?.from ?? null,
    opened,
    refresh,
    setNotice: set.notice,
    setOpened: set.opened,
    opener,
    area,
    restore,
  });

  const open = useCallback(
    (job: Job, from: HTMLElement) => {
      opener.current = from;
      set.notice(null);
      set.opened(job);
    },
    [set],
  );

  const closeDrawer = useCallback(() => {
    set.opened(null);
    restore();
  }, [restore, set]);

  /** The step closed: Back leaves its drawer open; a visit cancelled, closed or gone closes both, the board read again. */
  const changed = async (done: boolean) => {
    set.changing(null);
    if (!done) return;
    set.opened(null);
    opener.current = null;
    await refresh();
    area.current?.focus();
  };

  const { search, days, technicians } = useDrawn(data, asking);
  const { inHand, picking } = useInHand(move, choosing, rooms);

  return (
    <>
      <div className={styles.area} ref={area} tabIndex={-1}>
        <div className={styles.main}>
          <BoardTools
            asked={asking}
            days={days}
            board={board}
            reading={loaded.state === "loading"}
            technicians={technicians}
            onBooked={() => void refresh()}
          />
          {inHand !== null && (
            <MoveBar
              ref={bar}
              inHand={inHand}
              checking={rooms.state === "checking"}
              rows={search.rows}
              dates={board?.dates ?? []}
              onLand={land}
              onStop={stop}
            />
          )}
          {notice !== null && <CallToMake notice={notice} onTold={told} />}
          {loaded.state === "loading" && <PanelLoading />}
          {loaded.state === "failed" && <PanelFailed onRetry={retry} requestId={loaded.requestId} />}
          {board !== null && (
            <BoardBody
              board={board}
              search={search}
              view={view}
              day={days.day}
              shown={technicians?.shown}
              inHand={inHand}
              onOpen={open}
              onLand={land}
              onRoutes={access.mayCall("GET /api/dispatch/day") ? set.routesOn : null}
            />
          )}
          {board !== null && <Tray unassigned={boardOfKind(board, kind).unassigned} onOpen={open} />}
        </div>
      </div>

      <AddressKeeps query={query} find={find} visit={opened === null ? null : idOf(opened)} />
      <BoardOverlays
        over={over}
        set={set}
        access={access}
        city={query.city}
        technicians={board?.technicians ?? []}
        drawer={{ close: closeDrawer, ...drawerMoves(take, land, opener), told, withdraw, restore, refresh }}
        onChanged={(done) => changed(done || over.isGone)}
        picking={picking}
        moving={{ rooms, unpick, send }}
      />
    </>
  );
}
