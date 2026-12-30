// A technician's request for items, decided from its task's drawer (../tasks/TaskDetail.tsx): what they asked for, with
// what their kit has left and the warehouse holds, sent or declined in its place.

import { VERBS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import form from "@maneman/ui/forms.module.css";
import { ListRow, ListRows } from "@maneman/ui/ListRow";
import { FIGURE, RowHead, Table } from "@maneman/ui/Table";
import { WholeWords } from "@maneman/ui/WholeWords";
import { say } from "@maneman/ui/say";
import { SAID } from "@maneman/ui/words";
import { inSkus } from "@maneman/web-kit/figures";
import { dotted, keptWhole } from "@maneman/web-kit/kept-whole";
import { useState } from "react";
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

export function RequestDecision(props: {
  readonly requestId: string;
  readonly request: Facts;
  readonly onDecided: () => void;
}) {
  const { request } = props;
  const access = useAccess();
  const [deciding, setDeciding] = useState<Deciding | null>(null);
  /** What was opened and put away, whose button takes the keyboard back. */
  const [putAway, setPutAway] = useState<Deciding | null>(null);
  const cancel = () => {
    setPutAway(deciding);
    setDeciding(null);
  };
  // Sending nothing they asked for leaves their request open.
  const decided = (kit: TechnicianItems) => {
    if (kit.request?.id === props.requestId) {
      cancel();
      return;
    }
    props.onDecided();
    say({ words: SAID.saved });
  };
  if (deciding === "send") {
    return <SendItems technicianId={request.technician_id} autoFocus onSent={decided} onCancel={cancel} />;
  }
  if (deciding === "decline") {
    return (
      <DeclineRequest
        technicianId={request.technician_id}
        requestId={props.requestId}
        onDeclined={decided}
        onCancel={cancel}
      />
    );
  }
  return (
    <>
      <Asked items={request.items} />
      <div className={form.actions} data-panel-foot="">
        {access.mayCall("POST /api/technicians/{id}/kit/requests/{request}/decline") && (
          <Button
            icon={VERBS.decline}
            variant="secondary"
            autoFocus={putAway === "decline"}
            onClick={() => {
              setDeciding("decline");
            }}
          >
            {kits.decline.open}
          </Button>
        )}
        {access.mayCall("POST /api/technicians/{id}/kit/deliveries") && (
          <Button
            variant="primary"
            autoFocus={putAway === "send"}
            onClick={() => {
              setDeciding("send");
            }}
          >
            {copy.send}
          </Button>
        )}
      </div>
    </>
  );
}
