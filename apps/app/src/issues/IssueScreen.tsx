// One issue (design/client-redesign, the issue screen; docs/decisions/0259-the-issue-log.md): where it stands, what it
// is and when it was raised, the visit it is about, and its log, with what is still waited on. A report takes the
// client's update, their word that it is sorted, and, once resolved, its reopening, each into the same log; a grievance
// or a dispute is answered by its own process, so its page only reads.

import { CLIENT_ICONS } from "@maneman/brand/icons";
import { ListRow, ListRows } from "@maneman/ui/ListRow";
import { Loading } from "@maneman/ui/States";
import { Timeline, type TimelineItem, type TimelineTone } from "@maneman/ui/Timeline";
import { InlineMessage } from "@maneman/ui/InlineMessage";
import { SectionHead } from "@maneman/ui/SectionHead";
import { useLiveLoad, whenLoaded } from "@maneman/ui/useLoad";
import { dayTime } from "@maneman/web-kit/plain-date";
import { api, type Issue } from "../api.ts";
import { issues, profile, titles } from "../content.ts";
import { PageFailed } from "../frame/PageFailed.tsx";
import { Shell } from "../frame/Shell.tsx";
import { careHoursOf } from "../lib/counts.ts";
import { useSession } from "../session.ts";
import { IssueState, issueTitle } from "../visits/index.ts";
import { IssueActions } from "./IssueActions.tsx";
import { typeLook } from "@maneman/ui/type";
import styles from "./issue.module.css";

/** A line's dot: the client's own ringed, the end of it in green, everything of ours filled. */
function toneOf(kind: Issue["events"][number]["kind"]): TimelineTone {
  if (kind === "closed" || kind === "sorted") return "done";
  return kind === "you" ? "theirs" : "ours";
}

/** The log's lines, and the one still waited on while the issue is open. */
function logOf(issue: Issue, waiting: string | null): TimelineItem[] {
  const lines = issue.events.map((event, index): TimelineItem => ({
    key: String(index),
    when: dayTime(event.at),
    who: issues.who(event),
    text:
      event.kind === "ruled" && event.text !== null
        ? (issues.ruled[event.text] ?? event.text)
        : (event.text ?? undefined),
    tone: toneOf(event.kind),
  }));
  if (issue.state === "resolved") return lines;
  return [...lines, { key: "waiting", who: issues.page.waiting, text: waiting ?? undefined, tone: "waiting" }];
}

function IssueBody({ issue, onChanged }: { issue: Issue; onChanged: () => void }) {
  const { me } = useSession();
  const support = profile.support;
  const hours = careHoursOf(me);
  const waiting =
    hours === null
      ? null
      : support.hint(support.within(hours.first_reply), support.hours(hours.opens_minute, hours.closes_minute));
  // How many went with the report, where one of them had no answer: fewer here, and one did not come.
  const photosSent = Number(new URLSearchParams(window.location.search).get("photos") ?? 0);
  return (
    <div className={styles.page}>
      <IssueState state={issue.state} />
      <h2 className={typeLook("card", styles.title)}>{issueTitle(issue)}</h2>
      <p className={typeLook("secondary", styles.raised)}>{issues.raised(issue.reference, dayTime(issue.raised_at))}</p>
      {issue.visit_id !== null && (
        <ListRows>
          <ListRow icon={CLIENT_ICONS.calendar} title={issues.page.theVisit} to={`/visits/${issue.visit_id}`} />
        </ListRows>
      )}
      {issue.photos < photosSent && <InlineMessage tone="error">{issues.raise.photoFailed}</InlineMessage>}
      <section aria-labelledby="log">
        <SectionHead size="group" stands="plain" id="log" title={issues.page.log} />
        <Timeline items={logOf(issue, waiting)} />
      </section>
      {issue.reference !== null && <IssueActions issue={issue} reference={issue.reference} onChanged={onChanged} />}
    </div>
  );
}

/** What we answer meanwhile is read as the app comes back into view, and this often while it stays there. */
const READ_AGAIN_MS = 10 * 60_000;

export function IssueScreen({ id }: { id: string }) {
  const { loaded, refresh, retry } = useLiveLoad(api.problems, READ_AGAIN_MS);
  const found = (log: readonly Issue[]) => log.find((issue) => issue.reference === id || issue.id === id);
  const title = loaded.state === "loaded" ? (found(loaded.value.issues)?.reference ?? titles.issue) : titles.issue;
  return (
    <Shell header={{ kind: "back", title, to: "/visits/issues" }} tab={null}>
      {whenLoaded(loaded, {
        loading: <Loading />,
        failed: <PageFailed onRetry={retry} />,
        loaded: ({ issues: log }) => {
          const issue = found(log);
          return issue === undefined ? (
            <p className={typeLook("secondary", styles.none)}>{issues.page.notFound}</p>
          ) : (
            <IssueBody issue={issue} onChanged={refresh} />
          );
        },
      })}
    </Shell>
  );
}
