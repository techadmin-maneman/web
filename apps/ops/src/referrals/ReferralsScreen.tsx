// Referrals: the grants the fraud rules held, released here in one press, or kept held, which refuses them, with a
// reason (docs/decisions/0048-referrals.md, src/policy/decision-reasons.ts), over every referrer's figures. The
// partners who refer on their own code are Settings' (./Partners.tsx). Releasing a grant gives its credits.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { useHeaderSub } from "../frame/PageHead.tsx";
import { EmptyState } from "@maneman/ui/EmptyState";
import { Panel } from "@maneman/ui/Panel";
import { textLinkLook } from "@maneman/ui/TextLink";
import { CancelButton } from "@maneman/ui/CancelButton";
import { REASON_MAX_CHARS } from "@rules/policy/decision-reasons.ts";
import { errorText } from "@maneman/web-kit/refusal";
import { capsLook } from "@maneman/ui/Caps";
import { Button } from "@maneman/ui/Button";
import { Field, TextArea } from "@maneman/ui/Field";
import { FIGURE, Table } from "@maneman/ui/Table";
import { useLoad } from "@maneman/ui/useLoad";
import { useEffect, useRef, useState } from "react";
import { type Held, type Referrer } from "../api.ts";
import { DecisionQueue } from "@maneman/ui/DecisionQueue";
import { OpsLink } from "../frame/Shell.tsx";
import { referrals } from "../content.ts";
import { useAccess } from "../lib/access.ts";
import { daysUntil } from "../lib/due.ts";
import { clientPath } from "../route.ts";
import { PanelLoading, PanelFailed } from "@maneman/ui/States";
import { Narrowing, SortHeads, TableEnd, TableTotal } from "@maneman/ui/TableTools";
import { useTableView, type Column } from "@maneman/ui/useTableView";
import styles from "./referrals.module.css";
import { Refusal } from "@maneman/ui/Refusal";
import { describedBy, Missing } from "@maneman/ui/Missing";
import { WAITING_FOR } from "../content/common.ts";
import { referralsApi } from "./referrals-api.ts";
import { apiNow } from "@maneman/web-kit/clock";
import { quantity, sumOf } from "@maneman/web-kit/figures";

type Choice = "approve" | "reject";

/** Where a row is in its decision: waiting, asked why it is kept held, sending, or refused by the API. */
type Decision =
  | { readonly step: "open" }
  | { readonly step: "asking" }
  | { readonly step: "sending"; readonly choice: Choice }
  | { readonly step: "failed"; readonly code: string };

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
        <OpsLink className={styles.person} to={clientPath(grant.referrer.person_id, "visits")}>
          {grant.referrer.name}
        </OpsLink>{" "}
        {copy.arrow}{" "}
        <OpsLink className={styles.person} to={clientPath(grant.referred.person_id, "referrals")}>
          {grant.referred.name}
        </OpsLink>
      </span>
      <span className={overdue ? styles.late : styles.when}>{heldFor(grant.held_since, now)}</span>
    </div>
  );
}

/** Why it is kept held, asked for where Keep held stood; Cancel hands the keyboard back to it. */
function KeepHeldReason(props: {
  /** The grant's, so the line saying what Keep it held waits for is its own. */
  readonly id: string;
  readonly reason: string;
  readonly onReason: (reason: string) => void;
  readonly sending: boolean;
  readonly onKeep: () => void;
  readonly onCancel: () => void;
}) {
  const copy = referrals.queue;
  return (
    <div className={styles.reason}>
      <Field label={copy.reason.label} hint={copy.reason.final}>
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
        <Button
          variant="danger"
          size="small"
          icon={ACTION_ICONS.circleX}
          disabled={props.sending || props.reason.trim() === ""}
          aria-describedby={describedBy(`keep-waits-${props.id}`, props.reason.trim() === "" && !props.sending)}
          onClick={props.onKeep}
        >
          {props.sending ? copy.deciding : copy.reason.confirm}
        </Button>
        <CancelButton disabled={props.sending} onClick={props.onCancel} />
      </div>
      <Missing
        id={`keep-waits-${props.id}`}
        what={props.reason.trim() === "" && !props.sending ? WAITING_FOR.reason : null}
      />
    </div>
  );
}

