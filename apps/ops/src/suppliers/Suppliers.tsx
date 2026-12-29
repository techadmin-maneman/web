// Inventory, Suppliers (docs/decisions/0165-suppliers.md): who we buy stock from, compared on what each has open, how it
// has delivered over the scorecard's window (docs/decisions/0172-supplier-scorecard.md) and its terms; each retired
// rather than deleted. A row opens the supplier's own page (./SupplierScreen.tsx).

import { Toast } from "@maneman/ui/Toast";
import { Apart } from "@maneman/ui/Apart";
import { Badge, type BadgeTone } from "@maneman/ui/Badge";
import { classes } from "@maneman/ui/classes";
import { Note } from "@maneman/ui/Note";
import { PageActions } from "../frame/PageHead.tsx";
import { EmptyState } from "@maneman/ui/EmptyState";
import { Panel } from "@maneman/ui/Panel";
import { CellDetail, FIGURE, givesWay, RowHead, type RuleTone, Table, TableScroll } from "@maneman/ui/Table";
import { ViewRows } from "@maneman/ui/ListRow";
import { useIsPhone } from "../lib/media.ts";
import { Narrowing, SortHeads, TableEnd } from "@maneman/ui/TableTools";
import { useTableView, type Column } from "@maneman/ui/useTableView";
import { textLinkLook } from "@maneman/ui/TextLink";
import { useLoad } from "@maneman/ui/useLoad";
import { useEffect, useMemo, useState } from "react";
import { DrawerButton } from "@maneman/ui/DrawerButton";
import { NoValue } from "@maneman/ui/NoValue";
import type { Success } from "@maneman/web-kit/api";
import { dotted } from "@maneman/web-kit/kept-whole";
import type { paths } from "../api-schema.ts";
import { isLate, isOpen, purchasingApi, type Orders } from "../purchasing/index.ts";
import { purchasing } from "../content/purchasing.ts";
import { settings } from "../content/settings.ts";
import { useAccess } from "../lib/access.ts";
import { useSaid } from "../lib/said.ts";
import { PanelWaits, WaitingFilters, WaitingAction } from "../lib/PanelWaits.tsx";
import { countryName } from "./country.ts";
import { AddSupplier } from "./SupplierForm.tsx";
import { OpsLink } from "../frame/Shell.tsx";
import { supplierPath } from "../route.ts";
import { suppliersApi, type Suppliers as SupplierList } from "./suppliers-api.ts";
import styles from "./suppliers.module.css";
import { STATE_TONES } from "../lib/state-tones.ts";

const copy = settings.suppliers;
const score = purchasing.scorecard;

const loadSuppliers = () => suppliersApi.suppliers();

type Supplier = SupplierList["suppliers"][number];

const whereOf = (row: Supplier) => copy.countryCurrency(countryName(row.country), row.currency);

type Score = Success<paths["/api/supplier-scorecard"]["get"]>["suppliers"][number];

/** How many of a supplier's orders are open, and how many of those are late. */
interface Open {
  readonly open: number;
  readonly late: number;
}

/**
 * What the list says of each supplier beyond its own record, by its ID: its scores over the scorecard's window, and its
 * open orders. Null where the read did not come or the caller may not make it, its columns then left out.
 */
interface Reads {
  readonly scores: ReadonlyMap<string, Score> | null;
  readonly open: ReadonlyMap<string, Open> | null;
}

function openBySupplier(orders: Orders["orders"]): ReadonlyMap<string, Open> {
  const bySupplier = Map.groupBy(orders.filter(isOpen), (order) => order.supplier_id);
  return new Map([...bySupplier].map(([id, its]) => [id, { open: its.length, late: its.filter(isLate).length }]));
}

/** Both reads, each a gap in its cells until it comes. */
function useReads(): Reads {
  const access = useAccess();
  const mayScore = access.mayCall("GET /api/supplier-scorecard");
  const mayOrders = access.mayCall("GET /api/purchase-orders");
  const [scores, setScores] = useState<Reads["scores"]>(new Map());
  const [open, setOpen] = useState<Reads["open"]>(new Map());
  useEffect(() => {
    if (!mayScore) return;
    void purchasingApi.scorecard().then((answer) => {
      setScores(answer.ok ? new Map(answer.body.suppliers.map((each) => [each.supplier_id, each])) : null);
    });
  }, [mayScore]);
  useEffect(() => {
    if (!mayOrders) return;
    void purchasingApi.orders().then((answer) => {
      setOpen(answer.ok ? openBySupplier(answer.body.orders) : null);
    });
  }, [mayOrders]);
  return useMemo(
    () => ({ scores: mayScore ? scores : null, open: mayOrders ? open : null }),
    [mayScore, scores, mayOrders, open],
  );
}

const unpricedIn = (row: Supplier): number => row.items.filter((item) => item.unit_price === null).length;

