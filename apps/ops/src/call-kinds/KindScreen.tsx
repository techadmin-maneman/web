// A kind of call's own page (docs/decisions/0453-kinds-of-call.md), beneath the list in Settings: what it says, with
// its latest test call beside it, each part changed in the drawer its pencil or its name opens.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { PanelFailed, PanelLoading, PanelMissing } from "@maneman/ui/States";
import { TabButton, Tabs } from "@maneman/ui/Tabs";
import { useLoad, valueOfLoad } from "@maneman/ui/useLoad";
import { apiNow } from "@maneman/web-kit/clock";
import { todayInIndia } from "@maneman/web-kit/dates";
import { changesBetween } from "@rules/policy/call-kinds.ts";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { callKinds as copy } from "../content/call-kinds.ts";
import { useRecordHead, useRecordTitle, type RecordHead } from "../frame/PageHead.tsx";
import { focusHead } from "../lib/focus-head.ts";
import { useIsBelowDesk, useIsPhone } from "../lib/media.ts";
import { agentBadge, agentFact, useAgentOnItsWay } from "./agent-state.ts";
import { AgentSays } from "./AgentSays.tsx";
import { KindAsked, KindButtons, KindCame, useKindActs } from "./KindActions.tsx";
import { KindEdits, type Editing } from "./KindEdits.tsx";
import { KindHistory } from "./KindHistory.tsx";
import { KindFinds, KindKnows } from "./KindRows.tsx";
import { KindSays, type Shown } from "./KindSays.tsx";
import { KindTries } from "./KindTries.tsx";
import { LatestTest } from "./LatestTest.tsx";
import { kindsApi, type Kind } from "./kinds-api.ts";
import styles from "./kind-screen.module.css";

const TABS = ["says", "finds", "knows", "test"] as const;
type Tab = (typeof TABS)[number];

type Badge = RecordHead["badges"][number];
function badgesOf({ live, draft, retired, agent }: Kind, phone: boolean): Badge[] {
  if (retired !== null) return [{ words: copy.status.retired, tone: "neutral" }];
  if (live === null) return [{ words: copy.status.notApproved, tone: "neutral" }];
  const many = draft === null ? 0 : changesBetween(live.shape, draft.shape).length;
  const changed: Badge = { words: phone ? copy.changes(many) : copy.draft(many), tone: "attention" };
  const its = agent === null ? null : agentBadge(agent.state);
  return [
    // No call goes by a kind whose first agent is still to come.
    ...(agent?.waits === true ? [] : [{ words: copy.status.on, tone: "done" } as const]),
    ...(draft === null ? [] : [changed]),
    ...(its === null ? [] : [its]),
  ];
}

function useKindHead(kind: Kind, phone: boolean): void {
  const fact = kind.agent === null ? null : agentFact(kind.agent, todayInIndia(apiNow()));
  useRecordTitle(kind.name);
  useRecordHead(
    useMemo(
      () => ({
        icon: ACTION_ICONS.phone,
        badges: badgesOf(kind, phone),
        facts: [
          ...(phone ? [] : [copy.reviews(copy.teams[kind.team])]),
          ...(phone || kind.used_by.length === 0 ? [] : [copy.usedBy(kind.used_by.map(({ name }) => name))]),
          ...(fact === null ? [] : [fact]),
        ],
      }),
      [kind, phone, fact],
    ),
  );
}

/** The answers and lines the draft added, for the page to mark: none where nothing was approved before. */
function addedIn({ live, draft }: Kind): ReadonlySet<string> {
  const changes = live === null || draft === null ? [] : changesBetween(live.shape, draft.shape);
  return new Set(
    changes.flatMap((change) => ("key" in change && change.how === "added" ? [`${change.part} ${change.key}`] : [])),
  );
}
const NONE: ReadonlySet<string> = new Set();

/** The parts side by side at a desk; short of one, a tab at a time. */
function Parts({ name, parts }: { name: string; parts: Readonly<Record<Tab, ReactNode>> }) {
  const isNarrow = useIsBelowDesk();
  const [tab, setTab] = useState<Tab>("says");
  if (isNarrow) {
    return (
      <>
        <Tabs label={name}>
          {TABS.map((each) => (
            <TabButton
              key={each}
              current={each === tab}
              onClick={() => {
                setTab(each);
              }}
            >
              {copy.tabs[each]}
            </TabButton>
          ))}
        </Tabs>
        {parts[tab]}
      </>
    );
  }
  return (
    <div className={styles.page}>
      <div className={styles.column}>
        {parts.says}
        {parts.finds}
        {parts.knows}
      </div>
      <div className={styles.stay}>{parts.test}</div>
    </div>
  );
}

interface PageProps {
  readonly kind: Kind;
  readonly onKind: (kind: Kind) => void;
  /** Reads the kind again, keeping what is shown until it comes. */
  readonly rereadKind: () => Promise<void>;
}

