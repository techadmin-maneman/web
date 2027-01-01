// "Upload movements", from Stock's head (docs/decisions/0349-stock-movements-from-a-file.md): the template to download,
// the file read and checked here, and its movements recorded in order once it is asked (./upload-run.ts). What landed
// stays, and the stock shown follows. A file whose answer was lost stays in its box, and the next press goes on from it.

import { VERBS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { CancelButton } from "@maneman/ui/CancelButton";
import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { DrawerButton } from "@maneman/ui/DrawerButton";
import { Field } from "@maneman/ui/Field";
import { FilePick } from "@maneman/ui/FilePick";
import { ActionBar } from "@maneman/ui/ActionBar";
import { Note } from "@maneman/ui/Note";
import { Notice } from "@maneman/ui/Notice";
import { Refused } from "@maneman/ui/Refusal";
import { Toast } from "@maneman/ui/Toast";
import { dataChanged } from "@maneman/ui/useLoad";
import { useMissing } from "@maneman/ui/useMissing";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { apiNow } from "@maneman/web-kit/clock";
import { type Failure } from "@maneman/web-kit/refusal";
import { useState } from "react";
import form from "@maneman/ui/forms.module.css";
import type { Stock } from "../api.ts";
import { FILE_UNREAD } from "../content/common.ts";
import { stock as copy } from "../content/stock.ts";
import { useAccess } from "../lib/access.ts";
import { useAsk } from "../lib/ask.ts";
import { saveFile } from "../lib/save-file.ts";
import { useFileText } from "../lib/useFileText.ts";
import { movementsTemplate, readMovements, type MovementsRead, type Refused as RowRefused } from "./movements-file.ts";
import { recordablePlaces } from "./StockForm.tsx";
import { goesOn, isForgotten, recordRows, unsureOf, type Paused, type Unsure } from "./upload-run.ts";

const words = copy.upload;

/** The refused rows said at once; the rest are counted. */
const SAID_AT_MOST = 20;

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

/** Why the file chosen gives no rows, beneath its box; null while it does, or none is chosen. */
function fileError(unread: boolean, read: MovementsRead | null): string | null {
  if (unread) return FILE_UNREAD;
  return read === null || read.ok ? null : words[read.reason];
}

/** The template to download, and the file chosen, with why it is not a movements file where it is not. */
function TemplateAndFile(props: {
  stock: Stock;
  read: MovementsRead | null;
  /** While its rows are being recorded, the file stays as it is. */
  busy: boolean;
  /** What the file holds, or null once it is removed. */
  onText: (text: string | null) => void;
  /** What a press found still needed of it. */
  missing: string | null;
}) {
  const { read } = props;
  const file = useFileText(props.onText);
  return (
    <>
      <div>
        <Button
          icon={VERBS.download}
          variant="secondary"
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
        error={file.reading ? null : (fileError(file.unread, read) ?? props.missing)}
      >
        {(control) => (
          <FilePick
            {...control}
            accept=".csv,text/csv"
            disabled={props.busy}
            reading={file.reading}
            onFile={file.onFile}
          />
        )}
      </Field>
    </>
  );
}

/** What the box of a file with nothing to record says of a press: none chosen; or marked alone, where why it cannot be recorded is said already. */
function neededOf(read: MovementsRead | null): string | null {
  if (read === null) return words.missing;
  return "";
}

interface FormProps {
  readonly stock: Stock;
  readonly deliveries: boolean;
  /** What is not known of the file sent last, in this drawer or one before it. */
  readonly unsure: Unsure | null;
  readonly onUnsure: (unsure: Unsure | null) => void;
  readonly onRecorded: (after: Stock) => void;
  readonly onDone: (rows: number) => void;
}

/** The file chosen, its rows still to record, and what the last press came to. */
function useUpload(props: FormProps) {
  const [read, setRead] = useState<MovementsRead | null>(null);
  const [paused, setPaused] = useState<Paused | null>(null);
  const [stopped, setStopped] = useState<{ readonly said: string | null; readonly failure: Failure | null } | null>(
    null,
  );
  /** A file chosen afresh each time one is refused, so the same file, fixed, is read again. */
  const [picks, setPicks] = useState(0);
  const { asking, ask, close } = useAsk();
  const again = goesOn(read, paused);
  const rows = again ?? (read?.ok === true && read.refused.length === 0 ? read.rows : null);
  const goneOnFrom = again === null ? null : paused;
  const clear = () => {
    close();
    setRead(null);
    setPaused(null);
    setPicks(picks + 1);
  };
  const isOld = () => goneOnFrom !== null && isForgotten(goneOnFrom, apiNow());
  const record = async () => {
    if (rows === null) return;
    setStopped(null);
    if (isOld()) {
      clear();
      return;
    }
    const outcome = await recordRows(rows, goneOnFrom, apiNow);
    if (outcome.after !== null) props.onRecorded(outcome.after);
    if (outcome.kind === "lost") {
      dataChanged();
      close();
      setPaused(outcome.paused);
      setStopped({ said: null, failure: outcome.failure });
      props.onUnsure(outcome.unsure);
      return;
    }
    props.onUnsure(null);
    if (outcome.kind === "done") {
      props.onDone(rows.length);
      return;
    }
    // What landed stays; the file is read again once fixed, against the stock as it now stands.
    clear();
    setStopped(outcome);
  };
  const choose = (text: string | null) => {
    // The question was asked of the file before it.
    close();
    if (text === null) {
      setRead(null);
      return;
    }
    // What landed and what stopped stay said until another file is read.
    setStopped(null);
    setRead(readMovements(text, props.stock, props.deliveries));
  };
  return {
    read,
    isAgain: again !== null,
    /** How many are still to be recorded; null where the file has none that can be. */
    left: rows === null ? null : rows.length - (goneOnFrom?.from ?? 0),
    picks,
    said: stopped?.said ?? unsureOf(props.unsure, again === null ? read : null),
    failure: stopped?.failure ?? null,
    asking,
    ask: () => {
      if (isOld()) clear();
      else ask();
    },
    close,
    record,
    choose,
  };
}

function MovementsForm(props: FormProps & { readonly onCancel: () => void }) {
  const on = useUpload(props);
  const { read, left } = on;
  const [busy, once] = useOneAtATime();
  const missing = useMissing({ file: left === null ? neededOf(read) : null });
  return (
    <form onSubmit={missing.press(on.ask)}>
      <div className={form.fields}>
        <TemplateAndFile
          key={on.picks}
          stock={props.stock}
          read={read}
          busy={busy}
          missing={missing.at("file")}
          onText={on.choose}
        />
        {left !== null && <Note role="status">{words.read(left)}</Note>}
        {read?.ok === true && read.refused.length > 0 && !on.isAgain && <RowsRefused refused={read.refused} />}
        {on.said !== null && (
          <Notice tone="warning">
            <p role="alert">{on.said}</p>
          </Notice>
        )}
      </div>
      <Refused failed={on.failure} errors={copy.errors} />
      <ActionBar cancel={<CancelButton onClick={props.onCancel} />}>
        <Button type="submit" variant="primary">
          {words.submit(left ?? 0)}
        </Button>
      </ActionBar>
      {on.asking && left !== null && (
        <ConfirmSheet
          act="stock.upload"
          yes={words.submit(left)}
          sending={words.recording}
          onYes={async () => {
            await once(on.record);
            return null;
          }}
          onNo={on.close}
        />
      )}
    </form>
  );
}

/** The drawer, for one who may record movements at a place in use; what was recorded said once it closes. */
export function UploadMovements(props: { stock: Stock; onRecorded: (after: Stock) => void }) {
  const access = useAccess();
  const [unsure, setUnsure] = useState<Unsure | null>(null);
  const [done, setDone] = useState<{ readonly rows: number; readonly time: number } | null>(null);
  if (!access.mayCall("POST /api/stock/movements") || recordablePlaces(props.stock).length === 0) return null;
  return (
    <>
      <DrawerButton icon={VERBS.upload} label={words.title}>
        {(close) => (
          <MovementsForm
            stock={props.stock}
            deliveries={access.mayCall("POST /api/stock/deliveries")}
            unsure={unsure}
            onUnsure={setUnsure}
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
