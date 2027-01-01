// A tool's record (docs/decisions/0378-tools-and-kits.md): its label, who has it, where it stands and what it cost, then
// its history; at its foot, what can be done with it as it stands.

import { VERBS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { Drawer } from "@maneman/ui/Drawer";
import { Field, Select } from "@maneman/ui/Field";
import { Fact } from "@maneman/ui/DescriptionList";
import { ValueRow } from "@maneman/ui/ValueRow";
import { RefusedPress } from "@maneman/ui/Refusal";
import { Failed, PanelFailed, PanelLoading } from "@maneman/ui/States";
import { Toast } from "@maneman/ui/Toast";
import form from "@maneman/ui/forms.module.css";
import { useLoad, valueOfLoad } from "@maneman/ui/useLoad";
import { states } from "@maneman/ui/words";
import { fullDate } from "@maneman/web-kit/dates";
import { paiseFromRupees, rupees } from "@maneman/web-kit/money";
import { boxError, errorText, type Failure } from "@maneman/web-kit/refusal";
import { useCallback, useRef, useState, type RefObject } from "react";
import { flushSync } from "react-dom";
import { purchasing } from "../content/purchasing.ts";
import { tools as copy } from "../content/tools.ts";
import { useAccess } from "../lib/access.ts";
import { useUnsure, whyRefused } from "../lib/ask.ts";
import { AskWhy } from "../lib/AskWhy.tsx";
import { useSaid } from "../lib/said.ts";
import { useWrite } from "../lib/write.ts";
import { StatusRow } from "./StatusRow.tsx";
import { ToolHistory } from "./ToolHistory.tsx";
import { ToolStatus } from "./ToolStatus.tsx";
import { toolsApi, type Tool, type Tools } from "./tools-api.ts";
import styles from "./tools.module.css";

type Status = Tool["status"];

/** Where a tool is ours to move, lose or retire. One not received is settled on its technician's Kit tab. */
const HELD: readonly Status[] = ["spare", "in_use", "in_repair", "missing"];

const RUPEES = /^\d{1,7}(?:\.\d{1,2})?$/;

/** A tool's values: its cost changes in place, for those who see it, and whether it is in repair, where we hold it. */
function Rows(props: {
  tool: Tool;
  tools: Tools;
  bought: string;
  box: RefObject<HTMLDivElement | null>;
  onSaved: (tools: Tools) => void;
}) {
  const { tool, onSaved } = props;
  const mayChange = useAccess().mayCall("PATCH /api/tools/{id}");
  const save = async (change: { cost?: number; in_repair?: boolean; note?: string }) => {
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
  return (
    <div ref={props.box} className={form.record} tabIndex={-1} role="group" aria-label={tool.name}>
      <Fact term={copy.columns.label} details={tool.label} />
      <Fact term={copy.columns.where} details={tool.place?.name ?? ""} />
      {["spare", "in_use", "in_repair"].includes(tool.status) ? (
        <StatusRow tool={tool} mayChange={mayChange} save={save} />
      ) : (
        <Fact term={copy.columns.status} details={<ToolStatus status={tool.status} />} />
      )}
      <Fact term={copy.columns.bought} details={props.bought} />
      {tool.cost !== null && (
        <ValueRow kind="money" label={copy.columns.cost} mayChange={mayChange} paise={tool.cost} save={cost} />
      )}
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

type Place = Tools["places"][number];

/** Where it goes, asked in a step of its record. */
function MoveStep(props: {
  readonly tool: Tool;
  readonly places: readonly Place[];
  readonly onMoved: (tools: Tools, said: string) => void;
  readonly onBack: () => void;
}) {
  const { tool, places } = props;
  const [to, setTo] = useState(places[0]?.id ?? "");
  const [failure, setFailure] = useState<Failure | null>(null);
  const { heard } = useUnsure(true);
  // One sending however often it is tried.
  const [deliveryId] = useState(() => crypto.randomUUID());
  const move = async () => {
    setFailure(null);
    const answer = await heard(toolsApi.moveTool(tool.id, { to, delivery_id: deliveryId }));
    if (answer.ok) {
      const kind = places.find((place) => place.id === to)?.kind;
      props.onMoved(answer.body, kind === "kit" ? copy.move.sent : copy.move.moved);
      return null;
    }
    if (boxError(copy.errors, answer, "to") === null) return errorText(copy.errors, answer);
    setFailure(answer);
    return null;
  };
  return (
    <ConfirmSheet
      act="tool.move"
      step
      yes={copy.move.confirm}
      title={copy.move.asked(tool.name)}
      onYes={move}
      onNo={props.onBack}
    >
      <Field label={copy.move.to} error={boxError(copy.errors, failure, "to")}>
        {(control) => (
          <Select
            {...control}
            width="choice"
            value={to}
            onChange={(event) => {
              setTo(event.target.value);
            }}
          >
            {places.map((place) => (
              <option key={place.id} value={place.id}>
                {place.name}
              </option>
            ))}
          </Select>
        )}
      </Field>
    </ConfirmSheet>
  );
}

/** What happened to one lost, or why one is retired, asked in a step of its record. */
function WriteOffStep(props: {
  readonly tool: Tool;
  readonly how: "lost" | "retire";
  readonly onDone: (tools: Tools, said: string) => void;
  readonly onBack: () => void;
}) {
  const { tool, how } = props;
  const words = copy[how];
  const { heard } = useUnsure(true);
  const send = how === "lost" ? toolsApi.loseTool : toolsApi.retireTool;
  return (
    <AskWhy
      act="tool.write-off"
      step
      yes={words.confirm}
      title={words.asked(tool.name)}
      label={words.note}
      tone="danger"
      onYes={(note) =>
        whyRefused(copy.errors, heard(send(tool.id, note)), ({ body }) => {
          props.onDone(body, words.done);
        })
      }
      onNo={props.onBack}
    />
  );
}

/** What can be done with the tool as it stands, each but Mark found asking first in a step of its record. */
function Foot(props: { tool: Tool; tools: Tools; onSaved: (tools: Tools, said: string) => void }) {
  const { tool, tools } = props;
  const access = useAccess();
  const [asking, setAsking] = useState<Asking | null>(null);
  const found = useWrite<Tools>((next) => {
    props.onSaved(next, copy.found.done);
  });
  const find = () => void found.send(() => toolsApi.findTool(tool.id));
  const step = {
    tool,
    onBack: () => {
      setAsking(null);
    },
  };
  const done = (next: Tools, said: string) => {
    setAsking(null);
    props.onSaved(next, said);
  };
  const places = placesFor(tool, tools);
  const held = HELD.includes(tool.status);
  const opener = (what: Asking, icon: string) => (
    <Button
      icon={icon}
      variant="secondary"
      size="small"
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
        <Button icon={VERBS.restore} variant="secondary" size="small" busy={found.busy} onClick={find}>
          {copy.found.open}
        </Button>
      )}
      {held && places.length > 0 && access.mayCall("POST /api/tools/{id}/move") && opener("move", VERBS.transfer)}
      {held && access.mayCall("POST /api/tools/{id}/lost") && opener("lost", VERBS.writeOff)}
      {held && access.mayCall("POST /api/tools/{id}/retire") && opener("retire", VERBS.retire)}
      {found.failure !== null && (
        <RefusedPress row={tool.name} said={errorText(copy.errors, found.failure)} again={find} />
      )}
      {asking === "move" && <MoveStep {...step} places={places} onMoved={done} />}
      {asking !== null && asking !== "move" && <WriteOffStep {...step} how={asking} onDone={done} />}
    </>
  );
}

/** The record once every tool is read: its rows, in their box, and its history read beneath them. */
function Record(props: {
  tool: Tool;
  tools: Tools;
  box: RefObject<HTMLDivElement | null>;
  onSaved: (tools: Tools) => void;
}) {
  const { id, status, moved_at: movedAt } = props.tool;
  // Read again as the tool changes.
  const [loaded, retry] = useLoad(
    useCallback(() => toolsApi.tool(id), [id]),
    `tool ${id} ${status} ${movedAt}`,
  );
  const purchase = loaded.state === "loaded" ? loaded.value.purchase : null;
  const order = purchase === null ? null : purchasing.number(purchase.order);
  const bought = copy.bought(
    fullDate(props.tool.bought_on),
    purchase === null || order === null ? null : { supplier: purchase.supplier, order },
  );
  return (
    <>
      <Rows tool={props.tool} tools={props.tools} bought={bought} box={props.box} onSaved={props.onSaved} />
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
  const [loaded, retry, setTools] = useLoad(toolsApi.tools);
  const tools = valueOfLoad(loaded);
  const [said, say] = useSaid();
  const record = useRef<HTMLDivElement>(null);
  const mayAct = useAccess().mayCall("POST /api/tools/{id}/move");
  const tool = tools?.tools.find((each) => each.id === props.tool.id) ?? props.tool;
  const saved = (next: Tools, what: string | null = null) => {
    setTools(next);
    say(what);
    props.onSaved?.(next);
  };
  // What was pressed in the foot goes as the tool changes, so the keyboard goes to the record once it is drawn anew.
  const acted = (next: Tools, what: string) => {
    flushSync(() => {
      saved(next, what);
    });
    record.current?.focus();
  };
  return (
    <Drawer
      title={tool.name}
      onClose={props.onClose}
      foot={
        tools !== null && mayAct && footShown(tool) ? <Foot tool={tool} tools={tools} onSaved={acted} /> : undefined
      }
    >
      {tools === null && loaded.state === "loading" && <PanelLoading />}
      {tools === null && loaded.state === "failed" && <PanelFailed onRetry={retry} requestId={loaded.requestId} />}
      {tools !== null && <Record tool={tool} tools={tools} box={record} onSaved={saved} />}
      {said !== null && <Toast key={said.nth}>{said.words}</Toast>}
    </Drawer>
  );
}
