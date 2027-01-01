// Issuing a kit, once, to technicians who have none (docs/decisions/0378-tools-and-kits.md): a template's items, each
// against what the place sends from holds, changed for this kit alone. Each technician's is sent as theirs.

import { CancelButton } from "@maneman/ui/CancelButton";
import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { Checkbox, ChoiceGroup } from "@maneman/ui/Field";
import { ActionBar } from "@maneman/ui/ActionBar";
import { InlineMessage } from "@maneman/ui/InlineMessage";
import { Note } from "@maneman/ui/Note";
import { useRefreshPage } from "@maneman/ui/refresh";
import { Refused } from "@maneman/ui/Refusal";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { Button } from "@maneman/ui/Button";
import form from "@maneman/ui/forms.module.css";
import { dataChanged, useLoad } from "@maneman/ui/useLoad";
import { useMissing } from "@maneman/ui/useMissing";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { isChanged } from "@maneman/ui/words";
import { boxError, errorText, type Failure } from "@maneman/web-kit/refusal";
import { useState } from "react";
import { kits as copy } from "../content/kits.ts";
import { useAsk } from "../lib/ask.ts";
import { ItemBoxes, type ItemBox } from "./ItemBoxes.tsx";
import { kitsApi, type Kits } from "./kits-api.ts";
import { NamedSelect } from "./NamedSelect.tsx";
import { afterIssuing, figureOf, heldAt, itemOf } from "./stock-to-send.ts";

const words = copy.issue;

interface Person {
  readonly id: string;
  readonly name: string;
}

interface Props {
  /** The template it starts from; the first where none is named. */
  readonly template?: string;
  /** The one technician it is for, from their own page; from a template's, any who have no kit. */
  readonly technician?: Person;
  readonly onIssued: (said: string) => void;
  readonly onCancel: () => void;
}

/** A kit to send: the template it was filled from, the place, and what goes in it. */
interface Sending {
  readonly template: string;
  readonly from: string;
  readonly lines: readonly { readonly consumable_code: string; readonly quantity: number }[];
}

/** A kit as it is being filled: from which template and place, and the figures typed over the template's. */
interface Draft {
  readonly template: string;
  readonly from: string;
  readonly typed: Readonly<Record<string, string>>;
}

/** A box for each of a template's items: what each technician is sent, and what there is of it. */
function boxesOf(kits: Kits, draft: Draft, people: number) {
  const place = kits.places.find((each) => each.id === draft.from);
  const lines = kits.templates.find((each) => each.id === draft.template)?.lines ?? [];
  return lines.flatMap((line) => {
    const item = itemOf(kits, line.consumable_code);
    if (item === undefined || place === undefined) return [];
    const held = heldAt(kits, place.id, item.code);
    // As many as the template holds, or as there are to go round.
    const start = Math.min(line.quantity, Math.floor(held / Math.max(people, 1)));
    const value = draft.typed[item.code] ?? String(start);
    const figure = figureOf(value);
    const unfit = figure === null || figure > kits.max_quantity;
    const over = unfit || figure * people > held;
    const short = over || (draft.typed[item.code] === undefined && start < line.quantity);
    const there = copy.held(held, place, short);
    const wrong = unfit ? copy.templates.upTo(kits.max_quantity) : there;
    const box: ItemBox = { item, value, hint: short ? undefined : there, error: short ? wrong : null };
    return [{ box, figure: figure ?? 0, over }];
  });
}

/** What Send still needs; a figure over what is held says so in its own box already. */
const needsOf = (boxes: ReturnType<typeof boxesOf>, people: number) => ({
  people: people === 0 ? words.waits.technician : null,
  over: boxes.some((each) => each.over) ? "" : null,
  empty: boxes.every((each) => each.figure === 0) ? copy.send.waits.quantity : null,
});

/** The technicians to issue it to, the first of those with no kit to begin with. */
function People(props: {
  readonly joiners: readonly Person[];
  readonly chosen: readonly string[];
  readonly onChosen: (chosen: readonly string[]) => void;
  readonly error: string | null;
}) {
  return (
    <div className={form.choices}>
      <ChoiceGroup legend={words.people} error={props.error}>
        {props.joiners.map((each) => (
          <Checkbox
            key={each.id}
            label={each.name}
            checked={props.chosen.includes(each.id)}
            onChange={(event) => {
              const others = props.chosen.filter((id) => id !== each.id);
              props.onChosen(event.target.checked ? [...others, each.id] : others);
            }}
          />
        ))}
      </ChoiceGroup>
    </div>
  );
}

/**
 * Whom a kit is issued to, and its sending, each technician's in turn. One refused stops it: those before it have
 * theirs, the rest can be tried again, and both are named.
 */
