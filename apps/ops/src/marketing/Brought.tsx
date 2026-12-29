// What each channel, campaign and ad brought, on the Marketing page (./MarketingScreen.tsx): a view as tabs, its rows as
// channels opened down to ads or as one list that sorts, and the columns each person chose (./useColumns.ts). A table
// at a desk; on a phone a name and the view's figures three to a line.

import { ACTION_ICONS, VERBS } from "@maneman/brand/action-icons";
import { Checkbox, Field, Fieldset, Select } from "@maneman/ui/Field";
import { Icon } from "@maneman/ui/Icon";
import { IconButton } from "@maneman/ui/IconButton";
import { NoValue } from "@maneman/ui/NoValue";
import { Panel } from "@maneman/ui/Panel";
import { Sheet } from "@maneman/ui/Sheet";
import { Popover } from "@maneman/ui/Popover";
import { Segmented } from "@maneman/ui/Segmented";
import { Switch } from "@maneman/ui/Switch";
import { CellDetail, FIGURE, RowHead, SortButton, Table, TableScroll } from "@maneman/ui/Table";
import { TabList, TabPanel } from "@maneman/ui/Tabs";
import { TextButton } from "@maneman/ui/TextLink";
import { Button } from "@maneman/ui/Button";
import { classes } from "@maneman/ui/classes";
import { CLOSE, tables as sorts } from "@maneman/ui/words";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { marketing as copy } from "../content/marketing.ts";
import { useIsPhone } from "../lib/media.ts";
import { COLS, COUNTS, GROUPS, VIEW_COLS, VIEW_IDS, isTotal, type Col, type Level, type ViewId } from "./figures.ts";
import { linesOf, type Line, type Rows } from "./lines.ts";
import { Name } from "./Name.tsx";
import { useColumns } from "./useColumns.ts";
import { typeLook } from "@maneman/ui/type";
import s from "./marketing.module.css";

/** A count pressed: the row's path, the step, its name and how many. */
export type OnPeople = (path: string, step: keyof typeof COUNTS, name: string, n: number) => void;
const GAP = "\u00a0";
const LEVELS = (["open", "campaign", "ad"] as const).map((id) => [id, copy.brought.levels[id]] as const);
const labelOf = (c: Col) => copy.cols[c.id];
const isCount = (id: string): id is keyof typeof COUNTS => id in COUNTS;

function useBrought(money: boolean) {
  const [view, setView] = useState<ViewId>("cost");
  const [level, setLevel] = useState<Level>("open");
  const [by, setBy] = useState<{ id: string; down: boolean } | null>(null);
  const [compare, setCompare] = useState(false);
  const [open, setOpen] = useState<readonly string[]>([]);
  const { views, choose } = useColumns();
  const ids = views[view] ?? VIEW_COLS[view];
  return {
    view,
    setView,
    level,
    setLevel,
    by,
    compare,
    setCompare,
    ids,
    open,
    cols: COLS.filter((c) => ids.includes(c.id) && (money || c.money !== true)),
    allowed: COLS.filter((c) => money || c.money !== true),
    changed: views[view] !== undefined,
    flip: (path: string) => {
      setOpen((now) => (now.includes(path) ? now.filter((x) => x !== path) : [...now, path]));
    },
    toggle: (id: string) => {
      choose(view, ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]);
    },
    reset: () => {
      choose(view, undefined);
    },
    sortBy: (id: string) => {
      setBy(by?.id === id ? { id, down: !by.down } : { id, down: true });
    },
    sortTo: setBy,
  };
}
type Brought = ReturnType<typeof useBrought>;

