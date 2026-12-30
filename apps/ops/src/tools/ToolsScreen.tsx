// Inventory › Tools (docs/decisions/0378-tools-and-kits.md): every technician's tool, a row a kind that opens to its
// pieces, those lost or retired apart beneath. A piece opens its record.

import { DrawerButton } from "@maneman/ui/DrawerButton";
import { EmptyState } from "@maneman/ui/EmptyState";
import { Panel } from "@maneman/ui/Panel";
import { Toast } from "@maneman/ui/Toast";
import form from "@maneman/ui/forms.module.css";
import { useLoad, valueOfLoad } from "@maneman/ui/useLoad";
import { useState } from "react";
import { tools as copy } from "../content/tools.ts";
import { PageActions, SUB_WAITS, useHeaderSub } from "../frame/PageHead.tsx";
import { useAccess, useAccessSettled, useOnceSettled } from "../lib/access.ts";
import { PanelWaits, WaitingAction } from "../lib/PanelWaits.tsx";
import { useSaid } from "../lib/said.ts";
import { AddTools } from "./AddTools.tsx";
import { ToolDrawer } from "./ToolDrawer.tsx";
import { costOf, seesCosts, ToolFilters, ToolTable } from "./ToolTable.tsx";
import { toolsApi, type Tool, type Tools } from "./tools-api.ts";

const isGone = (tool: Tool): boolean => tool.status === "lost" || tool.status === "retired";

/** Add tools, the page's action: it waits for a tool among the items. */
function AddAction({ tools, onAdded }: { tools: Tools; onAdded: (tools: Tools, count: number) => void }) {
  return (
    <PageActions>
      <DrawerButton
        variant="primary"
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
  const [read, retry, setTools] = useLoad(toolsApi.tools);
  const loaded = useOnceSettled(read);
  const tools = valueOfLoad(loaded);
  const [opened, setOpened] = useState<Tool | null>(null);
  const [said, say] = useSaid();
  const mayAdd = useAccess().mayCall("POST /api/tools");
  // Access is everything until whoami answers, and a button drawn on it might be taken away again.
  const settled = useAccessSettled();
  const ours = tools?.tools.filter((tool) => !isGone(tool)) ?? [];
  const gone = tools?.tools.filter(isGone) ?? [];
  const cost = seesCosts(ours) ? costOf(ours) : null;
  const line = ours.length === 0 ? undefined : copy.sub(ours.length, cost);
  useHeaderSub(loaded.state === "loading" ? SUB_WAITS : line);
  if (tools === null || loaded.state !== "loaded") {
    return (
      <div className={form.screen}>
        <WaitingAction loaded={loaded} label={copy.add.title} may={settled && mayAdd} />
        <Panel titleId="tools" title={copy.title}>
          <ToolFilters />
          {loaded.state !== "loaded" && <PanelWaits loaded={loaded} onRetry={retry} />}
        </Panel>
      </div>
    );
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
        <Panel folded titleId="tools-gone" title={copy.gone} count={gone.length}>
          <ToolTable id="tools-gone" rows={gone} onOpen={setOpened} />
        </Panel>
      )}
    </div>
  );
}
