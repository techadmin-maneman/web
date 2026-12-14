// The patch a person wears that we did not supply, first at the right of their page until we have fitted them
// (docs/decisions/0407-the-patch-they-wear.md): its type, when it was fitted and ends, and the day Care call about it.
// Change, in the card's head, opens a drawer: the month it ends follows its type and the month it was fitted, and may be
// set by hand.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { DescriptionList } from "@maneman/ui/DescriptionList";
import { EmptyState } from "@maneman/ui/EmptyState";
import { Checkbox, DateInput, Field, Select } from "@maneman/ui/Field";
import { CancelButton } from "@maneman/ui/CancelButton";
import { FormActions } from "@maneman/ui/FormActions";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { Panel } from "@maneman/ui/Panel";
import { Refused } from "@maneman/ui/Refusal";
import { SubmitButton } from "@maneman/ui/SubmitButton";
import { TextButton } from "@maneman/ui/TextLink";
import { Toast } from "@maneman/ui/Toast";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { apiNow } from "@maneman/web-kit/clock";
import { boxError, type Failure } from "@maneman/web-kit/refusal";
import { longDate, monthInIndia, shortMonth } from "@maneman/web-kit/dates";
import { PATCH_KINDS, type PatchKind } from "@rules/config/patch-kinds.ts";
import { endsMonth, MONTH } from "@rules/policy/current-patch.ts";
import { isOneOf } from "@rules/lib/one-of.ts";
import form from "@maneman/ui/forms.module.css";
import { useRef, useState } from "react";
import type { ClientRecord } from "../api.ts";
import { clients } from "../content.ts";
import { useAccess } from "../lib/access.ts";
import { clientsApi } from "./clients-api.ts";
import styles from "./clients.module.css";

const copy = clients.currentPatch;

type Current = NonNullable<ClientRecord["current_patch"]>;

/** Its rows: the months only where one is worn, and the day Care call, or that they asked us not to. */
function rowsOf({ patch, call_on: callOn, calls_stopped: stopped }: Current) {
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

const BOXES = ["kind", "fitted_month", "ends_month"] as const;

/** Whether a month the form would send is only part of one. */
function isPart({ worn, fitted, ends }: PatchAsked, box: (typeof BOXES)[number]): boolean {
  const month = { kind: "", fitted_month: fitted, ends_month: ends }[box];
  return worn && month !== "" && !MONTH.test(month);
}

/** What the form holds: the patch as it stands, and what is changed of it. */
function usePatchAsked(current: Current) {
  const { patch } = current;
  const [kind, setKind] = useState<PatchKind | "">(patch?.kind ?? "");
  const [fitted, setFitted] = useState(patch?.fitted_month ?? "");
  const [ends, setEnds] = useState(patch?.ends_month ?? "");
  const [stopped, setStopped] = useState(current.calls_stopped);
  const endOf = (ofKind: PatchKind | "", month: string) =>
    ofKind === "" ? null : endsMonth(ofKind, month, current.months_worn);
  /** The end its type and month give, over any before it; where they give none, one set by hand stays. */
  const follow = (nextKind: PatchKind | "", nextFitted: string) => {
    setEnds(endOf(nextKind, nextFitted) ?? (ends === endOf(kind, fitted) ? "" : ends));
  };
  return {
    kind,
    worn: kind !== "" && kind !== "none",
    fitted,
    ends,
    stopped,
    setEnds,
    setStopped,
    pickKind: (next: PatchKind | "") => {
      setKind(next);
      follow(next, fitted);
    },
    pickFitted: (next: string) => {
      setFitted(next);
      follow(kind, next);
    },
  };
}
type PatchAsked = ReturnType<typeof usePatchAsked>;

function PatchFields({ asked, busy, failed }: { asked: PatchAsked; busy: boolean; failed: Failure | null }) {
  const month = (
    box: "fitted_month" | "ends_month",
    label: string,
    picked: { readonly value: string; readonly set: (next: string) => void; readonly max?: string },
  ) => (
    <Field label={label} className={form.field} error={boxError(copy.errors, failed, box)}>
      {(control) => (
        <DateInput
          month
          {...control}
          value={picked.value}
          max={picked.max}
          disabled={busy}
          onChange={({ target }) => {
            picked.set(target.value);
          }}
        />
      )}
    </Field>
  );
  return (
    <div className={form.fields}>
      <Field label={copy.kind} className={form.field} error={boxError(copy.errors, failed, "kind")}>
        {(control) => (
          <Select
            {...control}
            value={asked.kind}
            disabled={busy}
            onChange={({ target }) => {
              asked.pickKind(isOneOf(PATCH_KINDS, target.value) ? target.value : "");
            }}
          >
            {asked.kind === "" && <option value="">{copy.choose}</option>}
            {PATCH_KINDS.map((each) => (
              <option key={each} value={each}>
                {copy.kinds[each]}
              </option>
            ))}
          </Select>
        )}
      </Field>
      {asked.worn && (
        <>
          {month("fitted_month", copy.fitted, {
            value: asked.fitted,
            set: asked.pickFitted,
            max: monthInIndia(apiNow()),
          })}
          {month("ends_month", copy.ends, { value: asked.ends, set: asked.setEnds })}
          <div className={form.wide}>
            <Checkbox
              label={copy.stop}
              checked={asked.stopped}
              disabled={busy}
              onChange={({ target }) => {
                asked.setStopped(target.checked);
              }}
            />
          </div>
        </>
      )}
    </div>
  );
}

function PatchForm(props: {
  clientId: string;
  current: Current;
  onSaved: (current: Current) => void;
  onCancel: () => void;
}) {
  const asked = usePatchAsked(props.current);
  const [failed, setFailed] = useState<Failure | null>(null);
  const [busy, once] = useOneAtATime();
  const save = () =>
    once(async () => {
      const { kind, worn, fitted, ends, stopped } = asked;
      if (kind === "") return;
      // Typed, where the browser has no picker for a month.
      const part = BOXES.filter((box) => isPart(asked, box));
      if (part.length > 0) {
        setFailed({ code: "invalid_request", fields: part.map((box) => `${box}.part`) });
        return;
      }
      setFailed(null);
      const answer = await clientsApi.setCurrentPatch(props.clientId, {
        kind,
        fitted_month: worn && fitted !== "" ? fitted : null,
        ends_month: worn && ends !== "" ? ends : null,
        calls_stopped: stopped,
      });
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
      <PatchFields asked={asked} busy={busy} failed={failed} />
      <FormActions>
        <SubmitButton busy={busy} disabled={asked.kind === ""}>
          {busy ? copy.saving : copy.save}
        </SubmitButton>
        <CancelButton disabled={busy} onClick={props.onCancel} />
      </FormActions>
      <Refused failed={failed} errors={copy.errors} boxes={BOXES} />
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
