// Admin · Staff: who may use the console and for what, whether that is enforced yet, and the service tokens let
// in. No board draws it, so it is laid out as the other Settings panels are. A person's row opens their record beside
// the list (docs/decisions/0212-editing-in-place.md). The API narrows the list to the places its viewer may see, and
// refuses a change beyond their own.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { EmptyState } from "@maneman/ui/EmptyState";
import { Toast } from "@maneman/ui/Toast";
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
import { useAccess, useRolesDecide, whoami } from "../lib/access.ts";
import { AccessSwitch } from "./AccessSwitch.tsx";
import { AddForm } from "@maneman/ui/AddForm";
import { DeleteAction } from "@maneman/ui/DeleteAction";
import { whoWords } from "../lib/who.ts";
import { Failed, PanelLoading, PanelFailed } from "@maneman/ui/States";
import { grantWords } from "../lib/grants.ts";
import { AddPerson } from "./StaffForm.tsx";
import { StaffRecord } from "./StaffRecord.tsx";
import { rolesLine, StaffRoles } from "./StaffRoles.tsx";
import { rolesApi } from "../roles/index.ts";
import { roles } from "../content/roles.ts";
import form from "@maneman/ui/forms.module.css";
import styles from "./staff.module.css";
import { staffApi } from "./staff-api.ts";
import { FormDrawer } from "@maneman/ui/FormDrawer";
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
  const rolesDecide = useRolesDecide();
  const onWords = rolesDecide ? words.onRoles : words.on;
  const starting = rolesDecide ? { ...words.starting, warning: words.starting.warningRoles } : words.starting;
  const { set_by: setBy, set_at: setAt } = staff.enforced;
  return (
    <Panel titleId="staff-enforcement" title={words.title}>
      <Note>{on ? onWords : words.off}</Note>
      {setBy !== null && setAt !== null && <Note>{words.setBy(whoWords(setBy), longDate(setAt))}</Note>}
      {staff.may_run_access && (
        <div className={form.recordFoot}>
          <DeleteAction
            icon={on ? ACTION_ICONS.powerOff : ACTION_ICONS.power}
            key={String(on)}
            name={copy.title}
            tone={on ? "danger" : "primary"}
            words={on ? words.stopping : starting}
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

/** Each person by their sign-in email, the way their record opens, with their access and roles. */
const accessOf = (person: Person) => person.grants.map(grantWords).join(" ") || copy.noAccess;
const rolesOf = (person: Person) => (person.roles === null ? "" : person.roles || roles.person.noneShort);

const COLUMNS: readonly Column<Person>[] = [
  { label: copy.columns.person, sort: (person) => person.email },
  { label: copy.columns.access, sort: accessOf },
  { label: copy.columns.roles, sort: rolesOf },
];

function PeopleTable({ people, onOpen }: { people: readonly Person[]; onOpen: (email: string) => void }) {
  const view = useTableView(people, COLUMNS, {
    search: (person) => `${person.email} ${accessOf(person)} ${person.roles ?? ""}`,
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
            meta: (
              <>
                <span className={styles.metaLine}>
                  {person.grants.length === 0 ? copy.noAccess : person.grants.map(grantWords).join(" · ")}
                </span>
                {person.roles !== null && <span className={styles.metaLine}>{roles.person.line(rolesOf(person))}</span>}
              </>
            ),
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
              <td>
                {each.grants.length === 0
                  ? copy.noAccess
                  : each.grants.map((grant) => (
                      <span className={styles.grantLine} key={grantWords(grant)}>
                        {grantWords(grant)}
                      </span>
                    ))}
              </td>
              <td>{rolesOf(each)}</td>
            </tr>
          ))}
        </tbody>
      </Table>
      <TableEnd view={view} />
    </>
  );
}

/** A person's record beside the list: their grants, then their roles and what those let them see. */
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
    <FormDrawer title={person.email} onClose={props.onClose}>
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
      </StaffRecord>
    </FormDrawer>
  );
}

/** The roles did not come: said once, with a way to read them again, rather than nobody holding any. */
function RolesFailed({ retry }: { retry: () => void }) {
  return <Failed message={roles.person.failed} retry={roles.person.retry} onRetry={retry} />;
}

