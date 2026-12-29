// Usage · Losses: what each place lost of what left it, the flagged kits first.

import { Badge } from "@maneman/ui/Badge";
import { ViewRows } from "@maneman/ui/ListRow";
import { NoValue } from "@maneman/ui/NoValue";
import { FIGURE, RowHead, Table } from "@maneman/ui/Table";
import { ListTotal, Narrowing, TableEnd, TableTotal } from "@maneman/ui/TableTools";
import { useTableView, type Column, type TableView } from "@maneman/ui/useTableView";
import { quantity, sumOf } from "@maneman/web-kit/figures";
import { dotted, keptWhole } from "@maneman/web-kit/kept-whole";
import { roundRupees } from "@maneman/web-kit/money";
import { stockPlaces } from "../content/stock-places.ts";
import { usage as copy } from "../content/usage.ts";
import { useIsPhone } from "../lib/media.ts";
import { lostBy, lostShare, percentOf, SortedHead, type Place } from "./usage-shares.tsx";
import { STATE_TONES } from "../lib/state-tones.ts";

const [placeHead, lostHead, shrinkHead, writeOffsHead, countsHead] = copy.placeColumns;

const PLACE_COLUMNS: readonly Column<Place>[] = [
  { label: placeHead, sort: (row) => row.place },
  {
    label: lostHead,
    sort: (row) => row.lost_value,
    total: (rows) => roundRupees(lostBy(rows)),
    figure: true,
    width: "amount",
  },
  {
    label: shrinkHead,
    sort: (row) => row.shrinkage_percent ?? -1,
    total: (rows) => lostShare(rows) ?? "",
    figure: true,
    width: "count",
  },
  {
    label: writeOffsHead,
    sort: (row) => row.write_offs,
    total: (rows) => quantity(sumOf(rows, (row) => row.write_offs)),
    figure: true,
    width: "count",
  },
  { label: countsHead, sort: (row) => row.count_accuracy_percent ?? -1, figure: true, width: "count" },
];

function WriteOffs({ place }: { place: Place }) {
  if (place.write_offs === 0) return <NoValue />;
  const count = quantity(place.write_offs);
  return place.flagged ? <Badge tone={STATE_TONES.limit.over}>{count}</Badge> : count;
}

function PlaceDesk({ view }: { view: TableView<Place> }) {
  return (
    <Table>
      <SortedHead view={view} />
      <tbody>
        {view.shown.map((place) => (
          <tr key={place.place_id}>
            <RowHead meta={stockPlaces.kinds[place.kind]}>{place.place}</RowHead>
            <td className={FIGURE}>{place.lost_value === 0 ? <NoValue /> : roundRupees(place.lost_value)}</td>
            <td className={FIGURE}>{percentOf(place.shrinkage_percent)}</td>
            {/* A kit is flagged for its write-offs, so they carry the mark. */}
            <td className={FIGURE}>
              <WriteOffs place={place} />
            </td>
            <td className={FIGURE}>{percentOf(place.count_accuracy_percent)}</td>
          </tr>
        ))}
      </tbody>
      <TableTotal view={view} />
    </Table>
  );
}

function PlacePhone({ view }: { view: TableView<Place> }) {
  return (
    <>
      <ViewRows
        rows={view.shown}
        label={copy.places}
        row={(place) => ({
          key: place.place_id,
          title: place.place,
          meta: keptWhole(
            dotted(
              stockPlaces.kinds[place.kind],
              copy.phone.lost(roundRupees(place.lost_value)),
              place.flagged ? copy.phone.writeOffs(place.write_offs) : null,
            ),
          ),
          end: percentOf(place.shrinkage_percent),
          endTone: place.flagged ? STATE_TONES.limit.over : "plain",
          endFigure: true,
        })}
      />
      <ListTotal view={view} />
    </>
  );
}

export function Places({ places }: { places: readonly Place[] }) {
  const view = useTableView(places, PLACE_COLUMNS, { search: (row) => row.place });
  const phone = useIsPhone();
  return (
    <>
      <Narrowing view={view} label={copy.findPlace} />
      {phone ? <PlacePhone view={view} /> : <PlaceDesk view={view} />}
      <TableEnd view={view} />
    </>
  );
}
