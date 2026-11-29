// Settings › Team › Roles (docs/decisions/0335-roles.md): the built-in roles and the business's own, each with how
// many hold it at the viewer's places. A row opens the role beside the list (docs/decisions/0212-editing-in-place.md);
// only a national Admin adds, copies, changes or deletes one. Grants decide until access switches to roles.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { DrawerButton } from "@maneman/ui/DrawerButton";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import form from "@maneman/ui/forms.module.css";
import { ViewRows } from "@maneman/ui/ListRow";
import { Note } from "@maneman/ui/Note";
import { Panel } from "@maneman/ui/Panel";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { Table } from "@maneman/ui/Table";
import { Narrowing, SortHeads, TableEnd } from "@maneman/ui/TableTools";
import { TextButton } from "@maneman/ui/TextLink";
import { Toast } from "@maneman/ui/Toast";
import { useLoad } from "@maneman/ui/useLoad";
import { useTableView, type Column } from "@maneman/ui/useTableView";
import { useState } from "react";
import type { RolesBook } from "../api.ts";
import { roles } from "../content/roles.ts";
import { PageActions } from "../frame/PageHead.tsx";
import { useRunsAccess } from "../lib/access.ts";
import { useIsPhone } from "../lib/media.ts";
import { RoleForm } from "./RoleForm.tsx";
import { holdersOf, RoleRecord, type RoleRow } from "./RoleRecord.tsx";
import { rolesApi } from "./roles-api.ts";

const copy = roles;

interface Listed extends RoleRow {
  readonly holders: readonly string[];
}

function rowsOf(book: RolesBook): Listed[] {
  const builtIn = book.built_in.map((role) => ({ ...role, id: role.key, builtIn: true }));
  const custom = book.custom.map((role) => ({ ...role, builtIn: false }));
  return [...builtIn, ...custom].map((role) => ({
    id: role.id,
    name: role.name,
    builtIn: role.builtIn,
    levels: role.levels,
    holders: holdersOf(book, role.id),
  }));
}

const kindOf = (role: Listed) => (role.builtIn ? copy.builtIn : copy.custom);
/** Who holds it, up to two by email, then how many more. */
const heldBy = (role: Listed) =>
  role.holders.length === 0 ? copy.nobody : copy.holders(role.holders.slice(0, 2).join(", "), role.holders.length - 2);

const COLUMNS: readonly Column<Listed>[] = [
  { label: copy.columns.role, sort: (role) => role.name },
  { label: copy.columns.kind, sort: kindOf },
  { label: copy.columns.holders, sort: (role) => role.holders.length },
];

function RolesTable({ rows, onOpen }: { rows: readonly Listed[]; onOpen: (id: string) => void }) {
  const view = useTableView(rows, COLUMNS, { search: (role) => role.name });
  const phone = useIsPhone();
  if (phone) {
    return (
      <>
        <Narrowing view={view} label={copy.find} />
        <ViewRows
          rows={view.shown}
          label={copy.title}
          row={(role) => ({
            key: role.id,
            title: role.name,
            meta: `${kindOf(role)} · ${heldBy(role)}`,
            label: copy.open(role.name),
            onClick: () => {
              onOpen(role.id);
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
      <Table>
        <thead>
          <tr>
            <SortHeads view={view} />
          </tr>
        </thead>
        <tbody>
          {view.shown.map((role) => (
            <tr key={role.id}>
              <th scope="row">
                <TextButton
                  compact
                  aria-label={copy.open(role.name)}
                  onClick={() => {
                    onOpen(role.id);
                  }}
                >
                  {role.name}
                </TextButton>
              </th>
              <td>{kindOf(role)}</td>
              <td>{heldBy(role)}</td>
            </tr>
          ))}
        </tbody>
      </Table>
      <TableEnd view={view} />
    </>
  );
}

/** The book once a role of the business's own is deleted, and taken back from whoever held it. */
const without = (book: RolesBook, id: string): RolesBook => ({
  ...book,
  custom: book.custom.filter((role) => role.id !== id),
  held: book.held.filter((each) => each.role !== id),
});

/** Add a role, in the page's head. */
function AddRole({ onAdded }: { onAdded: (book: RolesBook) => void }) {
  return (
    <PageActions>
      <DrawerButton icon={ACTION_ICONS.plus} primary label={copy.add}>
        {(close) => (
          <RoleForm
            onAdded={(next) => {
              onAdded(next);
              close();
            }}
            onCancel={close}
          />
        )}
      </DrawerButton>
    </PageActions>
  );
}

function RolesPanel(props: {
  readonly book: RolesBook;
  readonly onChanged: (book: RolesBook) => void;
  /** Read the book again, as a delete that found holders the page had not named asks. */
  readonly onStale: () => void;
}) {
  const { book, onChanged } = props;
  /** The role open, and whether it is being copied. */
  const [open, setOpen] = useState<{ id: string; copying: boolean } | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const mayShape = useRunsAccess();
  const rows = rowsOf(book);
  const role = rows.find((each) => each.id === open?.id) ?? null;
  const added = (next: RolesBook) => {
    onChanged(next);
    setSaid(copy.saved);
  };
  return (
    <>
      {mayShape && <AddRole onAdded={added} />}
      <Panel titleId="roles" title={copy.title}>
        <Note>{copy.notYet}</Note>
        <RolesTable
          rows={rows}
          onOpen={(id) => {
            setSaid(null);
            setOpen({ id, copying: false });
          }}
        />
        {said !== null && <Toast>{said}</Toast>}
        {role !== null && open !== null && (
          <FormDrawer
            title={open.copying ? copy.addTitle : role.name}
            onClose={() => {
              setOpen(null);
            }}
          >
            {open.copying ? (
              <RoleForm
                from={role}
                onAdded={(next) => {
                  added(next);
                  setOpen(null);
                }}
                onCancel={() => {
                  setOpen({ id: role.id, copying: false });
                }}
              />
            ) : (
              <RoleRecord
                book={book}
                role={role}
                mayShape={mayShape}
                onChanged={onChanged}
                onStale={props.onStale}
                onCopy={() => {
                  setOpen({ id: role.id, copying: true });
                }}
                onDeleted={() => {
                  onChanged(without(book, role.id));
                  setOpen(null);
                  setSaid(copy.deleted);
                }}
              />
            )}
          </FormDrawer>
        )}
      </Panel>
    </>
  );
}

export function Roles() {
  const [loaded, retry] = useLoad(rolesApi.roles);
  /** The page as the last change left it, so it follows a change without reading it again. */
  const [changed, setChanged] = useState<RolesBook | null>(null);
  if (loaded.state === "loading") return <PanelLoading />;
  if (loaded.state === "failed") return <PanelFailed onRetry={retry} requestId={loaded.requestId} />;
  return (
    <div className={form.screen}>
      <RolesPanel
        book={changed ?? loaded.value}
        onChanged={setChanged}
        onStale={() => {
          setChanged(null);
          retry();
        }}
      />
    </div>
  );
}
