// Referrals: the grants the fraud rules held, released here in one press, or refused for good, with a
// reason (docs/decisions/0048-referrals.md, src/policy/decision-reasons.ts), over every referrer's figures. The
// partners who refer on their own code are Settings' (./Partners.tsx). Releasing a grant gives its credits.

import { VERBS } from "@maneman/brand/action-icons";
import { useHeaderSub } from "../frame/PageHead.tsx";
import { EmptyState } from "@maneman/ui/EmptyState";
import { Panel } from "@maneman/ui/Panel";
import { textLinkLook } from "@maneman/ui/TextLink";
import { CancelButton } from "@maneman/ui/CancelButton";
import { REASON_MAX_CHARS } from "@rules/policy/decision-reasons.ts";
import { errorText } from "@maneman/web-kit/refusal";
import { Button } from "@maneman/ui/Button";
import { useMissing } from "@maneman/ui/useMissing";
import { Field, TextArea } from "@maneman/ui/Field";
import { FIGURE, Table } from "@maneman/ui/Table";
import { useLoad, valueOfLoad } from "@maneman/ui/useLoad";
import { useRef, useState } from "react";
import { type Held, type Referrer } from "../api.ts";
import { DecisionQueue } from "@maneman/ui/DecisionQueue";
import { OpsLink } from "../frame/Shell.tsx";
import { referrals } from "../content.ts";
import { useAccess } from "../lib/access.ts";
import { daysUntil } from "../lib/due.ts";
import { useLog } from "../lib/older-pages.ts";
import { clientPath } from "../route.ts";
import { PanelFailed } from "@maneman/ui/States";
import { PanelWaits } from "../lib/PanelWaits.tsx";
import { Narrowing, SortHeads, TableEnd, TableTotal } from "@maneman/ui/TableTools";
import { useTableView, type Column } from "@maneman/ui/useTableView";
import { typeLook } from "@maneman/ui/type";
import form from "@maneman/ui/forms.module.css";
import styles from "./referrals.module.css";
import { RefusedPress } from "@maneman/ui/Refusal";
import { say } from "@maneman/ui/say";
import { SAID } from "@maneman/ui/words";
import { WAITING_FOR } from "../content/common.ts";
import { referralsApi } from "./referrals-api.ts";
import { apiNow } from "@maneman/web-kit/clock";
import { quantity, sumOf } from "@maneman/web-kit/figures";

type Choice = "approve" | "reject";

/** Where a row is in its decision: waiting, asked why it is refused, sending, or refused by the API. */
type Decision =
  | { readonly step: "open" }
  | { readonly step: "asking" }
  | { readonly step: "sending"; readonly choice: Choice }
  | { readonly step: "failed"; readonly code: string; readonly choice: Choice };

const HOUR = 3_600_000;

/** "3 days held", and "5 hours held" under a day, as the design writes how long a grant has waited. */
function heldFor(since: string, now: Date): string {
  const hours = Math.max(0, Math.floor((now.getTime() - Date.parse(since)) / HOUR));
  return hours < 24 ? referrals.queue.held(hours, "hour") : referrals.queue.held(Math.floor(hours / 24), "day");
}

interface HeldGrantProps {
  readonly grant: Held;
  readonly now: Date;
  /** Whether the person's access lets them approve or reject it. */
  readonly mayDecide: boolean;
  readonly onDecided: () => void;
}

/** Who referred whom, each a way to their record, and how long the reward has been held. */
function GrantHead({ grant, now }: { grant: Held; now: Date }) {
  const copy = referrals.queue;
  const overdue = daysUntil(grant.due, now) < 0;
  return (
    <div className={styles.grantHead}>
      <span className={styles.pair}>
        <OpsLink className={textLinkLook({ inline: true })} to={clientPath(grant.referrer.person_id, "visits")}>
          {grant.referrer.name}
        </OpsLink>{" "}
        {copy.arrow}{" "}
        <OpsLink className={textLinkLook({ inline: true })} to={clientPath(grant.referred.person_id, "referrals")}>
          {grant.referred.name}
        </OpsLink>
      </span>
      <span className={overdue ? typeLook("body", styles.late) : typeLook("body", styles.when)}>
        {heldFor(grant.held_since, now)}
      </span>
    </div>
  );
}

