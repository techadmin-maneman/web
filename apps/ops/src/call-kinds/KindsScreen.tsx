// Settings · Calls · Kinds of call: each kind with its team, whether calls go by it, and what it waits for
// (docs/decisions/0453-kinds-of-call.md).

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Badge } from "@maneman/ui/Badge";
import { Button } from "@maneman/ui/Button";
import { ViewRows } from "@maneman/ui/ListRow";
import { Notice } from "@maneman/ui/Notice";
import { Panel } from "@maneman/ui/Panel";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { ACTIONS, MUTED_ROW, Table, TableScroll } from "@maneman/ui/Table";
import { textLinkLook } from "@maneman/ui/TextLink";
import { useLiveLoad } from "@maneman/ui/useLoad";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { errorText } from "@maneman/web-kit/refusal";
import { useRef, useState, type ReactNode } from "react";
import { callKinds as copy } from "../content/call-kinds.ts";
import { PageActions } from "../frame/PageHead.tsx";
import { OpsLink } from "../frame/Shell.tsx";
import { focusHead } from "../lib/focus-head.ts";
import { asUnconfirmed } from "../lib/may-be-in.ts";
import { useIsPhone } from "../lib/media.ts";
import { kindPath } from "../route.ts";
import { AddKind } from "./AddKind.tsx";
import { agentBadge, agentToDo } from "./agent-state.ts";
import { kindsApi, type KindList, type KindListed } from "./kinds-api.ts";
import styles from "./kinds-screen.module.css";

/** An agent on its way is brought in step by a job every few minutes (src/scheduled/call-agent-jobs.ts). */
const READ_EVERY_MS = 60_000;

/** Why calls do not go by what a kind says; nothing where they do. */
function statusOf({ retired, approved, agent }: KindListed): ReactNode {
  if (retired) return <Badge tone="neutral">{copy.status.retired}</Badge>;
  if (!approved) return <Badge tone="neutral">{copy.status.notApproved}</Badge>;
  const its = agent === null ? null : agentBadge(agent.state);
  return its === null ? undefined : <Badge tone={its.tone}>{its.words}</Badge>;
}

/** Sends what the call provider refused of a kind again. */
function TryAgain({ kind, onSent }: { kind: KindListed; onSent: (refusal: string | null) => Promise<void> }) {
  const [busy, once] = useOneAtATime();
  return (
    <Button
      variant="outline"
      size="small"
      icon={ACTION_ICONS.refreshCw}
      busy={busy}
      aria-describedby={nameIdOf(kind)}
      onClick={() =>
        void once(async () => {
          const answer = await kindsApi.tryAgain(kind.id);
          kindsApi.letGo(kind.id);
          // Somebody else sent it again first, which the list read again shows.
          const isDone = answer.ok || answer.code === "superseded";
          await onSent(isDone ? null : errorText(copy.changeErrors, asUnconfirmed(answer)));
        })
      }
    >
      {copy.agent.tryAgain}
    </Button>
  );
}

/** What its agent waits for somebody to do, else the first thing its draft does; nothing where neither, or retired. */
function toDoOf({ retired, changed, missing: [first], agent }: KindListed): string {
  const its = agentToDo(agent);
  if (its !== null) return its;
  if (retired || !changed) return "";
  return first === undefined ? copy.toApprove : copy.toDo[first];
}

const nameIdOf = ({ id }: KindListed): string => `kind-${id}`;

interface TableProps {
  readonly list: KindList;
  readonly onSent: (refusal: string | null) => Promise<void>;
}

function KindTable({ list: { kinds, teams }, onSent }: TableProps) {
  const isRefused = ({ agent, team }: KindListed) =>
    agent?.state === "not_updated" && agent.why === "refused" && teams.includes(team);
  const hasActs = kinds.some(isRefused);
  return (
    <TableScroll labelledBy="kinds">
      <Table>
        <thead>
          <tr>
            <th scope="col">{copy.columns.kind}</th>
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
                <span className={styles.team}>{copy.teams[kind.team]}</span>
              </th>
              <td>{toDoOf(kind)}</td>
              {hasActs && <td className={ACTIONS}>{isRefused(kind) && <TryAgain kind={kind} onSent={onSent} />}</td>}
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
        size="small"
        icon={ACTION_ICONS.plus}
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
  const [refusal, setRefusal] = useState<string | null>(null);
  const phone = useIsPhone();
  if (loaded.state === "loading") return <PanelLoading />;
  if (loaded.state === "failed") return <PanelFailed onRetry={retry} requestId={loaded.requestId} />;
  const { kinds, teams } = loaded.value;
  return (
    <>
      {teams.length > 0 && <Add list={loaded.value} onAdded={retry} />}
      {refusal !== null && (
        <Notice tone="bad">
          <span role="alert">{refusal}</span>
        </Notice>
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
            onSent={async (refused) => {
              await reread();
              setRefusal(refused);
              if (refused === null) focusHead();
            }}
          />
        )}
      </Panel>
    </>
  );
}
