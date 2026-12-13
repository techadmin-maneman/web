// Every piece the client has been fitted with, as the technician's phone records them (src/routes/ops/client-pieces.ts);
// Care mark one failed, or take a failure back, at its row's end (./PieceFailure.tsx). Beneath them the hair profile
// (./HairProfile.tsx), the stock it matches (./StockMatch.tsx) and custom orders (./CustomOrders.tsx), each loaded when
// the tab first opens. Only the live piece's replacement date is in brass.

import { EmptyState } from "@maneman/ui/EmptyState";
import { Panel } from "@maneman/ui/Panel";
import { plainDate } from "@maneman/web-kit/plain-date";
import { lazyScreen } from "@maneman/ui/lazyScreen";
import { classes } from "@maneman/ui/classes";
import {
  ACTIONS,
  CellDetail,
  columnWidth,
  givesWay,
  Table,
  TableScroll,
  type ColumnWidth,
  type GivesWay,
} from "@maneman/ui/Table";
import { Refused } from "@maneman/ui/Refusal";
import { useLoad } from "@maneman/ui/useLoad";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { indiaDate } from "@maneman/web-kit/dates";
import { dotsKept, dotted } from "@maneman/web-kit/kept-whole";
import type { Failure } from "@maneman/web-kit/refusal";
import { Suspense, useCallback, useState, type ReactNode } from "react";
import { isMadeLabel } from "@rules/config/pieces.ts";
import { type Piece } from "../api.ts";
import { clients } from "../content.ts";
import { PanelLoading, PanelFailed } from "@maneman/ui/States";
import styles from "./pieces.module.css";
import { clientsApi } from "./clients-api.ts";
import { PieceFailure, type ClientPieces } from "./PieceFailure.tsx";
import { NoValue } from "@maneman/ui/NoValue";

const HairProfile = lazyScreen(() => import("./HairProfile.tsx").then((module) => module.HairProfile));

const StockMatch = lazyScreen(() => import("./StockMatch.tsx").then((module) => module.StockMatch));

const CustomOrders = lazyScreen(() => import("./CustomOrders.tsx").then((module) => module.CustomOrders));

const copy = clients.pieces;

/** As the table narrows, a piece's base and its supplier's lot stand beneath its code. */
const MADE_OF = "second";

const COLUMNS = ["code", "base", "fitted", "lot", "due", "cameOff", "why"] as const;
const WIDTHS: Readonly<Partial<Record<(typeof COLUMNS)[number], ColumnWidth>>> = {
  base: "count",
  fitted: "short",
  lot: "short",
  due: "short",
  cameOff: "short",
};
const GIVES_WAY: Readonly<Partial<Record<(typeof COLUMNS)[number], GivesWay>>> = { base: MADE_OF, lot: MADE_OF };

const dateOf = (isoDate: string | null) => (isoDate === null ? <NoValue /> : plainDate(isoDate));

/** The day it came off the client's head, failed or replaced, in India; null for a piece in wear. */
function cameOffOn(piece: Piece): string | null {
  const at = piece.failed_at ?? piece.replaced_at;
  return at === null ? null : indiaDate(at);
}

function whyOf(piece: Piece): ReactNode {
  if (piece.failed_at !== null) return copy.failed(piece.failure_reason);
  return piece.replaced_at === null ? <NoValue /> : copy.replaced;
}

function PieceRow({ piece, actions }: { piece: Piece; actions: ReactNode }) {
  const live = piece.failed_at === null && piece.replaced_at === null;
  const noLabel = isMadeLabel(piece.piece_code) ? copy.noLabel : null;
  const beneath = dotted(noLabel, piece.base, piece.supplier_lot);
  return (
    <tr>
      <th scope="row" className={styles.code}>
        {piece.piece_code}
        {noLabel !== null && (
          <span className={classes(styles.quiet, givesWay(MADE_OF))}>{dotsKept(` · ${noLabel}`)}</span>
        )}
        <CellDetail once={MADE_OF}>{beneath === "" ? <NoValue /> : beneath}</CellDetail>
      </th>
      <td className={givesWay(MADE_OF)}>{piece.base ?? <NoValue />}</td>
      <td>{dateOf(piece.fitted_at)}</td>
      <td className={classes(styles.quiet, givesWay(MADE_OF))}>{piece.supplier_lot ?? <NoValue />}</td>
      <td className={live ? styles.dueSoon : styles.quiet}>{dateOf(piece.replacement_due_at)}</td>
      <td>{dateOf(cameOffOn(piece))}</td>
      <td className={styles.quiet}>{whyOf(piece)}</td>
      <td className={ACTIONS}>{actions}</td>
    </tr>
  );
}

export function Pieces({ clientId }: { clientId: string }) {
  return (
    <>
      <PieceTable clientId={clientId} />
      <Suspense fallback={<PanelLoading />}>
        <HairProfile clientId={clientId} />
        <StockMatch clientId={clientId} />
        <CustomOrders clientId={clientId} />
      </Suspense>
    </>
  );
}

function PieceTable({ clientId }: { clientId: string }) {
  const load = useCallback(() => clientsApi.clientPieces(clientId), [clientId]);
  const [loaded, retry] = useLoad(load);
  const [changed, setChanged] = useState<ClientPieces | null>(null);
  const [refused, setRefused] = useState<Failure | null>(null);

  if (loaded.state === "loading") return <PanelLoading />;
  if (loaded.state === "failed") return <PanelFailed onRetry={retry} requestId={loaded.requestId} />;

  const { pieces, failure_reasons: reasons } = changed ?? loaded.value;
  return (
    <Panel titleId="client-pieces" title={copy.title}>
      {pieces.length === 0 ? (
        <EmptyState look="panel" line={copy.empty} />
      ) : (
        <>
          <TableScroll labelledBy="client-pieces">
            <Table>
              <thead>
                <tr>
                  {COLUMNS.map((column) => (
                    <th
                      key={column}
                      scope="col"
                      className={classes(columnWidth(WIDTHS[column]), givesWay(GIVES_WAY[column]))}
                    >
                      {copy.columns[column]}
                    </th>
                  ))}
                  <th scope="col" className={columnWidth("fit")}>
                    <VisuallyHidden>{copy.actionsColumn}</VisuallyHidden>
                  </th>
                </tr>
              </thead>
              <tbody>
                {pieces.map((piece) => (
                  <PieceRow
                    key={piece.piece_code}
                    piece={piece}
                    actions={
                      <PieceFailure
                        clientId={clientId}
                        piece={piece}
                        reasons={reasons}
                        onRefused={setRefused}
                        onChanged={setChanged}
                      />
                    }
                  />
                ))}
              </tbody>
            </Table>
          </TableScroll>
          <Refused failed={refused} errors={copy.failure.errors} />
        </>
      )}
    </Panel>
  );
}