/** Why it is refused, asked for where Refuse stood; Cancel hands the keyboard back to it. */
function RefuseReason(props: {
  readonly reason: string;
  readonly onReason: (reason: string) => void;
  readonly sending: boolean;
  readonly onKeep: () => void;
  readonly onCancel: () => void;
}) {
  const copy = referrals.queue;
  const missing = useMissing({ reason: props.reason.trim() === "" ? WAITING_FOR.reason : null });
  return (
    <div className={styles.reason}>
      <Field label={copy.reason.label} hint={copy.reason.final} error={missing.at("reason")}>
        {(control) => (
          <TextArea
            {...control}
            className={styles.reasonField}
            maxLength={REASON_MAX_CHARS}
            // The field stands where the button that asked for it stood, so the keyboard goes to it.
            autoFocus
            value={props.reason}
            onChange={(event) => {
              props.onReason(event.target.value);
            }}
          />
        )}
      </Field>
      <div className={styles.actions}>
        <CancelButton disabled={props.sending} onClick={props.onCancel} />
        <Button
          variant="destructive"
          busy={props.sending}
          busyLabel={copy.deciding}
          onClick={missing.press(props.onKeep)}
        >
          {copy.reason.confirm}
        </Button>
      </div>
    </div>
  );
}

function HeldGrant({ grant, now, mayDecide, onDecided }: HeldGrantProps) {
  const [decision, setDecision] = useState<Decision>({ step: "open" });
  const [reason, setReason] = useState("");
  const refuseButton = useRef<HTMLButtonElement>(null);
  const copy = referrals.queue;

  const decide = async (choice: Choice) => {
    setDecision({ step: "sending", choice });
    const answer = await referralsApi.decideReferral(grant.id, choice, choice === "reject" ? reason.trim() : null);
    if (answer.ok) onDecided();
    else setDecision({ step: "failed", code: answer.code, choice });
  };

  // Released at once; refused only once ops have said why.
  const asking = decision.step === "asking" || (decision.step === "sending" && decision.choice === "reject");
  const sending = decision.step === "sending";
  return (
    <>
      <GrantHead grant={grant} now={now} />
      <ul className={styles.signals}>
        {grant.signals.map((signal) => (
          <li key={signal} className={typeLook("body", styles.signal)}>
            {copy.signals[signal]}
          </li>
        ))}
      </ul>
      {asking && (
        <RefuseReason
          reason={reason}
          onReason={setReason}
          sending={sending}
          onKeep={() => void decide("reject")}
          onCancel={() => {
            setDecision({ step: "open" });
            requestAnimationFrame(() => refuseButton.current?.focus());
          }}
        />
      )}
      {!asking && mayDecide && (
        <div className={styles.actions}>
          <Button
            variant="primary"
            size="small"
            busy={sending}
            busyLabel={copy.deciding}
            onClick={() => void decide("approve")}
          >
            {copy.release}
          </Button>
          <Button
            icon={VERBS.decline}
            variant="secondary"
            tone="danger"
            size="small"
            ref={refuseButton}
            disabled={sending}
            onClick={() => {
              setDecision({ step: "asking" });
            }}
          >
            {copy.refuse}
          </Button>
        </div>
      )}
      {decision.step === "failed" && (
        <RefusedPress
          row={grant.referrer.name}
          said={errorText(copy.errors, { code: decision.code })}
          again={() => void decide(decision.choice)}
        />
      )}
    </>
  );
}

/** The held queue. A decision can change the referrers' figures beneath, which are read again after each. */
function ReviewQueue() {
  const [loaded, retry] = useLoad(referralsApi.held);
  const mayDecide = useAccess().mayCall("POST /api/referrals/{id}/decision");
  const copy = referrals.queue;
  // Read again once a decision lands, so the count follows the queue.
  const held = loaded.state === "loaded" ? loaded.value.held.length : 0;
  useHeaderSub(held === 0 ? undefined : copy.heldCount(held));
  if (loaded.state !== "loaded") {
    return (
      <Panel titleId="held" title={copy.title}>
        <PanelWaits loaded={loaded} onRetry={retry} />
      </Panel>
    );
  }

  const now = new Date(apiNow());
  return (
    <DecisionQueue titleId="held" title={copy.title} items={loaded.value.held} rowKind="held" empty={copy.empty}>
      {(grant, decided) => (
        <HeldGrant
          grant={grant}
          now={now}
          mayDecide={mayDecide}
          onDecided={() => {
            decided();
            say({ words: SAID.saved });
          }}
        />
      )}
    </DecisionQueue>
  );
}

