// Inventory › Tools (docs/decisions/0378-tools-and-kits.md): every technician's tool by its label, who has it, where it
// stands and what it cost. A row opens its record.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Apart } from "@maneman/ui/Apart";
import { DrawerButton } from "@maneman/ui/DrawerButton";
import { EmptyState } from "@maneman/ui/EmptyState";
import { ViewRows } from "@maneman/ui/ListRow";
import { Panel } from "@maneman/ui/Panel";
import { RowHead } from "@maneman/ui/RowHead";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { CellDetail, FIGURE, givesWay, Table, TableScroll } from "@maneman/ui/Table";
import { ListTotal, Narrowing, SortHeads, TableEnd, TableTotal } from "@maneman/ui/TableTools";
import { TextButton } from "@maneman/ui/TextLink";
import { Toast } from "@maneman/ui/Toast";
import { WholeWords } from "@maneman/ui/WholeWords";
import form from "@maneman/ui/forms.module.css";
import { useLoad } from "@maneman/ui/useLoad";
import { useTableView, type Column } from "@maneman/ui/useTableView";
import { fullDate } from "@maneman/web-kit/dates";
import { sumOf } from "@maneman/web-kit/figures";
import { keptWhole } from "@maneman/web-kit/kept-whole";
import { rupees } from "@maneman/web-kit/money";
import { useState } from "react";
import { tools as copy } from "../content/tools.ts";
import { PageActions, useHeaderSub } from "../frame/PageHead.tsx";
import { useAccess } from "../lib/access.ts";
import { useIsPhone } from "../lib/media.ts";
import { useSaid } from "../lib/said.ts";
import { useLatest } from "../lib/useLatest.ts";
import { AddTools } from "./AddTools.tsx";
import { ToolDrawer } from "./ToolDrawer.tsx";
import { statusWords, ToolStatus } from "./ToolStatus.tsx";
import { toolsApi, type Tool, type Tools } from "./tools-api.ts";
import styles from "./tools.module.css";

const withOf = (tool: Tool): string => tool.place?.name ?? "";

/** As the table narrows, the day a tool was bought goes beneath its name. */
const BOUGHT = "first";

const COLUMNS: readonly Column<Tool>[] = [
  { label: copy.columns.tool, sort: (tool) => tool.name, choice: (tool) => tool.name },
  { label: copy.columns.label, sort: (tool) => tool.label, width: "short" },
  { label: copy.columns.with, sort: withOf, choice: withOf, width: "amount" },
  {
    label: copy.columns.status,
    sort: (tool) => statusWords(tool.status),
    choice: (tool) => statusWords(tool.status),
    width: "state",
  },
  { label: copy.columns.bought, sort: (tool) => tool.bought_on, width: "short", givesWay: BOUGHT },
];

const costOf = (tools: readonly Tool[]): string => rupees(sumOf(tools, (tool) => tool.cost ?? 0));

const COST: Column<Tool> = {
  label: copy.columns.cost,
  sort: (tool) => tool.cost ?? 0,
  total: costOf,
  figure: true,
  width: "count",
};

/** Whether they see what tools cost us. */
const seesCosts = (tools: readonly Tool[]): boolean => tools.every((tool) => tool.cost !== null);

const isGone = (tool: Tool): boolean => tool.status === "lost" || tool.status === "retired";

