// A kind of call's own page (docs/decisions/0453-kinds-of-call.md), beneath the list in Settings: what it says, with
// its latest test call beside it, each part changed in the drawer its pencil or its name opens.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { PanelFailed, PanelLoading, PanelMissing } from "@maneman/ui/States";
import { TabButton, Tabs } from "@maneman/ui/Tabs";
import { useLoad, valueOfLoad, type Loaded } from "@maneman/ui/useLoad";
import { apiNow } from "@maneman/web-kit/clock";
import { todayInIndia } from "@maneman/web-kit/dates";
import { changesBetween } from "@rules/policy/call-kinds.ts";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { callKinds as copy } from "../content/call-kinds.ts";
import { useRecordHead, useRecordTitle, type RecordHead } from "../frame/PageHead.tsx";
import { useIsBelowDesk, useIsPhone } from "../lib/media.ts";
import { agentBadge, agentFact, useAgentOnItsWay } from "./agent-state.ts";
import { AgentSays } from "./AgentSays.tsx";
import { KindAsked, KindButtons, KindCame, useKindActs } from "./KindActions.tsx";
import type { Editing } from "./KindEdits.tsx";
import { KindHistory } from "./KindHistory.tsx";
import { KindFinds, KindKnows } from "./KindRows.tsx";
import { KindSays, type Shown } from "./KindSays.tsx";
import { KindTries } from "./KindTries.tsx";
import { LatestTest } from "./LatestTest.tsx";
import { kindsApi, type Kind, type Tries } from "./kinds-api.ts";
import { areOf } from "./sending.ts";
import styles from "./kind-screen.module.css";
import { STATE_TONES } from "../lib/state-tones.ts";

const TABS = ["says", "finds", "knows", "test"] as const;
type Tab = (typeof TABS)[number];

type Badge = RecordHead["badges"][number];
function badgesOf({ live, draft, retired, agent }: Kind, phone: boolean): Badge[] {
  if (retired !== null) return [{ words: copy.status.retired, tone: STATE_TONES.kind.retired }];
  if (live === null) return [{ words: copy.status.notApproved, tone: STATE_TONES.kind.not_approved }];
  const many = draft === null ? 0 : changesBetween(live.shape, draft.shape).length;
  const changed: Badge = { words: phone ? copy.changes(many) : copy.draft(many), tone: STATE_TONES.kind.draft };
  const its = agent === null ? null : agentBadge(agent.state);
  return [
    // No call goes by a kind whose first agent is still to come.
    ...(agent?.waits === true ? [] : [{ words: copy.status.on, tone: STATE_TONES.kind.on }]),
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
 * How its callers did, only ever beside the kind they did it on: whichever of the two was changed first, both are read
 * again and the scores wait. Still apart, or not read, they could not be loaded.
 */
function useTries(kind: Kind, rereadKind: () => Promise<void>) {
  const { id, revision, retired } = kind;
  const [read, retry, , reread] = useLoad(
    useCallback(() => kindsApi.tries(id), [id]),
    `tries of ${id}`,
  );
  /** Which two are apart; null where they are not. */
  const apart =
    read.state === "loaded" && !areOf(read.value, kind)
      ? [revision, retired !== null, read.value.revision, read.value.retired].join(" ")
      : null;
  /** The two that were read again, and were apart still. */
  const [stayed, setStayed] = useState<string | null>(null);
  const isLost = apart !== null && stayed === apart;
  useEffect(() => {
    if (apart === null || isLost) return undefined;
    let isOver = false;
    void Promise.all([reread(), rereadKind()]).then(() => {
      if (!isOver) setStayed(apart);
    });
    return () => {
      isOver = true;
    };
  }, [apart, isLost, reread, rereadKind]);
  const waits: Loaded<Tries> = isLost ? { state: "failed", notFound: false, requestId: null } : { state: "loading" };
  const again = () => {
    setStayed(null);
  };
  const onScored = useCallback(() => void reread(), [reread]);
  const onClosed = () => {
    onScored();
    void rereadKind();
  };
  return { loaded: apart === null ? read : waits, onRetry: isLost ? again : retry, onScored, onClosed };
}

function TriesPage({ kind, onKind, rereadKind }: PageProps) {
  const acts = useKindActs(kind, onKind);
  const tries = useTries(kind, rereadKind);
  // The draft is what is tried: whether calls go by the kind is its own page's to say.
  const badges = useMemo(() => {
    const all = badgesOf(kind, false);
    return kind.draft === null || kind.live === null ? all : all.filter(({ words }) => words !== copy.status.on);
  }, [kind]);
  return <KindTries {...{ kind, acts, badges, onKind, ...tries }} />;
}

export function KindPage({ kind, onKind, rereadKind }: PageProps) {
  const phone = useIsPhone();
  const [version, setVersion] = useState<Shown>("new");
  const acts = useKindActs(kind, onKind);
  const { loaded, onRetry, onScored, onClosed } = useTries(kind, rereadKind);
  useKindHead(kind, phone);
  useAgentOnItsWay(kind, onKind);
  // Nothing goes by a retired kind, so what it last went by is all there is to read, or its draft where nothing did.
  const shown = kind.retired === null || kind.live === null ? kind : { ...kind, draft: null };
  // With no draft there is one version to see, so a draft made next, by anyone, is what the page goes on to show.
  if (shown.draft === null && version === "now") setVersion("new");
  const isNew = version === "new";
  const edit = (editing: Editing) => {
    acts.ask({ what: "edit", editing });
  };
  const onEdit = kind.mine && kind.retired === null && isNew ? edit : null;
  const shape = (isNew ? (shown.draft ?? shown.live) : shown.live)?.shape;
  const back = (before: number) => {
    acts.ask({ what: "back", version: before });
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
    test: <LatestTest id={kind.id} loaded={loaded} onRetry={onRetry} />,
  };
  return (
    <div className={styles.column}>
      <KindCame {...acts} />
      <AgentSays kind={kind} acts={acts} onKind={onKind} />
      <Parts name={kind.name} parts={parts} />
      <KindButtons {...{ kind, acts, phone }} stands={valueOfLoad(loaded)?.stands ?? null} />
      <KindAsked {...{ acts, onKind, onScored, onClosed }} />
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
