// Stock · On hand's page: the stock's value, the switch between items and places, and the table (./OnHand.tsx), whose
// buttons open the drawer on what the server says a low or out place asks for.

import { PanelFailed } from "@maneman/ui/States";
import { dataChanged, useLoad } from "@maneman/ui/useLoad";
import { useRef, useState } from "react";
import { stockToSend as copy } from "../content/stock-to-send.ts";
import { useAccess } from "../lib/access.ts";
import { goOnFrom } from "../lib/go-on-from.ts";
import { withoutTools } from "./holdings.ts";
import { keptIn, type Kept, type StockView } from "./kept-stock.ts";
import { OnHand, OnHandSwitch } from "./OnHand.tsx";
import { Sending, useSending, type PageProps } from "./Sending.tsx";
import { stockApi } from "./stock-api.ts";
import { StockValue } from "./StockValue.tsx";
import { mayAct, refillActs, type Listing } from "./to-send-parts.tsx";
import { useCosts } from "./useCosts.ts";

/** What each place's button does, and whether the read behind the buttons failed. */
function useRefills(props: PageProps, onGone: () => void) {
  const { mayCall } = useAccess();
  const read = useLoad(stockApi.toSend);
  const [loaded, retry] = read;
  const sending = useSending(props, read, onGone);
  const list: Listing = {
    stock: props.stock,
    mayCall,
    onSend: sending.setSending,
    // Nothing on its way is offered here.
    onReceive: () => undefined,
    onSendBack: () => undefined,
  };
  const actsOf = ({ item, place, state }: Kept) => {
    // Below zero, a movement went unrecorded: a count puts that right.
    if (loaded.state !== "loaded" || state === null || state.need === "below") return [];
    const { refills, read_at: readAt } = loaded.value;
    const refill = refills.find((each) => each.consumable_code === item.code && each.place_id === place.id);
    return refillActs(list, refill?.moves.filter(({ id }) => !sending.isGone(id, readAt)) ?? []);
  };
  return { sending, loaded, retry, actsOf: mayAct(list) ? actsOf : null };
}

export function OnHandView(props: PageProps) {
  const stock = withoutTools(props.stock);
  const [by, setBy] = useState<StockView>("item");
  const costs = useCosts();
  const kept = keptIn(stock);
  const heading = useRef<HTMLHeadingElement>(null);
  // The row's button goes with what it asked for: the keyboard goes on to the title.
  const { sending, loaded, retry, actsOf } = useRefills(props, () => {
    goOnFrom(() => heading.current);
  });
  return (
    <>
      {costs !== null && <StockValue kept={kept} costs={costs} />}
      {kept.length > 0 && <OnHandSwitch kept={kept} view={by} onView={setBy} />}
      <OnHand
        {...{ stock, kept, by, costs, actsOf }}
        headingRef={heading}
        notice={
          loaded.state === "failed" &&
          actsOf !== null && (
            <PanelFailed
              message={copy.failed}
              onRetry={() => {
                retry();
                dataChanged();
              }}
              requestId={loaded.requestId}
            />
          )
        }
      />
      <Sending stock={props.stock} on={sending} />
    </>
  );
}
