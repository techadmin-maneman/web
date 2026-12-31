// What a technician was sent, on their Kit tab (docs/decisions/0378-tools-and-kits.md): what they asked for, sent or
// declined from its head; what they did not receive, found or lost; and the tools they have, each opening its record.

import { VERBS } from "@maneman/brand/action-icons";
import { DrawerButton } from "@maneman/ui/DrawerButton";
import { ListRow, ListRows, ViewRows } from "@maneman/ui/ListRow";
import { NoValue } from "@maneman/ui/NoValue";
import { Panel } from "@maneman/ui/Panel";
import { Note } from "@maneman/ui/Note";
import { columnWidth, FIGURE, RowActions, RowHead, RowOpener, Table } from "@maneman/ui/Table";
import { SortHeads, TableEnd } from "@maneman/ui/TableTools";
import { WholeWords } from "@maneman/ui/WholeWords";
import { useTableView, type Column } from "@maneman/ui/useTableView";
import { apiNow } from "@maneman/web-kit/clock";
import { clockOf, indiaDate, todayInIndia } from "@maneman/web-kit/dates";
import { inSkus } from "@maneman/web-kit/figures";
import { keptWhole } from "@maneman/web-kit/kept-whole";
import { rupees } from "@maneman/web-kit/money";
import { plainDay } from "@maneman/web-kit/plain-date";
import { useState, type RefObject } from "react";
import type { TechnicianSummary } from "../api.ts";
import { tasks } from "../content.ts";
import { kits } from "../content/kits.ts";
import { tools as toolWords } from "../content/tools.ts";
import { DeclineRequest, IssueKit, SendItems, type TechnicianItems } from "../kit-templates/index.ts";
import { useAccess } from "../lib/access.ts";
import { useIsPhone } from "../lib/media.ts";
import { statusWords, ToolDrawer, ToolStatus, type Tool } from "../tools/index.ts";
import styles from "./technician-kit.module.css";

const copy = kits.tab;
const columns = copy.columns;

type Request = NonNullable<TechnicianItems["request"]>;

export interface Props {
  readonly technician: TechnicianSummary;
  /** Their kit after a write, and what it did in words. */
  readonly onKit: (kit: TechnicianItems, said: string) => void;
}

/** A panel whose last row a write took: the keyboard goes on from it, by the row's ID. */
export interface Emptied {
  readonly onEmptied: (id: string) => void;
}

function SendButton(
  props: Props & {
    readonly label: string;
    readonly icon: string;
    /** Small in a panel's head. */
    readonly size?: "small";
  },
) {
  const { technician } = props;
  return (
    <DrawerButton size={props.size} icon={props.icon} label={props.label} title={kits.send.title(technician.name)}>
      {(close) => (
        <SendItems
          technicianId={technician.id}
          onSent={(kit) => {
            props.onKit(kit, kits.send.sent);
            close();
          }}
          onCancel={close}
        />
      )}
    </DrawerButton>
  );
}

/** Issues their kit, where they have none yet; else sends them items. */
export function SendAction(
  props: Props & { readonly kit: TechnicianItems; readonly onIssued: (said: string) => void },
) {
  const { technician } = props;
  if (props.kit.has_kit) {
    return <SendButton icon={VERBS.send} label={kits.send.open} technician={technician} onKit={props.onKit} />;
  }
  return (
    <DrawerButton icon={VERBS.issue} label={kits.issue.title} title={kits.issue.to(technician.name)}>
      {(close) => (
        <IssueKit
          technician={technician}
          onIssued={(said) => {
            props.onIssued(said);
            close();
          }}
          onCancel={close}
        />
      )}
    </DrawerButton>
  );
}

/** When they asked: "Today, 10:40 am". */
function whenAsked(at: string): string {
  const day = indiaDate(at);
  return copy.when(day === todayInIndia(apiNow()) ? copy.today : plainDay(day), clockOf(at));
}

const whyAsked = ({ reason, note }: Request): string | null =>
  tasks.itemsAsked.why(reason === null ? null : tasks.itemsAsked.reasons[reason], note);

function RequestedTable({ request }: { readonly request: Request }) {
  const phone = useIsPhone();
  const why = whyAsked(request);
  const when = whenAsked(request.requested_at);
  if (phone) {
    return (
      <>
        <ListRows label={copy.requested} inPanel>
          {request.items.map((item) => (
            <ListRow
              key={item.code}
              title={keptWhole(item.name)}
              meta={copy.left(inSkus(item.held, item))}
              end={inSkus(item.quantity, item)}
              endTone="plain"
            />
          ))}
        </ListRows>
        <Note>{copy.whyWhen(why, when)}</Note>
      </>
    );
  }
  const short = columnWidth("short");
  return (
    <Table className={styles.sent}>
      <thead>
        <tr>
          <th scope="col">{columns.item}</th>
          <th scope="col" className={short}>
            {columns.quantity}
          </th>
          <th scope="col" className={short}>
            {columns.left}
          </th>
          <th scope="col">{columns.why}</th>
          <th scope="col" className={columnWidth("amount")}>
            {columns.requested}
          </th>
        </tr>
      </thead>
      <tbody>
        {request.items.map((item) => (
          <tr key={item.code}>
            <RowHead>
              <WholeWords text={keptWhole(item.name)} />
            </RowHead>
            <td className={FIGURE}>{inSkus(item.quantity, item)}</td>
            <td className={FIGURE}>{inSkus(item.held, item)}</td>
            <td>{why ?? <NoValue />}</td>
            <td>{when}</td>
          </tr>
        ))}
      </tbody>
    </Table>
  );
}

