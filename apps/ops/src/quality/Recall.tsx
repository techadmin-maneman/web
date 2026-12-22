// One recall (docs/decisions/0187-recalls.md): where its lot's stock is, who wears its pieces, and its close once dealt
// with; and a lot recalled, with why.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import type { Success } from "@maneman/web-kit/api";
import { plainDate } from "@maneman/web-kit/plain-date";
import { Panel } from "@maneman/ui/Panel";
import { Button } from "@maneman/ui/Button";
import { Field, Select, TextInput } from "@maneman/ui/Field";
import { EmptyState } from "@maneman/ui/EmptyState";
import { Note } from "@maneman/ui/Note";
import { ACTIONS, columnWidth, Table } from "@maneman/ui/Table";
import { NoValue } from "@maneman/ui/NoValue";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { SortHeads } from "@maneman/ui/TableTools";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { useFocusOnMount } from "@maneman/ui/useFocusOnMount";
import { useLoad } from "@maneman/ui/useLoad";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { useTableView } from "@maneman/ui/useTableView";
import { useCallback, useState } from "react";
import { errorText, type Failure } from "@maneman/web-kit/refusal";
import { Refusal } from "@maneman/ui/Refusal";
import type { paths } from "../api-schema.ts";
import form from "@maneman/ui/forms.module.css";
import { BookVisit } from "../clients/index.ts";
import { quality as copy } from "../content/quality.ts";
import { stock } from "../content/stock.ts";
import { useAccess } from "../lib/access.ts";
import { useHeadingAfter } from "../lib/heading-after.ts";
import { FormActions } from "@maneman/ui/FormActions";
import { RowHead } from "@maneman/ui/RowHead";
import { qualityApi } from "./quality-api.ts";

export type Quality = Success<paths["/api/recalls"]["get"]>;
export type Recalled = Quality["recalls"][number];
type Detail = Success<paths["/api/recalls/{id}"]["get"]>;

/** The open recall's heading, by its id. */
export const RECALL_TITLE = "recall-detail";

/** Takes a recall as a step left it, and what to say of it. */
type OnRecall = (recall: Detail, said: string) => void;

type Line = readonly [string, ...string[]];

