// Items (docs/decisions/0087-consumables-and-stock.md): what a technician may record using on a job, the hair systems
// and the tools, what each costs us, its low levels, and what each service is expected to use. No client's invoice
// carries a consumable, so its cost is read only here. A row opens its record beside the list, where each value changes
// where it reads (docs/decisions/0212-editing-in-place.md).

import { VERBS } from "@maneman/brand/action-icons";
import { Toast } from "@maneman/ui/Toast";
import { Apart } from "@maneman/ui/Apart";
import { PageActions } from "../frame/PageHead.tsx";
import { EmptyState } from "@maneman/ui/EmptyState";
import { Panel } from "@maneman/ui/Panel";
import { FIGURE, RowHead, Table } from "@maneman/ui/Table";
import { ViewRows } from "@maneman/ui/ListRow";
import { useIsPhone } from "../lib/media.ts";
import { TextButton } from "@maneman/ui/TextLink";
import { useLoad } from "@maneman/ui/useLoad";
import { skuName } from "@maneman/web-kit/figures";
import { dotsKept, dotted, keptWhole } from "@maneman/web-kit/kept-whole";
import { rupees } from "@maneman/web-kit/money";
import { type ComponentProps, useState, type ReactNode } from "react";
import { type Consumable, type Consumables as ConsumableList } from "../api.ts";
import { DrawerButton } from "@maneman/ui/DrawerButton";
import { Drawer } from "@maneman/ui/Drawer";
import { Narrowing, SortHeads, TableEnd } from "@maneman/ui/TableTools";
import { useTableView, type Column } from "@maneman/ui/useTableView";
import { WholeWords } from "@maneman/ui/WholeWords";
import { settings } from "../content/settings.ts";
import { useAccess } from "../lib/access.ts";
import { useSaid } from "../lib/said.ts";
import { PanelWaits, WaitingFilters, WaitingAction } from "../lib/PanelWaits.tsx";
import { AddConsumable, AddTool } from "./ConsumableForm.tsx";
import { ConsumableRecord } from "./ConsumableRecord.tsx";
import { stateWords } from "./Retirement.tsx";
import { ServiceUsage } from "./ServiceUsage.tsx";
import styles from "./consumables.module.css";
import { itemsApi } from "./items-api.ts";

const copy = settings.consumables;

const cost = (consumable: Consumable) => consumable.sku_cost;

const isHairSystem = (consumable: Consumable) => consumable.hair_system !== null;

/** Whether it is bought in SKUs: a hair system or a tool is one piece. */
const inSkus = (consumable: Consumable) => !isHairSystem(consumable) && !consumable.tool;

/** Each list's columns: what it is, a consumable's SKU, and what one costs us; each sorts. */
const COLUMNS = (first: string): readonly Column<Consumable>[] => [
  { label: first, sort: (row) => row.name },
  ...(first === copy.consumableColumn ? [{ label: copy.skuColumn, sort: skuName, width: "short" as const }] : []),
  { label: copy.costColumn, sort: cost, figure: true, width: "short" },
];

/** An item's name as drawn, its sizes whole and no line of it starting with a dot. */
const nameOf = (consumable: Consumable): string => dotsKept(keptWhole(consumable.name));

/** A phone row's line beneath the name: the SKU, and a retirement, still to come or past. */
const metaOf = (consumable: Consumable): string =>
  dotted(
    inSkus(consumable) ? skuName(consumable) : null,
    consumable.retired_from === null ? null : stateWords(consumable),
  );

/** A row, with a retirement, still to come or past, beneath its name: in use says nothing. */
function ConsumableRow({ consumable, onOpen }: { consumable: Consumable; onOpen: () => void }) {
  return (
    <tr>
      <RowHead meta={consumable.retired_from === null ? undefined : stateWords(consumable)}>
        <TextButton compact aria-label={copy.open(consumable.name)} onClick={onOpen}>
          <WholeWords text={nameOf(consumable)} />
        </TextButton>
      </RowHead>
      {inSkus(consumable) && <td>{skuName(consumable)}</td>}
      <td className={FIGURE}>{consumable.sku_cost === 0 ? copy.noCost : rupees(consumable.sku_cost)}</td>
    </tr>
  );
}

function ConsumableTable(props: {
  rows: readonly Consumable[];
  /** The first column's name: "Consumable", "Hair patch", "Tool". */
  first: string;
  none: string;
  onOpen: (code: string) => void;
}) {
  const view = useTableView(props.rows, COLUMNS(props.first), { search: (row) => row.name });
  const phone = useIsPhone();
  if (props.rows.length === 0) return <EmptyState look="panel" line={props.none} />;
  if (phone) {
    return (
      <>
        <Narrowing view={view} label={copy.find} />
        <ViewRows
          rows={view.shown}
          label={props.first}
          row={(consumable) => ({
            key: consumable.code,
            title: nameOf(consumable),
            meta: metaOf(consumable),
            end: consumable.sku_cost === 0 ? copy.noCost : rupees(consumable.sku_cost),
            endTone: "plain",
            endFigure: consumable.sku_cost > 0,
            label: copy.open(consumable.name),
            onClick: () => {
              props.onOpen(consumable.code);
            },
          })}
        />
        <TableEnd view={view} />
      </>
    );
  }
  return (
    <>
      <Narrowing view={view} label={copy.find} />
      <Table className={styles.table}>
        <thead>
          <tr>
            <SortHeads view={view} />
          </tr>
        </thead>
        <tbody>
          {view.shown.map((consumable) => (
            <ConsumableRow
              key={consumable.code}
              consumable={consumable}
              onOpen={() => {
                props.onOpen(consumable.code);
              }}
            />
          ))}
        </tbody>
      </Table>
      <TableEnd view={view} />
    </>
  );
}

