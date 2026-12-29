// One supplier's page, as a client's is laid out (../clients/ClientScreen.tsx): its name, standing and facts in the
// head with Call and New order; tabs of its items, orders and claims; and beside them, or beneath on a phone, the last
// twelve months at a glance and its record's details, each changed where it reads.

import { EmptyState } from "@maneman/ui/EmptyState";
import { VERBS } from "@maneman/brand/action-icons";
import { ButtonLink } from "@maneman/ui/Button";
import { DrawerButton } from "@maneman/ui/DrawerButton";
import { Stack } from "@maneman/ui/Layout";
import { NoValue } from "@maneman/ui/NoValue";
import { Note } from "@maneman/ui/Note";
import { PageTitle } from "@maneman/ui/PageHeader";
import { Panel } from "@maneman/ui/Panel";
import { StatTile, StatTiles } from "@maneman/ui/StatTile";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { Tabs, TAB, TAB_COUNT } from "@maneman/ui/Tabs";
import { Toast } from "@maneman/ui/Toast";
import { failedRequestId, useLoad, type Loaded } from "@maneman/ui/useLoad";
import type { Success } from "@maneman/web-kit/api";
import { useCallback, useMemo } from "react";
import type { paths } from "../api-schema.ts";
import { clients } from "../content.ts";
import { purchasing as po } from "../content/purchasing.ts";
import { settings } from "../content/settings.ts";
import { PageActions, PageAside, useRecordHead, useRecordTitle, type RecordHead } from "../frame/PageHead.tsx";
import { OpsLink } from "../frame/Shell.tsx";
import { notPermitted, useAccess } from "../lib/access.ts";
import { phoneWords } from "../lib/phone.ts";
import { useSaid } from "../lib/said.ts";
import {
  DraftOrder,
  OrdersTable,
  purchasingApi,
  SupplierClaimsTable,
  type Orders,
  type SupplierClaims,
} from "../purchasing/index.ts";
import { SUPPLIER_TABS, supplierPath, type SupplierTab } from "../route.ts";
import { countryName } from "./country.ts";
import { SupplierItems } from "./SupplierItems.tsx";
import { SupplierRecord } from "./SupplierRecord.tsx";
import { suppliersApi, type Supplier, type Suppliers } from "./suppliers-api.ts";
import styles from "./supplier-screen.module.css";
import { STATE_TONES } from "../lib/state-tones.ts";

const copy = settings.suppliers;
type Scores = Success<paths["/api/supplier-scorecard"]["get"]>;
type Score = Scores["suppliers"][number];

const loadSuppliers = () => suppliersApi.suppliers();
const loadScores = () => purchasingApi.scorecard();

/** Active or retired, as its record's Status row reads; then where it is, its contact and its terms. */
function headOf(supplier: Supplier): RecordHead {
  return {
    badges: [
      supplier.retired_at === null
        ? { words: copy.active, tone: STATE_TONES.offer.on }
        : { words: copy.retired, tone: STATE_TONES.offer.off },
    ],
    facts: [
      copy.countryCurrency(countryName(supplier.country), supplier.currency),
      ...(supplier.contact_name === null ? [] : [supplier.contact_name]),
      ...(supplier.contact_phone === null ? [] : [phoneWords(supplier.contact_phone)]),
      ...(supplier.contact_email === null ? [] : [supplier.contact_email]),
      copy.termsFact(copy.terms(supplier.payment_terms_days)),
    ],
  };
}

/**
 * The supplier's name, standing and facts as the page's head, with Call and New order at its right. New order stands
 * from the start; its drawer waits for the orders read, or offers Try again where it was refused.
 */
