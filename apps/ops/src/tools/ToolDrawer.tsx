// A tool's record (docs/decisions/0374-tools-and-kits.md): its label, who has it, where it stands and what it cost, then
// its history; at its foot, what can be done with it as it stands.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { ChoiceRow, MoneyRow, ReadRow } from "@maneman/ui/RecordRows";
import { Refusal } from "@maneman/ui/Refusal";
import { Failed, PanelFailed, PanelLoading } from "@maneman/ui/States";
import { Toast } from "@maneman/ui/Toast";
import form from "@maneman/ui/forms.module.css";
import { useLoad } from "@maneman/ui/useLoad";
import { states } from "@maneman/ui/words";
import { fullDate } from "@maneman/web-kit/dates";
import { paiseFromRupees, rupees } from "@maneman/web-kit/money";
import { errorText } from "@maneman/web-kit/refusal";
import { useCallback, useState } from "react";
import { purchasing } from "../content/purchasing.ts";
import { tools as copy } from "../content/tools.ts";
import { useAccess } from "../lib/access.ts";
import { useLatest } from "../lib/useLatest.ts";
import { useWrite } from "../lib/write.ts";
import { MoveForm, NoteForm } from "./ToolForms.tsx";
import { ToolHistory } from "./ToolHistory.tsx";
import { statusWords, ToolStatus } from "./ToolStatus.tsx";
import { toolsApi, type Tool, type Tools } from "./tools-api.ts";
import styles from "./tools.module.css";

type Status = Tool["status"];

/** Where a tool is ours to move, lose or retire. One not received is settled on its technician's Kit tab. */
const HELD: readonly Status[] = ["spare", "in_use", "in_repair", "missing"];

const RUPEES = /^\d{1,7}(?:\.\d{1,2})?$/;

/** A tool's values: its cost changes in place, and whether it is in repair, where someone has it. */
function Rows(props: { tool: Tool; tools: Tools; bought: string; onSaved: (tools: Tools) => void }) {
  const { tool, onSaved } = props;
  const mayChange = useAccess().mayCall("PATCH /api/tools/{id}");
  const save = async (change: { cost?: number; in_repair?: boolean }) => {
    const answer = await toolsApi.changeTool(tool.id, change);
    if (!answer.ok) return errorText(copy.errors, answer);
    onSaved(answer.body);
    return null;
  };
  const cost = (typed: string) => {
    const paise = paiseFromRupees(typed);
    const most = props.tools.max_cost;
    return RUPEES.test(typed.trim()) && paise <= most
      ? save({ cost: paise })
      : Promise.resolve(copy.costUpTo(rupees(most)));
  };
  const working = tool.place?.kind === "kit" ? "in_use" : "spare";
  return (
    <div className={form.record}>
      <ReadRow label={copy.columns.label} value={tool.label} />
      <ReadRow label={copy.columns.with} value={tool.place?.name ?? ""} />
      {["spare", "in_use", "in_repair"].includes(tool.status) ? (
        <ChoiceRow
          label={copy.columns.status}
          mayChange={mayChange}
          value={tool.status}
          choices={[
            [working, statusWords(working)],
            ["in_repair", statusWords("in_repair")],
          ]}
          save={(chosen) => save({ in_repair: chosen === "in_repair" })}
        />
      ) : (
        <ReadRow label={copy.columns.status} value={<ToolStatus status={tool.status} />} />
      )}
      <ReadRow label={copy.columns.bought} value={props.bought} />
      <MoneyRow label={copy.columns.cost} mayChange={mayChange} paise={tool.cost} save={cost} />
    </div>
  );
}

type Asking = "move" | "lost" | "retire";

/** Where it can be moved: one in repair, anywhere but to a technician. */
const placesFor = (tool: Tool, tools: Tools) =>
  tools.places.filter((place) => place.id !== tool.place?.id && !(tool.status === "in_repair" && place.kind === "kit"));

/** One missing is found where it is; one lost or not received, at the warehouse. */
const isFindable = (tool: Tool, tools: Tools): boolean =>
  tool.status === "missing" ||
  (["lost", "not_received"].includes(tool.status) && tools.places.some((place) => place.kind === "warehouse"));

