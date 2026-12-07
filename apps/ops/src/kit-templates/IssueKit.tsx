// Issuing a kit, once, to technicians who have none (docs/decisions/0374-tools-and-kits.md): a template's items, each
// against what the place sends from holds, changed for this kit alone. Each technician's is sent as theirs.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { CancelButton } from "@maneman/ui/CancelButton";
import { Checkbox, ChoiceGroup } from "@maneman/ui/Field";
import { FormActions } from "@maneman/ui/FormActions";
import { Note } from "@maneman/ui/Note";
import { FormRefusal } from "@maneman/ui/Refusal";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { SubmitButton } from "@maneman/ui/SubmitButton";
import form from "@maneman/ui/forms.module.css";
import { useLoad } from "@maneman/ui/useLoad";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { boxError, type Failure } from "@maneman/web-kit/refusal";
import { useState } from "react";
import { kits as copy } from "../content/kits.ts";
import { ItemBoxes, type ItemBox } from "./ItemBoxes.tsx";
import { kitsApi, type Kits } from "./kits-api.ts";
import { NamedSelect } from "./NamedSelect.tsx";
import { figureOf, heldAt, itemOf } from "./stock-to-send.ts";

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

/** A box for each of a template's items: what each technician is sent, and what there is of it. */
function boxesOf(
  kits: Kits,
  draft: { readonly template: string; readonly from: string; readonly typed: Readonly<Record<string, string>> },
  people: number,
) {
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
    const over = figure === null || figure > kits.max_quantity || figure * people > held;
    const short = over || (draft.typed[item.code] === undefined && start < line.quantity);
    const there = copy.held(held, place, short);
    const wrong = figure === null ? copy.templates.upTo(kits.max_quantity) : there;
    const box: ItemBox = { item, value, hint: short ? undefined : there, error: short ? wrong : null };
    return [{ box, figure: figure ?? 0, over }];
  });
}

/** The technicians to issue it to, the first of those with no kit to begin with. */
function People(props: {
  readonly joiners: readonly Person[];
  readonly chosen: readonly string[];
  readonly onChosen: (chosen: readonly string[]) => void;
}) {
  return (
    <div className={form.choices}>
      <ChoiceGroup legend={words.people}>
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

function IssueForm({ kits, ...props }: Props & { readonly kits: Kits }) {
  const [busy, once] = useOneAtATime();
  const [template, setTemplate] = useState(props.template ?? kits.templates[0]?.id ?? "");
  const [from, setFrom] = useState(kits.places[0]?.id ?? "");
  const [typed, setTyped] = useState<Readonly<Record<string, string>>>({});
  const joiners = props.technician === undefined ? kits.joiners : [props.technician];
  const [chosen, setChosen] = useState<readonly string[]>(() => joiners.slice(0, 1).map((each) => each.id));
  /** Each technician's sending, by an ID of its own, so one tried again is sent once. */
  const [ids] = useState(() => new Map(joiners.map((each) => [each.id, crypto.randomUUID()])));
  const [failure, setFailure] = useState<Failure | null>(null);
  const boxes = boxesOf(kits, { template, from, typed }, chosen.length);
  const lines = boxes
    .filter((each) => each.figure > 0)
    .map((each) => ({ consumable_code: each.box.item.code, quantity: each.figure }));
  const count = lines.reduce((sum, line) => sum + line.quantity, 0) * chosen.length;
  const ready = count > 0 && !boxes.some((each) => each.over);
  const issue = () =>
    once(async () => {
      setFailure(null);
      for (const id of chosen) {
        const answer = await kitsApi.send(id, {
          id: ids.get(id) ?? crypto.randomUUID(),
          kind: "kit",
          template_id: template,
          request_id: null,
          from,
          lines,
        });
        if (!answer.ok) {
          setFailure({ code: answer.code, fields: answer.fields });
          return;
        }
      }
      props.onIssued(words.issued(chosen.length));
    });
  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (ready) void issue();
      }}
    >
      <div className={form.fields}>
        <NamedSelect
          label={words.template}
          from={kits.templates}
          value={template}
          onChange={(next) => {
            setTemplate(next);
            setTyped({});
          }}
        />
        <NamedSelect
          label={words.from}
          from={kits.places}
          value={from}
          error={boxError(copy.sendErrors, failure, "from")}
          onChange={setFrom}
        />
      </div>
      {props.technician === undefined && <People joiners={joiners} chosen={chosen} onChosen={setChosen} />}
      <ItemBoxes
        boxes={boxes.map((each) => each.box)}
        onChange={(code, text) => {
          setTyped({ ...typed, [code]: text });
        }}
      />
      <Note>{copy.send.toSend(count)}</Note>
      <FormActions>
        <SubmitButton icon={ACTION_ICONS.send} busy={busy} disabled={!ready}>
          {copy.send.send}
        </SubmitButton>
        <CancelButton disabled={busy} onClick={props.onCancel} />
      </FormActions>
      <FormRefusal className={form.error} errors={copy.sendErrors} failure={failure} boxes={["from"]} />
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
