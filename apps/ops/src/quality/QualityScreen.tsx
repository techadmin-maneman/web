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
import { keepBody, useLoad, valueOfLoad } from "@maneman/ui/useLoad";
import { useRowPanel, type RowOpener } from "@maneman/ui/useRowPanel";
import { errorText, type Failure } from "@maneman/web-kit/refusal";
import { useCallback, useState } from "react";
import form from "@maneman/ui/forms.module.css";
import { quality as copy } from "../content/quality.ts";
import { useAccess } from "../lib/access.ts";
import { useSaid } from "../lib/said.ts";
import { PanelLoading, PanelFailed } from "@maneman/ui/States";
import { ExpiryRiskPanel } from "./ExpiryRisk.tsx";
import { FailuresPanel } from "./Failures.tsx";
import { DrawerButton } from "@maneman/ui/DrawerButton";
import { PageActions } from "../frame/PageHead.tsx";
import { RaiseRecall, RecallDetail, type Answer, type Quality } from "./Recall.tsx";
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
  {
    label: raisedHead,
    sort: (recall) => recall.raised_at,
    day: (recall) => indiaDate(recall.raised_at),
    width: "short",
  },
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
                <TextButton compact aria-label={copy.view(copy.number(recall.number))} {...opener(recall.id)}>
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

/** One recall's own read, kept for the page opened on it again. */
const keyOf = (id: string) => `recall ${id}`;

/** The recall opened: where its lot is and who wears it, as it now stands. */
function OpenRecall(props: { id: string; panelId: string; onAnswer: (answer: Answer, words: string) => void }) {
  const { id, panelId, onAnswer } = props;
  const load = useCallback(() => qualityApi.recall(id), [id]);
  const [loaded, retry, change] = useLoad(load, keyOf(id));
  if (loaded.state === "loading") return <PanelLoading />;
  if (loaded.state === "failed") return <PanelFailed onRetry={retry} requestId={loaded.requestId} />;
  return (
    <RecallDetail
      id={panelId}
      recall={loaded.value}
      onAnswer={(answer, words) => {
        if (answer.ok) change(answer.body);
        onAnswer(answer, words);
      }}
    />
  );
}

export function QualityScreen() {
  const [loaded, retry, , reread] = useLoad(loadRecalls);
  const { open: openId, setOpen, panelId, opener } = useRowPanel();
  const [said, say] = useSaid();
  const [failure, setFailure] = useState<Failure | null>(null);
  const access = useAccess();
  const current = valueOfLoad(loaded);
  const answered = (answer: Answer, words: string) => {
    if (!answer.ok) {
      setFailure({ code: answer.code, fields: answer.fields });
      return;
    }
    say(words);
    setFailure(null);
    void reread();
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
                      if (answer.ok) {
                        keepBody(keyOf(answer.body.id), answer.body);
                        setOpen(answer.body.id);
                      }
                      answered(answer, words);
                      close();
                    }}
                  />
                )}
              </DrawerButton>
            </PageActions>
          )}
          <Panel titleId="quality-recalls" title={copy.recalls}>
            <Recalls quality={current} opener={opener} onOpen={setOpen} />
            {failure !== null && <Refusal className={form.error} said={errorText(copy.errors, failure)} />}
          </Panel>
          <FailuresPanel />
          {access.mayCall("GET /api/stock/expiry-risk") && <ExpiryRiskPanel />}
          {said !== null && <Toast key={said.nth}>{said.words}</Toast>}
          {openId !== null && <OpenRecall key={openId} id={openId} panelId={panelId} onAnswer={answered} />}
        </div>
      )}
    </>
  );
}
