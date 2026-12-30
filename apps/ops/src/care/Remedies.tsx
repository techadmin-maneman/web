// Remedies (docs/decisions/0143-remedies.md): free service visits Care give a client from their chat, with why, and
// the panel on the Messages page where a Customer Care manager approves or declines those above the limit.

import { firstShown, WAITING_FOR } from "../content/common.ts";
import { VERBS } from "@maneman/brand/action-icons";
import { Note } from "@maneman/ui/Note";
import { say } from "@maneman/ui/say";
import { SAID } from "@maneman/ui/words";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { NoValue } from "@maneman/ui/NoValue";
import {
  ACTIONS,
  CellDetail,
  columnWidth,
  FIGURE,
  givesWay,
  RowActions,
  RowHead,
  Table,
  TableScroll,
} from "@maneman/ui/Table";
import { Narrowing, SortHeads, TableEnd } from "@maneman/ui/TableTools";
import { ANY_DAY, useTableView, type Column, type TableView } from "@maneman/ui/useTableView";
import type { Success } from "@maneman/web-kit/api";
import type { paths } from "../api-schema.ts";
import { Badge } from "@maneman/ui/Badge";
import { classes } from "@maneman/ui/classes";
import { REASON_MAX_CHARS } from "@rules/policy/decision-reasons.ts";
import { Button, RowButton } from "@maneman/ui/Button";
import { CancelButton } from "@maneman/ui/CancelButton";
import { DrawerButton } from "@maneman/ui/DrawerButton";
import { ActionBar } from "@maneman/ui/ActionBar";
import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { Refused } from "@maneman/ui/Refusal";
import { useMissing } from "@maneman/ui/useMissing";
import form from "@maneman/ui/forms.module.css";
import { Field, Select, TextArea } from "@maneman/ui/Field";
import { indiaDate } from "@maneman/web-kit/dates";
import { useState } from "react";
import { care } from "../content/care.ts";
import { AskRemedy } from "../lib/AskRemedy.tsx";
import { whyRefused, useAsk, useUnsure } from "../lib/ask.ts";
import { foundBy } from "../lib/found-by.ts";
import { calledOf } from "../lib/called.ts";
import { useAccess } from "../lib/access.ts";
import { useDaysAsked } from "../lib/days-asked.ts";
import { PanelLoading, PanelFailed } from "@maneman/ui/States";
import { plainDay } from "@maneman/web-kit/plain-date";
import { careApi, type RemedyReason } from "./care-api.ts";
import styles from "./care.module.css";
import { STATE_TONES } from "../lib/state-tones.ts";

const copy = care.remedy;

const REASONS: readonly RemedyReason[] = ["fit_problem", "technician_late", "visit_missed", "product_fault", "other"];
const VISITS = [1, 2, 3, 4, 5, 6] as const;

const isReason = (value: string): value is RemedyReason => REASONS.some((reason) => reason === value);

