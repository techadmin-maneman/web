// An address a client gives ops on the phone, saved as theirs and marked as given to ops
// (docs/decisions/0092-task-owners.md; open point 62). It is the client app's form
// (apps/app/src/profile/AddressForm.tsx), its building search one session token for every keystroke and the save
// (docs/decisions/0054-address-capture.md); an address typed without the search saves with no pin.

import { ActionBar } from "@maneman/ui/ActionBar";
import { Button } from "@maneman/ui/Button";
import { errorText } from "@maneman/web-kit/refusal";
import { CancelButton } from "@maneman/ui/CancelButton";
import { hiddenLook } from "@maneman/ui/VisuallyHidden";
import { Field, SaidByForm, TextInput } from "@maneman/ui/Field";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { AddressSearch, type AddressSuggestion } from "@maneman/ui/AddressSearch";
import { useContext, useId, useRef, useState } from "react";
import {
  ADDRESS_FIELDS,
  areaOfSuggestion,
  given,
  missingParts,
  type AddressField,
  type AddressPart,
  type RequiredPart,
} from "@maneman/web-kit/address";
import { type AddressGiven, type ClientRecord } from "../api.ts";
import { NOT_PERMITTED, OFFLINE, UNCONFIRMED } from "../content.ts";
import { givenAddress } from "../content/given-address.ts";
import { typeLook } from "@maneman/ui/type";
import styles from "./address.module.css";
import { Refusal } from "@maneman/ui/Refusal";
import { InDrawer } from "@maneman/ui/Drawer";
import { clientsApi } from "./clients-api.ts";

const copy = givenAddress;

type Draft = Omit<AddressGiven, "session_token">;

const LABELS: Readonly<Record<AddressPart, string>> = { ...copy, access_notes: copy.accessNotes };

const EMPTY: Draft = {
  line1: "",
  line2: null,
  locality: "",
  city: "",
  pincode: "",
  access_notes: null,
  building: null,
  flat: "",
  floor: null,
  tower: null,
  landmark: null,
  place_id: null,
};

/** The address they have, to change rather than retype: its building is the search's words, and its pin is found again. */
const draftOf = (address: ClientRecord["address"]): Draft =>
  address === null
    ? EMPTY
    : {
        ...EMPTY,
        line2: address.line2,
        locality: address.locality,
        city: address.city,
        pincode: address.pincode,
        access_notes: address.access_notes,
        building: address.building ?? address.line1,
        flat: address.flat ?? "",
        floor: address.floor,
        tower: address.tower,
        landmark: address.landmark,
      };

/** The draft with a building typed over any picked: words, and no pin. */
const withTyped = (was: Draft, building: string): Draft => ({
  ...was,
  building: building === "" ? null : building,
  place_id: null,
});

/** The draft with a building picked: its name, its pin, and the area it is in over any typed before. */
const withPicked = (was: Draft, chosen: AddressSuggestion): Draft => ({
  ...was,
  building: chosen.primary,
  place_id: chosen.place_id,
  locality: areaOfSuggestion(chosen.primary, chosen.secondary) ?? was.locality,
});

/** A part left blank is none, as the API holds it. */
const orNull = (part: string | null | undefined): string | null => (given(part) ? part.trim() : null);

/** The building search: the shared one (@maneman/ui/AddressSearch), in the console's words and on its form's look. */
function BuildingSearch({
  clientId,
  value,
  sessionToken,
  pincode,
  onType,
  onChoose,
  error,
}: {
  clientId: string;
  value: string;
  sessionToken: string;
  /** The pincode typed so far: a full one keeps the search near its city. */
  pincode: string;
  /** Typing after a choice abandons it: the building is then whatever was typed, with no pin. */
  onType: (building: string) => void;
  onChoose: (chosen: AddressSuggestion) => void;
  error: string | null;
}) {
  const searchCopy = copy.building;
  return (
    <AddressSearch
      value={value}
      search={async (query) => {
        const answer = await clientsApi.addressSuggestions(clientId, query, sessionToken, pincode);
        return answer.ok ? { ok: true, suggestions: answer.body.suggestions } : { ok: false };
      }}
      onType={onType}
      onChoose={onChoose}
      words={{
        label: searchCopy.label,
        hint: null,
        unavailable: searchCopy.unavailable,
        attribution: searchCopy.attribution,
        found: searchCopy.found,
      }}
      className={styles.search}
      error={error}
    />
  );
}

