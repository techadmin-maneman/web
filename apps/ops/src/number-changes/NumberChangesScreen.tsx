// Requests › Number changes: a code went to both numbers, and the change takes effect only once ops approve it
// (docs/decisions/0042-client-profile.md). A row each, as the redesign draws them, approved or declined from the row;
// a decline needs a reason, asked in the drawer the change opens in, a number someone else holds is refused, and each
// change says how long it has left, as Tasks counts it.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Field, TextArea } from "@maneman/ui/Field";
import { CancelButton } from "@maneman/ui/CancelButton";
import { REASON_MAX_CHARS } from "@rules/policy/decision-reasons.ts";
import { errorText } from "@maneman/web-kit/refusal";
import { Button, RowButton } from "@maneman/ui/Button";
import { classes } from "@maneman/ui/classes";
import { useLoad } from "@maneman/ui/useLoad";
import { indiaDate, longDate, shortDate } from "@maneman/web-kit/dates";
import { useEffect, useRef, useState, type RefObject } from "react";
import { EmptyState } from "@maneman/ui/EmptyState";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { Panel } from "@maneman/ui/Panel";
import { RowHead } from "@maneman/ui/RowHead";
import {
  ACTIONS,
  CellDetail,
  columnWidth,
  type ColumnWidth,
  givesWay,
  type GivesWay,
  RowActions,
  Table,
  TableScroll,
} from "@maneman/ui/Table";
import { TextButton } from "@maneman/ui/TextLink";
import { Toast } from "@maneman/ui/Toast";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { rowId, useTargetRow } from "@maneman/ui/target";
import { useHeaderSub } from "../frame/PageHead.tsx";
import { useHeadingAfter } from "../lib/heading-after.ts";
import { type NumberChange } from "../api.ts";
import { Reach } from "../clients/index.ts";
import { OpsLink } from "../frame/Shell.tsx";
import { numberChanges } from "../content.ts";
import { useAccess } from "../lib/access.ts";
import { Left } from "../lib/Left.tsx";
import { phoneWords } from "../lib/phone.ts";
import { clientPath } from "../route.ts";
import { PanelLoading, PanelFailed } from "@maneman/ui/States";
import styles from "./number-changes.module.css";
import { Refusal } from "@maneman/ui/Refusal";
import { numberChangesApi } from "./number-changes-api.ts";
import { apiNow } from "@maneman/web-kit/clock";

type Choice = "confirm" | "reject";

/** Where a change is in its decision: open, asked for a reason, sending, or refused by the API. */
type Deciding =
  | { readonly step: "open" }
  | { readonly step: "asking" }
  | { readonly step: "sending"; readonly choice: Choice }
  | { readonly step: "failed"; readonly code: string };

const copy = numberChanges.queue;

/** The requests' columns by what each holds: the client, the old number and the new, the day asked, the check, and the
 * day to answer by. */
const WIDTHS: readonly (ColumnWidth | undefined)[] = [undefined, "amount", "amount", "amount", undefined, "amount"];

/** As the table narrows: when it was asked beneath the client, the number it leaves beneath the new one, and the days
 * left beneath its check. */
const ASKED = "first";
const FROM = "second";
const ANSWER_BY = "third";
const GIVE_WAY: readonly (GivesWay | undefined)[] = [undefined, FROM, undefined, ASKED, undefined, ANSWER_BY];
/** A row's kind in its id, as a task's link names it: "change-…". */
const ROW = "change";
/** A row's check cell, which says why its Approve is off. */
const HELD = "number-check";
/** The drawer's line on a held number, which says why its Approve is off. */
const HELD_NOTE = "number-held";

interface ChangeProps {
  readonly change: NumberChange;
  readonly now: Date;
  /** Whether the person's access lets them confirm or reject it. */
  readonly mayDecide: boolean;
  /** Opened from the row's Decline: the reason is asked at once. */
  readonly startAsking: boolean;
  readonly onDecided: (choice: Choice) => void;
}

