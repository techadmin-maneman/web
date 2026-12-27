// The rows chosen on Stock · Labels, printed from a drawer (docs/decisions/0161-pieces-as-units.md): the first label as
// it will print, a label a piece, and as many copies of a lot's as it has boxes. A lot's label is the API's to make. A
// batch opened alone prints any one of its pieces' labels again.

import { VERBS } from "@maneman/brand/action-icons";
import { typeLook } from "@maneman/ui/type";
import { Button } from "@maneman/ui/Button";
import { CancelButton } from "@maneman/ui/CancelButton";
import { Field, Fieldset, NumberInput } from "@maneman/ui/Field";
import { FormActions } from "@maneman/ui/FormActions";
import { Drawer } from "@maneman/ui/Drawer";
import form from "@maneman/ui/forms.module.css";
import { Note } from "@maneman/ui/Note";
import { Refusal } from "@maneman/ui/Refusal";
import { useMissing } from "@maneman/ui/useMissing";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { WholeWords } from "@maneman/ui/WholeWords";
import { tables } from "@maneman/ui/words";
import { sumOf } from "@maneman/web-kit/figures";
import { dotsKept, dotted, keptWhole } from "@maneman/web-kit/kept-whole";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { stockLabels as copy } from "../content/stock-labels.ts";
import { type LabelRow, MAX_COPIES, pieceLabels, printedLot } from "./label-rows.ts";
import { LabelPreview, type PrintedLabel } from "./LabelSheet.tsx";
import scans from "./piece-scans.module.css";
import { stockApi } from "./stock-api.ts";

/** Each lot's label, asked for once: null where it could not be made, and then asked for again the next time. */
function useLotLabels(): (lotId: string) => Promise<string | null> {
  const asked = useRef(new Map<string, Promise<string | null>>());
  return useCallback((lotId) => {
    const before = asked.current.get(lotId);
    if (before !== undefined) return before;
    const label = stockApi.labelLot(lotId).then((answer) => {
      if (answer.ok) return answer.body.label;
      asked.current.delete(lotId);
      return null;
    });
    asked.current.set(lotId, label);
    return label;
  }, []);
}

/** How many labels a row prints: a batch's pieces, or the copies typed for a lot; null for a number out of reach. */
function countOf(row: LabelRow, copies: Readonly<Record<string, string>>): number | null {
  if (row.lotId === null) return row.units.length;
  const typed = copies[row.key] ?? "";
  const count = /^\d{1,3}$/.test(typed) ? Number(typed) : 0;
  return count >= 1 && count <= MAX_COPIES ? count : null;
}

/** What a row prints: a label a piece, said; or a lot's, as many copies as are typed. */
function RowLabels(props: {
  row: LabelRow;
  copies: string;
  /** Whether a press found a row with no number. */
  pressed: boolean;
  onCopies: (typed: string) => void;
}) {
  const { row, copies } = props;
  if (row.lotId === null) {
    const line = dotted(keptWhole(row.item.name), row.lot, copy.onePerItem(row.units.length));
    return (
      <Note>
        <WholeWords text={dotsKept(line)} />
      </Note>
    );
  }
  const wrong = copies !== "" && countOf(row, { [row.key]: copies }) === null;
  const empty = props.pressed && copies === "" ? "" : null;
  return (
    <Field
      label={<WholeWords text={copy.copiesOf(row.item.name, row.lot)} />}
      className={form.field}
      error={wrong ? copy.wholeCopies(MAX_COPIES) : empty}
    >
      {(control) => (
        <NumberInput
          {...control}
          min={1}
          max={MAX_COPIES}
          value={copies}
          onChange={(event) => {
            props.onCopies(event.target.value);
          }}
        />
      )}
    </Field>
  );
}

