// Operations · Supply plan (docs/decisions/0180-supply-plan.md): the latest draft's transfers, by where they go, and
// orders, by supplier, each with the figures behind it; a run approved together once asked, or a line at a time at a
// quantity or rejected with why; and the plan drafted again from the latest forecast. Beneath, the forecast itself and
// the events calendar it reads.

import { keptWhole } from "@maneman/web-kit/kept-whole";
import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Toast } from "@maneman/ui/Toast";
import { Panel } from "@maneman/ui/Panel";
import { Button } from "@maneman/ui/Button";
import { EmptyState } from "@maneman/ui/EmptyState";
import { Note } from "@maneman/ui/Note";
import { Notice } from "@maneman/ui/Notice";
import { classes } from "@maneman/ui/classes";
import { columnWidth, type ColumnWidth, FIGURE, Table, TableScroll } from "@maneman/ui/Table";
import { TextButton } from "@maneman/ui/TextLink";
import { useLoad } from "@maneman/ui/useLoad";
import { errorText, type Failure } from "@maneman/web-kit/refusal";
import { useState } from "react";
import form from "@maneman/ui/forms.module.css";
import { skusOf } from "@maneman/web-kit/figures";
import { supplyPlan as copy } from "../content/supply-plan.ts";
import { PageActions, useHeaderSub } from "../frame/PageHead.tsx";
import { useAccess } from "../lib/access.ts";
import { useSaid } from "../lib/said.ts";
import { PanelLoading, PanelFailed } from "@maneman/ui/States";
import { LineState, PlanLineSteps, type Answer, type Line, type Plan } from "./PlanLine.tsx";
import { Planning } from "./Planning.tsx";
import { LineGroup } from "./LineGroup.tsx";
import { Refusal } from "@maneman/ui/Refusal";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { ListTools } from "@maneman/ui/ListTools";
import { RowHead } from "@maneman/ui/RowHead";
import styles from "./supply-plan.module.css";
import { supplyPlanApi } from "./supply-plan-api.ts";

const loadPlan = () => supplyPlanApi.plan();

/** One line in its table: its item, which opens the line to decide, why it is there, where it goes, and how it stands. */
function LineRow({ line, kind, onOpen }: { line: Line; kind: "transfer" | "order"; onOpen: () => void }) {
  return (
    <tr>
      <RowHead>
        <TextButton compact aria-label={copy.openLine(line.name)} onClick={onOpen}>
          {keptWhole(line.name)}
        </TextButton>
        <span className={styles.why}>{copy.why(line)}</span>
      </RowHead>
      {kind === "transfer" ? (
        <>
          <td>{line.from ?? ""}</td>
          <td>{line.to ?? ""}</td>
        </>
      ) : (
        <td>{line.supplier ?? ""}</td>
      )}
      <td>{line.city ?? copy.everyCity}</td>
      <td className={FIGURE}>{skusOf(line.quantity ?? line.proposed, line)}</td>
      <td>
        <LineState line={line} />
      </td>
    </tr>
  );
}

/** Where a line goes, or where it comes from: a transfer's place, an order's supplier. */
const whereOf = (line: Line, kind: "transfer" | "order"): string =>
  (kind === "transfer" ? line.to : line.supplier) ?? copy.everyCity;

/** A transfer's columns by what each holds: the item, where from and to, what for, the quantity and its state. */
const TRANSFER_WIDTHS: readonly (ColumnWidth | undefined)[] = [
  undefined,
  "amount",
  "amount",
  "short",
  "count",
  "state",
];
/** An order's: the item, the supplier, what for, the quantity and its state. */
const ORDER_WIDTHS: readonly (ColumnWidth | undefined)[] = [undefined, "amount", "short", "count", "state"];

