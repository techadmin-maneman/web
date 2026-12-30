// Tasks' Alerts: what ops were told of in the alert space, each until somebody puts right what it was about
// (src/routes/ops/alerts.ts), a kind's together. Each says what happened, whose visit, and links to where to act; ops
// mark one done, or send again the message, lead or CRM erasure it gave up on. Each person sees their departments' kinds.

import { VERBS } from "@maneman/brand/action-icons";
import { textLinkLook } from "@maneman/ui/TextLink";
import { classes } from "@maneman/ui/classes";
import { Disclosure } from "@maneman/ui/Disclosure";
import { RefusedPress } from "@maneman/ui/Refusal";
import { IconButton } from "@maneman/ui/IconButton";
import { errorText } from "@maneman/web-kit/refusal";
import { Panel } from "@maneman/ui/Panel";
import { useLoad, valueOfLoad } from "@maneman/ui/useLoad";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { usePressed } from "@maneman/ui/usePressed";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { indiaDate } from "@maneman/web-kit/dates";
import { useEffect, useRef, useState } from "react";
import { type OpenAlert } from "../api.ts";
import { OpsLink } from "../frame/Shell.tsx";
import { needsAHand as copy } from "../content.ts";
import { alertNeed, markDoneNeed, useAccess, type Access } from "../lib/access.ts";
import { alertTitle } from "../lib/alert-title.ts";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { plainDay } from "@maneman/web-kit/plain-date";
import { typeLook } from "@maneman/ui/type";
import { say } from "@maneman/ui/say";
import { SAID } from "@maneman/ui/words";
import shared from "./tasks.module.css";
import styles from "./needs-ahand.module.css";
import { alertDrawn, headlineOf } from "./alert-headline.ts";
import { tasksApi } from "./tasks-api.ts";

type Action = "send" | "done";

interface RowProps {
  readonly alert: OpenAlert;
  readonly maySend: boolean;
  readonly mayMarkDone: boolean;
  readonly onClosed: () => void;
}

function AlertRow({ alert, maySend, mayMarkDone, onClosed }: RowProps) {
  const [busy, once] = useOneAtATime();
  const pressed = usePressed(busy);
  const [failed, setFailed] = useState<{ readonly action: Action; readonly code: string } | null>(null);
  const title = alertTitle(alert.kind, alert.unanswered);
  const resend = maySend && alert.send_again;
  const acts = alert.link !== null || resend || mayMarkDone;

  const act = (action: Action) =>
    once(async () => {
      setFailed(null);
      const answer =
        action === "send" ? await tasksApi.sendAlertAgain(alert.id) : await tasksApi.resolveAlert(alert.id);
      if (!answer.ok) {
        setFailed({ action, code: answer.code });
        return;
      }
      onClosed();
      say({ words: SAID.saved });
    });

  const [sending, closing] = [pressed("send", () => act("send")), pressed("done", () => act("done"))];

  return (
    <li className={shared.alert}>
      <div className={classes(shared.what, styles.what)}>
        <span className={typeLook("body", styles.message)}>{alertDrawn(headlineOf(alert.message))}</span>
        {alert.about !== null && <span className={typeLook("body", shared.sub)}>{alertDrawn(alert.about)}</span>}
        {headlineOf(alert.message) !== alert.message && (
          <Disclosure summary={copy.details}>
            <span className={typeLook("body", shared.sub)}>{alertDrawn(alert.message)}</span>
          </Disclosure>
        )}
      </div>
      <span className={typeLook("body", styles.sla)}>{copy.seen(alert.count, plainDay(indiaDate(alert.told_at)))}</span>
      {acts && (
        <div className={styles.foot}>
          <span className={classes(shared.acts, styles.acts)}>
            {alert.link !== null && (
              <OpsLink className={textLinkLook({ tone: "muted", tight: true })} to={alert.link}>
                {copy.open}
                <VisuallyHidden>{` · ${title}`}</VisuallyHidden>
              </OpsLink>
            )}
            {resend && (
              <IconButton
                size="small"
                d={VERBS.send}
                label={`${sending.busy ? copy.sending : copy.sendAgain} · ${title}`}
                {...sending}
              />
            )}
            {mayMarkDone && (
              <IconButton
                size="small"
                d={VERBS.done}
                label={`${closing.busy ? copy.closing : copy.done} · ${title}`}
                {...closing}
              />
            )}
          </span>
          {failed !== null && (
            <RefusedPress
              row={title}
              said={errorText(copy.errors, { code: failed.code })}
              again={() => void act(failed.action)}
            />
          )}
        </div>
      )}
    </li>
  );
}

function AlertList({ access, onCount }: { access: Access; onCount: (count: number | null) => void }) {
  const [loaded, retry, setWaiting] = useLoad(tasksApi.alerts);
  const waiting = valueOfLoad(loaded);
  const heading = useRef<HTMLHeadingElement>(null);
  const count = waiting?.count ?? null;
  useEffect(() => {
    // Unread, they are not none: the tab, and the way to try again in it, stay.
    if (count !== null) onCount(count);
  }, [count, onCount]);
  const unread = loaded.state === "failed" && count === null;
  useEffect(() => {
    if (unread) onCount(null);
  }, [unread, onCount]);

  if (loaded.state === "loading") return <PanelLoading />;
  if (loaded.state === "failed") return <PanelFailed onRetry={retry} requestId={loaded.requestId} />;
  if (waiting === null || waiting.count === 0) return null;

  const { alerts } = waiting;
  const onClosed = (id: string) => {
    setWaiting((now) => {
      const left = now.alerts.filter((alert) => alert.id !== id);
      // One the alerts were read without since is counted no more already.
      return { ...now, alerts: left, count: now.count - (now.alerts.length - left.length) };
    });
    // The row is gone, so the keyboard goes to the list's heading rather than to the top of the page.
    heading.current?.focus();
  };
  const groups = Map.groupBy(alerts, (alert) => alertTitle(alert.kind, alert.unanswered));
  return (
    <Panel titleId="needs-a-hand" title={copy.title} count={waiting.count} headingRef={heading}>
      {[...groups].map(([title, kind]) => (
        <section key={title} className={styles.group} aria-label={title}>
          <h3 className={typeLook("body", styles.groupTitle)}>{copy.group(title, kind.length)}</h3>
          <ul className={shared.tasks} data-roomed="">
            {kind.map((alert) => (
              <AlertRow
                key={alert.id}
                alert={alert}
                maySend={access.reaches(alertNeed(alert.kind, "act"))}
                mayMarkDone={access.reaches(markDoneNeed(alert.kind))}
                onClosed={() => {
                  onClosed(alert.id);
                }}
              />
            ))}
          </ul>
        </section>
      ))}
      {waiting.count > alerts.length && (
        <p className={typeLook("secondary", shared.shown)}>{copy.shown(alerts.length, waiting.count)}</p>
      )}
    </Panel>
  );
}

/** Nothing for a person whose access does not reach any alert, and nothing while none is open. */
export function NeedsAHand({ onCount }: { onCount: (count: number | null) => void }) {
  const access = useAccess();
  if (!access.mayCall("GET /api/alerts")) return null;
  return <AlertList access={access} onCount={onCount} />;
}
