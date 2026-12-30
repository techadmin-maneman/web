// Settings · Calls · Kinds of call: each kind with its team, whether calls go by it, and what it waits for
// (docs/decisions/0453-kinds-of-call.md).

import { VERBS } from "@maneman/brand/action-icons";
import { typeLook } from "@maneman/ui/type";
import { Badge } from "@maneman/ui/Badge";
import { Button } from "@maneman/ui/Button";
import { ViewRows } from "@maneman/ui/ListRow";
import { RefusedPress } from "@maneman/ui/Refusal";
import { Panel } from "@maneman/ui/Panel";
import { ACTIONS, MUTED_ROW, Table, TableScroll } from "@maneman/ui/Table";
import { textLinkLook } from "@maneman/ui/TextLink";
import { useLiveLoad } from "@maneman/ui/useLoad";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { say } from "@maneman/ui/say";
import { SAID } from "@maneman/ui/words";
import { errorText } from "@maneman/web-kit/refusal";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { callKinds as copy } from "../content/call-kinds.ts";
import { PageActions } from "../frame/PageHead.tsx";
import { OpsLink } from "../frame/Shell.tsx";
import { focusHead } from "../lib/focus-head.ts";
import { asUnconfirmed, mayBeIn } from "../lib/may-be-in.ts";
import { useIsPhone } from "../lib/media.ts";
import { PanelWaits, WaitingAction } from "../lib/PanelWaits.tsx";
import { kindPath } from "../route.ts";
import { AddKind } from "./AddKind.tsx";
import { agentBadge, agentToDo } from "./agent-state.ts";
import { kindsApi, type KindList, type KindListed } from "./kinds-api.ts";
import styles from "./kinds-screen.module.css";
import { STATE_TONES } from "../lib/state-tones.ts";

/** An agent on its way is brought in step by a job every few minutes (src/scheduled/call-agent-jobs.ts). */
const READ_EVERY_MS = 60_000;

/** Why calls do not go by what a kind says; nothing where they do. */
function statusOf({ retired, approved, agent }: KindListed): ReactNode {
  if (retired) return <Badge tone={STATE_TONES.kind.retired}>{copy.status.retired}</Badge>;
  if (!approved) return <Badge tone={STATE_TONES.kind.not_approved}>{copy.status.notApproved}</Badge>;
  const its = agent === null ? null : agentBadge(agent.state);
  return its === null ? undefined : <Badge tone={its.tone}>{its.words}</Badge>;
}

/** Why a kind was not sent again; `maybe` where no answer came, and the list read again may show that it was. */
interface NotSent {
  readonly kind: string;
  readonly name: string;
  readonly words: string;
  readonly again: () => void;
  readonly maybe: boolean;
}
type OnSent = (notSent: NotSent | null) => Promise<void>;

const isRefused = ({ agent }: KindListed): boolean => agent?.state === "not_updated" && agent.why === "refused";

/** Sends what the call provider refused of a kind again. */
function TryAgain({ kind, onStart, onSent }: { kind: KindListed; onStart: () => void; onSent: OnSent }) {
  const [busy, once] = useOneAtATime();
  const press = () =>
    void once(async () => {
      onStart();
      const answer = await kindsApi.tryAgain(kind.id);
      kindsApi.letGo(kind.id);
      // Somebody else sent it again first, which the list read again shows.
      if (answer.ok || answer.code === "superseded") {
        await onSent(null);
        say({ words: SAID.saved });
        return;
      }
      const words = errorText(copy.changeErrors, asUnconfirmed(answer));
      await onSent({ kind: kind.id, name: kind.name, words, again: press, maybe: mayBeIn(answer.code) });
    });
  return (
    <Button
      variant="secondary"
      size="small"
      icon={VERBS.retry}
      busy={busy}
      aria-describedby={nameIdOf(kind)}
      onClick={press}
    >
      {copy.agent.tryAgain}
    </Button>
  );
}

/**
 * The first thing its draft waits for, as approved it takes the place of whatever its agent stands on, else what its
 * agent does; nothing where neither, or retired.
 */
function toDoOf({ retired, changed, missing: [first], agent }: KindListed): string {
  if (retired || !changed) return agentToDo(agent) ?? "";
  return first === undefined ? copy.toApprove : copy.toDo[first];
}

