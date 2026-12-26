// Settings · Care · Flows: every flow of messages and calls to clients, with what starts it and who is in it now
// (docs/decisions/0436-flows-as-data.md).

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Badge } from "@maneman/ui/Badge";
import { DrawerButton } from "@maneman/ui/DrawerButton";
import { EmptyState } from "@maneman/ui/EmptyState";
import { ViewRows } from "@maneman/ui/ListRow";
import { Notice } from "@maneman/ui/Notice";
import { Panel } from "@maneman/ui/Panel";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { MUTED_ROW, Table, TableScroll } from "@maneman/ui/Table";
import { Narrowing, SortHeads, TableEnd } from "@maneman/ui/TableTools";
import { textLinkLook } from "@maneman/ui/TextLink";
import { useLoad, valueOfLoad } from "@maneman/ui/useLoad";
import { useTableView, type Column, type TableView } from "@maneman/ui/useTableView";
import { dotted } from "@maneman/web-kit/kept-whole";
import { making } from "../content/flow-making.ts";
import { flows as copy, steps } from "../content/flows.ts";
import { PageActions } from "../frame/PageHead.tsx";
import { OpsLink } from "../frame/Shell.tsx";
import { useAccess } from "../lib/access.ts";
import { useIsPhone } from "../lib/media.ts";
import { flowPath, settingsPath } from "../route.ts";
import { AddFlow } from "./AddFlow.tsx";
import { flowsApi, type FlowSummary } from "./flows-api.ts";
import { JustMade } from "./JustMade.tsx";
import styles from "./flows-screen.module.css";
import { startsWords } from "./step-words.ts";

function statusOf({ locked, on, version }: FlowSummary): string {
  if (locked) return copy.status.locked;
  if (version === null) return copy.status.unpublished;
  return on ? copy.status.on : copy.status.off;
}
const reachesOf = ({ messages, calls, first_publish: first }: FlowSummary): string =>
  first === "empty" ? "" : steps.reaches(messages.length, calls);
/** What one never published waits for; words WhatsApp refused, or that can't be read, are said as such. */
function firstToDo(first: NonNullable<FlowSummary["first_publish"]>, { awaiting, new_words: words }: FlowSummary) {
  if (first === "words" && (words === "refused" || words === "unreadable")) return copy.newWords[words];
  if (first !== "whatsapp") return copy.firstPublish[first];
  return awaiting > 0 ? copy.withWhatsApp(awaiting) : copy.newWords.with_whatsapp;
}
/** The one thing to see to in a flow, the most pressing first; nothing where there is none. */
function toDoOf(flow: FlowSummary): string {
  const { problems, awaiting, draft_changes: changes, new_words: words, first_publish: first } = flow;
  if (first !== null) return firstToDo(first, flow);
  if (problems.length > 0) return copy.outOfOrder;
  if (changes !== null && changes > 0) return copy.notPublished(changes);
  if (words !== null) return copy.newWords[words];
  return awaiting > 0 ? copy.withWhatsApp(awaiting) : "";
}

function Status({ flow }: { flow: FlowSummary }) {
  const { locked, version, on } = flow;
  const published = on ? "done" : "neutral";
  const tone = version === null ? "attention" : published;
  return <Badge tone={locked ? "neutral" : tone}>{statusOf(flow)}</Badge>;
}

const COLUMNS: readonly Column<FlowSummary>[] = [
  { label: copy.columns.flow, sort: ({ name }) => name },
  { label: copy.columns.starts, sort: startsWords },
  { label: copy.columns.reaches, sort: ({ messages, calls }) => messages.length + calls },
  { label: copy.columns.inIt, sort: ({ in_it }) => in_it ?? -1, width: "short" },
  { label: copy.columns.status, choice: statusOf, width: "state" },
  { label: copy.columns.toDo, sort: toDoOf },
];

function FlowRows({ view }: { view: TableView<FlowSummary> }) {
  return (
    <ViewRows
      rows={view.shown}
      label={copy.title}
      row={(flow) => ({
        key: flow.id,
        title: flow.name,
        meta: dotted(
          startsWords(flow),
          flow.in_it === null ? null : copy.inItShort(flow.in_it),
          toDoOf(flow) === "" ? null : toDoOf(flow),
        ),
        end: <Status flow={flow} />,
        to: flowPath(flow.id),
        rule: flow.problems.length > 0 ? "warning" : undefined,
      })}
    />
  );
}

function FlowTable({ view }: { view: TableView<FlowSummary> }) {
  return (
    <TableScroll labelledBy="flows">
      <Table fixed className={styles.table}>
        <thead>
          <tr>
            <SortHeads view={view} />
          </tr>
        </thead>
        <tbody>
          {view.shown.map((flow) => (
            <tr key={flow.id} className={flow.on || flow.version === null ? undefined : MUTED_ROW}>
              <th scope="row">
                <OpsLink className={textLinkLook({ compact: true })} to={flowPath(flow.id)}>
                  {flow.name}
                </OpsLink>
              </th>
              <td>{startsWords(flow)}</td>
              <td>{reachesOf(flow)}</td>
              <td>{flow.in_it ?? ""}</td>
              <td>
                <Status flow={flow} />
              </td>
              <td>{toDoOf(flow)}</td>
            </tr>
          ))}
        </tbody>
      </Table>
    </TableScroll>
  );
}

export function FlowsScreen() {
  const [loaded, retry] = useLoad(flowsApi.flows);
  const flows = valueOfLoad(loaded)?.flows ?? [];
  const view = useTableView(flows, COLUMNS, { search: (flow) => `${flow.name} ${startsWords(flow)}` });
  const phone = useIsPhone();
  const mayAdd = useAccess().mayCall("POST /api/flows");
  if (loaded.state === "loading") return <PanelLoading />;
  if (loaded.state === "failed") return <PanelFailed onRetry={retry} requestId={loaded.requestId} />;
  return (
    <>
      <JustMade path={settingsPath("flows")} />
      {flows
        .filter(({ problems }) => problems.length > 0)
        .map(({ id, name }) => (
          <Notice key={id} tone="warning">
            {copy.hasOutOfOrder(name)}
          </Notice>
        ))}
      <Panel titleId="flows" title={copy.title}>
        <Narrowing view={view} label={copy.find} />
        {view.shown.length === 0 && <EmptyState look="panel" line={copy.none} />}
        {view.shown.length > 0 && (phone ? <FlowRows view={view} /> : <FlowTable view={view} />)}
        <TableEnd view={view} />
      </Panel>
      {mayAdd && (
        <PageActions>
          <DrawerButton icon={ACTION_ICONS.plus} variant="primary" label={making.add}>
            {(close) => <AddFlow flows={flows} onCancel={close} />}
          </DrawerButton>
        </PageActions>
      )}
    </>
  );
}
