// Activity: the audit log, read in the console by Admin's View (src/routes/ops/activity.ts). Every entry a sentence,
// newest first, a panel a day (./Entries.tsx), as the redesign draws it; a row's time opens what the log kept. Its
// filters live in the page's address (./filters.ts), so a client's whole record, linked from their History tab, opens
// already narrowed; what is shown can be downloaded as a file.

import { plainRange, plainDate } from "@maneman/web-kit/plain-date";
import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { Chip } from "@maneman/ui/Chip";
import { EmptyState } from "@maneman/ui/EmptyState";
import { Panel } from "@maneman/ui/Panel";
import { Checkbox } from "@maneman/ui/Field";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { Toolbar } from "@maneman/ui/Toolbar";
import { useLoad } from "@maneman/ui/useLoad";
import { apiNow } from "@maneman/web-kit/clock";
import { indiaDate, todayInIndia } from "@maneman/web-kit/dates";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { type ActivityEntry } from "../api.ts";
import { activity } from "../content/activity.ts";
import { PageActions, useHeaderSub } from "../frame/PageHead.tsx";
import { csvText } from "../lib/csv.ts";
import { saveFile } from "../lib/save-file.ts";
import { activityPath } from "../route.ts";
import styles from "./activity-screen.module.css";
import { activityApi } from "./activity-api.ts";
import { Entries } from "./Entries.tsx";
import { appliedOf, askedOf, filtersOf, narrows, withClient, type Filters } from "./filters.ts";
import { FindClient, Narrow } from "./Narrow.tsx";
import { csvRows } from "./sentence.ts";

const copy = activity;

interface Older {
  readonly entries: readonly ActivityEntry[];
  readonly next: string | null;
}

/** The days the entries shown cover, as the page's head says them: "Today", or "18 Nov to today". */
function daysOf(entries: readonly ActivityEntry[]): string {
  const today = todayInIndia(apiNow());
  const newest = entries.at(0);
  const oldest = entries.at(-1);
  if (newest === undefined || oldest === undefined) return copy.noDays;
  const [first, last] = [indiaDate(oldest.at), indiaDate(newest.at)];
  if (first === last) return first === today ? copy.today : plainDate(first);
  return last === today ? copy.untilToday(plainDate(first)) : copy.days(...plainRange(first, last));
}

/** The entries shown as a file, the sentence and what each row's details show. */
function DownloadCsv({ entries }: { entries: readonly ActivityEntry[] }) {
  const oldest = entries.at(-1);
  const newest = entries.at(0);
  if (oldest === undefined || newest === undefined) return null;
  return (
    <PageActions>
      <Button
        icon={ACTION_ICONS.download}
        variant="outline"
        size="small"
        onClick={() => {
          const file = copy.fileName(indiaDate(oldest.at), indiaDate(newest.at));
          saveFile(file, csvText(csvRows(entries)), "text/csv");
        }}
      >
        {copy.export}
      </Button>
    </PageActions>
  );
}

const NOTHING_MATCHES = <EmptyState look="panel" icon={ACTION_ICONS.search} line={copy.empty} />;

/**
 * The log as narrowed, a page at a time: older pages are added beneath as they are asked for. `empty` says there is
 * nothing, as fits where it stands; `onDays` makes it Activity's own, whose head says the days and offers
 * the file.
 */
