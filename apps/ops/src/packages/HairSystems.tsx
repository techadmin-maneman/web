// A package's hair systems (docs/decisions/0211-packages.md): each its own stock code, made to a spec and sold at a
// price of its own. A row opens its record beneath the list, where its price and its cost change in place; one never
// stocked may be deleted, any other retired. A new one is added to the package with its spec, its price, from today,
// and its cost, in a drawer of its own (./AddHairSystem.tsx); a price refused then is said beneath the list.

import { VERBS } from "@maneman/brand/action-icons";
import { Badge } from "@maneman/ui/Badge";
import { Button } from "@maneman/ui/Button";
import { EmptyState } from "@maneman/ui/EmptyState";
import { classes } from "@maneman/ui/classes";
import { columnWidth, type ColumnWidth, FIGURE, RowHead, RowOpener, Table, TableScroll } from "@maneman/ui/Table";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { paiseFromRupees, rupees } from "@maneman/web-kit/money";
import { errorText } from "@maneman/web-kit/refusal";
import { useState } from "react";
import { DeleteAction } from "@maneman/ui/DeleteAction";
import { PriceRow, priceText } from "../prices/index.ts";
import { ValueRow } from "@maneman/ui/ValueRow";
import { Refusal, RefusedPress } from "@maneman/ui/Refusal";
import { say } from "@maneman/ui/say";
import { SAID } from "@maneman/ui/words";
import { ITEM_KEPT, RETIRED_ITEM_KEPT } from "../content/item-kept.ts";
import { packagesCopy } from "../content/packages.ts";
import { itemsApi } from "../items/index.ts";
import { useAccess } from "../lib/access.ts";
import { TakeOff } from "../lib/take-off.tsx";
import { packagesApi, type Package, type PackageHairSystem, type Packages } from "./packages-api.ts";
import styles from "./packages.module.css";
import { STATE_TONES } from "../lib/state-tones.ts";

const copy = packagesCopy.hairSystems;

/** The hair systems' columns by what each holds: what it is, its price, its cost and its state. */
const WIDTHS: readonly (ColumnWidth | undefined)[] = [undefined, "amount", "amount", "state"];
const errors = packagesCopy.errors;

const specOf = (piece: PackageHairSystem) => copy.spec(piece);

/** What one costs us, changed where it reads. */
function Cost(props: { readonly piece: PackageHairSystem; readonly refresh: () => Promise<void> }) {
  const { piece } = props;
  return (
    <ValueRow
      kind="money"
      label={copy.columns.cost}
      paise={piece.unit_cost}
      mayChange={useAccess().mayCall("POST /api/consumables/{code}")}
      save={async (typed) => {
        const answer = await itemsApi.changeConsumable(piece.code, { sku_cost: paiseFromRupees(typed) });
        if (!answer.ok) return errorText(errors, answer);
        await props.refresh();
        return null;
      }}
      rereads
    />
  );
}

const asked = (open: string, name: string, warning: string) => ({
  open,
  label: () => `${open} ${name}`,
  warning: () => warning,
  confirm: open,
  sending: open,
});

/** Retiring one, selling it again, and deleting one never stocked. */
function HairSystemFoot(props: {
  readonly piece: PackageHairSystem;
  readonly today: string;
  readonly refresh: () => Promise<void>;
  readonly onChanged: (body: Packages) => void;
  readonly onGone: () => void;
}) {
  const { piece, refresh } = props;
  const access = useAccess();
  const [busy, once] = useOneAtATime();
  const [refused, setRefused] = useState<string | null>(null);
  const deleteErrors = { ...errors, ...(piece.offered ? ITEM_KEPT : RETIRED_ITEM_KEPT) };
  const restore = () =>
    once(async () => {
      setRefused(null);
      const answer = await itemsApi.restoreConsumable(piece.code);
      if (!answer.ok) {
        setRefused(errorText(errors, answer));
        return;
      }
      await refresh();
      say({ words: SAID.saved });
    });
  return (
    <div className={styles.foot}>
      {piece.offered && access.mayCall("POST /api/consumables/{code}/retire") && (
        <TakeOff
          {...{ icon: VERBS.retire, label: `${copy.retire} ${piece.name}`, errors }}
          removal={{
            ...{ name: piece.name, says: copy.retired },
            send: () => itemsApi.retireConsumable(piece.code, props.today),
            took: ({ undo }) => undo,
            putBack: (undo) => itemsApi.restoreConsumable(piece.code, undo),
            read: packagesApi.packages,
            isOn: ({ packages }) =>
              packages.some((each) => each.hair_systems.some(({ code, offered }) => code === piece.code && offered)),
            shows: props.onChanged,
          }}
        >
          {copy.retire}
        </TakeOff>
      )}
      {!piece.offered && access.mayCall("POST /api/consumables/{code}/restore") && (
        <Button icon={VERBS.restore} variant="secondary" size="small" busy={busy} onClick={() => void restore()}>
          {copy.restore}
        </Button>
      )}
      {!piece.used && access.mayCall("POST /api/consumables/{code}/delete") && (
        <DeleteAction
          act="item.delete"
          // Anew once retired or sold again: what an earlier delete was refused with no longer holds.
          key={String(piece.offered)}
          beside
          name={piece.name}
          words={asked(copy.delete, piece.name, copy.deleteAsk)}
          send={() => itemsApi.deleteConsumable(piece.code)}
          refusal={(code) => errorText(deleteErrors, { code })}
          onDeleted={async () => {
            await refresh();
            props.onGone();
            say({ words: SAID.removed });
          }}
        />
      )}
      <RefusedPress row={piece.name} said={refused} again={() => void restore()} />
    </div>
  );
}

