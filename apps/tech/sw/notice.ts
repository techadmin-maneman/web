// What a push shows on the lock screen (./sw.ts): each alert not yet read, written within the hour a push could still
// bring it and not shown before, a notification each, in words that name no client, since a locked phone is seen by
// others; a job on another day says which. An alert older, whose push this phone missed, waits in the inbox unshown.
// Navigate and Open job where the alert is about a job; a tap opens the job, the day ahead's day, Kit or the inbox. Its
// own words, not the app's (../src/content.ts): the worker is built as one file and shares no module with the app.

/** The alert as GET /api/tech/alerts gives it, the parts a notification reads. */
export interface PushedAlert {
  readonly id: string;
  readonly kind:
    | "time_to_leave"
    | "day_ahead"
    | "job_moved"
    | "job_cancelled"
    | "job_reassigned"
    | "running_over"
    | keyof typeof OF_THE_KIT;
  readonly read: boolean;
  readonly sent_at: string;
  readonly job_id: string | null;
  readonly date: string | null;
  readonly type: "consultation" | "first_fit" | "service" | "replacement" | null;
  readonly sector: string | null;
  readonly starts_at: string | null;
  readonly was_starts_at: string | null;
  readonly leave_by: string | null;
  readonly drive_minutes: number | null;
  readonly finish_by: string | null;
  readonly jobs: number | null;
  readonly navigate: string | null;
}

export interface Notice {
  readonly title: string;
  readonly body: string;
  /** One notification an alert: a second push for it replaces the first. */
  readonly tag: string;
  /** The app's page a tap opens. */
  readonly open: string;
  readonly navigate: string | null;
}

const KINDS = {
  consultation: "demo",
  first_fit: "first fit",
  service: "service visit",
  replacement: "replacement",
};

/** The kit's own alerts, which open it. */
const OF_THE_KIT = {
  kit_sent: "Your kit is on its way",
  items_sent: "Items are on their way",
  request_declined: "Ops declined your request",
};

export const WORDS = {
  unread: { title: "New alert", body: "" },
  navigate: "Navigate",
  openJob: "Open job",
} as const;

const MINUTE_MS = 60_000;
/**
 * How old an alert can be when its push arrives (src/policy/tech-alerts.ts, PUSH_TTL_SECONDS): the cron pushes an
 * alert up to 30 minutes after it was written, and the push lives 30 minutes more. An alert older than both is one
 * whose push this phone missed.
 */
const FRESH_MS = 2 * 30 * MINUTE_MS;
const DAY_MS = 24 * 60 * MINUTE_MS;
const INDIA_MS = (5 * 60 + 30) * MINUTE_MS;
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** An instant on India's clock, read as UTC. */
const inIndia = (instant: number): Date => new Date(instant + INDIA_MS);
const dayOf = (instant: number): string => inIndia(instant).toISOString().slice(0, 10);

/** "9:30 am", "4:00 pm": an instant on India's clock. */
function clock(instant: number): string {
  const india = inIndia(instant);
  const hours = india.getUTCHours();
  const minutes = india.getUTCMinutes();
  const hour = hours % 12 === 0 ? 12 : hours % 12;
  return `${String(hour)}:${String(minutes).padStart(2, "0")} ${hours < 12 ? "am" : "pm"}`;
}

/** "4:00 pm" today, "tomorrow 4:00 pm", or "Thu 12 Nov, 4:00 pm": when, with the day where it is not today. */
function at(instant: string | null, now: number): string {
  if (instant === null) return "";
  const when = Date.parse(instant);
  if (dayOf(when) === dayOf(now)) return clock(when);
  if (dayOf(when) === dayOf(now + DAY_MS)) return `tomorrow ${clock(when)}`;
  const india = inIndia(when);
  const day = `${WEEKDAYS[india.getUTCDay()] ?? ""} ${String(india.getUTCDate())} ${MONTHS[india.getUTCMonth()] ?? ""}`;
  return `${day}, ${clock(when)}`;
}

const joined = (...parts: readonly (string | null)[]): string =>
  parts.filter((part) => part !== null && part !== "").join(" · ");

/** "11:30 am service visit", or "tomorrow 11:30 am service visit". */
const job = (alert: PushedAlert, now: number): string =>
  `${at(alert.starts_at, now)} ${alert.type === null ? "job" : KINDS[alert.type]}`.trim();

/** "Leave in 7 min" as the notification is shown, or "Time to leave" once the time has come. */
function leaveWords(alert: PushedAlert, now: number): string {
  const left = Math.round((Date.parse(alert.leave_by ?? "") - now) / MINUTE_MS);
  return Number.isFinite(left) && left > 0 ? `Leave in ${String(left)} min` : "Time to leave";
}