/** A recall's held stock, a place a row: each column sorts by its words. */
function Rows({ columns, rows }: { columns: readonly string[]; rows: readonly Line[] }) {
  const view = useTableView(
    rows,
    // The first column names the row; the rest are short: what a place holds.
    columns.map((label, at) => ({ label, sort: (row: Line) => row[at] ?? "", width: at === 0 ? undefined : "short" })),
  );
  return (
    <Table>
      <thead>
        <tr>
          <SortHeads view={view} />
        </tr>
      </thead>
      <tbody>
        {view.shown.map(([head, ...cells]) => (
          <tr key={`${head}-${cells.join("-")}`}>
            <RowHead>{head}</RowHead>
            {cells.map((cell, index) => (
              <td key={index}>{cell}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </Table>
  );
}

type Worn = Detail["worn"][number];

/** A worn piece's replacement, booked free from the recall (docs/decisions/0192-free-remakes.md). */
function BookFree({ clientId, person, covers }: { clientId: string; person: string; covers: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        icon={ACTION_ICONS.calendarPlus}
        variant="outline"
        size="small"
        aria-label={copy.bookFreeLabel(person)}
        onClick={() => {
          setOpen(true);
        }}
      >
        {copy.bookFree}
      </Button>
      {open && (
        <BookVisit
          clientId={clientId}
          name={person}
          prefill={{ choice: "replacement", covers }}
          onClose={() => {
            setOpen(false);
          }}
        />
      )}
    </>
  );
}

function WornRows({ worn, mayBook }: { worn: readonly Worn[]; mayBook: boolean }) {
  const [client, piece, due] = copy.wornColumns;
  const view = useTableView(worn, [
    { label: client, sort: (each: Worn) => each.person ?? "" },
    { label: piece, sort: (each: Worn) => each.piece_code, width: "short" },
    { label: due, sort: (each: Worn) => each.due_on ?? "", width: "short" },
  ]);
  return (
    <Table controls>
      <thead>
        <tr>
          <SortHeads view={view} />
          <th scope="col" className={columnWidth("fit")}>
            <VisuallyHidden>{copy.bookFree}</VisuallyHidden>
          </th>
        </tr>
      </thead>
      <tbody>
        {view.shown.map((each) => (
          <tr key={each.piece_id}>
            <RowHead>{each.person ?? <NoValue />}</RowHead>
            <td>{each.piece_code}</td>
            <td>{each.due_on === null ? <NoValue /> : plainDate(each.due_on)}</td>
            <td className={ACTIONS}>
              {mayBook && each.person_id !== null && each.person !== null && (
                <BookFree clientId={each.person_id} person={each.person} covers={each.piece_id} />
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </Table>
  );
}

/** A recall closed once it is dealt with; a refusal said beneath its button. */
function CloseRecall({ id, onClosed }: { id: string; onClosed: OnRecall }) {
  const [busy, once] = useOneAtATime();
  const [failure, setFailure] = useState<Failure | null>(null);
  const close = async () => {
    const answer = await qualityApi.closeRecall(id);
    if (answer.ok) onClosed(answer.body, copy.closedSaid);
    else setFailure({ code: answer.code, fields: answer.fields });
  };
  return (
    <>
      <FormActions>
        <Button
          icon={ACTION_ICONS.circleCheck}
          variant="outline"
          size="small"
          busy={busy}
          onClick={() => void once(close)}
        >
          {copy.close}
        </Button>
      </FormActions>
      {failure !== null && <Refusal className={form.error} said={errorText(copy.errors, failure)} />}
    </>
  );
}

/** Where a recall's lot is and who wears it. */
function Whereabouts({ recall, onClosed }: { recall: Detail; onClosed: OnRecall }) {
  const access = useAccess();
  return (
    <>
      <h3 className={form.ruleTitle}>{copy.held}</h3>
      {recall.held.length === 0 ? (
        <EmptyState look="panel" line={copy.noneHeld} />
      ) : (
        <Rows
          columns={copy.heldColumns}
          rows={recall.held.map((each) => [each.place, stock.held(each.quantity, recall)] as const)}
        />
      )}
      <h3 className={form.ruleTitle}>{copy.worn}</h3>
      {recall.worn.length === 0 ? (
        <EmptyState look="panel" line={copy.noneWorn} />
      ) : (
        <WornRows worn={recall.worn} mayBook={recall.closed_at === null && access.mayCall("POST /api/visits")} />
      )}
      {recall.closed_at === null && access.mayCall("POST /api/recalls/{id}/close") && (
        <CloseRecall id={recall.id} onClosed={onClosed} />
      )}
    </>
  );
}

/** The recall opened from its row, under the row's own words at once, so the press is answered while the rest is read. */
export function OpenRecall({ id, recall, onClosed }: { id: string; recall: Recalled; onClosed: OnRecall }) {
  const load = useCallback(() => qualityApi.recall(recall.id), [recall.id]);
  const [loaded, retry, setDetail] = useLoad(load);
  const heading = useFocusOnMount<HTMLHeadingElement>();
  // Its button goes as it closes.
  const focusHeading = useHeadingAfter(heading);
  const title = `${copy.number(recall.number)} · ${copy.lotLabel(recall.name, recall.lot_code)}`;
  return (
    <Panel id={id} headingRef={heading} titleId={RECALL_TITLE} title={title}>
      <Note>{recall.reason}</Note>
      {loaded.state === "loading" && <PanelLoading />}
      {loaded.state === "failed" && <PanelFailed onRetry={retry} requestId={loaded.requestId} />}
      {loaded.state === "loaded" && (
        <Whereabouts
          recall={loaded.value}
          onClosed={(closed, said) => {
            setDetail(closed);
            onClosed(closed, said);
            focusHeading(closed.id);
          }}
        />
      )}
    </Panel>
  );
}

/** Raising a recall on a lot, in the page's drawer; a refusal said in the drawer, the drawer left open. */
export function RaiseRecall({ quality, onRaised }: { quality: Quality; onRaised: OnRecall }) {
  const [lot, setLot] = useState(quality.lots[0]?.id ?? "");
  const [reason, setReason] = useState("");
  const [failure, setFailure] = useState<Failure | null>(null);
  if (quality.lots.length === 0) return null;
  return (
    <div className={form.group}>
      <Field label={copy.lot} className={form.field}>
        {(control) => (
          <Select
            {...control}
            width="choice"
            value={lot}
            onChange={(event) => {
              setLot(event.target.value);
            }}
          >
            {quality.lots.map((each) => (
              <option key={each.id} value={each.id}>
                {copy.lotLabel(each.name, each.lot_code)}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Field label={copy.reason} className={form.field}>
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
      <FormActions>
        <Button
          icon={ACTION_ICONS.check}
          variant="destructive"
          size="small"
          disabled={lot === "" || reason.trim() === ""}
          onClick={() =>
            void qualityApi.raiseRecall({ lot_id: lot, reason: reason.trim() }).then((answer) => {
              if (!answer.ok) {
                setFailure({ code: answer.code, fields: answer.fields });
                return;
              }
              onRaised(answer.body, copy.raisedSaid);
              setReason("");
            })
          }
        >
          {copy.confirmRaise}
        </Button>
      </FormActions>
      {failure !== null && <Refusal className={form.error} said={errorText(copy.errors, failure)} />}
    </div>
  );
}