/** A batch's pieces, each with a Print of its own: one label lost or torn, and no other printed. */
function PrintOneAgain({ batch, onMade }: { batch: LabelRow; onMade: (labels: readonly PrintedLabel[]) => void }) {
  const title = useId();
  return (
    <div className={form.group}>
      <Note id={title}>{copy.again}</Note>
      <ul className={scans.scans} aria-labelledby={title}>
        {pieceLabels(batch).map((label) => (
          <li className={typeLook("body", scans.scan)} key={label.code}>
            <span>{label.code}</span>
            <Button
              icon={VERBS.print}
              variant="secondary"
              size="small"
              aria-label={copy.printPieceOf(label.code)}
              onClick={() => {
                onMade([label]);
              }}
            >
              {copy.printPiece}
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function PrintForm(props: {
  readonly rows: readonly [LabelRow, ...LabelRow[]];
  readonly onMade: (labels: readonly PrintedLabel[]) => void;
  readonly onCancel: () => void;
}) {
  const { rows } = props;
  const [first] = rows;
  const lotLabel = useLotLabels();
  const [shown, setShown] = useState<string | null>(first.units[0]?.code ?? null);
  const [copies, setCopies] = useState<Readonly<Record<string, string>>>(() =>
    Object.fromEntries(rows.map((row) => [row.key, String(row.labels)])),
  );
  const [failed, setFailed] = useState(false);
  const [busy, once] = useOneAtATime();
  const { lotId } = first;
  useEffect(() => {
    if (lotId === null) return;
    let open = true;
    void lotLabel(lotId).then((label) => {
      if (!open) return;
      if (label === null) setFailed(true);
      else setShown(label);
    });
    return () => {
      open = false;
    };
  }, [lotId, lotLabel]);

  const print = () =>
    once(async () => {
      setFailed(false);
      const labels: PrintedLabel[] = [];
      for (const row of rows) {
        if (row.lotId === null) {
          labels.push(...pieceLabels(row));
          continue;
        }
        const code = await lotLabel(row.lotId);
        if (code === null) {
          setFailed(true);
          return;
        }
        const label = { code, name: row.item.name, lot: printedLot(row.lot, row.expires) };
        labels.push(...Array.from({ length: countOf(row, copies) ?? 0 }, () => label));
      }
      props.onMade(labels);
    });

  const counts = rows.map((row) => countOf(row, copies));
  const missing = useMissing({ copies: counts.includes(null) ? "" : null });
  return (
    <>
      <Fieldset className={form.fields} legend={copy.title} legendLook="hidden" disabled={busy}>
        <LabelPreview label={{ code: shown, name: first.item.name, lot: printedLot(first.lot, first.expires) }} />
        {rows.map((row) => (
          <RowLabels
            key={row.key}
            row={row}
            copies={copies[row.key] ?? ""}
            pressed={missing.at("copies") !== null}
            onCopies={(typed) => {
              setCopies({ ...copies, [row.key]: typed });
            }}
          />
        ))}
      </Fieldset>
      {failed && <Refusal className={form.error} said={copy.noLabel} />}
      <FormActions>
        <CancelButton onClick={props.onCancel} />
        <Button variant="primary" busy={busy} busyLabel={copy.printing} onClick={missing.press(print)}>
          {copy.print(sumOf(counts, (count) => count ?? 0))}
        </Button>
      </FormActions>
      {rows.length === 1 && first.units.length > 1 && <PrintOneAgain batch={first} onMade={props.onMade} />}
    </>
  );
}

/** Titled for its item, or for how many rows it prints. */
export function PrintLabels(props: {
  readonly rows: readonly [LabelRow, ...LabelRow[]];
  readonly onMade: (labels: readonly PrintedLabel[]) => void;
  readonly onClose: () => void;
}) {
  const { rows, onClose } = props;
  const one = rows.length === 1;
  return (
    <Drawer
      title={one ? keptWhole(dotsKept(rows[0].item.name)) : copy.title}
      sub={one ? undefined : tables.chosen(rows.length)}
      onClose={onClose}
    >
      <PrintForm rows={rows} onMade={props.onMade} onCancel={onClose} />
    </Drawer>
  );
}
