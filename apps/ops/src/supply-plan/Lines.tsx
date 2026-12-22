// The supply plan's lines of one kind, transfers or orders, grouped by where they go or whom they are bought from
// (docs/decisions/0180-supply-plan.md): a table with the figures behind each line, a list on a phone. An item opens
// its line to decide.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { skusOf } from "@maneman/web-kit/figures";
import { keptWhole } from "@maneman/web-kit/kept-whole";
import { classes } from "@maneman/ui/classes";
import { EmptyState } from "@maneman/ui/EmptyState";
import { ListRow } from "@maneman/ui/ListRow";
import { NoValue } from "@maneman/ui/NoValue";
import { Panel } from "@maneman/ui/Panel";
import { RowHead } from "@maneman/ui/RowHead";
import { columnWidth, FIGURE, Table, TableScroll } from "@maneman/ui/Table";
import { TextButton } from "@maneman/ui/TextLink";
import { tables } from "@maneman/ui/words";
import type { ReactNode, RefObject } from "react";
import { supplyPlan as copy } from "../content/supply-plan.ts";
import { useIsPhone } from "../lib/media.ts";
import { LineGroup } from "./LineGroup.tsx";
import { costOf, holdsOf, needOf, whereOf, type Line, type Plan } from "./plan-line.ts";

const { columns: heads } = copy;
const COLUMNS = {
  transfer: [heads.item, heads.from, heads.visits, heads.hand, heads.holds, heads.quantity],
  order: [heads.item, heads.visits, heads.hand, heads.holds, heads.quantity, heads.cost],
} as const;

function LineRow({ line, onOpen }: { readonly line: Line; readonly onOpen: () => void }) {
  return (
    <tr>
      <RowHead>
        <TextButton compact aria-label={copy.openLine(line.name)} onClick={onOpen}>
          {keptWhole(line.name)}
        </TextButton>
      </RowHead>
      {line.kind === "transfer" && <td>{line.from ?? <NoValue />}</td>}
      <td className={FIGURE}>{needOf(line.need, line)}</td>
      <td className={FIGURE}>{needOf(line.safety, line)}</td>
      <td className={FIGURE}>{holdsOf(line)}</td>
      <td className={FIGURE}>{skusOf(line.proposed, line)}</td>
      {line.kind === "order" && <td className={FIGURE}>{costOf(line, line.proposed) ?? <NoValue />}</td>}
    </tr>
  );
}

function LinePhoneRow({ line, onOpen }: { readonly line: Line; readonly onOpen: () => void }) {
  return (
    <ListRow
      title={keptWhole(line.name)}
      meta={copy.row({
        from: line.kind === "transfer" ? line.from : null,
        need: needOf(line.need, line),
        holds: holdsOf(line),
        cost: costOf(line, line.proposed),
      })}
      end={skusOf(line.proposed, line)}
      endTone="plain"
      label={copy.openLine(line.name)}
      onClick={onOpen}
    />
  );
}

function headLook(column: string): string | undefined {
  if (column === heads.item) return undefined;
  return column === heads.from ? columnWidth("amount") : classes(FIGURE, columnWidth("count"));
}

export function Lines(props: {
  readonly kind: Line["kind"];
  /** Those the search and the city leave, of `total`. */
  readonly lines: readonly Line[];
  readonly total: number;
  readonly headingRef: RefObject<HTMLHeadingElement | null>;
  readonly onOpen: (id: string) => void;
  readonly onPlan: (plan: Plan, said: string | null) => void;
}) {
  const { kind, lines, total, onOpen, onPlan } = props;
  const phone = useIsPhone();
  if (total === 0) return null;
  const id = `plan-${kind}`;
  const columns = COLUMNS[kind];
  const grouped = (row: (line: Line) => ReactNode) =>
    [...Map.groupBy(lines, whereOf)].map(([where, group]) => (
      <LineGroup key={where} where={where} lines={group} columns={phone ? null : columns.length} onPlan={onPlan}>
        {group.map(row)}
      </LineGroup>
    ));
  return (
    <Panel
      titleId={id}
      title={kind === "transfer" ? copy.transfers : copy.orders}
      count={lines.length}
      headingRef={props.headingRef}
    >
      {lines.length === 0 && <EmptyState look="panel" icon={ACTION_ICONS.search} line={tables.none} />}
      {lines.length > 0 &&
        phone &&
        grouped((line) => (
          <LinePhoneRow
            key={line.id}
            line={line}
            onOpen={() => {
              onOpen(line.id);
            }}
          />
        ))}
      {lines.length > 0 && !phone && (
        <TableScroll labelledBy={id}>
          <Table>
            <thead>
              <tr>
                {columns.map((column) => (
                  <th key={column} scope="col" className={headLook(column)}>
                    {column}
                  </th>
                ))}
              </tr>
            </thead>
            {grouped((line) => (
              <LineRow
                key={line.id}
                line={line}
                onOpen={() => {
                  onOpen(line.id);
                }}
              />
            ))}
          </Table>
        </TableScroll>
      )}
    </Panel>
  );
}
