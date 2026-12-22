// The hair patch a person wears, first at the right of their page (docs/decisions/0425-clients-who-wear-their-own-hair-patch.md):
// its brand and type, when it was fitted and is due to be replaced, and its services, the same of theirs and of ours.
// Theirs has the day we call about it too, and is said in a drawer: marking them, and Change in the card's head
// (./PatchFields.tsx). Ours is read from its piece.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { DescriptionList } from "@maneman/ui/DescriptionList";
import { EmptyState } from "@maneman/ui/EmptyState";
import { Checkbox } from "@maneman/ui/Field";
import { CancelButton } from "@maneman/ui/CancelButton";
import { FormActions } from "@maneman/ui/FormActions";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { Note } from "@maneman/ui/Note";
import { Panel } from "@maneman/ui/Panel";
import { Refused } from "@maneman/ui/Refusal";
import { SubmitButton } from "@maneman/ui/SubmitButton";
import { TextButton } from "@maneman/ui/TextLink";
import { Toast } from "@maneman/ui/Toast";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { boxError, type Failure } from "@maneman/web-kit/refusal";
import { longDate, shortMonth } from "@maneman/web-kit/dates";
import form from "@maneman/ui/forms.module.css";
import { classes } from "@maneman/ui/classes";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { typeOfBase } from "@rules/config/patch-kinds.ts";
import type { ClientRecord } from "../api.ts";
import { currentPatch as copy } from "../content/current-patch.ts";
import { useAccess } from "../lib/access.ts";
import { clientsApi } from "./clients-api.ts";
import styles from "./clients.module.css";
import { PATCH_BOXES, PatchFields, usePatchAsked } from "./PatchFields.tsx";

type Current = NonNullable<ClientRecord["current_patch"]>;

/** Its rows: the rest only where one is worn, and the day we call, or that they asked us not to. */
function rowsOf(current: Current) {
  const { patch, call_on: callOn, calls_stopped: aboutIt, no_contact: atAll } = current;
  const stopped = aboutIt || atAll;
  if (patch === null) return [];
  const month = (value: string | null) => (value === null ? copy.notKnown : shortMonth(value));
  const day = (value: string | null) => (value === null ? copy.notKnown : longDate(value));
  return [
    ...(patch.kind === "none" ? [] : [{ term: copy.brand, details: patch.brand ?? copy.notKnown }]),
    { term: copy.kind, details: copy.kinds[patch.kind] },
    ...(patch.kind === "none"
      ? []
      : [
          { term: copy.fitted, details: month(patch.fitted_month) },
          { term: copy.ends, details: month(patch.ends_month) },
          { term: copy.lastService, details: day(current.last_service_on) },
          { term: copy.nextService, details: day(current.next_service_on) },
        ]),
    ...(stopped && patch.kind !== "none" ? [{ term: copy.call, details: copy.stopped }] : []),
    ...(callOn === null ? [] : [{ term: copy.call, details: longDate(callOn) }]),
  ];
}

/** Ours, from its piece: a fit recorded with none says so. */
export function OurPatch({ patch, every }: { patch: NonNullable<ClientRecord["our_patch"]>; every: ReactNode }) {
  const recorded = (value: string | null) => (value === null ? copy.notRecorded : longDate(value));
  return (
    <Panel titleId="current-patch" title={copy.title}>
      <DescriptionList
        layout="ends"
        className={styles.patchRows}
        items={[
          { term: copy.brand, details: copy.ours },
          { term: copy.kind, details: patch.base === null ? copy.notRecorded : typeOfBase(patch.base) },
          { term: copy.fitted, details: recorded(patch.fitted_on) },
          { term: copy.ends, details: recorded(patch.due_on) },
          {
            term: copy.lastService,
            details: patch.last_service_on === null ? copy.noneYet : longDate(patch.last_service_on),
          },
          { term: copy.nextService, details: recorded(patch.next_service_on) },
        ]}
      />
      {every}
    </Panel>
  );
}

