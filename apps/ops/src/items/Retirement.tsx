// Retiring a consumable from a day, or offering one retired again (docs/decisions/0087-consumables-and-stock.md), from
// its record's foot. Retiring asks its day and says what that does before anything is sent: the technician app stops
// offering it from that day; nothing already recorded moves, and neither does its stock.

import { VERBS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { CancelButton } from "@maneman/ui/CancelButton";
import { ActionBar } from "@maneman/ui/ActionBar";
import { DatePicker } from "@maneman/ui/DatePicker";
import { DrawerStep } from "@maneman/ui/DrawerStep";
import { Field } from "@maneman/ui/Field";
import { Note } from "@maneman/ui/Note";
import { useMissing } from "@maneman/ui/useMissing";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { longDate } from "@maneman/web-kit/dates";
import { errorText } from "@maneman/web-kit/refusal";
import { useState } from "react";
import { type Consumable, type Consumables } from "../api.ts";
import form from "@maneman/ui/forms.module.css";
import { Refusal, RefusedPress } from "@maneman/ui/Refusal";
import { say } from "@maneman/ui/say";
import { SAID } from "@maneman/ui/words";
import { settings } from "../content/settings.ts";
import { itemsApi } from "./items-api.ts";

const copy = settings.consumables;
const words = copy.retiring;

interface Props {
  readonly consumable: Consumable;
  readonly onSaved: (consumables: Consumables) => void;
}

/** Offered, offered until a day, or retired from one. */
export function stateWords(consumable: Consumable): string {
  if (consumable.retired_from === null) return copy.states.offered;
  const from = longDate(consumable.retired_from);
  return consumable.offered ? copy.states.retiring(from) : copy.states.retired(from);
}

/** A retired consumable offered again, on one press. */
export function Restoring({ consumable, onSaved }: Props) {
  const [busy, once] = useOneAtATime();
  const [refused, setRefused] = useState<string | null>(null);
  const restore = () =>
    once(async () => {
      setRefused(null);
      const answer = await itemsApi.restoreConsumable(consumable.code);
      if (!answer.ok) {
        setRefused(errorText(copy.errors, answer));
        return;
      }
      onSaved(answer.body);
      say({ words: SAID.saved });
    });
  return (
    <>
      <Button
        icon={VERBS.restore}
        variant="secondary"
        size="small"
        busy={busy}
        aria-label={copy.restoreLabel(consumable.name)}
        onClick={() => void restore()}
      >
        {copy.restore}
      </Button>
      <RefusedPress row={consumable.name} said={refused} again={() => void restore()} />
    </>
  );
}

/** An offered consumable retired from a day, in a step of its record that says what that does before anything is sent. */
export function Retiring({ consumable, today, onSaved }: Props & { readonly today: string }) {
  const [asking, setAsking] = useState(false);
  const [from, setFrom] = useState(today);
  const [busy, once] = useOneAtATime();
  const [refused, setRefused] = useState<string | null>(null);
  const missing = useMissing({ from: from === "" ? "" : null });
  const question = consumable.tool ? words.toolQuestion : words.question;
  const retire = () =>
    once(async () => {
      setRefused(null);
      const answer = await itemsApi.retireConsumable(consumable.code, from);
      if (!answer.ok) {
        setRefused(errorText(copy.errors, answer));
        return;
      }
      setAsking(false);
      onSaved(answer.body);
      say({ words: SAID.saved });
    });
  const close = () => {
    setAsking(false);
  };
  return (
    <>
      <Button
        icon={VERBS.retire}
        variant="secondary"
        size="small"
        aria-label={copy.retireLabel(consumable.name)}
        onClick={() => {
          setRefused(null);
          setAsking(true);
        }}
      >
        {copy.retire}
      </Button>
      {asking && (
        <DrawerStep title={copy.retireLabel(consumable.name)} onBack={close}>
          <form noValidate onSubmit={missing.press(retire)}>
            <div className={form.fields}>
              <Field label={words.from} className={form.field} error={missing.at("from")}>
                {(control) => <DatePicker {...control} label={words.from} min={today} value={from} onDay={setFrom} />}
              </Field>
            </div>
            <Note>{question(consumable.name, from === "" ? "" : longDate(from))}</Note>
            {refused !== null && <Refusal className={form.error} said={refused} />}
            <ActionBar cancel={<CancelButton disabled={busy} onClick={close} />}>
              <Button type="submit" variant="secondary" words tone="danger" busy={busy}>
                {copy.retire}
              </Button>
            </ActionBar>
          </form>
        </DrawerStep>
      )}
    </>
  );
}
