// Settings · Calls · Library: what the AI calls answer from, each item with its role and when it was last checked
// (docs/decisions/0454-the-call-library.md). An item opens in the right drawer, and a file is added there.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Apart } from "@maneman/ui/Apart";
import { Badge } from "@maneman/ui/Badge";
import { Button } from "@maneman/ui/Button";
import { EmptyState } from "@maneman/ui/EmptyState";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { Icon } from "@maneman/ui/Icon";
import { ViewRows } from "@maneman/ui/ListRow";
import { Panel } from "@maneman/ui/Panel";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { Table, TableScroll } from "@maneman/ui/Table";
import { TextButton } from "@maneman/ui/TextLink";
import { Toast } from "@maneman/ui/Toast";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { classes } from "@maneman/ui/classes";
import form from "@maneman/ui/forms.module.css";
import { useLoad } from "@maneman/ui/useLoad";
import { apiNow } from "@maneman/web-kit/clock";
import { todayInIndia } from "@maneman/web-kit/dates";
import { dotted, keptWhole } from "@maneman/web-kit/kept-whole";
import { useState } from "react";
import { library as copy } from "../content/library.ts";
import { PageActions } from "../frame/PageHead.tsx";
import { focusHead } from "../lib/focus-head.ts";
import { forgetLibraryItem, libraryItemAsked } from "../lib/library-item.ts";
import { useIsPhone } from "../lib/media.ts";
import { AddFile } from "./AddFile.tsx";
import { whoDid } from "./changing.ts";
import { ItemDrawer } from "./ItemDrawer.tsx";
import { libraryApi, type LibraryList, type Listed } from "./library-api.ts";
import styles from "./library.module.css";

const Due = () => <Badge tone="attention">{copy.due}</Badge>;

/** Who last checked an item and when, or retired it: "19 Dec, Neha Kapoor". */
function lastOf({ checked, retired }: Listed): string {
  const { by, at } = retired ?? checked;
  return keptWhole(copy.dayBy(at, todayInIndia(apiNow()), by === null ? copy.itself : whoDid(by)));
}

/** The same in a phone's line; nothing for our own, looked at by itself. */
function lastInLine(item: Listed): string | null {
  if (item.own) return null;
  return item.retired === null ? keptWhole(copy.checkedOn(item.checked.at, todayInIndia(apiNow()))) : lastOf(item);
}

const lastAt = ({ checked, retired }: Listed): string => (retired ?? checked).at;

/** A name longer than this has more of the table's width, so that a laptop shows it in two lines. */
const SHORT_NAME = 28;

/** Those due a check first, then our own, then the last checked, or retired, first. */
const inOrder = (items: readonly Listed[]): readonly Listed[] =>
  [...items].sort(
    (one, other) =>
      Number(other.due) - Number(one.due) ||
      Number(other.own) - Number(one.own) ||
      lastAt(other).localeCompare(lastAt(one)),
  );

interface RowsProps {
  readonly items: readonly Listed[];
  readonly labelledBy: string;
  readonly label: string;
  /** What the last column says: when each was last checked, or retired. */
  readonly last: string;
  /** The kinds of call, each a column of ticks; null for what is retired, which none uses. */
  readonly kinds: LibraryList["kinds"] | null;
  readonly onOpen: (id: string) => void;
}

/** Who uses an item, in a phone's line: "Every kind", "Demo booking", "3 kinds". */
function usersOf({ own, used_by: users }: Listed, kinds: LibraryList["kinds"]): string {
  if (own) return copy.uses.every;
  if (users.length === 0) return copy.uses.not;
  const [only] = kinds.filter(({ id }) => users.includes(id));
  return users.length === 1 && only !== undefined ? only.name : copy.uses.kinds(users.length);
}

function PhoneRows({ items, label, kinds, onOpen }: RowsProps) {
  return (
    <ViewRows
      rows={items}
      label={label}
      row={(item) => ({
        key: item.id,
        title: item.name,
        wrap: true,
        meta: dotted(copy.roles[item.role], kinds === null ? null : usersOf(item, kinds), lastInLine(item)),
        end: item.due ? <Due /> : undefined,
        label: copy.open(item.name),
        onClick: () => {
          onOpen(item.id);
        },
      })}
    />
  );
}

/** A tick under each kind that uses the item; one line across them where none does. */
function Ticks({ item, kinds }: { item: Listed; kinds: LibraryList["kinds"] }) {
  if (kinds.length === 0) return null;
  if (item.used_by.length === 0) {
    return (
      <td colSpan={kinds.length} className={styles.none}>
        {copy.uses.none}
      </td>
    );
  }
  return kinds.map(({ id }) => {
    const isUsed = item.used_by.includes(id);
    return (
      <td key={id} className={styles.tick}>
        {isUsed && <Icon d={ACTION_ICONS.check} size="sm" />}
        <VisuallyHidden>{isUsed ? copy.uses.used : copy.uses.not}</VisuallyHidden>
      </td>
    );
  });
}

