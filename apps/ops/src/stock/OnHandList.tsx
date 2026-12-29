// On hand on a phone (./OnHand.tsx): a row an item or a place, that opens to its rows, each opening what its button does.

import { ExpandListRow } from "@maneman/ui/ExpandRows";
import { ListRow, ListRows, type EndTone } from "@maneman/ui/ListRow";
import { ListTotal } from "@maneman/ui/TableTools";
import { amountsWhole, dotted } from "@maneman/web-kit/kept-whole";
import { stock as copy } from "../content/stock.ts";
import { needsOf, type Kept } from "./kept-stock.ts";
import {
  comingAt,
  comingIn,
  expiryLine,
  groupName,
  heldIn,
  nameOf,
  standing,
  valueLine,
  type Drawn,
  type View,
} from "./on-hand-words.ts";
import type { State } from "./stock-state.tsx";
import type { Act } from "./to-send-parts.tsx";
import { STATE_TONES } from "../lib/state-tones.ts";

const endToneOf = (state: State | null): EndTone => (state === null ? "plain" : STATE_TONES.stock[state.need]);

const BELOW = { rule: "error" } as const;

/** On a phone the row itself opens the drawer, or Suppliers where none lists the item. */
function pressOf(acts: readonly Act[]) {
  const [act] = acts;
  if (act === undefined) return {};
  return { chevron: true, ...("to" in act ? { to: act.to } : { onClick: act.press }) };
}

/** A place's phone row of an item, or an item's of a place: how it stands at the end, else what is held. */
function KeptListRow({ view, kept }: { readonly view: View; readonly kept: Kept }) {
  const { item, state, level, expires } = kept;
  const { stock } = view;
  const held = copy.held(kept.quantity, item);
  const coming = comingAt(kept);
  return (
    <ListRow
      title={nameOf(view, kept)}
      meta={amountsWhole(
        dotted(
          state === null ? null : held,
          kept.reserved > 0 ? copy.reserved(kept.reserved) : null,
          level === null ? null : copy.reorderAt(copy.held(level, item)),
          expiryLine(stock, expires),
          coming === null ? null : copy.phone.onItsWay(coming),
        ),
      )}
      end={state?.word ?? amountsWhole(held)}
      endTone={endToneOf(state)}
      {...(state?.need === "below" ? BELOW : {})}
      {...pressOf(view.actsOf?.(kept) ?? [])}
    />
  );
}

export function PhoneList({ view, table, opened }: Drawn) {
  return (
    <>
      <ListRows label={copy.onHand} inPanel>
        {table.shown.map((group) => {
          const coming = comingIn(view, group);
          return (
            <ExpandListRow
              key={group.key}
              {...opened(group.key)}
              title={groupName(view, group)}
              meta={amountsWhole(
                dotted(
                  heldIn(view, group),
                  coming === null ? null : copy.phone.onItsWay(coming),
                  standing(group) || null,
                  view.by === "item" && group.item.retired ? copy.retired : null,
                  valueLine(view, group.kept),
                ),
              )}
              label={groupName(view, group)}
              {...(needsOf(group.kept)[0] === 0 ? {} : BELOW)}
            >
              {group.kept.map((kept) => (
                <KeptListRow key={`${kept.item.code} ${kept.place.id}`} view={view} kept={kept} />
              ))}
            </ExpandListRow>
          );
        })}
      </ListRows>
      <ListTotal view={table} />
    </>
  );
}