/**
 * One list's panel of what is in use, and beneath it, folded in a panel of its own, what is retired: an item retiring
 * later is still in use until then.
 */
function ItemPanel(props: {
  titleId: string;
  title: string;
  retiredTitle: string;
  rows: readonly Consumable[];
  first: string;
  none: string;
  onOpen: (code: string) => void;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  const inUse = props.rows.filter((each) => each.offered);
  const retired = props.rows.filter((each) => !each.offered);
  return (
    <>
      <Panel titleId={props.titleId} title={props.title} actions={props.actions}>
        {(inUse.length > 0 || retired.length === 0) && (
          <ConsumableTable rows={inUse} first={props.first} none={props.none} onOpen={props.onOpen} />
        )}
        {props.children}
      </Panel>
      {retired.length > 0 && (
        <Apart id={`${props.titleId}-retired`} title={props.retiredTitle} count={retired.length}>
          <ConsumableTable rows={retired} first={props.first} none="" onOpen={props.onOpen} />
        </Apart>
      )}
    </>
  );
}

/** Add a consumable, the page's action, in a drawer that closes once it is on the list. */
function AddAction({ current, onAdded }: { current: ConsumableList; onAdded: (next: ConsumableList) => void }) {
  return (
    <PageActions>
      <DrawerButton variant="primary" label={copy.add}>
        {(done) => (
          <AddConsumable
            maxUnitCost={current.max_unit_cost}
            onAdded={(next) => {
              onAdded(next);
              done();
            }}
            onCancel={done}
          />
        )}
      </DrawerButton>
    </PageActions>
  );
}

/** Add a tool, from the head of the tools' panel. */
function AddToolAction({ current, onAdded }: { current: ConsumableList; onAdded: (next: ConsumableList) => void }) {
  return (
    <DrawerButton size="small" icon={VERBS.add} label={copy.form.addTool}>
      {(done) => (
        <AddTool
          maxUnitCost={current.max_unit_cost}
          onAdded={(next) => {
            onAdded(next);
            done();
          }}
          onCancel={done}
        />
      )}
    </DrawerButton>
  );
}

/** The page before its items come: the first list where it will stand, under its title and its filters. */
const ItemsWaiting = ({ mayAdd, ...props }: ComponentProps<typeof PanelWaits> & { readonly mayAdd: boolean }) => (
  <div className={styles.lists}>
    <WaitingAction loaded={props.loaded} label={copy.add} may={mayAdd} />
    <div className={styles.list}>
      <Panel titleId="consumables" title={copy.title}>
        <WaitingFilters columns={COLUMNS(copy.consumableColumn)} label={copy.find} searches />
        <PanelWaits {...props} />
      </Panel>
    </div>
  </div>
);

export function Consumables() {
  const [loaded, retry, setConsumables] = useLoad(itemsApi.consumables);
  const [open, setOpen] = useState<string | null>(null);
  const [said, say] = useSaid();
  const mayAdd = useAccess().mayCall("POST /api/consumables");

  if (loaded.state !== "loaded") return <ItemsWaiting loaded={loaded} onRetry={retry} mayAdd={mayAdd} />;
  const current = loaded.value;
  const opened = current.consumables.find((each) => each.code === open);
  const close = () => {
    setOpen(null);
  };
  const opening = (code: string) => {
    setOpen(code);
    say(null);
  };

  const added = (next: ConsumableList) => {
    setConsumables(next);
    say(copy.form.added);
  };

  return (
    <>
      {mayAdd && <AddAction current={current} onAdded={added} />}
      {/* The consumables, and the hair systems over the tools, side by side at a desk. */}
      <div className={styles.lists}>
        <div className={styles.list}>
          <ItemPanel
            titleId="consumables"
            title={copy.title}
            retiredTitle={copy.retiredConsumables}
            rows={current.consumables.filter(inSkus)}
            first={copy.consumableColumn}
            none={copy.none}
            onOpen={opening}
          >
            {said !== null && <Toast key={said.nth}>{said.words}</Toast>}
            {opened !== undefined && (
              <Drawer title={nameOf(opened)} onClose={close}>
                <ConsumableRecord
                  consumable={opened}
                  consumables={current}
                  onSaved={setConsumables}
                  onDeleted={(next) => {
                    setConsumables(next);
                    say(copy.deleted);
                    close();
                  }}
                />
              </Drawer>
            )}
          </ItemPanel>
        </div>
        <div className={styles.list}>
          <ItemPanel
            titleId="hair-systems"
            title={copy.hairSystems}
            retiredTitle={copy.retiredHairSystems}
            rows={current.consumables.filter(isHairSystem)}
            first={copy.hairSystemColumn}
            none={copy.noHairSystems}
            onOpen={opening}
          />
          <ItemPanel
            titleId="tools"
            title={copy.tools}
            retiredTitle={copy.retiredTools}
            rows={current.consumables.filter((each) => each.tool)}
            first={copy.toolColumn}
            none={copy.noTools}
            onOpen={opening}
            actions={mayAdd && <AddToolAction current={current} onAdded={added} />}
          />
        </div>
      </div>
      <ServiceUsage consumables={current} onSaved={setConsumables} />
    </>
  );
}
