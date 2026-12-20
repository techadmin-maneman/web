// The people behind a figure, in the drawer it opens: each by their name, the way to their page, over where they are,
// with what the list says of them beside it. A cohort's (./LeadGroups.tsx) and a campaign link's
// (../campaign-links/PeopleDrawer.tsx).

import { EmptyState } from "@maneman/ui/EmptyState";
import { RowHead } from "@maneman/ui/RowHead";
import { CellDetail, Table, TableScroll } from "@maneman/ui/Table";
import { Narrowing, SortHeads, TableEnd } from "@maneman/ui/TableTools";
import { textLinkLook } from "@maneman/ui/TextLink";
import type { TableView } from "@maneman/ui/useTableView";
import type { ReactNode } from "react";
import { OpsLink } from "../frame/Shell.tsx";
import { clientPath } from "../route.ts";
import styles from "./cohorts.module.css";

/** A person as a list names them. */
export interface Named {
  readonly id: string;
  readonly name: string;
  readonly place: string | null;
}

export function PeopleTable<Row>(props: {
  readonly view: TableView<Row>;
  readonly titleId: string;
  /** The search's name, and what is said where the list holds no one. */
  readonly words: { readonly find: string; readonly none: string };
  readonly named: (row: Row) => Named;
  /** The row's cells after the name. */
  readonly cells: (row: Row) => ReactNode;
}) {
  const { view, words } = props;
  if (view.total === 0) return <EmptyState look="panel" line={words.none} />;
  return (
    <>
      <Narrowing view={view} label={words.find} />
      <TableScroll labelledBy={props.titleId}>
        <Table className={styles.members}>
          <thead>
            <tr>
              <SortHeads view={view} />
            </tr>
          </thead>
          <tbody>
            {view.shown.map((row) => {
              const { id, name, place } = props.named(row);
              return (
                <tr key={id}>
                  <RowHead>
                    <OpsLink className={textLinkLook({ compact: true })} to={clientPath(id, "visits")}>
                      {name}
                    </OpsLink>
                    {place !== null && <CellDetail>{place}</CellDetail>}
                  </RowHead>
                  {props.cells(row)}
                </tr>
              );
            })}
          </tbody>
        </Table>
      </TableScroll>
      <TableEnd view={view} />
    </>
  );
}
