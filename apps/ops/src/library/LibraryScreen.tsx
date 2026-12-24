// Settings · Calls · Library: what the AI calls answer from, each item with its role and when it was last checked
// (docs/decisions/0454-the-call-library.md). An item opens in the right drawer, and a file is added there.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Apart } from "@maneman/ui/Apart";
import { Badge } from "@maneman/ui/Badge";
import { Button } from "@maneman/ui/Button";
import { EmptyState } from "@maneman/ui/EmptyState";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { ViewRows } from "@maneman/ui/ListRow";
import { Panel } from "@maneman/ui/Panel";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { Table, TableScroll } from "@maneman/ui/Table";
import { TextButton } from "@maneman/ui/TextLink";
import { Toast } from "@maneman/ui/Toast";
import form from "@maneman/ui/forms.module.css";
import { useLoad } from "@maneman/ui/useLoad";
import { apiNow } from "@maneman/web-kit/clock";
import { todayInIndia } from "@maneman/web-kit/dates";
import { dotted } from "@maneman/web-kit/kept-whole";
import { useState } from "react";
import { library as copy } from "../content/library.ts";
import { PageActions } from "../frame/PageHead.tsx";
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
  return copy.dayBy(at, todayInIndia(apiNow()), by === null ? copy.itself : whoDid(by));
}

const lastAt = ({ checked, retired }: Listed): string => (retired ?? checked).at;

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
  readonly onOpen: (id: string) => void;
}

function PhoneRows({ items, label, onOpen }: RowsProps) {
  const today = todayInIndia(apiNow());
  return (
    <ViewRows
      rows={items}
      label={label}
      row={(item) => ({
        key: item.id,
        title: item.name,
        wrap: true,
        meta: dotted(
          copy.roles[item.role],
          item.own || item.retired !== null ? null : copy.checkedOn(item.checked.at, today),
        ),
        end: item.due ? <Due /> : undefined,
        label: copy.open(item.name),
        onClick: () => {
          onOpen(item.id);
        },
      })}
    />
  );
}

function ItemTable({ items, labelledBy, last, onOpen }: RowsProps) {
  return (
    <TableScroll labelledBy={labelledBy}>
      <Table fixed>
        <thead>
          <tr>
            <th scope="col">{copy.columns.name}</th>
            <th scope="col">{copy.columns.role}</th>
            <th scope="col">{last}</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <tr key={item.id}>
              <th scope="row">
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

function Library({ list }: { list: LibraryList }) {
  /** An item's ID, or ADDING. */
  const [open, setOpen] = useState<string | null>(null);
  const [toast, setToast] = useState({ times: 0, words: "" });
  const close = () => {
    setOpen(null);
  };
  const done = (words: string) => {
    close();
    setToast(({ times }) => ({ times: times + 1, words }));
  };
  const listed = inOrder(list.items.filter(({ retired }) => retired === null));
  const retired = inOrder(list.items.filter((item) => item.retired !== null));
  const opened = list.items.find(({ id }) => id === open);
  return (
    <div className={form.screen}>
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
          <Items items={listed} labelledBy="library" label={copy.title} last={copy.columns.checked} onOpen={setOpen} />
        )}
      </Panel>
      {retired.length > 0 && (
        <Apart id="library-retired" title={copy.retiredTitle} count={retired.length}>
          <Items
            items={retired}
            labelledBy="library-retired"
            label={copy.retiredTitle}
            last={copy.columns.retired}
            onOpen={setOpen}
          />
        </Apart>
      )}
      {toast.times > 0 && <Toast key={toast.times}>{toast.words}</Toast>}
      {open === ADDING && (
        <FormDrawer title={copy.add} onClose={close}>
          <AddFile
            list={list}
            onAdded={() => {
              done(copy.added);
            }}
            onCancel={close}
            onOpen={setOpen}
          />
        </FormDrawer>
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
