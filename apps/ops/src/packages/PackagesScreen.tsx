// Settings · Packages (docs/decisions/0211-packages.md): every package as a row, each part's price a column of its own,
// what a first fit comes to and what it leaves us; a row opens its record in the drawer beside the list, where each
// value changes in a step, and a new one is added in a drawer of its own.
// Every write answers every package as it stands, so the page follows.

import { DrawerButton } from "@maneman/ui/DrawerButton";
import { Drawer } from "@maneman/ui/Drawer";
import { DrawerStep } from "@maneman/ui/DrawerStep";
import { Notice } from "@maneman/ui/Notice";
import { PageActions, useHeaderSub } from "../frame/PageHead.tsx";
import { EmptyState } from "@maneman/ui/EmptyState";
import { Panel } from "@maneman/ui/Panel";
import { classes } from "@maneman/ui/classes";
import { columnWidth, type ColumnWidth, FIGURE, RowHead, RowOpener, Table, TableScroll } from "@maneman/ui/Table";
import { ToggleButton } from "@maneman/ui/ToggleButton";
import { ToggleGroup } from "@maneman/ui/ToggleGroup";
import { useLoad } from "@maneman/ui/useLoad";
import { quantity } from "@maneman/web-kit/figures";
import { useState, type ReactNode } from "react";
import { Badge } from "@maneman/ui/Badge";
import { priceText } from "../prices/index.ts";
import { packagesCopy as copy } from "../content/packages.ts";
import { useAccess } from "../lib/access.ts";
import { PanelWaits, WaitingAction } from "../lib/PanelWaits.tsx";
import form from "@maneman/ui/forms.module.css";
import { AddHairSystem } from "./AddHairSystem.tsx";
import { AddPackage, type AddedPackage, type PackageBounds } from "./AddPackage.tsx";
import { PackageRecord } from "./PackageRecord.tsx";
import { packagesApi, type Package, type Packages, type ProductCost } from "./packages-api.ts";
import { pricesApi } from "../prices/index.ts";
import { rupees } from "@maneman/web-kit/money";
import { cheapestHairSystem, firstFitCost, firstFitMargin } from "./package-figures.ts";
import styles from "./packages.module.css";
import { NoValue } from "@maneman/ui/NoValue";
import { say } from "@maneman/ui/say";
import { SAID } from "@maneman/ui/words";
import { plainDay } from "@maneman/web-kit/plain-date";
import { STATE_TONES } from "../lib/state-tones.ts";

/** The packages' columns by what each holds: the package's name and state, its clients, and its prices and margin. */
const WIDTHS: Readonly<Record<keyof typeof copy.columns, ColumnWidth | undefined>> = {
  name: undefined,
  clients: "count",
  hairSystem: "amount",
  service: "amount",
  firstFit: "amount",
  replacement: "amount",
  cost: "amount",
  margin: "amount",
  status: "state",
};

const loadPackages = () => packagesApi.packages();
const loadCosts = () => pricesApi.standardCosts();

const VIEWS = ["current", "retired", "all"] as const;
type View = (typeof VIEWS)[number];

const isRetired = (each: Package, today: string) => each.retired_date !== null && each.retired_date <= today;

/** The packages a view shows: those sold or still to be, those retired, or every one. */
function inView({ packages, today }: Packages, view: View): readonly Package[] {
  return view === "all" ? packages : packages.filter((each) => isRetired(each, today) === (view === "retired"));
}

/** The views over the list, a chip each with how many it holds, every one in sight. */
function ViewChoice(props: {
  readonly packages: Packages;
  readonly view: View;
  readonly onView: (view: View) => void;
}) {
  return (
    <ToggleGroup className={styles.views} label={copy.views.label}>
      {VIEWS.map((each) => (
        <ToggleButton
          key={each}
          pressed={props.view === each}
          count={inView(props.packages, each).length}
          onClick={() => {
            props.onView(each);
          }}
        >
          {copy.views[each]}
        </ToggleButton>
      ))}
    </ToggleGroup>
  );
}

/** Where a package stands today: on sale, not yet priced, retiring from a day, or retired. */
function statusOf(each: Package, today: string) {
  if (isRetired(each, today)) return <Badge tone={STATE_TONES.offer.off}>{copy.status.retired}</Badge>;
  if (each.retired_date !== null) {
    return <Badge tone={STATE_TONES.offer.retiring}>{copy.status.retiring(plainDay(each.retired_date))}</Badge>;
  }
  return each.offered ? (
    <Badge tone={STATE_TONES.offer.on}>{copy.status.sold}</Badge>
  ) : (
    <Badge tone={STATE_TONES.offer.unpriced}>{copy.status.unpriced}</Badge>
  );
}

