// What each kind of call achieves, week by week (docs/decisions/0465-calls-reviewed.md): Monday to Sunday in India, every
// figure read from the calls behind it (./calls-counted.ts).

import { addDays, indiaDate, weekdayOf } from "../../lib/india-time.ts";
import { worstKind } from "../../policy/call-reviews.ts";
import { changesBetween, workedWhen, type KindChange } from "../../policy/call-kinds.ts";
import { callKind, listCallKinds, newestOf, versionShapes, type CallKind, type KindVersion } from "./call-kinds.ts";
import { COUNTED, PLACED_BEFORE, type TeamSeen } from "./calls-counted.ts";

/** The Monday of a day's week. */
export const weekOf = (date: string): string => addDays(date, -((weekdayOf(date) + 6) % 7));
export const thisWeek = (now: Date): string => weekOf(indiaDate(now));

const MONDAY = "date(placed_on, '-' || ((strftime('%w', placed_on) + 6) % 7) || ' days')";

/** How often calls came to one answer that says they worked, of those answered on a version it was chosen in. */
interface Worked {
  /** That answer in words. */
  readonly when: string;
  readonly yes: number;
  readonly of: number;
}
export interface Figures {
  readonly placed: number;
  readonly answered: number;
  /** By each answer chosen, the newest first; none where no version its calls went on has one. */
  readonly worked: Worked[];
  /** The average to 100, of the calls that were scored; null for none. */
  readonly score: number | null;
  readonly scored: number;
  readonly broken: number;
  readonly low_waiting: number;
  /** In US cents; null where the provider told none. */
  readonly cost_cents: number | null;
}
interface WeekRow extends Figures {
  readonly kind_id: string;
  readonly week: string;
}

/** The calls seen from one Monday up to another. */
interface Days {
  readonly seen: readonly TeamSeen[];
  readonly from: string;
  readonly to: string;
}

interface WorkedRow {
  readonly kind_id: string;
  readonly version: number;
  readonly week: string;
  readonly yes: number;
  readonly of: number;
}
/**
 * Those that worked, each week's by the answer chosen in the version each call went on. An answer goes by the name its
 * newest version here has for it, so that one renamed is one line and not two.
 */
async function workedIn(db: D1Database, rows: readonly WorkedRow[]) {
  const versions = [
    ...new Map(rows.map(({ kind_id: kind, version }) => [`${kind} ${String(version)}`, { kind, version }])).values(),
  ];
  const chosen = new Map<string, string>();
  const names = new Map<string, string>();
  const shapes = await versionShapes(db, versions);
  for (const { kind, version, shape } of shapes.toSorted((one, other) => other.version - one.version)) {
    const when = workedWhen(shape);
    if (when === null) continue;
    const answer = `${kind} ${JSON.stringify(shape.worked)}`;
    if (!names.has(answer)) names.set(answer, when);
    chosen.set(`${kind} ${String(version)}`, names.get(answer) ?? when);
  }
  return (kind: string, week: string): Worked[] => {
    const lines = new Map<string, Worked>();
    for (const row of rows) {
      const when = chosen.get(`${kind} ${String(row.version)}`);
      if (row.kind_id !== kind || row.week !== week || when === undefined) continue;
      const { yes, of } = lines.get(when) ?? { yes: 0, of: 0 };
      lines.set(when, { when, yes: yes + row.yes, of: of + row.of });
    }
    return [...lines.values()];
  };
}

/** The figures of each kind in each week of the days given. */
async function figuresOf(db: D1Database, { seen, from, to }: Days): Promise<WeekRow[]> {
  const bound = [JSON.stringify(seen), from, to];
  const [figures, chosen] = await db.batch<Omit<WeekRow, "worked"> | WorkedRow>([
    db
      .prepare(
        `WITH ${COUNTED} SELECT kind_id, ${MONDAY} AS week, COUNT(*) AS placed, SUM(answered) AS answered,
         CAST(ROUND(AVG(score)) AS INTEGER) AS score, COUNT(score) AS scored,
         SUM(broken > 0) AS broken, SUM(low_waiting) AS low_waiting, SUM(cost_cents) AS cost_cents
       FROM counted GROUP BY kind_id, week`,
      )
      .bind(...bound),
    db
      .prepare(
        `WITH ${COUNTED} SELECT kind_id, kind_version AS version, ${MONDAY} AS week, SUM(worked) AS yes, SUM(answered) AS of
         FROM counted WHERE worked IS NOT NULL GROUP BY kind_id, kind_version, week ORDER BY kind_version DESC`,
      )
      .bind(...bound),
  ]);
  const worked = await workedIn(db, (chosen?.results ?? []) as WorkedRow[]);
  return ((figures?.results ?? []) as Omit<WeekRow, "worked">[]).map((row) => ({
    ...row,
    worked: worked(row.kind_id, row.week),
  }));
}

