// Sending a technician items, their kit already theirs (docs/decisions/0378-tools-and-kits.md): what they asked for and
// what they did not receive, less what is on its way, with anything else added.

import { VERBS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { CancelButton } from "@maneman/ui/CancelButton";
import { FormActions } from "@maneman/ui/FormActions";
import { describedBy, Missing } from "@maneman/ui/Missing";
import { Note } from "@maneman/ui/Note";
import { FormRefusal } from "@maneman/ui/Refusal";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import form from "@maneman/ui/forms.module.css";
import { DrawerChanged } from "@maneman/ui/hold-open";
import { useLoad } from "@maneman/ui/useLoad";
import { inSkus, skusFor } from "@maneman/web-kit/figures";
import { boxError } from "@maneman/web-kit/refusal";
import { useCallback, useContext, useRef, useState } from "react";
import { flushSync } from "react-dom";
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

/** A line for each item still due, once what is on its way to them is counted, up to the most one sending takes. */
function linesDue(kits: Kits, kit: TechnicianItems): Line[] {
  return kits.items.flatMap((item) => {
    const { requested, notReceived } = dueOf(kit, item);
    const coming = kit.coming.find((each) => each.code === item.code)?.quantity ?? 0;
    const due = requested + notReceived - Math.floor(coming / item.sku_size);
    return due > 0 ? [{ code: item.code, quantity: String(Math.min(due, kits.max_quantity)) }] : [];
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

/** What is wrong with how many of an item are to go: more than one sending takes, or than the place holds. */
function wrongWith(kits: Kits, line: Line, place: Kits["places"][number]): string | null {
  const figure = figureOf(line.quantity) ?? 0;
  const held = heldAt(kits, place.id, line.code);
  if (figure > kits.max_quantity) return copy.templates.upTo(kits.max_quantity);
  return figure > held ? copy.held(held, place, true) : null;
}

/** What Send still waits for; null once it can. */
function waitingFor(kits: Kits, lines: readonly Line[], from: string): string | null {
  const place = kits.places.find((each) => each.id === from);
  if (lines.length === 0) return words.waits.item;
  if (lines.some((line) => figureOf(line.quantity) === 0)) return words.waits.quantity;
  const wrong = lines.some(
    (line) => figureOf(line.quantity) === null || place === undefined || wrongWith(kits, line, place) !== null,
  );
  return wrong ? words.waits.check : null;
}

interface Props {
  readonly technicianId: string;
  /** Opened in place of the button that asked for it, so the keyboard goes to it. */
  readonly autoFocus?: boolean;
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
  const add = useRef<HTMLButtonElement>(null);
  const changed = useContext(DrawerChanged);
  /** The line last added, by its place. */
  const [added, setAdded] = useState<number | null>(null);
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
          return (
            <ItemLine
              // By its place, so a line keeps the keyboard as its item changes.
              key={String(at)}
              autoFocus={at === added}
              words={words}
              items={kits.items
                .filter((each) => each.code === line.code || (each.offered && !named(each.code)))
                .map((each) => [each.code, each.name] as const)}
              code={line.code}
              onCode={(code) => {
                change(at, { ...line, code });
              }}
              label={words.quantity(item.tool ? null : item.sku)}
              hint={hintOf(props.kit, item, copy.held(heldAt(kits, place.id, item.code), place, false))}
              error={wrongWith(kits, line, place)}
              maxLength={String(kits.max_quantity).length}
              quantity={line.quantity}
              onQuantity={(quantity) => {
                change(at, { ...line, quantity });
              }}
              removeLabel={words.removeLine(item.name)}
              onRemove={() => {
                flushSync(() => {
                  onLines(lines.filter((_, index) => index !== at));
                });
                add.current?.focus();
              }}
            />
          );
        })}
      </div>
      {next !== undefined && (
        <FormActions>
          <Button
            ref={add}
            icon={VERBS.add}
            variant="secondary"
            onClick={() => {
              changed();
              setAdded(lines.length);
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
  const waits = waitingFor(kits, lines, from);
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
        if (waits === null) void sending();
      }}
    >
      <div className={form.fields}>
        <NamedSelect
          label={words.from}
          from={kits.places}
          value={from}
          autoFocus={props.autoFocus}
          error={boxError(copy.sendErrors, failure, "from")}
          onChange={setFrom}
        />
      </div>
      <Lines kits={kits} kit={kit} from={from} lines={lines} onLines={setLines} />
      {count > 0 && <Note>{words.toSend(count)}</Note>}
      <FormActions>
        <CancelButton disabled={busy} onClick={props.onCancel} />
        <Button
          type="submit"
          variant="primary"
          busy={busy}
          disabled={waits !== null}
          aria-describedby={describedBy("send-waits", waits !== null)}
        >
          {words.send}
        </Button>
      </FormActions>
      <Missing id="send-waits" what={waits} />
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