/** Its last test call's score and day, or that its newest words have none; nothing where nobody could mind yet. */
function lastTestOf({ last_test: last, approved, retired }: KindListed): string {
  if (last !== null) return copy.lastTest.scored(last.score, last.at);
  return approved && !retired ? copy.lastTest.none : "";
}

const nameIdOf = ({ id }: KindListed): string => `kind-${id}`;

interface TableProps {
  readonly list: KindList;
  readonly onStart: () => void;
  readonly onSent: OnSent;
}

function KindTable({ list: { kinds, teams }, ...sending }: TableProps) {
  const canSend = (kind: KindListed) => isRefused(kind) && teams.includes(kind.team);
  const hasActs = kinds.some(canSend);
  return (
    <TableScroll labelledBy="kinds">
      <Table>
        <thead>
          <tr>
            <th scope="col">{copy.columns.kind}</th>
            <th scope="col">{copy.columns.lastTest}</th>
            <th scope="col">{copy.columns.toDo}</th>
            {hasActs && (
              <th scope="col" className={ACTIONS}>
                <VisuallyHidden>{copy.columns.actions}</VisuallyHidden>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {kinds.map((kind) => (
            <tr key={kind.id} className={kind.retired ? MUTED_ROW : undefined}>
              <th scope="row">
                <span id={nameIdOf(kind)} className={styles.name}>
                  <OpsLink className={textLinkLook({ compact: true })} to={kindPath(kind.id)}>
                    {kind.name}
                  </OpsLink>
                  {statusOf(kind)}
                </span>
                <span className={typeLook("secondary")}>{copy.teams[kind.team]}</span>
              </th>
              <td>{lastTestOf(kind)}</td>
              <td>{toDoOf(kind)}</td>
              {hasActs && <td className={ACTIONS}>{canSend(kind) && <TryAgain kind={kind} {...sending} />}</td>}
            </tr>
          ))}
        </tbody>
      </Table>
    </TableScroll>
  );
}

/** Add a kind, in the page's head, for whoever manages a team that has kinds. */
function Add({ list, onAdded }: { list: KindList; onAdded: () => void }) {
  const [isOpen, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  return (
    <PageActions>
      <Button
        variant="primary"
        ref={button}
        aria-expanded={isOpen}
        onClick={() => {
          setOpen(true);
        }}
      >
        {copy.add}
      </Button>
      {isOpen && (
        <AddKind
          list={list}
          onAdded={() => {
            setOpen(false);
            onAdded();
            // The list is read again, and this button is gone while it is.
            focusHead();
          }}
          onClose={() => {
            setOpen(false);
            requestAnimationFrame(() => button.current?.focus());
          }}
        />
      )}
    </PageActions>
  );
}

export function KindsScreen() {
  const { loaded, reread, retry } = useLiveLoad(kindsApi.kinds, READ_EVERY_MS);
  const [notSent, setNotSent] = useState<NotSent | null>(null);
  const phone = useIsPhone();
  const isSentAfterAll =
    notSent?.maybe === true &&
    loaded.state === "loaded" &&
    !loaded.value.kinds.some((kind) => kind.id === notSent.kind && isRefused(kind));
  // Its button is gone from the row, and what had the focus with it.
  useEffect(() => {
    if (isSentAfterAll) focusHead();
  }, [isSentAfterAll]);
  if (loaded.state !== "loaded") {
    return (
      <Panel titleId="kinds" title={copy.title}>
        <WaitingAction loaded={loaded} label={copy.add} />
        <PanelWaits loaded={loaded} onRetry={retry} />
      </Panel>
    );
  }
  const { kinds, teams } = loaded.value;
  return (
    <>
      {teams.length > 0 && <Add list={loaded.value} onAdded={retry} />}
      {notSent !== null && !isSentAfterAll && (
        <RefusedPress row={notSent.name} said={notSent.words} again={notSent.again} />
      )}
      <Panel titleId="kinds" title={copy.title}>
        {phone ? (
          <ViewRows
            rows={kinds}
            label={copy.title}
            row={(kind) => ({
              key: kind.id,
              title: kind.name,
              wrap: true,
              meta: toDoOf(kind),
              end: statusOf(kind),
              to: kindPath(kind.id),
            })}
          />
        ) : (
          <KindTable
            list={loaded.value}
            onStart={() => {
              setNotSent(null);
            }}
            onSent={async (came) => {
              await reread();
              setNotSent(came);
              if (came === null) focusHead();
            }}
          />
        )}
      </Panel>
    </>
  );
}
