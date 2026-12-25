// A label scanned on the Stock page (docs/decisions/0162-scanning-labels.md): the piece it names, its lot and expiry,
// where it is now, and every change to it, oldest first; a tool in the words of its own record.

import { dotsKept, dotted, keptWhole } from "@maneman/web-kit/kept-whole";
import type { Success } from "@maneman/web-kit/api";
import { plainDate } from "@maneman/web-kit/plain-date";
import { typeLook } from "@maneman/ui/type";
import { Note } from "@maneman/ui/Note";
import { ScanField } from "@maneman/ui/ScanField";
import { WholeWords } from "@maneman/ui/WholeWords";
import { indiaClock, indiaDate, shortDate } from "@maneman/web-kit/dates";
import { useState } from "react";
import { type Stock } from "../api.ts";
import type { paths } from "../api-schema.ts";
import { stockLabels as copy } from "../content/stock-labels.ts";
import { tools } from "../content/tools.ts";
import form from "@maneman/ui/forms.module.css";
import { recordedBy } from "../lib/who.ts";
import { placeName } from "./StockForm.tsx";
import styles from "./label-found.module.css";
import { Refusal } from "@maneman/ui/Refusal";
import { stockApi } from "./stock-api.ts";

type StockUnitFound = Success<paths["/api/stock/units/{code}"]["get"]>;

type Looked =
  | { readonly state: "none" }
  | { readonly state: "missing" }
  | { readonly state: "found"; readonly unit: StockUnitFound };

const { in_repair, repaired, checked, not_found } = tools.history;
/** What a piece's line says, and a tool's, in the words of its own record. */
const PIECE_WORDS = { ...copy.states, in_repair, repaired, checked, not_found };
const TOOL_WORDS = {
  ...PIECE_WORDS,
  in_transit: tools.statuses.on_its_way,
  missing: tools.statuses.lost,
  written_off: tools.statuses.retired,
};

/** A line of its history in words: a tool that never came is not one lost. */
function wordsOf(unit: StockUnitFound, index: number, { state }: StockUnitFound["history"][number]): string {
  if (unit.tool_status === null) return PIECE_WORDS[state];
  const never = state === "missing" && unit.history[index - 1]?.state === "in_transit";
  return never ? tools.statuses.not_received : TOOL_WORDS[state];
}

const when = (at: string) => `${shortDate(indiaDate(at))}, ${indiaClock(at)}`;

function Found(props: {
  unit: StockUnitFound;
  named: (code: string) => string;
  place: (id: string | null) => string | null;
  by: (actor: string) => string;
}) {
  const { unit, named, place, by } = props;
  const status = unit.tool_status;
  return (
    <div className={styles.found} role="status">
      <Note>
        <strong>{unit.code}</strong>
        {dotsKept(" · ")}
        <WholeWords
          text={dotted(
            keptWhole(named(unit.consumable_code)),
            unit.lot_code,
            unit.expires_on === null ? null : copy.expires(plainDate(unit.expires_on)),
          )}
        />
      </Note>
      <Note>
        {copy.where(status === null ? copy.states[unit.state] : tools.statuses[status], place(unit.place_id))}
      </Note>
      <ul className={typeLook("body", styles.history)} aria-label={copy.history}>
        {unit.history.map((line, index) => (
          <li key={`${line.at}-${String(index)}`}>
            {dotted(
              keptWhole(when(line.at)),
              copy.where(wordsOf(unit, index, line), place(line.place_id)),
              by(line.by),
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function LabelFound({ stock }: { stock: Stock }) {
  const [looked, setLooked] = useState<Looked>({ state: "none" });
  const named = (code: string) => stock.consumables.find((each) => each.code === code)?.name ?? code;
  const place = (id: string | null) => (id === null ? null : placeName(stock, id));
  /** A technician by their kit's name; anyone else as the Activity page names them. */
  const by = (actor: string) =>
    stock.places.some((each) => each.id === actor) ? placeName(stock, actor) : recordedBy(actor);
  const find = async (label: string) => {
    const answer = await stockApi.unit(label);
    setLooked(answer.ok ? { state: "found", unit: answer.body } : { state: "missing" });
  };
  return (
    <div className={form.group}>
      <ScanField
        className={form.field}
        words={{ ...copy.scan, label: copy.find }}
        onScan={(label) => void find(label)}
      />
      {looked.state === "missing" && <Refusal className={form.error} said={copy.notFound} />}
      {looked.state === "found" && <Found unit={looked.unit} named={named} place={place} by={by} />}
    </div>
  );
}
