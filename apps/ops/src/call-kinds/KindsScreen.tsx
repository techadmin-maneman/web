// Settings · Calls · Kinds of call: each kind with its team, whether calls go by it, and what it waits for
// (docs/decisions/0453-kinds-of-call.md).

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { typeLook } from "@maneman/ui/type";
import { Badge } from "@maneman/ui/Badge";
import { Button } from "@maneman/ui/Button";
import { ViewRows } from "@maneman/ui/ListRow";
import { Panel } from "@maneman/ui/Panel";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { MUTED_ROW, Table, TableScroll } from "@maneman/ui/Table";
import { textLinkLook } from "@maneman/ui/TextLink";
import { useLoad } from "@maneman/ui/useLoad";
import { useRef, useState } from "react";
import { callKinds as copy } from "../content/call-kinds.ts";
import { PageActions } from "../frame/PageHead.tsx";
import { OpsLink } from "../frame/Shell.tsx";
import { focusHead } from "../lib/focus-head.ts";
import { useIsPhone } from "../lib/media.ts";
import { kindPath } from "../route.ts";
import { AddKind } from "./AddKind.tsx";
import { kindsApi, type KindList, type KindListed } from "./kinds-api.ts";
import styles from "./kinds-screen.module.css";

function Status({ kind: { retired, approved } }: { kind: KindListed }) {
  if (retired) return <Badge tone="neutral">{copy.status.retired}</Badge>;
  return <Badge tone={approved ? "done" : "neutral"}>{approved ? copy.status.on : copy.status.notApproved}</Badge>;
}

/** The first thing a kind waits for; nothing where there is none, or it is retired. */
function toDoOf({ retired, changed, missing: [first] }: KindListed): string {
  if (retired || !changed) return "";
  return first === undefined ? copy.toApprove : copy.toDo[first];
}

function KindTable({ kinds }: { kinds: readonly KindListed[] }) {
  return (
    <TableScroll labelledBy="kinds">
      <Table>
        <thead>
          <tr>
            <th scope="col">{copy.columns.kind}</th>
            <th scope="col">{copy.columns.toDo}</th>
          </tr>
        </thead>
        <tbody>
          {kinds.map((kind) => (
            <tr key={kind.id} className={kind.retired ? MUTED_ROW : undefined}>
              <th scope="row">
                <span className={styles.name}>
                  <OpsLink className={textLinkLook({ compact: true })} to={kindPath(kind.id)}>
                    {kind.name}
                  </OpsLink>
                  {(kind.retired || !kind.approved) && <Status kind={kind} />}
                </span>
                <span className={typeLook("secondary")}>{copy.teams[kind.team]}</span>
              </th>
              <td>{toDoOf(kind)}</td>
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
  const [loaded, retry] = useLoad(kindsApi.kinds);
  const phone = useIsPhone();
  if (loaded.state === "loading") return <PanelLoading />;
  if (loaded.state === "failed") return <PanelFailed onRetry={retry} requestId={loaded.requestId} />;
  const { kinds, teams } = loaded.value;
  return (
    <>
      {teams.length > 0 && <Add list={loaded.value} onAdded={retry} />}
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
              end: <Status kind={kind} />,
              to: kindPath(kind.id),
            })}
          />
        ) : (
          <KindTable kinds={kinds} />
        )}
      </Panel>
    </>
  );
}
