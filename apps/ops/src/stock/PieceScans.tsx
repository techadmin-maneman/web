// The pieces of a hair system a movement names, by their labels (docs/decisions/0162-scanning-labels.md): read by the
// camera, a USB scanner or typed, each once. Their count is the movement's quantity.

import { VERBS } from "@maneman/brand/action-icons";
import { typeLook } from "@maneman/ui/type";
import { classes } from "@maneman/ui/classes";
import { Button } from "@maneman/ui/Button";
import { Note } from "@maneman/ui/Note";
import { ScanField } from "@maneman/ui/ScanField";
import { stockLabels as copy } from "../content/stock-labels.ts";
import form from "@maneman/ui/forms.module.css";
import { DrawerChanged } from "@maneman/ui/hold-open";
import { useContext } from "react";
import styles from "./piece-scans.module.css";

interface Scanned {
  readonly units: readonly string[];
  readonly onUnits: (units: readonly string[]) => void;
}

/** The pieces named, each with the bin that takes it off. */
export function PieceList({ units, onUnits }: Scanned) {
  const changed = useContext(DrawerChanged);
  return (
    <ul className={styles.scans}>
      {units.map((label) => (
        <li className={typeLook("body", styles.scan)} key={label}>
          <span>{label}</span>
          <Button
            icon={VERBS.delete}
            variant="secondary"
            size="small"
            aria-label={copy.removeLabel(label)}
            onClick={() => {
              changed();
              onUnits(units.filter((each) => each !== label));
            }}
          >
            {copy.remove}
          </Button>
        </li>
      ))}
    </ul>
  );
}

/** The box a label is scanned or typed in, which adds its piece once. */
export function LabelBox({ units, onUnits }: Scanned) {
  const changed = useContext(DrawerChanged);
  return (
    <ScanField
      className={classes(form.field, form.wide)}
      words={copy.scan}
      onScan={(label) => {
        if (units.includes(label)) return;
        changed();
        onUnits([...units, label]);
      }}
    />
  );
}

export function PieceScans({
  units,
  onUnits,
  amongFields = false,
}: Scanned & {
  /** In a form's own fields; else a group of its own, under its rule. */
  amongFields?: boolean;
}) {
  const scans = (
    <>
      <LabelBox units={units} onUnits={onUnits} />
      {units.length > 0 && (
        <>
          <Note>{copy.scanned(units.length)}</Note>
          <PieceList units={units} onUnits={onUnits} />
        </>
      )}
    </>
  );
  return amongFields ? scans : <div className={form.group}>{scans}</div>;
}
