// One recall (docs/decisions/0187-recalls.md): where its lot's stock is, who wears its pieces, and its close once dealt
// with; and a lot recalled, with why.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import type { Success } from "@maneman/web-kit/api";
import { plainDate } from "@maneman/web-kit/plain-date";
import { sumOf } from "@maneman/web-kit/figures";
import { dotted } from "@maneman/web-kit/kept-whole";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { ViewRows } from "@maneman/ui/ListRow";
import { Button } from "@maneman/ui/Button";
import { Field, Select, TextInput } from "@maneman/ui/Field";
import { EmptyState } from "@maneman/ui/EmptyState";
import { Note } from "@maneman/ui/Note";
import { ACTIONS, columnWidth, Table } from "@maneman/ui/Table";
import { NoValue } from "@maneman/ui/NoValue";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { SortHeads, TableEnd } from "@maneman/ui/TableTools";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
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
import { type Access, useAccess } from "../lib/access.ts";
import { useIsPhone } from "../lib/media.ts";
import { FormActions } from "@maneman/ui/FormActions";
import { RowHead } from "@maneman/ui/RowHead";
import { qualityApi } from "./quality-api.ts";

export type Quality = Success<paths["/api/recalls"]["get"]>;
export type Recalled = Quality["recalls"][number];
type Detail = Success<paths["/api/recalls/{id}"]["get"]>;

/** Takes a recall as a step left it, and what to say of it. */
type OnRecall = (recall: Detail, said: string) => void;

type Held = Detail["held"][number];

