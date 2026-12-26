// Calls · By week: what each kind of AI call came to, Monday to Sunday, beside the week before
// (docs/decisions/0465-calls-reviewed.md). The week not over yet stands alone, as it is beside no whole one.

import { classes } from "@maneman/ui/classes";
import { EmptyState } from "@maneman/ui/EmptyState";
import { ViewRows } from "@maneman/ui/ListRow";
import { RowHead } from "@maneman/ui/RowHead";
import { Panel } from "@maneman/ui/Panel";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { Table, TableScroll } from "@maneman/ui/Table";
import { textLinkLook } from "@maneman/ui/TextLink";
import { typeLook } from "@maneman/ui/type";
import { failedRequestId } from "@maneman/ui/useLoad";
import { dotted } from "@maneman/web-kit/kept-whole";
import { useCallback, type ReactNode } from "react";
import { callWeeks as copy } from "../content/call-weeks.ts";
import { OpsLink } from "../frame/Shell.tsx";
import { useCity } from "../lib/city.ts";
import { useIsPhone } from "../lib/media.ts";
import { kindWeeksPath } from "./call-path.ts";
import { weeksApi, type CallWeek, type KindInWeek } from "./calls-api.ts";
import styles from "./calls-screen.module.css";
import { useWeekAsked, useWeekOf, WeekTurn } from "./WeekStepper.tsx";

const isLow = ({ score, low_below: low }: KindInWeek): boolean => score !== null && score < low;

function Score({ kind }: { readonly kind: KindInWeek }): ReactNode {
  return isLow(kind) ? <strong className={styles.low}>{kind.score}</strong> : (kind.score ?? copy.notScored);
}

/** A figure, and what it was the week before beneath it. */
function Figure({ was, children }: { readonly was: string | null; readonly children: ReactNode }) {
  return (
    <>
      <span className={styles.figure}>{children}</span>
      {was !== null && <span className={typeLook("secondary", classes(styles.figure, styles.quiet))}>{was}</span>}
    </>
  );
}

const workedOf = ({ worked }: KindInWeek): string[] => worked.map(({ when, yes, of }) => copy.worked(when, yes, of));

/** A line for each answer chosen, beside how often its calls came to the same one the week before. */
function Worked({ kind, was }: { readonly kind: KindInWeek; readonly was: KindInWeek["was"] }) {
  return kind.worked.map(({ when, yes, of }) => {
    const before = was?.worked.find((each) => each.when === when);
    return (
      <Figure key={when} was={before === undefined ? null : copy.was(copy.of(before.yes, before.of))}>
        <span className={styles.answer}>{copy.worked(when, yes, of)}</span>
      </Figure>
    );
  });
}

function KindRow({ kind, week, isNow }: { readonly kind: KindInWeek; readonly week: string; readonly isNow: boolean }) {
  const was = isNow ? null : kind.was;
  const before = (words: string | null | undefined) => (words === null || words === undefined ? null : copy.was(words));
  const scoreWas = kind.is_first && !isNow ? copy.first : before(was?.score?.toString());
  return (
    <tr>
      <RowHead wraps>
        <OpsLink className={textLinkLook({ compact: true })} to={kindWeeksPath(kind.id, week)}>
          {kind.name}
        </OpsLink>
      </RowHead>
      <td>
        <Figure was={before(was && copy.of(was.answered, was.placed))}>{copy.of(kind.answered, kind.placed)}</Figure>
      </td>
      <td>
        <Worked kind={kind} was={was} />
      </td>
      <td>
        <Figure was={scoreWas}>
          <Score kind={kind} />
        </Figure>
      </td>
      <td>{kind.low_waiting > 0 ? <strong>{copy.low(kind.low_waiting)}</strong> : copy.low(0)}</td>
      {!isNow && (
        <td>
          <Figure was={typeof was?.cost_cents === "number" ? before(copy.cost(was.cost_cents)) : null}>
            {kind.cost_cents === null ? "" : copy.cost(kind.cost_cents)}
          </Figure>
        </td>
      )}
    </tr>
  );
}

function Kinds({ week: { kinds, week, this_week: thisWeek } }: { readonly week: CallWeek }) {
  const phone = useIsPhone();
  const isNow = week === thisWeek;
  if (phone)
    return (
      <ViewRows
        rows={kinds}
        label={copy.label}
        row={(kind) => ({
          key: kind.id,
          title: kind.name,
          meta: dotted(
            ...workedOf(kind),
            kind.low_waiting > 0 ? copy.lowShort(kind.low_waiting) : null,
            !isNow && typeof kind.was?.score === "number" ? copy.was(String(kind.was.score)) : null,
          ),
          end: <Score kind={kind} />,
          to: kindWeeksPath(kind.id, week),
          chevron: false,
          wrap: true,
        })}
      />
    );
  const { columns } = copy;
  return (
    <TableScroll labelledBy="call-weeks">
      <Table className={styles.long}>
        <thead>
          <tr>
            {[columns.kind, columns.answered, columns.worked, columns.score, columns.low].map((column) => (
              <th key={column} scope="col">
                {column}
              </th>
            ))}
            {!isNow && <th scope="col">{columns.cost}</th>}
          </tr>
        </thead>
        <tbody>
          {kinds.map((kind) => (
            <KindRow key={kind.id} kind={kind} week={week} isNow={isNow} />
          ))}
        </tbody>
      </Table>
    </TableScroll>
  );
}

function Week({ week }: { readonly week: CallWeek }) {
  const { sentence } = week;
  return (
    <>
      {sentence !== null && (
        <p className={typeLook("body", styles.sentence)}>
          {copy.sentence(sentence)}{" "}
          {sentence.low_waiting > 0 && (
            <OpsLink className={textLinkLook({ compact: true })} to="/calls">
              {copy.read(sentence.low_waiting)}
            </OpsLink>
          )}
        </p>
      )}
      {week.kinds.length === 0 ? (
        <EmptyState look="panel" line={copy.none} />
      ) : (
        <Panel titleId="call-weeks" title={copy.label} titleHidden>
          <Kinds week={week} />
        </Panel>
      )}
    </>
  );
}

export function WeeksScreen() {
  const { city } = useCity();
  const [asked, turnTo] = useWeekAsked();
  const read = useCallback(() => weeksApi.week(asked, city), [asked, city]);
  const { loaded, retry, value, week, thisWeek } = useWeekOf(read, asked);
  return (
    <>
      <WeekTurn week={week} thisWeek={thisWeek} onWeek={turnTo} />
      {loaded.state === "failed" && <PanelFailed onRetry={retry} requestId={failedRequestId(loaded)} />}
      {loaded.state !== "failed" && (value === null ? <PanelLoading /> : <Week week={value} />)}
    </>
  );
}
