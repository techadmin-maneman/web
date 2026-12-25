// A new call, in the drawer at a flow's right (./AddDrawer.tsx): its words are kept first, then its step in the flow's
// draft. Nobody is rung until its words are approved and the flow is published.

import { AddForm } from "@maneman/ui/AddForm";
import { classes } from "@maneman/ui/classes";
import { Field, TextInput } from "@maneman/ui/Field";
import { Segmented } from "@maneman/ui/Segmented";
import form from "@maneman/ui/forms.module.css";
import { LONGEST_SCRIPT } from "@rules/policy/call-words.ts";
import { LONGEST_CALL_NAME, MOST_TRIES } from "@rules/policy/calls.ts";
import type { FlowStep, Length } from "@rules/policy/flows.ts";
import { useMemo, useRef, useState } from "react";
import { callSaid } from "../content/call-said.ts";
import { adding as copy } from "../content/flow-add.ts";
import { drawers, editing as words } from "../content/flow-drawers.ts";
import { steps } from "../content/flows.ts";
import { said } from "../content/said.ts";
import { placesFor, type AddTo } from "./adding.ts";
import { kindOf } from "./call-kind.ts";
import { FindsOut, ToldRow } from "./CallKind.tsx";
import { CALL_DETAILS } from "./call-said.ts";
import { callWordsApi as api } from "./call-words-api.ts";
import { TriesBoxes } from "./CallTimes.tsx";
import { LATES, MOST_APART, saysLate, type Kinds } from "./finds.ts";
import { callAdded, callId } from "./flow-edit.ts";
import { KeySelect } from "./KeySelect.tsx";
import { inItsBoxes, missingOf, NEW_CALL, wordsOf, wrongTries, type CallTyped } from "./new-call.ts";
import { LANGUAGES, type Language } from "./said.ts";
import { WordsBox } from "./SaidTop.tsx";
import { useTyped } from "../lib/Unsaved.tsx";
import { useSendSaid } from "./useSendSaid.ts";
import add from "./add-said.module.css";

const A_DAY: Length = { hours: 24 };
const NONE_NEW: ReadonlySet<string> = new Set();
const SAID = { look: "heard", details: CALL_DETAILS, longest: LONGEST_SCRIPT } as const;

interface BoxesProps {
  readonly typed: CallTyped;
  readonly type: (change: Partial<CallTyped>) => void;
}

/** Its kind, where it stands, and what ops call it. */
function AboutBoxes(
  props: BoxesProps & {
    readonly kinds: Kinds;
    readonly place: string;
    readonly places: ReturnType<typeof placesFor>;
    readonly onPlace: (place: string) => void;
  },
) {
  const { typed, type, kinds, place, places, onPlace } = props;
  return (
    <>
      <Field label={callSaid.kind.label} className={classes(form.field, form.wide)} box="call_kind">
        {(control) => (
          <KeySelect
            control={control}
            value={typed.kind}
            choices={kinds.map(({ id, name }) => [id, name] as const)}
            onChange={(kind) => {
              type({ kind });
            }}
          />
        )}
      </Field>
      <Field label={drawers.comesAfter} className={form.field} box="place">
        {(control) => <KeySelect control={control} value={place} choices={places} onChange={onPlace} />}
      </Field>
      <Field label={copy.name} className={form.field} box="called">
        {(control) => (
          <TextInput
            {...control}
            width="area"
            maxLength={LONGEST_CALL_NAME}
            value={typed.name}
            onChange={(event) => {
              type({ name: event.target.value });
            }}
          />
        )}
      </Field>
    </>
  );
}

/** What it says in each language. */
function SaysBoxes(
  props: BoxesProps & { readonly language: Language; readonly onLanguage: (language: Language) => void },
) {
  const { typed, type, language, onLanguage } = props;
  return (
    <>
      <div className={classes(form.field, form.wide, add.languages)}>
        <Segmented label={said.language} options={LANGUAGES} value={language} onChange={onLanguage} />
      </div>
      <Field key={language} label={copy.words} className={classes(form.field, form.wide)} box={`text_${language}`}>
        {(control) => (
          <WordsBox
            control={control}
            said={SAID}
            over={null}
            language={language}
            typed={typed.text[language]}
            type={(text) => {
              type({ text: { ...typed.text, [language]: text } });
            }}
          />
        )}
      </Field>
    </>
  );
}

/** What a call of the kind chosen finds out and is told; nothing until one is. */
function OfItsKind({ kinds, kind }: { readonly kinds: Kinds; readonly kind: string }) {
  if (kind === "") return null;
  return (
    <div className={form.wide}>
      <FindsOut asks={kindOf(kinds, kind)?.finds ?? []} added={NONE_NEW} />
      <div className={form.record}>
        <ToldRow kinds={kinds} kind={kind} />
      </div>
    </div>
  );
}

