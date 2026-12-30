// The tools of one of Tools' two panels, a row a kind of tool with how many there are, where, how they stand and what
// they cost in all, opening to each by its label. The search and the lists narrow the pieces, and what is left is summed.

import { ExpandedRow, ExpandListRow, ExpandRows, useOpened } from "@maneman/ui/ExpandRows";
import { ListRow, ListRows } from "@maneman/ui/ListRow";
import { CellDetail, FIGURE, givesWay, RowOpener, Table, TableScroll } from "@maneman/ui/Table";
import { ListTotal, Narrowing, SortHeads, TableEnd, TableTotal } from "@maneman/ui/TableTools";
import { WholeWords } from "@maneman/ui/WholeWords";
import { useTableView, type Column, type TableView } from "@maneman/ui/useTableView";
import { fullDate } from "@maneman/web-kit/dates";
import { quantity, sumOf } from "@maneman/web-kit/figures";
import { keptWhole } from "@maneman/web-kit/kept-whole";
import { rupees } from "@maneman/web-kit/money";
import { NoValue } from "@maneman/ui/NoValue";
import { tools as copy } from "../content/tools.ts";
import { useIsPhone } from "../lib/media.ts";
import { WaitingFilters } from "../lib/PanelWaits.tsx";
import { statusWords, ToolStatus } from "./ToolStatus.tsx";
import type { Tool } from "./tools-api.ts";
import styles from "./tools.module.css";

/** A kind of tool and its pieces, by label. */
interface Kind {
  readonly code: string;
  readonly name: string;
  readonly pieces: readonly Tool[];
}

const whereOf = (tool: Tool): string => tool.place?.name ?? "";

export const costOf = (tools: readonly Tool[]): string => rupees(sumOf(tools, (tool) => tool.cost ?? 0));

/** Whether they see what tools cost us. */
export const seesCosts = (tools: readonly Tool[]): boolean => tools.every((tool) => tool.cost !== null);

const inOrder = new Intl.Collator("en-IN", { numeric: true }).compare;

const kindsOf = (tools: readonly Tool[]): readonly Kind[] =>
  [...Map.groupBy(tools, (tool) => tool.code)]
    .map(([code, pieces]) => ({
      code,
      name: pieces[0]?.name ?? "",
      pieces: pieces.sort((a, b) => inOrder(a.label, b.label)),
    }))
    .sort((a, b) => inOrder(a.name, b.name));

/** The place all its pieces are at, or how many places they are at. */
function placesOf({ pieces }: Kind): string {
  const names = new Map(pieces.flatMap(({ place }) => (place === null ? [] : [[place.id, place.name]])));
  return names.size > 1 ? copy.places(names.size) : ([...names.values()][0] ?? "");
}

/** The order a kind's pieces are counted in: those at work first, then what needs something done, then those gone. */
const COUNTED: readonly Tool["status"][] = [
  "in_use",
  "spare",
  "in_repair",
  "on_its_way",
  "not_received",
  "missing",
  "lost",
  "retired",
];

const standing = ({ pieces }: Kind): string =>
  copy.standing(
    COUNTED.map((status) => ({ status, count: pieces.filter((tool) => tool.status === status).length })).filter(
      ({ count }) => count > 0,
    ),
  );

/** What narrows the pieces. */
const NARROWS: readonly Column<Tool>[] = [
  { label: copy.columns.tool, choice: (tool) => tool.name },
  { label: copy.columns.where, choice: whereOf },
  { label: copy.columns.status, choice: (tool) => statusWords(tool.status) },
];

/** As the table narrows, the day a tool was bought goes beneath its label. */
const BOUGHT = "first";

const COLUMNS: readonly Column<Kind>[] = [
  { label: copy.columns.tool, sort: (kind) => kind.name, className: styles.kind },
  {
    label: copy.columns.pieces,
    sort: (kind) => kind.pieces.length,
    total: (kinds) => quantity(sumOf(kinds, (kind) => kind.pieces.length)),
    figure: true,
    className: styles.pieces,
  },
  { label: copy.columns.where, sort: placesOf, className: styles.where },
  { label: copy.columns.status, className: styles.standing },
  { label: copy.columns.bought, className: styles.bought, givesWay: BOUGHT },
];

const COST: Column<Kind> = {
  label: copy.columns.cost,
  sort: (kind) => sumOf(kind.pieces, (tool) => tool.cost ?? 0),
  total: (kinds) => costOf(kinds.flatMap((kind) => kind.pieces)),
  figure: true,
  className: styles.cost,
};

