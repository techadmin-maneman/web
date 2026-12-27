// Remedies (docs/decisions/0143-remedies.md): free service visits Care give a client from their chat, with why, and
// the panel on the Messages page where a Customer Care manager approves or declines those above the limit.

import { firstShown, WAITING_FOR } from "../content/common.ts";
import { describedBy, Missing } from "@maneman/ui/Missing";
import { VERBS } from "@maneman/brand/action-icons";
import { Note } from "@maneman/ui/Note";
import { Toast } from "@maneman/ui/Toast";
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
import { Badge, type BadgeTone } from "@maneman/ui/Badge";
import { classes } from "@maneman/ui/classes";
import { REASON_MAX_CHARS } from "@rules/policy/decision-reasons.ts";
import { Button, RowButton } from "@maneman/ui/Button";
import { CancelButton } from "@maneman/ui/CancelButton";
import { DrawerButton } from "@maneman/ui/DrawerButton";
import { FormActions } from "@maneman/ui/FormActions";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { usePressed } from "@maneman/ui/usePressed";
import form from "@maneman/ui/forms.module.css";
import { Field, Select, TextArea } from "@maneman/ui/Field";
import { indiaDate } from "@maneman/web-kit/dates";
import { boxError, errorText, type Failure } from "@maneman/web-kit/refusal";
import { useEffect, useRef, useState } from "react";
import { care } from "../content/care.ts";
import { foundBy } from "../lib/found-by.ts";
import { calledOf } from "../lib/called.ts";
import { useAccess } from "../lib/access.ts";
import { useDaysAsked } from "../lib/days-asked.ts";
import { useSaid } from "../lib/said.ts";
import { Refusal, Refused } from "@maneman/ui/Refusal";
import { PanelLoading, PanelFailed } from "@maneman/ui/States";
import { plainDay } from "@maneman/web-kit/plain-date";
import { api } from "../api.ts";
import { careApi, type RemedyReason } from "./care-api.ts";
import styles from "./care.module.css";

const copy = care.remedy;

const REASONS: readonly RemedyReason[] = ["fit_problem", "technician_late", "visit_missed", "product_fault", "other"];
const VISITS = [1, 2, 3, 4, 5, 6] as const;

const isReason = (value: string): value is RemedyReason => REASONS.some((reason) => reason === value);

