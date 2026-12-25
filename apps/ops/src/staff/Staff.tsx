// Admin · Staff: who may use the console and for what, whether that is enforced yet, and the service tokens let
// in. No board draws it, so it is laid out as the other Settings panels are. A person's row opens their record beside
// the list (docs/decisions/0212-editing-in-place.md). The API narrows the list to the places its viewer may see, and
// refuses a change beyond their own.

import { VERBS } from "@maneman/brand/action-icons";
import { EmptyState } from "@maneman/ui/EmptyState";
import { say } from "@maneman/ui/say";
import { SAID } from "@maneman/ui/words";
import { Apart } from "@maneman/ui/Apart";
import { PageActions } from "../frame/PageHead.tsx";
import { Field, TextInput } from "@maneman/ui/Field";
import { errorText } from "@maneman/web-kit/refusal";
import { Panel } from "@maneman/ui/Panel";
import { Note } from "@maneman/ui/Note";
import { Table } from "@maneman/ui/Table";
import { ViewRows } from "@maneman/ui/ListRow";
import { useIsPhone } from "../lib/media.ts";
import { Narrowing, SortHeads, TableEnd } from "@maneman/ui/TableTools";
import { useTableView, type Column } from "@maneman/ui/useTableView";
import { TextButton } from "@maneman/ui/TextLink";
import { useLoad } from "@maneman/ui/useLoad";
import { longDate } from "@maneman/web-kit/dates";
import { useState } from "react";
import { type RolesBook, type StaffList, type StaffPerson, type StaffToken } from "../api.ts";
import { settings } from "../content/settings.ts";
import { useAccess, whoami } from "../lib/access.ts";
import { AddForm } from "@maneman/ui/AddForm";
import { DeleteAction } from "@maneman/ui/DeleteAction";
import { whoWords } from "../lib/who.ts";
import { Failed, PanelLoading } from "@maneman/ui/States";
import { PanelWaits, WaitingFilters } from "../lib/PanelWaits.tsx";
import { AddPerson } from "./StaffForm.tsx";
import { StaffRecord } from "./StaffRecord.tsx";
import { rolesLine, StaffRoles } from "./StaffRoles.tsx";
import { rolesApi } from "../roles/index.ts";
import { roles } from "../content/roles.ts";
import { typeLook } from "@maneman/ui/type";
import form from "@maneman/ui/forms.module.css";
import { staffApi } from "./staff-api.ts";
import { Drawer } from "@maneman/ui/Drawer";
import { DrawerButton } from "@maneman/ui/DrawerButton";

const copy = settings.staff;

interface PanelProps {
  readonly staff: StaffList;
  readonly onChanged: (staff: StaffList) => void;
}

/** The roles book, where the viewer may read it, and what follows a role given or taken back. */
interface RolesProps {
  /** Null while it is read, or where the read failed. */
  readonly book: RolesBook | null;
  /** Where the read failed, how to read it again; null otherwise. */
  readonly rolesFailed: (() => void) | null;
  readonly onRoles: (book: RolesBook) => void;
}

function Enforcement({ staff, onChanged }: PanelProps) {
  const words = copy.enforcement;
  const on = staff.enforced.on;
  const { set_by: setBy, set_at: setAt } = staff.enforced;
  return (
    <Panel titleId="staff-enforcement" title={words.title}>
      <Note>{on ? words.on : words.off}</Note>
      {setBy !== null && setAt !== null && <Note>{words.setBy(whoWords(setBy), longDate(setAt))}</Note>}
      {staff.may_run_access && (
        <div className={form.recordFoot}>
          <DeleteAction
            icon={on ? VERBS.switchOff : VERBS.switchOn}
            key={String(on)}
            name={copy.title}
            tone={on ? "danger" : "primary"}
            words={on ? words.stopping : words.starting}
            typed={on ? words.typed : undefined}
            send={() => staffApi.setEnforcement(!on)}
            refusal={(code) => errorText(words.errors, { code })}
            onDeleted={onChanged}
          />
        </div>
      )}
    </Panel>
  );
}

/** A person on the list, with their roles in one line: null until the roles are in hand. */
type Person = StaffList["people"][number] & { readonly roles: string | null };

/** Each person by their sign-in email, the way their record opens, with their roles. */
const rolesOf = (person: Person) => (person.roles === null ? "" : person.roles || roles.person.noneShort);

const COLUMNS: readonly Column<Person>[] = [
  { label: copy.columns.person, sort: (person) => person.email },
  { label: copy.columns.roles, sort: rolesOf },
];