/** A page's referrers, each known by their code. */
const referrersOf = (page: { readonly referrers: readonly Referrer[] }) =>
  page.referrers.map((referrer) => ({ ...referrer, id: referrer.code }));
const readReferrers = (cursor?: string) => referralsApi.referrers(cursor);

/** Beneath the referrers read so far: why the next page did not come, and the way to ask for it. */
function More(props: {
  readonly loading: boolean;
  readonly failed: { readonly requestId: string | null } | null;
  readonly onMore: () => void;
}) {
  return (
    <>
      {props.failed !== null && <PanelFailed onRetry={props.onMore} requestId={props.failed.requestId} />}
      <div className={form.recordFoot}>
        <Button
          icon={VERBS.showMore}
          variant="secondary"
          size="control"
          busy={props.loading}
          busyLabel={referrals.table.loading}
          onClick={props.onMore}
        >
          {referrals.table.more}
        </Button>
      </div>
    </>
  );
}

/**
 * The referrers, the busiest first, a page at a time. Read again after each decision above, which may have moved a
 * figure.
 */
function ReferrersTable() {
  const { loaded, retry, loadingOlder, olderFailed, showOlder } = useLog(readReferrers, referrersOf);
  const copy = referrals.table;
  const figure = (label: string, of: (row: Referrer) => number): Column<Referrer> => ({
    label,
    sort: of,
    total: (rows) => quantity(sumOf(rows, of)),
    figure: true,
    className: styles.figure,
    width: "count",
  });
  const columns: readonly Column<Referrer>[] = [
    { label: copy.columns.referrer, sort: (row) => row.name, className: styles.name },
    figure(copy.columns.opens, (row) => row.opens),
    figure(copy.columns.consults, (row) => row.consultations),
    figure(copy.columns.fits, (row) => row.fits),
    figure(copy.columns.granted, (row) => row.granted),
    figure(copy.columns.redeemed, (row) => row.redeemed),
  ];
  // The API sends the busiest first, a page at a time; these sort and search the pages read so far.
  const view = useTableView(valueOfLoad(loaded)?.rows ?? [], columns, {
    search: (row) => row.name,
    page: Number.POSITIVE_INFINITY,
  });

  if (loaded.state !== "loaded") {
    return (
      <Panel titleId="referrers" title={copy.title}>
        <Narrowing view={view} label={copy.narrow} waiting />
        <PanelWaits loaded={loaded} onRetry={retry} />
      </Panel>
    );
  }
  const { rows: referrers, next } = loaded.value;

  return (
    <Panel titleId="referrers" title={copy.title}>
      {referrers.length === 0 ? (
        <EmptyState look="panel" line={copy.empty} />
      ) : (
        <>
          <Narrowing view={view} label={copy.narrow} />
          <Table>
            <thead>
              <tr>
                <SortHeads view={view} />
              </tr>
            </thead>
            <tbody>
              {view.shown.map((referrer) => (
                <tr key={referrer.code}>
                  <th scope="row" className={styles.name}>
                    <OpsLink
                      className={textLinkLook({ compact: true })}
                      to={clientPath(referrer.person_id, "referrals")}
                    >
                      {referrer.name}
                    </OpsLink>
                  </th>
                  <td className={FIGURE}>{quantity(referrer.opens)}</td>
                  <td className={FIGURE}>{quantity(referrer.consultations)}</td>
                  <td className={FIGURE}>{quantity(referrer.fits)}</td>
                  <td className={FIGURE}>{quantity(referrer.granted)}</td>
                  <td className={FIGURE}>{quantity(referrer.redeemed)}</td>
                </tr>
              ))}
            </tbody>
            {/* Once the last page is read: a total of the pages so far would leave the rest out. */}
            {next === null && <TableTotal view={view} />}
          </Table>
          <TableEnd view={view} />
        </>
      )}
      {next !== null && <More loading={loadingOlder} failed={olderFailed} onMore={() => void showOlder()} />}
    </Panel>
  );
}

export const ReferralsScreen = () => (
  <div className={styles.column}>
    <ReviewQueue />
    <ReferrersTable />
  </div>
);
