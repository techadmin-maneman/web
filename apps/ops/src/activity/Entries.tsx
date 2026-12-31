// Activity's entries as sentences, a panel a day, the newest first: who, what they did and the record, each name a
// link where the console has a page for it. A line opens what the log kept: the call, the IDs, the codes. On a
// client's History tab they run on a thread of dots, as the redesign's Activity card draws them.

import { Badge } from "@maneman/ui/Badge";
import { DescriptionList } from "@maneman/ui/DescriptionList";
import { Drawer } from "@maneman/ui/Drawer";
import { Initials } from "@maneman/ui/Initials";
import { ListRow, ListRows } from "@maneman/ui/ListRow";
import { Panel } from "@maneman/ui/Panel";
import { TextButton, textLinkLook } from "@maneman/ui/TextLink";
import { apiNow } from "@maneman/web-kit/clock";
import { addDays, clockOf, indiaDate, todayInIndia, weekdayDate } from "@maneman/web-kit/dates";
import { Timeline, type TimelineItem } from "@maneman/ui/Timeline";
import { dayTime } from "@maneman/web-kit/plain-date";
import { useState, type ReactNode } from "react";
import type { ActivityEntry } from "../api.ts";
import { activity } from "../content/activity.ts";
import { OpsLink } from "../frame/Shell.tsx";
import { clientPath, dispatchPath, technicianPath } from "../route.ts";
import { recordNamed, type Named } from "./record-names.ts";
import { actionWords, routeOf, sentenceOf } from "./sentence.ts";
import { typeLook } from "@maneman/ui/type";
import styles from "./activity-screen.module.css";
import { STATE_TONES } from "../lib/state-tones.ts";

const copy = activity;

function pageOf(opens: Named["opens"]): string | null {
  if (opens === null) return null;
  if (opens.kind === "client") return clientPath(opens.id, "visits");
  if (opens.kind === "visit") return dispatchPath({ visit: opens.id });
  return technicianPath(opens.id);
}

/** A name, a link where it has a page: in a sentence at the line's own height, on its own a whole target. */
function Name({ named, inline = false }: { named: Named; inline?: boolean }) {
  const page = pageOf(named.opens);
  if (page === null) return named.words;
  return (
    <OpsLink to={page} className={inline ? textLinkLook({ inline: true }) : undefined}>
      {named.words}
    </OpsLink>
  );
}

/** Whose initials a row draws: a member of staff's from the name in their address, "FK" for farah.khan@…. */
const initialsName = (who: string) => who.split("@")[0]?.replace(/[._-]+/g, " ") ?? who;

/** What was done, in a sentence: who, what and the record, each name a link where it has a page. */
function Sentence({ entry }: { entry: ActivityEntry }) {
  const sentence = sentenceOf(entry);
  return (
    <span className={styles.sentence}>
      <span className={styles.who}>
        <Name named={sentence.who} inline />
      </span>{" "}
      {sentence.before}
      {sentence.named !== null && <Name named={sentence.named} inline />}
      {sentence.after}
      {sentence.refused && (
        <>
          {/* A space the line may break at, so the badge starts a second line at its edge. */}
          {" "}
          <Badge tone={STATE_TONES.activity.refused}>{copy.columns.refused}</Badge>
        </>
      )}
    </span>
  );
}

function Entry({ entry, onOpen }: { entry: ActivityEntry; onOpen: () => void }) {
  const clock = clockOf(entry.at);
  return (
    <ListRow
      mark={<Initials name={initialsName(sentenceOf(entry).who.words)} small />}
      wrap
      opensAtEnd
      title={<Sentence entry={entry} />}
      end={
        <TextButton tone="muted" quiet data-opener="" aria-label={copy.details(clock)} onClick={onOpen}>
          {clock}
        </TextButton>
      }
    />
  );
}

/** The record an entry touched, by its kind and its name, the name a link where the console has a page for it. */
function Record({ entry, kind }: { entry: ActivityEntry; kind: string }) {
  const named = recordNamed(entry);
  if (named === null) return kind;
  return (
    <>
      {kind} · <Name named={named} />
    </>
  );
}

/** What kind of person acted, and their ID unless it is the name shown already, as a member of staff's address is. */
function whoTheyAre(actor: ActivityEntry["actor"], shown: string): string {
  const kind = copy.actors[actor.kind];
  return actor.id === shown ? kind : `${kind} · ${actor.id}`;
}

/** What the log kept besides the call: IDs, counts and codes, each by its name. */
function keptOf(detail: ActivityEntry["detail"]): string | null {
  if (detail === null) return null;
  const kept = Object.entries(detail)
    .filter(([name]) => !["method", "route", "path", "refused"].includes(name))
    .map(([name, value]) => `${name}: ${typeof value === "string" ? value : JSON.stringify(value)}`);
  return kept.length === 0 ? null : kept.join(" · ");
}