function wordsOf(alert: PushedAlert, now: number): { title: string; body: string } {
  switch (alert.kind) {
    case "time_to_leave":
      return { title: leaveWords(alert, now), body: joined(job(alert, now), alert.sector) };
    case "running_over":
      return {
        title: `Running over · finish by ${at(alert.finish_by, now)}`,
        body: joined(`for the ${job(alert, now)}`, alert.sector),
      };
    case "job_moved":
      return {
        title: `A job moved to ${at(alert.starts_at, now)}`,
        body: joined(alert.sector, `was ${at(alert.was_starts_at, now)}`),
      };
    case "job_cancelled":
      return { title: "A job was cancelled", body: job(alert, now) };
    case "job_reassigned":
      return { title: "A job went to another technician", body: job(alert, now) };
    case "day_ahead":
      return {
        title: `${alert.date === dayOf(now) ? "Today" : "Tomorrow"}: ${String(alert.jobs ?? 0)} ${alert.jobs === 1 ? "job" : "jobs"} from ${clock(Date.parse(alert.starts_at ?? ""))}`,
        body: alert.sector === null ? "" : `First in ${alert.sector}`,
      };
    case "kit_sent":
    case "items_sent":
    case "request_declined":
      return { title: OF_THE_KIT[alert.kind], body: "" };
  }
}

/** Whether the alert says its visit is no longer theirs to do. */
const isGone = ({ kind }: PushedAlert): boolean => kind === "job_cancelled" || kind === "job_reassigned";

/** The page a tap on the alert opens: its job while the job is the technician's, its day, the kit, or the inbox. */
function pageOf(alert: PushedAlert): string {
  if (alert.kind in OF_THE_KIT) return "/kit";
  if (alert.kind === "day_ahead" && alert.date !== null) return `/week/${alert.date}`;
  return alert.job_id === null || isGone(alert) ? "/alerts" : `/jobs/${alert.job_id}`;
}

/** The pages of the visits whose newest alert says they were cancelled or went to another; the API's list is newest first. */
export function pagesGone(alerts: readonly PushedAlert[]): ReadonlySet<string> {
  const newest = new Map<string, PushedAlert>();
  for (const alert of alerts) if (alert.job_id !== null && !newest.has(alert.job_id)) newest.set(alert.job_id, alert);
  return new Set([...newest].filter(([, alert]) => isGone(alert)).map(([id]) => `/jobs/${id}`));
}

/** A notification on the lock screen, the parts read here: only the worker's own types name it whole. */
interface Shown {
  readonly data: unknown;
  readonly close: () => void;
}

/** Closes each notification shown that opens one of these pages. */
export async function closeShown(
  registration: { readonly getNotifications: () => Promise<readonly Shown[]> },
  pages: ReadonlySet<string>,
): Promise<void> {
  if (pages.size === 0) return;
  for (const shown of await registration.getNotifications()) {
    const data = shown.data as { readonly open?: string } | null;
    if (data?.open !== undefined && pages.has(data.open)) shown.close();
  }
}

const noticeFor = (alert: PushedAlert, now: number): Notice => ({
  ...wordsOf(alert, now),
  tag: alert.id,
  open: pageOf(alert),
  navigate: alert.navigate,
});

/**
 * The notifications a push shows, newest first: each alert not yet read, written within the hour a push could still
 * bring it, and not shown before, but none that opens a visit since gone. A push must show one, so with none new the newest such alert is shown again in its place, or, where none
 * could be read, the one that says to open the app. `noted` is every alert to remember as shown: those shown, and those
 * too old to show, whose push this phone missed.
 */
export function noticesOf(
  alerts: readonly PushedAlert[] | null,
  shown: ReadonlySet<string>,
  now: number,
): { readonly notices: Notice[]; readonly noted: string[] } {
  const gone = pagesGone(alerts ?? []);
  const unread = (alerts ?? []).filter((alert) => !alert.read && !gone.has(pageOf(alert)));
  const fresh = unread.filter((alert) => now - Date.parse(alert.sent_at) <= FRESH_MS);
  const stale = unread.filter((alert) => !fresh.includes(alert)).map((alert) => alert.id);
  const fresher = fresh.filter((alert) => !shown.has(alert.id));
  if (fresher.length > 0) {
    return { notices: fresher.map((alert) => noticeFor(alert, now)), noted: [...fresher.map((a) => a.id), ...stale] };
  }
  const [newest] = fresh;
  const notices =
    newest === undefined
      ? [{ ...WORDS.unread, tag: "alerts", open: "/alerts", navigate: null }]
      : [noticeFor(newest, now)];
  return { notices, noted: stale };
}