function useIssuing(first: Kits, props: Props) {
  const [kits, setKits] = useState(first);
  const joiners = props.technician === undefined ? kits.joiners : [props.technician];
  const [chosen, setChosen] = useState<readonly string[]>(() => joiners.slice(0, 1).map((each) => each.id));
  /** Each technician's sending, by an ID of its own, so one tried again is sent once. */
  const [ids] = useState(() => new Map(joiners.map((each) => [each.id, crypto.randomUUID()])));
  const [sentBefore, setSentBefore] = useState(0);
  const [partly, setPartly] = useState<string | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [busy, once] = useOneAtATime();
  const refresh = useRefreshPage();

  const stopped = (sent: readonly string[], kit: Omit<Sending, "template">, refused: Failure) => {
    if (refused.code === "unconfirmed") dataChanged();
    const names = (whose: readonly string[]) =>
      joiners.filter((each) => whose.includes(each.id)).map((each) => each.name);
    const unsent = chosen.filter((id) => !sent.includes(id));
    const why = errorText(copy.sendErrors, refused);
    // One whose answer was lost may have theirs.
    const named = words.partly(names(sent), names(refused.code === "unconfirmed" ? unsent.slice(1) : unsent));
    if (sent.length > 0 && isChanged(why)) {
      refresh(`${named} ${why}`);
      return;
    }
    setFailure(refused);
    if (sent.length === 0) return;
    setPartly(named);
    setKits(afterIssuing(kits, { people: sent, ...kit }));
    setChosen(unsent);
    setSentBefore(sentBefore + sent.length);
  };
  const issue = ({ template, ...kit }: Sending) =>
    once(async () => {
      setFailure(null);
      setPartly(null);
      const sent: string[] = [];
      for (const id of chosen) {
        const answer = await kitsApi.send(id, {
          id: ids.get(id) ?? crypto.randomUUID(),
          kind: "kit",
          template_id: template,
          request_id: null,
          from: kit.from,
          lines: [...kit.lines],
        });
        if (!answer.ok) {
          stopped(sent, kit, { code: answer.code, fields: answer.fields });
          return;
        }
        sent.push(id);
      }
      props.onIssued(words.issued(sentBefore + sent.length));
    });
  return { kits, joiners, chosen, setChosen, partly, failure, busy, issue };
}

function IssueForm({ kits: first, ...props }: Props & { readonly kits: Kits }) {
  const issuing = useIssuing(first, props);
  const { kits, chosen, busy, failure } = issuing;
  const { asking, ask, close } = useAsk();
  const [draft, setDraft] = useState<Draft>({
    template: props.template ?? kits.templates[0]?.id ?? "",
    from: kits.places[0]?.id ?? "",
    typed: {},
  });
  const boxes = boxesOf(kits, draft, chosen.length);
  const lines = boxes
    .filter((each) => each.figure > 0)
    .map((each) => ({ consumable_code: each.box.item.code, quantity: each.figure }));
  const count = lines.reduce((sum, line) => sum + line.quantity, 0) * chosen.length;
  const missing = useMissing(needsOf(boxes, chosen.length));
  return (
    <form noValidate onSubmit={missing.press(ask)}>
      <div className={form.fields}>
        <NamedSelect
          label={words.template}
          from={kits.templates}
          value={draft.template}
          onChange={(template) => {
            setDraft({ ...draft, template, typed: {} });
          }}
        />
        <NamedSelect
          label={words.from}
          from={kits.places}
          value={draft.from}
          error={boxError(copy.sendErrors, failure, "from")}
          onChange={(from) => {
            setDraft({ ...draft, from });
          }}
        />
      </div>
      {props.technician === undefined && (
        <People joiners={issuing.joiners} chosen={chosen} onChosen={issuing.setChosen} error={missing.at("people")} />
      )}
      <ItemBoxes
        boxes={boxes.map((each) => each.box)}
        empty={missing.at("empty")}
        onChange={(code, text) => {
          setDraft({ ...draft, typed: { ...draft.typed, [code]: text } });
        }}
      />
      {count > 0 && <Note>{copy.send.toSend(count)}</Note>}
      {issuing.partly !== null && (
        <InlineMessage tone="error" className={form.error}>
          {issuing.partly}
        </InlineMessage>
      )}
      <Refused errors={copy.sendErrors} failed={failure} boxes={["from"]} />
      <ActionBar cancel={<CancelButton disabled={busy} onClick={props.onCancel} />}>
        <Button type="submit" variant="primary">
          {copy.send.send}
        </Button>
      </ActionBar>
      {asking && (
        <ConfirmSheet
          act="kit.send"
          yes={copy.send.send}
          title={words.asked(issuing.joiners.filter(({ id }) => chosen.includes(id)).map(({ name }) => name))}
          onYes={async () => {
            await issuing.issue({ template: draft.template, from: draft.from, lines });
            // Whose kit went and whose did not is the form's to say.
            close();
            return null;
          }}
          onNo={close}
        />
      )}
    </form>
  );
}

export function IssueKit(props: Props) {
  const [loaded, retry] = useLoad(kitsApi.templates);
  if (loaded.state === "loading") return <PanelLoading />;
  if (loaded.state === "failed") return <PanelFailed onRetry={retry} requestId={loaded.requestId} />;
  const kits = loaded.value;
  if (kits.places.length === 0) return <Note>{copy.noPlaces}</Note>;
  if (kits.templates.length === 0) return <Note>{words.noTemplates}</Note>;
  if (props.technician === undefined && kits.joiners.length === 0) return <Note>{words.noJoiners}</Note>;
  return <IssueForm {...props} kits={kits} />;
}
