// What the board shows on a phone, over its visits (./DispatchScreen.tsx): the day or week on one row with Day or Week,
// then three lists, the city, the kind of visit and the technician, where a desk has the header's city, a chip for each
// kind and every technician's row.

import { ChoiceOptions, Field, Select, type Choice } from "@maneman/ui/Field";
import { Toolbar } from "@maneman/ui/Toolbar";
import type { ReactNode } from "react";
import type { BoardRow } from "../api.ts";
import { dispatch } from "../content.ts";
import { CitySelect } from "../frame/City.tsx";
import { BOARD_KINDS, type BoardKind } from "./kinds.ts";
import styles from "./phone.module.css";

const KINDS: readonly Choice[] = BOARD_KINDS.map((kind) => [kind, dispatch.kinds[kind]]);

interface Props {
  /** The day or week and its steps, and Day or Week; none until the week is known, its row's room held while it is read. */
  readonly controls: ReactNode;
  readonly kind: BoardKind;
  readonly onKind: (kind: BoardKind) => void;
  /** The technicians to choose between; none until the board is read, and the last read's while another week or city is. */
  readonly rows: readonly BoardRow[];
  /** The technician shown; undefined where there is none. */
  readonly shown: BoardRow | undefined;
  readonly onTechnician: (id: string) => void;
  /** Whether the board is on its way: the list of technicians keeps its place. */
  readonly reading: boolean;
}

export function PhoneTools({ controls, kind, onKind, rows, shown, onTechnician, reading }: Props) {
  return (
    <div className={styles.tools}>
      {(reading || Boolean(controls)) && <div className={styles.when}>{controls}</div>}
      <Toolbar label={dispatch.tools.label} className={styles.choices}>
        <CitySelect className={styles.choice} />
        <Field label={dispatch.kinds.label} labelHidden className={styles.kind}>
          {(control) => (
            <Select
              {...control}
              pill
              className={styles.choice}
              value={kind}
              onChange={(event) => {
                onKind(event.currentTarget.value as BoardKind);
              }}
            >
              <ChoiceOptions choices={KINDS} />
            </Select>
          )}
        </Field>
        {(reading || rows.length > 0) && (
          <Field label={dispatch.views.technician} labelHidden className={styles.technician}>
            {(control) => (
              <Select
                {...control}
                pill
                className={styles.choice}
                value={shown?.technician_id ?? ""}
                disabled={reading}
                onChange={(event) => {
                  onTechnician(event.currentTarget.value);
                }}
              >
                <ChoiceOptions choices={rows.map((row) => [row.technician_id, row.name])} />
              </Select>
            )}
          </Field>
        )}
      </Toolbar>
    </div>
  );
}
