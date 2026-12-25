// A hair system marked failed by Care, or its failure taken back (docs/decisions/0273-why-a-hair-system-failed.md), in
// the Hair patches tab's last column. Marking asks why, from the job sheet's list, and the day, in a drawer beside the
// page; the client is then owed a replacement as for one the technician recorded. Undo takes it back at once.

import { VERBS } from "@maneman/brand/action-icons";
import { CancelButton } from "@maneman/ui/CancelButton";
import { DateInput, Field, Select } from "@maneman/ui/Field";
import { Drawer } from "@maneman/ui/Drawer";
import { Refused, RefusedPress } from "@maneman/ui/Refusal";
import { Button, RowButton } from "@maneman/ui/Button";
import { useMissing } from "@maneman/ui/useMissing";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { apiNow } from "@maneman/web-kit/clock";
import { todayInIndia } from "@maneman/web-kit/dates";
import { FormActions } from "@maneman/ui/FormActions";
import { boxError, errorText, type Failure } from "@maneman/web-kit/refusal";
import { useState } from "react";
import type { Success } from "@maneman/web-kit/api";
import type { paths } from "../api-schema.ts";
import { type Piece } from "../api.ts";
import { clients } from "../content.ts";
import { useAccess } from "../lib/access.ts";
import form from "@maneman/ui/forms.module.css";
import { clientsApi } from "./clients-api.ts";

const copy = clients.pieces.failure;

export type ClientPieces = Success<paths["/api/clients/{id}/pieces"]["get"]>;
type Reason = ClientPieces["failure_reasons"][number];

const BOXES = ["failure_reason", "failed_on"];

/** Why a piece failed, from the job sheet's list; none is picked to begin with. */
function Reasons({ offered }: { offered: readonly Reason[] }) {
  return (
    <>
      <option value="" disabled>
        {copy.pickReason}
      </option>
      {offered.map((each) => (
        <option key={each.code} value={each.code}>
          {each.label}
        </option>
      ))}
    </>
  );
}

/** Mark failed's form, in its drawer beside the page. */
function MarkForm(props: {
  readonly clientId: string;
  readonly piece: Piece;
  readonly reasons: readonly Reason[];
  readonly onMarked: (pieces: ClientPieces) => void;
  readonly onCancel: () => void;
}) {
  const today = todayInIndia(apiNow());
  const [reason, setReason] = useState("");
  const [on, setOn] = useState(today);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [busy, once] = useOneAtATime();
  const missing = useMissing({ failure_reason: reason === "" ? "" : null, failed_on: on === "" ? "" : null }, (box) =>
    boxError(copy.errors, failure, box),
  );
  const mark = () =>
    once(async () => {
      setFailure(null);
      const answer = await clientsApi.markPieceFailed(props.clientId, props.piece.piece_code, {
        failure_reason: reason,
        failed_on: on,
      });
      if (!answer.ok) {
        setFailure({ code: answer.code, fields: answer.fields });
        return;
      }
      props.onMarked(answer.body);
    });
  return (
    <Drawer title={copy.title(props.piece.piece_code)} busy={busy} onClose={props.onCancel}>
      <form
        // The picker keeps to the fit and today; a day typed outside them is the API's to refuse, in our words.
        noValidate
        onSubmit={missing.press(mark)}
      >
        <div className={form.fields}>
          <Field label={copy.reason} error={missing.at("failure_reason")}>
            {(control) => (
              <Select
                {...control}
                width="choice"
                value={reason}
                onChange={(event) => {
                  setReason(event.target.value);
                }}
              >
                <Reasons offered={props.reasons} />
              </Select>
            )}
          </Field>
          <Field label={copy.failedOn} error={missing.at("failed_on")}>
            {(control) => (
              <DateInput
                {...control}
                value={on}
                min={props.piece.fitted_at ?? undefined}
                max={today}
                onChange={(event) => {
                  setOn(event.target.value);
                }}
              />
            )}
          </Field>
        </div>
        <Refused failed={failure} errors={copy.errors} boxes={BOXES} />
        <FormActions>
          <CancelButton disabled={busy} onClick={props.onCancel} />
          <Button type="submit" variant="primary" busy={busy} busyLabel={copy.marking}>
            {copy.mark}
          </Button>
        </FormActions>
      </form>
    </Drawer>
  );
}

/** A piece's one button, at its row's end where the caller may: Undo for a failure, else Mark failed. */
export function PieceFailure(props: {
  readonly clientId: string;
  readonly piece: Piece;
  readonly reasons: readonly Reason[];
  readonly onChanged: (pieces: ClientPieces) => void;
}) {
  const { clientId, piece, reasons, onChanged } = props;
  const access = useAccess();
  const [marking, setMarking] = useState(false);
  /** Undo refused, or done and the tab not read again since, which another press would not mend. */
  const [refused, setRefused] = useState<{ readonly failure: Failure; readonly undone: boolean } | null>(null);
  const [busy, once] = useOneAtATime();
  const failed = piece.failed_at !== null;
  const mayUndo = failed && access.mayCall("DELETE /api/clients/{id}/pieces/{code}/failure");
  const mayMark =
    !failed &&
    piece.fitted_at !== null &&
    reasons.length > 0 &&
    access.mayCall("POST /api/clients/{id}/pieces/{code}/failure");
  const undo = () =>
    once(async () => {
      setRefused(null);
      const answer = await clientsApi.undoPieceFailure(clientId, piece.piece_code);
      if (!answer.ok) {
        setRefused({ failure: { code: answer.code }, undone: false });
        return;
      }
      // Taken back: the tab is read again, as it now stands, or says why it could not be.
      const now = await clientsApi.clientPieces(clientId);
      if (now.ok) onChanged(now.body);
      else setRefused({ failure: { code: now.code }, undone: true });
    });
  return (
    <>
      {mayUndo && (
        <RowButton
          icon={VERBS.undo}
          aria-label={copy.undoLabel(piece.piece_code)}
          busy={busy}
          busyLabel={copy.undoing}
          onClick={() => void undo()}
        >
          {copy.undo}
        </RowButton>
      )}
      {mayMark && (
        <RowButton
          icon={VERBS.flag}
          aria-label={copy.markLabel(piece.piece_code)}
          onClick={() => {
            setMarking(true);
          }}
        >
          {copy.mark}
        </RowButton>
      )}
      {refused !== null && (
        <RefusedPress
          row={piece.piece_code}
          said={errorText(copy.errors, refused.failure)}
          again={refused.undone ? undefined : () => void undo()}
        />
      )}
      {marking && (
        <MarkForm
          clientId={clientId}
          piece={piece}
          reasons={reasons}
          onMarked={(pieces) => {
            setMarking(false);
            onChanged(pieces);
          }}
          onCancel={() => {
            setMarking(false);
          }}
        />
      )}
    </>
  );
}