function Choices(props: {
  visits: number;
  reason: RemedyReason;
  onVisits: (visits: number) => void;
  onReason: (reason: RemedyReason) => void;
  disabled: boolean;
}) {
  return (
    <>
      <Field label={copy.visits} className={form.field}>
        {(control) => (
          <Select
            {...control}
            width="choice"
            disabled={props.disabled}
            value={String(props.visits)}
            onChange={(event) => {
              props.onVisits(Number(event.target.value));
            }}
          >
            {VISITS.map((each) => (
              <option key={each} value={each}>
                {each}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Field label={copy.reason} className={form.field}>
        {(control) => (
          <Select
            {...control}
            width="choice"
            disabled={props.disabled}
            value={props.reason}
            onChange={(event) => {
              if (isReason(event.target.value)) props.onReason(event.target.value);
            }}
          >
            {REASONS.map((each) => (
              <option key={each} value={each}>
                {copy.reasons[each]}
              </option>
            ))}
          </Select>
        )}
      </Field>
    </>
  );
}

/** How many, why and a note for the team, in the drawer: given at once within the limit, else sent to a manager. */
function RemedyFields(props: { personId: string; onGiven: (said: string) => void; onCancel: () => void }) {
  const [visits, setVisits] = useState(1);
  const [reason, setReason] = useState<RemedyReason>("fit_problem");
  const [note, setNote] = useState("");
  const { asking, ask, close } = useAsk();
  const { unsure, lost, heard } = useUnsure(asking);
  const missing = useMissing({ note: note.trim() === "" ? WAITING_FOR.note : null });
  const give = () =>
    whyRefused(
      copy.errors,
      heard(careApi.giveRemedy(props.personId, { visits, reason, note: note.trim() })),
      ({ body }) => {
        props.onGiven(body.state === "given" ? copy.given(visits) : copy.awaiting);
      },
    );
  return (
    <form onSubmit={missing.press(ask)}>
      <div className={form.fields}>
        <Choices visits={visits} reason={reason} onVisits={setVisits} onReason={setReason} disabled={unsure} />
        <Field label={copy.note} className={form.field} error={missing.at("note")}>
          {(control) => (
            <TextArea
              {...control}
              disabled={unsure}
              maxLength={REASON_MAX_CHARS}
              value={note}
              onChange={(event) => {
                setNote(event.target.value);
              }}
            />
          )}
        </Field>
      </div>
      <Refused errors={copy.errors} failed={lost} />
      <ActionBar cancel={<CancelButton onClick={props.onCancel} />}>
        <Button type="submit" variant="primary">
          {copy.give}
        </Button>
      </ActionBar>
      {asking && <ConfirmSheet act="free-visits.give" yes={copy.gives(visits)} onYes={give} onNo={close} />}
    </form>
  );
}

/** Free visits given from the chat, in a drawer beside it. */
export function RemedyForm({ personId }: { readonly personId: string }) {
  return (
    <div className={styles.action}>
      <DrawerButton size="small" icon={VERBS.remedy} label={copy.open}>
        {(close) => (
          <RemedyFields
            personId={personId}
            onGiven={(words) => {
              say({ words });
              close();
            }}
            onCancel={close}
          />
        )}
      </DrawerButton>
    </div>
  );
}

type Remedy = Success<paths["/api/remedies"]["get"]>["remedies"][number];

const [client, visits, why, given, status, note] = copy.columns;

/** Whom a remedy is for: their name, or their number where they have given none. */
const whom = ({ person }: Remedy): string => calledOf(person.name, person.mobile ?? null);

/** As the table narrows, the note beneath the client, whose column has the room for it; then how many visits beneath why,
 * and the day beneath where it stands. */
const NOTE = "early";
const VISITS_AND_DAY = "first";

/** Each column sorts; why and where it stands narrow the list. */
const COLUMNS: readonly Column<Remedy>[] = [
  { label: client, sort: whom },
  { label: visits, sort: (remedy) => remedy.visits, figure: true, width: "count", givesWay: VISITS_AND_DAY },
  {
    label: why,
    sort: (remedy) => copy.reasons[remedy.reason],
    choice: (remedy) => copy.reasons[remedy.reason],
    width: "state",
  },
  {
    label: given,
    sort: (remedy) => remedy.given_at,
    day: (remedy) => indiaDate(remedy.given_at),
    width: "short",
    givesWay: VISITS_AND_DAY,
  },
  {
    label: status,
    sort: (remedy) => copy.states[remedy.state],
    choice: (remedy) => copy.states[remedy.state],
    width: "state",
  },
  { label: note, sort: (remedy) => remedy.note ?? "", givesWay: NOTE },
];

function DecideButtons({ remedy, onDecided }: { remedy: Remedy; onDecided: () => void }) {
  const [approve, setApprove] = useState<boolean | null>(null);
  const press = (choice: boolean | null) => () => {
    setApprove(choice);
  };
  return (
    <RowActions>
      <RowButton icon={VERBS.approve} aria-label={copy.approveLabel(whom(remedy))} onClick={press(true)}>
        {copy.approve}
      </RowButton>
      <RowButton icon={VERBS.decline} aria-label={copy.declineLabel(whom(remedy))} onClick={press(false)}>
        {copy.decline}
      </RowButton>
      {approve !== null && (
        <AskRemedy
          {...{ id: remedy.id, visits: remedy.visits, approve, errors: copy.errors }}
          onDone={() => {
            setApprove(null);
            say({ words: approve ? copy.given(remedy.visits) : SAID.saved });
            onDecided();
          }}
          onNo={press(null)}
        />
      )}
    </RowActions>
  );
}

function RemediesTable({ view, onDecided }: { view: TableView<Remedy>; onDecided: (() => void) | null }) {
  return (
    <TableScroll labelledBy="remedies">
      <Table>
        <thead>
          <tr>
            <SortHeads view={view} />
            <th scope="col" className={columnWidth("fit")}>
              <VisuallyHidden>{copy.decide}</VisuallyHidden>
            </th>
          </tr>
        </thead>
        <tbody>
          {view.shown.map((remedy) => (
            <tr key={remedy.id}>
              <RowHead>
                <span className={styles.remedyFor}>{whom(remedy)}</span>
                <CellDetail once={NOTE} name={note}>
                  {remedy.note === null ? <NoValue /> : <span className={styles.freeWords}>{remedy.note}</span>}
                </CellDetail>
              </RowHead>
              <td className={classes(FIGURE, givesWay(VISITS_AND_DAY))}>{remedy.visits}</td>
              <td>
                {copy.reasons[remedy.reason]}
                <CellDetail once={VISITS_AND_DAY} name={visits}>
                  {remedy.visits}
                </CellDetail>
              </td>
              <td className={givesWay(VISITS_AND_DAY)}>{plainDay(indiaDate(remedy.given_at))}</td>
              <td>
                <Badge tone={STATE_TONES.remedy[remedy.state]}>{copy.states[remedy.state]}</Badge>
                <CellDetail once={VISITS_AND_DAY}>{plainDay(indiaDate(remedy.given_at))}</CellDetail>
              </td>
              <td className={givesWay(NOTE)}>{remedy.note ?? <NoValue />}</td>
              <td className={ACTIONS}>
                {onDecided !== null && remedy.state === "awaiting" && <DecideButtons {...{ remedy, onDecided }} />}
              </td>
            </tr>
          ))}
        </tbody>
      </Table>
    </TableScroll>
  );
}

/** Those awaiting a manager first, then the last 30 days' given and declined, or the ones of the days chosen. */
export function RemediesPanel() {
  const [period, setPeriod] = useState(ANY_DAY);
  const [loaded, retry] = useDaysAsked(period, careApi.remedies);
  const mayDecide = useAccess().mayCall("POST /api/remedies/{id}/approve");
  const read = loaded.state === "loaded" ? loaded.value : null;
  const view = useTableView(read?.remedies ?? [], COLUMNS, {
    search: (remedy) => foundBy(whom(remedy), remedy.person.mobile ?? null),
    period: { chosen: period, choose: setPeriod },
  });
  return (
    <>
      <Narrowing view={view} label={copy.narrow} search={copy.find} />
      {loaded.state === "loading" && <PanelLoading />}
      {loaded.state === "failed" && <PanelFailed onRetry={retry} requestId={loaded.requestId} />}
      {read !== null && (view.asked || view.total > 0) && (
        <RemediesTable view={view} onDecided={mayDecide ? retry : null} />
      )}
      {read !== null && <TableEnd view={view} empty={copy.none} />}
      {read?.more === true && <Note>{firstShown(read.remedies.length)}</Note>}
    </>
  );
}