function HeldGrant({ grant, now, mayDecide, onDecided }: HeldGrantProps) {
  const [decision, setDecision] = useState<Decision>({ step: "open" });
  const [reason, setReason] = useState("");
  const keepButton = useRef<HTMLButtonElement>(null);
  const copy = referrals.queue;

  const decide = async (choice: Choice) => {
    setDecision({ step: "sending", choice });
    const answer = await referralsApi.decideReferral(grant.id, choice, choice === "reject" ? reason.trim() : null);
    if (answer.ok) onDecided();
    else setDecision({ step: "failed", code: answer.code });
  };

  // Released at once, as the redesign draws it; kept held only once ops have said why.
  const asking = decision.step === "asking" || (decision.step === "sending" && decision.choice === "reject");
  const sending = decision.step === "sending";
  return (
    <>
      <GrantHead grant={grant} now={now} />
      <ul className={styles.signals}>
        {grant.signals.map((signal) => (
          <li key={signal} className={capsLook(styles.signal)}>
            {copy.signals[signal]}
          </li>
        ))}
      </ul>
      {asking && (
        <KeepHeldReason
          id={grant.id}
          reason={reason}
          onReason={setReason}
          sending={sending}
          onKeep={() => void decide("reject")}
          onCancel={() => {
            setDecision({ step: "open" });
            requestAnimationFrame(() => keepButton.current?.focus());
          }}
        />
      )}
      {!asking && mayDecide && (
        <div className={styles.actions}>
          <Button
            icon={ACTION_ICONS.circleCheck}
            variant="primary"
            size="small"
            busy={sending}
            onClick={() => void decide("approve")}
          >
            {sending ? copy.deciding : copy.release}
          </Button>
          <Button
            icon={ACTION_ICONS.circleX}
            variant="outline"
            size="small"
            ref={keepButton}
            disabled={sending}
            onClick={() => {
              setDecision({ step: "asking" });
            }}
          >
            {copy.keepHeld}
          </Button>
        </div>
      )}
      {decision.step === "failed" && (
        <Refusal className={styles.error} said={errorText(copy.errors, { code: decision.code })} />
      )}
    </>
  );
}

/** The held queue. A decision can change the referrers' figures beneath, so each one tells the page. */
function ReviewQueue({ onDecided }: { onDecided: () => void }) {
  const [loaded, retry] = useLoad(referralsApi.held);
  const mayDecide = useAccess().mayCall("POST /api/referrals/{id}/decision");
  const copy = referrals.queue;
  // Read again once a decision lands, so the count follows the queue.
  const held = loaded.state === "loaded" ? loaded.value.held.length : 0;
  useHeaderSub(held === 0 ? undefined : copy.heldCount(held));
  if (loaded.state === "loading") return <PanelLoading />;
  if (loaded.state === "failed") return <PanelFailed onRetry={retry} requestId={loaded.requestId} />;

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
            onDecided();
          }}
        />
      )}
    </DecisionQueue>
  );
}

/** The referrers read so far, a page at a time, and whether another follows. */
type Pages =
  | { readonly state: "loading" }
  | { readonly state: "failed"; readonly requestId: string | null }
  | {
      readonly state: "loaded";
      readonly referrers: readonly Referrer[];
      /** The next page's cursor; null on the last. */
      readonly next: string | null;
      readonly fetching: boolean;
    };

/**
 * The referrers, the busiest first, a page at a time. The first page is read
 * again at every new `version`, since a decision above may have moved a figure.
 */
function useReferrers(version: number) {
  const [pages, setPages] = useState<Pages>({ state: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    void referralsApi.referrers().then((answer) => {
      if (!current) return;
      setPages(
        answer.ok
          ? { state: "loaded", referrers: answer.body.referrers, next: answer.body.next_cursor, fetching: false }
          : { state: "failed", requestId: answer.requestId },
      );
    });
    return () => {
      current = false;
    };
  }, [version, attempt]);

  const more = async (shown: Extract<Pages, { state: "loaded" }>) => {
    setPages({ ...shown, fetching: true });
    const answer = await referralsApi.referrers(shown.next ?? undefined);
    if (!answer.ok) {
      setPages({ ...shown, fetching: false });
      return;
    }
    setPages({
      state: "loaded",
      referrers: [...shown.referrers, ...answer.body.referrers],
      next: answer.body.next_cursor,
      fetching: false,
    });
  };

  const retry = () => {
    setPages({ state: "loading" });
    setAttempt((count) => count + 1);
  };
  return { pages, more, retry } as const;
}

function ReferrersTable({ version }: { version: number }) {
  const { pages, more, retry } = useReferrers(version);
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
  const view = useTableView(pages.state === "loaded" ? pages.referrers : [], columns, {
    search: (row) => row.name,
    page: Number.POSITIVE_INFINITY,
  });

  if (pages.state === "loading") return <PanelLoading />;
  if (pages.state === "failed") return <PanelFailed onRetry={retry} requestId={pages.requestId} />;

  return (
    <Panel titleId="referrers" title={copy.title}>
      {pages.referrers.length === 0 ? (
        <EmptyState look="panel" line={copy.empty} />
      ) : (
        <>
          <Narrowing view={view} label={copy.narrow} />
          <Table className={styles.table}>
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
            {pages.next === null && <TableTotal view={view} />}
          </Table>
          <TableEnd view={view} />
        </>
      )}
      {pages.next !== null && (
        <div className={styles.actions}>
          <Button
            icon={ACTION_ICONS.chevronDown}
            variant="outline"
            size="small"
            disabled={pages.fetching}
            onClick={() => void more(pages)}
          >
            {pages.fetching ? copy.loading : copy.more}
          </Button>
        </div>
      )}
    </Panel>
  );
}

export function ReferralsScreen() {
  // A decision can change the referrers' figures beneath, so each one reads them again.
  const [version, setVersion] = useState(0);
  return (
    <div className={styles.column}>
      <ReviewQueue
        onDecided={() => {
          setVersion((count) => count + 1);
        }}
      />
      <ReferrersTable version={version} />
    </div>
  );
}
