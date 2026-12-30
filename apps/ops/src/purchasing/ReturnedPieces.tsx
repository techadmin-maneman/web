// Returned pieces handed in, to settle (docs/decisions/0169-supplier-claims.md): each with its supplier's warranty,
// claimed while inside it, or written off with why.

import { codeWhole, dotted, keptWhole } from "@maneman/web-kit/kept-whole";
import { VERBS } from "@maneman/brand/action-icons";
import { Button, RowButton } from "@maneman/ui/Button";
import { Drawer } from "@maneman/ui/Drawer";
import { ViewRows } from "@maneman/ui/ListRow";
import { NoValue } from "@maneman/ui/NoValue";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { CancelButton } from "@maneman/ui/CancelButton";
import { Field, Fieldset, TextInput } from "@maneman/ui/Field";
import { EmptyState } from "@maneman/ui/EmptyState";
import { ACTIONS, CellDetail, columnWidth, givesWay, RowActions, RowHead, Table, TableScroll } from "@maneman/ui/Table";
import { Narrowing, SortHeads, TableEnd } from "@maneman/ui/TableTools";
import { useTableView, type Column } from "@maneman/ui/useTableView";
import { indiaDate } from "@maneman/web-kit/dates";
import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { refusalOf, useAsk } from "../lib/ask.ts";
import { useState } from "react";
import { purchasing as copy } from "../content/purchasing.ts";
import form from "@maneman/ui/forms.module.css";
import { classes } from "@maneman/ui/classes";
import { useAccess } from "../lib/access.ts";
import { useIsPhone } from "../lib/media.ts";
import type { ClaimAnswer } from "./ClaimSteps.tsx";
import { StockPhoto } from "./StockPhoto.tsx";
import type { ReturnedPiece } from "./types.ts";
import { ActionBar } from "@maneman/ui/ActionBar";
import { useMissing } from "@maneman/ui/useMissing";
import { plainDay } from "@maneman/web-kit/plain-date";
import { purchasingApi } from "./purchasing-api.ts";

function warrantyOf(piece: ReturnedPiece): string {
  if (piece.warranty_ends_on === null) return copy.returns.unknown;
  const day = plainDay(piece.warranty_ends_on);
  return piece.in_warranty ? copy.returns.until(day) : copy.returns.ended(day);
}

/** Writing a piece off, with why and a photograph, in a drawer beside the list; a refusal said in the drawer. */
function WriteOffForm({
  piece,
  onAnswer,
  onCancel,
}: {
  piece: ReturnedPiece;
  onAnswer: (answer: ClaimAnswer, said: string) => void;
  onCancel: () => void;
}) {
  const [reason, setReason] = useState("");
  const [photoId, setPhotoId] = useState<string | null>(null);
  const { asking, ask, close } = useAsk();
  const missing = useMissing({ reason: reason.trim() === "" ? "" : null, photo: photoId === null ? "" : null });
  const writeOff = () =>
    refusalOf(
      copy.errors,
      purchasingApi.writeOffReturned(piece.id, { reason: reason.trim(), photo_id: photoId ?? "" }),
      (answer) => {
        onAnswer(answer, copy.returns.writtenOff);
      },
    );
  return (
    <>
      <Fieldset className={form.fields} legend={copy.returns.writeOff} legendLook="hidden">
        <Field label={copy.returns.why} className={classes(form.field, form.wide)} error={missing.at("reason")}>
          {(control) => (
            <TextInput
              {...control}
              maxLength={200}
              value={reason}
              onChange={(event) => {
                setReason(event.target.value);
              }}
            />
          )}
        </Field>
        <StockPhoto label={copy.photo.writeOff} photoId={photoId} onPhoto={setPhotoId} error={missing.at("photo")} />
      </Fieldset>
      <ActionBar cancel={<CancelButton onClick={onCancel} />}>
        <Button variant="destructive" onClick={missing.press(ask)}>
          {copy.returns.confirmWriteOff}
        </Button>
      </ActionBar>
      {asking && (
        <ConfirmSheet
          act="returned-patch.write-off"
          yes={copy.returns.writeOffLabel(piece.piece_code)}
          tone="danger"
          onYes={writeOff}
          onNo={close}
        />
      )}
    </>
  );
}