/** `id`: the heading of the panel it stands in, which names its region. */
function ToolTable({ id, rows, onOpen }: { id: string; rows: readonly Tool[]; onOpen: (tool: Tool) => void }) {
  const costs = seesCosts(rows);
  const view = useTableView(rows, costs ? [...COLUMNS, COST] : COLUMNS, {
    search: (tool) => `${tool.name} ${tool.label} ${withOf(tool)}`,
  });
  const phone = useIsPhone();
  return (
    <>
      <Narrowing view={view} label={copy.find} />
      {phone ? (
        <ViewRows
          rows={view.shown}
          label={copy.title}
          row={(tool) => ({
            key: tool.id,
            title: keptWhole(tool.name),
            meta: copy.meta(tool.label, withOf(tool)),
            end: <ToolStatus status={tool.status} />,
            label: copy.open(tool.name, tool.label),
            onClick: () => {
              onOpen(tool);
            },
          })}
        />
      ) : (
        <TableScroll labelledBy={id}>
          <Table className={styles.table}>
            <thead>
              <tr>
                <SortHeads view={view} />
              </tr>
            </thead>
            <tbody>
              {view.shown.map((tool) => (
                <tr key={tool.id}>
                  <RowHead>
                    <TextButton
                      compact
                      aria-label={copy.open(tool.name, tool.label)}
                      onClick={() => {
                        onOpen(tool);
                      }}
                    >
                      <WholeWords text={keptWhole(tool.name)} />
                    </TextButton>
                    <CellDetail once={BOUGHT} name={copy.columns.bought}>
                      {fullDate(tool.bought_on)}
                    </CellDetail>
                  </RowHead>
                  <td>{tool.label}</td>
                  <td>{withOf(tool)}</td>
                  <td>
                    <ToolStatus status={tool.status} />
                  </td>
                  <td className={givesWay(BOUGHT)}>{fullDate(tool.bought_on)}</td>
                  {costs && <td className={FIGURE}>{rupees(tool.cost ?? 0)}</td>}
                </tr>
              ))}
            </tbody>
            <TableTotal view={view} />
          </Table>
        </TableScroll>
      )}
      {phone && <ListTotal view={view} />}
      <TableEnd view={view} />
    </>
  );
}

/** Add tools, the page's action: it waits for a tool among the items. */
function AddAction({ tools, onAdded }: { tools: Tools; onAdded: (tools: Tools, count: number) => void }) {
  return (
    <PageActions>
      <DrawerButton
        icon={ACTION_ICONS.plus}
        primary
        label={copy.add.title}
        waitsFor={tools.items.length === 0 ? copy.add.noItems : null}
      >
        {(close) => (
          <AddTools
            tools={tools}
            onAdded={(next, count) => {
              onAdded(next, count);
              close();
            }}
            onCancel={close}
          />
        )}
      </DrawerButton>
    </PageActions>
  );
}

export function ToolsScreen() {
  const [loaded, retry] = useLoad(toolsApi.tools);
  const [tools, setTools] = useLatest(loaded);
  const [opened, setOpened] = useState<Tool | null>(null);
  const [said, say] = useSaid();
  const mayAdd = useAccess().mayCall("POST /api/tools");
  const ours = tools?.tools.filter((tool) => !isGone(tool)) ?? [];
  const gone = tools?.tools.filter(isGone) ?? [];
  const cost = seesCosts(ours) ? costOf(ours) : null;
  useHeaderSub(ours.length === 0 ? undefined : copy.sub(ours.length, cost));
  if (tools === null) {
    return loaded.state === "failed" ? <PanelFailed onRetry={retry} requestId={loaded.requestId} /> : <PanelLoading />;
  }
  return (
    <div className={form.screen}>
      {mayAdd && (
        <AddAction
          tools={tools}
          onAdded={(next, count) => {
            setTools(next);
            say(copy.add.added(count));
          }}
        />
      )}
      <Panel titleId="tools" title={copy.title}>
        {ours.length === 0 ? (
          <EmptyState look="panel" line={copy.none} />
        ) : (
          <ToolTable id="tools" rows={ours} onOpen={setOpened} />
        )}
        {said !== null && <Toast key={said.nth}>{said.words}</Toast>}
        {opened !== null && (
          <ToolDrawer
            tool={opened}
            onSaved={setTools}
            onClose={() => {
              setOpened(null);
            }}
          />
        )}
      </Panel>
      {gone.length > 0 && (
        <Apart id="tools-gone" title={copy.gone} count={gone.length}>
          <ToolTable id="tools-gone" rows={gone} onOpen={setOpened} />
        </Apart>
      )}
    </div>
  );
}
