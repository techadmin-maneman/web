// Stock · Labels (docs/decisions/0161-pieces-as-units.md): everything a place has labels for in one table, each batch of
// pieces labelled together and each consumable lot a row, printed from a drawer; and the pieces a place held before
// labels, labelled here. Any label scanned here finds its piece (docs/decisions/0162-scanning-labels.md).

import { VERBS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { ChosenPlace } from "@maneman/ui/ChosenActions";
import { EmptyState } from "@maneman/ui/EmptyState";
import { ChoiceOptions, Field, Select } from "@maneman/ui/Field";
import form from "@maneman/ui/forms.module.css";
import { Note } from "@maneman/ui/Note";
import { Panel } from "@maneman/ui/Panel";
import { RefusedPress } from "@maneman/ui/Refusal";
import { errorText } from "@maneman/web-kit/refusal";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { useLoad } from "@maneman/ui/useLoad";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { say } from "@maneman/ui/say";
import { SAID } from "@maneman/ui/words";
import { dotsKept } from "@maneman/web-kit/kept-whole";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Stock, StockUnits } from "../api.ts";
import { stockLabels as copy } from "../content/stock-labels.ts";
import { useAccess } from "../lib/access.ts";
import { type LabelRow, labelRows } from "./label-rows.ts";
import { LabelFound } from "./LabelFound.tsx";
import { LabelSheet, type PrintedLabel } from "./LabelSheet.tsx";
import { LabelTable } from "./LabelTable.tsx";
import { PrintLabels } from "./PrintLabels.tsx";
import { stockApi } from "./stock-api.ts";
import { placeChoices } from "./StockForm.tsx";

/** The item and place whose latest labels the panel opens on, chosen to print. */
export interface LabelsFor {
  readonly code: string;
  readonly place: string;
}

/** The pieces the place holds unlabelled, a line and a button an item, labelled an item at a time. */
function Unlabelled(props: {
  readonly stock: Stock;
  readonly units: StockUnits;
  readonly onLabelled: (units: StockUnits) => void;
}) {
  const { stock, units, onLabelled } = props;
  const access = useAccess();
  const [busy, once] = useOneAtATime();
  /** The item last labelled, and why it was refused. */
  const [last, setLast] = useState<{ readonly code: string; readonly refused: string | null } | null>(null);
  const waiting = units.items.filter((each) => each.unlabelled > 0);
  const label = (code: string, quantity: number) =>
    once(async () => {
      setLast({ code, refused: null });
      const answer = await stockApi.addUnits({ consumable_code: code, place_id: units.place_id, quantity });
      if (!answer.ok) {
        setLast({ code, refused: errorText(copy.errors, answer) });
        return;
      }
      onLabelled(answer.body);
      say({ words: SAID.saved });
    });
  return (
    <ChosenPlace count={waiting.length}>
      {waiting.map(({ consumable_code: code, unlabelled }) => {
        const name = stock.consumables.find((each) => each.code === code)?.name ?? code;
        const toLabel = Math.min(unlabelled, units.max_labelled);
        const sending = busy && last?.code === code;
        return (
          <div key={code} className={form.group}>
            <Note>{dotsKept(copy.unlabelledOf(name, unlabelled))}</Note>
            {access.mayCall("POST /api/stock/units") && (
              <div className={form.actions}>
                <Button
                  icon={VERBS.print}
                  variant="secondary"
                  busy={sending}
                  busyLabel={copy.labelling}
                  settling={busy && !sending}
                  aria-label={sending ? undefined : copy.labelThemOf(name, toLabel)}
                  onClick={() => void label(code, toLabel)}
                >
                  {copy.labelThem(toLabel)}
                </Button>
              </div>
            )}
            {last?.code === code && (
              <RefusedPress row={name} said={last.refused} again={() => void label(code, toLabel)} />
            )}
          </div>
        );
      })}
    </ChosenPlace>
  );
}

const some = (rows: readonly LabelRow[]): rows is readonly [LabelRow, ...LabelRow[]] => rows.length > 0;

/** What one place has to label and to print; `latest`, an item whose latest batch is chosen as it opens. */
function PlaceLabels({ stock, place, latest }: { stock: Stock; place: string; latest: string | null }) {
  const load = useCallback(() => stockApi.units({ place_id: place }), [place]);
  const [loaded, retry, setUnits] = useLoad(load, `stock-units/${place}`);
  const [opened, setOpened] = useState<readonly LabelRow[]>([]);
  const [printing, setPrinting] = useState<readonly PrintedLabel[] | null>(null);
  const { mayCall } = useAccess();
  if (loaded.state === "loading") return <PanelLoading />;
  if (loaded.state === "failed") return <PanelFailed onRetry={retry} requestId={loaded.requestId} />;
  const units = loaded.value;
  const rows = labelRows(stock, units, latest);
  const mayLabelLots = mayCall("POST /api/stock/lots/{id}/label");
  const close = () => {
    setOpened([]);
  };
  return (
    <>
      <Unlabelled stock={stock} units={units} onLabelled={setUnits} />
      {rows.length === 0 && units.items.every((each) => each.unlabelled === 0) && (
        <EmptyState look="panel" line={copy.none} />
      )}
      {rows.length > 0 && (
        <LabelTable
          rows={rows}
          first={rows.find((row) => row.item.code === latest)?.key ?? null}
          may={(row) => row.lotId === null || mayLabelLots}
          onPrint={setOpened}
        />
      )}
      {some(opened) && (
        <PrintLabels
          rows={opened}
          onMade={(labels) => {
            close();
            setPrinting(labels);
          }}
          onClose={close}
        />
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

/** The panel, opened on `focus` where given: a hair system's delivery opens its labels at the warehouse. */
export function Labels({ stock, focus }: { stock: Stock; focus: LabelsFor | null }) {
  const [place, setPlace] = useState(focus?.place ?? stock.places[0]?.id ?? "");
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    if (focus !== null) panel.current?.scrollIntoView({ block: "start" });
  }, [focus]);
  const access = useAccess();
  return (
    <Panel
      titleId="stock-labels"
      title={copy.title}
      ref={panel}
      actions={
        <Field label={copy.place} labelHidden>
          {(control) => (
            <Select
              {...control}
              width="choice"
              value={place}
              onChange={(event) => {
                setPlace(event.target.value);
              }}
            >
              <ChoiceOptions choices={placeChoices(stock)} />
            </Select>
          )}
        </Field>
      }
    >
      {access.mayCall("GET /api/stock/units/{code}") && <LabelFound stock={stock} />}
      <PlaceLabels key={place} stock={stock} place={place} latest={focus?.place === place ? focus.code : null} />
    </Panel>
  );
}
