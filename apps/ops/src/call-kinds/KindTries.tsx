// How a kind's callers did on its newest words and on those calls go by, those that did worse first
// (docs/decisions/0467-a-change-is-tried-first.md). Each is rung from here, and opens what was said.

import { ACTION_ICONS, VERBS } from "@maneman/brand/action-icons";
import { ActionBar } from "@maneman/ui/ActionBar";
import { Badge, type BadgeTone } from "@maneman/ui/Badge";
import { Button, RowButton } from "@maneman/ui/Button";
import { EmptyState } from "@maneman/ui/EmptyState";
import { ViewRows } from "@maneman/ui/ListRow";
import { Panel } from "@maneman/ui/Panel";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { ACTIONS, RowHead, RowOpener, Table, TableScroll } from "@maneman/ui/Table";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { classes } from "@maneman/ui/classes";
import { strong, typeLook } from "@maneman/ui/type";
import type { Loaded } from "@maneman/ui/useLoad";
import { countsOf, triesInWords, type Compared } from "@rules/policy/call-tries.ts";
import { useMemo, type ComponentProps } from "react";
import { callKinds } from "../content/call-kinds.ts";
import { PageActions, useRecordHead, useRecordTitle, type RecordHead } from "../frame/PageHead.tsx";
import { useIsPhone } from "../lib/media.ts";
import { APPROVE_LOOK } from "./approve-look.ts";
import { KindAsked, KindCame, type KindActs } from "./KindActions.tsx";
import red from "./kind-changes.module.css";
import page from "./kind-screen.module.css";
import type { Kind, Tries } from "./kinds-api.ts";
import { holdsItUp } from "./trying.ts";
import styles from "./tries.module.css";

const copy = callKinds.tries;
type Caller = Tries["callers"][number];

const TONES = {
  better: "done",
  worse: "error",
  same: "neutral",
  rung: "done",
  not_rung: "neutral",
} as const satisfies Record<Compared, BadgeTone>;
const State = ({ is }: Pick<Caller, "is">) => <Badge tone={TONES[is]}>{copy.is[is]}</Badge>;

/** What holds the draft up first, then as they did; each in the order the kind has them. */
const PLACES: readonly Compared[] = ["worse", "same", "better", "rung", "not_rung"];
const placeOf = (caller: Caller): number => (holdsItUp(caller) ? -1 : PLACES.indexOf(caller.is));
const isHeard = ({ now, next }: Caller): boolean => now !== null || next !== null;

interface RowsProps {
  readonly tries: Tries;
  readonly callers: readonly Caller[];
  readonly onOpen: (caller: Caller) => void;
  /** Null for whoever may not ring one. */
  readonly onRing: ((caller: Caller) => void) | null;
}

