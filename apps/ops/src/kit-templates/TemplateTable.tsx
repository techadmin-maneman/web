// The kit templates listed: each a row that opens to what is in a kit, a line an item, beside what the first place a kit
// is sent from holds of it. Where that is less than the technicians with no kit need, the figure is in the warning's ink.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { RowButton } from "@maneman/ui/Button";
import { ExpandedRow, ExpandListRow, ExpandRows, useOpened } from "@maneman/ui/ExpandRows";
import { ListRow, ListRows } from "@maneman/ui/ListRow";
import { NoValue } from "@maneman/ui/NoValue";
import { ACTIONS, CellDetail, FIGURE, givesWay, RowActions, Table, TableScroll } from "@maneman/ui/Table";
import { Narrowing, SortHeads, TableEnd } from "@maneman/ui/TableTools";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { WholeWords } from "@maneman/ui/WholeWords";
import { classes } from "@maneman/ui/classes";
import { useTableView, type Column, type TableView } from "@maneman/ui/useTableView";
import { amountOf } from "@maneman/web-kit/figures";
import { keptWhole } from "@maneman/web-kit/kept-whole";
import { rupees } from "@maneman/web-kit/money";
import { kits as copy } from "../content/kits.ts";
import { useIsPhone } from "../lib/media.ts";
import type { Kits, KitTemplate } from "./kits-api.ts";
import styles from "./kits.module.css";
import { costOf, countsOf, enoughFor, heldAt, isShort, itemOf, seesCosts } from "./stock-to-send.ts";

const words = copy.templates;
const columns = words.columns;

/** As the table narrows, whose kits a template filled goes beneath its name. */
const TECHNICIANS = "first";

/** What a row's button opens: the template to change, to copy, or to issue. */
export interface Opened {
  readonly what: "change" | "copy" | "issue";
  readonly template: KitTemplate;
}

interface TemplateTableProps {
  readonly kits: Kits;
  /** What the caller may do with a template, a button each. */
  readonly acts: readonly Opened["what"][];
  readonly onOpen: (opened: Opened) => void;
}

interface Drawn extends TemplateTableProps {
  readonly view: TableView<KitTemplate>;
  readonly opened: ReturnType<typeof useOpened>;
}

const BUTTONS = {
  issue: { icon: ACTION_ICONS.send, label: words.issue },
  copy: { icon: ACTION_ICONS.copy, label: words.copy },
  change: { icon: ACTION_ICONS.pencil, label: words.change },
} as const;

function RowButtons({ template, acts, onOpen }: Pick<Drawn, "acts" | "onOpen"> & { template: KitTemplate }) {
  return (
    <RowActions>
      {acts.map((what) => (
        <RowButton
          key={what}
          icon={BUTTONS[what].icon}
          onClick={() => {
            onOpen({ what, template });
          }}
        >
          {BUTTONS[what].label(template.name)}
        </RowButton>
      ))}
    </RowActions>
  );
}

/** Whose kit it filled; null where it has filled none. */
const filledFor = ({ technicians }: KitTemplate): string | null =>
  technicians.length === 0 ? null : words.technicians(technicians.map((each) => each.name));

const inKit = (kits: Kits, template: KitTemplate): string => {
  const { tools, skus } = countsOf(kits, template);
  return words.inKit(tools, skus);
};

/** A template's lines as they are read: each item's name, how many go in a kit, what the place holds and the cost. */
function linesOf(kits: Kits, template: KitTemplate) {
  const [place] = kits.places;
  return template.lines.map((line) => {
    const item = itemOf(kits, line.consumable_code);
    const amount = (count: number) => (item?.tool === false ? amountOf(count, item.sku) : String(count));
    return {
      code: line.consumable_code,
      name: keptWhole(item?.name ?? line.consumable_code),
      quantity: keptWhole(amount(line.quantity)),
      held: place === undefined ? null : keptWhole(amount(heldAt(kits, place.id, line.consumable_code))),
      short: place !== undefined && isShort(kits, place.id, line),
      cost: rupees(line.quantity * (item?.sku_cost ?? 0)),
    };
  });
}

function columnsOf(kits: Kits): readonly Column<KitTemplate>[] {
  const [place] = kits.places;
  const skus = (each: KitTemplate) => countsOf(kits, each).skus;
  const list: Column<KitTemplate>[] = [
    { label: columns.template, sort: (each) => each.name, className: styles.name },
    { label: columns.inKit, sort: skus, figure: true, className: styles.inKit },
  ];
  if (place !== undefined) {
    list.push({
      label: columns.at(place),
      sort: (each) => enoughFor(kits, place.id, each)?.count ?? 0,
      figure: true,
      className: styles.enough,
    });
  }
  if (seesCosts(kits)) {
    list.push({ label: columns.cost, sort: (each) => costOf(kits, each), figure: true, className: styles.cost });
  }
  return [...list, { label: columns.technicians, sort: (each) => filledFor(each) ?? "", givesWay: TECHNICIANS }];
}

