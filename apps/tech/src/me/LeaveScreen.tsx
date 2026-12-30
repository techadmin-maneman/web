// Leave, from Me (src/routes/tech/leave.ts; docs/prompts/tech-redesign.md, "Me"), in the new look: a new ask, from one
// day to another, of a kind, with a line why, and each ask not yet past with where it stands. Each kind shows what is
// left of it this year, from Frappe HR, where Frappe knows the technician. Ops decide each ask on Tasks; an approved
// one keeps those days clear of visits. Asking needs signal, and says so without it.

import { Button } from "@maneman/ui/Button";
import type { DayRange } from "@maneman/ui/calendar-days";
import { DateRangeField } from "@maneman/ui/DateRange";
import { ErrorRef } from "@maneman/ui/ErrorRef";
import { Card } from "@maneman/ui/Card";
import { ChoiceGroup, Field, Radio, TextInput } from "@maneman/ui/Field";
import { say } from "@maneman/ui/say";
import { SectionHead } from "@maneman/ui/SectionHead";
import { useLoad } from "@maneman/ui/useLoad";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { todayInIndia } from "@maneman/web-kit/dates";
import { sayNow } from "../lang/index.ts";
import { dayDate } from "../lib/when.ts";
import { daysFromTo } from "../lib/written.ts";
import { apiNow } from "@maneman/web-kit/clock";
import { plainDate } from "@maneman/web-kit/plain-date";
import { useState } from "react";
import { api, type LeaveKind, type LeaveRequests } from "../api.ts";
import { CardFrame } from "../frame/CardFrame.tsx";
import { Failed, Loading } from "../frame/States.tsx";
import { leave as copy, reference } from "../content.ts";
import { useSession } from "../session.ts";
import { typeLook } from "@maneman/ui/type";
import frame from "../frame/frame.module.css";
import styles from "./leave.module.css";
import me from "./me.module.css";

/** Why an ask did not go through; `requestId` is the API's, to quote to ops. */
interface Problem {
  readonly words: string;
  readonly requestId: string | null;
}

const KINDS: readonly LeaveKind[] = ["casual", "sick", "privilege", "unpaid"];

/** What a kind's row says under its name: the days left of it; nothing for unpaid leave, or where Frappe gave none. */
function leftOf(kind: LeaveKind, balances: LeaveRequests["balances"]): string | undefined {
  if (kind === "unpaid" || balances === null) return undefined;
  return copy.left(balances[kind]);
}

/** The kinds, one a row as the app's other choices of a few, each with what is left of it. */
function Kinds(props: {
  readonly kind: LeaveKind;
  readonly balances: LeaveRequests["balances"];
  readonly onKind: (kind: LeaveKind) => void;
}) {
  return (
    <ChoiceGroup legend={copy.kind} ruled>
      {KINDS.map((each) => (
        <Radio
          key={each}
          name="leave-kind"
          label={copy.kinds[each]}
          detail={leftOf(each, props.balances)}
          checked={props.kind === each}
          onChange={() => {
            props.onKind(each);
          }}
        />
      ))}
    </ChoiceGroup>
  );
}

type Requests = LeaveRequests["requests"];

/** How long the API takes an ask since approved as the same one pressed again (src/domain/dispatch/leave-requests.ts). */
const SAME_ASK_MS = 10 * 60_000;

/**
 * Whether an ask that had no answer is on the list all the same: one with its days, kind and reason, still with ops, made
 * since the press, or approved and made just before it, which the API would answer the same ask with.
 */
function arrived(asked: Omit<Requests[number], "id" | "state" | "requested_at">, pressed: number, list: Requests) {
  return list.some(
    (each) =>
      (each.state === "asked" ||
        Date.parse(each.requested_at) >= pressed - (each.state === "approved" ? SAME_ASK_MS : 0)) &&
      each.from === asked.from &&
      each.to === asked.to &&
      each.leave_type === asked.leave_type &&
      each.note === asked.note,
  );
}