/** What they asked for, until it is sent or declined. */
export function Requested({ technician, request, onKit, onEmptied }: Props & Emptied & { readonly request: Request }) {
  const access = useAccess();
  const answered = (kit: TechnicianItems, said: string) => {
    onKit(kit, said);
    if (kit.request === null) onEmptied(request.id);
  };
  const actions = (
    <RowActions>
      {access.mayCall("POST /api/technicians/{id}/kit/deliveries") && (
        <SendButton size="small" icon={VERBS.send} label={copy.send} technician={technician} onKit={answered} />
      )}
      {access.mayCall("POST /api/technicians/{id}/kit/requests/{request}/decline") && (
        <DrawerButton size="small" icon={VERBS.decline} label={kits.decline.open} title={kits.decline.title}>
          {(close) => (
            <DeclineRequest
              technicianId={technician.id}
              requestId={request.id}
              onDeclined={(kit) => {
                answered(kit, kits.decline.declined);
                close();
              }}
              onCancel={close}
            />
          )}
        </DrawerButton>
      )}
    </RowActions>
  );
  return (
    <Panel titleId="kit-requested" title={copy.requested} count={request.items.length} actions={actions}>
      <RequestedTable request={request} />
    </Panel>
  );
}

/** A tool on its way has not been received yet. */
const receivedOn = (tool: Tool): string | null =>
  tool.status === "on_its_way" ? null : plainDay(indiaDate(tool.moved_at));

const TOOL_COLUMNS: readonly Column<Tool>[] = [
  { label: copy.toolColumns.tool, sort: (tool) => tool.name },
  { label: copy.toolColumns.label, sort: (tool) => tool.label, width: "short" },
  { label: copy.toolColumns.status, sort: (tool) => statusWords(tool.status), width: "state" },
  { label: copy.toolColumns.received, sort: (tool) => tool.moved_at, width: "short" },
];

const COST: Column<Tool> = {
  label: copy.toolColumns.cost,
  sort: (tool) => tool.cost ?? 0,
  figure: true,
  width: "count",
};

/** The tools they have, and those on their way to them. */
export function TheirTools(props: {
  readonly title: string;
  readonly tools: readonly Tool[];
  readonly heading?: RefObject<HTMLHeadingElement | null>;
}) {
  const { title, tools } = props;
  const [opened, setOpened] = useState<Tool | null>(null);
  const phone = useIsPhone();
  // What each cost, for those who see it.
  const costs = tools.every((tool) => tool.cost !== null);
  const view = useTableView(tools, costs ? [...TOOL_COLUMNS, COST] : TOOL_COLUMNS);
  const open = (tool: Tool) => ({
    label: toolWords.open(tool.name, tool.label),
    onClick: () => {
      setOpened(tool);
    },
  });
  return (
    <Panel titleId="kit-tools" title={title} count={tools.length} headingRef={props.heading}>
      {phone ? (
        <ViewRows
          rows={view.shown}
          label={title}
          row={(tool) => ({
            key: tool.id,
            title: keptWhole(tool.name),
            meta: tool.label,
            end: <ToolStatus status={tool.status} />,
            ...open(tool),
          })}
        />
      ) : (
        <Table className={styles.sent}>
          <thead>
            <tr>
              <SortHeads view={view} />
            </tr>
          </thead>
          <tbody>
            {view.shown.map((tool) => (
              <tr key={tool.id}>
                <RowHead>
                  <RowOpener aria-label={open(tool).label} onOpen={open(tool).onClick}>
                    <WholeWords text={keptWhole(tool.name)} />
                  </RowOpener>
                </RowHead>
                <td>{tool.label}</td>
                <td>
                  <ToolStatus status={tool.status} />
                </td>
                <td>{receivedOn(tool) ?? <NoValue />}</td>
                {costs && <td className={FIGURE}>{(tool.cost ?? 0) === 0 ? <NoValue /> : rupees(tool.cost ?? 0)}</td>}
              </tr>
            ))}
          </tbody>
        </Table>
      )}
      <TableEnd view={view} />
      {opened !== null && (
        <ToolDrawer
          tool={opened}
          onClose={() => {
            setOpened(null);
          }}
        />
      )}
    </Panel>
  );
}