/** A recall's held stock, a place a row. */
function HeldRows({ recall }: { recall: Detail }) {
  const [place, amount] = copy.heldColumns;
  const view = useTableView(recall.held, [
    { label: place, sort: (each: Held) => each.place },
    { label: amount, sort: (each: Held) => each.quantity, width: "short" },
  ]);
  const phone = useIsPhone();
  if (phone) {
    return (
      <>
        <ViewRows
          rows={view.shown}
          label={copy.held}
          row={(each) => ({ key: each.place_id, title: each.place, end: stock.held(each.quantity, recall) })}
        />
        <TableEnd view={view} />
      </>
    );
  }
  return (
    <>
      <Table>
        <thead>
          <tr>
            <SortHeads view={view} />
          </tr>
        </thead>
        <tbody>
          {view.shown.map((each) => (
            <tr key={each.place_id}>
              <RowHead>{each.place}</RowHead>
              <td>{stock.held(each.quantity, recall)}</td>
            </tr>
          ))}
        </tbody>
      </Table>
      <TableEnd view={view} />
    </>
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

/** Booking a worn piece's replacement, for a client the reader may see. */
const bookingOf = ({ person_id, person, piece_id }: Worn) =>
  person_id !== null && person !== null ? (
    <BookFree clientId={person_id} person={person} covers={piece_id} />
  ) : undefined;

/** The pieces worn, headed by who wears each; by the piece itself to a reader who may see none of them. */
function WornRows({ worn, mayBook }: { worn: readonly Worn[]; mayBook: boolean }) {
  const [client, piece, due] = copy.wornColumns;
  const named = worn.some((each) => each.person !== null);
  const code = { label: piece, sort: (each: Worn) => each.piece_code };
  const view = useTableView(worn, [
    ...(named
      ? [
          { label: client, sort: (each: Worn) => each.person ?? "" },
          { ...code, width: "short" as const },
        ]
      : [code]),
    { label: due, sort: (each: Worn) => each.due_on ?? "", width: "short" },
  ]);
  const phone = useIsPhone();
  const books = mayBook && worn.some((each) => bookingOf(each) !== undefined);
  if (phone) {
    return (
      <>
        <ViewRows
          rows={view.shown}
          label={copy.worn}
          row={(each) => ({
            key: each.piece_id,
            title: each.person ?? each.piece_code,
            meta: dotted(
              each.person === null ? null : each.piece_code,
              each.due_on === null ? null : copy.dueOn(plainDate(each.due_on)),
            ),
            ...(mayBook ? { action: bookingOf(each) } : {}),
          })}
        />
        <TableEnd view={view} />
      </>
    );
  }
  return (
    <>
      <Table controls={books}>
        <thead>
          <tr>
            <SortHeads view={view} />
            {books && (
              <th scope="col" className={columnWidth("fit")}>
                <VisuallyHidden>{copy.bookFree}</VisuallyHidden>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {view.shown.map((each) => (
            <tr key={each.piece_id}>
              <RowHead>{named ? (each.person ?? <NoValue />) : each.piece_code}</RowHead>
              {named && <td>{each.piece_code}</td>}
              <td>{each.due_on === null ? <NoValue /> : plainDate(each.due_on)}</td>
              {books && <td className={ACTIONS}>{bookingOf(each)}</td>}
            </tr>
          ))}
        </tbody>
      </Table>
      <TableEnd view={view} />
    </>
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

/** Whether the page is read over every place, or only in the reader's own cities. */
export const seesEveryPlace = (access: Access) => access.reaches({ level: "view", area: "supply_chain" });

/** Where a recall's lot is and who wears it. */
function Whereabouts({ recall, onClosed }: { recall: Detail; onClosed: OnRecall }) {
  const access = useAccess();
  const everywhere = seesEveryPlace(access);
  return (
    <>
      <h3 className={form.ruleTitle}>{copy.held}</h3>
      {recall.held.length === 0 ? (
        <EmptyState look="panel" line={everywhere ? copy.noneHeld : copy.noneHeldHere} />
      ) : (
        <HeldRows recall={recall} />
      )}
      <h3 className={form.ruleTitle}>{copy.worn}</h3>
      {recall.worn.length === 0 ? (
        <EmptyState look="panel" line={everywhere ? copy.noneWorn : copy.noneWornHere} />
      ) : (
        <WornRows worn={recall.worn} mayBook={recall.closed_at === null && access.mayCall("POST /api/visits")} />
      )}
      {recall.closed_at === null && access.mayCall("POST /api/recalls/{id}/close") && (
        <CloseRecall id={recall.id} onClosed={onClosed} />
      )}
    </>
  );
}

/** How far a recall reaches, in a line. */
const reachOf = ({ held, clients, ...item }: Detail): string =>
  copy.reach(
    {
      amount: stock.held(
        sumOf(held, (each) => each.quantity),
        item,
      ),
      places: held.length,
    },
    clients,
  );

/** The recall opened in its drawer, under its row's own words at once, so the press is answered while it is read. */
export function OpenRecall(props: {
  readonly id: string;
  readonly recall: Recalled;
  readonly onClosed: OnRecall;
  readonly onClose: () => void;
}) {
  const { recall } = props;
  const load = useCallback(() => qualityApi.recall(recall.id), [recall.id]);
  const [loaded, retry, setDetail] = useLoad(load);
  const everywhere = seesEveryPlace(useAccess());
  return (
    <FormDrawer
      title={`${copy.number(recall.number)} · ${copy.lotLabel(recall.name, recall.lot_code)}`}
      onClose={props.onClose}
    >
      <div id={props.id}>
        {recall.reason !== null && <Note>{recall.reason}</Note>}
        {loaded.state === "loading" && <PanelLoading />}
        {loaded.state === "failed" && <PanelFailed onRetry={retry} requestId={loaded.requestId} />}
        {loaded.state === "loaded" && (
          <>
            <Note>{everywhere ? reachOf(loaded.value) : copy.inYourCities(reachOf(loaded.value))}</Note>
            <Whereabouts
              recall={loaded.value}
              onClosed={(closed, said) => {
                setDetail(closed);
                props.onClosed(closed, said);
              }}
            />
          </>
        )}
      </div>
    </FormDrawer>
  );
}

/** Raising a recall on a lot, in the page's drawer; a refusal said in the drawer, the drawer left open. */
export function RaiseRecall({ quality, onRaised }: { quality: Quality; onRaised: OnRecall }) {
  const [lot, setLot] = useState(quality.lots[0]?.id ?? "");
  const [reason, setReason] = useState("");
  const [failure, setFailure] = useState<Failure | null>(null);
  const [busy, once] = useOneAtATime();
  if (quality.lots.length === 0) return null;
  const raise = async () => {
    setFailure(null);
    const answer = await qualityApi.raiseRecall({ lot_id: lot, reason: reason.trim() });
    if (answer.ok) onRaised(answer.body, copy.raisedSaid);
    else setFailure({ code: answer.code, fields: answer.fields });
  };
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
          busy={busy}
          onClick={() => void once(raise)}
        >
          {copy.confirmRaise}
        </Button>
      </FormActions>
      {failure !== null && <Refusal className={form.error} said={errorText(copy.errors, failure)} />}
    </div>
  );
}
