// Making discount codes (docs/decisions/0108-discount-codes.md): one code typed, or a batch generated; what each takes
// off before GST, what it covers, and its limits. The draft and its summary are ./discount-draft.ts: once the boxes
// hold a code, what will be made reads beneath them, so it is read before Make is pressed.

import { InlineMessage } from "@maneman/ui/InlineMessage";
import { DatePicker } from "@maneman/ui/DatePicker";
import { Checkbox, ChoiceGroup, Field, NumberInput, Select, TextInput } from "@maneman/ui/Field";
import { useId, useState } from "react";
import { CODE_LENGTH } from "@rules/policy/discount-codes.ts";
import { WHOLE_NUMBER } from "../content/common.ts";
import { settings } from "../content/settings.ts";
import {
  checkLines,
  codeError,
  draftOf,
  COVERS,
  EMPTY,
  isBatch,
  isReady,
  requestOf,
  termsOf,
  unreadLimits,
  type Covered,
  type Draft,
  type Limit,
} from "./discount-draft.ts";
import { AddForm } from "@maneman/ui/AddForm";
import { RadioWithFields } from "@maneman/ui/RadioWithFields";
import type { DiscountCode } from "../api.ts";
import form from "@maneman/ui/forms.module.css";
import { discountCodesApi } from "./discount-codes-api.ts";
import styles from "./discount-codes.module.css";

const copy = settings.discountCodes;

/** A change to some of the draft's boxes. */
type Edit = (change: Partial<Draft>) => void;

/** Why a limit's box is wrong as it stands: left as it is, the code would have no such limit. */
const wordsOf = (limit: Limit, draft: Draft) => (unreadLimits(draft).includes(limit) ? WHOLE_NUMBER : null);

/** One code ops type, or how many are generated: each way with its box, both in view, the one typed in chosen. */
function WhatIsMade({ draft, most, edit }: { draft: Draft; most: number; edit: Edit }) {
  const name = useId();
  return (
    <ChoiceGroup className={form.choices} legend={copy.how}>
      <RadioWithFields
        name={name}
        label={copy.typed}
        chosen={draft.how === "typed"}
        onChoose={() => {
          edit({ how: "typed" });
        }}
      >
        <div className={form.fields}>
          <Field
            label={copy.code}
            box="code"

            error={codeError(draft)}
            className={form.field}
          >
            {(control) => (
              <TextInput
                {...control}
                width="area"
                autoCapitalize="characters"
                maxLength={CODE_LENGTH.max}
                value={draft.code}
                onChange={(event) => {
                  edit({ code: event.target.value, how: "typed" });
                }}
              />
            )}
          </Field>
        </div>
      </RadioWithFields>
      <RadioWithFields
        name={name}
        label={copy.generated}
        chosen={draft.how === "generated"}
        onChoose={() => {
          edit({ how: "generated" });
        }}
      >
        <div className={form.fields}>
          <Field label={copy.count} className={form.field} box="count">
            {(control) => (
              <NumberInput
                {...control}
                width="figure"
                min={1}
                max={most}
                value={draft.count}
                onChange={(event) => {
                  edit({ count: event.target.value, how: "generated" });
                }}
              />
            )}
          </Field>
        </div>
      </RadioWithFields>
    </ChoiceGroup>
  );
}

/** What each code takes off: a percentage with an optional cap, or an amount; the cap in view for either. */
function WhatItTakesOff({ draft, edit }: { draft: Draft; edit: Edit }) {
  return (
    <div className={form.fields}>
      <Field label={copy.takesOff} className={form.field} box="kind">
        {(control) => (
          <Select
            {...control}
            width="choice"
            value={draft.kind}
            onChange={(event) => {
              edit({ kind: event.target.value === "amount" ? "amount" : "percent", cap: "" });
            }}
          >
            <option value="percent">{copy.percent}</option>
            <option value="amount">{copy.amount}</option>
          </Select>
        )}
      </Field>
      <Field label={draft.kind === "percent" ? copy.value : copy.rupeesOff} className={form.field} box="value">
        {(control) => (
          <NumberInput
            {...control}
            width={draft.kind === "amount" ? "amount" : "figure"}
            min={1}
            max={draft.kind === "percent" ? 100 : undefined}
            value={draft.value}
            onChange={(event) => {
              edit({ value: event.target.value });
            }}
          />
        )}
      </Field>
      <Field
        label={copy.cap}
        className={form.field}
        box="cap"
        error={wordsOf("cap", draft)}
        hint={draft.kind === "percent" ? undefined : copy.capOnlyPercent}
      >
        {(control) => (
          <NumberInput
            {...control}
            type="text"
            inputMode="decimal"
            width="amount"
            // A cap limits a percentage; an amount off is its own limit, so the box is in view but cannot be filled.
            disabled={draft.kind !== "percent"}
            value={draft.cap}
            onChange={(event) => {
              edit({ cap: event.target.value });
            }}
          />
        )}
      </Field>
    </div>
  );
}