function SupplierHead(props: { supplier: Supplier; orders: Loaded<Orders>; retry: () => void }) {
  const { supplier } = props;
  useRecordTitle(supplier.name);
  useRecordHead(useMemo(() => headOf(supplier), [supplier]));
  const mayDraft = useAccess().mayCall("POST /api/purchase-orders");
  const [said, say] = useSaid();
  return (
    <PageActions>
      {supplier.contact_phone !== null && (
        <ButtonLink variant="secondary" href={`tel:${supplier.contact_phone}`} icon={VERBS.call}>
          {clients.head.call}
        </ButtonLink>
      )}
      {mayDraft && supplier.retired_at === null && (
        <DrawerButton variant="primary" label={po.draft.title}>
          {(close) => (
            <Read loaded={props.orders} retry={props.retry}>
              {(orders) => (
                <DraftOrder
                  orders={orders}
                  chosen={supplier.id}
                  onDrafted={(_, words) => {
                    // The answer lists every supplier's orders: this page's are read again, the new one among them.
                    props.retry();
                    say(words);
                    close();
                  }}
                />
              )}
            </Read>
          )}
        </DrawerButton>
      )}
      {said !== null && <Toast key={said.nth}>{said.words}</Toast>}
    </PageActions>
  );
}

/** The scorecard's figures for this supplier over the last twelve months; a gap where it has none. */
function Glance({ score }: { score: Score | undefined }) {
  const [, orders, onTime, lead, , , claims] = po.scorecard.columns;
  const orNull = (line: string) => (line === "" ? null : line);
  const figures = [
    { label: orders, value: score === undefined ? null : String(score.orders) },
    { label: onTime, value: score === undefined ? null : orNull(po.scorecard.percent(score.on_time_in_full_percent)) },
    {
      label: lead,
      value: score === undefined ? null : orNull(po.scorecard.days(score.lead_days, score.promised_days)),
    },
    {
      label: claims,
      value: score === undefined ? null : orNull(po.scorecard.claims(score.claims_accepted, score.claims_settled)),
    },
  ];
  return (
    <Panel titleId="supplier-glance" title={clients.glance.title}>
      <StatTiles size="small">
        {figures.map(({ label, value }) => (
          <StatTile key={label} size="small" label={label} value={value ?? <NoValue />} />
        ))}
      </StatTiles>
      <Note>{po.scorecard.note}</Note>
    </Panel>
  );
}

/** A tab's read: its loading blocks, its refusal with Try again, or what it lists. */
function Read<T>(props: { loaded: Loaded<T>; retry: () => void; children: (value: T) => React.ReactNode }) {
  if (props.loaded.state === "loading") return <PanelLoading />;
  if (props.loaded.state === "failed") {
    return <PanelFailed onRetry={props.retry} requestId={failedRequestId(props.loaded)} />;
  }
  return props.children(props.loaded.value);
}

interface PageProps {
  readonly supplier: Supplier;
  readonly suppliers: Suppliers;
  readonly tab: SupplierTab;
  readonly onSaved: (suppliers: Suppliers) => void;
}

/** Its orders and claims, read for this supplier alone, each tab's count once read. */
function useHistory(supplierId: string) {
  const access = useAccess();
  const readsOrders = access.mayCall("GET /api/purchase-orders");
  const readsClaims = access.mayCall("GET /api/supplier-claims");
  const loadOrders = useCallback(() => purchasingApi.orders({ supplier: supplierId }), [supplierId]);
  const loadClaims = useCallback(() => purchasingApi.claims({ supplier: supplierId }), [supplierId]);
  const [orders, retryOrders, , rereadOrders] = useLoad(
    readsOrders ? loadOrders : notPermitted<Orders>,
    `orders ${supplierId}`,
  );
  const [claims, retryClaims] = useLoad(
    readsClaims ? loadClaims : notPermitted<SupplierClaims>,
    `claims ${supplierId}`,
  );
  return { readsOrders, readsClaims, orders, retryOrders, rereadOrders, claims, retryClaims };
}

