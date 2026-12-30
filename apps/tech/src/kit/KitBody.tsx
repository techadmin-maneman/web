// Kit (docs/decisions/0164-the-kit-screen.md; docs/prompts/tech-redesign.md, "Kit"), in the new look: the next seven
// days' consumables against what the kit holds; what was asked of ops, and what is on its way, received once in hand;
// what goes back to ops, the pieces that came off clients and any expired stock; what it holds, each lot's expiry beside
// it, low and out in colour; and its tools, a card each. Never a cost. Its writes need a network: without one each button
// is greyed under its own name. The screen it stands in is ./KitScreens.tsx.

import { inSkus, skusFor, skusOf } from "@maneman/web-kit/figures";
import { fullDate, indiaDate, listDate } from "@maneman/web-kit/dates";
import { Button } from "@maneman/ui/Button";
import { Card } from "@maneman/ui/Card";
import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { type EndTone, ListRow, ListRows } from "@maneman/ui/ListRow";
import { say } from "@maneman/ui/say";
import { SectionHead } from "@maneman/ui/SectionHead";
import { plainDate } from "@maneman/web-kit/plain-date";
import { useState } from "react";
import { api, type Kit } from "../api.ts";
import { kit as copy } from "../content.ts";
import { useSession } from "../session.ts";
import { Arriving } from "./Arriving.tsx";
import { DeliverySection } from "./Deliveries.tsx";
import { Forecast } from "./Forecast.tsx";
import { Lines } from "./Lines.tsx";
import { inQuestion, type Problem } from "./NotDone.tsx";
import { Requested } from "./Requested.tsx";
import { Tools } from "./Tools.tsx";
import { ItemName } from "./ItemName.tsx";
import { typeLook } from "@maneman/ui/type";
import styles from "./kit.module.css";
import { sayKnown, sayNow, theirs } from "../lang/index.ts";

type Held = Kit["held"][number];

/**
 * A lot not yet expired, as the prototype writes it: its code and expiry, or to use it first. Where the item is in more
 * than one lot, each says how much it holds.
 */
function lotLine(lot: Held["lots"][number], item: Held, today: string, several: boolean): string {
  // This year's by its day, "24 Nov"; one further off with its year, "31 May 2027".
  const on = listDate(lot.expires_on ?? today, Number(today.slice(0, 4)));
  if (lot.use_first) return copy.held.useFirst(lot.lot_code, on);
  const code = several ? `${lot.lot_code} · ${sayNow(inSkus(lot.quantity, item))}` : lot.lot_code;
  return copy.held.expires(code, on);
}

/** The lines beneath an item the kit holds: out or low, its labelled pieces, and each lot not yet expired. */
function heldLines(item: Held, today: string, coming: boolean): string[] {
  const lots = item.lots.filter((lot) => !lot.recalled && lot.expires_on !== null && lot.expires_on >= today);
  const short = item.usable < 0 ? skusOf(skusFor(-item.usable, item), item) : null;
  const out = item.usable <= 0;
  return [
    ...(out ? [outLine(item, short, coming)] : []),
    ...(!out && item.low ? [lowLine(item, coming)] : []),
    ...(item.hair_system ? [copy.held.pieces(item.units.length)] : []),
    ...lots.map((lot) => lotLine(lot, item, today, lots.length > 1)),
  ];
}

/**
 * Why an item is low: ops told, or more on its way; or low only for stock to hand back, which tells ops once back;
 * otherwise only that it is low.
 */
function lowLine(item: Held, coming: boolean): string {
  if (coming) return copy.held.low(true);
  if (item.ops_told) return copy.held.low(false);
  return toldOnceBack(item) ? copy.held.lowUntilBack : copy.held.lowAlone;
}

/** The same for an item out, and how far short where more was used than it held. */
function outLine(item: Held, short: string | null, coming: boolean): string {
  if (coming || item.ops_told) return copy.held.out(short, coming);
  return toldOnceBack(item) ? copy.held.outUntilBack(short) : copy.held.outAlone(short);
}

