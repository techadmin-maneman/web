// A technician's request for items, decided from its task's drawer (../tasks/TaskDetail.tsx): what they asked for, with
// what their kit has left and the warehouse holds, sent or declined in its place.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { FormActions } from "@maneman/ui/FormActions";
import { ListRow, ListRows } from "@maneman/ui/ListRow";
import { RowHead } from "@maneman/ui/RowHead";
import { Table } from "@maneman/ui/Table";
import { WholeWords } from "@maneman/ui/WholeWords";
import { inSkus } from "@maneman/web-kit/figures";
import { keptWhole } from "@maneman/web-kit/kept-whole";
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

function Asked({ items }: { readonly items: Facts["items"] }) {
  const phone = useIsPhone();
  if (phone) {
    return (
      <ListRows label={copy.requested}>
        {items.map((item) => (
          <ListRow
            key={item.code}
            title={keptWhole(item.name)}
            meta={copy.leftAndWarehouse(inSkus(item.held, item), inSkus(item.in_warehouse, item))}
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
          <th scope="col">{copy.columns.warehouse}</th>
        </tr>
      </thead>
      <tbody>
        {items.map((item) => (
          <tr key={item.code}>
            <RowHead>
              <WholeWords text={keptWhole(item.name)} />
            </RowHead>
            <td>{inSkus(item.quantity, item)}</td>
            <td>{inSkus(item.held, item)}</td>
            <td>{inSkus(item.in_warehouse, item)}</td>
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
    if (kit.request?.id === props.requestId) cancel();
    else props.onDecided();
  };
  if (deciding === "send") {
    return <SendItems technicianId={request.technician_id} onSent={decided} onCancel={cancel} />;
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
      <FormActions>
        {access.mayCall("POST /api/technicians/{id}/kit/deliveries") && (
          <Button
            icon={ACTION_ICONS.send}
            variant="primary"
            size="small"
            autoFocus={putAway === "send"}
            onClick={() => {
              setDeciding("send");
            }}
          >
            {copy.send}
          </Button>
        )}
        {access.mayCall("POST /api/technicians/{id}/kit/requests/{request}/decline") && (
          <Button
            icon={ACTION_ICONS.circleX}
            variant="outline"
            size="small"
            autoFocus={putAway === "decline"}
            onClick={() => {
              setDeciding("decline");
            }}
          >
            {kits.decline.open}
          </Button>
        )}
      </FormActions>
    </>
  );
}
