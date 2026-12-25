// The drawer that sends and orders (./SendDrawer.tsx), opened from a row of "To send" or of On hand: what it is open on,
// and the list and the stock as it leaves them.

import { lazyScreen } from "@maneman/ui/lazyScreen";
import type { useLoad } from "@maneman/ui/useLoad";
import { Suspense, useState } from "react";
import type { Stock, StockToSend } from "../api.ts";
import { stockToSend as copy } from "../content/stock-to-send.ts";
import type { Ran } from "./send-run.ts";
import type { Move } from "./to-send.ts";

/** Read once it is opened. */
const SendDrawer = lazyScreen(() => import("./SendDrawer.tsx").then((module) => module.SendDrawer));

export interface PageProps {
  readonly stock: Stock;
  readonly onChanged: (stock: Stock) => void;
  readonly onSaid: (words: string) => void;
}

/** `onGone`: once nothing is left in it, as the row it opened from may have gone. */
export function useSending(
  { onChanged, onSaid }: PageProps,
  [loaded, , setList]: ReturnType<typeof useLoad<StockToSend>>,
  onGone: () => void,
) {
  const [sending, setSending] = useState<readonly Move[] | null>(null);
  /** Those sent where the list did not come after them: each goes from the one still shown, read at `from`. */
  const [gone, setGone] = useState<{ readonly from: string; readonly ids: readonly string[] } | null>(null);
  const onRan = ({ gone: went, drafted, left, list, stock }: Ran) => {
    if (list !== null) setList(list);
    else if (loaded.state === "loaded") {
      const from = loaded.value.read_at;
      setGone((was) => ({ from, ids: [...(was?.from === from ? was.ids : []), ...went.map(({ key }) => key)] }));
    }
    if (stock !== null) onChanged(stock);
    const transfer = went.filter(({ move }) => move.kind === "transfer").length;
    if (went.length > 0) onSaid(copy.drawer.done({ transfer, order: drafted }));
    if (left.length > 0) return;
    setSending(null);
    onGone();
  };
  const isGone = (id: string, readAt: string) => gone?.from === readAt && gone.ids.includes(id);
  const readAt = loaded.state === "loaded" ? loaded.value.read_at : null;
  return { sending, readAt, setSending, onRan, isGone };
}

export function Sending({ stock, on }: { readonly stock: Stock; readonly on: ReturnType<typeof useSending> }) {
  if (on.sending === null || on.readAt === null) return null;
  return (
    <Suspense fallback={null}>
      <SendDrawer
        stock={stock}
        moves={on.sending}
        listedAt={on.readAt}
        onRan={on.onRan}
        onClose={() => {
          on.setSending(null);
        }}
      />
    </Suspense>
  );
}
