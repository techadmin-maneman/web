// Tabs: a row of words on one line, the current one over a line of its own; what does not fit scrolls sideways.
// Where each is a page, they are links the app draws with its own link component, given a tab's look:
//
//   <Tabs label={copy.tabs}>
//     <OpsLink className={TAB} to={path} current={chosen}>{name}<TabCount count={7} /></OpsLink>
//   </Tabs>
//
// Where they change what is shown in place, they are tabs, and what they show is their panel:
//
//   <TabList name="views" label={copy.views} tabs={[["open", "Open"], ["done", "Done"]]} value={view} onChange={setView} />
//   <TabPanel name="views" tab={view}>…</TabPanel>

import { quantity } from "@maneman/web-kit/figures";
import { useRef, type KeyboardEvent, type ReactNode } from "react";
import { classes } from "./classes.ts";
import { typeLook } from "./type.ts";
import { useRadioKeys } from "./useRadioKeys.ts";
import { useTabRow } from "./useTabRow.ts";
import styles from "./tabs.module.css";

/** One tab's look; the current one carries aria-current="page". */
export const TAB = typeLook("card", styles.tab);

export function Tabs({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  const row = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  useTabRow(row, list);
  return (
    <nav className={classes(styles.tabs, className)} aria-label={label}>
      <div ref={row} className={styles.row}>
        <div ref={list} className={styles.list}>
          {children}
        </div>
      </div>
    </nav>
  );
}

/**
 * How many a tab holds, after its name: "Visits 7". Null while it is not known: the room of two figures is kept, so no
 * tab beside it moves as it comes.
 */
export function TabCount({ count, waits = false }: { readonly count: number | null; readonly waits?: boolean }) {
  return (
    <span className={typeLook("secondary", classes(styles.count, waits && styles.waits))}>
      {count !== null && quantity(count)}
    </span>
  );
}

/** Never a space, which parts one id from the next: a tab may be a city's name. */
const tabId = (name: string, tab: string): string => `${name}-tab-${tab.replaceAll(" ", "-")}`;
const panelId = (name: string): string => `${name}-panel`;

export function TabList<T extends string>({
  name,
  label,
  tabs,
  value,
  onChange,
  className,
}: {
  /** Ties each tab to its panel (TabPanel): one name for each row on a page. */
  readonly name: string;
  readonly label: string;
  readonly tabs: readonly (readonly [T, ReactNode])[];
  readonly value: T;
  readonly onChange: (tab: T) => void;
  readonly className?: string | undefined;
}) {
  const row = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const { ref, onKeyDown } = useRadioKeys(list, "tab", "aria-selected");
  const keys = {
    ref,
    // Up and down scroll the page, as ever.
    onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => {
      if (event.key !== "ArrowUp" && event.key !== "ArrowDown") onKeyDown(event);
    },
  };
  useTabRow(row, list);
  return (
    <div className={classes(styles.tabs, className)}>
      <div ref={row} className={styles.row}>
        <div {...keys} className={styles.list} role="tablist" aria-label={label}>
          {tabs.map(([tab, words]) => (
            <button
              key={tab}
              type="button"
              role="tab"
              id={tabId(name, tab)}
              className={classes(TAB, styles.button)}
              aria-selected={tab === value}
              aria-controls={tab === value ? panelId(name) : undefined}
              onClick={() => {
                onChange(tab);
              }}
            >
              {words}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

/** What the tab chosen shows. One kept on the page while another is shown is `hidden`. */
export function TabPanel({
  name,
  tab,
  hidden = false,
  className,
  children,
}: {
  readonly name: string;
  /** The tab it is shown by. */
  readonly tab: string;
  readonly hidden?: boolean;
  readonly className?: string | undefined;
  readonly children: ReactNode;
}) {
  return (
    <div
      role="tabpanel"
      id={hidden ? undefined : panelId(name)}
      className={className}
      aria-labelledby={tabId(name, tab)}
      hidden={hidden}
    >
      {children}
    </div>
  );
}
