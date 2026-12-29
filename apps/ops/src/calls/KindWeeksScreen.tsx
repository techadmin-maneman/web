// One kind of AI call over the eight weeks up to one (docs/decisions/0465-calls-reviewed.md): the week's figures beside
// the week before, its score as it went with what was approved meanwhile, and its scorecard, the worst line first.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { classes } from "@maneman/ui/classes";
import { EmptyState } from "@maneman/ui/EmptyState";
import { LineChart } from "@maneman/ui/LineChart";
import { NoValue } from "@maneman/ui/NoValue";
import { Panel } from "@maneman/ui/Panel";
import { PanelFailed, PanelLoading, PanelMissing } from "@maneman/ui/States";
import { StatTile, StatTiles } from "@maneman/ui/StatTile";
import { RowHead, Table, TableScroll } from "@maneman/ui/Table";
import { strong, typeLook } from "@maneman/ui/type";
import { useCallback, useMemo, useState } from "react";
import { callKinds } from "../content/call-kinds.ts";
import { callWeeks as copy } from "../content/call-weeks.ts";
import { useRecordHead, useRecordTitle } from "../frame/PageHead.tsx";
import { useCity } from "../lib/city.ts";
import { changeWords } from "../lib/kind-changes.ts";
import { useIsPhone } from "../lib/media.ts";
import { staffFirstName } from "../lib/who.ts";
import { weeksApi, type KindWeeks } from "./calls-api.ts";
import styles from "./calls-screen.module.css";
import { useWeekAsked, useWeekOf, WeekTurn } from "./WeekStepper.tsx";
import { STATE_TONES } from "../lib/state-tones.ts";

function Figures({ kind, isNow }: { readonly kind: KindWeeks; readonly isNow: boolean }) {
  const { figures, was: before, low_below: low } = kind;
  if (figures === null) return <EmptyState look="panel" line={copy.none} />;
  const was = isNow ? null : before;
  const note = (words: string | null) => (words === null ? "" : copy.was(words));
  const { worked, score, cost_cents: cost } = figures;
  const workedWas = (when: string): string | null => {
    const then = was?.worked.find((each) => each.when === when);
    return then === undefined ? null : copy.of(then.yes, then.of);
  };
  return (
    <StatTiles>
      <StatTile
        label={copy.columns.answered}
        value={copy.of(figures.answered, figures.placed)}
        note={note(was && copy.of(was.answered, was.placed))}
      />
      {worked.length === 0 && <StatTile label={copy.columns.worked} value={<NoValue />} note="" />}
      {worked.map(({ when, yes, of }) => (
        <StatTile key={when} label={when} value={copy.of(yes, of)} note={note(workedWas(when))} />
      ))}
      <StatTile
        label={copy.columns.score}
        value={score ?? <NoValue />}
        tone={score !== null && score < low ? STATE_TONES.call.low : "plain"}
        note={kind.is_first && !isNow ? copy.first : note(was?.score?.toString() ?? null)}
      />
      <StatTile
        label={copy.columns.cost}
        value={cost === null ? <NoValue /> : copy.cost(cost)}
        note={note(typeof was?.cost_cents === "number" ? copy.cost(was.cost_cents) : null)}
      />
    </StatTiles>
  );
}

const DAY_MS = 86_400_000;
const daysFrom = (from: string, to: string): number => (Date.parse(to) - Date.parse(from)) / DAY_MS;

