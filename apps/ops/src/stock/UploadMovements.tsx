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

const words = copy.upload;

/** Rows a request: well inside a request's budget of queries, however the rows mix. */
const ROWS_A_REQUEST = 25;

/** The refused rows said at once; the rest are counted. */
const SAID_AT_MOST = 20;

type Outcome =
  | { readonly kind: "done"; readonly rows: number; readonly after: Stock | null }
  | { readonly kind: "stopped"; readonly rows: number; readonly after: Stock | null; readonly line: number }
  | { readonly kind: "failed"; readonly rows: number; readonly after: Stock | null; readonly failure: Failure };

/** The rows recorded a request at a time, in order, until one is refused or every one has landed. */
async function recordAll(rows: readonly FileRow[]): Promise<Outcome> {
  let recorded = 0;
  let after: Stock | null = null;
  for (let start = 0; start < rows.length; start += ROWS_A_REQUEST) {
    const sent = rows.slice(start, start + ROWS_A_REQUEST);
    const answer = await stockApi.recordMovements(sent.map((row) => row.movement));
    if (!answer.ok)
      return { kind: "failed", rows: recorded, after, failure: { code: answer.code, fields: answer.fields } };
    const { recorded: landed, refused, ...stock } = answer.body;
    after = stock;
    recorded += landed;
    if (refused !== null) return { kind: "stopped", rows: recorded, after, line: sent[refused.index]?.line ?? 0 };
  }
  return { kind: "done", rows: recorded, after };
}

/** The rows that cannot be recorded, each by its line, the first few said and the rest counted. */
function RowsRefused({ refused }: { readonly refused: readonly RowRefused[] }) {
  return (
    <Notice tone="bad">
      <p>{words.refused(refused.length)}</p>
      {refused.slice(0, SAID_AT_MOST).map((row) => (
        <p key={row.line}>{words.line(row.line, words.whys[row.why])}</p>
      ))}
      {refused.length > SAID_AT_MOST && <p>{words.more(refused.length - SAID_AT_MOST)}</p>}
    </Notice>
  );
}

/** The template to download, and the file chosen, with why it is not a movements file where it is not. */
function TemplateAndFile(props: { stock: Stock; read: MovementsRead | null; onText: (text: string) => void }) {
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
      if (outcome.kind === "stopped") setStopped(words.stopped(outcome.rows, outcome.line));
      else setFailure(outcome.failure);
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
          stock={props.stock}
          read={read}
          onText={(text) => {
            setStopped(null);
            setRead(readMovements(text, props.stock, props.deliveries));
          }}
        />
        {rows !== null && <Note>{words.read(rows.length)}</Note>}
        {read?.ok === true && read.refused.length > 0 && <RowsRefused refused={read.refused} />}
        {stopped !== null && (
          <Notice tone="warning">
            <p role="alert">{stopped}</p>
          </Notice>
        )}
      </div>
      <Refused failed={failure} errors={copy.errors} />
      <FormActions>
        <SubmitButton
          icon={ACTION_ICONS.upload}
          busy={busy}
          disabled={rows === null}
          aria-describedby={describedBy("movements-missing", read === null)}
        >
          {busy ? words.recording : words.submit(rows?.length ?? 0)}
        </SubmitButton>
        <CancelButton disabled={busy} onClick={props.onCancel} />
      </FormActions>
      <Missing id="movements-missing" what={read === null ? words.missing : null} />
    </form>
  );
}

/** The drawer, for one who may record movements; what was recorded said once it closes. */
export function UploadMovements(props: { stock: Stock; onRecorded: (after: Stock) => void }) {
  const access = useAccess();
  const [done, setDone] = useState<{ readonly rows: number; readonly time: number } | null>(null);
  if (!access.mayCall("POST /api/stock/movements")) return null;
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
