// "Upload movements", from Stock's head (docs/decisions/0349-stock-movements-from-a-file.md): the template to download,
// the file read and checked here, and its movements recorded in order, a few rows a request. A row refused as it is
// written stops the rest; what landed before it stays, and the stock shown follows.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { CancelButton } from "@maneman/ui/CancelButton";
import { DrawerButton } from "@maneman/ui/DrawerButton";
import { Field, FileInput } from "@maneman/ui/Field";
import { FormActions } from "@maneman/ui/FormActions";
import { describedBy, Missing } from "@maneman/ui/Missing";
import { Note } from "@maneman/ui/Note";
import { Notice } from "@maneman/ui/Notice";
import { Refused } from "@maneman/ui/Refusal";
import { SubmitButton } from "@maneman/ui/SubmitButton";
import { Toast } from "@maneman/ui/Toast";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { type Failure } from "@maneman/web-kit/refusal";
import { useState } from "react";
import form from "@maneman/ui/forms.module.css";
import type { Stock } from "../api.ts";
import { stock as copy } from "../content/stock.ts";
import { useAccess } from "../lib/access.ts";
import { saveFile } from "../lib/save-file.ts";
import {
  movementsTemplate,
  readMovements,
  type FileRow,
  type MovementsRead,
  type Refused as RowRefused,
} from "./movements-file.ts";
import { stockApi } from "./stock-api.ts";
import { recordablePlaces } from "./StockForm.tsx";

const words = copy.upload;

/** Rows a request: well inside a request's budget of queries, however the rows mix. */
const ROWS_A_REQUEST = 25;

/** The refused rows said at once; the rest are counted. */
const SAID_AT_MOST = 20;

/** A request refused for these wrote nothing: its checks come before any row is written. */
const REFUSED_WHOLE: ReadonlySet<string> = new Set(["invalid_request", "not_found", "not_permitted"]);

/** How the file went: every row recorded, or stopped, with what landed said and any refusal of the request. */
type Outcome =
  | { readonly kind: "done"; readonly rows: number; readonly after: Stock | null }
  | {
      readonly kind: "stopped";
      readonly after: Stock | null;
      readonly said: string | null;
      readonly failure: Failure | null;
    };

/** Why a row was refused as it was written, from the field the server names; null where it is none of these. */
function whyOf(fields: readonly string[]): string | null {
  const [field] = fields;
  if (field === "quantity.held") return words.whys.held;
  if (field === "consumable_code") return words.whys.item;
  if (field === "place_id" || field === "from") return words.whys.place;
  if (field === "to") return words.whys.to;
  return null;
}

/**
 * What a failed request leaves said: refused whole, its rows were not written, so those before it landed; with no
 * answer, any of its own may have been too.
 */
function afterFailure(code: string, sure: number | null, last: number): string | null {
  if (!REFUSED_WHOLE.has(code)) return words.unsure(sure, last);
  return sure === null ? null : words.partly(sure);
}

/** The rows recorded a request at a time, in order, until one is refused or every one has landed. */
async function recordAll(rows: readonly FileRow[]): Promise<Outcome> {
  let recorded = 0;
  let after: Stock | null = null;
  for (let start = 0; start < rows.length; start += ROWS_A_REQUEST) {
    const sent = rows.slice(start, start + ROWS_A_REQUEST);
    const answer = await stockApi.recordMovements(sent.map((row) => row.movement));
    if (!answer.ok) {
      const sure = recorded === 0 ? null : (rows[recorded - 1]?.line ?? null);
      const said = afterFailure(answer.code, sure, sent.at(-1)?.line ?? 0);
      return { kind: "stopped", after, said, failure: { code: answer.code, fields: answer.fields } };
    }
    const { recorded: landed, refused, ...stock } = answer.body;
    after = stock;
    recorded += landed;
    if (refused === null) continue;
    const said = words.stopped(recorded, sent[refused.index]?.line ?? 0, whyOf(refused.fields));
    return { kind: "stopped", after, said, failure: null };
  }
  return { kind: "done", rows: recorded, after };
}

/** The rows that cannot be recorded, each by its row, the first few said and the rest counted; said as it shows. */
function RowsRefused({ refused }: { readonly refused: readonly RowRefused[] }) {
  return (
    <Notice tone="bad">
      <p role="alert">{words.refused(refused.length)}</p>
      {refused.slice(0, SAID_AT_MOST).map((row) => (
        <p key={row.line}>{words.row(row.line, words.whys[row.why])}</p>
      ))}
      {refused.length > SAID_AT_MOST && <p>{words.more(refused.length - SAID_AT_MOST)}</p>}
    </Notice>
  );
}

