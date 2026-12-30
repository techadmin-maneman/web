// The client's alerts, at the right of their page, above staff's notes: what every technician reads in red before they
// start (docs/decisions/0242-client-record.md), each with who raised it and when, and taken off where it stands. Add,
// in the card's head, opens a drawer to raise one. A technician's raised at a visit's close shows with theirs.

import { VERBS } from "@maneman/brand/action-icons";
import { Panel } from "@maneman/ui/Panel";
import { ALERT_MAX_CHARS } from "@rules/policy/client-record.ts";
import { plainDate } from "@maneman/web-kit/plain-date";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { AddForm } from "@maneman/ui/AddForm";
import { RowButton } from "@maneman/ui/Button";
import { EmptyState } from "@maneman/ui/EmptyState";
import { Field, TextArea } from "@maneman/ui/Field";
import { Drawer } from "@maneman/ui/Drawer";
import { IconButton } from "@maneman/ui/IconButton";
import { Toast } from "@maneman/ui/Toast";
import { sayKept } from "@maneman/ui/one-undo";
import { SAID } from "@maneman/ui/words";
import { useLoad, whenLoaded } from "@maneman/ui/useLoad";
import { todayInIndia } from "@maneman/web-kit/dates";
import { errorText } from "@maneman/web-kit/refusal";
import { useCallback, useRef, useState } from "react";
import { RefusedPress } from "@maneman/ui/Refusal";
import type { components } from "../api-schema.ts";
import { clientAlerts } from "../content/client-notes.ts";
import { useAccess } from "../lib/access.ts";
import { undoOf } from "../lib/put-back.ts";
import { staffName } from "../lib/who.ts";
import { typeLook } from "@maneman/ui/type";
import { useFocusOnMount } from "@maneman/ui/useFocusOnMount";
import form from "@maneman/ui/forms.module.css";
import styles from "./clients.module.css";
import { clientsApi } from "./clients-api.ts";
import { firstWords } from "./first-words.ts";

const copy = clientAlerts;

type Alert = components["schemas"]["ClientAlert"];

/** Who raised it: a member of staff by name, or a technician at a visit. */
const raisedBy = (alert: Alert): string =>
  alert.raised_by.kind === "staff" ? staffName(alert.raised_by.staff) : copy.atVisit(alert.raised_by.name);

/** The drawer's form an alert is written in, with Add alert and Cancel; an empty one is refused on its box. */
function AlertForm(props: { clientId: string; onAdded: (alerts: readonly Alert[]) => void; onCancel: () => void }) {
  const [body, setBody] = useState("");
  const box = useFocusOnMount<HTMLTextAreaElement>();
  return (
    <AddForm
      title={copy.formTitle}
      words={{ add: copy.save }}
      errors={copy.errors}
      boxes={["body"]}
      send={() => clientsApi.raiseClientAlert(props.clientId, body.trim())}
      onAdded={(read) => {
        props.onAdded(read.alerts);
      }}
      onCancel={props.onCancel}
    >
      <div className={form.fields}>
        <Field label={copy.label} className={form.field} box="body">
          {(control) => (
            <TextArea
              {...control}
              ref={box}
              value={body}
              maxLength={ALERT_MAX_CHARS}
              onChange={(event) => {
                setBody(event.currentTarget.value);
              }}
            />
          )}
        </Field>
      </div>
    </AddForm>
  );
}

function AlertList(props: {
  clientId: string;
  alerts: readonly Alert[];
  /** The alerts as a change left them. */
  onAlerts: (alerts: readonly Alert[]) => void;
  mayWrite: boolean;
  adding: boolean;
  onAdded: () => void;
  onCancel: () => void;
}) {
  const { clientId, alerts, onAlerts, mayWrite } = props;
  const [refused, setRefused] = useState<{ readonly alert: Alert; readonly said: string } | null>(null);
  // An alert that stays on is read in red before every visit, so a take-off that failed says so.
  const takeOff = async (alert: Alert) => {
    setRefused(null);
    const gone = sayKept(firstWords(alert.body), SAID.removed);
    const answer = await clientsApi.takeOffClientAlert(clientId, alert.id);
    if (!answer.ok) {
      setRefused({ alert, said: errorText(copy.errors, answer) });
      return;
    }
    onAlerts(answer.body.alerts);
    gone(
      undoOf(
        () => clientsApi.restoreClientAlert(clientId, alert.id),
        () => clientsApi.clientAlerts(clientId),
        (read) => read.alerts.some(({ id }) => id === alert.id),
      ),
    );
  };
  return (
    <>
      {alerts.length === 0 && <EmptyState look="line" line={copy.none} />}
      <ul className={styles.notes}>
        {alerts.map((alert) => (
          <li key={alert.id} className={styles.noteItem}>
            <p className={typeLook("body", styles.noteBody)}>{alert.body}</p>
            <span className={typeLook("secondary")}>
              {copy.by(raisedBy(alert), plainDate(todayInIndia(Date.parse(alert.written_at))))}
            </span>
            {mayWrite && (
              <span className={styles.noteActions}>
                <RowButton icon={VERBS.delete} onClick={() => void takeOff(alert)}>
                  {copy.takeOff}
                </RowButton>
              </span>
            )}
          </li>
        ))}
      </ul>
      {refused !== null && (
        <RefusedPress
          row={firstWords(refused.alert.body)}
          said={refused.said}
          again={() => void takeOff(refused.alert)}
        />
      )}
      {props.adding && (
        <Drawer title={copy.formTitle} onClose={props.onCancel}>
          <AlertForm
            clientId={clientId}
            onAdded={(read) => {
              onAlerts(read);
              props.onAdded();
            }}
            onCancel={props.onCancel}
          />
        </Drawer>
      )}
    </>
  );
}

function Strip({ clientId }: { clientId: string }) {
  const load = useCallback(() => clientsApi.clientAlerts(clientId), [clientId]);
  const [loaded, retry, answered] = useLoad(load);
  const mayWrite = useAccess().mayCall("POST /api/clients/{id}/alerts");
  const [adding, setAdding] = useState(false);
  const [added, setAdded] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  // The drawer closed, the keyboard goes back to Add.
  const stop = () => {
    setAdding(false);
    requestAnimationFrame(() => opener.current?.focus());
  };
  return (
    <Panel
      titleId="client-alerts"
      title={copy.title}
      actions={
        mayWrite &&
        loaded.state === "loaded" && (
          <IconButton
            size="small"
            d={VERBS.add}
            label={copy.add}
            ref={opener}
            onClick={() => {
              setAdded(false);
              setAdding(true);
            }}
          />
        )
      }
    >
      {whenLoaded(loaded, {
        loading: <PanelLoading />,
        failed: <PanelFailed onRetry={retry} requestId={loaded.state === "failed" ? loaded.requestId : null} />,
        loaded: (read) => (
          <AlertList
            clientId={clientId}
            alerts={read.alerts}
            onAlerts={(alerts) => {
              answered({ ...read, alerts: [...alerts] });
            }}
            mayWrite={mayWrite}
            adding={adding}
            onAdded={() => {
              setAdded(true);
              stop();
            }}
            onCancel={stop}
          />
        ),
      })}
      {added && <Toast>{copy.added}</Toast>}
    </Panel>
  );
}

export function ClientAlerts({ clientId }: { clientId: string }) {
  const mayRead = useAccess().mayCall("GET /api/clients/{id}/alerts");
  return mayRead ? <Strip clientId={clientId} /> : null;
}