const [, , onTime, lead, failed, damaged, claims] = score.columns;

/** As the table narrows, what arrived damaged and the claims won stand beneath what failed its check, then the terms
 * beneath the name, then how long orders take there too. */
const LESS_READ = "early";
const TERMS = "first";
const LEAD = "second";

const scoreColumns = (scores: ReadonlyMap<string, Score>): readonly Column<Supplier>[] => [
  { label: onTime, sort: (row) => scores.get(row.id)?.on_time_in_full_percent ?? -1, figure: true, width: "count" },
  {
    label: lead,
    sort: (row) => scores.get(row.id)?.lead_days ?? -1,
    figure: true,
    width: "amount",
    givesWay: LEAD,
  },
  { label: failed, sort: (row) => scores.get(row.id)?.failed_check_percent ?? -1, figure: true, width: "count" },
  {
    label: damaged,
    sort: (row) => scores.get(row.id)?.damaged_percent ?? -1,
    figure: true,
    width: "count",
    givesWay: LESS_READ,
  },
  {
    label: claims,
    sort: (row) => scores.get(row.id)?.claims_accepted ?? -1,
    figure: true,
    width: "count",
    givesWay: LESS_READ,
  },
];

/** Every column sorts; those bought from are narrowed by where they are too, which stands beneath the name. */
const columnsOf = ({ scores, open }: Reads, narrows: boolean): readonly Column<Supplier>[] => [
  { label: copy.columns.supplier, sort: (row) => row.name },
  ...(narrows ? [{ label: copy.columns.country, choice: whereOf, beneath: true }] : []),
  { label: copy.columns.items, sort: (row) => row.items.length, figure: true, width: "amount" },
  ...(open === null
    ? []
    : [
        {
          label: copy.columns.openOrders,
          sort: (row: Supplier) => open.get(row.id)?.open ?? 0,
          figure: true,
          width: "amount" as const,
        },
      ]),
  ...(scores === null ? [] : scoreColumns(scores)),
  { label: copy.columns.terms, sort: (row) => row.payment_terms_days, figure: true, width: "count", givesWay: TERMS },
];

/** A figure, or a gap for none, after its badge where some of what it counts needs something. */
function Counted({ count, badge, tone }: { count: number; badge: string | null; tone: BadgeTone }) {
  return (
    <td className={FIGURE}>
      <span className={styles.withBadge}>
        {badge !== null && <Badge tone={tone}>{badge}</Badge>}
        {count === 0 ? <NoValue /> : count}
      </span>
    </td>
  );
}

/** A score, or a gap where there is nothing to measure yet. */
const orNone = (line: string) => (line === "" ? <NoValue /> : line);

const leadOf = (its: Score | undefined): string => score.days(its?.lead_days ?? null, its?.promised_days ?? null);

function ScoreCells({ its }: { its: Score | undefined }) {
  const won = orNone(score.claims(its?.claims_accepted ?? 0, its?.claims_settled ?? 0));
  const percent = (value: number | undefined | null) => orNone(score.percent(value ?? null));
  return (
    <>
      <td className={FIGURE}>{percent(its?.on_time_in_full_percent)}</td>
      <td className={classes(FIGURE, givesWay(LEAD))}>{orNone(leadOf(its))}</td>
      <td className={FIGURE}>
        {percent(its?.failed_check_percent)}
        <CellDetail once={LESS_READ} name={damaged}>
          {percent(its?.damaged_percent)}
        </CellDetail>
        <CellDetail once={LESS_READ} name={claims}>
          {won}
        </CellDetail>
      </td>
      <td className={classes(FIGURE, givesWay(LESS_READ))}>{percent(its?.damaged_percent)}</td>
      <td className={classes(FIGURE, givesWay(LESS_READ))}>{won}</td>
    </>
  );
}

function SupplierRow({ row, reads }: { row: Supplier; reads: Reads }) {
  const unpriced = unpricedIn(row);
  const { open, late } = reads.open?.get(row.id) ?? { open: 0, late: 0 };
  const took = leadOf(reads.scores?.get(row.id));
  return (
    <tr>
      <RowHead>
        <OpsLink className={textLinkLook({ compact: true })} to={supplierPath(row.id)}>
          {row.name}
        </OpsLink>
        <CellDetail>{whereOf(row)}</CellDetail>
        <CellDetail once={TERMS} name={copy.columns.terms}>
          {copy.terms(row.payment_terms_days)}
        </CellDetail>
        {took !== "" && (
          <CellDetail once={LEAD} name={lead}>
            {took}
          </CellDetail>
        )}
      </RowHead>
      <Counted
        count={row.items.length}
        badge={unpriced === 0 ? null : copy.noPrice(unpriced)}
        tone={STATE_TONES.offer.unpriced}
      />
      {reads.open !== null && (
        <Counted count={open} badge={late === 0 ? null : copy.late(late)} tone={STATE_TONES.order.late} />
      )}
      {reads.scores !== null && <ScoreCells its={reads.scores.get(row.id)} />}
      <td className={classes(FIGURE, givesWay(TERMS))}>{copy.terms(row.payment_terms_days)}</td>
    </tr>
  );
}