/** A price not set yet, in the colour of the row's "Not priced", as the redesign writes it. */
const NOT_PRICED = <span className={styles.unpriced}>{copy.unpriced}</span>;

/** A price in its column, or that it has none yet. */
const priceOrNot = (price: Parameters<typeof priceText>[0] | null | undefined) =>
  price === null || price === undefined ? NOT_PRICED : priceText(price);

/** One package's figures, a column each. */
function PackageFigures({ each, costs }: { readonly each: Package; readonly costs: readonly ProductCost[] }) {
  const cost = firstFitCost(each, costs);
  const margin = firstFitMargin(each, cost);
  return (
    <>
      <td className={FIGURE}>{priceOrNot(cheapestHairSystem(each)?.price)}</td>
      <td>
        {each.service.price === null
          ? NOT_PRICED
          : copy.serviceEvery(priceText(each.service.price), each.service.every_days)}
      </td>
      <td className={FIGURE}>{priceOrNot(each.first_fit.from)}</td>
      <td>{copy.replacementAfter(each.replacement.after_months)}</td>
      <td className={FIGURE}>{cost === null ? <NoValue /> : rupees(cost)}</td>
      <td className={FIGURE}>{margin === null ? <NoValue /> : rupees(margin)}</td>
    </>
  );
}

/** Beneath the list, in a notice, but for the retired: the packages not yet sold, for want of a priced hair system. */
function Unsellable(props: { readonly packages: Packages; readonly view: View }) {
  const names = inView(props.packages, "current")
    .filter((each) => !each.offered)
    .map((each) => each.name);
  return names.length === 0 || props.view === "retired" ? null : (
    <Notice tone="warning">{copy.unsellable(names)}</Notice>
  );
}

