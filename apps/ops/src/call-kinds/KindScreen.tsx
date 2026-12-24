// A kind of call's own page (docs/decisions/0453-kinds-of-call.md), beneath the list in Settings: what it says, with
// its latest test call beside it.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { EmptyState } from "@maneman/ui/EmptyState";
import { Panel } from "@maneman/ui/Panel";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { useLoad } from "@maneman/ui/useLoad";
import { changesBetween } from "@rules/policy/call-kinds.ts";
import { useCallback, useMemo, useState } from "react";
import { callKinds as copy } from "../content/call-kinds.ts";
import { useRecordHead, useRecordTitle, type RecordHead } from "../frame/PageHead.tsx";
import { useIsPhone } from "../lib/media.ts";
import { KindHistory } from "./KindHistory.tsx";
import { KindRows } from "./KindRows.tsx";
import { KindSays, type Shown } from "./KindSays.tsx";
import { kindsApi, type Kind } from "./kinds-api.ts";
import styles from "./kind-screen.module.css";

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
  return (
    <div className={styles.page}>
      <div className={styles.column}>
        <KindSays kind={kind} version={version} onVersion={setVersion} />
        {shape !== undefined && <KindRows shape={shape} />}
        <KindHistory history={kind.history} />
      </div>
      <Panel titleId="test" title={copy.latestTest}>
        <EmptyState look="panel" line={copy.notRung} />
      </Panel>
    </div>
  );
}

export function KindScreen({ kindId }: { kindId: string }) {
  const [loaded, retry] = useLoad(useCallback(() => kindsApi.kind(kindId), [kindId]));
  if (loaded.state === "loading") return <PanelLoading />;
  if (loaded.state === "failed") return <PanelFailed onRetry={retry} requestId={loaded.requestId} />;
  return <KindPage kind={loaded.value.kind} />;
}
