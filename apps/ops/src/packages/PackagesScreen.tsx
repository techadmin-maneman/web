// Settings · Packages (docs/decisions/0211-packages.md): every package as a row, each part's price a column of its own,
// what a first fit comes to and what it leaves us; a row opens its record in the drawer beside the list, where each
// value changes in place (docs/decisions/0212-editing-in-place.md), and a new one is added in a drawer of its own.
// Every write answers every package as it stands, so the page follows.

import { DrawerButton } from "@maneman/ui/DrawerButton";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Notice } from "@maneman/ui/Notice";
import { PageActions, useHeaderSub } from "../frame/PageHead.tsx";
import { EmptyState } from "@maneman/ui/EmptyState";
import { Panel } from "@maneman/ui/Panel";
import { classes } from "@maneman/ui/classes";
import { columnWidth, type ColumnWidth, FIGURE, Table, TableScroll } from "@maneman/ui/Table";
import { TextButton } from "@maneman/ui/TextLink";
import { ToggleButton } from "@maneman/ui/ToggleButton";
import { useLoad } from "@maneman/ui/useLoad";
import { shortDate } from "@maneman/web-kit/dates";
import { quantity } from "@maneman/web-kit/figures";
import { useState } from "react";
import { Badge } from "@maneman/ui/Badge";
import { RowHead } from "@maneman/ui/RowHead";
import { priceText } from "../prices/index.ts";
import { packagesCopy as copy } from "../content/packages.ts";
import { useAccess } from "../lib/access.ts";
import { PanelLoading, PanelFailed } from "@maneman/ui/States";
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
    <div className={styles.views} role="radiogroup" aria-label={copy.views.label}>
      {VIEWS.map((each) => (
        <ToggleButton
          key={each}
          asRadio
          filled
          pressed={props.view === each}
          count={inView(props.packages, each).length}
          onClick={() => {
            props.onView(each);
          }}
        >
          {copy.views[each]}
        </ToggleButton>
      ))}
    </div>
  );
}

/** Where a package stands today: on sale, not yet priced, retiring from a day, or retired. */
function statusOf(each: Package, today: string) {
  if (isRetired(each, today)) return <Badge tone="neutral">{copy.status.retired}</Badge>;
  if (each.retired_date !== null) {
    return <Badge tone="warning">{copy.status.retiring(shortDate(each.retired_date))}</Badge>;
  }
  return each.offered ? (
    <Badge tone="done">{copy.status.sold}</Badge>
  ) : (
    <Badge tone="attention">{copy.status.unpriced}</Badge>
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
      <td className={FIGURE}>
        {each.service.price === null
          ? NOT_PRICED
          : copy.serviceEvery(priceText(each.service.price), each.service.every_days)}
      </td>
      <td className={FIGURE}>{priceOrNot(each.first_fit.from)}</td>
      <td className={FIGURE}>{copy.replacementAfter(each.replacement.after_months)}</td>
      <td className={FIGURE}>{cost === null ? <NoValue /> : rupees(cost)}</td>
      <td className={FIGURE}>{margin === null ? <NoValue /> : rupees(margin)}</td>
    </>
  );
}

/** Beneath the list, in a notice, but for the retired: the packages not yet sold, for want of a priced hair system. */
function Unsellable(props: { readonly packages: Packages; readonly view: View }) {
  useHeaderSub(copy.inclusive);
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
                <TextButton
                  compact
                  aria-label={copy.open(each.name)}
                  onClick={() => {
                    props.onOpen(each.code);
                  }}
                >
                  {each.name}
                </TextButton>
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
      <DrawerButton icon={ACTION_ICONS.plus} primary label={copy.add}>
        {(close) => (
          <AddPackage
            today={props.today}
            bounds={props.bounds}
            onAdded={(added) => {
              close();
              props.onAdded(added);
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
}) {
  return (
    <FormDrawer title={props.chosen.name} onClose={props.onClose}>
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
    </FormDrawer>
  );
}

/**
 * Add a hair system, in a drawer of its own in its package's place. Closed with why its price was refused, or null
 * once it is added; with nothing once put aside.
 */
function AddingHairSystem(props: {
  readonly product: string;
  readonly today: string;
  readonly onClose: (refused?: string | null) => void;
}) {
  return (
    <FormDrawer
      title={copy.hairSystems.addTitle}
      onClose={() => {
        props.onClose();
      }}
    >
      <AddHairSystem
        product={props.product}
        today={props.today}
        mayPrice={useAccess().mayCall("POST /api/prices")}
        onAdded={(refused) => {
          props.onClose(refused);
          return Promise.resolve();
        }}
        onCancel={() => {
          props.onClose();
        }}
      />
    </FormDrawer>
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
  const [loaded, retry, setShown] = useLoad(loadPackages);
  const [view, setView] = useState<View>("current");
  const [open, setOpen] = useState<string | null>(null);
  // The package a hair system is being added to, in a drawer of its own in the package's place.
  const [addingTo, setAddingTo] = useState<string | null>(null);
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
  const refresh = async () => {
    const answer = await loadPackages();
    if (answer.ok) setShown(answer.body);
  };

  if (loaded.state === "loading") return <PanelLoading />;
  if (loaded.state === "failed") return <PanelFailed onRetry={retry} requestId={loaded.requestId} />;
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
      {opened !== undefined && addingTo === null && (
        <OpenPackage
          packages={current}
          chosen={opened}
          costs={costs}
          onChanged={setShown}
          refresh={refresh}
          onClose={() => {
            show(null);
          }}
          said={addSaid}
          unpriced={unpriced}
          onAddHairSystem={() => {
            setUnpriced(null);
            setAddingTo(opened.code);
          }}
        />
      )}
      {addingTo !== null && (
        <AddingHairSystem
          product={addingTo}
          today={current.today}
          onClose={(refused) => {
            setAddingTo(null);
            if (refused !== undefined) {
              setUnpriced(refused);
              void refresh();
            }
          }}
        />
      )}
    </div>
  );
}
