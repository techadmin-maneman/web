// The alerts under the bell (design/client-redesign, the notifications screen; docs/decisions/0255-client-alerts-and-
// push.md): today's, then the earlier ones, newest first, each with its icon and opening what it is about, a new one
// marked beside its title. Opening the inbox marks them
// read, so the bell clears; the ones that were new stay marked so while the page is open.

import { GLYPHS } from "@maneman/brand/icons";
import { Icon } from "@maneman/ui/Icon";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { EmptyState } from "@maneman/ui/EmptyState";
import { ListRow, ListRows } from "@maneman/ui/ListRow";
import { Loading } from "@maneman/ui/States";
import { textLinkLook } from "@maneman/ui/TextLink";
import { useLoad, whenLoaded } from "@maneman/ui/useLoad";
import { apiNow } from "@maneman/web-kit/clock";
import { clockOf, indiaDate, todayInIndia } from "@maneman/web-kit/dates";
import { dayTime } from "@maneman/web-kit/plain-date";
import { useEffect, useRef } from "react";
import { api, type ClientAlert as Alert } from "../api.ts";
import { alerts, alertWords, profile, titles } from "../content.ts";
import { PageFailed } from "../frame/PageFailed.tsx";
import { AppLink, Shell } from "../frame/Shell.tsx";
import { usage } from "../lib/usage.ts";
import { useSession } from "../session.ts";
import { alertIcon } from "./alert-icons.ts";
import { PhoneAlerts } from "./PhoneAlerts.tsx";
import { strong, typeLook } from "@maneman/ui/type";
import { classes } from "@maneman/ui/classes";
import styles from "./alerts.module.css";

/** "3:42 pm" today; "14 Nov, 3:42 pm" before. */
const stamp = (at: string, today: string) => (indiaDate(at) === today ? clockOf(at) : dayTime(at));

/** What an alert is about, a new one's mark held to its last word: on a narrow phone it never stands on a line alone. */
function Title({ words, read }: { words: string; read: boolean }) {
  if (read) return words;
  const last = words.lastIndexOf(" ") + 1;
  return (
    <>
      {words.slice(0, last)}
      <span className={styles.marked}>
        {words.slice(last)}
        <span className={styles.unread}>
          <VisuallyHidden>{`, ${alerts.unread}`}</VisuallyHidden>
        </span>
      </span>
    </>
  );
}

function Group({ label, list, today }: { label: string; list: readonly Alert[]; today: string }) {
  if (list.length === 0) return null;
  return (
    <section aria-label={label}>
      <h2 className={typeLook("secondary", classes(strong, styles.group))}>{label}</h2>
      <ListRows className={styles.rows}>
        {list.map((alert) => {
          const words = alertWords(alert);
          return (
            <ListRow
              key={alert.id}
              mark={
                <span className={styles.icon}>
                  <Icon d={alertIcon(alert.kind)} size="sm" />
                </span>
              }
              title={<Title words={words.title} read={alert.read} />}
              meta={
                <>
                  {words.line}
                  <span className={typeLook("caption", styles.when)}>{stamp(alert.at, today)}</span>
                </>
              }
              to={words.to}
            />
          );
        })}
      </ListRows>
    </section>
  );
}

function Inbox({ list, pushKey }: { list: readonly Alert[]; pushKey: string | null }) {
  const today = todayInIndia(apiNow());
  const whatsapp = (
    <p className={typeLook("caption", styles.note)}>
      <AppLink className={textLinkLook()} to="/profile/privacy">
        {alerts.privacy}
      </AppLink>
    </p>
  );
  // The empty state pads itself, as on every page; the rows run the column the page pads.
  return (
    <>
      <div className={styles.page}>
        <PhoneAlerts pushKey={pushKey} />
        <Group label={alerts.today} list={list.filter((alert) => indiaDate(alert.at) === today)} today={today} />
        <Group label={alerts.earlier} list={list.filter((alert) => indiaDate(alert.at) !== today)} today={today} />
      </div>
      {list.length === 0 && <EmptyState look="page" lines={alerts.none} icon={GLYPHS.bell} />}
      <div className={styles.page}>{whatsapp}</div>
    </>
  );
}

export function AlertsScreen() {
  const session = useSession();
  const refresh = useRef(session.refresh);
  refresh.current = session.refresh;
  const [loaded, retry] = useLoad(api.alerts);
  const opened = loaded.state === "loaded";
  useEffect(() => {
    if (!opened) return;
    usage({ name: "alert_opened" });
    void api.readAlerts().then((answer) => {
      // Home is read again, so the bell's count is the inbox's.
      if (answer.ok) refresh.current();
    });
  }, [opened]);
  return (
    <Shell header={{ kind: "back", title: titles.alerts, to: "/", label: profile.back }} tab={null}>
      {whenLoaded(loaded, {
        loading: <Loading />,
        failed: <PageFailed onRetry={retry} />,
        loaded: ({ alerts: list, push_key: pushKey }) => <Inbox list={list} pushKey={pushKey} />,
      })}
    </Shell>
  );
}