/** What the log kept of one entry, in full: when, who and from where, the action and the call, the record. */
function Details({ entry, onClose }: { entry: ActivityEntry; onClose: () => void }) {
  const columns = copy.columns;
  const call = routeOf(entry.detail);
  const kept = keptOf(entry.detail);
  const path = typeof entry.detail?.path === "string" ? entry.detail.path : null;
  const { subject } = entry;
  const code = (words: string) => <code className={typeLook("secondary", styles.call)}>{words}</code>;
  const items = [
    { term: columns.when, details: dayTime(entry.at) },
    {
      term: columns.who,
      details: (
        <span className={styles.wraps}>
          <Name named={sentenceOf(entry).who} />
        </span>
      ),
    },
    {
      term: columns.whoIs,
      details: <span className={styles.wraps}>{whoTheyAre(entry.actor, sentenceOf(entry).who.words)}</span>,
    },
    { term: columns.from, details: copy.surfaces[entry.surface] },
    { term: columns.action, details: actionWords(entry.action) },
    ...(call === null ? [] : [{ term: columns.call, details: code(`${call.method} ${call.route}`) }]),
    ...(path === null ? [] : [{ term: columns.path, details: code(path) }]),
    ...(subject === null
      ? []
      : [
          { term: columns.record, details: <Record entry={entry} kind={copy.kinds[subject.kind] ?? subject.kind} /> },
          { term: columns.recordId, details: code(subject.id) },
        ]),
    ...(kept === null ? [] : [{ term: copy.kept, details: code(kept) }]),
    ...(entry.detail?.refused === undefined ? [] : [{ term: columns.refused, details: copy.yes }]),
  ];
  return (
    <Drawer title={copy.detailsTitle} onClose={onClose}>
      <DescriptionList items={items} />
    </Drawer>
  );
}

/** A day's heading: today, yesterday, or the day itself. */
function dayWords(day: string, today: string): string {
  if (day === today) return copy.today;
  if (day === addDays(today, -1)) return copy.yesterday;
  return weekdayDate(day);
}

/** A day's entries, in a panel of their own on Activity's page. */
function Day({ day, title, children }: { day: string; title: string; children: ReactNode }) {
  return (
    <Panel titleId={`activity-${day}`} title={title}>
      {children}
    </Panel>
  );
}

/**
 * A record's entries on a thread of dots, newest first: what was done, then when, each opening what was kept. The
 * client's own lines are ringed, ours filled.
 */
function Thread({ entries, onOpen }: { entries: readonly ActivityEntry[]; onOpen: (entry: ActivityEntry) => void }) {
  const today = todayInIndia(apiNow());
  const items = entries.map((entry): TimelineItem => {
    const when = copy.when(dayWords(indiaDate(entry.at), today), clockOf(entry.at));
    return {
      key: String(entry.id),
      tone: entry.actor.kind === "client" ? "theirs" : "ours",
      opens: true,
      who: <Sentence entry={entry} />,
      text: (
        <TextButton
          tone="muted"
          quiet
          data-opener=""
          className={typeLook("secondary")}
          aria-label={copy.details(when)}
          onClick={() => {
            onOpen(entry);
          }}
        >
          {when}
        </TextButton>
      ),
    };
  });
  return <Timeline items={items} className={styles.thread} />;
}

/** A day's entries in a panel of their own on Activity's page; `within` a record, on one thread of dots. */
export function Entries({ entries, within = false }: { entries: readonly ActivityEntry[]; within?: boolean }) {
  const [open, setOpen] = useState<ActivityEntry | null>(null);
  const today = todayInIndia(apiNow());
  const days = new Map<string, ActivityEntry[]>();
  for (const entry of entries) {
    const day = indiaDate(entry.at);
    days.set(day, [...(days.get(day) ?? []), entry]);
  }
  return (
    <>
      {within ? (
        <Thread entries={entries} onOpen={setOpen} />
      ) : (
        [...days].map(([day, theirs]) => (
          <Day key={day} day={day} title={dayWords(day, today)}>
            <ListRows inPanel>
              {theirs.map((entry) => (
                <Entry
                  key={entry.id}
                  entry={entry}
                  onOpen={() => {
                    setOpen(entry);
                  }}
                />
              ))}
            </ListRows>
          </Day>
        ))
      )}
      {open !== null && (
        <Details
          entry={open}
          onClose={() => {
            setOpen(null);
          }}
        />
      )}
    </>
  );
}
