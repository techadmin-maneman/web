// The spend entries as a table (./SpendScreen.tsx): narrowed by a search, a city, a channel, where each came from and a
// period, with what those that match come to; several chosen are taken off together
// (docs/decisions/0392-rows-deleted-together-totals-and-periods.md).

import { VERBS } from "@maneman/brand/action-icons";
import { RowButton } from "@maneman/ui/Button";
import { ChosenActions, ChooseHead, ChooseRow, useChoosing, type ChosenAction } from "@maneman/ui/ChosenActions";
import { EmptyState } from "@maneman/ui/EmptyState";
import { NoValue } from "@maneman/ui/NoValue";
import { ACTIONS, CellDetail, columnWidth, FIGURE, givesWay, RowHead, Table, TableScroll } from "@maneman/ui/Table";
import { Narrowing, SortHeads, TableEnd, TableTotal } from "@maneman/ui/TableTools";
import { useTableView, type Column } from "@maneman/ui/useTableView";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { roundRupees, rupees } from "@maneman/web-kit/money";
import { fullDate, fullMonth } from "@maneman/web-kit/dates";
import { sumOf } from "@maneman/web-kit/figures";
import { dotsKept } from "@maneman/web-kit/kept-whole";
import { errorText } from "@maneman/web-kit/refusal";
import { channelNamed } from "@rules/policy/channels.ts";
import { spend as copy } from "../content/spend.ts";
import { Address } from "../lib/Address.tsx";
import { useIsPhone } from "../lib/media.ts";
import { WaitingFilters } from "../lib/PanelWaits.tsx";
import { whoWords } from "../lib/who.ts";
import { spendApi, type SpendEntry } from "./spend-api.ts";
import styles from "./spend.module.css";

const channelWords = (entry: SpendEntry) =>
  entry.campaign === null ? channelNamed(entry.channel) : `${channelNamed(entry.channel)} · ${entry.campaign}`;

/** The entry's day, for sorting: the first of its month for one made for a whole month. */
export const dayOf = (entry: SpendEntry) => entry.spent_date ?? `${entry.month}-01`;

/** The entry's day, or its month for one made for a whole month before entries had a day. */
const dayWords = (entry: SpendEntry) =>
  entry.spent_date === null ? fullMonth(entry.month) : fullDate(entry.spent_date);

/** The days an entry covers: its own, or its whole month's, the 31st standing for the last day of any. */
const daysOf = (entry: SpendEntry): string | readonly [string, string] =>
  entry.spent_date ?? [`${entry.month}-01`, `${entry.month}-31`];

const totalOf = (entries: readonly SpendEntry[]) => roundRupees(sumOf(entries, (entry) => entry.amount));

/** An entry as its buttons name it: its day, its city and its amount. */
const nameOf = (entry: SpendEntry) => [dayWords(entry), entry.city ?? copy.national, rupees(entry.amount)] as const;

/** As the table narrows: the campaign beneath its channel and who added it beneath its note, then the city beneath the
 * day, then where it came from beneath the note. */
const CAMPAIGN = "early";
const ADDED_BY = "early";
const CITY = "first";
const FROM = "second";

const COLUMNS: readonly Column<SpendEntry>[] = [
  {
    label: copy.columns.day,
    sort: dayOf,
    day: daysOf,
    width: "short",
  },
  {
    label: copy.columns.city,
    sort: (entry) => entry.city ?? "",
    choice: (entry) => entry.city ?? copy.national,
    width: "count",
    givesWay: CITY,
  },
  {
    label: copy.columns.channel,
    sort: channelWords,
    choice: (entry) => channelNamed(entry.channel),
    width: "amount",
  },
  { label: copy.columns.amount, sort: (entry) => entry.amount, total: totalOf, figure: true, width: "short" },
  {
    label: copy.columns.from,
    sort: (entry) => copy.from[entry.source],
    choice: (entry) => copy.from[entry.source],
    width: "count",
    givesWay: FROM,
  },
  { label: copy.columns.note, sort: (entry) => entry.note ?? "" },
  { label: copy.columns.by, sort: (entry) => whoWords(entry.entered_by), width: "amount", givesWay: ADDED_BY },
];

/** What narrows the entries, before they come. */
export const SpendFilters = () => <WaitingFilters columns={COLUMNS} label={copy.find} searches />;

/** An entry as its row is named to a person who cannot see it. */
const entryName = (entry: SpendEntry): string => copy.entry(...nameOf(entry));

