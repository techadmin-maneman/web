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
import { useTableView } from "@maneman/ui/useTableView";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { paths } from "../api-schema.ts";
import { typeLook } from "@maneman/ui/type";
import form from "@maneman/ui/forms.module.css";
import { BookVisit, outcomeOf } from "../clients/index.ts";
import { quality as copy } from "../content/quality.ts";
import { stock } from "../content/stock.ts";
import { type Access, useAccess } from "../lib/access.ts";
import { useAsk, whyRefused } from "../lib/ask.ts";
import { heardOfAct } from "../lib/may-be-in.ts";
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

/** A worn piece whose replacement is booked free (docs/decisions/0192-free-remakes.md), and whom for. */
interface Replacing {
  readonly clientId: string;
  readonly person: string;
  readonly covers: string;
}

/** Whom a worn piece's replacement is booked for; null for a client the reader may not see. */
const replacingOf = ({ person_id, person, piece_id }: Worn): Replacing | null =>
  person_id === null || person === null ? null : { clientId: person_id, person, covers: piece_id };

type OnBook = (replacing: Replacing) => void;

function BookFree({ replacing, onBook }: { replacing: Replacing; onBook: OnBook }) {
  return (
    <Button
      icon={VERBS.book}
      variant="secondary"
      size="small"
      aria-label={copy.bookFreeLabel(replacing.person)}
      onClick={() => {
        onBook(replacing);
      }}
    >
      {copy.bookFree}
    </Button>
  );
}

/** Booking a worn piece's replacement, where the reader may. */
function bookingOf(worn: Worn, onBook: OnBook | undefined) {
  const replacing = replacingOf(worn);
  return onBook === undefined || replacing === null ? undefined : <BookFree replacing={replacing} onBook={onBook} />;
}

/** The pieces worn, headed by who wears each; by the piece itself to a reader who may see none of them. */
function WornRows(props: {
  readonly worn: readonly Worn[];
  /** Books a piece's replacement; undefined where the reader may not, or the recall is closed. */
  readonly onBook: OnBook | undefined;
}) {
  const { worn, onBook } = props;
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
  const books = onBook !== undefined && worn.some((each) => replacingOf(each) !== null);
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
            ...(books ? { action: bookingOf(each, onBook) } : {}),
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
              {books && <td className={ACTIONS}>{bookingOf(each, onBook)}</td>}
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
    whyRefused(copy.errors, qualityApi.closeRecall(id).then(heardOfAct), (answer) => {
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
function Whereabouts(props: { readonly recall: Detail; readonly onBook: OnBook; readonly onClosed: OnRecall }) {
  const { recall } = props;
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
        <WornRows
          worn={recall.worn}
          onBook={recall.closed_at === null && access.mayCall("POST /api/visits") ? props.onBook : undefined}
        />
      )}
      {recall.closed_at === null && access.mayCall("POST /api/recalls/{id}/close") && (
        <CloseRecall id={recall.id} onClosed={props.onClosed} />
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

/**
 * The recall opened in its drawer, under its row's own words at once, so the press is answered while it is read. A
 * replacement is booked as a step of it, held here, as its row may sort or go meanwhile.
 */
export function OpenRecall(props: {
  readonly id: string;
  readonly recall: Recalled;
  readonly onClosed: OnRecall;
  /** What came of a replacement booked from it. */
  readonly onBooked: (said: string) => void;
  readonly onClose: () => void;
}) {
  const { recall } = props;
  const load = useCallback(() => qualityApi.recall(recall.id), [recall.id]);
  const [loaded, retry, setDetail, reread] = useLoad(load);
  const [replacing, setReplacing] = useState<Replacing | null>(null);
  const everywhere = seesEveryPlace(useAccess());
  const titleId = useId();
  const isClosedHere = useRef(false);
  // Its button goes as it is closed: the title takes the keyboard.
  useEffect(() => {
    if (isClosedHere.current) focusIfLost(document.getElementById(titleId), { preventScroll: true });
    isClosedHere.current = false;
  }, [loaded, titleId]);
  return (
    <Drawer
      title={`${copy.number(recall.number)} · ${copy.lotLabel(recall.name, recall.lot_code)}`}
      titleId={titleId}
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
              onBook={setReplacing}
              onClosed={(closed, said) => {
                isClosedHere.current = true;
                setDetail(closed);
                props.onClosed(closed, said);
              }}
            />
          </>
        )}
      </div>
      {replacing !== null && (
        <BookVisit
          step
          clientId={replacing.clientId}
          name={replacing.person}
          prefill={{ choice: "replacement", covers: replacing.covers }}
          onClose={(booked) => {
            setReplacing(null);
            if (booked === null) return;
            props.onBooked(outcomeOf(booked));
            void reread();
          }}
        />
      )}
    </Drawer>
  );
}

/** Raising a recall on a lot, in the page's drawer: the lot and why, then asked at its foot, naming the lot. */
export function RaiseRecall(props: {
  readonly quality: Quality;
  readonly onRaised: OnRecall;
  readonly onClose: () => void;
}) {
  const { lots } = props.quality;
  const [lot, setLot] = useState(lots[0]?.id ?? "");
  const [reason, setReason] = useState("");
  const { asking, ask, close } = useAsk();
  const picked = lots.find((each) => each.id === lot);
  const missing = useMissing({ lot: picked === undefined ? "" : null, reason: reason.trim() === "" ? "" : null });
  const raise = () =>
    whyRefused(
      copy.errors,
      qualityApi.raiseRecall({ lot_id: lot, reason: reason.trim() }).then(heardOfAct),
      (answer) => {
        props.onRaised(answer.body, copy.raisedSaid);
      },
    );
  return (
    <Drawer title={copy.raise} onClose={props.onClose}>
      <div className={form.group}>
        <Field label={copy.lot} className={form.field} error={missing.at("lot")}>
          {(control) => (
            <Select
              {...control}
              width="choice"
              value={lot}
              onChange={(event) => {
                setLot(event.target.value);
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
                setReason(event.target.value);
              }}
            />
          )}
        </Field>
        <ActionBar cancel={<CancelButton />}>
          <Button words variant="secondary" tone="danger" onClick={missing.press(ask)}>
            {copy.confirmRaise}
          </Button>
        </ActionBar>
      </div>
      {asking && picked !== undefined && (
        <ConfirmSheet
          act="recall.raise"
          title={copy.askRaise(copy.lotLabel(picked.name, picked.lot_code))}
          yes={copy.raiseLot(picked.lot_code)}
          body={copy.raiseMeans}
          tone="danger"
          onYes={raise}
          onNo={close}
        />
      )}
    </Drawer>
  );
}