/** How many kits the place holds enough for, and what runs out first where more technicians than that have none. */
function Enough({ kits, template, place }: { kits: Kits; template: KitTemplate; place: string }) {
  const enough = enoughFor(kits, place, template);
  if (enough === null) return <NoValue />;
  if (enough.count >= kits.joiners.length) return words.kits(enough.count);
  return (
    <>
      <span className={styles.short}>{words.kits(enough.count)}</span>
      <CellDetail>{words.runsOutFirst(enough.first)}</CellDetail>
    </>
  );
}

function TemplateRow({ kits, acts, onOpen, opened, template }: Omit<Drawn, "view"> & { template: KitTemplate }) {
  const [place] = kits.places;
  const costs = seesCosts(kits);
  const technicians = filledFor(template);
  return (
    <ExpandRows
      {...opened(template.id)}
      name={<WholeWords text={keptWhole(template.name)} />}
      meta={technicians === null ? undefined : <CellDetail once={TECHNICIANS}>{technicians}</CellDetail>}
      cells={
        <>
          <td className={classes(FIGURE, styles.wraps)}>{inKit(kits, template)}</td>
          {place !== undefined && (
            <td className={classes(FIGURE, styles.wraps)}>
              <Enough kits={kits} template={template} place={place.id} />
            </td>
          )}
          {costs && <td className={FIGURE}>{rupees(costOf(kits, template))}</td>}
          <td className={givesWay(TECHNICIANS)}>{technicians ?? <NoValue />}</td>
          {acts.length > 0 && (
            <td className={ACTIONS}>
              <RowButtons template={template} acts={acts} onOpen={onOpen} />
            </td>
          )}
        </>
      }
    >
      {linesOf(kits, template).map((line) => (
        <ExpandedRow
          key={line.code}
          head={line.name}
          cells={
            <>
              <td className={FIGURE}>{line.quantity}</td>
              {line.held !== null && (
                <td className={FIGURE}>
                  <span className={line.short ? styles.short : undefined}>{line.held}</span>
                </td>
              )}
              {costs && <td className={FIGURE}>{line.cost}</td>}
              <td className={givesWay(TECHNICIANS)} />
              {acts.length > 0 && <td />}
            </>
          }
        />
      ))}
    </ExpandRows>
  );
}

function DeskTable({ view, ...drawn }: Drawn) {
  return (
    <TableScroll labelledBy="kit-templates">
      <Table fixed>
        <thead>
          <tr>
            <SortHeads view={view} />
            {drawn.acts.length > 0 && (
              <th scope="col" className={styles.acts}>
                <VisuallyHidden>{columns.actions}</VisuallyHidden>
              </th>
            )}
          </tr>
        </thead>
        {view.shown.map((template) => (
          <TemplateRow key={template.id} {...drawn} template={template} />
        ))}
      </Table>
    </TableScroll>
  );
}

/** A phone row's line beneath the name: "3 tools · 4 SKUs · enough for 2 kits · Imran Qureshi". */
function PhoneMeta({ kits, template }: { kits: Kits; template: KitTemplate }) {
  const [place] = kits.places;
  const enough = place === undefined ? null : enoughFor(kits, place.id, template);
  const technicians = filledFor(template);
  return (
    <>
      {inKit(kits, template)}
      {enough !== null && (
        <>
          {" · "}
          <span className={enough.count < kits.joiners.length ? styles.short : undefined}>
            {words.enoughFor(enough.count)}
          </span>
        </>
      )}
      {technicians !== null && ` · ${technicians}`}
    </>
  );
}

function PhoneList({ kits, acts, onOpen, view, opened }: Drawn) {
  const [place] = kits.places;
  return (
    <ListRows label={words.title} inPanel>
      {view.shown.map((template) => (
        <ExpandListRow
          key={template.id}
          {...opened(template.id)}
          title={keptWhole(template.name)}
          meta={<PhoneMeta kits={kits} template={template} />}
          end={seesCosts(kits) ? rupees(costOf(kits, template)) : undefined}
          action={acts.length > 0 ? <RowButtons template={template} acts={acts} onOpen={onOpen} /> : undefined}
          label={template.name}
        >
          {linesOf(kits, template).map((line) => (
            <ListRow
              key={line.code}
              title={line.name}
              meta={
                line.held !== null && place !== undefined ? (
                  <span className={line.short ? styles.short : undefined}>{words.heldThere(line.held, place)}</span>
                ) : undefined
              }
              end={line.quantity}
              endTone="plain"
            />
          ))}
        </ExpandListRow>
      ))}
    </ListRows>
  );
}

export function TemplateTable(props: TemplateTableProps) {
  const view = useTableView(props.kits.templates, columnsOf(props.kits));
  const drawn = { ...props, view, opened: useOpened() };
  const phone = useIsPhone();
  return (
    <>
      {phone && <Narrowing view={view} label={words.title} />}
      {phone ? <PhoneList {...drawn} /> : <DeskTable {...drawn} />}
      <TableEnd view={view} />
    </>
  );
}