function PeopleTable({ people, onOpen }: { people: readonly Person[]; onOpen: (email: string) => void }) {
  const view = useTableView(people, COLUMNS, {
    search: (person) => `${person.email} ${person.roles ?? ""}`,
  });
  const phone = useIsPhone();
  if (phone) {
    return (
      <>
        <Narrowing view={view} label={copy.find} />
        <ViewRows
          rows={view.shown}
          label={copy.title}
          row={(person) => ({
            key: person.email,
            title: person.email,
            meta: person.roles === null ? undefined : roles.person.line(rolesOf(person)),
            label: copy.open(person.email),
            onClick: () => {
              onOpen(person.email);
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
          {view.shown.map((each) => (
            <tr key={each.email}>
              <th scope="row">
                <TextButton
                  compact
                  aria-label={copy.open(each.email)}
                  onClick={() => {
                    onOpen(each.email);
                  }}
                >
                  {each.email}
                </TextButton>
              </th>
              <td>{rolesOf(each)}</td>
            </tr>
          ))}
        </tbody>
      </Table>
      <TableEnd view={view} />
    </>
  );
}

/** A person's record beside the list: whether they are let in, then their roles and what those let them see. */
function PersonDrawer(
  props: PanelProps &
    RolesProps & { readonly person: StaffPerson; readonly onClose: () => void; readonly onRemoved: () => void },
) {
  const { staff, person, book } = props;
  const access = useAccess();
  const [me] = useLoad(whoami);
  // Nobody removes themselves: they would be locked out by their own hand.
  const mayRemove =
    access.mayCall("POST /api/staff/delete") &&
    me.state === "loaded" &&
    me.value.signed_in_as.toLowerCase() !== person.email;
  return (
    <Drawer title={person.email} onClose={props.onClose}>
      <StaffRecord
        staff={staff}
        person={person}
        mayChange={access.mayCall("POST /api/staff")}
        mayRemove={mayRemove}
        onSaved={props.onChanged}
        onRemoved={(next) => {
          props.onChanged(next);
          props.onRemoved();
        }}
      >
        {book !== null && (
          <StaffRoles
            book={book}
            staff={staff}
            person={person}
            mayGive={access.mayCall("POST /api/staff/roles")}
            partial={!staff.may_run_access}
            onChanged={props.onRoles}
          />
        )}
        {props.rolesFailed !== null && <RolesFailed retry={props.rolesFailed} />}
        {/* While the roles are read, their place holds its shape, so Remove does not move under a finger. */}
        {book === null && props.rolesFailed === null && <PanelLoading />}
      </StaffRecord>
    </Drawer>
  );
}

/** The roles did not come: said once, with a way to read them again, rather than nobody holding any. */
function RolesFailed({ retry }: { retry: () => void }) {
  return <Failed message={roles.person.failed} retry={roles.person.retry} onRetry={retry} />;
}

/**
 * The roles read again once a person is added: until a newer roles book arrives, however it comes (this read, a role
 * given or taken, the console's own read after a change, or Try again), nobody's are shown, rather than none for them.
 */
function useRolesReread(book: RolesBook | null, onRoles: (book: RolesBook) => void) {
  /** The book as it stood when the person was added, and whether reading it again failed. */
  const [stale, setStale] = useState<{ readonly book: RolesBook | null; readonly failed: boolean } | null>(null);
  const unread = stale !== null && stale.book === book;
  const readRoles = () => {
    setStale({ book, failed: false });
    void rolesApi.roles().then((answer) => {
      if (answer.ok) onRoles(answer.body);
      else setStale((was) => (was === null ? null : { ...was, failed: true }));
    });
  };
  return { shown: unread ? null : book, failed: unread && stale.failed, readRoles };
}

function People({ staff, onChanged, book, rolesFailed, onRoles }: PanelProps & RolesProps) {
  /** The e-mail of the person open, or null. */
  const [open, setOpen] = useState<string | null>(null);
  const mayAdd = useAccess().mayCall("POST /api/staff");
  const { shown, failed, readRoles } = useRolesReread(book, onRoles);
  const person = staff.people.find((each) => each.email === open) ?? null;
  const listed = staff.people.map((each) => ({ ...each, roles: shown === null ? null : rolesLine(shown, each.email) }));

  return (
    <>
      <PageActions>
        {mayAdd && book !== null && (
          <DrawerButton variant="primary" label={copy.add}>
            {(close) => (
              <AddPerson
                staff={staff}
                book={book}
                onAdded={(next) => {
                  onChanged(next);
                  readRoles();
                  say({ words: copy.saved });
                  close();
                }}
                onCancel={close}
              />
            )}
          </DrawerButton>
        )}
      </PageActions>
      <Panel titleId="staff-people" title={copy.title}>
        {rolesFailed !== null && <RolesFailed retry={rolesFailed} />}
        {rolesFailed === null && failed && <RolesFailed retry={readRoles} />}
        {staff.people.some((each) => each.active) ? (
          <PeopleTable people={listed.filter((each) => each.active)} onOpen={setOpen} />
        ) : (
          <EmptyState look="panel" line={copy.none} />
        )}
        {person !== null && (
          <PersonDrawer
            staff={staff}
            person={person}
            book={shown}
            rolesFailed={rolesFailed ?? (failed ? readRoles : null)}
            onChanged={onChanged}
            onRoles={onRoles}
            onClose={() => {
              setOpen(null);
            }}
            onRemoved={() => {
              setOpen(null);
              say({ words: copy.removed });
            }}
          />
        )}
      </Panel>
      {staff.people.some((each) => !each.active) && (
        <Apart
          id="staff-switched-off"
          title={copy.switchedOff}
          count={staff.people.filter((each) => !each.active).length}
        >
          <PeopleTable people={listed.filter((each) => !each.active)} onOpen={setOpen} />
        </Apart>
      )}
    </>
  );
}

interface TokenRowProps {
  readonly token: StaffToken;
  /** Whether the viewer may take it off: only a person with Settings · Team MANAGE given nationally. */
  readonly removable: boolean;
  readonly onRemoved: (staff: StaffList) => void;
}

function TokenRow({ token, removable, onRemoved }: TokenRowProps) {
  const words = copy.tokens;
  return (
    <li className={form.rule}>
      <p className={typeLook("section", form.period)}>{token.label}</p>
      <p className={typeLook("secondary", form.set)}>{token.client_id}</p>
      <p className={typeLook("secondary", form.set)}>
        {words.addedBy(whoWords(token.added_by), longDate(token.added_at))}
      </p>
      {removable && (
        <DeleteAction
          icon={VERBS.delete}
          name={token.label}
          words={words.removing}
          send={() => staffApi.removeServiceToken(token.client_id)}
          refusal={(code) => errorText(words.errors, { code })}
          onDeleted={onRemoved}
        />
      )}
    </li>
  );
}

function TokenForm({ onAdded, onCancel }: { onAdded: (staff: StaffList) => void; onCancel: () => void }) {
  const words = copy.tokens;
  const [clientId, setClientId] = useState("");
  const [label, setLabel] = useState("");
  return (
    <AddForm
      title={words.addTitle}
      words={copy.form}
      errors={words.errors}
      boxes={["client_id", "label"]}
      send={() => staffApi.addServiceToken({ client_id: clientId.trim(), label: label.trim() })}
      onAdded={onAdded}
      onCancel={onCancel}
    >
      <div className={form.fields}>
        <Field label={words.clientId} className={form.field} box="client_id">
          {(control) => (
            <TextInput
              {...control}
              width="area"
              autoComplete="off"
              maxLength={100}
              value={clientId}
              onChange={(event) => {
                setClientId(event.target.value);
              }}
            />
          )}
        </Field>
        <Field label={words.label} className={form.field} box="label">
          {(control) => (
            <TextInput
              {...control}
              width="area"
              maxLength={60}
              value={label}
              onChange={(event) => {
                setLabel(event.target.value);
              }}
            />
          )}
        </Field>
      </div>
    </AddForm>
  );
}

function ServiceTokens({ staff, onChanged }: PanelProps) {
  const words = copy.tokens;
  return (
    <Panel
      titleId="staff-tokens"
      title={words.title}
      actions={
        staff.may_run_access && (
          <DrawerButton icon={VERBS.add} label={words.addTitle}>
            {(close) => (
              <TokenForm
                onAdded={(next) => {
                  onChanged(next);
                  close();
                  say({ words: SAID.added });
                }}
                onCancel={close}
              />
            )}
          </DrawerButton>
        )
      }
    >
      {staff.service_tokens.length === 0 ? (
        <EmptyState look="panel" line={words.none} />
      ) : (
        <ul className={form.rules} data-table="">
          {staff.service_tokens.map((token) => (
            <TokenRow
              key={token.client_id}
              token={token}
              removable={staff.may_run_access}
              onRemoved={(next) => {
                onChanged(next);
                say({ words: SAID.removed });
              }}
            />
          ))}
        </ul>
      )}
    </Panel>
  );
}

export function Staff() {
  const [loaded, retry, changed] = useLoad(staffApi.staff);
  const [rolesLoaded, retryRoles, rolesChanged] = useLoad(rolesApi.roles);
  const book = rolesLoaded.state === "loaded" ? rolesLoaded.value : null;
  const rolesFailed = book === null && rolesLoaded.state === "failed" ? retryRoles : null;

  if (loaded.state !== "loaded") {
    return (
      <Panel titleId="staff-people" title={copy.title}>
        <WaitingFilters columns={COLUMNS} label={copy.find} searches />
        <PanelWaits loaded={loaded} onRetry={retry} people />
      </Panel>
    );
  }
  const staff = loaded.value;

  return (
    <>
      <Enforcement staff={staff} onChanged={changed} />
      <People staff={staff} onChanged={changed} book={book} rolesFailed={rolesFailed} onRoles={rolesChanged} />
      <ServiceTokens staff={staff} onChanged={changed} />
    </>
  );
}