function Ask(props: { readonly asks: LeaveRequests | null; readonly onAsked: (asks: LeaveRequests) => void }) {
  const { asks, onAsked } = props;
  const { noNetwork } = useSession();
  const today = todayInIndia(apiNow());
  const [range, setRange] = useState<DayRange>({ from: today, to: today });
  const [kind, setKind] = useState<LeaveKind>("casual");
  const [note, setNote] = useState("");
  const [busy, once] = useOneAtATime();
  const [problem, setProblem] = useState<Problem | null>(null);
  const ask = () =>
    once(async () => {
      setProblem(null);
      const why = note.trim();
      const asked = { ...range, leave_type: kind };
      const pressed = apiNow();
      const answer = await api.askLeave(why === "" ? asked : { ...asked, note: why });
      const sent = () => {
        setProblem(null);
        setNote("");
        say({ words: copy.sent });
      };
      if (answer.ok) {
        sent();
        onAsked(answer.body);
        return;
      }
      setProblem({ words: answer.status === 400 ? copy.badDates : copy.notDone, requestId: answer.requestId });
      if (answer.status !== 0 && answer.status < 500) return;
      // Nothing said what became of the ask, so it may have arrived: the list says.
      const list = await api.leave();
      if (!list.ok) return;
      onAsked(list.body);
      if (arrived({ ...asked, note: why === "" ? null : why }, pressed, list.body.requests)) sent();
    });
  return (
    <div className={styles.form}>
      <DateRangeField
        sheet
        whole
        label={copy.dates}
        min={today}
        range={range}
        cleared={{ from: today, to: today }}
        shown={(day) => sayNow(dayDate(day))}
        say={sayNow}
        onRange={setRange}
      />
      <Kinds kind={kind} balances={asks?.balances ?? null} onKind={setKind} />
      <Field label={copy.note}>
        {(control) => (
          <TextInput
            {...control}
            maxLength={300}
            value={note}
            onChange={(event) => {
              setNote(event.currentTarget.value);
            }}
          />
        )}
      </Field>
      {problem !== null && (
        <div role="alert">
          <p className={typeLook("secondary", styles.problem)}>{problem.words}</p>
          {problem.requestId !== null && <ErrorRef requestId={problem.requestId} words={reference} />}
        </div>
      )}
      <Button variant="primary" size="action" busy={busy} disabled={noNetwork} onClick={() => void ask()}>
        {copy.ask}
      </Button>
    </div>
  );
}

/** An ask's days: "6 Nov" for one, "20 to 22 Nov" for more, both months where they differ. */
function daysOf(from: string, to: string): string {
  return sayNow(from === to ? plainDate(from) : daysFromTo(from, to));
}

const TONES: Readonly<Record<LeaveRequests["requests"][number]["state"], string | undefined>> = {
  asked: styles.asked,
  approved: styles.approved,
  declined: styles.declined,
};

export function LeaveScreen() {
  const [loaded, retry, setAfter] = useLoad(api.leave);
  const [retried, setRetried] = useState(false);
  const asks = loaded.state === "loaded" ? loaded.value : null;
  // The form waits for the list, which brings the days left of each kind, and is drawn once: nothing under a thumb
  // moves, and no kind is sent before it is shown. A list that fails still leaves the form to ask with, and a retry
  // of it keeps the form, and what was typed, where it is.
  if (asks === null && loaded.state === "loading" && !retried) {
    return (
      <CardFrame title={copy.title} back="/me" ground="page">
        <div className={frame.cards}>
          <Card>
            <Loading />
          </Card>
        </div>
      </CardFrame>
    );
  }
  return (
    <CardFrame title={copy.title} back="/me" ground="page">
      <div className={frame.cards}>
        <Card>
          <SectionHead stands="plain" title={copy.askTitle} />
          <Ask asks={asks} onAsked={setAfter} />
        </Card>
        <Card>
          <SectionHead stands="plain" title={copy.askedTitle} />
          {asks === null && loaded.state === "loading" && <Loading shape="rows" />}
          {asks === null && loaded.state === "failed" && (
            <Failed
              message={copy.failed}
              retry={copy.retry}
              onRetry={() => {
                setRetried(true);
                retry();
              }}
              requestId={loaded.requestId}
            />
          )}
          {asks !== null &&
            (asks.requests.length === 0 ? (
              <p className={typeLook("secondary", me.quiet)}>{copy.none}</p>
            ) : (
              <ul className={styles.list}>
                {asks.requests.map((each) => (
                  <li key={each.id} className={typeLook("secondary", styles.row)}>
                    <span>{daysOf(each.from, each.to)}</span>
                    <span className={TONES[each.state]}>{copy.states[each.state]}</span>
                  </li>
                ))}
              </ul>
            ))}
        </Card>
      </div>
    </CardFrame>
  );
}