/** How often a line of a kind's scorecard was a yes, of the calls it could be told on. */
interface LineCount {
  readonly key: string;
  readonly question: string;
  readonly yes: number;
  readonly lost: number;
  readonly known: number;
}

interface LineRow extends Omit<LineCount, "question"> {
  readonly week: string;
  readonly points: number;
  readonly question: string | null;
}
/** Each line of a kind's calls in each week, as its newest version there asked it, the one that cost most first. */
async function linesOf(db: D1Database, kind: string, { seen, from, to }: Days) {
  const { results } = await db
    .prepare(
      `WITH ${COUNTED}, lined AS (
         SELECT ${MONDAY} AS week, l.key AS key, MAX(n.kind_version) AS version, SUM(l.value = 'yes') AS yes,
           SUM(l.value IN ('partly', 'no')) AS lost, COUNT(*) AS known,
           SUM(CASE l.value WHEN 'no' THEN 2 WHEN 'partly' THEN 1 ELSE 0 END) AS points
         FROM counted n, json_each(n.lines) l WHERE n.kind_id = ?4 AND l.value <> 'not_known' GROUP BY week, l.key)
       SELECT d.week, d.key, d.yes, d.lost, d.known, d.points,
         (SELECT q.value ->> '$.question' FROM call_kind_versions v, json_each(v.shape, '$.scorecard') q
            WHERE v.kind_id = ?4 AND v.version = d.version AND q.value ->> '$.key' = d.key) AS question
       FROM lined d ORDER BY d.points DESC, d.key`,
    )
    .bind(JSON.stringify(seen), from, to, kind)
    .all<LineRow>();
  return results;
}

/** Whether any call of each kind was placed before a day. */
async function kindsBefore(db: D1Database, seen: readonly TeamSeen[], day: string): Promise<ReadonlySet<string>> {
  const { results } = await db
    .prepare(`SELECT k.id AS kind_id FROM call_kinds k WHERE ${PLACED_BEFORE}`)
    .bind(JSON.stringify(seen), day)
    .all<{ kind_id: string }>();
  return new Set(results.map(({ kind_id }) => kind_id));
}

export interface KindInWeek extends Figures {
  readonly id: string;
  readonly name: string;
  readonly low_below: number;
  readonly was: Figures | null;
  /** Whether it had no call before this week. */
  readonly is_first: boolean;
}

/** What a kind goes by now: the version its calls go on, else its draft. */
const shapeNow = (kind: CallKind) => (kind.live ?? newestOf(kind)).shape;
const figuresIn = ({ kind_id: _, week: __, ...figures }: WeekRow): Figures => figures;

export interface Sentence {
  readonly kind: string;
  readonly name: string;
  readonly score: number;
  readonly was: number | null;
  readonly is_first: boolean;
  readonly line: Pick<LineCount, "question" | "lost" | "known"> | null;
  readonly low_waiting: number;
}