function PackageList(props: {
  readonly packages: Packages;
  readonly view: View;
  readonly costs: readonly ProductCost[];
  readonly onOpen: (code: string) => void;
}) {
  const { today } = props.packages;
  const packages = inView(props.packages, props.view);
  if (props.packages.packages.length === 0) return <EmptyState look="panel" line={copy.none} />;
  if (packages.length === 0) return <EmptyState look="panel" line={copy.noneShown} />;
  return (
    <TableScroll labelledBy="packages-title">
      <Table>
        <thead>
          <tr>
            {Object.entries(copy.columns).map(([key, column]) => (
              <th
                key={key}
                scope="col"
                className={classes(
                  (copy.figureColumns as readonly string[]).includes(key) ? FIGURE : undefined,
                  columnWidth(WIDTHS[key as keyof typeof copy.columns]),
                )}
              >
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {packages.map((each) => (
            <tr key={each.code}>
              <RowHead>
                <RowOpener
                  aria-label={copy.open(each.name)}
                  onOpen={() => {
                    props.onOpen(each.code);
                  }}
                >
                  {each.name}
                </RowOpener>
              </RowHead>
              <td className={FIGURE}>{quantity(each.active_clients)}</td>
              <PackageFigures each={each} costs={props.costs} />
              <td>{statusOf(each, today)}</td>
            </tr>
          ))}
        </tbody>
      </Table>
    </TableScroll>
  );
}

/** Add a package, from the page's head, in a drawer of its own; its record opens once it is added. */
function NewPackage(props: {
  readonly today: string;
  readonly bounds: PackageBounds;
  readonly onAdded: (added: AddedPackage) => void;
}) {
  return (
    <PageActions>
      <DrawerButton variant="primary" label={copy.add}>
        {(close) => (
          <AddPackage
            today={props.today}
            bounds={props.bounds}
            onAdded={(added) => {
              close();
              props.onAdded(added);
              say({ words: SAID.added });
            }}
            onCancel={close}
          />
        )}
      </DrawerButton>
    </PageActions>
  );
}

/** A package's record, in the drawer beside the list. */
function OpenPackage(props: {
  readonly packages: Packages;
  readonly chosen: Package;
  readonly costs: { readonly shown: readonly ProductCost[]; readonly onCosts: (costs: readonly ProductCost[]) => void };
  readonly onChanged: (body: Packages) => void;
  readonly refresh: () => Promise<void>;
  readonly onClose: () => void;
  /** Why the package just added is missing a setting; null for none. */
  readonly said: string | null;
  readonly unpriced: string | null;
  readonly onAddHairSystem: () => void;
  /** The step a hair system is added in, while it is. */
  readonly children: ReactNode;
}) {
  return (
    <Drawer title={props.chosen.name} onClose={props.onClose}>
      <PackageRecord
        key={props.chosen.code}
        packages={props.packages}
        chosen={props.chosen}
        onChanged={props.onChanged}
        refresh={props.refresh}
        onGone={props.onClose}
        costs={props.costs.shown}
        onCosts={props.costs.onCosts}
        onAddHairSystem={props.onAddHairSystem}
        said={props.said}
        unpriced={props.unpriced}
      />
      {props.children}
    </Drawer>
  );
}

/**
 * Add a hair system, in a step of its package's drawer. Closed with why its price was refused, or null once it is
 * added; with nothing once put aside.
 */
function AddingHairSystem(props: {
  readonly product: string;
  readonly today: string;
  readonly onClose: (refused?: string | null) => void;
}) {
  const back = () => {
    props.onClose();
  };
  return (
    <DrawerStep title={copy.hairSystems.addTitle} onBack={back}>
      <AddHairSystem
        product={props.product}
        today={props.today}
        mayPrice={useAccess().mayCall("POST /api/prices")}
        onAdded={(refused) => {
          props.onClose(refused);
          say({ words: SAID.added });
          return Promise.resolve();
        }}
        onCancel={back}
      />
    </DrawerStep>
  );
}

/** What each product costs us, none while it is read, and as a change to one answered. */
function useCosts() {
  const [loaded, , setCosts] = useLoad(loadCosts);
  return {
    shown: loaded.state === "loaded" ? loaded.value.products : [],
    onCosts: (products: readonly ProductCost[]) => {
      setCosts({ products: [...products] });
    },
  };
}

export function PackagesScreen() {
  const [loaded, retry, setShown, reread] = useLoad(loadPackages);
  const [view, setView] = useState<View>("current");
  const [open, setOpen] = useState<string | null>(null);
  // Whether a hair system is being added to the package open.
  const [adding, setAdding] = useState(false);
  // Why the hair system just added has no price, said beneath the package's list.
  const [unpriced, setUnpriced] = useState<string | null>(null);
  // Why a package just added is missing a setting, said at the top of its record.
  const [addSaid, setAddSaid] = useState<string | null>(null);
  /** A package's drawer opened, or none: what the last one said goes with it. */
  const show = (code: string | null) => {
    setUnpriced(null);
    setAddSaid(null);
    setOpen(code);
  };
  const access = useAccess();
  const mayAdd = access.mayCall("POST /api/packages");
  const current = loaded.state === "loaded" ? loaded.value : null;
  const costs = useCosts();
  useHeaderSub(copy.inclusive);

  if (loaded.state !== "loaded") {
    return (
      <Panel titleId="packages-title" title={copy.title}>
        <WaitingAction loaded={loaded} label={copy.add} may={mayAdd} />
        <PanelWaits loaded={loaded} onRetry={retry} />
      </Panel>
    );
  }
  if (current === null) return null;
  const opened = current.packages.find((each) => each.code === open);
  return (
    <div className={form.screen}>
      {mayAdd && (
        <NewPackage
          today={current.today}
          bounds={current}
          onAdded={(added) => {
            setShown(added.packages);
            show(added.code);
            setAddSaid(added.said);
          }}
        />
      )}
      <Panel titleId="packages-title" title={copy.title} count={inView(current, view).length}>
        {current.packages.length > 0 && <ViewChoice packages={current} view={view} onView={setView} />}
        <PackageList packages={current} view={view} costs={costs.shown} onOpen={show} />
      </Panel>
      <Unsellable packages={current} view={view} />
      {opened !== undefined && (
        <OpenPackage
          packages={current}
          chosen={opened}
          costs={costs}
          onChanged={setShown}
          refresh={reread}
          onClose={() => {
            show(null);
          }}
          said={addSaid}
          unpriced={unpriced}
          onAddHairSystem={() => {
            setUnpriced(null);
            setAdding(true);
          }}
        >
          {adding && (
            <AddingHairSystem
              product={opened.code}
              today={current.today}
              onClose={(refused) => {
                setAdding(false);
                if (refused !== undefined) {
                  setUnpriced(refused);
                  void reread();
                }
              }}
            />
          )}
        </OpenPackage>
      )}
    </div>
  );
}
