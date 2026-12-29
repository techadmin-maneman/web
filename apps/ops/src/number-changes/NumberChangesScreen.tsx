// Requests › Number changes: a code went to both numbers, and the change takes effect only once ops approve it
// (docs/decisions/0042-client-profile.md). A row each (./ChangeRows.tsx), as the redesign draws them, approved or
// declined from it; a decline needs a reason, asked in the drawer the change opens in, a number someone else holds is
// refused, and each change says how long it has left, as Tasks counts it.

import { VERBS } from "@maneman/brand/action-icons";
import { Field, TextArea } from "@maneman/ui/Field";
import { CaseHead, caseNameLook } from "@maneman/ui/CaseHead";
import { CancelButton } from "@maneman/ui/CancelButton";
import { REASON_MAX_CHARS } from "@rules/policy/decision-reasons.ts";
import { plainDay } from "@maneman/web-kit/plain-date";
import { indiaDate } from "@maneman/web-kit/dates";
import { errorText } from "@maneman/web-kit/refusal";
import { Button } from "@maneman/ui/Button";
import { useMissing } from "@maneman/ui/useMissing";
import { useLoad } from "@maneman/ui/useLoad";
import { useEffect, useRef, useState, type RefObject } from "react";
import { EmptyState } from "@maneman/ui/EmptyState";
import { Drawer } from "@maneman/ui/Drawer";
import { Panel } from "@maneman/ui/Panel";
import { Toast } from "@maneman/ui/Toast";
import { rowId, useTargetRow } from "@maneman/ui/target";
import { useHeaderSub } from "../frame/PageHead.tsx";
import { useHeadingAfter } from "../lib/heading-after.ts";
import { type NumberChange } from "../api.ts";
import { Reach } from "../clients/index.ts";
import { OpsLink } from "../frame/Shell.tsx";
import { numberChanges } from "../content/decisions.ts";
import { useAccess } from "../lib/access.ts";
import { Left } from "../lib/Left.tsx";
import { phoneWords } from "../lib/phone.ts";
import { personPath } from "../route.ts";
import { PanelWaits } from "../lib/PanelWaits.tsx";
import { typeLook } from "@maneman/ui/type";
import styles from "./number-changes.module.css";
import { RefusedPress } from "@maneman/ui/Refusal";
import { Changes, ROW } from "./ChangeRows.tsx";
import { numberChangesApi } from "./number-changes-api.ts";
import { apiNow } from "@maneman/web-kit/clock";

type Choice = "confirm" | "reject";

/** Where a change is in its decision: open, asked for a reason, sending, or refused by the API. */
type Deciding =
  | { readonly step: "open" }
  | { readonly step: "asking" }
  | { readonly step: "sending"; readonly choice: Choice }
  | { readonly step: "failed"; readonly code: string; readonly choice: Choice };

const copy = numberChanges.queue;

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
      <CaseHead
        title={
          <OpsLink className={caseNameLook} to={personPath(change.person_id)}>
            {change.name}
          </OpsLink>
        }
        end={<Left due={change.due} now={now} />}
        sub={copy.requested(plainDay(indiaDate(change.requested_at)))}
      />
      <p className={styles.move}>{copy.move(phoneWords(change.old_mobile), phoneWords(change.new_mobile))}</p>
      {/* Ops confirm the change with the client on the new number. */}
      <Reach name={change.name} mobile={change.new_mobile} />
      <p className={typeLook("body", styles.proven)}>{copy.proven}</p>
      {change.new_number_held_by !== null && (
        // It says why the drawer's Approve is off, where the holder is a client, and describes that button.
        <p className={typeLook("body", styles.proven)} id={rowId(HELD_NOTE, change.id)}>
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
  const missing = useMissing({ reason: props.reason.trim() === "" ? "" : null });
  return (
    <div className={styles.reason}>
      <Field label={copy.reason.label} look={{ label: styles.reasonLabel }} error={missing.at("reason")}>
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
        <CancelButton disabled={props.sending} onClick={props.onCancel} />
        <Button
          words
          variant="secondary"
          busy={props.sending}
          busyLabel={copy.deciding}
          onClick={missing.press(props.onDecline)}
        >
          {copy.reason.confirm}
        </Button>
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
    else setDeciding({ step: "failed", code: answer.code, choice });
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
              variant="primary"
              size="small"
              // As in the row: a number another client holds can't be moved here while they hold it.
              busy={sending}
              busyLabel={copy.deciding}
              disabled={change.new_number_held_by?.client === true}
              aria-describedby={change.new_number_held_by?.client === true ? rowId(HELD_NOTE, change.id) : undefined}
              onClick={() => void decide("confirm")}
            >
              {copy.confirm}
            </Button>
            <Button
              icon={VERBS.decline}
              variant="secondary"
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
        <RefusedPress
          row={change.name}
          said={errorText(copy.errors, { code: deciding.code })}
          again={() => void decide(deciding.choice)}
        />
      )}
    </>
  );
}

export function NumberChangesScreen() {
  const [loaded, retry] = useLoad(numberChangesApi.numberChanges);
  const mayDecide = useAccess().mayCall("POST /api/number-changes/{id}/decision");
  const [decided, setDecided] = useState<readonly string[]>([]);
  const [open, setOpen] = useState<{ readonly id: string; readonly asking: boolean } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [refused, setRefused] = useState<{ readonly change: NumberChange; readonly said: string } | null>(null);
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

  const now = new Date(apiNow());
  const leave = (change: NumberChange, choice: Choice) => {
    setDecided((already) => [...already, change.id]);
    setRefused((was) => (was?.change.id === change.id ? null : was));
    const words = choice === "confirm" ? copy.confirmed(change.name) : copy.rejected(change.name);
    setSaid((was) => ({ words, count: (was?.count ?? 0) + 1 }));
    focusHeading(change.id);
    // Another opened by its name meanwhile stays.
    setOpen((now) => (now?.id === change.id ? null : now));
  };
  const confirm = async (change: NumberChange) => {
    setBusy(change.id);
    setRefused(null);
    const answer = await numberChangesApi.decideNumberChange(change.id, "confirm", null);
    setBusy(null);
    if (answer.ok) leave(change, "confirm");
    else setRefused({ change, said: errorText(copy.errors, { code: answer.code }) });
  };
  const opened = changes.find((each) => each.id === open?.id) ?? null;
  return (
    // Titled as its page, so its heading is read, not shown again, and its count stands beside the page's title.
    <Panel titleId="number-changes" title={numberChanges.title} count={changes.length} headingRef={heading}>
      {loaded.state !== "loaded" && <PanelWaits loaded={loaded} onRetry={retry} />}
      {loaded.state === "loaded" && changes.length === 0 && <EmptyState look="panel" done line={copy.empty} />}
      {changes.length > 0 && (
        <Changes
          changes={changes}
          now={now}
          mayDecide={mayDecide}
          busy={busy}
          onOpen={(id, asking) => {
            setOpen({ id, asking });
          }}
          onConfirm={(change) => void confirm(change)}
        />
      )}
      {said !== null && <Toast key={said.count}>{said.words}</Toast>}
      {refused !== null && (
        <RefusedPress row={refused.change.name} said={refused.said} again={() => void confirm(refused.change)} />
      )}
      {opened !== null && (
        <Drawer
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
        </Drawer>
      )}
    </Panel>
  );
}