/** The template to download, and the file chosen, with why it is not a movements file where it is not. */
function TemplateAndFile(props: {
  stock: Stock;
  read: MovementsRead | null;
  /** While its rows are being recorded, the file stays as it is. */
  busy: boolean;
  onText: (text: string) => void;
  /** As the picker opens: what was read is let go, so a cancelled pick shows no file and nothing to record. */
  onPick: () => void;
}) {
  const { read } = props;
  return (
    <>
      <div>
        <Button
          icon={ACTION_ICONS.download}
          variant="outline"
          size="small"
          onClick={() => {
            saveFile(words.templateName, movementsTemplate(props.stock), "text/csv");
          }}
        >
          {words.template}
        </Button>
      </div>
      <Field
        label={words.file}
        hint={words.fileHint}
        className={form.field}
        error={read === null || read.ok ? null : words[read.reason]}
      >
        {(control) => (
          <FileInput
            {...control}
            className={form.file}
            accept=".csv,text/csv"
            disabled={props.busy}
            // Emptied as it opens, so the same file, fixed, is read again.
            onClick={(event) => {
              event.currentTarget.value = "";
              props.onPick();
            }}
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file !== undefined) void file.text().then(props.onText);
            }}
          />
        )}
      </Field>
    </>
  );
}

/** What recording waits for: a file, one that is the template, or its refused rows fixed; null once it is ready. */
function waitsFor(read: MovementsRead | null): string | null {
  if (read === null) return words.missing;
  if (!read.ok) return words.notTemplate;
  return read.refused.length > 0 ? words.fixFirst : null;
}

function MovementsForm(props: {
  stock: Stock;
  deliveries: boolean;
  onRecorded: (after: Stock) => void;
  onDone: (rows: number) => void;
  onCancel: () => void;
}) {
  const [read, setRead] = useState<MovementsRead | null>(null);
  const [stopped, setStopped] = useState<string | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [busy, once] = useOneAtATime();
  /** A file chosen afresh each time one stops, so the same file, fixed, is read again. */
  const [picks, setPicks] = useState(0);
  const rows = read?.ok === true && read.refused.length === 0 ? read.rows : null;
  const submit = () =>
    once(async () => {
      if (rows === null) return;
      setFailure(null);
      const outcome = await recordAll(rows);
      if (outcome.after !== null) props.onRecorded(outcome.after);
      if (outcome.kind === "done") {
        props.onDone(outcome.rows);
        return;
      }
      // What landed stays; the file is read again once fixed, against the stock as it now stands.
      setRead(null);
      setPicks(picks + 1);
      setStopped(outcome.said);
      setFailure(outcome.failure);
    });
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <div className={form.fields}>
        <TemplateAndFile
          key={picks}
          stock={props.stock}
          read={read}
          busy={busy}
          onPick={() => {
            // What landed and what stopped stay said until a file is read, should the pick be cancelled.
            setRead(null);
          }}
          onText={(text) => {
            setStopped(null);
            setFailure(null);
            setRead(readMovements(text, props.stock, props.deliveries));
          }}
        />
        {rows !== null && <Note role="status">{words.read(rows.length)}</Note>}
        {read?.ok === true && read.refused.length > 0 && <RowsRefused refused={read.refused} />}
        {stopped !== null && (
          <Notice tone="warning">
            <p role="alert">{stopped}</p>
          </Notice>
        )}
      </div>
      <FormActions>
        <SubmitButton
          icon={ACTION_ICONS.upload}
          busy={busy}
          disabled={rows === null}
          aria-describedby={describedBy("movements-missing", rows === null && failure === null)}
        >
          {busy ? words.recording : words.submit(rows?.length ?? 0)}
        </SubmitButton>
        <CancelButton disabled={busy} onClick={props.onCancel} />
      </FormActions>
      <Missing id="movements-missing" what={failure === null ? waitsFor(read) : null} />
      <Refused failed={failure} errors={copy.errors} />
    </form>
  );
}

/** The drawer, for one who may record movements at a place in use; what was recorded said once it closes. */
export function UploadMovements(props: { stock: Stock; onRecorded: (after: Stock) => void }) {
  const access = useAccess();
  const [done, setDone] = useState<{ readonly rows: number; readonly time: number } | null>(null);
  if (!access.mayCall("POST /api/stock/movements") || recordablePlaces(props.stock).length === 0) return null;
  return (
    <>
      <DrawerButton icon={ACTION_ICONS.upload} label={words.title}>
        {(close) => (
          <MovementsForm
            stock={props.stock}
            deliveries={access.mayCall("POST /api/stock/deliveries")}
            onRecorded={props.onRecorded}
            onDone={(rows) => {
              setDone({ rows, time: (done?.time ?? 0) + 1 });
              close();
            }}
            onCancel={close}
          />
        )}
      </DrawerButton>
      {done !== null && <Toast key={done.time}>{words.done(done.rows)}</Toast>}
    </>
  );
}
