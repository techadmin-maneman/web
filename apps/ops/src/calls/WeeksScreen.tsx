// Calls · By week: what each kind of AI call came to, Monday to Sunday, beside the week before
// (docs/decisions/0465-calls-reviewed.md). The week not over yet stands alone, as it is beside no whole one.

import { classes } from "@maneman/ui/classes";
import { EmptyState } from "@maneman/ui/EmptyState";
import { ViewRows } from "@maneman/ui/ListRow";
import { RowHead } from "@maneman/ui/RowHead";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { Table } from "@maneman/ui/Table";
import { textLinkLook } from "@maneman/ui/TextLink";
import { typeLook } from "@maneman/ui/type";
import { failedRequestId, useLoad } from "@maneman/ui/useLoad";
import { dotted } from "@maneman/web-kit/kept-whole";
import { useCallback, type ReactNode } from "react";
import { callWeeks as copy } from "../content/call-weeks.ts";
import { PageActions } from "../frame/PageHead.tsx";
import { OpsLink } from "../frame/Shell.tsx";
import { useCity } from "../lib/city.ts";
import { useIsPhone } from "../lib/media.ts";
import { kindWeeksPath } from "./call-path.ts";
import { weeksApi, type CallWeek, type KindInWeek } from "./calls-api.ts";
import styles from "./calls-screen.module.css";
import { useWeekAsked, WeekStepper } from "./WeekStepper.tsx";

const isLow = ({ score, low_below: low }: KindInWeek): boolean => score !== null && score < low;

/** A figure, and what it was the week before beneath it. */
function Figure({ was, children }: { readonly was: string | null; readonly children: ReactNode }) {
  return (
    <>
      <span className={styles.figure}>{children}</span>
      {was !== null && <span className={typeLook("secondary", classes(styles.figure, styles.quiet))}>{was}</span>}
    </>
  );
}

const workedOf = ({ worked, answered, worked_when: when }: KindInWeek): string =>
  worked === null || when === null ? "" : copy.worked(when, worked, answered);

function KindRow({ kind, week, isNow }: { readonly kind: KindInWeek; readonly week: string; readonly isNow: boolean }) {
  const was = isNow ? null : kind.was;
  const before = (words: string | null | undefined) => (words === null || words === undefined ? null : copy.was(words));
  const scoreWas = kind.is_first && !isNow ? copy.first : before(was?.score?.toString());
  return (
    <tr>
      <RowHead>
        <OpsLink className={textLinkLook({ compact: true })} to={kindWeeksPath(kind.id, week)}>
          {kind.name}
        </OpsLink>
      </RowHead>
      <td>
        <Figure was={before(was && copy.of(was.answered, was.placed))}>{copy.of(kind.answered, kind.placed)}</Figure>
      </td>
      <td>
        <Figure was={typeof was?.worked === "number" ? before(copy.of(was.worked, was.answered)) : null}>
          {workedOf(kind)}
        </Figure>
      </td>
      <td>
        <Figure was={scoreWas}>
          {isLow(kind) ? <strong className={styles.low}>{kind.score}</strong> : (kind.score ?? copy.notScored)}
        </Figure>
      </td>
      <td>{copy.low(kind.low_waiting)}</td>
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
  if (kinds.length === 0) return <EmptyState look="panel" line={copy.none} />;
  if (phone)
    return (
      <ViewRows
        rows={kinds}
        label={copy.label}
        row={(kind) => ({
          key: kind.id,
          title: kind.name,
          meta: dotted(
            workedOf(kind) || null,
            kind.low_waiting > 0 ? copy.lowShort(kind.low_waiting) : null,
            !isNow && typeof kind.was?.score === "number" ? copy.was(String(kind.was.score)) : null,
          ),
          end: kind.score ?? copy.notScored,
          endTone: isLow(kind) ? "error" : "muted",
          to: kindWeeksPath(kind.id, week),
          chevron: false,
          wrap: true,
        })}
      />
    );
  const { columns } = copy;
  return (
    <Table>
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
  );
}

function Week({ week, onWeek }: { readonly week: CallWeek; readonly onWeek: (monday: string) => void }) {
  const { sentence } = week;
  return (
    <>
      <PageActions>
        <WeekStepper week={week.week} thisWeek={week.this_week} onWeek={onWeek} />
      </PageActions>
      {sentence !== null && (
        <p className={typeLook("body", styles.sentence)}>
          {copy.sentence(sentence)}
          {sentence.low_waiting > 0 && (
            <OpsLink className={textLinkLook({ compact: true })} to="/calls">
              {copy.read(sentence.low_waiting)}
            </OpsLink>
          )}
        </p>
      )}
      <Kinds week={week} />
    </>
  );
}

export function WeeksScreen() {
  const { city } = useCity();
  const [asked, turnTo] = useWeekAsked();
  const [loaded, retry] = useLoad(useCallback(() => weeksApi.week(asked, city), [asked, city]));
  if (loaded.state === "loading") return <PanelLoading />;
  if (loaded.state === "failed") return <PanelFailed onRetry={retry} requestId={failedRequestId(loaded)} />;
  return <Week week={loaded.value} onWeek={turnTo} />;
}