/** One hair system's record: its price, its cost, and retiring, selling again or deleting it. */
function HairSystemRecord(props: {
  readonly piece: PackageHairSystem;
  readonly today: string;
  readonly refresh: () => Promise<void>;
  readonly onChanged: (body: Packages) => void;
  readonly onGone: () => void;
}) {
  const { piece, today, refresh } = props;
  return (
    <div className={styles.hairSystem} aria-label={piece.name} role="group">
      <PriceRow
        label={packagesCopy.rows.price}
        item="hair_system"
        tier={piece.code}
        prices={piece.prices}
        today={today}
        mayChange={useAccess().mayCall("POST /api/prices") && piece.offered}
        onSaved={refresh}
        unpriced={packagesCopy.unpriced}
      />
      <Cost piece={piece} refresh={refresh} />
      <HairSystemFoot {...props} />
    </div>
  );
}

/** The package's hair systems, a row each, its spec the way its record opens. */
function HairSystemTable(props: {
  readonly chosen: Package;
  /** Its section's title, which names the table's own scroll, so its head stays in the drawer's flow. */
  readonly labelledBy: string;
  readonly open: string | null;
  readonly onOpen: (code: string | null) => void;
}) {
  const { chosen, open } = props;
  if (chosen.hair_systems.length === 0) return <EmptyState look="panel" line={copy.none} />;
  return (
    <TableScroll labelledBy={props.labelledBy}>
      <Table>
        <thead>
          <tr>
            {Object.values(copy.columns).map((column, at) => (
              <th key={column} scope="col" className={columnWidth(WIDTHS[at])}>
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {chosen.hair_systems.map((piece) => (
            <tr key={piece.code}>
              <RowHead meta={copy.blend(piece)}>
                <RowOpener
                  aria-expanded={open === piece.code}
                  aria-label={copy.open(specOf(piece))}
                  onOpen={() => {
                    props.onOpen(open === piece.code ? null : piece.code);
                  }}
                >
                  {copy.size(piece)}
                </RowOpener>
              </RowHead>
              <td className={classes(FIGURE, styles.price)}>
                {piece.price === null ? packagesCopy.unpriced : priceText(piece.price)}
              </td>
              <td className={FIGURE}>{rupees(piece.unit_cost)}</td>
              <td>
                <Badge tone={piece.offered ? STATE_TONES.offer.on : STATE_TONES.offer.off}>
                  {piece.offered ? copy.offered : copy.retired}
                </Badge>
              </td>
            </tr>
          ))}
        </tbody>
      </Table>
    </TableScroll>
  );
}

export function HairSystems(props: {
  readonly chosen: Package;
  readonly today: string;
  readonly refresh: () => Promise<void>;
  readonly onChanged: (body: Packages) => void;
  readonly labelledBy: string;
  /** Opens Add a hair system, a drawer of its own (./AddHairSystem.tsx). */
  readonly onAdd: () => void;
  /** Why the hair system just added has no price, said beneath the list; null for none. */
  readonly unpriced: string | null;
}) {
  const { chosen, today, refresh } = props;
  const access = useAccess();
  const [open, setOpen] = useState<string | null>(null);
  const opened = chosen.hair_systems.find((piece) => piece.code === open);
  return (
    <>
      <HairSystemTable chosen={chosen} labelledBy={props.labelledBy} open={open} onOpen={setOpen} />
      {props.unpriced !== null && <Refusal className={styles.unpricedSaid} said={props.unpriced} />}
      {opened !== undefined && (
        <HairSystemRecord
          key={opened.code}
          piece={opened}
          today={today}
          refresh={refresh}
          onChanged={props.onChanged}
          onGone={() => {
            setOpen(null);
          }}
        />
      )}
      {access.mayCall("POST /api/hair-systems") && (
        <div className={styles.addRow}>
          <Button icon={VERBS.add} variant="secondary" size="small" onClick={props.onAdd}>
            {copy.add}
          </Button>
        </div>
      )}
    </>
  );
}