/** Who is changing number, from which to which, how long it has left, and whether the new one is someone else's. */
function ChangeFacts({ change, now }: { change: ChangeProps["change"]; now: Date }) {
  return (
    <>
      <div className={styles.head}>
        <OpsLink className={styles.name} to={clientPath(change.person_id, "visits")}>
          {change.name}
        </OpsLink>
        <Left due={change.due} now={now} />
      </div>
      <p className={styles.when}>{copy.requested(longDate(change.requested_at))}</p>
      <p className={styles.move}>{copy.move(phoneWords(change.old_mobile), phoneWords(change.new_mobile))}</p>
      {/* Ops confirm the change with the client on the new number. */}
      <Reach name={change.name} mobile={change.new_mobile} />
      <p className={styles.proven}>{copy.proven}</p>
      {change.new_number_held_by !== null && (
        // It says why the drawer's Approve is off, where the holder is a client, and describes that button.
        <p className={styles.proven} id={rowId(HELD_NOTE, change.id)}>
          {copy.heldBy(change.new_number_held_by.name, change.new_number_held_by.client)}
        </p>
      )}
    </>
  );
}

/** A decline's reason, which the route will not take a decline without, and the decline it sends. */
function ReasonStep(props: {
  readonly reason: string;
  readonly onReason: (reason: string) => void;
  readonly reasonBox: RefObject<HTMLTextAreaElement | null>;
  readonly sending: boolean;
  readonly onDecline: () => void;
  readonly onCancel: () => void;
}) {
  return (
    <div className={styles.reason}>
      <Field label={copy.reason.label} look={{ label: styles.reasonLabel }}>
        {(control) => (
          <TextArea
            {...control}
            ref={props.reasonBox}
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
          icon={ACTION_ICONS.circleX}
          variant="outline"
          size="small"
          disabled={props.sending || props.reason.trim() === ""}
          onClick={props.onDecline}
        >
          {props.sending ? copy.deciding : copy.reason.confirm}
        </Button>
        <CancelButton disabled={props.sending} onClick={props.onCancel} />
      </div>
    </div>
  );
}

function Change({ change, now, mayDecide, startAsking, onDecided }: ChangeProps) {
  const [deciding, setDeciding] = useState<Deciding>({ step: startAsking ? "asking" : "open" });
  const [reason, setReason] = useState("");
  const rejectButton = useRef<HTMLButtonElement>(null);
  const reasonBox = useRef<HTMLTextAreaElement>(null);
  // Opened from the row's Decline, the drawer takes the keyboard as it opens; the reason, asked at once, takes it then.
  useEffect(() => {
    if (startAsking) reasonBox.current?.focus();
  }, [startAsking]);

  const decide = async (choice: Choice) => {
    setDeciding({ step: "sending", choice });
    const answer = await numberChangesApi.decideNumberChange(
      change.id,
      choice,
      choice === "reject" ? reason.trim() : null,
    );
    if (answer.ok) onDecided(choice);
    else setDeciding({ step: "failed", code: answer.code });
  };

  const sending = deciding.step === "sending";
  // Only a rejection is asked about: the reason is what the route will not take without.
  const asking = deciding.step === "asking" || (sending && deciding.choice === "reject");

  return (
    <>
      <ChangeFacts change={change} now={now} />
      {asking && (
        <ReasonStep
          reason={reason}
          onReason={setReason}
          reasonBox={reasonBox}
          sending={sending}
          onDecline={() => void decide("reject")}
          onCancel={() => {
            setDeciding({ step: "open" });
            // Back to the button that asked, rather than to the top of the drawer.
            requestAnimationFrame(() => rejectButton.current?.focus());
          }}
        />
      )}
      {!asking && mayDecide && (
        <div className={styles.decide}>
          <div className={styles.actions}>
            <Button
              icon={ACTION_ICONS.check}
              variant="primary"
              size="small"
              // As in the row: a number another client holds can't be moved here while they hold it.
              disabled={sending || change.new_number_held_by?.client === true}
              aria-describedby={change.new_number_held_by?.client === true ? rowId(HELD_NOTE, change.id) : undefined}
              onClick={() => void decide("confirm")}
            >
              {sending ? copy.deciding : copy.confirm}
            </Button>
            <Button
              icon={ACTION_ICONS.circleX}
              variant="outline"
              size="small"
              ref={rejectButton}
              disabled={sending}
              onClick={() => {
                setDeciding({ step: "asking" });
              }}
            >
              {copy.reject}
            </Button>
          </div>
        </div>
      )}
      {deciding.step === "failed" && (
        <Refusal className={styles.error} said={errorText(copy.errors, { code: deciding.code })} />
      )}
    </>
  );
}

/** The row's check: both numbers proven by code, or the new one on another record. */
function checkOf(change: NumberChange): string {
  const held = change.new_number_held_by;
  if (held === null) return copy.checked;
  return held.client ? copy.heldByClient(held.name) : copy.heldShort(held.name);
}

/** An Approve from a row the API refused: whose, and why. */
interface Refused {
  readonly id: string;
  readonly said: string;
}

interface RowsProps {
  readonly changes: readonly NumberChange[];
  readonly now: Date;
  readonly mayDecide: boolean;
  readonly busy: string | null;
  readonly refused: Refused | null;
  readonly onOpen: (id: string, asking: boolean) => void;
  readonly onConfirm: (change: NumberChange) => void;
}

/**
 * Approve and Decline at a row's end, for those who may decide; an Approve refused is said in its row. Approve is off
 * where the new number is another client's, which the change can't take while they hold it.
 */
function RowDecision({
  change,
  busy,
  refused,
  onOpen,
  onConfirm,
}: Omit<RowsProps, "changes" | "now" | "mayDecide"> & {
  readonly change: NumberChange;
}) {
  const heldByClient = change.new_number_held_by?.client === true;
  return (
    <td className={ACTIONS}>
      <RowActions>
        <Button
          icon={ACTION_ICONS.check}
          variant="primary"
          size="compact"
          aria-label={copy.confirmLabel(change.name)}
          aria-describedby={heldByClient ? rowId(HELD, change.id) : undefined}
          disabled={busy !== null || heldByClient}
          onClick={() => {
            onConfirm(change);
          }}
        >
          {copy.confirm}
        </Button>
        <RowButton
          icon={ACTION_ICONS.circleX}
          aria-label={copy.rejectLabel(change.name)}
          disabled={busy !== null}
          onClick={() => {
            onOpen(change.id, true);
          }}
        >
          {copy.reject}
        </RowButton>
      </RowActions>
      {refused?.id === change.id && <Refusal className={styles.rowRefusal} said={refused.said} />}
    </td>
  );
}

/** The changes waiting, a row each: whose, from which number to which, when, its check, and its decision. */
function ChangeRows({ changes, now, mayDecide, busy, refused, onOpen, onConfirm }: RowsProps) {
  return (
    <TableScroll labelledBy="number-changes">
      <Table>
        <thead>
          <tr>
            {copy.columns.map((column, at) => (
              <th key={column} scope="col" className={classes(columnWidth(WIDTHS[at]), givesWay(GIVE_WAY[at]))}>
                {column}
              </th>
            ))}
            {mayDecide && (
              <th scope="col" className={columnWidth("fit")}>
                <VisuallyHidden>{copy.actions}</VisuallyHidden>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {changes.map((change) => (
            <tr key={change.id} id={rowId(ROW, change.id)} tabIndex={-1}>
              <RowHead>
                <TextButton
                  compact
                  aria-label={copy.openLabel(change.name)}
                  onClick={() => {
                    onOpen(change.id, false);
                  }}
                >
                  {change.name}
                </TextButton>
                <CellDetail once={ASKED} name={copy.columns[3]}>
                  {shortDate(indiaDate(change.requested_at))}
                </CellDetail>
              </RowHead>
              <td className={classes(styles.number, givesWay(FROM))}>{phoneWords(change.old_mobile)}</td>
              <td className={styles.number}>
                {phoneWords(change.new_mobile)}
                <CellDetail once={FROM} name={copy.columns[1]}>
                  <span className={styles.number}>{phoneWords(change.old_mobile)}</span>
                </CellDetail>
              </td>
              <td className={givesWay(ASKED)}>{shortDate(indiaDate(change.requested_at))}</td>
              <td>
                <span id={rowId(HELD, change.id)}>{checkOf(change)}</span>
                <CellDetail once={ANSWER_BY} name={copy.columns[5]}>
                  <Left due={change.due} now={now} beneath />
                </CellDetail>
              </td>
              <td className={givesWay(ANSWER_BY)}>
                <Left due={change.due} now={now} />
              </td>
              {mayDecide && (
                <RowDecision change={change} busy={busy} refused={refused} onOpen={onOpen} onConfirm={onConfirm} />
              )}
            </tr>
          ))}
        </tbody>
      </Table>
    </TableScroll>
  );
}

export function NumberChangesScreen() {
  const [loaded, retry] = useLoad(numberChangesApi.numberChanges);
  const mayDecide = useAccess().mayCall("POST /api/number-changes/{id}/decision");
  const [decided, setDecided] = useState<readonly string[]>([]);
  const [open, setOpen] = useState<{ readonly id: string; readonly asking: boolean } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [refused, setRefused] = useState<Refused | null>(null);
  // Keyed by how many were said, so the same words said again show again.
  const [said, setSaid] = useState<{ readonly words: string; readonly count: number } | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const focusHeading = useHeadingAfter(heading);
  const changes = loaded.state === "loaded" ? loaded.value.changes.filter((each) => !decided.includes(each.id)) : [];
  useHeaderSub(changes.length === 0 ? undefined : copy.toDecide(changes.length));
  // A task links to its change's row ("#change-…"), which opens it once the list is read.
  const target = useTargetRow(loaded.state === "loaded");
  useEffect(() => {
    if (loaded.state === "loaded" && target?.startsWith(`${ROW}-`) === true) {
      setOpen({ id: target.slice(ROW.length + 1), asking: false });
    }
  }, [loaded.state, target]);
  if (loaded.state === "loading") return <PanelLoading />;
  if (loaded.state === "failed") return <PanelFailed onRetry={retry} requestId={loaded.requestId} />;

  const now = new Date(apiNow());
  const leave = (change: NumberChange, choice: Choice) => {
    setDecided((already) => [...already, change.id]);
    setRefused((was) => (was?.id === change.id ? null : was));
    const words = choice === "confirm" ? copy.confirmed(change.name) : copy.rejected(change.name);
    setSaid((was) => ({ words, count: (was?.count ?? 0) + 1 }));
    focusHeading(change.id);
    setOpen(null);
  };
  const confirm = async (change: NumberChange) => {
    setBusy(change.id);
    setRefused(null);
    const answer = await numberChangesApi.decideNumberChange(change.id, "confirm", null);
    setBusy(null);
    if (answer.ok) leave(change, "confirm");
    else setRefused({ id: change.id, said: errorText(copy.errors, { code: answer.code }) });
  };
  const opened = changes.find((each) => each.id === open?.id) ?? null;
  return (
    // Titled as its page, so its heading is read, not shown again, and its count stands beside the page's title.
    <Panel titleId="number-changes" title={numberChanges.title} count={changes.length} headingRef={heading}>
      {changes.length === 0 ? (
        <EmptyState look="panel" line={copy.empty} />
      ) : (
        <ChangeRows
          changes={changes}
          now={now}
          mayDecide={mayDecide}
          busy={busy}
          refused={refused}
          onOpen={(id, asking) => {
            setOpen({ id, asking });
          }}
          onConfirm={(change) => void confirm(change)}
        />
      )}
      {said !== null && <Toast key={said.count}>{said.words}</Toast>}
      {opened !== null && (
        <FormDrawer
          title={opened.name}
          onClose={() => {
            setOpen(null);
          }}
        >
          <Change
            change={opened}
            now={now}
            mayDecide={mayDecide}
            startAsking={open?.asking === true}
            onDecided={(choice) => {
              leave(opened, choice);
            }}
          />
        </FormDrawer>
      )}
    </Panel>
  );
}