function Lines({
  lines,
  kind,
  onAnswer,
}: {
  lines: readonly Line[];
  kind: "transfer" | "order";
  onAnswer: (answer: Answer, said: string) => void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const ofKind = lines.filter((line) => line.kind === kind);
  const columns = kind === "transfer" ? copy.transferColumns : copy.orderColumns;
  const widths = kind === "transfer" ? TRANSFER_WIDTHS : ORDER_WIDTHS;
  const opened = ofKind.find((line) => line.id === open);
  if (ofKind.length === 0) return null;
  return (
    <Panel titleId={`plan-${kind}`} title={kind === "transfer" ? copy.transfers : copy.orders}>
      <ListTools
        rows={ofKind}
        textOf={(line) => [line.name, line.from, line.to, line.supplier, line.city].join(" ")}
        label={copy.find}
      >
        {(shown) => (
          <TableScroll labelledBy={`plan-${kind}`}>
            <Table>
              <thead>
                <tr>
                  {columns.map((column, at) => (
                    <th
                      key={column}
                      scope="col"
                      className={classes(column === copy.quantityColumn ? FIGURE : undefined, columnWidth(widths[at]))}
                    >
                      {column}
                    </th>
                  ))}
                </tr>
              </thead>
              {[...Map.groupBy(shown, (line) => whereOf(line, kind))].map(([where, group]) => (
                <LineGroup key={where} where={where} lines={group} columns={columns.length} onAnswer={onAnswer}>
                  {group.map((line) => (
                    <LineRow
                      key={line.id}
                      line={line}
                      kind={kind}
                      onOpen={() => {
                        setOpen(line.id);
                      }}
                    />
                  ))}
                </LineGroup>
              ))}
            </Table>
          </TableScroll>
        )}
      </ListTools>
      {opened !== undefined && (
        <FormDrawer
          title={keptWhole(opened.name)}
          onClose={() => {
            setOpen(null);
          }}
        >
          <Note>{copy.why(opened)}</Note>
          <PlanLineSteps
            line={opened}
            onAnswer={(answer, said) => {
              onAnswer(answer, said);
              if (answer.ok) setOpen(null);
            }}
          />
        </FormDrawer>
      )}
    </Panel>
  );
}

export function SupplyPlanScreen() {
  const [loaded, retry] = useLoad(loadPlan);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [said, say] = useSaid();
  const [failure, setFailure] = useState<Failure | null>(null);
  const access = useAccess();
  const current = plan ?? (loaded.state === "loaded" ? loaded.value : null);
  const proposed = current?.lines.filter((line) => line.state === "proposed").length ?? 0;
  useHeaderSub(proposed === 0 ? undefined : copy.linesToApprove(proposed));
  const answered = (answer: Answer, words: string) => {
    if (answer.ok) {
      setPlan(answer.body);
      say(words);
      setFailure(null);
    } else setFailure({ code: answer.code, fields: answer.fields });
  };
  return (
    <>
      {loaded.state === "loading" && <PanelLoading />}
      {loaded.state === "failed" && <PanelFailed onRetry={retry} requestId={loaded.requestId} />}
      {current !== null && (
        <div className={form.screen}>
          {current.past_horizon.length > 0 && (
            <Notice tone="warning">
              {copy.pastHorizon(
                current.past_horizon.map((item) => ({ name: item.name, days: item.days_needed })),
                current.forecast_days,
              )}
            </Notice>
          )}
          {current.lines.length === 0 && (
            <Panel titleId="plan-lines" title={copy.toApprove}>
              <EmptyState look="panel" line={copy.none} />
            </Panel>
          )}
          <Lines lines={current.lines} kind="transfer" onAnswer={answered} />
          <Lines lines={current.lines} kind="order" onAnswer={answered} />
          {said !== null && <Toast key={said.nth}>{said.words}</Toast>}
          {failure !== null && <Refusal className={form.error} said={errorText(copy.errors, failure)} />}
          {access.mayCall("POST /api/supply-plan/draft") && (
            <PageActions>
              <Button
                icon={ACTION_ICONS.shoppingCart}
                variant="outline"
                size="small"
                onClick={() =>
                  void supplyPlanApi.draftPlan().then((answer) => {
                    answered(answer, copy.drafted);
                  })
                }
              >
                {copy.draft}
              </Button>
            </PageActions>
          )}
          <Planning />
        </div>
      )}
    </>
  );
}