/** The tab open: its items, or its orders or claims as Purchasing lists them, without a Supplier column. */
function TabBody(props: PageProps & { history: ReturnType<typeof useHistory> }) {
  const { history } = props;
  if (props.tab === "orders") {
    return (
      <Read loaded={history.orders} retry={history.retryOrders}>
        {(orders) => (
          <Panel titleId="supplier-orders" title={copy.tabs.orders} count={orders.orders.length}>
            <OrdersTable orders={orders} opener={null} labelledBy="supplier-orders" />
          </Panel>
        )}
      </Read>
    );
  }
  if (props.tab === "claims") {
    return (
      <Read loaded={history.claims} retry={history.retryClaims}>
        {(claims) => (
          <Panel titleId="supplier-claims" title={copy.tabs.claims} count={claims.claims.length}>
            <SupplierClaimsTable claims={claims} labelledBy="supplier-claims" />
          </Panel>
        )}
      </Read>
    );
  }
  return <SupplierItems supplier={props.supplier} suppliers={props.suppliers} onSaved={props.onSaved} />;
}

function SupplierPage({ supplier, suppliers, tab, onSaved: setSuppliers }: PageProps) {
  const history = useHistory(supplier.id);
  // New order drafts from the orders read's own list of this supplier's items: it is read again as they change.
  const onSaved = (next: Suppliers) => {
    setSuppliers(next);
    void history.rereadOrders();
  };
  const readsScores = useAccess().mayCall("GET /api/supplier-scorecard");
  const [scores] = useLoad(readsScores ? loadScores : notPermitted<Scores>);
  const tabs = SUPPLIER_TABS.filter(
    (each) => (each !== "orders" || history.readsOrders) && (each !== "claims" || history.readsClaims),
  );
  const counts: Partial<Record<SupplierTab, number>> = {
    items: supplier.items.length,
    ...(history.orders.state === "loaded" ? { orders: history.orders.value.orders.length } : {}),
    ...(history.claims.state === "loaded" ? { claims: history.claims.value.claims.length } : {}),
  };
  const shown = tabs.includes(tab) ? tab : "items";
  return (
    <div className={styles.page}>
      <SupplierHead supplier={supplier} orders={history.orders} retry={history.retryOrders} />
      <div className={styles.main}>
        <div className={styles.tabsRoom}>
          <Tabs label={supplier.name} className={styles.tabs}>
            {tabs.map((each) => (
              <OpsLink key={each} className={TAB} to={supplierPath(supplier.id, each)} current={each === shown}>
                {copy.tabs[each]}
                {counts[each] !== undefined && <span className={TAB_COUNT}>{counts[each]}</span>}
              </OpsLink>
            ))}
          </Tabs>
        </div>
        <PageTitle.Provider value={copy.tabs[shown]}>
          <Stack>
            <TabBody {...{ supplier, suppliers, onSaved, history }} tab={shown} />
          </Stack>
        </PageTitle.Provider>
      </div>
      <PageAside>
        <aside className={styles.aside} aria-label={supplier.name}>
          {readsScores && (
            <Glance
              score={
                scores.state === "loaded"
                  ? scores.value.suppliers.find((each) => each.supplier_id === supplier.id)
                  : undefined
              }
            />
          )}
          <Panel titleId="supplier-details" title={copy.details}>
            <SupplierRecord supplier={supplier} onSaved={onSaved} />
          </Panel>
        </aside>
      </PageAside>
    </div>
  );
}

/** A link that names no supplier. */
function NoSupplier() {
  return <EmptyState look="next" line={copy.missing} action={<OpsLink to="/suppliers">{copy.find}</OpsLink>} />;
}

export function SupplierScreen({ supplierId, tab }: { supplierId: string; tab: SupplierTab }) {
  const [loaded, retry, setSuppliers] = useLoad(loadSuppliers);
  if (loaded.state === "loading") return <PanelLoading shape="page" />;
  if (loaded.state === "failed") return <PanelFailed onRetry={retry} requestId={failedRequestId(loaded)} />;
  const supplier = loaded.value.suppliers.find((each) => each.id === supplierId);
  if (supplier === undefined) return <NoSupplier />;
  return <SupplierPage supplier={supplier} suppliers={loaded.value} tab={tab} onSaved={setSuppliers} />;
}
