// Sending a technician items, their kit already theirs (docs/decisions/0374-tools-and-kits.md): what they asked for and
// what they did not receive, less what is on its way, with anything else added.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { CancelButton } from "@maneman/ui/CancelButton";
import { FormActions } from "@maneman/ui/FormActions";
import { Note } from "@maneman/ui/Note";
import { FormRefusal } from "@maneman/ui/Refusal";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { SubmitButton } from "@maneman/ui/SubmitButton";
import form from "@maneman/ui/forms.module.css";
import { useLoad } from "@maneman/ui/useLoad";
import { inSkus, skusFor } from "@maneman/web-kit/figures";
import { boxError } from "@maneman/web-kit/refusal";
import { useCallback, useState } from "react";
import { kits as copy } from "../content/kits.ts";
import { ItemLine } from "../lib/ItemLine.tsx";
import { useWrite } from "../lib/write.ts";
import { NamedSelect } from "./NamedSelect.tsx";
import styles from "./kits.module.css";
import { kitsApi, type KitItem, type Kits, type TechnicianItems } from "./kits-api.ts";
import { figureOf, heldAt, itemOf } from "./stock-to-send.ts";

const words = copy.send;

interface Line {
  readonly code: string;
  readonly quantity: string;
}

/** Why an item is among those to send, in SKUs: so many requested, and so many not received. */
interface Due {
  readonly requested: number;
  readonly notReceived: number;
}

/** What a technician is due of an item: what they asked for, and what they did not receive and were not sent again. */
function dueOf(kit: TechnicianItems, item: KitItem): Due {
  const total = (amounts: readonly { readonly code: string; readonly quantity: number }[]) =>
    skusFor(
      amounts.filter((each) => each.code === item.code).reduce((sum, each) => sum + each.quantity, 0),
      item,
    );
  return {
    requested: total(kit.request?.items ?? []),
    notReceived: total(kit.not_received.filter((each) => !each.sent_again)),
  };
}

/** A line for each item still due, once what is on its way to them is counted. */
function linesDue(kits: Kits, kit: TechnicianItems): Line[] {
  return kits.items.flatMap((item) => {
    const { requested, notReceived } = dueOf(kit, item);
    const coming = kit.coming.find((each) => each.code === item.code)?.quantity ?? 0;
    const due = requested + notReceived - Math.floor(coming / item.sku_size);
    return due > 0 ? [{ code: item.code, quantity: String(due) }] : [];
  });
}

/** Beneath a line's box: why it is there and what their kit holds; else what the place sent from holds. */
function hintOf(kit: TechnicianItems, item: KitItem, there: string): string {
  const { requested, notReceived } = dueOf(kit, item);
  const held = kit.request?.items.find((each) => each.code === item.code)?.held;
  const said = [
    ...(requested > 0 ? [words.requested(requested)] : []),
    ...(notReceived > 0 ? [words.notReceived(notReceived, item.tool)] : []),
    ...(requested > 0 && held !== undefined ? [words.holds(inSkus(held, item))] : []),
  ];
  return said.length === 0 ? there : said.join(" ");
}

interface Props {
  readonly technicianId: string;
  readonly onSent: (kit: TechnicianItems) => void;
  readonly onCancel: () => void;
}

