// A lead taken on a call, from Clients and Leads (docs/decisions/0288-attribution-and-conversions.md): their name, their
// mobile, the pincode or city they are in where they say, and where they came from, which must be picked before it saves, since a call carries nothing else. A number
// we hold is put on that client's record as a call, and their record is offered.

import { SubmitButton } from "@maneman/ui/SubmitButton";
import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { CancelButton } from "@maneman/ui/CancelButton";
import { DrawerButton } from "@maneman/ui/DrawerButton";
import { Field } from "@maneman/ui/Field";
import { SelectField, TextField } from "@maneman/ui/FieldRows";
import { describedBy, Missing } from "@maneman/ui/Missing";
import { FormActions } from "@maneman/ui/FormActions";
import { MobileInput } from "@maneman/ui/MobileInput";
import { Refused } from "@maneman/ui/Refusal";
import { InlineMessage } from "@maneman/ui/InlineMessage";
import { boxError, type Failure } from "@maneman/web-kit/refusal";
import { DECLARED_CHANNELS, type DeclaredChannel } from "@rules/policy/channels.ts";
import { ELSEWHERE } from "@rules/policy/leads.ts";
import { useState } from "react";
import form from "@maneman/ui/forms.module.css";
import { clientCity } from "../content/client-city.ts";
import { foundUs } from "../content/found-us.ts";
import { OpsLink } from "../frame/Shell.tsx";
import { clientPath } from "../route.ts";
import { useAccess } from "../lib/access.ts";
import { useCity } from "../lib/city.ts";
import styles from "./clients.module.css";
import { clientsApi } from "./clients-api.ts";

const copy = foundUs.call;

/** Where the caller came from: nothing chosen until ops pick, so a call is never saved under a guess. */
function ChannelPick(props: { value: DeclaredChannel | ""; onChange: (channel: DeclaredChannel | "") => void }) {
  return (
    <SelectField
      label={copy.channel}
      className={form.field}
      value={props.value}
      choices={[["", copy.choose], ...DECLARED_CHANNELS.map((each) => [each, copy.channels[each]] as const)]}
      onChange={(chosen) => {
        props.onChange(DECLARED_CHANNELS.find((each) => each === chosen) ?? "");
      }}
    />
  );
}

/** Where they are, as they say it: a pincode, or their city alone. */
function WhereFields(props: {
  pincode: string;
  onPincode: (pincode: string) => void;
  city: string;
  onCity: (city: string) => void;
  refused: (box: string) => string | null;
}) {
  const { cities } = useCity();
  return (
    <>
      <TextField
        label={copy.pincode}
        className={form.field}
        error={props.refused("pincode")}
        maxLength={6}
        numeric
        value={props.pincode}
        onChange={props.onPincode}
      />
      <SelectField
        label={copy.city}
        className={form.field}
        error={props.refused("city")}
        value={props.city}
        choices={[["", copy.choose], ...cities.map((name) => [name, name] as const), [ELSEWHERE, clientCity.elsewhere]]}
        onChange={props.onCity}
      />
    </>
  );
}

/** A pincode as India writes one: six digits, the first not 0 or 9. */
const PINCODE = /^[1-8]\d{5}$/;

/** What Save lead waits for, the first thing missing; null once it can save. A pincode may be left out. */
function missingOf(typed: { name: string; mobile: string; pincode: string; channel: DeclaredChannel | "" }) {
  if (typed.name.trim() === "") return copy.missing.name;
  if (typed.mobile.replace(/\D/g, "").length < 10) return copy.missing.mobile;
  if (typed.pincode.trim() !== "" && !PINCODE.test(typed.pincode.trim())) return copy.missing.pincode;
  return typed.channel === "" ? copy.missing.channel : null;
}

function CallForm(props: { onTaken: (taken: { personId: string; known: boolean }) => void; onCancel: () => void }) {
  const [name, setName] = useState("");
  const [mobile, setMobile] = useState("");
  const [pincode, setPincode] = useState("");
  const [channel, setChannel] = useState<DeclaredChannel | "">("");
  const [city, setCity] = useState("");
  const [busy, once] = useOneAtATime();
  const [failure, setFailure] = useState<Failure | null>(null);
  const save = () =>
    once(async () => {
      if (channel === "") return;
      setFailure(null);
      const where = pincode.trim();
      const answer = await clientsApi.leadFromCall({
        name: name.trim(),
        mobile,
        channel,
        ...(where === "" ? {} : { pincode: where }),
        ...(city === "" ? {} : { city }),
      });
      if (answer.ok) props.onTaken({ personId: answer.body.person_id, known: answer.body.known });
      else setFailure({ code: answer.code, fields: answer.fields });
    });
  const refused = (box: string) => boxError(foundUs.errors, failure, box);
  const missing = missingOf({ name, mobile, pincode, channel });
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <div className={form.fields}>
        <TextField
          label={copy.name}
          className={form.field}
          error={refused("name")}
          maxLength={80}
          value={name}
          onChange={setName}
        />
        <Field label={copy.mobile} className={form.field} error={refused("mobile")}>
          {(control) => (
            <MobileInput
              {...control}
              className={styles.mobile}
              prefix="+91"
              value={mobile}
              onChange={(event) => {
                setMobile(event.target.value);
              }}
            />
          )}
        </Field>
        <WhereFields pincode={pincode} onPincode={setPincode} city={city} onCity={setCity} refused={refused} />
        <ChannelPick value={channel} onChange={setChannel} />
      </div>
      <FormActions>
        <SubmitButton
          busy={busy}
          disabled={missing !== null}
          aria-describedby={describedBy("call-lead-missing", missing !== null)}
        >
          {busy ? copy.saving : copy.save}
        </SubmitButton>
        <CancelButton disabled={busy} onClick={props.onCancel} />
      </FormActions>
      <Missing id="call-lead-missing" what={missing} />
      <Refused failed={failure} errors={foundUs.errors} boxes={["name", "mobile", "pincode", "city"]} />
    </form>
  );
}

/** A lead a call just gave: whose, and whether they were a client already. */
export interface CallTaken {
  readonly personId: string;
  readonly known: boolean;
}

/** The Clients page's one action, filled, for those who may take one. */
export function CallLead(props: { onTaken: (taken: CallTaken) => void }) {
  if (!useAccess().mayCall("POST /api/leads/call")) return null;
  return (
    <DrawerButton icon={ACTION_ICONS.userPlus} label={copy.open} primary>
      {(close) => (
        <CallForm
          onTaken={(done) => {
            props.onTaken(done);
            close();
          }}
          onCancel={close}
        />
      )}
    </DrawerButton>
  );
}

/** What the call last took, on the page until the next, with the way to their record. */
export function CallTakenLine(props: { taken: CallTaken; className?: string }) {
  return (
    <InlineMessage tone="saved" className={props.className}>
      {props.taken.known ? copy.known : copy.saved}{" "}
      <OpsLink to={clientPath(props.taken.personId, "referrals")}>{copy.open_client}</OpsLink>
    </InlineMessage>
  );
}
