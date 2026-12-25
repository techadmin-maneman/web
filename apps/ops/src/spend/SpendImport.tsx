// Spend taken from an ad account's report (docs/decisions/0288-attribution-and-conversions.md): the account, then its
// CSV broken down by day, read here and shown as its rows and total before it is imported. Each campaign's city is
// the one its name starts with, as the Spend page's own entries say.

import { Button } from "@maneman/ui/Button";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { CancelButton } from "@maneman/ui/CancelButton";
import { FormActions } from "@maneman/ui/FormActions";
import { Field, Select } from "@maneman/ui/Field";
import { FilePick } from "@maneman/ui/FilePick";
import { describedBy, Missing } from "@maneman/ui/Missing";
import { Note } from "@maneman/ui/Note";
import { Refused } from "@maneman/ui/Refusal";
import { roundRupees } from "@maneman/web-kit/money";
import { type Failure } from "@maneman/web-kit/refusal";
import { useState } from "react";
import form from "@maneman/ui/forms.module.css";
import { FILE_UNREAD } from "../content/common.ts";
import { spend as copy } from "../content/spend.ts";
import { useFileText } from "../lib/useFileText.ts";
import { readSpendCsv, type SpendRead } from "./spend-csv.ts";
import { spendApi } from "./spend-api.ts";

type Platform = "google" | "meta";

/** What the file read says: its rows and total, or why it cannot be imported. */
function readWords(read: SpendRead): string {
  if (read.ok)
    return copy.import.read(read.rows.length, roundRupees(read.rows.reduce((sum, row) => sum + row.amount, 0)));
  if (read.reason === "day") return copy.import.day(read.line);
  return copy.import[read.reason];
}

/** Why the file chosen cannot be imported, beneath its box; null while it can, or none is chosen. */
function fileError(unread: boolean, read: SpendRead | null): string | null {
  if (unread) return FILE_UNREAD;
  return read === null || read.ok ? null : readWords(read);
}

export function SpendImport(props: {
  /** How many of the file's rows were added, and how many the ad account had given already. */
  onImported: (rows: number, already: number) => void;
  onCancel: () => void;
}) {
  const [platform, setPlatform] = useState<Platform>("google");
  const [read, setRead] = useState<SpendRead | null>(null);
  const [busy, once] = useOneAtATime();
  const [failure, setFailure] = useState<Failure | null>(null);
  const file = useFileText((text) => {
    setRead(text === null ? null : readSpendCsv(text));
  });
  const submit = () =>
    once(async () => {
      if (read?.ok !== true) return;
      setFailure(null);
      const answer = await spendApi.import({ platform, rows: [...read.rows] });
      if (answer.ok) props.onImported(answer.body.added, read.rows.length - answer.body.added);
      else setFailure({ code: answer.code, fields: answer.fields });
    });
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <div className={form.fields}>
        <Field label={copy.import.platform} className={form.field}>
          {(control) => (
            <Select
              {...control}
              width="choice"
              value={platform}
              disabled={busy}
              onChange={(event) => {
                setPlatform(event.target.value === "meta" ? "meta" : "google");
              }}
            >
              <option value="google">{copy.import.platforms.google}</option>
              <option value="meta">{copy.import.platforms.meta}</option>
            </Select>
          )}
        </Field>
        <Field label={copy.import.file} className={form.field} error={fileError(file.unread, read)}>
          {(control) => (
            <FilePick {...control} accept=".csv,text/csv" disabled={busy} reading={file.reading} onFile={file.onFile} />
          )}
        </Field>
        {read?.ok === true && <Note>{readWords(read)}</Note>}
      </div>
      <FormActions>
        <CancelButton disabled={busy} onClick={props.onCancel} />
        <Button
          type="submit"
          variant="primary"
          busy={busy}
          busyLabel={copy.import.importing}
          disabled={read?.ok !== true}
          aria-describedby={describedBy("import-missing", read === null)}
        >
          {copy.import.submit}
        </Button>
      </FormActions>
      <Missing id="import-missing" what={read === null ? copy.import.missing : null} />
      <Refused failed={failure} errors={copy.errors} />
    </form>
  );
}
