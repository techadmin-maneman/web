// The patch a person wears that we did not supply, first at the right of their page until we have fitted them
// (docs/decisions/0407-the-patch-they-wear.md): its type, when it was fitted and ends, and the day we call about it.
// Change, in the card's head, opens a drawer (./PatchFields.tsx).

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { DescriptionList } from "@maneman/ui/DescriptionList";
import { EmptyState } from "@maneman/ui/EmptyState";
import { Checkbox } from "@maneman/ui/Field";
import { CancelButton } from "@maneman/ui/CancelButton";
import { FormActions } from "@maneman/ui/FormActions";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { Panel } from "@maneman/ui/Panel";
import { Refused } from "@maneman/ui/Refusal";
import { SubmitButton } from "@maneman/ui/SubmitButton";
import { TextButton } from "@maneman/ui/TextLink";
import { Toast } from "@maneman/ui/Toast";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { boxError, type Failure } from "@maneman/web-kit/refusal";
import { longDate, shortMonth } from "@maneman/web-kit/dates";
import form from "@maneman/ui/forms.module.css";
import { useRef, useState } from "react";
import type { ClientRecord } from "../api.ts";
import { currentPatch as copy } from "../content/current-patch.ts";
import { useAccess } from "../lib/access.ts";
import { clientsApi } from "./clients-api.ts";
import styles from "./clients.module.css";
import { PATCH_BOXES, PatchFields, usePatchAsked } from "./PatchFields.tsx";

type Current = NonNullable<ClientRecord["current_patch"]>;

/** Its rows: the months only where one is worn, and the day we call, or that they asked us not to. */
function rowsOf({ patch, call_on: callOn, calls_stopped: aboutIt, no_contact: atAll }: Current) {
  const stopped = aboutIt || atAll;
  if (patch === null) return [];
  const month = (value: string | null) => (value === null ? copy.notKnown : shortMonth(value));
  return [
    { term: copy.kind, details: copy.kinds[patch.kind] },
    ...(patch.kind === "none"
      ? []
      : [
          { term: copy.fitted, details: month(patch.fitted_month) },
          { term: copy.ends, details: month(patch.ends_month) },
        ]),
    ...(stopped && patch.kind !== "none" ? [{ term: copy.call, details: copy.stopped }] : []),
    ...(callOn === null ? [] : [{ term: copy.call, details: longDate(callOn) }]),
  ];
}

function PatchForm(props: {
  clientId: string;
  current: Current;
  onSaved: (current: Current) => void;
  onCancel: () => void;
}) {
  const asked = usePatchAsked(props.current.patch, props.current.months_worn);
  const [stopped, setStopped] = useState(props.current.calls_stopped);
  const [failed, setFailed] = useState<Failure | null>(null);
  const [busy, once] = useOneAtATime();
  const save = () =>
    once(async () => {
      const { said, parts } = asked;
      if (said === null) return;
      if (parts.length > 0) {
        setFailed({ code: "invalid_request", fields: parts.map((box) => `${box}.part`) });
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
        <PatchFields asked={asked} busy={busy} refused={(box) => boxError(copy.errors, failed, box)} />
        {asked.worn && (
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
      </div>
      <FormActions>
        <SubmitButton busy={busy} disabled={asked.kind === ""}>
          {busy ? copy.saving : copy.save}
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
  onSaved,
}: {
  clientId: string;
  current: Current;
  onSaved: (current: Current) => void;
}) {
  const [changing, setChanging] = useState(false);
  const [saved, setSaved] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const mayChange = useAccess().mayCall("POST /api/clients/{id}/current-patch");
  const close = () => {
    setChanging(false);
    requestAnimationFrame(() => opener.current?.focus());
  };
  const rows = rowsOf(current);
  return (
    <Panel
      titleId="current-patch"
      title={copy.title}
      actions={
        mayChange && (
          <TextButton
            icon={ACTION_ICONS.pencil}
            compact
            ref={opener}
            onClick={() => {
              setSaved(false);
              setChanging(true);
            }}
          >
            {copy.change}
          </TextButton>
        )
      }
    >
      {changing && (
        <FormDrawer title={copy.title} onClose={close}>
          <PatchForm
            clientId={clientId}
            current={current}
            onSaved={(now) => {
              onSaved(now);
              setSaved(true);
              close();
            }}
            onCancel={close}
          />
        </FormDrawer>
      )}
      {rows.length === 0 ? (
        <EmptyState look="line" line={copy.none} />
      ) : (
        <DescriptionList layout="ends" className={styles.patchRows} items={rows} />
      )}
      {saved && <Toast>{copy.saved}</Toast>}
    </Panel>
  );
}
