// A technician's request for items, decided from its task's drawer (../tasks/TaskDetail.tsx): what they asked for, with
// what their kit has left and the warehouse holds, each sent or declined in a step of the drawer.

import { DrawerStep } from "@maneman/ui/DrawerStep";
import { ListRow, ListRows } from "@maneman/ui/ListRow";
import { FIGURE, RowHead, Table } from "@maneman/ui/Table";
import { WholeWords } from "@maneman/ui/WholeWords";
import { say } from "@maneman/ui/say";
import { SAID } from "@maneman/ui/words";
import { inSkus } from "@maneman/web-kit/figures";
import { dotted, keptWhole } from "@maneman/web-kit/kept-whole";
import { useState, type ReactNode } from "react";
import type { Task } from "../api.ts";
import { kits } from "../content/kits.ts";
import { useAccess } from "../lib/access.ts";
import { useIsPhone } from "../lib/media.ts";
import { DeclineRequest } from "./DeclineRequest.tsx";
import type { TechnicianItems } from "./kits-api.ts";
import { SendItems } from "./SendItems.tsx";

const copy = kits.tab;

type Facts = Extract<Task["facts"], { group: "kit_request" }>;

type Item = Facts["items"][number];

/** What the warehouse holds of an item; null for those who do not see it. */
const inWarehouse = (item: Item): string | null =>
  item.in_warehouse === null ? null : inSkus(item.in_warehouse, item);

/** On a phone, beneath an item: what is left of it, and what the warehouse holds. */
function metaOf(item: Item): string {
  const left = copy.left(inSkus(item.held, item));
  const there = inWarehouse(item);
  return dotted(left, there === null ? null : copy.inWarehouse(there));
}

function Asked({ items }: { readonly items: readonly Item[] }) {
  const phone = useIsPhone();
  const warehouse = items.every((item) => item.in_warehouse !== null);
  if (phone) {
    return (
      <ListRows label={copy.requested}>
        {items.map((item) => (
          <ListRow
            key={item.code}
            title={keptWhole(item.name)}
            meta={metaOf(item)}
            end={inSkus(item.quantity, item)}
            endTone="plain"
          />
        ))}
      </ListRows>
    );
  }
  return (
    <Table>
      <thead>
        <tr>
          <th scope="col">{copy.columns.item}</th>
          <th scope="col">{copy.columns.quantity}</th>
          <th scope="col">{copy.columns.left}</th>
          {warehouse && <th scope="col">{copy.columns.warehouse}</th>}
        </tr>
      </thead>
      <tbody>
        {items.map((item) => (
          <tr key={item.code}>
            <RowHead>
              <WholeWords text={keptWhole(item.name)} />
            </RowHead>
            <td className={FIGURE}>{inSkus(item.quantity, item)}</td>
            <td className={FIGURE}>{inSkus(item.held, item)}</td>
            {warehouse && <td>{inWarehouse(item)}</td>}
          </tr>
        ))}
      </tbody>
    </Table>
  );
}

type Deciding = "send" | "decline";

/** What the drawer's bar has of it, each only for one who may. */
export interface RequestActs {
  readonly send?: () => void;
  readonly decline?: () => void;
}

export function RequestDecision(props: {
  readonly requestId: string;
  readonly request: Facts;
  /** Whose it is, as the step that sends to them is headed. */
  readonly subject: string;
  /** The drawer's bar, with what opens each step. */
  readonly bar: (acts: RequestActs) => ReactNode;
  readonly onDecided: () => void;
}) {
  const { request } = props;
  const access = useAccess();
  const [deciding, setDeciding] = useState<Deciding | null>(null);
  const cancel = () => {
    setDeciding(null);
  };
  // Sending nothing they asked for leaves their request open.
  const decided = (kit: TechnicianItems) => {
    cancel();
    if (kit.request?.id === props.requestId) return;
    props.onDecided();
    say({ words: SAID.saved });
  };
  const opens = (step: Deciding) => () => {
    setDeciding(step);
  };
  return (
    <>
      <Asked items={request.items} />
      {props.bar({
        ...(access.mayCall("POST /api/technicians/{id}/kit/deliveries") && { send: opens("send") }),
        ...(access.mayCall("POST /api/technicians/{id}/kit/requests/{request}/decline") && {
          decline: opens("decline"),
        }),
      })}
      {deciding === "send" && (
        <DrawerStep title={kits.send.title(props.subject)} onBack={cancel}>
          <SendItems technicianId={request.technician_id} autoFocus onSent={decided} onCancel={cancel} />
        </DrawerStep>
      )}
      {deciding === "decline" && (
        <DrawerStep title={kits.decline.title} onBack={cancel}>
          <DeclineRequest
            technicianId={request.technician_id}
            requestId={props.requestId}
            onDeclined={decided}
            onCancel={cancel}
          />
        </DrawerStep>
      )}
    </>
  );
}
