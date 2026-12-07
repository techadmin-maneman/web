// Operations · Quality (docs/decisions/0187-recalls.md, 0188-failure-rates-and-value-at-risk.md): every recall, each
// opened to where its lot is and who wears it, and a lot recalled with why; failure rates; and the value at risk.

import { keptWhole } from "@maneman/web-kit/kept-whole";
import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Toast } from "@maneman/ui/Toast";
import { indiaDate } from "@maneman/web-kit/dates";
import { plainDate } from "@maneman/web-kit/plain-date";
import { Badge } from "@maneman/ui/Badge";
import { TextButton } from "@maneman/ui/TextLink";
import { Panel } from "@maneman/ui/Panel";
import { EmptyState } from "@maneman/ui/EmptyState";
import { Table } from "@maneman/ui/Table";
import { ViewRows } from "@maneman/ui/ListRow";
import { useIsPhone } from "../lib/media.ts";
import { Narrowing, SortHeads, TableEnd } from "@maneman/ui/TableTools";
import { useTableView, type Column } from "@maneman/ui/useTableView";
import { useLoad } from "@maneman/ui/useLoad";
import { useRowPanel, type RowOpener } from "@maneman/ui/useRowPanel";
import { errorText, type Failure } from "@maneman/web-kit/refusal";
import { useState } from "react";
import form from "@maneman/ui/forms.module.css";
import { quality as copy } from "../content/quality.ts";
import { useAccess } from "../lib/access.ts";
import { useSaid } from "../lib/said.ts";
import { PanelLoading, PanelFailed } from "@maneman/ui/States";
import { ExpiryRiskPanel } from "./ExpiryRisk.tsx";
import { FailuresPanel } from "./Failures.tsx";
import { DrawerButton } from "@maneman/ui/DrawerButton";
import { PageActions } from "../frame/PageHead.tsx";
import styles from "./quality.module.css";
import { RaiseRecall, RecallDetail, type Answer, type Quality, type Detail } from "./Recall.tsx";
import { Refusal } from "@maneman/ui/Refusal";
import { RowHead } from "@maneman/ui/RowHead";
import { dotted } from "@maneman/web-kit/kept-whole";
import { qualityApi } from "./quality-api.ts";

const loadRecalls = () => qualityApi.recalls();

type Recalled = Quality["recalls"][number];

const [recallHead, itemHead, lotHead, raisedHead, statusHead] = copy.columns;
const standingOf = (recall: Recalled) => (recall.closed_at === null ? copy.open : copy.closed);

const COLUMNS: readonly Column<Recalled>[] = [
  { label: recallHead, sort: (recall) => recall.number, width: "short" },
  { label: itemHead, sort: (recall) => recall.name, choice: (recall) => recall.name },
  { label: lotHead, sort: (recall) => recall.lot_code, width: "short" },
  { label: raisedHead, sort: (recall) => recall.raised_at, width: "short" },
  { label: statusHead, sort: standingOf, choice: standingOf, width: "state" },
];

function Recalls({ quality, opener, onOpen }: { quality: Quality; opener: RowOpener; onOpen: (id: string) => void }) {
  const view = useTableView(quality.recalls, COLUMNS, {
    search: (recall) => `${copy.number(recall.number)} ${recall.name} ${recall.lot_code}`,
  });
  const phone = useIsPhone();
  if (quality.recalls.length === 0) return <EmptyState look="panel" line={copy.none} />;
  if (phone) {
    return (
      <>
        <Narrowing view={view} label={copy.find} />
        <ViewRows
          rows={view.shown}
          label={copy.title}
          row={(recall) => ({
            key: recall.id,
            title: keptWhole(`${copy.number(recall.number)} · ${recall.name}`),
            meta: dotted(recall.lot_code, plainDate(indiaDate(recall.raised_at))),
            end: standingOf(recall),
            endTone: recall.closed_at === null ? "attention" : "muted",
            label: copy.view(copy.number(recall.number)),
            onClick: () => {
              onOpen(recall.id);
            },
          })}
        />
        <TableEnd view={view} />
      </>
    );
  }
  return (
    <>
      <Narrowing view={view} label={copy.find} />
      <Table>
        <thead>
          <tr>
            <SortHeads view={view} />
          </tr>
        </thead>
        <tbody>
          {view.shown.map((recall) => (
            <tr key={recall.id}>
              <RowHead>
                <TextButton
                  compact
                  aria-label={copy.view(copy.number(recall.number))}
                  {...opener(recall.id, () => {
                    onOpen(recall.id);
                  })}
                >
                  {copy.number(recall.number)}
                </TextButton>
              </RowHead>
              <td>{keptWhole(recall.name)}</td>
              <td>{recall.lot_code}</td>
              <td>{plainDate(indiaDate(recall.raised_at))}</td>
              <td>
                {recall.closed_at === null ? (
                  <Badge tone="attention">{copy.open}</Badge>
                ) : (
                  <Badge tone="done">{copy.closed}</Badge>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </Table>
      <TableEnd view={view} />
    </>
  );
}

export function QualityScreen() {
  const [loaded, retry] = useLoad(loadRecalls);
  const [quality, setQuality] = useState<Quality | null>(null);
  const [opened, setOpened] = useState<Detail | null>(null);
  const { open: openId, setOpen, panelId, opener } = useRowPanel();
  const [said, say] = useSaid();
  const [failure, setFailure] = useState<Failure | null>(null);
  const access = useAccess();
  const current = quality ?? (loaded.state === "loaded" ? loaded.value : null);
  const reload = () => {
    void loadRecalls().then((answer) => {
      if (answer.ok) setQuality(answer.body);
    });
  };
  const answered = (answer: Answer, words: string) => {
    if (!answer.ok) {
      setFailure({ code: answer.code, fields: answer.fields });
      return;
    }
    setOpened(answer.body);
    setOpen(answer.body.id);
    say(words);
    setFailure(null);
    reload();
  };
  const open = (id: string) => {
    void qualityApi.recall(id).then((answer) => {
      if (answer.ok) setOpened(answer.body);
    });
  };
  return (
    <>
      {loaded.state === "loading" && <PanelLoading />}
      {loaded.state === "failed" && <PanelFailed onRetry={retry} requestId={loaded.requestId} />}
      {current !== null && (
        <div className={form.screen}>
          {access.mayCall("POST /api/recalls") && (
            <PageActions>
              <DrawerButton
                icon={ACTION_ICONS.triangleExclamationPoint}
                label={copy.raise}
                waitsFor={current.lots.length === 0 ? copy.noLots : null}
              >
                {(close) => (
                  <RaiseRecall
                    quality={current}
                    onAnswer={(answer, words) => {
                      answered(answer, words);
                      close();
                    }}
                  />
                )}
              </DrawerButton>
            </PageActions>
          )}
          {/* Recalls and failure rates side by side, as the redesign draws them; the value at risk beneath. */}
          <div className={styles.cards}>
            <Panel titleId="quality-recalls" title={copy.recalls}>
              <Recalls quality={current} opener={opener} onOpen={open} />
              {failure !== null && <Refusal className={form.error} said={errorText(copy.errors, failure)} />}
            </Panel>
            <FailuresPanel />
            {access.mayCall("GET /api/stock/expiry-risk") && <ExpiryRiskPanel className={styles.wide} />}
          </div>
          {said !== null && <Toast key={said.nth}>{said.words}</Toast>}
          {opened !== null && opened.id === openId && (
            <RecallDetail key={opened.id} id={panelId} recall={opened} onAnswer={answered} />
          )}
        </div>
      )}
    </>
  );
}