/**
 * How its callers did, read again whenever a test call may have been scored, and whenever the kind has other words than
 * they were read with: a press refused as somebody was first, or whose answer was lost, brings those with no write heard of.
 */
function useTries({ id, revision, live }: Kind, rereadKind: () => Promise<void>) {
  const [loaded, retry, , reread] = useLoad(
    useCallback(() => kindsApi.tries(id), [id]),
    `tries of ${id}`,
  );
  const onScored = useCallback(() => void reread(), [reread]);
  const words = `${revision} ${String(live?.version)}`;
  const readWith = useRef(words);
  useEffect(() => {
    if (readWith.current === words) return;
    readWith.current = words;
    onScored();
  }, [words, onScored]);
  const onClosed = () => {
    onScored();
    void rereadKind();
  };
  return { loaded, retry, onScored, onClosed };
}

function TriesPage({ kind, onKind, rereadKind }: PageProps) {
  const acts = useKindActs(kind, onKind);
  const { loaded, retry, onScored, onClosed } = useTries(kind, rereadKind);
  // The draft is what is tried: whether calls go by the kind is its own page's to say.
  const badges = useMemo(() => {
    const all = badgesOf(kind, false);
    return kind.draft === null || kind.live === null ? all : all.filter(({ words }) => words !== copy.status.on);
  }, [kind]);
  if (loaded.state === "loading") return <PanelLoading />;
  if (loaded.state === "failed") return <PanelFailed onRetry={retry} requestId={loaded.requestId} />;
  return <KindTries {...{ kind, acts, badges, onKind, onScored, onClosed }} tries={loaded.value} />;
}

export function KindPage({ kind, onKind, rereadKind }: PageProps) {
  const phone = useIsPhone();
  const [version, setVersion] = useState<Shown>("new");
  const [editing, setEditing] = useState<Editing | null>(null);
  const acts = useKindActs(kind, onKind);
  const { loaded, retry, onScored, onClosed } = useTries(kind, rereadKind);
  useKindHead(kind, phone);
  useAgentOnItsWay(kind, onKind);
  // Nothing goes by a retired kind, so what it last went by is all there is to read, or its draft where nothing did.
  const shown = kind.retired === null || kind.live === null ? kind : { ...kind, draft: null };
  // With no draft there is one version to see, so a draft made next, by anyone, is what the page goes on to show.
  if (shown.draft === null && version === "now") setVersion("new");
  const isNew = version === "new";
  const edit = (what: Editing) => {
    // What came of the press before is not true of what is saved next.
    acts.setCame(null);
    setEditing(what);
  };
  const onEdit = kind.mine && kind.retired === null && isNew ? edit : null;
  const shape = (isNew ? (shown.draft ?? shown.live) : shown.live)?.shape;
  const back = (before: number) => {
    acts.ask({ what: "back", over: kind, version: before });
  };
  const parts = {
    says: (
      <KindSays
        kind={shown}
        version={version}
        onVersion={setVersion}
        onEdit={
          onEdit &&
          ((what) => {
            onEdit({ what });
          })
        }
      />
    ),
    finds: shape !== undefined && <KindFinds shape={shape} added={isNew ? addedIn(shown) : NONE} onEdit={onEdit} />,
    knows: (
      <>
        {shape !== undefined && <KindKnows shape={shape} files={kind.files} onEdit={onEdit} />}
        <KindHistory history={kind.history} onBack={onEdit === null ? null : back} />
      </>
    ),
    test: <LatestTest id={kind.id} loaded={loaded} onRetry={retry} />,
  };
  return (
    <div className={styles.column}>
      <KindCame {...acts} />
      <AgentSays kind={kind} acts={acts} onKind={onKind} />
      <Parts name={kind.name} parts={parts} />
      <KindButtons {...{ kind, acts, phone }} stands={valueOfLoad(loaded)?.stands ?? null} />
      <KindAsked {...{ kind, acts, onKind, onScored, onClosed }} />
      {editing !== null && (
        <KindEdits
          kind={kind}
          editing={editing}
          onKind={onKind}
          onClose={() => {
            setEditing(null);
            focusHead();
          }}
        />
      )}
    </div>
  );
}

export function KindScreen({ kindId, isTries = false }: { readonly kindId: string; readonly isTries?: boolean }) {
  const [loaded, retry, answered, rereadKind] = useLoad(
    useCallback(() => kindsApi.kind(kindId), [kindId]),
    `kind of call ${kindId}`,
  );
  const onKind = useCallback(
    (kind: Kind) => {
      answered({ kind });
    },
    [answered],
  );
  if (loaded.state === "loading") return <PanelLoading />;
  if (loaded.state === "failed") {
    if (loaded.notFound) return <PanelMissing line={copy.missing} />;
    return <PanelFailed onRetry={retry} requestId={loaded.requestId} />;
  }
  const Page = isTries ? TriesPage : KindPage;
  return <Page kind={loaded.value.kind} {...{ onKind, rereadKind }} />;
}