function CallerTable({ tries: { alone }, callers, onOpen, onRing }: RowsProps) {
  const [hasNow, hasNext] = [alone !== "first", alone !== "nothing_new"];
  const hasWhy = hasNow && hasNext;
  const { columns } = copy;
  return (
    <TableScroll labelledBy="callers">
      <Table>
        <thead>
          <tr>
            <th scope="col">{columns.caller}</th>
            <th scope="col">
              <VisuallyHidden>{columns.state}</VisuallyHidden>
            </th>
            {hasNow && <th scope="col">{columns.now}</th>}
            {hasNext && <th scope="col">{columns.next}</th>}
            {hasWhy && <th scope="col">{columns.why}</th>}
            {onRing !== null && (
              <th scope="col" className={ACTIONS}>
                <VisuallyHidden>{callKinds.columns.actions}</VisuallyHidden>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {callers.map((caller) => (
            <tr key={caller.id}>
              <RowHead>
                {isHeard(caller) ? (
                  <RowOpener
                    onOpen={() => {
                      onOpen(caller);
                    }}
                  >
                    {caller.name}
                  </RowOpener>
                ) : (
                  caller.name
                )}
              </RowHead>
              <td>
                <State is={caller.is} />
              </td>
              {hasNow && <td>{caller.now?.score}</td>}
              {hasNext && (
                <td>
                  <span className={holdsItUp(caller) ? classes(strong, red.worse) : undefined}>
                    {caller.next?.score}
                  </span>
                </td>
              )}
              {hasWhy && <td>{caller.why}</td>}
              {onRing !== null && (
                <td className={ACTIONS}>
                  <RowButton
                    icon={VERBS.call}
                    aria-label={copy.ring(caller.name, caller.is !== "not_rung")}
                    onClick={() => {
                      onRing(caller);
                    }}
                  >
                    {copy.again}
                  </RowButton>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </Table>
    </TableScroll>
  );
}

/** One row to tap each: one not rung is rung, and one that was opens what was said. */
function CallerRows({ callers, onOpen, onRing }: RowsProps) {
  const pressOf = (caller: Caller) => {
    if (caller.is === "not_rung" && onRing !== null) return onRing;
    return isHeard(caller) ? onOpen : null;
  };
  return (
    <ViewRows
      rows={callers}
      label={copy.title}
      row={(caller) => {
        const press = pressOf(caller);
        return {
          key: caller.id,
          title: caller.name,
          wrap: true,
          meta: copy.row(caller.next?.score ?? null, caller.now?.score ?? null, caller.why),
          end: <State is={caller.is} />,
          onClick:
            press === null
              ? undefined
              : () => {
                  press(caller);
                },
        };
      }}
    />
  );
}

/** Ring next while one is not rung, and Approve, which leads once all are and none holds the draft up. */
function TriesButtons({ kind, tries, acts }: { readonly kind: Kind; readonly tries: Tries; readonly acts: KindActs }) {
  const phone = useIsPhone();
  const hasNext = tries.callers.some(({ is }) => is === "not_rung");
  const isHeld = tries.stands === "worse" || tries.stands === "not_tested";
  if (!hasNext && kind.draft === null) return null;
  const buttons = (
    <>
      {hasNext && (
        <Button
          words
          variant="primary"
          onClick={() => {
            // Which is next, its drawer says: another may have been rung since the page was read.
            acts.ask({ what: "test" });
          }}
        >
          {copy.next}
        </Button>
      )}
      {kind.draft !== null && (
        <Button
          words
          variant={hasNext || isHeld ? "secondary" : APPROVE_LOOK}
          onClick={() => {
            acts.ask({ what: "approve" });
          }}
        >
          {callKinds.approve.button}
        </Button>
      )}
    </>
  );
  return phone ? <ActionBar className={page.foot}>{buttons}</ActionBar> : <PageActions>{buttons}</PageActions>;
}

/** How they did in a line, and beneath it the averages, for whoever may ring one while there is more to do. */
function InWords({ tries, mayRing }: { readonly tries: Tries; readonly mayRing: boolean }) {
  const { callers, alone, averages, stands } = tries;
  const counts = countsOf(callers);
  const compared = callers.filter(({ now, next }) => now !== null && next !== null).length;
  const hasMore = mayRing && (counts.not_rung > 0 || stands === "worse");
  return (
    <div className={styles.head}>
      <h2 className={typeLook("section")}>{triesInWords({ counts, alone, callers })}</h2>
      {averages !== null && hasMore && (
        <p className={typeLook("secondary", styles.quiet)}>
          {copy.averages(callKinds.approve.averages(averages, compared), compared, callers.length - counts.not_rung)}
        </p>
      )}
    </div>
  );
}

interface Props {
  readonly kind: Kind;
  readonly acts: KindActs;
}

/** Each caller, and what may be done with them. */
function Callers({ kind, acts, tries }: Props & { readonly tries: Tries }) {
  const phone = useIsPhone();
  const mayRing = kind.mine && kind.retired === null;
  const callers = tries.callers.toSorted((one, other) => placeOf(one) - placeOf(other));
  const ring = ({ id }: Caller) => {
    acts.ask({ what: "test", caller: id });
  };
  const rows = {
    ...{ tries, callers, onRing: mayRing ? ring : null },
    onOpen: (caller: Caller) => {
      acts.ask({ what: "heard", caller });
    },
  };
  const add = (
    <Button
      variant="secondary"
      size="small"
      icon={VERBS.add}
      onClick={() => {
        acts.ask({ what: "add" });
      }}
    >
      {copy.add}
    </Button>
  );
  return (
    <>
      {callers.length > 0 && <InWords {...{ tries, mayRing }} />}
      <Panel titleId="callers" title={copy.title} actions={mayRing && add}>
        {callers.length === 0 && <EmptyState look="line" line={callKinds.test.noCallers} />}
        {callers.length > 0 && (phone ? <CallerRows {...rows} /> : <CallerTable {...rows} />)}
      </Panel>
      {mayRing && <TriesButtons kind={kind} tries={tries} acts={acts} />}
    </>
  );
}

/** What is open over the page stays open, with what was typed in it, while the scores behind it wait. */
export function KindTries(
  props: Props &
    Omit<ComponentProps<typeof KindAsked>, "acts"> & {
      readonly loaded: Loaded<Tries>;
      readonly onRetry: () => void;
      readonly badges: RecordHead["badges"];
    },
) {
  const { kind, acts, loaded, onRetry, badges, ...asked } = props;
  const phone = useIsPhone();
  useRecordTitle(kind.name);
  useRecordHead(useMemo(() => ({ icon: ACTION_ICONS.phone, badges, facts: phone ? [] : [copy.who] }), [badges, phone]));
  return (
    <div className={page.column}>
      <KindCame {...acts} />
      {loaded.state === "loading" && <PanelLoading />}
      {loaded.state === "failed" && <PanelFailed onRetry={onRetry} requestId={loaded.requestId} />}
      {loaded.state === "loaded" && <Callers {...{ kind, acts }} tries={loaded.value} />}
      <KindAsked acts={acts} {...asked} />
    </div>
  );
}