/** The question before one is taken off: two of a day, a city and a sum may differ in their channel alone. */
export const askOf = (entry: SpendEntry): string =>
  copy.removing.ask(dayWords(entry), entry.city ?? copy.national, channelWords(entry), rupees(entry.amount));

/** The entries chosen are taken off one by one, each the same change as its own button's. */
const removing = (onRemoved: (ids: ReadonlySet<string>) => void): ChosenAction<SpendEntry> => ({
  icon: VERBS.delete,
  tone: "destructive",
  ...copy.removingSeveral,
  open: copy.remove,
  ask: (entries) => copy.removingSeveral.ask(entries.length, totalOf(entries)),
  reaches: () => true,
  send: (entry) => spendApi.remove(entry.id),
  refusal: (code) => errorText(copy.errors, { code }),
  onDone: (entries) => {
    onRemoved(new Set(entries.map((entry) => entry.id)));
  },
});

/** An entry's cells, each column that has given way beneath the one before it. */
function EntryCells({ entry }: { entry: SpendEntry }) {
  return (
    <>
      <RowHead>
        {dayWords(entry)}
        <CellDetail once={CITY}>{entry.city ?? copy.national}</CellDetail>
      </RowHead>
      <td className={givesWay(CITY)}>{entry.city ?? copy.national}</td>
      <td className={styles.channel}>
        {/* One element, so a phone's card keeps the two on one line. */}
        <span>
          {channelNamed(entry.channel)}
          {entry.campaign !== null && <span className={givesWay(CAMPAIGN)}>{dotsKept(` · ${entry.campaign}`)}</span>}
        </span>
        {entry.campaign !== null && <CellDetail once={CAMPAIGN}>{entry.campaign}</CellDetail>}
      </td>
      <td className={FIGURE}>{rupees(entry.amount)}</td>
      <td className={givesWay(FROM)}>{copy.from[entry.source]}</td>
      <td>
        {entry.note ?? <NoValue />}
        <CellDetail once={FROM} name={copy.columns.from}>
          <span className={styles.from}>{copy.from[entry.source]}</span>
        </CellDetail>
        <CellDetail once={ADDED_BY}>
          <Address of={whoWords(entry.entered_by)} />
        </CellDetail>
      </td>
      <td className={givesWay(ADDED_BY)}>
        <Address of={whoWords(entry.entered_by)} />
      </td>
    </>
  );
}

export function SpendTable(props: {
  entries: readonly SpendEntry[];
  mayRemove: boolean;
  /** One entry's own button. */
  onRemove: (entry: SpendEntry) => void;
  /** Those chosen that are off the figures now. */
  onRemoved: (ids: ReadonlySet<string>) => void;
}) {
  const { mayRemove } = props;
  const view = useTableView(props.entries, COLUMNS, {
    search: (entry) => `${channelWords(entry)} ${entry.note ?? ""} ${entry.city ?? ""}`,
  });
  // At a desk only: a phone takes one off at a time.
  const phone = useIsPhone();
  const actions = mayRemove && !phone ? [removing(props.onRemoved)] : [];
  const choosing = useChoosing(view.shown, (entry) => entry.id, actions);
  return (
    <>
      {props.entries.length > 0 && <Narrowing view={view} label={copy.find} />}
      <ChosenActions choosing={choosing} />
      {props.entries.length === 0 ? (
        <EmptyState look="panel" line={copy.none} />
      ) : (
        <>
          <TableScroll labelledBy="spend">
            <Table>
              <thead>
                <tr>
                  <ChooseHead choosing={choosing} />
                  <SortHeads view={view} />
                  {mayRemove && (
                    <th scope="col" className={columnWidth("fit")}>
                      <VisuallyHidden>{copy.remove}</VisuallyHidden>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {view.shown.map((entry) => (
                  <tr key={entry.id}>
                    <ChooseRow choosing={choosing} row={entry} name={entryName(entry)} />
                    <EntryCells entry={entry} />
                    {mayRemove && (
                      <td className={ACTIONS}>
                        <RowButton
                          icon={VERBS.delete}
                          aria-label={copy.removeLabel(...nameOf(entry))}
                          onClick={() => {
                            props.onRemove(entry);
                          }}
                        >
                          {copy.remove}
                        </RowButton>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
              <TableTotal view={view} before={choosing.columns} after={mayRemove ? 1 : 0} />
            </Table>
          </TableScroll>
          <TableEnd view={view} />
        </>
      )}
    </>
  );
}
