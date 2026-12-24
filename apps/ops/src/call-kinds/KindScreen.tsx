// A kind of call's own page (docs/decisions/0453-kinds-of-call.md), beneath the list in Settings: what it says, with
// its latest test call beside it.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { EmptyState } from "@maneman/ui/EmptyState";
import { Panel } from "@maneman/ui/Panel";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { TabButton, Tabs } from "@maneman/ui/Tabs";
import { useLoad } from "@maneman/ui/useLoad";
import { changesBetween } from "@rules/policy/call-kinds.ts";
import { useCallback, useMemo, useState } from "react";
import { callKinds as copy } from "../content/call-kinds.ts";
import { useRecordHead, useRecordTitle, type RecordHead } from "../frame/PageHead.tsx";
import { useIsBelowDesk, useIsPhone } from "../lib/media.ts";
import { KindHistory } from "./KindHistory.tsx";
import { KindFinds, KindKnows } from "./KindRows.tsx";
import { KindSays, type Shown } from "./KindSays.tsx";
import { kindsApi, type Kind } from "./kinds-api.ts";
import styles from "./kind-screen.module.css";

const TABS = ["says", "finds", "knows", "test"] as const;

type Badge = RecordHead["badges"][number];
function badgesOf({ live, draft, retired }: Kind, phone: boolean): Badge[] {
  if (retired !== null) return [{ words: copy.status.retired, tone: "neutral" }];
  if (live === null) return [{ words: copy.status.notApproved, tone: "neutral" }];
  const on: Badge = { words: copy.status.on, tone: "done" };
  if (draft === null) return [on];
  const many = changesBetween(live.shape, draft.shape).length;
  return [on, { words: phone ? copy.changes(many) : copy.draft(many), tone: "attention" }];
}

export function KindPage({ kind }: { kind: Kind }) {
  const phone = useIsPhone();
  const isNarrow = useIsBelowDesk();
  const [tab, setTab] = useState<(typeof TABS)[number]>("says");
  const [version, setVersion] = useState<Shown>("new");
  const shape = (version === "now" ? kind.live : (kind.draft ?? kind.live))?.shape;
  useRecordTitle(kind.name);
  useRecordHead(
    useMemo(
      () => ({
        icon: ACTION_ICONS.phone,
        badges: badgesOf(kind, phone),
        facts: phone
          ? []
          : [
              copy.reviews(copy.teams[kind.team]),
              ...(kind.used_by.length === 0 ? [] : [copy.usedBy(kind.used_by.map(({ name }) => name))]),
            ],
      }),
      [kind, phone],
    ),
  );
  const says = <KindSays kind={kind} version={version} onVersion={setVersion} />;
  const finds = shape !== undefined && <KindFinds shape={shape} />;
  const knows = (
    <>
      {shape !== undefined && <KindKnows shape={shape} />}
      <KindHistory history={kind.history} />
    </>
  );
  const test = (
    <Panel titleId="test" title={copy.latestTest}>
      <EmptyState look="panel" line={copy.notRung} />
    </Panel>
  );
  if (isNarrow) {
    return (
      <div className={styles.column}>
        <Tabs label={kind.name}>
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
        {{ says, finds, knows, test }[tab]}
      </div>
    );
  }
  return (
    <div className={styles.page}>
      <div className={styles.column}>
        {says}
        {finds}
        {knows}
      </div>
      {test}
    </div>
  );
}

export function KindScreen({ kindId }: { kindId: string }) {
  const [loaded, retry] = useLoad(useCallback(() => kindsApi.kind(kindId), [kindId]));
  if (loaded.state === "loading") return <PanelLoading />;
  if (loaded.state === "failed") return <PanelFailed onRetry={retry} requestId={loaded.requestId} />;
  return <KindPage kind={loaded.value.kind} />;
}
