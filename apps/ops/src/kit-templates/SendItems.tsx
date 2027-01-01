// Sending a technician items, their kit already theirs (docs/decisions/0378-tools-and-kits.md): what they asked for and
// what they did not receive, less what is on its way, with anything else added.

import { Button } from "@maneman/ui/Button";
import { CancelButton } from "@maneman/ui/CancelButton";
import { ActionBar } from "@maneman/ui/ActionBar";
import { CheckWarning } from "@maneman/ui/CheckPanel";
import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { Note } from "@maneman/ui/Note";
import { Refused } from "@maneman/ui/Refusal";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import form from "@maneman/ui/forms.module.css";
import { DrawerChanged } from "@maneman/ui/hold-open";
import { useLoad } from "@maneman/ui/useLoad";
import { apiNow } from "@maneman/web-kit/clock";
import { indiaDate, todayInIndia } from "@maneman/web-kit/dates";
import { inSkus, skusFor } from "@maneman/web-kit/figures";
import { plainDay } from "@maneman/web-kit/plain-date";
import { boxError, errorText, type Failure } from "@maneman/web-kit/refusal";
import { useMissing } from "@maneman/ui/useMissing";
import { useCallback, useContext, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { kits as copy } from "../content/kits.ts";
import { AddLine } from "../lib/AddLine.tsx";
import { useAsk, useUnsure } from "../lib/ask.ts";
import { ItemLine } from "../lib/ItemLine.tsx";
import { forgetLost, keepLost, lostTo } from "./lost-items.ts";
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

/** What Send still needs; a figure over what is held says so in its own box already. */
function needsOf(kits: Kits, lines: readonly Line[], from: string) {
  const place = kits.places.find((each) => each.id === from);
  const wrong = lines.some(
    (line) => figureOf(line.quantity) === null || place === undefined || wrongWith(kits, line, place) !== null,
  );
  return {
    item: lines.length === 0 ? words.waits.item : null,
    quantity: lines.some((line) => figureOf(line.quantity) === 0) ? words.waits.quantity : null,
    over: wrong ? "" : null,
  };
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
  /** What a press found still needed: an item, or how many of one. */
  missing: (box: "item" | "quantity") => string | null;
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
              error={wrongWith(kits, line, place) ?? (figureOf(line.quantity) === 0 ? props.missing("quantity") : null)}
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
        <AddLine
          ref={add}
          missing={props.missing("item")}
          onAdd={() => {
            changed();
            setAdded(lines.length);
            onLines([...lines, { code: next.code, quantity: "1" }]);
          }}
        >
          {words.addLine}
        </AddLine>
      )}
    </>
  );
}

/** The day a sending went, as its question says it; null for today. */
function dayOf(at: number): string | null {
  const day = indiaDate(new Date(at).toISOString());
  return day === todayInIndia(apiNow()) ? null : plainDay(day);
}

function SendForm({ kits, kit, ...props }: Props & { readonly kits: Kits; readonly kit: TechnicianItems }) {
  const [from, setFrom] = useState(kits.places[0]?.id ?? "");
  const [lines, setLines] = useState<readonly Line[]>(() => linesDue(kits, kit));
  // One sending however often it is tried, and one whose answer was lost in a drawer before this.
  const [first] = useState(() => lostTo(props.technicianId));
  const [id, setId] = useState(() => first?.id ?? crypto.randomUUID());
  /** Whether the next press is the first under the ID of one lost in a drawer before this. */
  const isTakenUp = useRef(first !== null);
  /** When the one lost before this drawer went, once the API has said it did. */
  const [sentAt, setSentAt] = useState<number | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const { asking, ask, close } = useAsk();
  const { lost, heard } = useUnsure(asking);
  const figures = lines.map((line) => ({ code: line.code, quantity: figureOf(line.quantity) ?? 0 }));
  const count = figures.reduce((sum, line) => sum + line.quantity, 0);
  const missing = useMissing(needsOf(kits, lines, from));
  // Sending anything they asked for answers the request.
  const request = kit.request?.items.some((item) => figures.some((line) => line.code === item.code)) === true;
  const send = async () => {
    setFailure(null);
    const body = {
      id,
      kind: "items" as const,
      template_id: null,
      request_id: request ? (kit.request?.id ?? null) : null,
      from,
      lines: figures.map((line) => ({ consumable_code: line.code, quantity: line.quantity })),
      ...(id === first?.id && { unless_sent: true }),
    };
    // The answer kept for a drawer before this is not this one's: only the API says whether that sending went.
    if (isTakenUp.current) kitsApi.letGo(props.technicianId, id);
    isTakenUp.current = false;
    const at = apiNow();
    const answer = await heard(kitsApi.send(props.technicianId, body));
    if (!answer.ok && answer.code === "unconfirmed") keepLost(props.technicianId, { id, at });
    // Any other refusal leaves it unsaid whether one lost before it went.
    else if (answer.ok || answer.code === "already_sent") forgetLost(props.technicianId);
    if (!answer.ok && answer.code === "already_sent" && first !== null) {
      // The question is asked anew, of a second sending, under an ID of its own.
      setSentAt(first.at);
      setId(crypto.randomUUID());
      return null;
    }
    if (answer.ok) {
      props.onSent(answer.body);
      return null;
    }
    if (boxError(copy.sendErrors, answer, "from") === null) return errorText(copy.sendErrors, answer);
    setFailure(answer);
    close();
    return null;
  };
  return (
    <form noValidate onSubmit={missing.press(ask)}>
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
      <Lines kits={kits} kit={kit} from={from} lines={lines} onLines={setLines} missing={missing.at} />
      {count > 0 && <Note>{words.toSend(count)}</Note>}
      <Refused errors={copy.sendErrors} failed={failure ?? lost} boxes={["from"]} />
      <ActionBar cancel={<CancelButton onClick={props.onCancel} />}>
        <Button type="submit" variant="primary">
          {words.send}
        </Button>
      </ActionBar>
      {asking && (
        <ConfirmSheet
          key={id}
          act="kit.send"
          yes={words.send}
          title={sentAt === null ? words.asked(count) : words.askedMore(count)}
          body={sentAt !== null && <CheckWarning>{words.already(dayOf(sentAt))}</CheckWarning>}
          onYes={send}
          onNo={close}
        />
      )}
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