/** When it goes, how late it still may, and how often it is tried. */
function TimesBoxes(props: BoxesProps & { readonly longest: Length; readonly onLongest: (longest: Length) => void }) {
  const { typed, type, longest, onLongest } = props;
  return (
    <>
      <Field label={drawers.goes} className={form.field}>
        {(control) => (
          <KeySelect control={control} value="once" choices={[["once", steps.atOnce]]} onChange={() => undefined} />
        )}
      </Field>
      <Field label={drawers.howLate} className={form.field}>
        {(control) => (
          <KeySelect
            control={control}
            value={saysLate(longest)}
            choices={[...LATES.keys()].map((each) => [each, each] as const)}
            onChange={(chosen) => {
              onLongest(LATES.get(chosen) ?? A_DAY);
            }}
          />
        )}
      </Field>
      <Field label={callSaid.tries.label} className={classes(form.field, form.wide, add.tries)} box="tries">
        {(control) => (
          <TriesBoxes
            control={control}
            typed={typed.tries}
            type={(tries) => {
              type({ tries });
            }}
            areHours={wrongTries(typed.tries) === "apart"}
          />
        )}
      </Field>
    </>
  );
}

/** Keeps the words of a call that no flow has yet, once for each press that changes them. */
function useKept(flow: string) {
  const kept = useRef<{ readonly step: string; readonly as: string; readonly revision: string | null } | null>(null);
  return async (sent: NonNullable<ReturnType<typeof wordsOf>>) => {
    const as = JSON.stringify(sent);
    if (kept.current?.as === as) return { ok: true, step: kept.current.step } as const;
    const { step, revision } = kept.current ?? { step: callId(), revision: null };
    const answer = await api.keep({ id: flow, step }, { words: sent, revision });
    if (!answer.ok) {
      // They may have been kept though no answer came, so the next press gives them to a call of another ID.
      kept.current = null;
      return { ...answer, step };
    }
    kept.current = { step, as, revision: answer.body.call.revision };
    return { ok: true, step } as const;
  };
}

interface Props {
  readonly to: AddTo;
  readonly place: string;
  readonly onDone: () => void;
  readonly onCancel: () => void;
  readonly reread: () => Promise<void>;
}

export function AddCall({ to, place: first, onDone, onCancel, reread }: Props) {
  const { flow, editing } = to;
  const { call_kinds: kinds = [] } = flow;
  const [asked, setPlace] = useState(first);
  const [chosen, setTyped] = useState<CallTyped>(NEW_CALL);
  // Asked for again where its kind has been retired since.
  const typed = kindOf(kinds, chosen.kind) === undefined ? { ...chosen, kind: "" } : chosen;
  const [longest, setLongest] = useState<Length>(A_DAY);
  const [language, setLanguage] = useState<Language>("en");
  const places = useMemo(() => placesFor(to, "call"), [to]);
  // Asked for again where someone else has taken it out of the flow since.
  const place = places.some(([each]) => each === asked) ? asked : "";
  const keepWords = useKept(flow.id);
  const step = useSendSaid(to, reread);
  // The box of a language is there only while it is read, so what is typed in either is told of here.
  useTyped("name", typed.name);
  useTyped("en", typed.text.en);
  useTyped("hi", typed.text.hi);
  const type = (change: Partial<CallTyped>) => {
    setTyped({ ...typed, ...change });
  };
  const missing = [...(place === "" ? ["place"] : []), ...missingOf(typed)];
  const isUnwritten = missing.length === 1 && missing[0] === "text_en";
  const send = async () => {
    const as = JSON.stringify([asked, typed, longest]);
    const landed = step.landed(as);
    if (landed !== null) return landed;
    // The words are written in English first, so what is missing of them is asked for there.
    if (isUnwritten) {
      setLanguage("en");
      return { ok: false, code: "invalid_request", fields: missing } as const;
    }
    const sent = wordsOf(typed, longest);
    if (sent === null) return { ok: false, code: "unknown" } as const;
    const answer = await keepWords(sent);
    const isIt = ({ id }: FlowStep) => id === answer.step;
    const press = { as, said: JSON.stringify(sent), place, isIt };
    if (!answer.ok) {
      if (answer.code !== "invalid_request") step.unsure(press);
      const { refused, language: its } = inItsBoxes(answer);
      if (its !== null) setLanguage(its);
      return refused;
    }
    const { tries, hours_apart } = sent;
    const added = { id: answer.step, call_kind: typed.kind, name: typed.name.trim(), tries, hours_apart, longest };
    return step.send(press, callAdded(flow, place, added));
  };
  const areHours = wrongTries(typed.tries) === "apart";
  return (
    <AddForm
      title={words.add.call}
      titledByPanel
      words={{ add: words.add.call }}
      errors={{
        ...callSaid.errors,
        ...editing.errors,
        held: words.add.held,
        call_kind: callSaid.errors.kind,
        place: copy.missing.place,
        called: copy.missing.name,
        text_en: callSaid.errors.empty,
        text_hi: callSaid.errors.empty,
        tries: areHours ? callSaid.tries.notApart(MOST_APART) : callSaid.tries.notTries(MOST_TRIES),
      }}
      boxes={["call_kind", "place", "called", "text_en", "text_hi", "tries"]}
      missing={isUnwritten ? null : missing}
      send={send}
      onAdded={onDone}
      onCancel={onCancel}
    >
      <div className={form.fields}>
        <AboutBoxes typed={typed} type={type} kinds={kinds} place={place} places={places} onPlace={setPlace} />
        <SaysBoxes typed={typed} type={type} language={language} onLanguage={setLanguage} />
        <OfItsKind kinds={kinds} kind={typed.kind} />
        <TimesBoxes typed={typed} type={type} longest={longest} onLongest={setLongest} />
      </div>
    </AddForm>
  );
}