function Chooser({ b, then }: { b: Brought; then: string | null }) {
  const box = useRef<HTMLDivElement>(null);
  const foot = useRef<HTMLDivElement>(null);
  const why = useId();
  // The one column left showing, whose box is off so it cannot go: the foot says why.
  const last = b.cols.length === 1 ? (b.cols[0]?.id ?? null) : null;
  const shown = b.changed || last !== null;
  // The foot comes as a box is ticked, below a window's edge when the chooser runs past it: the foot itself is brought
  // into view, as the kit brings a refusal (packages/ui/Refusal.tsx). The whole chooser, taller than a short window,
  // would be brought in by its top and leave the foot below.
  useEffect(() => {
    if (shown) foot.current?.scrollIntoView({ block: "nearest" });
  }, [shown, last]);
  return (
    <div ref={box} className={s.chooser}>
      {then !== null && (
        <div className={typeLook("body", s.compare)}>
          <span id="compare">{copy.brought.compare(then)}</span>
          <Switch
            checked={b.compare}
            onToggle={() => {
              b.setCompare(!b.compare);
            }}
            labelledBy="compare"
          />
        </div>
      )}
      <div className={s.choices}>
        {GROUPS.map((g) => (
          <Fieldset key={g} className={s.group} legend={copy.groups[g]}>
            {b.allowed
              .filter((c) => c.group === g)
              .map((c) => (
                <Checkbox
                  key={c.id}
                  label={labelOf(c)}
                  checked={b.ids.includes(c.id)}
                  disabled={last === c.id}
                  aria-describedby={last === c.id ? why : undefined}
                  onChange={() => {
                    b.toggle(c.id);
                  }}
                />
              ))}
          </Fieldset>
        ))}
      </div>
      {shown && (
        <div ref={foot} className={s.chooserFoot}>
          {last !== null && (
            <p className={typeLook("secondary", s.lastColumn)} id={why}>
              {copy.brought.lastColumn}
            </p>
          )}
          {b.changed && (
            <Button
              variant="secondary"
              size="small"
              words
              inRow
              onClick={() => {
                b.reset();
                // The button goes with what it undid: the focus moves to the first column's box, not to the page.
                box.current?.querySelector<HTMLInputElement>("input[type='checkbox']")?.focus();
              }}
            >
              {copy.brought.reset}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

/** A phone's order of a flat list, where no head is shown: the kit's own words, as its tables' order on a phone. */
function PhoneSort({ b }: { b: Brought }) {
  const value = b.by === null ? "" : `${b.by.id}:${b.by.down ? "down" : "up"}`;
  return (
    <Field label={sorts.sortBy} labelHidden>
      {(control) => (
        <Select
          {...control}
          width="choice"
          pill
          value={value}
          onChange={(event) => {
            const [id = "", way] = event.currentTarget.value.split(":");
            b.sortTo(id === "" ? null : { id, down: way === "down" });
          }}
        >
          <option value="">{sorts.asListed}</option>
          {b.cols.flatMap((c) =>
            (["up", "down"] as const).map((way) => (
              <option key={`${c.id}:${way}`} value={`${c.id}:${way}`}>
                {sorts.sortedAs(labelOf(c), way === "up")}
              </option>
            )),
          )}
        </Select>
      )}
    </Field>
  );
}

/** The control: a panel under the button, a sheet on a phone. */
function ColumnsPanel({ b, then }: { b: Brought; then: string | null }) {
  const [sheet, setSheet] = useState(false);
  const phone = useIsPhone();
  if (phone)
    return (
      <>
        <IconButton
          edged
          d={VERBS.chooseColumns}
          size="small"
          label={copy.brought.columns}
          onClick={() => {
            setSheet(true);
          }}
        />
        {sheet && (
          <Sheet
            title={copy.brought.columns}
            closeLabel={CLOSE}
            onClose={() => {
              setSheet(false);
            }}
          >
            <Chooser b={b} then={then} />
          </Sheet>
        )}
      </>
    );
  const button = (
    <span className={s.columns}>
      <Icon d={ACTION_ICONS.columns3} size="sm" />
      {copy.brought.columns}
    </span>
  );
  return (
    <Popover look="box" label={copy.brought.columns} button={button}>
      {() => <Chooser b={b} then={then} />}
    </Popover>
  );
}

function Cell({ c, line, b, onPeople }: { c: Col; line: Line; b: Brought; onPeople: OnPeople }) {
  const n = c.of(line.row.now);
  const was = c.of(line.row.before);
  const words = n === null ? <NoValue /> : c.say(n);
  const opens = isCount(c.id) && n !== null && n > 0 && !isTotal(line.row) && line.path !== null;
  return (
    <>
      {opens ? (
        <TextButton
          compact
          tight="figure"
          tone="plain"
          className={s.who}
          onClick={() => {
            if (isCount(c.id) && line.path !== null) onPeople(line.path, c.id, line.name, n);
          }}
        >
          {words}
        </TextButton>
      ) : (
        words
      )}
      {b.compare && <CellDetail>{was === null ? GAP : c.say(was)}</CellDetail>}
    </>
  );
}

function nameCell(line: Line, b: Brought, flat: boolean) {
  const opens = !isTotal(line.row) && line.row.rows.length > 0 && line.path !== null;
  return (
    <Name
      name={line.name}
      sub={line.sub}
      level={line.level}
      flat={flat}
      opens={opens}
      open={line.path !== null && b.open.includes(line.path)}
      onFlip={() => {
        if (line.path !== null) b.flip(line.path);
      }}
    />
  );
}

function Grid({ b, rows, onPeople }: { b: Brought; rows: Rows; onPeople: OnPeople }) {
  const { top, rest, flat, subtotal, total } = linesOf(rows, b);
  const cells = (line: Line) =>
    b.cols.map((c) => (
      <td key={c.id} className={FIGURE}>
        <Cell c={c} line={line} b={b} onPeople={onPeople} />
      </td>
    ));
  const tr = (line: Line) => (
    <tr key={line.path ?? line.name} data-level={line.level} className={classes(s.row, flat && s.flatRow)}>
      <RowHead>{nameCell(line, b, flat)}</RowHead>
      {cells(line)}
    </tr>
  );
  const sorted = (c: Col) => {
    if (b.by?.id !== c.id) return undefined;
    return b.by.down ? "descending" : "ascending";
  };
  return (
    <TableScroll labelledBy="brought">
      <Table className={s.brought}>
        <thead>
          <tr>
            <th scope="col">{copy.brought.heads[b.level]}</th>
            {b.cols.map((c) =>
              b.level === "open" ? (
                <th key={c.id} scope="col" className={FIGURE}>
                  {labelOf(c)}
                </th>
              ) : (
                <th key={c.id} scope="col" className={FIGURE} aria-sort={sorted(c) ?? "none"}>
                  <SortButton
                    direction={sorted(c)}
                    onSort={() => {
                      b.sortBy(c.id);
                    }}
                  >
                    {labelOf(c)}
                  </SortButton>
                </th>
              ),
            )}
          </tr>
        </thead>
        <tbody>
          {top.map(tr)}
          {subtotal !== null && (
            <tr className={s.subtotal}>
              <RowHead>{subtotal.name}</RowHead>
              {cells(subtotal)}
            </tr>
          )}
          {rest.map(tr)}
        </tbody>
        <tfoot>
          <tr>
            <RowHead>{total.name}</RowHead>
            {cells(total)}
          </tr>
        </tfoot>
      </Table>
    </TableScroll>
  );
}

function Cards({ b, rows, onPeople }: { b: Brought; rows: Rows; onPeople: OnPeople }) {
  const { top, rest, flat, subtotal, total } = linesOf(rows, b);
  const card = (line: Line) => (
    <li key={line.path ?? line.name} className={s.card} data-level={line.level} data-total={isTotal(line.row)}>
      {nameCell(line, b, flat)}
      <dl className={classes(typeLook("body", s.three), flat && s.flush)}>
        {b.cols
          .filter((c) => c.of(line.row.now) !== null)
          .map((c) => (
            <div key={c.id}>
              <dt>{labelOf(c)}</dt>
              <dd>
                <Cell c={c} line={line} b={b} onPeople={onPeople} />
              </dd>
            </div>
          ))}
      </dl>
    </li>
  );
  return <ul className={s.cards}>{[...top, ...(subtotal === null ? [] : [subtotal]), ...rest, total].map(card)}</ul>;
}

const VIEWS = VIEW_IDS.map((id) => [id, copy.brought.viewNames[id]] as const);

export function Brought(props: { rows: Rows; then: string | null; note?: ReactNode; onPeople: OnPeople }) {
  const { rows, then, note, onPeople } = props;
  const b = useBrought(rows.money);
  const phone = useIsPhone();
  const shown = { ...b, compare: b.compare && then !== null };
  return (
    <Panel titleId="brought" title={copy.brought.title}>
      <TabList
        name="brought"
        label={copy.brought.views}
        className={s.tabs}
        tabs={VIEWS}
        value={b.view}
        onChange={b.setView}
      />
      <TabPanel name="brought" tab={b.view}>
        <div className={s.tools}>
          <Segmented label={copy.brought.rows} options={LEVELS} value={b.level} onChange={b.setLevel} />
          {shown.compare && then !== null && (
            <p className={typeLook("secondary", s.under)}>{copy.brought.under(then)}</p>
          )}
          <span className={s.end}>
            <ColumnsPanel b={b} then={then} />
          </span>
          {phone && b.level !== "open" && (
            <div className={s.sortLine}>
              <PhoneSort b={b} />
            </div>
          )}
        </div>
        {note}
        {phone ? (
          <Cards b={shown} rows={rows} onPeople={onPeople} />
        ) : (
          <Grid b={shown} rows={rows} onPeople={onPeople} />
        )}
      </TabPanel>
    </Panel>
  );
}
