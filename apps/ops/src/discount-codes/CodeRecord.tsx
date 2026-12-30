// A discount code's record (docs/decisions/0108-discount-codes.md): what it takes off, on what, until when, and what
// it has come to. Until a booking takes it, its terms change and it is deleted (0283-changed-and-deleted-while-unused);
// after, its values only read, and at its foot it is switched off, with Undo.

import { VERBS } from "@maneman/brand/action-icons";
import { roundRupees } from "@maneman/web-kit/money";
import { errorText } from "@maneman/web-kit/refusal";
import type { DiscountCode, DiscountCodes } from "../api.ts";
import { DeleteAction } from "@maneman/ui/DeleteAction";
import { Fact } from "@maneman/ui/DescriptionList";
import { DrawerStep } from "@maneman/ui/DrawerStep";
import form from "@maneman/ui/forms.module.css";
import { settings } from "../content/settings.ts";
import { useAccess } from "../lib/access.ts";
import { undoOf } from "../lib/put-back.ts";
import { useWrite } from "../lib/write.ts";
import { sayKept } from "@maneman/ui/one-undo";
import { RefusedPress } from "@maneman/ui/Refusal";
import { Button } from "@maneman/ui/Button";
import { useState, type ReactNode } from "react";
import { ChangeCodeForm } from "./DiscountCodeForm.tsx";
import { discountCodesApi } from "./discount-codes-api.ts";

const copy = settings.discountCodes;
const columns = copy.columns;

/** Switches the code off with a press, its Undo switching it back on. */
function useSwitchOff(code: DiscountCode, onDone: (said: null) => Promise<void>) {
  const { busy, failure, send } = useWrite(() => undefined);
  const switchOff = () =>
    send(async () => {
      const gone = sayKept(code.code, copy.switchedOff);
      const answer = await discountCodesApi.switchOffDiscountCode(code.id);
      if (!answer.ok) return answer;
      const isOn = ({ codes }: DiscountCodes) =>
        codes.some((each) => each.id === code.id && each.switched_off === null);
      void onDone(null);
      gone(
        undoOf(
          () => discountCodesApi.switchOnDiscountCode(code.id),
          () => discountCodesApi.discountCodes(code.code),
          isOn,
        ),
      );
      return answer;
    });
  return {
    button: (
      <Button
        icon={VERBS.switchOff}
        variant="secondary"
        tone="danger"
        size="small"
        busy={busy}
        aria-label={copy.switching.label(code.code)}
        onClick={() => void switchOff()}
      >
        {copy.switching.open}
      </Button>
    ),
    refusal: (
      <RefusedPress
        row={code.code}
        said={failure === null ? null : errorText(copy.errors, failure)}
        again={() => void switchOff()}
      />
    ),
  };
}

export function CodeRecord(props: {
  readonly code: DiscountCode;
  /** What it takes off, what it covers, when it ends, how far it is used and when last: as its row reads them. */
  readonly reads: Readonly<Record<"discount" | "covers" | "ends" | "uses" | "lastUsed" | "offOn", ReactNode>>;
  /** Closes the record and reads the codes again; null where what was done is said by its Undo. */
  readonly onDone: (said: string | null) => Promise<void>;
  /** India's date today, the earliest a changed code may end. */
  readonly today: string;
}) {
  const { code, reads } = props;
  const access = useAccess();
  const [changing, setChanging] = useState(false);
  const shut = () => {
    setChanging(false);
  };
  const switching = useSwitchOff(code, props.onDone);
  const rows: readonly (readonly [string, ReactNode])[] = [
    [columns.discount, reads.discount],
    [columns.covers, reads.covers],
    [columns.ends, reads.ends],
    [columns.uses, reads.uses],
    [columns.clients, String(code.clients)],
    [columns.given, roundRupees(code.given)],
    [columns.paid, roundRupees(code.paid)],
    [columns.lastUsed, reads.lastUsed],
    ...(code.switched_off === null ? [] : [[columns.offOn, reads.offOn] as const]),
  ];
  return (
    <>
      <div className={form.record}>
        {rows.map(([label, value]) => (
          <Fact key={label} term={label} details={value} />
        ))}
      </div>
      <div className={form.recordFoot}>
        {code.deletable && access.mayCall("PATCH /api/discount-codes/{id}") && (
          <Button
            icon={VERBS.change}
            variant="secondary"
            size="small"
            onClick={() => {
              setChanging(true);
            }}
          >
            {copy.change}
          </Button>
        )}
        {code.switched_off === null && access.mayCall("POST /api/discount-codes/{id}/off") && switching.button}
        {code.deletable && access.mayCall("POST /api/discount-codes/{id}/delete") && (
          <DeleteAction
            act="discount-code.delete"
            beside
            name={code.code}
            send={() => discountCodesApi.deleteDiscountCode(code.id)}
            refusal={(refused) => errorText(copy.errors, { code: refused })}
            onDeleted={() => props.onDone(copy.deleted)}
          />
        )}
      </div>
      {switching.refusal}
      {changing && (
        <DrawerStep title={copy.changeTitle(code.code)} onBack={shut}>
          <ChangeCodeForm
            code={code}
            today={props.today}
            onChanged={() => void props.onDone(copy.changed)}
            onClose={shut}
          />
        </DrawerStep>
      )}
    </>
  );
}