function ItemTable({ items, labelledBy, last, kinds, onOpen }: RowsProps) {
  return (
    <TableScroll labelledBy={labelledBy}>
      <Table className={styles.items}>
        <thead>
          <tr>
            <th scope="col" className={styles.name}>
              {copy.columns.name}
            </th>
            <th scope="col" className={styles.role}>
              {copy.columns.role}
            </th>
            {kinds?.map(({ id, name }) => (
              <th key={id} scope="col" className={styles.tick}>
                {name}
              </th>
            ))}
            <th scope="col" className={classes(kinds !== null && styles.last)}>
              {last}
            </th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <tr key={item.id}>
              <th scope="row" className={styles.name}>
                <TextButton
                  compact
                  aria-label={copy.open(item.name)}
                  onClick={() => {
                    onOpen(item.id);
                  }}
                >
                  {item.name}
                </TextButton>
              </th>
              <td>{copy.roles[item.role]}</td>
              {kinds !== null && <Ticks item={item} kinds={kinds} />}
              <td>
                <span className={styles.checked}>
                  {lastOf(item)}
                  {item.due && <Due />}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </Table>
    </TableScroll>
  );
}

function Items(props: RowsProps) {
  const phone = useIsPhone();
  return phone ? <PhoneRows {...props} /> : <ItemTable {...props} />;
}

const ADDING = "add";

/** What is in the library, and what is retired, each in its order. */
const apart = (items: readonly Listed[]) => ({
  listed: inOrder(items.filter(({ retired }) => retired === null)),
  retired: inOrder(items.filter(({ retired }) => retired !== null)),
});

const hasLong = ({ items }: LibraryList): boolean => items.some(({ name }) => name.length > SHORT_NAME);

const AddDrawer = (props: Parameters<typeof AddFile>[0]) => (
  <FormDrawer title={copy.add} onClose={props.onCancel}>
    <AddFile {...props} />
  </FormDrawer>
);

function Library({ list }: { list: LibraryList }) {
  /** An item's ID, first the one the address asks for, or ADDING. */
  const [open, setOpen] = useState(libraryItemAsked);
  const [toast, setToast] = useState({ times: 0, words: "" });
  const close = () => {
    setOpen(null);
    forgetLibraryItem();
  };
  const done = (words: string) => {
    close();
    setToast(({ times }) => ({ times: times + 1, words }));
    // One retired or brought back has left the row it was opened from.
    focusHead();
  };
  const { listed, retired } = apart(list.items);
  const opened = list.items.find(({ id }) => id === open);
  return (
    <div className={classes(form.screen, hasLong(list) && styles.long)}>
      {list.may_add && (
        <PageActions>
          <Button
            variant="primary"
            size="small"
            icon={ACTION_ICONS.plus}
            onClick={() => {
              setOpen(ADDING);
            }}
          >
            {copy.add}
          </Button>
        </PageActions>
      )}
      <Panel titleId="library" title={copy.title} titleHidden>
        {listed.length === 0 ? (
          <EmptyState look="panel" line={copy.none} />
        ) : (
          <Items
            items={listed}
            labelledBy="library"
            label={copy.title}
            last={copy.columns.checked}
            kinds={list.kinds}
            onOpen={setOpen}
          />
        )}
      </Panel>
      {retired.length > 0 && (
        <Apart id="library-retired" title={copy.retiredTitle} count={retired.length}>
          <Items
            items={retired}
            labelledBy="library-retired"
            label={copy.retiredTitle}
            last={copy.columns.retired}
            kinds={null}
            onOpen={setOpen}
          />
        </Apart>
      )}
      {toast.times > 0 && <Toast key={toast.times}>{toast.words}</Toast>}
      {open === ADDING && (
        <AddDrawer
          list={list}
          onAdded={() => {
            done(copy.added);
          }}
          onCancel={close}
          onOpen={setOpen}
        />
      )}
      {opened !== undefined && (
        <ItemDrawer
          key={opened.id}
          listed={opened}
          others={{ items: list.items, onOpen: setOpen }}
          seesPrices={list.sees_prices}
          onDone={done}
          onClose={close}
        />
      )}
    </div>
  );
}

export function LibraryScreen() {
  const [loaded, retry] = useLoad(libraryApi.items);
  if (loaded.state === "loading") return <PanelLoading />;
  if (loaded.state === "failed") return <PanelFailed onRetry={retry} requestId={loaded.requestId} />;
  return <Library list={loaded.value} />;
}
