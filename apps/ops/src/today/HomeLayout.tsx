// One home on Today (ADR 0227): its figures, each a tile that opens where the figure is acted on, then two panels side
// by side, what needs the person on the left and the home's own list on the right: a time, what and whom, its state.
// A phone has the figures and what needs the person alone.

import { VERBS } from "@maneman/brand/action-icons";
import { Badge, type BadgeTone } from "@maneman/ui/Badge";
import { EmptyState } from "@maneman/ui/EmptyState";
import { ListRow, ListRows } from "@maneman/ui/ListRow";
import { Panel } from "@maneman/ui/Panel";
import { StatTile, StatTiles, type StatTone } from "@maneman/ui/StatTile";
import type { Loaded } from "@maneman/ui/useLoad";
import type { ReactElement, ReactNode } from "react";
import type { Tasks } from "../api.ts";
import { today as copy } from "../content/today.ts";
import { OpsButtonLink } from "../frame/Shell.tsx";
import { useMayCall } from "../lib/access.ts";
import { useIsPhone } from "../lib/media.ts";
import { mayOpen, type Page, SECTION_NAMES, sectionOf } from "../route.ts";
import styles from "./today.module.css";

interface Figure {
  readonly label: string;
  /** Null while it is read: its tile holds its room. */
  readonly value: number | string | ReactElement | null;
  /** Where the figure is acted on; a person who may not open it is not shown the figure. */
  readonly page: Page;
  /** The view of that page it is acted on in, where that is not the one it opens on. */
  readonly to?: string;
  /** The tone a count above nought takes. */
  readonly tone?: StatTone;
  /** A short line beneath the figure. */
  readonly note?: string | undefined;
}

/** A figure, its tile holding its room while it is read; null where the person may not read it, or it failed. */
export type Shown = Figure | null;

/** A figure while it is read: its label over its room, and its line's room where it has one once read. */
export const pendingFigure = (label: string, page: Page, noted = false): Figure => ({
  label,
  value: null,
  page,
  ...(noted ? { note: "" } : {}),
});

/** A figure the task board counts: its room held while the board is read, none where it did not come. */
export function boardFigure(
  board: Loaded<Tasks>,
  count: (tasks: Tasks) => number,
  figure: Omit<Figure, "value">,
): Shown {
  if (board.state === "failed") return null;
  return { ...figure, value: board.state === "loaded" ? count(board.value) : null };
}

const toneOf = (figure: Figure): StatTone =>
  typeof figure.value === "number" && figure.value > 0 ? (figure.tone ?? "plain") : "plain";

function Figures({ figures }: { figures: readonly Shown[] }) {
  const mayCall = useMayCall();
  const shown = figures.filter((figure): figure is Figure => figure !== null && mayOpen(mayCall, figure.page));
  if (shown.length === 0) return null;
  // Where one tile has a line beneath its figure, every tile keeps its room, so the figures stand level.
  const noted = shown.some((figure) => figure.note !== undefined);
  return (
    <StatTiles>
      {shown.map((figure) => (
        <StatTile
          key={figure.label}
          label={figure.label}
          value={figure.value}
          tone={toneOf(figure)}
          note={figure.note ?? (noted ? "" : undefined)}
          to={figure.to ?? sectionOf(figure.page).path}
        />
      ))}
    </StatTiles>
  );
}

/** As many as sit beside Needs you without running past it. */
const ASIDE_SHOWN = 6;

export interface AsideRow {
  readonly key: string;
  /** A time, a count, or what the row is. */
  readonly lead: string;
  /** What the row is about; NoValue where it names nothing. */
  readonly title: ReactNode;
  readonly meta?: string;
  readonly state?: { readonly words: string; readonly tone: BadgeTone };
  readonly to?: string;
}

/**
 * The home's own list, beside Needs you: nothing until it has loaded, where the person may not read it, or where it is
 * empty with no words yet to say so.
 */
export function AsideList(props: {
  readonly id: string;
  readonly title: string;
  readonly rows: readonly AsideRow[] | null;
  readonly none: string | undefined;
  /** The page the list is part of, linked by its name from the panel's head. */
  readonly page: Page;
}) {
  if (props.rows === null || (props.rows.length === 0 && props.none === undefined)) return null;
  return (
    <Panel
      titleId={props.id}
      title={props.title}
      actions={
        <OpsButtonLink to={sectionOf(props.page).path} variant="secondary" size="small" icon={VERBS.goTo}>
          {copy.openPage(SECTION_NAMES[props.page])}
        </OpsButtonLink>
      }
    >
      {props.rows.length === 0 ? (
        <EmptyState look="panel" line={props.none ?? ""} />
      ) : (
        <ListRows inPanel>
          {props.rows.slice(0, ASIDE_SHOWN).map((row) => (
            <ListRow
              key={row.key}
              lead={row.lead}
              title={row.title}
              meta={row.meta}
              metaWraps
              to={row.to}
              end={row.state === undefined ? undefined : <Badge tone={row.state.tone}>{row.state.words}</Badge>}
            />
          ))}
        </ListRows>
      )}
    </Panel>
  );
}

const UNNAMED = [0, 1, 2, 3];
/** Holds a name's line. */
const NO_NAME = "\u00a0";

/** The page before whose home it is is known: as many figures as a home has, not named yet. */
export function HomeWaits({ needs }: { readonly needs: ReactNode }) {
  return (
    <>
      <StatTiles>
        {UNNAMED.map((tile) => (
          <StatTile key={tile} label={NO_NAME} value={null} note="" />
        ))}
      </StatTiles>
      <div className={styles.panels}>{needs}</div>
    </>
  );
}

export function HomeLayout({
  figures,
  needs,
  aside,
}: {
  readonly figures: readonly Shown[];
  readonly needs: ReactNode;
  readonly aside: ReactNode;
}) {
  const phone = useIsPhone();
  return (
    <>
      <Figures figures={figures} />
      <div className={styles.panels}>
        {needs}
        {!phone && aside}
      </div>
    </>
  );
}