function People({ staff, onChanged, book, rolesFailed, onRoles }: PanelProps & RolesProps) {
  /** The e-mail of the person open, or null. */
  const [open, setOpen] = useState<string | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const mayGrant = useAccess().mayCall("POST /api/staff");
  const person = staff.people.find((each) => each.email === open) ?? null;
  const listed = staff.people.map((each) => ({ ...each, roles: book === null ? null : rolesLine(book, each.email) }));
  const opening = (email: string) => {
    setSaid(null);
    setOpen(email);
  };

  return (
    <>
      <PageActions>
        {mayGrant && (
          <DrawerButton icon={ACTION_ICONS.userPlus} primary label={copy.add}>
            {(close) => (
              <AddPerson
                staff={staff}
                onAdded={(next) => {
                  onChanged(next);
                  setSaid(copy.saved);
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
        {staff.people.some((each) => each.active) ? (
          <PeopleTable people={listed.filter((each) => each.active)} onOpen={opening} />
        ) : (
          <EmptyState look="panel" line={copy.none} />
        )}
        {said !== null && <Toast>{said}</Toast>}
        {person !== null && (
          <PersonDrawer
            staff={staff}
            person={person}
            book={book}
            rolesFailed={rolesFailed}
            onChanged={onChanged}
            onRoles={onRoles}
            onClose={() => {
              setOpen(null);
            }}
            onRemoved={() => {
              setOpen(null);
              setSaid(copy.removed);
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
          <PeopleTable people={listed.filter((each) => !each.active)} onOpen={opening} />
        </Apart>
      )}
    </>
  );
}

interface TokenRowProps {
  readonly token: StaffToken;
  /** Whether the viewer may take it off: only a person with Admin · Manage nationally. */
  readonly removable: boolean;
  readonly onChanged: (staff: StaffList) => void;
}

function TokenRow({ token, removable, onChanged }: TokenRowProps) {
  const words = copy.tokens;
  return (
    <li className={form.rule}>
      <p className={form.period}>{token.label}</p>
      <p className={form.set}>{token.client_id}</p>
      <p className={form.set}>{words.addedBy(whoWords(token.added_by), longDate(token.added_at))}</p>
      {removable && (
        <DeleteAction
          icon={ACTION_ICONS.userX}
          name={token.label}
          words={words.removing}
          send={() => staffApi.removeServiceToken(token.client_id)}
          refusal={(code) => errorText(words.errors, { code })}
          onDeleted={onChanged}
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
          <DrawerButton icon={ACTION_ICONS.keyRound} label={words.addTitle}>
            {(close) => (
              <TokenForm
                onAdded={(next) => {
                  onChanged(next);
                  close();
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
        <ul className={form.rules}>
          {staff.service_tokens.map((token) => (
            <TokenRow key={token.client_id} token={token} removable={staff.may_run_access} onChanged={onChanged} />
          ))}
        </ul>
      )}
    </Panel>
  );
}

export function Staff() {
  const [loaded, retry] = useLoad(staffApi.staff);
  /** The page as the last change left it, so it follows a change without reading it again. */
  const [changed, setChanged] = useState<StaffList | null>(null);
  const [rolesLoaded, retryRoles] = useLoad(rolesApi.roles);
  const [rolesChanged, setRolesChanged] = useState<RolesBook | null>(null);
  const book = rolesChanged ?? (rolesLoaded.state === "loaded" ? rolesLoaded.value : null);
  const rolesFailed = book === null && rolesLoaded.state === "failed" ? retryRoles : null;

  if (loaded.state === "loading") return <PanelLoading />;
  if (loaded.state === "failed") return <PanelFailed onRetry={retry} requestId={loaded.requestId} />;
  const staff = changed ?? loaded.value;

  return (
    <>
      <Enforcement staff={staff} onChanged={setChanged} />
      {book !== null && <AccessSwitch staff={staff} book={book} />}
      <People staff={staff} onChanged={setChanged} book={book} rolesFailed={rolesFailed} onRoles={setRolesChanged} />
      <ServiceTokens staff={staff} onChanged={setChanged} />
    </>
  );
}