function Log({
  filters,
  empty = NOTHING_MATCHES,
  onDays,
}: {
  filters: Filters;
  empty?: ReactNode;
  /** None where the entries did not come. */
  onDays?: (days: string | undefined) => void;
}) {
  const page = onDays !== undefined;
  const [loaded, retry] = useLoad(useCallback(() => activityApi.activity(askedOf(filters)), [filters]));
  const [older, setOlder] = useState<Older | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [olderFailed, setOlderFailed] = useState<{ requestId: string | null } | null>(null);
  const entries = loaded.state === "loaded" ? [...loaded.value.entries, ...(older?.entries ?? [])] : [];
  const days = loaded.state === "loaded" ? daysOf(entries) : undefined;
  const reading = loaded.state === "loading";
  useEffect(() => {
    if (!reading) onDays?.(days);
  }, [days, reading, onDays]);
  if (loaded.state === "loading") return <PanelLoading />;
  if (loaded.state === "failed") return <PanelFailed onRetry={retry} requestId={loaded.requestId} />;

  const next = older === null ? loaded.value.next_cursor : older.next;
  const showOlder = async (cursor: string) => {
    setLoadingOlder(true);
    const answer = await activityApi.activity(askedOf(filters, cursor));
    setLoadingOlder(false);
    setOlderFailed(answer.ok ? null : { requestId: answer.requestId });
    if (!answer.ok) return;
    setOlder({ entries: [...(older?.entries ?? []), ...answer.body.entries], next: answer.body.next_cursor });
  };
  if (entries.length === 0 && !page) return empty;
  if (entries.length === 0) {
    return (
      <Panel titleId="activity" title={copy.title}>
        {empty}
      </Panel>
    );
  }
  return (
    <>
      {page && <DownloadCsv entries={entries} />}
      <Entries entries={entries} within={!page} />
      {olderFailed !== null && next !== null && (
        <PanelFailed onRetry={() => void showOlder(next)} requestId={olderFailed.requestId} />
      )}
      {next !== null && (
        <Button
          icon={ACTION_ICONS.chevronDown}
          variant="outline"
          size="small"
          className={page ? styles.older : styles.olderWithin}
          busy={loadingOlder}
          onClick={() => void showOlder(next)}
        >
          {loadingOlder ? copy.loadingOlder : copy.older}
        </Button>
      )}
    </>
  );
}

/** What was done on one client's record and by them, the latest first, narrowed as Activity is: their History tab. */
export function RecordActivity({ person }: { person: string }) {
  const [chosen, setChosen] = useState<Filters>({});
  const filters = useMemo(() => ({ ...chosen, person }), [chosen, person]);
  return (
    <div className={styles.log}>
      <Toolbar label={copy.filters.label} className={styles.barWithin}>
        <Narrow filters={chosen} onApply={setChosen} />
      </Toolbar>
      <Log
        key={activityPath(filters)}
        filters={filters}
        empty={narrows(chosen) ? NOTHING_MATCHES : <EmptyState look="panel" line={copy.recordEmpty} />}
      />
    </div>
  );
}

/** The client picked, and what a link narrowed the log to, a chip each with its way off. */
function Applied({ filters, onApply }: { filters: Filters; onApply: (filters: Filters) => void }) {
  return appliedOf(filters).map(({ name, words }) => (
    <Chip
      key={name}
      removeLabel={copy.filters.remove(words)}
      onRemove={() => {
        onApply({ ...filters, [name]: undefined });
      }}
    >
      {words}
    </Chip>
  ));
}

export function ActivityScreen() {
  const [filters, setFilters] = useState(() => filtersOf(window.location.search));
  // Kept while the log reads again, so the head holds its line and the bar its place.
  const [days, setDays] = useState<string>();
  useHeaderSub(days);
  const apply = (next: Filters, state: unknown = window.history.state) => {
    // The same filters again read nothing again.
    if (activityPath(next) === activityPath(filters)) return;
    window.history.replaceState(state, "", activityPath(next));
    setFilters(next);
  };
  return (
    <div className={styles.log}>
      <Toolbar label={copy.filters.label}>
        <FindClient
          onPick={(client) => {
            apply({ ...filters, person: client.id }, withClient(client));
          }}
        />
        <Narrow filters={filters} onApply={apply}>
          <Applied filters={filters} onApply={apply} />
        </Narrow>
        <Checkbox
          label={copy.filters.reads}
          checked={filters.reads === "include"}
          onChange={(event) => {
            apply({ ...filters, reads: event.target.checked ? "include" : undefined });
          }}
        />
      </Toolbar>
      <Log key={activityPath(filters)} filters={filters} onDays={setDays} />
    </div>
  );
}