/** A week of every kind seen that had a call in it, by name, each beside the week before, and the sentence above them. */
export async function callWeek(
  db: D1Database,
  seen: readonly TeamSeen[],
  { week, now }: { readonly week: string; readonly now: Date },
): Promise<{ readonly kinds: readonly KindInWeek[]; readonly sentence: Sentence | null }> {
  const [kinds, rows, before] = await Promise.all([
    listCallKinds(db),
    figuresOf(db, { seen, from: addDays(week, -7), to: addDays(week, 7) }),
    kindsBefore(db, seen, week),
  ]);
  const inWeek = kinds
    .flatMap((kind): KindInWeek[] => {
      const own = rows.filter(({ kind_id }) => kind_id === kind.id);
      const now = own.find((row) => row.week === week);
      if (now === undefined) return [];
      const was = own.find((row) => row.week !== week);
      return [
        {
          ...{ id: kind.id, name: kind.name, low_below: shapeNow(kind).low_below },
          ...{ ...figuresIn(now), was: was === undefined ? null : figuresIn(was), is_first: !before.has(kind.id) },
        },
      ];
    })
    .toSorted((one, other) => one.name.localeCompare(other.name));
  // A week not over yet is not beside a whole one.
  const worst =
    week === thisWeek(now) ? null : worstKind(inWeek.map((kind) => ({ ...kind, was: kind.was?.score ?? null })));
  if (typeof worst?.score !== "number") return { kinds: inWeek, sentence: null };
  const [line] = await linesOf(db, worst.id, { seen, from: week, to: addDays(week, 7) });
  const { id, name, score, was, is_first, low_waiting } = worst;
  return {
    kinds: inWeek,
    sentence: {
      ...{ kind: id, name, score, was, is_first, low_waiting },
      line: line === undefined ? null : lossOf(line),
    },
  };
}

/** How often a line lost points; null where it lost none. */
const lossOf = ({ question, lost, known }: LineRow): Sentence["line"] =>
  question === null || lost === 0 ? null : { question, lost, known };

const WEEKS_SHOWN = 8;

/** One kind over the eight weeks up to one: its figures, each week's score, what was approved meanwhile, and its lines. */
export async function kindWeeks(
  db: D1Database,
  seen: readonly TeamSeen[],
  { id, week }: { readonly id: string; readonly week: string },
) {
  const kind = await callKind(db, id);
  if (kind === null || !seen.some(({ team }) => team === kind.team)) return null;
  const from = addDays(week, -7 * (WEEKS_SHOWN - 1));
  const to = addDays(week, 7);
  const [rows, lines, before] = await Promise.all([
    figuresOf(db, { seen, from, to }),
    linesOf(db, id, { seen, from: addDays(week, -7), to }),
    kindsBefore(db, seen, week),
  ]);
  const own = rows.filter(({ kind_id }) => kind_id === id);
  const of = (monday: string) => own.find((row) => row.week === monday);
  const [now, was] = [of(week), of(addDays(week, -7))];
  const countOf = (monday: string, key: string) => lines.find((line) => line.week === monday && line.key === key);
  return {
    ...{ id, name: kind.name, low_below: shapeNow(kind).low_below, is_first: !before.has(id) },
    figures: now === undefined ? null : figuresIn(now),
    was: was === undefined ? null : figuresIn(was),
    weeks: Array.from({ length: WEEKS_SHOWN }, (_, nth) => addDays(from, 7 * nth)).map((monday) => ({
      week: monday,
      score: of(monday)?.score ?? null,
      answered: of(monday)?.answered ?? 0,
    })),
    approved: approvals(kind.versions, from, to),
    lines: shapeNow(kind)
      .scorecard.map(({ key, question }) => ({
        question,
        now: countOf(week, key),
        was: countOf(addDays(week, -7), key),
      }))
      .toSorted((one, other) => shareOf(one.now) - shareOf(other.now))
      .map(({ question, now: is, was: were }) => ({
        question,
        yes: is?.yes ?? 0,
        known: is?.known ?? 0,
        was: were === undefined ? null : { yes: were.yes, known: were.known },
      })),
  };
}
const shareOf = (line: LineRow | undefined): number => (line === undefined ? 1 : line.yes / line.known);

/** Each version approved in the days given, oldest first, and what it changed of the one before. */
function approvals(
  versions: readonly KindVersion[],
  from: string,
  to: string,
): { on: string; by: string; changes: KindChange[] }[] {
  const approved = versions.filter(({ approved: by }) => by !== null);
  return approved
    .flatMap(({ approved: did, shape }, nth) => {
      const on = did === null ? null : indiaDate(new Date(did.at));
      if (did === null || on === null || on < from || on >= to) return [];
      const last = approved[nth + 1];
      return [{ on, by: did.by, changes: last === undefined ? [] : changesBetween(last.shape, shape) }];
    })
    .toReversed();
}