function WriteOff({
  piece,
  onAnswer,
}: {
  piece: ReturnedPiece;
  onAnswer: (answer: ClaimAnswer, said: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const close = () => {
    setOpen(false);
  };
  return (
    <>
      <RowButton
        icon={VERBS.writeOff}
        aria-label={copy.returns.writeOffLabel(piece.piece_code)}
        onClick={() => {
          setOpen(true);
        }}
      >
        {copy.returns.writeOff}
      </RowButton>
      {open && (
        <Drawer title={copy.returns.writeOffLabel(piece.piece_code)} onClose={close}>
          <WriteOffForm
            piece={piece}
            onAnswer={(answer, said) => {
              if (answer.ok) close();
              onAnswer(answer, said);
            }}
            onCancel={close}
          />
        </Drawer>
      )}
    </>
  );
}

/** As the table narrows, where a piece was handed in stands beneath the day it came back. */
const HANDED_IN = "first";

const [pieceHead, itemHead, returnedHead, handedHead, warrantyHead] = copy.returns.columns;

const COLUMNS: readonly Column<ReturnedPiece>[] = [
  { label: pieceHead, sort: (piece) => piece.piece_code, width: "short" },
  { label: itemHead, sort: (piece) => piece.name ?? "", choice: (piece) => piece.name ?? copy.returns.noItem },
  {
    label: returnedHead,
    sort: (piece) => piece.returned_at,
    day: (piece) => indiaDate(piece.returned_at),
    width: "short",
  },
  { label: handedHead, sort: (piece) => piece.handed_in_to ?? "", width: "short", givesWay: HANDED_IN },
  { label: warrantyHead, sort: (piece) => piece.warranty_ends_on ?? "", width: "short" },
];

const CLAIMING = "POST /api/returned-pieces/{id}/claim";
const WRITING_OFF = "POST /api/returned-pieces/{id}/write-off";

/** A piece's buttons: claimed while its warranty runs, or written off, by those who may. */
function PieceActs(props: { piece: ReturnedPiece; onAnswer: (answer: ClaimAnswer, said: string) => void }) {
  const { piece, onAnswer } = props;
  const access = useAccess();
  const { asking, ask, close } = useAsk();
  const claimable = piece.in_warranty && access.mayCall(CLAIMING);
  return (
    <RowActions>
      {claimable && (
        <RowButton words aria-label={copy.returns.claimLabel(piece.piece_code)} onClick={ask}>
          {copy.returns.claim}
        </RowButton>
      )}
      {claimable && asking && (
        <ConfirmSheet
          act="returned-patch.claim"
          yes={copy.returns.claimLabel(piece.piece_code)}
          onYes={() =>
            refusalOf(copy.errors, purchasingApi.claimReturned(piece.id), (answer) => {
              onAnswer(answer, copy.returns.claimed);
            })
          }
          onNo={close}
        />
      )}
      {access.mayCall(WRITING_OFF) && <WriteOff piece={piece} onAnswer={onAnswer} />}
    </RowActions>
  );
}

/** A phone's line for a piece: what it is, the day it came back, where it was handed in, and its warranty. */
const metaOf = (piece: ReturnedPiece): string =>
  dotted(
    piece.name === null ? null : keptWhole(piece.name),
    plainDay(indiaDate(piece.returned_at)),
    piece.handed_in_to?.replaceAll(" ", "\u00a0") ?? null,
    warrantyOf(piece),
  );

export function ReturnedPieces({
  pieces,
  onAnswer,
}: {
  pieces: readonly ReturnedPiece[];
  onAnswer: (answer: ClaimAnswer, said: string) => void;
}) {
  const access = useAccess();
  const maySettle = (piece: ReturnedPiece) =>
    (piece.in_warranty && access.mayCall(CLAIMING)) || access.mayCall(WRITING_OFF);
  const view = useTableView(pieces, COLUMNS, { search: (piece) => `${piece.piece_code} ${piece.name ?? ""}` });
  const phone = useIsPhone();
  if (pieces.length === 0) return <EmptyState look="panel" done line={copy.returns.none} />;
  if (phone) {
    return (
      <>
        <Narrowing view={view} label={copy.returns.find} />
        <ViewRows
          rows={view.shown}
          label={copy.returns.title}
          row={(piece) => ({
            key: piece.id,
            title: piece.piece_code,
            meta: metaOf(piece),
            ...(maySettle(piece) ? { action: <PieceActs piece={piece} onAnswer={onAnswer} /> } : {}),
          })}
        />
        <TableEnd view={view} />
      </>
    );
  }
  return (
    <>
      <Narrowing view={view} label={copy.returns.find} />
      <TableScroll labelledBy="returned-pieces">
        <Table>
          <thead>
            <tr>
              <SortHeads view={view} />
              <th scope="col" className={columnWidth("fit")}>
                <VisuallyHidden>{copy.returns.settle}</VisuallyHidden>
              </th>
            </tr>
          </thead>
          <tbody>
            {view.shown.map((piece) => (
              <tr key={piece.id}>
                <RowHead>{codeWhole(piece.piece_code)}</RowHead>
                <td>{piece.name === null ? <NoValue /> : keptWhole(piece.name)}</td>
                <td>
                  {plainDay(indiaDate(piece.returned_at))}
                  <CellDetail once={HANDED_IN}>{piece.handed_in_to ?? <NoValue />}</CellDetail>
                </td>
                <td className={givesWay(HANDED_IN)}>{piece.handed_in_to ?? <NoValue />}</td>
                <td>{warrantyOf(piece)}</td>
                <td className={ACTIONS}>
                  <PieceActs piece={piece} onAnswer={onAnswer} />
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
      </TableScroll>
      <TableEnd view={view} />
    </>
  );
}