/** The lines to send, each of an item no other line names. */
function Lines(props: {
  kits: Kits;
  kit: TechnicianItems;
  from: string;
  lines: readonly Line[];
  onLines: (lines: readonly Line[]) => void;
}) {
  const { kits, lines, onLines } = props;
  const place = kits.places.find((each) => each.id === props.from);
  const named = (code: string) => lines.some((line) => line.code === code);
  const offered = kits.items.filter((item) => item.offered);
  const next = offered.find((item) => !named(item.code));
  const change = (at: number, line: Line) => {
    onLines(lines.map((each, index) => (index === at ? line : each)));
  };
  return (
    <>
      <div className={styles.lines}>
        {lines.map((line, at) => {
          const item = itemOf(kits, line.code);
          if (item === undefined || place === undefined) return null;
          const held = heldAt(kits, place.id, item.code);
          const figure = figureOf(line.quantity) ?? 0;
          const over = figure > held;
          return (
            <ItemLine
              key={line.code}
              words={words}
              items={kits.items
                .filter((each) => each.code === line.code || (each.offered && !named(each.code)))
                .map((each) => [each.code, each.name] as const)}
              code={line.code}
              onCode={(code) => {
                change(at, { ...line, code });
              }}
              label={words.quantity(item.tool ? null : item.sku)}
              hint={hintOf(props.kit, item, copy.held(held, place, false))}
              error={over ? copy.held(held, place, true) : null}
              maxLength={2}
              quantity={line.quantity}
              onQuantity={(quantity) => {
                change(at, { ...line, quantity });
              }}
              removeLabel={words.removeLine(item.name)}
              onRemove={() => {
                onLines(lines.filter((_, index) => index !== at));
              }}
            />
          );
        })}
      </div>
      {next !== undefined && (
        <FormActions>
          <Button
            icon={ACTION_ICONS.plus}
            variant="outline"
            size="small"
            onClick={() => {
              onLines([...lines, { code: next.code, quantity: "1" }]);
            }}
          >
            {words.addLine}
          </Button>
        </FormActions>
      )}
    </>
  );
}

function SendForm({ kits, kit, ...props }: Props & { readonly kits: Kits; readonly kit: TechnicianItems }) {
  const [from, setFrom] = useState(kits.places[0]?.id ?? "");
  const [lines, setLines] = useState<readonly Line[]>(() => linesDue(kits, kit));
  // One sending however often it is tried.
  const [id] = useState(() => crypto.randomUUID());
  const { busy, failure, send } = useWrite<TechnicianItems>(props.onSent);
  const figures = lines.map((line) => ({ code: line.code, quantity: figureOf(line.quantity) ?? 0 }));
  const count = figures.reduce((sum, line) => sum + line.quantity, 0);
  const ready =
    lines.length > 0 &&
    figures.every((line) => line.quantity > 0 && line.quantity <= heldAt(kits, from, line.code)) &&
    lines.every((line) => figureOf(line.quantity) !== null);
  // Sending anything they asked for answers the request.
  const request = kit.request?.items.some((item) => figures.some((line) => line.code === item.code)) === true;
  const sending = () =>
    send(() =>
      kitsApi.send(props.technicianId, {
        id,
        kind: "items",
        template_id: null,
        request_id: request ? (kit.request?.id ?? null) : null,
        from,
        lines: figures.map((line) => ({ consumable_code: line.code, quantity: line.quantity })),
      }),
    );
  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (ready) void sending();
      }}
    >
      <div className={form.fields}>
        <NamedSelect
          label={words.from}
          from={kits.places}
          value={from}
          error={boxError(copy.sendErrors, failure, "from")}
          onChange={setFrom}
        />
      </div>
      <Lines kits={kits} kit={kit} from={from} lines={lines} onLines={setLines} />
      <Note>{words.toSend(count)}</Note>
      <FormActions>
        <SubmitButton icon={ACTION_ICONS.send} busy={busy} disabled={!ready}>
          {words.send}
        </SubmitButton>
        <CancelButton disabled={busy} onClick={props.onCancel} />
      </FormActions>
      <FormRefusal className={form.error} errors={copy.sendErrors} failure={failure} boxes={["from"]} />
    </form>
  );
}

export function SendItems(props: Props) {
  const { technicianId } = props;
  const [templates, retryTemplates] = useLoad(kitsApi.templates);
  const [kit, retryKit] = useLoad(useCallback(() => kitsApi.technician(technicianId), [technicianId]));
  if (templates.state === "failed") return <PanelFailed onRetry={retryTemplates} requestId={templates.requestId} />;
  if (kit.state === "failed") return <PanelFailed onRetry={retryKit} requestId={kit.requestId} />;
  if (templates.state === "loading" || kit.state === "loading") return <PanelLoading />;
  if (templates.value.places.length === 0) return <Note>{copy.noPlaces}</Note>;
  return <SendForm {...props} kits={templates.value} kit={kit.value} />;
}
