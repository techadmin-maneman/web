// One recall (docs/decisions/0187-recalls.md): where its lot's stock is, who wears its pieces, and its close once dealt
// with; and a lot recalled, with why.

import { VERBS } from "@maneman/brand/action-icons";
import type { Success } from "@maneman/web-kit/api";
import { plainDate } from "@maneman/web-kit/plain-date";
import { sumOf } from "@maneman/web-kit/figures";
import { codeWhole, dotted } from "@maneman/web-kit/kept-whole";
import { CancelButton } from "@maneman/ui/CancelButton";
import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { Drawer } from "@maneman/ui/Drawer";
import { ViewRows } from "@maneman/ui/ListRow";
import { Button } from "@maneman/ui/Button";
import { Field, Select, TextInput } from "@maneman/ui/Field";
import { EmptyState } from "@maneman/ui/EmptyState";
import { Note } from "@maneman/ui/Note";
import { ACTIONS, columnWidth, RowHead, Table } from "@maneman/ui/Table";
import { NoValue } from "@maneman/ui/NoValue";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { SortHeads, TableEnd } from "@maneman/ui/TableTools";
import { focusIfLost } from "@maneman/ui/arrival";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { useLoad } from "@maneman/ui/useLoad";
import { useMissing } from "@maneman/ui/useMissing";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { useTableView } from "@maneman/ui/useTableView";
import { useCallback, useEffect, useRef, useState } from "react";
import { errorText, type Failure } from "@maneman/web-kit/refusal";
import { Refusal } from "@maneman/ui/Refusal";
import type { paths } from "../api-schema.ts";
import { typeLook } from "@maneman/ui/type";
import form from "@maneman/ui/forms.module.css";
import { BookVisit } from "../clients/index.ts";
import { quality as copy } from "../content/quality.ts";
import { stock } from "../content/stock.ts";
import { type Access, useAccess } from "../lib/access.ts";
import { AskFoot } from "../lib/AskFirst.tsx";
import { useAsk, whyRefused } from "../lib/ask.ts";
import { useIsPhone } from "../lib/media.ts";
import { ActionBar } from "@maneman/ui/ActionBar";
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
          row={(each) => ({
            key: each.place_id,
            title: each.place,
            end: stock.held(each.quantity, recall),
            endTone: "plain",
          })}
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
        icon={VERBS.book}
        variant="secondary"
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
              <RowHead>{named ? (each.person ?? <NoValue />) : codeWhole(each.piece_code)}</RowHead>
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

/** A recall closed once it is dealt with, asked first. */
function CloseRecall({ id, onClosed }: { id: string; onClosed: OnRecall }) {
  const { asking, ask, close } = useAsk();
  const send = () =>
    whyRefused(copy.errors, qualityApi.closeRecall(id), (answer) => {
      close();
      onClosed(answer.body, copy.closedSaid);
    });
  return (
    <>
      <ActionBar>
        <Button words variant="secondary" onClick={ask}>
          {copy.close}
        </Button>
      </ActionBar>
      {asking && (
        <ConfirmSheet
          act="recall.close"
          title={copy.askClose}
          yes={copy.close}
          body={copy.closeMeans}
          onYes={send}
          onNo={close}
        />
      )}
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
      <h3 className={typeLook("card", form.ruleTitle)}>{copy.held}</h3>
      {recall.held.length === 0 ? (
        <EmptyState look="panel" line={everywhere ? copy.noneHeld : copy.noneHeldHere} />
      ) : (
        <HeldRows recall={recall} />
      )}
      <h3 className={typeLook("card", form.ruleTitle)}>{copy.worn}</h3>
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
    <Drawer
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
    </Drawer>
  );
}

/** The lot to recall and why, the drawer's first step. */
function LotAndReason(props: {
  readonly lots: Quality["lots"];
  readonly lot: string;
  readonly onLot: (lot: string) => void;
  readonly reason: string;
  readonly onReason: (reason: string) => void;
  readonly onNext: () => void;
}) {
  const { lots, lot, reason } = props;
  const missing = useMissing({ lot: lot === "" ? "" : null, reason: reason.trim() === "" ? "" : null });
  return (
    <div className={form.group}>
      <Field label={copy.lot} className={form.field} error={missing.at("lot")}>
        {(control) => (
          <Select
            {...control}
            width="choice"
            value={lot}
            onChange={(event) => {
              props.onLot(event.target.value);
            }}
          >
            {lots.map((each) => (
              <option key={each.id} value={each.id}>
                {copy.lotLabel(each.name, each.lot_code)}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Field label={copy.reason} className={form.field} error={missing.at("reason")}>
        {(control) => (
          <TextInput
            {...control}
            maxLength={200}
            value={reason}
            onChange={(event) => {
              props.onReason(event.target.value);
            }}
          />
        )}
      </Field>
      <ActionBar cancel={<CancelButton />}>
        <Button words variant="secondary" tone="danger" onClick={missing.press(props.onNext)}>
          {copy.confirmRaise}
        </Button>
      </ActionBar>
    </div>
  );
}

/**
 * Raising a recall on a lot, in the page's drawer: the lot and why, then the question, whose Back keeps both. A refusal
 * is said by the question, the drawer left open.
 */
export function RaiseRecall(props: {
  readonly quality: Quality;
  readonly onRaised: OnRecall;
  readonly onClose: () => void;
}) {
  const { lots } = props.quality;
  const [lot, setLot] = useState(lots[0]?.id ?? "");
  const [reason, setReason] = useState("");
  const [asking, setAsking] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [busy, once] = useOneAtATime();
  const here = useRef<HTMLDivElement>(null);
  // The button pressed goes with its step: the drawer takes the keyboard, and its new title is read.
  useEffect(() => {
    focusIfLost(here.current?.closest("dialog") ?? null);
  }, [asking]);
  const picked = asking ? lots.find((each) => each.id === lot) : undefined;
  const raise = async () => {
    setFailure(null);
    const answer = await qualityApi.raiseRecall({ lot_id: lot, reason: reason.trim() });
    if (answer.ok) props.onRaised(answer.body, copy.raisedSaid);
    else setFailure({ code: answer.code, fields: answer.fields });
  };
  const foot = picked !== undefined && (
    <AskFoot
      act={copy.raiseLot(picked.lot_code)}
      destructive
      busy={busy}
      refusal={failure === null ? null : errorText(copy.errors, failure)}
      onAct={() => void once(raise)}
      onBack={() => {
        setFailure(null);
        setAsking(false);
      }}
    />
  );
  return (
    <Drawer
      title={picked === undefined ? copy.raise : copy.askRaise(copy.lotLabel(picked.name, picked.lot_code))}
      busy={busy}
      foot={foot === false ? undefined : foot}
      onClose={props.onClose}
    >
      <div ref={here}>
        {picked === undefined ? (
          <LotAndReason
            lots={lots}
            lot={lot}
            onLot={setLot}
            reason={reason}
            onReason={setReason}
            onNext={() => {
              setAsking(true);
            }}
          />
        ) : (
          <>
            <Note>{copy.raiseMeans}</Note>
            <Note>{reason.trim()}</Note>
          </>
        )}
      </div>
    </Drawer>
  );
}
