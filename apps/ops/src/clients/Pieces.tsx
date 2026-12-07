// Every piece the client has been fitted with, as the technician's phone records them (src/routes/ops/client-pieces.ts);
// Care mark one failed, or take a failure back, where it came off (./PieceFailure.tsx). Beneath them the hair profile (./HairProfile.tsx), the stock it matches
// (./StockMatch.tsx) and custom orders (./CustomOrders.tsx), each loaded when the tab first opens. Only the live
// piece's replacement date is in brass.

import { EmptyState } from "@maneman/ui/EmptyState";
import { Panel } from "@maneman/ui/Panel";
import { plainDate } from "@maneman/web-kit/plain-date";
import { lazyScreen } from "@maneman/ui/lazyScreen";
import { classes } from "@maneman/ui/classes";
import { CellDetail, Table, TableScroll } from "@maneman/ui/Table";
import { useLoad } from "@maneman/ui/useLoad";
import { longDate } from "@maneman/web-kit/dates";
import { Suspense, useCallback, useState, type ReactNode } from "react";
import { isMadeLabel } from "@rules/config/pieces.ts";
import { type Piece } from "../api.ts";
import { clients } from "../content.ts";
import { PanelLoading, PanelFailed } from "@maneman/ui/States";
import shared from "./clients.module.css";
import styles from "./pieces.module.css";
import { clientsApi } from "./clients-api.ts";
import { PieceFailure, type ClientPieces } from "./PieceFailure.tsx";
import { NoValue } from "@maneman/ui/NoValue";

const HairProfile = lazyScreen(() => import("./HairProfile.tsx").then((module) => module.HairProfile));

const StockMatch = lazyScreen(() => import("./StockMatch.tsx").then((module) => module.StockMatch));

const CustomOrders = lazyScreen(() => import("./CustomOrders.tsx").then((module) => module.CustomOrders));

const copy = clients.pieces;

/** The table's columns, in the board's order. */
const COLUMNS = ["code", "base", "fitted", "lot", "due", "failure"] as const;

const dateOf = (isoDate: string | null) => (isoDate === null ? <NoValue /> : plainDate(isoDate));

function cameOff(piece: Piece): ReactNode {
  if (piece.failed_at !== null) return copy.failed(longDate(piece.failed_at), piece.failure_reason);
  return piece.replaced_at === null ? <NoValue /> : copy.replaced(longDate(piece.replaced_at));
}

function PieceRow({ piece, failure }: { piece: Piece; failure: ReactNode }) {
  const live = piece.failed_at === null && piece.replaced_at === null;
  return (
    <tr>
      <th scope="row" className={styles.code}>
        {piece.piece_code}
        {isMadeLabel(piece.piece_code) && <CellDetail>{copy.noLabel}</CellDetail>}
      </th>
      <td className={styles.base}>{piece.base ?? <NoValue />}</td>
      <td className={styles.fitted}>{dateOf(piece.fitted_at)}</td>
      <td className={styles.lot}>{piece.supplier_lot ?? <NoValue />}</td>
      <td className={classes(styles.due, live && styles.dueSoon)}>{dateOf(piece.replacement_due_at)}</td>
      <td className={styles.failure}>{failure}</td>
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

  if (loaded.state === "loading") return <PanelLoading />;
  if (loaded.state === "failed") return <PanelFailed onRetry={retry} requestId={loaded.requestId} />;

  const { pieces, failure_reasons: reasons } = changed ?? loaded.value;
  return (
    <Panel titleId="client-pieces" title={copy.title}>
      {pieces.length === 0 ? (
        <EmptyState look="panel" line={copy.empty} />
      ) : (
        <TableScroll labelledBy="client-pieces">
          <Table className={shared.table}>
            <thead>
              <tr>
                {COLUMNS.map((column) => (
                  <th key={column} scope="col" className={styles[column]}>
                    {copy.columns[column]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {pieces.map((piece) => (
                <PieceRow
                  key={piece.piece_code}
                  piece={piece}
                  failure={
                    <PieceFailure
                      clientId={clientId}
                      piece={piece}
                      reasons={reasons}
                      said={cameOff(piece)}
                      onChanged={setChanged}
                    />
                  }
                />
              ))}
            </tbody>
          </Table>
        </TableScroll>
      )}
    </Panel>
  );
}