interface Drawn {
  readonly view: TableView<Kind>;
  readonly costs: boolean;
  readonly opened: ReturnType<typeof useOpened>;
  readonly onOpen: (tool: Tool) => void;
}

function PhoneList({ view, costs, opened, onOpen }: Drawn) {
  return (
    <>
      <ListRows label={copy.title} inPanel>
        {view.shown.map((kind) => (
          <ExpandListRow
            key={kind.code}
            {...opened(kind.code)}
            title={keptWhole(kind.name)}
            meta={copy.meta(kind.pieces.length, standing(kind), costs ? costOf(kind.pieces) : null)}
            label={kind.name}
          >
            {kind.pieces.map((tool) => (
              <ListRow
                key={tool.id}
                title={tool.label}
                meta={keptWhole(whereOf(tool))}
                end={<ToolStatus status={tool.status} />}
                label={copy.open(tool.name, tool.label)}
                onClick={() => {
                  onOpen(tool);
                }}
              />
            ))}
          </ExpandListRow>
        ))}
      </ListRows>
      <ListTotal view={view} />
    </>
  );
}

function PieceRow({ tool, costs, onOpen }: { readonly tool: Tool } & Pick<Drawn, "costs" | "onOpen">) {
  return (
    <ExpandedRow
      head={
        <>
          <RowOpener
            aria-label={copy.open(tool.name, tool.label)}
            onOpen={() => {
              onOpen(tool);
            }}
          >
            {tool.label}
          </RowOpener>
          <CellDetail once={BOUGHT} name={copy.columns.bought}>
            {fullDate(tool.bought_on)}
          </CellDetail>
        </>
      }
      cells={
        <>
          <td />
          <td className={styles.place}>{whereOf(tool)}</td>
          <td>
            <ToolStatus status={tool.status} />
          </td>
          <td className={givesWay(BOUGHT)}>{fullDate(tool.bought_on)}</td>
          {costs && <td className={FIGURE}>{(tool.cost ?? 0) === 0 ? <NoValue /> : rupees(tool.cost ?? 0)}</td>}
        </>
      }
    />
  );
}

function DeskTable({ id, view, costs, opened, onOpen }: Drawn & { readonly id: string }) {
  return (
    <TableScroll labelledBy={id}>
      <Table fixed>
        <thead>
          <tr>
            <SortHeads view={view} />
          </tr>
        </thead>
        {view.shown.map((kind) => (
          <ExpandRows
            key={kind.code}
            {...opened(kind.code)}
            name={<WholeWords text={keptWhole(kind.name)} />}
            cells={
              <>
                <td className={FIGURE}>{quantity(kind.pieces.length)}</td>
                <td className={styles.place}>{placesOf(kind)}</td>
                <td>{standing(kind)}</td>
                <td className={givesWay(BOUGHT)} />
                {costs && <td className={FIGURE}>{costOf(kind.pieces)}</td>}
              </>
            }
          >
            {kind.pieces.map((tool) => (
              <PieceRow key={tool.id} {...{ tool, costs, onOpen }} />
            ))}
          </ExpandRows>
        ))}
        <TableTotal view={view} />
      </Table>
    </TableScroll>
  );
}

/** What narrows the tools before they come. */
export const ToolFilters = () => <WaitingFilters columns={NARROWS} label={copy.find} searches />;

/** `id`: the heading of the panel it stands in, which names its region. */
export function ToolTable(props: {
  readonly id: string;
  readonly rows: readonly Tool[];
  readonly onOpen: (tool: Tool) => void;
}) {
  const { id, rows, onOpen } = props;
  const costs = seesCosts(rows);
  const narrowed = useTableView(rows, NARROWS, {
    search: (tool) => `${tool.name} ${tool.label} ${whereOf(tool)}`,
  });
  const view = useTableView(kindsOf(narrowed.matched), costs ? [...COLUMNS, COST] : COLUMNS);
  const drawn = { view, costs, opened: useOpened(), onOpen };
  const phone = useIsPhone();
  return (
    <>
      <Narrowing view={narrowed} sorting={view} label={copy.find} />
      {phone ? <PhoneList {...drawn} /> : <DeskTable id={id} {...drawn} />}
      {/* The pieces say whether a search left none; the kinds, whether there are more of them to show. */}
      {narrowed.matching === 0 ? <TableEnd view={narrowed} /> : <TableEnd view={view} />}
    </>
  );
}
