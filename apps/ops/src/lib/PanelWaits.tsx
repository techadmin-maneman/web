// A page's panel before its list comes: its title and what narrows it stand where they will, so nothing moves as the
// rows arrive. A screen draws its own Panel about these, in place of the whole page's shape.

import { Button } from "@maneman/ui/Button";
import { PanelFailed, PanelLoading, type LoadingShape } from "@maneman/ui/States";
import { Narrowing } from "@maneman/ui/TableTools";
import type { Loaded } from "@maneman/ui/useLoad";
import { useTableView, type Column } from "@maneman/ui/useTableView";
import type { ReactNode } from "react";
import { PageActions } from "../frame/PageHead.tsx";

/** The shape of the rows being read, or why they did not come. */
export function PanelWaits({
  loaded,
  onRetry,
  people,
  shape,
}: {
  readonly loaded: Exclude<Loaded<unknown>, { readonly state: "loaded" }>;
  readonly onRetry: () => void;
  /** Rows of people, each with a face. */
  readonly people?: boolean;
  /** What is coming, where it is not rows. */
  readonly shape?: LoadingShape;
}) {
  if (loaded.state === "loading") return <PanelLoading people={people} shape={shape} />;
  return <PanelFailed onRetry={onRetry} requestId={loaded.requestId} />;
}

/** A button of the page's head while the page is read: in its place and not dim, and a press does nothing yet. */
export function WaitingAction({
  loaded,
  label,
  icon,
  busy,
  may = true,
}: {
  readonly loaded: Loaded<unknown>;
  readonly label: string;
  /** Its icon, where it is not the page's one main act. */
  readonly icon?: string;
  /** Given where the button itself has a spinner, so this one keeps the same room for it. */
  readonly busy?: false;
  /** Whether this person will have it. */
  readonly may?: boolean;
}) {
  if (loaded.state !== "loading" || !may) return null;
  return (
    <PageActions>
      <Button settling variant={icon === undefined ? "primary" : "secondary"} icon={icon} busy={busy}>
        {label}
      </Button>
    </PageActions>
  );
}

/** A table's own search and lists with no rows yet: drawn, and not yet usable. */
export function WaitingFilters<Row>({
  columns,
  label,
  searches = false,
  finding,
  children,
}: {
  readonly columns: readonly Column<Row>[];
  readonly label: string;
  /** Whether the table is searched, as well as narrowed by its columns. */
  readonly searches?: boolean;
  /** A search of the page's own, before the table's lists. */
  readonly finding?: ReactNode;
  /** A choice of the page's own after the table's. */
  readonly children?: ReactNode;
}) {
  const view = useTableView<Row>([], columns, searches ? { search: () => "" } : {});
  return (
    <Narrowing view={view} label={label} finding={finding} waiting>
      {children}
    </Narrowing>
  );
}