/** Its score week by week, with each version approved meanwhile marked where it fell, and what it changed beneath. */
function Went({ kind: { weeks, approved, low_below: low } }: { readonly kind: KindWeeks }) {
  const from = weeks[0]?.week ?? "";
  const words = approved.map(({ on, by, changes }) => ({
    ...{ on, who: staffFirstName(by) },
    what: changes.length === 0 ? callKinds.history.first : changes.map(changeWords).join(", "),
  }));
  return (
    <Panel titleId="kind-went" title={copy.went}>
      <LineChart
        label={copy.went}
        points={weeks.map(({ week, score, answered }) => ({
          ...{ key: week, label: copy.day(week), value: score },
          ...{ of: copy.calls(answered), ofShort: String(answered) },
        }))}
        marks={words.map(({ on, who }, nth) => ({
          ...{ key: `${on} ${String(nth)}`, at: daysFrom(from, on) / 7 },
          ...{ label: copy.approved(on, who), short: copy.day(on) },
        }))}
        low={{ value: low, label: copy.lowBelow(low) }}
      />
      {words.length > 0 && (
        <ul className={typeLook("secondary", styles.approved)}>
          {words.map(({ on, who, what }, nth) => (
            <li key={`${on} ${String(nth)}`}>
              <span className={strong}>{copy.day(on)}</span> {what}
              <span className={styles.quiet}>, {who}</span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

/** How often a line came to yes, red under the kind's own low mark. */
function Yes({ line: { yes, known }, low }: { readonly line: KindWeeks["lines"][number]; readonly low: number }) {
  if (known === 0) return <NoValue />;
  const words = copy.of(yes, known);
  return (100 * yes) / known < low ? <strong className={styles.low}>{words}</strong> : words;
}

function Scorecard({ kind, isNow }: { readonly kind: KindWeeks; readonly isNow: boolean }) {
  const { lines, low_below: low } = kind;
  if (lines.length === 0 || kind.figures === null) return null;
  const { question, yes, before } = copy.scorecard;
  return (
    <Panel titleId="kind-scorecard" title={copy.scorecard.title}>
      <TableScroll labelledBy="kind-scorecard">
        <Table className={styles.long}>
          <thead>
            <tr>
              {[question, yes, ...(isNow ? [] : [before])].map((column) => (
                <th key={column} scope="col">
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {lines.map((line) => (
              <tr key={line.question}>
                <RowHead>{line.question}</RowHead>
                <td data-label={yes} className={styles.whole}>
                  <Yes line={line} low={low} />
                </td>
                {!isNow && (
                  <td data-label={before} className={classes(styles.quiet, styles.whole)}>
                    {line.was === null ? <NoValue /> : copy.of(line.was.yes, line.was.known)}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </Table>
      </TableScroll>
    </Panel>
  );
}

/** A kind's name and its week in the head, kept while another week is read, and where it could not be. */
function KindHead({ name, week, isNow }: { readonly name: string; readonly week: string; readonly isNow: boolean }) {
  const phone = useIsPhone();
  useRecordTitle(name);
  useRecordHead(
    useMemo(
      () => ({ icon: ACTION_ICONS.phone, badges: [], facts: phone ? [] : [copy.beside(week, isNow)] }),
      [phone, week, isNow],
    ),
  );
  return null;
}

export function KindWeeksScreen({ kindId }: { readonly kindId: string }) {
  const { city } = useCity();
  const [asked, turnTo] = useWeekAsked();
  const { loaded, retry, last, week, thisWeek, ...read } = useWeekOf(
    useCallback(() => weeksApi.kind(kindId, asked, city), [kindId, asked, city]),
    asked,
    `weeks of ${kindId} ${asked ?? ""} ${city ?? ""}`,
  );
  // The page may go straight from one kind to another, whose answer is still the first's until its own comes.
  const value = read.value?.id === kindId ? read.value : null;
  const [known, setKnown] = useState(last);
  if (last !== null && last !== known) setKnown(last);
  const name = known?.id === kindId ? known.name : null;
  const isNow = week === thisWeek;
  if (loaded.state === "failed" && loaded.notFound) return <PanelMissing line={callKinds.missing} />;
  return (
    <div className={styles.column}>
      <WeekTurn week={week} thisWeek={thisWeek} onWeek={turnTo} />
      {name !== null && <KindHead name={name} week={week} isNow={isNow} />}
      {loaded.state !== "failed" && value === null && <PanelLoading />}
      {loaded.state === "failed" && <PanelFailed onRetry={retry} requestId={loaded.requestId} />}
      {value !== null && (
        <>
          <Figures kind={value} isNow={isNow} />
          <Went kind={value} />
          <Scorecard kind={value} isNow={isNow} />
        </>
      )}
    </div>
  );
}
