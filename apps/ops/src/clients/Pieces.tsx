// Every hair patch the client has worn, newest first (src/routes/ops/client-pieces.ts), ours and another brand's; Care
// mark one of ours failed, or take a failure back, at its row's end (./PieceFailure.tsx). Beneath them the hair profile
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
import { indiaDate, shortMonth } from "@maneman/web-kit/dates";
import { dotsKept, dotted } from "@maneman/web-kit/kept-whole";
import type { Failure } from "@maneman/web-kit/refusal";
import { Suspense, useCallback, useState, type ReactNode } from "react";
import { isMadeLabel } from "@rules/config/pieces.ts";
import { typeOfBase } from "@rules/config/patch-kinds.ts";
import type { Piece, TheirPatch } from "../api.ts";
import { clients } from "../content.ts";
import { currentPatch } from "../content/current-patch.ts";
import { brandWords } from "../lib/own-patch-words.ts";
import { PanelLoading, PanelFailed } from "@maneman/ui/States";
import styles from "./pieces.module.css";
import { clientsApi } from "./clients-api.ts";
import { PieceFailure } from "./PieceFailure.tsx";
import { NoValue } from "@maneman/ui/NoValue";

const HairProfile = lazyScreen(() => import("./HairProfile.tsx").then((module) => module.HairProfile));

const StockMatch = lazyScreen(() => import("./StockMatch.tsx").then((module) => module.StockMatch));

const CustomOrders = lazyScreen(() => import("./CustomOrders.tsx").then((module) => module.CustomOrders));

const copy = clients.pieces;

/** As the table narrows, a piece's supplier's lot stands beneath its code. */
const MADE_OF = "second";

const COLUMNS = ["code", "type", "fitted", "lot", "due", "cameOff", "why"] as const;
const WIDTHS: Readonly<Partial<Record<(typeof COLUMNS)[number], ColumnWidth>>> = {
  type: "short",
  fitted: "short",
  lot: "short",
  due: "short",
  cameOff: "short",
};
const GIVES_WAY: Readonly<Partial<Record<(typeof COLUMNS)[number], GivesWay>>> = { lot: MADE_OF };

/** "2026-05", where only the month it came off is known. */
const MONTH = 7;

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
  const beneath = dotted(noLabel, piece.supplier_lot);
  return (
    <tr>
      <th scope="row" className={styles.code}>
        {currentPatch.ours}
        <CellDetail>
          {piece.piece_code}
          {noLabel !== null && <span className={givesWay(MADE_OF)}>{dotsKept(` · ${noLabel}`)}</span>}
        </CellDetail>
        {beneath !== "" && <CellDetail once={MADE_OF}>{beneath}</CellDetail>}
      </th>
      <td>{piece.base === null ? <NoValue /> : typeOfBase(piece.base)}</td>
      <td>{dateOf(piece.fitted_at)}</td>
      <td className={classes(styles.quiet, givesWay(MADE_OF))}>{piece.supplier_lot ?? <NoValue />}</td>
      <td className={live ? styles.dueSoon : styles.quiet}>{dateOf(piece.replacement_due_at)}</td>
      <td>{dateOf(cameOffOn(piece))}</td>
      <td className={styles.quiet}>{whyOf(piece)}</td>
      <td className={ACTIONS}>{actions}</td>
    </tr>
  );
}

/** One of another brand's, in the same columns: it has no code and no lot, and nobody remembers the day it was fitted. */
function TheirRow({ patch }: { patch: TheirPatch }) {
  const worn = patch.came_off === null;
  const month = (value: string | null) => (value === null ? <NoValue /> : shortMonth(value));
  return (
    <tr>
      <th scope="row" className={styles.code}>
        {brandWords(patch)}
      </th>
      <td>{currentPatch.kinds[patch.kind]}</td>
      <td>{month(patch.fitted_month)}</td>
      <td className={classes(styles.quiet, givesWay(MADE_OF))}>
        <NoValue />
      </td>
      <td className={worn ? styles.dueSoon : styles.quiet}>{month(patch.ends_month)}</td>
      <td>{patch.came_off?.length === MONTH ? shortMonth(patch.came_off) : dateOf(patch.came_off)}</td>
      <td className={styles.quiet}>{worn ? <NoValue /> : copy.replaced}</td>
      <td className={ACTIONS} />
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
  const [loaded, retry, setChanged] = useLoad(load);
  const [refused, setRefused] = useState<Failure | null>(null);

  if (loaded.state === "loading") return <PanelLoading />;
  if (loaded.state === "failed") return <PanelFailed onRetry={retry} requestId={loaded.requestId} />;

  const { pieces, theirs, failure_reasons: reasons } = loaded.value;
  return (
    <Panel titleId="client-pieces" title={copy.title}>
      {pieces.length + theirs.length === 0 ? (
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
                {theirs.map((patch) => (
                  <TheirRow key={patch.id} patch={patch} />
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