/**
 * Whether ops' count tells them once its expired or recalled stock is handed back. Never for a hair system, which that
 * count does not watch: its expired pieces wait under Return to ops, with their own Hand back.
 */
const toldOnceBack = (item: Held): boolean => !item.hair_system && item.quantity > item.usable;

/** How an item's figure is drawn, what it holds fit to use: out in red, low in the metal's words. */
function amountTone(item: Held): EndTone {
  if (item.usable <= 0) return "error";
  return item.low ? "attention" : "plain";
}

/** What the kit holds, low and out in colour. */
function InKit({ kit }: { readonly kit: Kit }) {
  const coming = new Set([...kit.coming, ...kit.deliveries.flatMap((each) => each.lines)].map((each) => each.code));
  return (
    <Card as="section" labelledBy="kit-held">
      <SectionHead stands="plain" id="kit-held" title={copy.held.title} />
      {kit.held.length === 0 ? (
        <p className={typeLook("secondary", styles.note)}>{copy.held.none}</p>
      ) : (
        <ListRows>
          {kit.held.map((item) => (
            <ListRow
              key={item.code}
              wrap
              title={<ItemName name={item.name} />}
              meta={<Lines of={heldLines(item, kit.today, coming.has(item.code))} />}
              end={sayNow(inSkus(Math.max(item.usable, 0), item))}
              endTone={amountTone(item)}
              endFigure
            />
          ))}
        </ListRows>
      )}
    </Card>
  );
}

/** The kit's lots past their expiry or in a recall, each a line to hand back. */
const expiredLots = (kit: Kit) =>
  kit.held.flatMap((item) =>
    item.lots
      .filter((lot) => lot.recalled || (lot.expires_on !== null && lot.expires_on < kit.today))
      .map((lot) => ({ item, lot, on: fullDate(lot.expires_on ?? kit.today) })),
  );

/** One lot to hand back: how much of what, and since when. */
const Expired = ({ item, lot, on }: ReturnType<typeof expiredLots>[number]) => (
  <ListRow
    wrap
    title={`${sayKnown(item.name)} ${lot.lot_code} · ${sayNow(inSkus(lot.quantity, item))}`}
    meta={lot.recalled ? copy.held.recalled : copy.held.expired(on)}
    end={lot.recalled ? copy.expired.recalledWord : copy.expired.word}
    endTone="error"
  />
);

/** The question before expired stock is handed back: its one item and how much of it, or how many items. */
function sureOf(expired: ReturnType<typeof expiredLots>): string {
  const items = new Set(expired.map(({ item }) => item));
  const [only] = items;
  if (only === undefined || items.size > 1) return copy.expired.sureItems(items.size);
  const amount = expired.reduce((sum, { lot }) => sum + lot.quantity, 0);
  return copy.expired.sure(inSkus(amount, only), theirs(sayKnown(only.name)));
}

/** The question before stock is handed back: the pieces that came off clients, or, with none given, the expired stock. */
function SureReturn(props: {
  readonly pieces: readonly string[] | null;
  readonly expired: ReturnType<typeof expiredLots>;
  readonly onKit: (kit: Kit) => void;
  readonly onNo: () => void;
}) {
  const { pieces } = props;
  const [problem, setProblem] = useState<Problem | null>(null);
  const hand = async () => {
    setProblem(null);
    const answer = await api.handBack({ pieces: [...(pieces ?? [])], expired: pieces === null });
    if (answer.ok) {
      props.onKit(answer.body);
      return;
    }
    // The pieces may have gone back by one whose answer was lost: the kit then holds none of them.
    const kit = pieces !== null && answer.status === 400 ? await api.kit() : null;
    if (kit?.ok === true && !kit.body.returned.some((piece) => pieces?.includes(piece.piece_code)))
      props.onKit(kit.body);
    else setProblem({ words: copy.notDone, requestId: answer.requestId });
  };
  return (
    <ConfirmSheet
      act="stock.hand-back"
      title={pieces === null ? sureOf(props.expired) : undefined}
      yes={pieces === null ? copy.expired.handBack : copy.returned.handBack(pieces.length)}
      no={copy.tools.cancel}
      onYes={hand}
      onNo={props.onNo}
      {...inQuestion(problem)}
    />
  );
}