/** What it covers: a box for each kind of visit. */
function Covers({ draft, edit }: { draft: Draft; edit: Edit }) {
  const toggle = (kind: Covered) => {
    const covered = draft.covers.includes(kind);
    edit({ covers: covered ? draft.covers.filter((each) => each !== kind) : [...draft.covers, kind] });
  };
  return (
    <ChoiceGroup className={form.choices} legend={copy.covers} box="covers">
      {COVERS.map((kind) => (
        <Checkbox
          key={kind}
          label={copy.coverNames[kind]}
          checked={draft.covers.includes(kind)}
          onChange={() => {
            toggle(kind);
          }}
        />
      ))}
    </ChoiceGroup>
  );
}

/** Its limits: the last day, how many bookings each code may be on, and once per client. */
function Limits({ draft, today, edit }: { draft: Draft; today: string; edit: Edit }) {
  return (
    <>
      <div className={form.fields}>
        <Field label={copy.expires} className={form.field} box="expires_on">
          {(control) => (
            <DatePicker
              {...control}
              label={copy.expires}

              min={today}
              value={draft.expiresOn}
              onDay={(day) => {
                edit({ expiresOn: day });
              }}
            />
          )}
        </Field>
        <Field
          label={copy.maxUses}
          className={form.field}
          box="max_uses"
          error={wordsOf("max_uses", draft)}
          hint={isBatch(draft) ? copy.maxUsesBatch : undefined}
        >
          {(control) => (
            <NumberInput
              {...control}
              type="text"
              inputMode="numeric"
              width="figure"
              // A generated code is single-use, so the box is in view but cannot be filled for a batch.
              disabled={isBatch(draft)}
              value={isBatch(draft) ? "" : draft.maxUses}
              onChange={(event) => {
                edit({ maxUses: event.target.value });
              }}
            />
          )}
        </Field>
      </div>

      <Checkbox
        className={form.once}
        label={copy.oncePerClient}
        checked={draft.oncePerClient}
        onChange={(event) => {
          edit({ oncePerClient: event.target.checked });
        }}
      />
    </>
  );
}

/** A code's terms changed, no booking having taken it: its boxes as it stands, its text kept. */
export function ChangeCodeForm({
  code,
  today,
  onChanged,
  onClose,
}: {
  code: DiscountCode;
  today: string;
  onChanged: () => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<Draft>(() => draftOf(code));
  const edit: Edit = (change) => {
    setDraft({ ...draft, ...change });
  };
  return (
    <AddForm
      title={copy.changeTitle(code.code)}
      asks="changing"
      words={{ add: copy.save }}
      errors={copy.errors}
      boxes={["kind", "value", "cap", "covers", "expires_on", "max_uses"]}
      missing={unreadLimits(draft)}
      send={() => discountCodesApi.changeDiscountCode(code.id, termsOf(draft))}
      onAdded={onChanged}
      onCancel={onClose}
    >
      <WhatItTakesOff draft={draft} edit={edit} />
      <Covers draft={draft} edit={edit} />
      <Limits draft={draft} today={today} edit={edit} />
    </AddForm>
  );
}

export function DiscountCodeForm({
  today,
  most,
  onMade,
  onClose,
}: {
  today: string;
  most: number;
  onMade: () => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [made, setMade] = useState<readonly string[] | null>(null);
  const edit: Edit = (change) => {
    setDraft({ ...draft, ...change });
    setMade(null);
  };

  return (
    <>
      {made !== null && (
        <InlineMessage tone="saved" className={form.saved}>
          {copy.made(made)}
        </InlineMessage>
      )}
      <AddForm
        title={copy.make}
        words={{ add: copy.makeButton }}
        errors={copy.errors}
        boxes={["code", "count", "kind", "value", "cap", "covers", "expires_on", "max_uses"]}
        missing={unreadLimits(draft)}
        send={() => discountCodesApi.makeDiscountCodes(requestOf(draft))}
        onAdded={(body) => {
          setDraft(EMPTY);
          setMade(body.codes);
          onMade();
        }}
        onCancel={onClose}
      >
        <WhatIsMade draft={draft} most={most} edit={edit} />
        <WhatItTakesOff draft={draft} edit={edit} />
        <Covers draft={draft} edit={edit} />
        <Limits draft={draft} today={today} edit={edit} />
        {isReady(draft) && (
          <ul className={styles.summary} aria-label={copy.summary}>
            {checkLines(draft, requestOf(draft)).map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        )}
      </AddForm>
    </>
  );
}
