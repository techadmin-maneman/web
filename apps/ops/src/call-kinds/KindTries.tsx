// How a kind's callers did on its newest words and on those calls go by, those that did worse first
// (docs/decisions/0467-a-change-is-tried-first.md). Each is rung from here, and opens what was said.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { ActionBar } from "@maneman/ui/ActionBar";
import { Badge, type BadgeTone } from "@maneman/ui/Badge";
import { Button, RowButton } from "@maneman/ui/Button";
import { EmptyState } from "@maneman/ui/EmptyState";
import { ViewRows } from "@maneman/ui/ListRow";
import { Panel } from "@maneman/ui/Panel";
import { ACTIONS, Table, TableScroll } from "@maneman/ui/Table";
import { TextButton } from "@maneman/ui/TextLink";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { classes } from "@maneman/ui/classes";
import { strong, typeLook } from "@maneman/ui/type";
import { COMPARED, triesInWords, type Compared } from "@rules/policy/call-tries.ts";
import { useMemo, useState } from "react";
import { callKinds } from "../content/call-kinds.ts";
import { PageActions, useRecordHead, useRecordTitle, type RecordHead } from "../frame/PageHead.tsx";
import { focusHead } from "../lib/focus-head.ts";
import { useIsPhone } from "../lib/media.ts";
import { APPROVE_LOOK } from "./approve-look.ts";
import { BothCalls } from "./BothCalls.tsx";
import { KindAsked, KindCame, type KindActs } from "./KindActions.tsx";
import { KindEdits } from "./KindEdits.tsx";
import type { Kind, Tries } from "./kinds-api.ts";
import styles from "./tries.module.css";
import page from "./kind-screen.module.css";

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

const holdsUp = ({ is, broken }: Caller): boolean => is === "worse" || broken.length > 0;
/** What holds the draft up first, then as they did; each in the order the kind has them. */
const PLACES: readonly Compared[] = ["worse", "same", "better", "rung", "not_rung"];
const placeOf = (caller: Caller): number => (holdsUp(caller) ? -1 : PLACES.indexOf(caller.is));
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
              <th scope="row">
                {isHeard(caller) ? (
                  <TextButton
                    compact
                    aria-label={copy.open(caller.name)}
                    onClick={() => {
                      onOpen(caller);
                    }}
                  >
                    {caller.name}
                  </TextButton>
                ) : (
                  caller.name
                )}
              </th>
              <td>
                <State is={caller.is} />
              </td>
              {hasNow && <td>{caller.now?.score}</td>}
              {hasNext && (
                <td className={holdsUp(caller) ? classes(strong, styles.bad) : undefined}>{caller.next?.score}</td>
              )}
              {hasWhy && <td>{caller.why}</td>}
              {onRing !== null && (
                <td className={ACTIONS}>
                  <RowButton
                    icon={ACTION_ICONS.phone}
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
  const next = tries.callers.find(({ is }) => is === "not_rung");
  if (next === undefined && kind.draft === null) return null;
  const buttons = (
    <>
      {next !== undefined && (
        <Button
          words
          variant="primary"
          onClick={() => {
            acts.ask({ what: "test", caller: next.id });
          }}
        >
          {copy.next}
        </Button>
      )}
      {kind.draft !== null && (
        <Button
          variant={next !== undefined || tries.stands === "worse" ? "secondary" : APPROVE_LOOK}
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

export function KindTries(props: {
  readonly kind: Kind;
  readonly tries: Tries;
  readonly acts: KindActs;
  readonly badges: RecordHead["badges"];
  readonly onKind: (kind: Kind) => void;
  readonly onScored: () => void;
}) {
  const { kind, tries, acts, badges, onKind, onScored } = props;
  const phone = useIsPhone();
  const [open, setOpen] = useState<{ readonly caller: string } | "brief" | null>(null);
  useRecordTitle(kind.name);
  useRecordHead(useMemo(() => ({ icon: ACTION_ICONS.phone, badges, facts: phone ? [] : [copy.who] }), [badges, phone]));
  const mayRing = kind.mine && kind.retired === null;
  const callers = tries.callers.toSorted((one, other) => placeOf(one) - placeOf(other));
  const count = (is: Compared) => callers.filter((each) => each.is === is).length;
  const counts = Object.fromEntries(COMPARED.map((is) => [is, count(is)])) as Record<Compared, number>;
  const compared = callers.filter(({ now, next }) => now !== null && next !== null).length;
  // With every caller rung and none that holds it up, the line over them has said all.
  const isSettled = counts.not_rung === 0 && tries.stands !== "worse";
  const ring = (caller: Caller) => {
    setOpen(null);
    acts.ask({ what: "test", caller: caller.id });
  };
  const close = () => {
    setOpen(null);
    focusHead();
  };
  const heard = open === null || open === "brief" ? undefined : callers.find(({ id }) => id === open.caller);
  const rows = {
    ...{ tries, callers, onRing: mayRing ? ring : null },
    onOpen: ({ id }: Caller) => {
      setOpen({ caller: id });
    },
  };
  return (
    <div className={page.column}>
      <KindCame {...acts} />
      {callers.length > 0 && (
        <div className={styles.head}>
          <h2 className={typeLook("section")}>{triesInWords({ counts, alone: tries.alone, callers })}</h2>
          {tries.averages !== null && !isSettled && (
            <p className={typeLook("secondary", styles.quiet)}>
              {callKinds.approve.averages(tries.averages, compared)}
            </p>
          )}
        </div>
      )}
      <Panel titleId="callers" title={copy.title}>
        {callers.length === 0 && <EmptyState look="line" line={copy.none} />}
        {callers.length > 0 && (phone ? <CallerRows {...rows} /> : <CallerTable {...rows} />)}
      </Panel>
      {mayRing && <TriesButtons kind={kind} tries={tries} acts={acts} />}
      <KindAsked kind={kind} acts={acts} onKind={onKind} onScored={onScored} />
      {heard !== undefined && (
        <BothCalls
          kind={kind}
          caller={heard}
          onRing={
            mayRing
              ? () => {
                  ring(heard);
                }
              : null
          }
          onBrief={
            mayRing && holdsUp(heard)
              ? () => {
                  setOpen("brief");
                }
              : null
          }
          onClose={close}
        />
      )}
      {open === "brief" && <KindEdits kind={kind} editing={{ what: "brief" }} onKind={onKind} onClose={close} />}
    </div>
  );
}
