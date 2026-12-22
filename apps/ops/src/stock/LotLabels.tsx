// A consumable lot's label (docs/decisions/0161-pieces-as-units.md), for its boxes: which lot, and as many copies as
// there are boxes, asked for in a drawer and then printed.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { CancelButton } from "@maneman/ui/CancelButton";
import { classes } from "@maneman/ui/classes";
import { EmptyState } from "@maneman/ui/EmptyState";
import { Field, Fieldset, NumberInput, Select } from "@maneman/ui/Field";
import { FormActions } from "@maneman/ui/FormActions";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import form from "@maneman/ui/forms.module.css";
import { Refusal } from "@maneman/ui/Refusal";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { plainDate } from "@maneman/web-kit/plain-date";
import { useState } from "react";
import { stockLabels as copy } from "../content/stock-labels.ts";
import { useAccess } from "../lib/access.ts";
import type { holdingOf } from "./holdings.ts";
import { LabelSheet, type PrintedLabel } from "./LabelSheet.tsx";
import { stockApi } from "./stock-api.ts";

/** A lot by its code and expiry: written out on screen, shortened on the printed label. */
export const lotLine = (lotCode: string | null, expiresOn: string | null, printed = false): string | null => {
  if (lotCode === null) return null;
  if (expiresOn === null) return lotCode;
  return `${lotCode} · ${(printed ? copy.printedExpires : copy.expires)(plainDate(expiresOn))}`;
};

const MAX_COPIES = 200;

/** How many copies are typed: nought for none, or for what cannot be printed. */
const copiesOf = (typed: string): number =>
  /^\d{1,3}$/.test(typed) && Number(typed) <= MAX_COPIES ? Number(typed) : 0;

/** The lots a place holds of one consumable. */
type Lots = NonNullable<ReturnType<typeof holdingOf>>["lots"];

/** Which lot, and how many of its label: made, then handed on to print. */
function LotForm(props: {
  lots: Lots;
  name: string;
  onMade: (labels: readonly PrintedLabel[]) => void;
  onCancel: () => void;
}) {
  const { lots, name } = props;
  const [lotId, setLotId] = useState(lots[0]?.id ?? "");
  const [copies, setCopies] = useState("1");
  const [failed, setFailed] = useState(false);
  const [busy, once] = useOneAtATime();
  const lot = lots.find((each) => each.id === lotId);
  const count = copiesOf(copies);
  const wrong = copies === "" || count > 0 ? undefined : copy.wholeCopies(MAX_COPIES);
  const print = () =>
    once(async () => {
      if (lot === undefined) return;
      setFailed(false);
      const answer = await stockApi.labelLot(lot.id);
      if (!answer.ok) {
        setFailed(true);
        return;
      }
      const printed = { code: answer.body.label, name, lot: lotLine(lot.lot_code, lot.expires_on, true) };
      props.onMade(Array.from({ length: count }, () => printed));
    });

  return (
    <>
      <Fieldset className={form.fields} legend={copy.printLots} legendLook="hidden" disabled={busy}>
        <Field label={copy.lot} className={classes(form.field, form.wide)}>
          {(control) => (
            <Select
              {...control}
              value={lotId}
              onChange={(event) => {
                setLotId(event.target.value);
              }}
            >
              {lots.map((each) => (
                <option key={each.id} value={each.id}>
                  {lotLine(each.lot_code, each.expires_on)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label={copy.copies} className={form.field} error={wrong}>
          {(control) => (
            <NumberInput
              {...control}
              min={1}
              max={MAX_COPIES}
              value={copies}
              onChange={(event) => {
                setCopies(event.target.value);
              }}
            />
          )}
        </Field>
      </Fieldset>
      <FormActions>
        <Button
          icon={ACTION_ICONS.printer}
          variant="primary"
          size="small"
          busy={busy}
          disabled={count === 0}
          onClick={() => void print()}
        >
          {busy ? copy.printing : copy.print(count)}
        </Button>
        <CancelButton onClick={props.onCancel} />
      </FormActions>
      {failed && <Refusal className={form.error} said={copy.noLabel} />}
    </>
  );
}

export function LotLabels({ lots, name }: { lots: Lots; name: string }) {
  const access = useAccess();
  const [open, setOpen] = useState(false);
  const [printing, setPrinting] = useState<readonly PrintedLabel[] | null>(null);
  if (lots.length === 0) return <EmptyState look="panel" line={copy.noLots} />;
  if (!access.mayCall("POST /api/stock/lots/{id}/label")) return null;
  const close = () => {
    setOpen(false);
  };
  return (
    <>
      <FormActions>
        <Button
          icon={ACTION_ICONS.printer}
          variant="primary"
          size="small"
          onClick={() => {
            setOpen(true);
          }}
        >
          {copy.printLots}
        </Button>
      </FormActions>
      {open && (
        <FormDrawer title={copy.printLots} sub={name} onClose={close}>
          <LotForm
            lots={lots}
            name={name}
            onMade={(labels) => {
              close();
              setPrinting(labels);
            }}
            onCancel={close}
          />
        </FormDrawer>
      )}
      {printing !== null && (
        <LabelSheet
          labels={printing}
          onPrinted={() => {
            setPrinting(null);
          }}
        />
      )}
    </>
  );
}
