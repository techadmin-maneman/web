// Alerts (docs/prompts/tech-redesign.md, "Alerts"), from Today's bell and from Me: the inbox, newest first, each opening
// its job, marked read once seen; Send me, the kinds on; and, where the phone can show them and has not been allowed
// to, the way to turn notifications on.

import { Button } from "@maneman/ui/Button";
import { Card } from "@maneman/ui/Card";
import { dataChanged, useLoad } from "@maneman/ui/useLoad";
import { useEffect, useState } from "react";
import { api, type AlertSettings, type Alerts } from "../api.ts";
import { alerts as copy } from "../content.ts";
import { CardFrame } from "../frame/CardFrame.tsx";
import { Failed, Loading } from "../frame/States.tsx";
import { apiDate } from "../lib/when.ts";
import { AlertList, SendMe, type AlertKind } from "./AlertList.tsx";
import { linesOf } from "./lines.ts";
import { notificationsHere, turnOnNotifications, type OnThisPhone } from "./push.ts";
import { useSession } from "../session.ts";
import { typeLook } from "@maneman/ui/type";
import frame from "../frame/frame.module.css";
import styles from "./alerts.module.css";

export function AlertsScreen() {
  const [loaded, retry] = useLoad(api.alerts);
  return (
    <CardFrame title={copy.title} ground="page">
      <div className={frame.cards}>
        {loaded.state === "loaded" && <Inbox alerts={loaded.value} />}
        {loaded.state === "loading" && (
          <Card>
            <Loading shape="rows" />
          </Card>
        )}
        {loaded.state === "failed" && (
          <Card>
            <Failed message={copy.failed} retry={copy.retry} onRetry={retry} requestId={loaded.requestId} />
          </Card>
        )}
      </div>
    </CardFrame>
  );
}

function Inbox({ alerts }: { readonly alerts: Alerts }) {
  const lines = linesOf(alerts.alerts, apiDate());
  const [settings, setSettings] = useState<AlertSettings>(alerts.settings);
  const [failed, setFailed] = useState(false);
  const [sending, setSending] = useState<readonly AlertKind[]>([]);
  const { noNetwork } = useSession();
  const unread = alerts.alerts.some((alert) => !alert.read);

  // Seen, so read: the bell's count goes once the API has them as read.
  useEffect(() => {
    if (!unread) return;
    void api.alertsRead().then((answer) => {
      if (answer.ok) dataChanged();
    });
  }, [unread]);

  const toggle = async (kind: AlertKind) => {
    setSending((all) => [...all, kind]);
    const answer = await api.alertSettings({ [kind]: !settings[kind] });
    setSending((all) => all.filter((each) => each !== kind));
    setFailed(!answer.ok);
    // Its own alone: two switched at once may be answered in either order.
    if (answer.ok) setSettings((now) => ({ ...now, [kind]: answer.body[kind] }));
  };

  return (
    <>
      <Card>
        <AlertList lines={lines} />
      </Card>
      <Card>
        <SendMe
          on={settings}
          notice={{ leaveMinutes: alerts.leave_notice_min, dayAheadHour: alerts.day_ahead_hour }}
          onToggle={(kind) => void toggle(kind)}
          sending={sending}
          failed={failed}
          noNetwork={noNetwork}
        />
      </Card>
      {alerts.push_key !== null && <OnPhone pushKey={alerts.push_key} noNetwork={noNetwork} />}
    </>
  );
}

/** Whether this phone shows the alerts: the way to turn them on, or that the phone's settings block them. */
function OnPhone({ pushKey, noNetwork }: { readonly pushKey: string; readonly noNetwork: boolean }) {
  const [here, setHere] = useState<OnThisPhone>(notificationsHere);
  if (here === "unsupported" || here === "on") return null;
  const isOff = here !== "blocked";
  const off = here === "failed" ? copy.turnOnFailed : copy.phoneOff;
  return (
    <Card>
      <div className={styles.phone}>
        <p className={typeLook("secondary")} role={here === "failed" ? "alert" : undefined}>
          {isOff ? off : copy.blocked}
        </p>
        {isOff && (
          <Button
            variant="secondary"
            size="small"
            disabled={noNetwork}
            onClick={() => {
              void turnOnNotifications(pushKey).then(setHere);
            }}
          >
            {copy.turnOn}
          </Button>
        )}
      </div>
    </Card>
  );
}