function PatchForm(props: {
  clientId: string;
  current: Current;
  /** They are marked here, rather than what is recorded changed. */
  marking: boolean;
  onSaved: (current: Current) => void;
  onCancel: () => void;
}) {
  const { months_worn: months, service_days: serviceDays } = props.current;
  const asked = usePatchAsked(props.current.patch, { months, serviceDays });
  const saveWords = props.marking ? copy.mark : copy.save;
  const [stopped, setStopped] = useState(props.current.calls_stopped);
  const [failed, setFailed] = useState<Failure | null>(null);
  const [busy, once] = useOneAtATime();
  const save = () =>
    once(async () => {
      const { said, parts } = asked;
      if (said === null) return;
      if (parts.length > 0) {
        setFailed({ code: "invalid_request", fields: [...parts] });
        return;
      }
      setFailed(null);
      const answer = await clientsApi.setCurrentPatch(props.clientId, { ...said, calls_stopped: stopped });
      if (answer.ok) props.onSaved(answer.body);
      else setFailed(answer);
    });
  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <div className={form.fields}>
        <PatchFields
          asked={asked}
          busy={busy}
          onlyWorn={props.marking}
          refused={(box) => boxError(copy.errors, failed, box)}
        />
        {asked.worn && !props.marking && (
          <div className={form.wide}>
            <Checkbox
              label={copy.stop}
              // Asked of every contact, it is not this patch's to take back.
              checked={stopped || props.current.no_contact}
              disabled={busy || props.current.no_contact}
              onChange={({ target }) => {
                setStopped(target.checked);
              }}
            />
          </div>
        )}
        {props.marking && asked.worn && props.current.welcome !== null && (
          <div className={classes(form.wide, styles.patchNote)}>
            <Note>{copy.welcome[props.current.welcome]}</Note>
          </div>
        )}
      </div>
      <FormActions>
        <SubmitButton busy={busy} disabled={asked.kind === ""}>
          {busy ? copy.saving : saveWords}
        </SubmitButton>
        <CancelButton disabled={busy} onClick={props.onCancel} />
      </FormActions>
      <Refused failed={failed} errors={copy.errors} boxes={PATCH_BOXES} />
    </form>
  );
}

export function CurrentPatch({
  clientId,
  current,
  every,
  onSaved,
}: {
  clientId: string;
  current: Current;
  /** How often they are serviced, beneath the rows of one worn (./ServiceEveryRow.tsx). */
  every: ReactNode;
  onSaved: (current: Current) => void;
}) {
  const [changing, setChanging] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const marking = current.patch === null;
  const mayChange = useAccess().mayCall("POST /api/clients/{id}/current-patch");
  // Once the drawer is gone, as marking them puts Change in the place of the button that opened it.
  const wasOpen = useRef(false);
  useEffect(() => {
    if (wasOpen.current && !changing) opener.current?.focus();
    wasOpen.current = changing;
  }, [changing]);
  const close = () => {
    setChanging(false);
  };
  const rows = rowsOf(current);
  const open = () => {
    setSaved(null);
    setChanging(true);
  };
  return (
    <Panel
      titleId="current-patch"
      title={copy.title}
      actions={
        mayChange &&
        !marking && (
          <TextButton icon={ACTION_ICONS.pencil} compact ref={opener} onClick={open}>
            {copy.change}
          </TextButton>
        )
      }
    >
      {changing && (
        <FormDrawer title={marking ? copy.mark : copy.title} onClose={close}>
          <PatchForm
            clientId={clientId}
            current={current}
            marking={marking}
            onSaved={(now) => {
              const welcomed = current.welcome === "goes" && now.patch?.kind !== "none";
              onSaved(now);
              setSaved(welcomed ? copy.welcomed : copy.saved);
              close();
            }}
            onCancel={close}
          />
        </FormDrawer>
      )}
      {rows.length === 0 ? (
        <>
          <EmptyState look="line" line={copy.none} />
          {mayChange && (
            <div className={styles.patchMark}>
              <Button variant="outline" size="control" ref={opener} onClick={open}>
                {copy.mark}
              </Button>
            </div>
          )}
        </>
      ) : (
        <>
          <DescriptionList layout="ends" className={styles.patchRows} items={rows} />
          {current.patch?.kind !== "none" && every}
        </>
      )}
      {saved !== null && <Toast>{saved}</Toast>}
    </Panel>
  );
}