function Choices(props: {
  visits: number;
  reason: RemedyReason;
  onVisits: (visits: number) => void;
  onReason: (reason: RemedyReason) => void;
  failure: Failure | null;
}) {
  return (
    <>
      <Field label={copy.visits} className={form.field} error={boxError(copy.errors, props.failure, "visits")}>
        {(control) => (
          <Select
            {...control}
            width="choice"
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
      <Field label={copy.reason} className={form.field} error={boxError(copy.errors, props.failure, "reason")}>
        {(control) => (
          <Select
            {...control}
            width="choice"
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
  const [failure, setFailure] = useState<Failure | null>(null);
  const [busy, once] = useOneAtATime();
  const give = () =>
    once(async () => {
      setFailure(null);
      const answer = await careApi.giveRemedy(props.personId, { visits, reason, note: note.trim() });
      if (!answer.ok) {
        setFailure({ code: answer.code, fields: answer.fields });
        return;
      }
      props.onGiven(answer.body.state === "given" ? copy.given(visits) : copy.awaiting);
    });
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void give();
      }}
    >
      <div className={form.fields}>
        <Choices visits={visits} reason={reason} onVisits={setVisits} onReason={setReason} failure={failure} />
        <Field label={copy.note} className={form.field} error={boxError(copy.errors, failure, "note")}>
          {(control) => (
            <TextArea
              {...control}
              rows={3}
              maxLength={REASON_MAX_CHARS}
              value={note}
              onChange={(event) => {
                setNote(event.target.value);
              }}
            />
          )}
        </Field>
      </div>
      <FormActions>
        <CancelButton disabled={busy} onClick={props.onCancel} />
        <Button
          type="submit"
          variant="primary"
          busy={busy}
          disabled={note.trim() === ""}
          aria-describedby={describedBy("remedy-waits", note.trim() === "")}
        >
          {copy.give}
        </Button>
      </FormActions>
      <Missing id="remedy-waits" what={note.trim() === "" ? WAITING_FOR.note : null} />
      <Refused failed={failure} errors={copy.errors} boxes={["visits", "reason", "note"]} />
    </form>
  );
}

/** Free visits given from the chat, in a drawer beside it, and what came of the last. */
export function RemedyForm({ personId }: { readonly personId: string }) {
  const [said, say] = useSaid();
  return (
    <div className={styles.action}>
      {said !== null && <Toast key={said.nth}>{said.words}</Toast>}
      <DrawerButton size="small" icon={VERBS.remedy} label={copy.open}>
        {(close) => (
          <RemedyFields
            personId={personId}
            onGiven={(words) => {
              say(words);
              close();
            }}
            onCancel={close}
          />
        )}
      </DrawerButton>
    </div>
  );
}

/** Given is done; awaiting a manager is to act on; declined is quiet. */
const STATE_TONES = { given: "done", awaiting: "attention", declined: "neutral" } as const satisfies Readonly<
  Record<string, BadgeTone>
>;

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

type Decide = (remedy: Remedy, approve: boolean) => Promise<void>;

/** Why any could not be decided, brought into view, as the row pressed may be far down the list. */
function NotDecided({ said }: { said: readonly string[] }) {
  const line = useRef<HTMLDivElement>(null);
  useEffect(() => {
    line.current?.scrollIntoView({ block: "nearest" });
  }, [said]);
  return (
    <div ref={line} className={styles.refused}>
      {said.map((why) => (
        <Refusal key={why} said={why} />
      ))}
    </div>
  );
}

/** Approve or decline, one press at a time. */
function DecideButtons({ remedy, decide }: { remedy: Remedy; decide: Decide }) {
  const [busy, once] = useOneAtATime();
  const pressed = usePressed(busy);
  return (
    <RowActions>
      <RowButton
        icon={VERBS.approve}
        aria-label={copy.approveLabel(whom(remedy))}
        {...pressed("approve", () => once(() => decide(remedy, true)))}
      >
        {copy.approve}
      </RowButton>
      <RowButton
        icon={VERBS.decline}
        aria-label={copy.declineLabel(whom(remedy))}
        {...pressed("decline", () => once(() => decide(remedy, false)))}
      >
        {copy.decline}
      </RowButton>
    </RowActions>
  );
}

function RemediesTable({ view, decide }: { view: TableView<Remedy>; decide: Decide | null }) {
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
                <Badge tone={STATE_TONES[remedy.state]}>{copy.states[remedy.state]}</Badge>
                <CellDetail once={VISITS_AND_DAY}>{plainDay(indiaDate(remedy.given_at))}</CellDetail>
              </td>
              <td className={givesWay(NOTE)}>{remedy.note ?? <NoValue />}</td>
              <td className={ACTIONS}>
                {decide !== null && remedy.state === "awaiting" && <DecideButtons remedy={remedy} decide={decide} />}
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
  // Held here, as the table is taken down while the list is read again.
  const [refused, setRefused] = useState<readonly string[]>([]);
  /** How many are being decided: of two at once, one refused does not take the other's reason away. */
  const deciding = useRef(0);
  const mayDecide = useAccess().mayCall("POST /api/remedies/{id}/approve");
  const read = loaded.state === "loaded" ? loaded.value : null;
  const view = useTableView(read?.remedies ?? [], COLUMNS, {
    search: (remedy) => foundBy(whom(remedy), remedy.person.mobile ?? null),
    period: { chosen: period, choose: setPeriod },
  });
  const decide: Decide = async (remedy, approve) => {
    if (deciding.current === 0) setRefused([]);
    deciding.current += 1;
    const answer = await api.decideRemedy(remedy.id, approve);
    deciding.current -= 1;
    if (!answer.ok) {
      const why = copy.refused(whom(remedy), errorText(copy.errors, answer));
      setRefused((others) => [...others.filter((each) => each !== why), why]);
    }
    if (answer.ok || answer.code === "not_found") retry();
  };
  return (
    <>
      <Narrowing view={view} label={copy.narrow} search={copy.find} />
      {refused.length > 0 && <NotDecided said={refused} />}
      {loaded.state === "loading" && <PanelLoading />}
      {loaded.state === "failed" && <PanelFailed onRetry={retry} requestId={loaded.requestId} />}
      {read !== null && (view.asked || view.total > 0) && (
        <RemediesTable view={view} decide={mayDecide ? decide : null} />
      )}
      {read !== null && <TableEnd view={view} empty={copy.none} />}
      {read?.more === true && <Note>{firstShown(read.remedies.length)}</Note>}
    </>
  );
}