/** The pieces that came off clients, and the kit's expired stock, handed back apart, each asked first. */
function ReturnToOps(props: {
  readonly kit: Kit;
  readonly offline: boolean;
  /** The kit once they are handed back, and what to say of it. */
  readonly onKit: (kit: Kit, words: string) => void;
}) {
  const { kit, offline } = props;
  const [asking, setAsking] = useState<"pieces" | "expired" | null>(null);
  const expired = expiredLots(kit);
  const pieces = kit.returned.map((piece) => piece.piece_code);
  if (pieces.length === 0 && expired.length === 0) return null;
  const ask = (what: typeof asking) => () => {
    setAsking(what);
  };
  return (
    <Card as="section" labelledBy="kit-returned">
      <SectionHead stands="plain" id="kit-returned" title={copy.returned.title} />
      <ListRows>
        {kit.returned.map((piece) => (
          <ListRow
            key={piece.piece_code}
            wrap
            title={piece.piece_code}
            meta={copy.returned.line(plainDate(indiaDate(piece.returned_at)))}
          />
        ))}
        {expired.map(({ item, lot, on }) => (
          <Expired key={`${item.code}/${lot.lot_code}`} item={item} lot={lot} on={on} />
        ))}
      </ListRows>
      <div className={styles.buttons}>
        {kit.returned.length > 0 && (
          <Button
            variant="secondary"
            size="control"
            className={styles.pair}
            inPair
            disabled={offline}
            onClick={ask("pieces")}
          >
            {copy.returned.handBack(kit.returned.length)}
          </Button>
        )}
        {expired.length > 0 && (
          <Button
            variant="secondary"
            size="control"
            className={styles.pair}
            inPair
            disabled={offline}
            onClick={ask("expired")}
          >
            {copy.expired.handBack}
          </Button>
        )}
      </div>
      {asking !== null && (
        <SureReturn
          pieces={asking === "pieces" ? pieces : null}
          expired={expired}
          onKit={(fresh) => {
            setAsking(null);
            props.onKit(fresh, copy.handedBack);
          }}
          onNo={ask(null)}
        />
      )}
    </Card>
  );
}

/** The kit as last read, and what is done about it. */
export function KitBody({ kit, onKit }: { readonly kit: Kit; readonly onKit: (fresh: Kit) => void }) {
  const { noNetwork: offline } = useSession();
  // A kit write that went through: the kit as it now stands, and what became of it, said at the foot.
  const written = (fresh: Kit, words?: string) => {
    onKit(fresh);
    if (words !== undefined) say({ words });
  };
  return (
    <>
      <Forecast kit={kit} />
      {kit.asked !== null && <Requested asked={kit.asked} today={kit.today} offline={offline} onCancelled={written} />}
      {kit.deliveries.map((delivery) => (
        <DeliverySection
          key={delivery.id}
          delivery={delivery}
          offline={offline}
          onReceived={(fresh) => {
            written(fresh, copy.arriving.done);
          }}
        />
      ))}
      <Arriving
        kit={kit}
        offline={offline}
        onKit={(fresh) => {
          written(fresh, copy.arriving.done);
        }}
        onSettled={(fresh) => {
          written(fresh, copy.coming.settled);
        }}
      />
      <ReturnToOps kit={kit} offline={offline} onKit={written} />
      <InKit kit={kit} />
      <Tools kit={kit} offline={offline} onKit={written} />
    </>
  );
}