/** What can be done with the tool as it stands, each asking what it needs in the foot's own place. */
function Foot(props: { tool: Tool; tools: Tools; onSaved: (tools: Tools, said: string) => void }) {
  const { tool, tools } = props;
  const access = useAccess();
  const [asking, setAsking] = useState<Asking | null>(null);
  /** What was asked and put away, whose button takes the keyboard back. */
  const [putAway, setPutAway] = useState<Asking | null>(null);
  const found = useWrite<Tools>((next) => {
    props.onSaved(next, copy.found.done);
  });
  const done = (said: string) => (next: Tools) => {
    setAsking(null);
    props.onSaved(next, said);
  };
  const cancel = () => {
    setPutAway(asking);
    setAsking(null);
  };
  const places = placesFor(tool, tools);
  if (asking === "move") {
    return (
      <MoveForm
        tool={tool}
        places={places}
        onMoved={(next, kind) => {
          done(kind === "kit" ? copy.move.sent : copy.move.moved)(next);
        }}
        onCancel={cancel}
      />
    );
  }
  if (asking !== null) {
    const send = asking === "lost" ? toolsApi.loseTool : toolsApi.retireTool;
    return (
      <NoteForm
        key={asking}
        words={copy[asking]}
        icon={asking === "lost" ? ACTION_ICONS.packageX : ACTION_ICONS.archive}
        send={(note) => send(tool.id, note)}
        onSent={done(copy[asking].done)}
        onCancel={cancel}
      />
    );
  }
  const held = HELD.includes(tool.status);
  const opener = (what: Asking, icon: string) => (
    <Button
      icon={icon}
      variant="outline"
      size="small"
      autoFocus={putAway === what}
      onClick={() => {
        setAsking(what);
      }}
    >
      {copy[what].open}
    </Button>
  );
  return (
    <>
      {isFindable(tool, tools) && access.mayCall("POST /api/tools/{id}/found") && (
        <Button
          icon={ACTION_ICONS.packageCheck}
          variant="outline"
          size="small"
          busy={found.busy}
          onClick={() => void found.send(() => toolsApi.findTool(tool.id))}
        >
          {copy.found.open}
        </Button>
      )}
      {held &&
        places.length > 0 &&
        access.mayCall("POST /api/tools/{id}/move") &&
        opener("move", ACTION_ICONS.arrowRightLeft)}
      {held && access.mayCall("POST /api/tools/{id}/lost") && opener("lost", ACTION_ICONS.packageX)}
      {held && access.mayCall("POST /api/tools/{id}/retire") && opener("retire", ACTION_ICONS.archive)}
      {found.failure !== null && <Refusal said={errorText(copy.errors, found.failure)} />}
    </>
  );
}

/** The record once every tool is read: its rows, and its history read beneath them. */
function Record(props: { tool: Tool; tools: Tools; onSaved: (tools: Tools) => void }) {
  const { id } = props.tool;
  const [loaded, retry] = useLoad(useCallback(() => toolsApi.tool(id), [id]));
  const purchase = loaded.state === "loaded" ? loaded.value.purchase : null;
  const order = purchase === null ? null : purchasing.number(purchase.order);
  const bought = copy.bought(
    fullDate(props.tool.bought_on),
    purchase === null || order === null ? null : { supplier: purchase.supplier, order },
  );
  return (
    <>
      <Rows tool={props.tool} tools={props.tools} bought={bought} onSaved={props.onSaved} />
      {loaded.state === "loading" && <PanelLoading />}
      {loaded.state === "failed" && (
        <Failed
          message={copy.history.failed}
          retry={states.retry}
          onRetry={retry}
          reference={loaded.requestId}
          className={styles.unread}
        />
      )}
      {loaded.state === "loaded" && <ToolHistory record={loaded.value} order={order} />}
    </>
  );
}

/** Nothing is done with a tool retired, or on its way until it is received. */
const footShown = (tool: Tool): boolean => tool.status !== "retired" && tool.status !== "on_its_way";

export function ToolDrawer(props: {
  /** The tool as the list that opened it has it, until this drawer's own read is in. */
  readonly tool: Tool;
  readonly onSaved?: (tools: Tools) => void;
  readonly onClose: () => void;
}) {
  const [loaded, retry] = useLoad(toolsApi.tools);
  const [tools, setTools] = useLatest(loaded);
  const [said, setSaid] = useState<string | null>(null);
  const mayAct = useAccess().mayCall("POST /api/tools/{id}/move");
  const tool = tools?.tools.find((each) => each.id === props.tool.id) ?? props.tool;
  const saved = (next: Tools, what: string | null = null) => {
    setTools(next);
    setSaid(what);
    props.onSaved?.(next);
  };
  return (
    <FormDrawer
      title={tool.name}
      onClose={props.onClose}
      foot={
        tools !== null && mayAct && footShown(tool) ? <Foot tool={tool} tools={tools} onSaved={saved} /> : undefined
      }
    >
      {tools === null && loaded.state === "loading" && <PanelLoading />}
      {tools === null && loaded.state === "failed" && <PanelFailed onRetry={retry} requestId={loaded.requestId} />}
      {tools !== null && <Record key={`${tool.status} ${tool.moved_at}`} tool={tool} tools={tools} onSaved={saved} />}
      {said !== null && <Toast>{said}</Toast>}
    </FormDrawer>
  );
}