/** The form's name: read, not shown, in a drawer whose own title says it already; `titled` where that says another. */
function FormTitle({ id, titled }: { id: string; titled: boolean }) {
  const inDrawer = useContext(InDrawer);
  return (
    <h3 className={inDrawer && !titled ? hiddenLook : typeLook("body", styles.title)} id={id}>
      {copy.title}
    </h3>
  );
}

function CancelOrSave({ busy, onCancel }: { busy: boolean; onCancel: () => void }) {
  return (
    <ActionBar cancel={<CancelButton disabled={busy} onClick={onCancel} />}>
      <Button type="submit" variant="primary" busy={busy} busyLabel={copy.saving}>
        {copy.save}
      </Button>
    </ActionBar>
  );
}

interface GivenAddressProps {
  /** Whether it shows its name: the drawer it is in is titled for something else. */
  readonly titled?: boolean;
  readonly clientId: string;
  /** The address they have, which the form opens with; null for none. */
  readonly address: ClientRecord["address"];
  readonly onSaved: (address: NonNullable<ClientRecord["address"]>) => void;
  readonly onCancel: () => void;
}

/** What goes in a box that is one of those `left` out. */
function saidUnder(part: AddressPart, left: readonly RequiredPart[]): string | null {
  const missing = left.find((each) => each === part);
  return missing === undefined ? null : copy.missing[missing];
}

/** The address as it is sent: a part left empty is none. */
const cleaned = (sent: Draft) => ({
  ...sent,
  line2: orNull(sent.line2),
  access_notes: orNull(sent.access_notes),
  flat: sent.flat.trim(),
  floor: orNull(sent.floor),
  tower: orNull(sent.tower),
  landmark: orNull(sent.landmark),
});

const ERRORS = { not_permitted: NOT_PERMITTED, offline: OFFLINE, unconfirmed: UNCONFIRMED, unknown: copy.failed };

export function GivenAddressForm({ titled = false, clientId, address, onSaved, onCancel }: GivenAddressProps) {
  const [draft, setDraft] = useState<Draft>(() => draftOf(address));
  const [invalid, setInvalid] = useState<readonly RequiredPart[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  // One token for the whole search, made when the form opens.
  const [sessionToken] = useState(() => crypto.randomUUID());
  // One save per intent: a second would send the same session token again, and be billed again.
  const [busy, once] = useOneAtATime();
  const formId = useId();
  const form = useRef<HTMLFormElement>(null);

  const save = () =>
    once(async () => {
      // The building, chosen from the search or typed into it, is the address's first line.
      const sent: Draft = { ...draft, line1: draft.building ?? "" };
      const left = missingParts(sent);
      setInvalid(left);
      if (left.length > 0) {
        setProblem(copy.invalid);
        // Once the fields are marked, the first one left out takes the keyboard.
        requestAnimationFrame(() => form.current?.querySelector<HTMLInputElement>("[aria-invalid]")?.focus());
        return;
      }
      setProblem(null);
      const answer = await clientsApi.saveGivenAddress(clientId, { ...cleaned(sent), session_token: sessionToken });
      if (!answer.ok) {
        setProblem(errorText(ERRORS, answer));
        return;
      }
      onSaved(answer.body);
    });

  const field = ({ part, maxLength, required, inputMode }: AddressField) => (
    <Field key={part} label={LABELS[part]} error={saidUnder(part, invalid)}>
      {(control) => (
        <TextInput
          {...control}
          className={styles.input}
          inputMode={inputMode}
          maxLength={maxLength}
          required={required}
          // A client's address, typed for them: never the browser's own saved one.
          autoComplete="off"
          value={draft[part] ?? ""}
          disabled={busy}
          onChange={(event) => {
            const value = event.target.value;
            setDraft((was) => ({ ...was, [part]: value }));
          }}
        />
      )}
    </Field>
  );

  return (
    <form
      ref={form}
      className={styles.form}
      noValidate
      aria-busy={busy}
      aria-labelledby={`${formId}-title`}
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <FormTitle id={`${formId}-title`} titled={titled} />
      <SaidByForm value>
        <BuildingSearch
          clientId={clientId}
          value={draft.building ?? ""}
          sessionToken={sessionToken}
          pincode={draft.pincode}
          onType={(building) => {
            setDraft((was) => withTyped(was, building));
          }}
          onChoose={(chosen) => {
            setDraft((was) => withPicked(was, chosen));
          }}
          error={saidUnder("line1", invalid)}
        />
        {ADDRESS_FIELDS.filter(({ part }) => part !== "line1").map(field)}
      </SaidByForm>
      {problem !== null && <Refusal className={styles.error} said={problem} />}
      <CancelOrSave busy={busy} onCancel={onCancel} />
    </form>
  );
}
