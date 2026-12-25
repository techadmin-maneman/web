// The messages waiting on us, on every console page (docs/decisions/0388-every-message-in-the-chat.md): the priority
// ones the person is told of, the longest waiting named with why it comes first, and the way to their chat, until we
// reply. And, for someone whose phones ring, that this device takes no alerts, with the way to turn them on. In the SOS
// banner's shape but the attention colour.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Button, buttonLook } from "@maneman/ui/Button";
import { Toast } from "@maneman/ui/Toast";
import { rowPath } from "@maneman/ui/target";
import { clockOf, indiaDate, todayInIndia } from "@maneman/web-kit/dates";
import { apiNow } from "@maneman/web-kit/clock";
import { plainDay } from "@maneman/web-kit/plain-date";
import type { ReactNode } from "react";
import { shell } from "../content/shell.ts";
import { useMessageAlerts } from "../lib/message-alerts.tsx";
import { calledOf } from "../lib/called.ts";
import { OpsLink } from "./Shell.tsx";
import styles from "./sos-banner.module.css";

const copy = shell.messages;

/**
 * When the wait began: the time today, else the day too, as a message at 10 pm is read at 9:30 the next morning; the
 * day and the time each kept whole on one line.
 */
function sinceWords(since: string): string {
  const day = indiaDate(since);
  const time = clockOf(since).replace(" ", "\u00a0");
  return day === todayInIndia(apiNow()) ? time : `${plainDay(day).replaceAll(" ", "\u00a0")}, ${time}`;
}

/** One line of news over the page, and what it asks for at its end. */
function Banner({
  title,
  line,
  action,
}: {
  readonly title: string;
  readonly line?: string;
  readonly action?: ReactNode;
}) {
  return (
    <div className={styles.banner}>
      <div className={`${styles.sos} ${styles.attention}`} role="status">
        <div className={styles.what}>
          <p className={styles.title}>{title}</p>
          {line !== undefined && <p className={styles.line}>{line}</p>}
        </div>
        {action !== undefined && <div className={styles.actions}>{action}</div>}
      </div>
    </div>
  );
}

function PriorityWaiting() {
  const waiting = useMessageAlerts().messages?.priority ?? [];
  const first = waiting[0];
  if (first === undefined) return null;
  return (
    <Banner
      title={copy.title(waiting.length, sinceWords(first.since))}
      line={copy.line(calledOf(first.name ?? "", first.mobile), copy.why[first.reason])}
      action={
        <OpsLink
          to={rowPath("/messages", "chat", first.conversation_id)}
          className={buttonLook({ variant: "primary", size: "small", iconOnly: true })}
          icon={ACTION_ICONS.arrowUpRight}
        >
          {copy.openChat}
        </OpsLink>
      }
    />
  );
}

/**
 * That this device takes no alerts, until someone turns them on, or off in the account menu; turned down or not come,
 * what came of asking, said in its place. Turned on and then let go by the browser, it is said again.
 */
function AlertsOff() {
  const { device } = useMessageAlerts();
  if (device === null) return null;
  if (device.state === "on") return device.asked ? <Toast>{copy.alerts.on}</Toast> : null;
  if (device.state === "blocked") return device.asked ? <Banner title={copy.alerts.blocked} /> : null;
  if (device.state === "off" && device.turnedOff) return null;
  const turnOn = async () => {
    const came = await device.turnOn();
    // Either takes the button away, so the keyboard goes on from the page.
    if (came === "on" || came === "blocked") document.getElementById("content")?.focus();
  };
  return (
    <Banner
      title={device.state === "failed" ? copy.alerts.failed : copy.alerts.off}
      action={
        <Button
          variant="primary"
          size="small"
          icon={ACTION_ICONS.bell}
          busy={device.busy}
          onClick={() => void turnOn()}
        >
          {copy.alerts.turnOn}
        </Button>
      }
    />
  );
}

export function MessageBanner() {
  return (
    <>
      <PriorityWaiting />
      <AlertsOff />
    </>
  );
}
