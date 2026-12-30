// The Alerts screen's two parts (docs/prompts/tech-redesign.md, "Alerts"): the inbox, newest first, each alert a row
// that opens its job; and Send me, a switch for each kind of alert, all on until the technician turns one off.

import { ListRow, ListRows } from "@maneman/ui/ListRow";
import { SectionHead } from "@maneman/ui/SectionHead";
import { Switch } from "@maneman/ui/Switch";
import { alerts as copy } from "../content.ts";
import type { AlertLine } from "./lines.ts";
import { typeLook } from "@maneman/ui/type";
import styles from "./alerts.module.css";

export type AlertKind = keyof typeof copy.kinds;
const ALERT_KINDS = Object.keys(copy.kinds) as readonly AlertKind[];

export function AlertList({ lines }: { readonly lines: readonly AlertLine[] }) {
  if (lines.length === 0) return <p className={typeLook("secondary", styles.none)}>{copy.none}</p>;
  return (
    <ListRows label={copy.title}>
      {lines.map((line) => (
        <ListRow
          key={line.id}
          title={
            <>
              <span className={typeLook("secondary", styles.when)}>{line.when}</span>
              {line.title}
            </>
          }
          meta={line.body}
          to={line.to ?? undefined}
        />
      ))}
    </ListRows>
  );
}

/** A kind's line beneath its name: the minutes or the hour ops set, where it takes one. */
function subOf(
  kind: AlertKind,
  notice: { readonly leaveMinutes: number; readonly dayAheadHour: number },
): string | undefined {
  if (kind === "time_to_leave") return copy.leaveSub(notice.leaveMinutes);
  if (kind === "day_ahead") return copy.dayAheadSub(notice.dayAheadHour);
  return undefined;
}

export function SendMe(props: {
  readonly on: Readonly<Record<AlertKind, boolean>>;
  readonly notice: { readonly leaveMinutes: number; readonly dayAheadHour: number };
  readonly onToggle: (kind: AlertKind) => void;
  /** Those whose change is on its way. */
  readonly sending: readonly AlertKind[];
  /** A switch whose change did not reach us, said under the list. */
  readonly failed: boolean;
  /** The phone says it has no network: nothing can be switched. */
  readonly noNetwork: boolean;
}) {
  return (
    <>
      <SectionHead stands="plain" title={copy.sendMe} />
      <ListRows label={copy.sendMe}>
        {ALERT_KINDS.map((kind) => (
          <ListRow
            key={kind}
            title={<span id={`alert-kind-${kind}`}>{copy.kinds[kind]}</span>}
            meta={subOf(kind, props.notice)}
            end={
              <Switch
                checked={props.on[kind]}
                busy={props.sending.includes(kind)}
                disabled={props.noNetwork}
                labelledBy={`alert-kind-${kind}`}
                onToggle={() => {
                  props.onToggle(kind);
                }}
              />
            }
          />
        ))}
      </ListRows>
      {props.failed && (
        <p className={typeLook("secondary", styles.failed)} role="alert">
          {copy.settingFailed}
        </p>
      )}
    </>
  );
}