/** A supplier's line on a phone: where it is, its items, its open orders, and its on-time share where it has one. */
function metaOf(row: Supplier, reads: Reads): string {
  const unpriced = unpricedIn(row);
  const orders = reads.open?.get(row.id);
  const percent = reads.scores?.get(row.id)?.on_time_in_full_percent ?? null;
  const items = row.items.length === 0 ? null : copy.itemsMeta(row.items.length);
  return dotted(
    whereOf(row),
    items === null || unpriced === 0 ? items : `${items},\u00a0${copy.noPrice(unpriced)}`,
    orders === undefined
      ? null
      : `${copy.openMeta(orders.open)}${orders.late === 0 ? "" : `,\u00a0${copy.late(orders.late)}`}`,
    percent === null ? null : copy.onTimeMeta(percent),
  );
}

/** The rule down a phone's row: red for an order past its day, amber for an item with no price. */
function ruleOf(supplier: Supplier, reads: Reads): RuleTone | undefined {
  if ((reads.open?.get(supplier.id)?.late ?? 0) > 0) return "error";
  return unpricedIn(supplier) > 0 ? STATE_TONES.offer.unpriced : undefined;
}

/** Suppliers a row each; those bought from are searched and narrowed, the few retired are not. */
function SupplierTable(props: { id: string; rows: readonly Supplier[]; reads: Reads; narrows: boolean }) {
  const { reads, narrows } = props;
  const columns = useMemo(() => columnsOf(reads, narrows), [reads, narrows]);
  const view = useTableView(props.rows, columns, narrows ? { search: (row) => row.name } : {});
  const phone = useIsPhone();
  if (phone) {
    return (
      <>
        <Narrowing view={view} label={copy.find} />
        <ViewRows
          rows={view.shown}
          label={copy.title}
          row={(supplier) => ({
            key: supplier.id,
            title: supplier.name,
            meta: metaOf(supplier, reads),
            end: copy.terms(supplier.payment_terms_days),
            to: supplierPath(supplier.id),
            rule: ruleOf(supplier, reads),
          })}
        />
        <TableEnd view={view} />
      </>
    );
  }
  return (
    <>
      <Narrowing view={view} label={copy.find} />
      <TableScroll labelledBy={props.id}>
        <Table>
          <thead>
            <tr>
              <SortHeads view={view} />
            </tr>
          </thead>
          <tbody>
            {view.shown.map((supplier) => (
              <SupplierRow key={supplier.id} row={supplier} reads={reads} />
            ))}
          </tbody>
        </Table>
      </TableScroll>
      <TableEnd view={view} />
    </>
  );
}

export function Suppliers() {
  const [loaded, retry, setSuppliers] = useLoad(loadSuppliers);
  const reads = useReads();
  const [said, say] = useSaid();
  const mayAdd = useAccess().mayCall("POST /api/suppliers");

  if (loaded.state !== "loaded") {
    return (
      <Panel titleId="suppliers" title={copy.title}>
        <WaitingAction loaded={loaded} label={copy.form.addTitle} may={mayAdd} />
        <WaitingFilters columns={columnsOf(reads, true)} label={copy.find} searches />
        <PanelWaits loaded={loaded} onRetry={retry} />
      </Panel>
    );
  }
  const active = loaded.value.suppliers.filter((each) => each.retired_at === null);
  const retired = loaded.value.suppliers.filter((each) => each.retired_at !== null);

  return (
    <>
      <PageActions>
        {mayAdd && (
          <DrawerButton variant="primary" label={copy.form.addTitle}>
            {(close) => (
              <AddSupplier
                onAdded={(next) => {
                  setSuppliers(next);
                  say(copy.added);
                  close();
                }}
                onCancel={close}
              />
            )}
          </DrawerButton>
        )}
      </PageActions>
      <Panel titleId="suppliers" title={copy.title}>
        {loaded.value.suppliers.length === 0 && <EmptyState look="panel" line={copy.none} />}
        {active.length > 0 && reads.scores !== null && <Note>{score.note}</Note>}
        {active.length > 0 && <SupplierTable id="suppliers" rows={active} reads={reads} narrows />}
        {said !== null && <Toast key={said.nth}>{said.words}</Toast>}
      </Panel>
      {retired.length > 0 && (
        <Apart id="suppliers-retired" title={copy.retiredTitle} count={retired.length}>
          <SupplierTable id="suppliers-retired" rows={retired} reads={reads} narrows={false} />
        </Apart>
      )}
    </>
  );
}
