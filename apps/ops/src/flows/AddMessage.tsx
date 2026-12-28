// A new message, in the drawer at a flow's right (./AddDrawer.tsx): its words are kept first, then its step in the
// flow's draft. Nobody gets it until its words are approved and the flow is published.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { AddForm } from "@maneman/ui/AddForm";
import { classes } from "@maneman/ui/classes";
import { Field, TextInput } from "@maneman/ui/Field";
import { Icon } from "@maneman/ui/Icon";
import { Segmented } from "@maneman/ui/Segmented";
import form from "@maneman/ui/forms.module.css";
import type { FlowStep } from "@rules/policy/flows.ts";
import { consentOfOwn, LONGEST_MESSAGE, LONGEST_MESSAGE_NAME, OWN_MESSAGE_KINDS } from "@rules/policy/own-messages.ts";
import { useMemo, useRef, useState } from "react";
import { adding as copy } from "../content/flow-add.ts";
import { drawers, editing as words } from "../content/flow-drawers.ts";
import { said } from "../content/said.ts";
import { goesOpen, latesOpen, placesFor, type AddTo } from "./adding.ts";
import { howLate } from "./drawer-words.ts";
import { freshId, messageAdded, type NewMessage } from "./flow-edit.ts";
import { KeySelect } from "./KeySelect.tsx";
import { messageWordsApi as api } from "./message-words-api.ts";
import {
  detailsOf,
  inItsLanguage,
  missingOf,
  NEW_MESSAGE,
  SAYS_BOXES,
  sentOf,
  type MessageTyped,
} from "./new-message.ts";
import { LANGUAGES, type Detail, type Language } from "./said.ts";
import { WordsBox } from "./SaidTop.tsx";
import { goesWords } from "./step-words.ts";
import { useTyped } from "../lib/Unsaved.tsx";
import { useSendSaid } from "./useSendSaid.ts";
import add from "./add-said.module.css";
import styles from "./said.module.css";

const BOXES = ["place", "name", "kind", ...SAYS_BOXES];

/** When it goes at a place and how late it may, each as the place takes it; the first where what was chosen is not. */
function useTimes(to: AddTo, place: string) {
  const [goes, setGoes] = useState<NewMessage["goes"]>("any_time");
  const [late, setLate] = useState<ReturnType<typeof latesOpen>[number]>("any");
  const offered = useMemo(() => ({ goes: goesOpen(to, place), lates: latesOpen(to, place) }), [to, place]);
  return {
    ...offered,
    chosen: [goes, late],
    at: offered.goes.includes(goes) ? goes : (offered.goes[0] ?? "from_reminder_hour"),
    late: offered.lates.includes(late) ? late : "any",
    setGoes: (key: string) => {
      setGoes(offered.goes.find((each) => each === key) ?? "any_time");
    },
    setLate: (key: string) => {
      setLate(offered.lates.find((each) => each === key) ?? "any");
    },
  } as const;
}

function Times({ to, place, times }: { to: AddTo; place: string; times: ReturnType<typeof useTimes> }) {
  const { flow, editing } = to;
  const blank = { id: freshId("message", editing.versions), template: "", goes: times.at } as const;
  const stands = (late: NewMessage["late"]) => ({ ...blank, late, kind: "message", next: "" }) as const;
  const lates = times.lates.map((late) => {
    const definition = messageAdded(flow, place, { ...blank, late }) ?? flow.definition;
    return [late, howLate({ ...flow, definition }, stands(late))] as const;
  });
  return (
    <>
      <Field label={drawers.goes} className={form.field}>
        {(control) => (
          <KeySelect
            control={control}
            value={times.at}
            choices={times.goes.map((goes) => [goes, goesWords(flow, { ...stands("any"), goes })] as const)}
            onChange={times.setGoes}
          />
        )}
      </Field>
      <Field label={drawers.howLate} className={form.field}>
        {(control) => <KeySelect control={control} value={times.late} choices={lates} onChange={times.setLate} />}
      </Field>
    </>
  );
}

interface BoxesProps {
  readonly typed: MessageTyped;
  readonly type: (change: Partial<MessageTyped>) => void;
}

/** Where it stands, what ops call it, and its kind, which brings its consent. */
function AboutBoxes(
  props: BoxesProps & {
    readonly place: string;
    readonly places: ReturnType<typeof placesFor>;
    readonly onPlace: (place: string) => void;
  },
) {
  const { typed, type, place, places, onPlace } = props;
  return (
    <>
      <Field label={drawers.comesAfter} className={form.field} box="place">
        {(control) => <KeySelect control={control} value={place} choices={places} onChange={onPlace} />}
      </Field>
      <Field label={copy.name} className={form.field} box="name">
        {(control) => (
          <TextInput
            {...control}
            width="area"
            maxLength={LONGEST_MESSAGE_NAME}
            value={typed.name}
            onChange={(event) => {
              type({ name: event.target.value });
            }}
          />
        )}
      </Field>
      <Field label={copy.kind} className={form.field} box="kind">
        {(control) => (
          <KeySelect
            control={control}
            value={typed.kind}
            choices={OWN_MESSAGE_KINDS.map((kind) => [kind, copy.kinds[kind]] as const)}
            onChange={(key) => {
              type({ kind: OWN_MESSAGE_KINDS.find((kind) => kind === key) ?? "" });
            }}
          />
        )}
      </Field>
      {typed.kind !== "" && (
        <Field label={drawers.consent} className={classes(form.field, add.beside)}>
          {({ id }) => (
            <output id={id} className={add.shown}>
              {drawers.consents[consentOfOwn(typed.kind === "visit" ? "visit" : "promotional")]}
            </output>
          )}
        </Field>
      )}
    </>
  );
}

/** What it says in each language, and its buttons. */
function SaysBoxes(
  props: BoxesProps & {
    readonly details: readonly Detail[];
    readonly language: Language;
    readonly onLanguage: (language: Language) => void;
  },
) {
  const { typed, type, details, language, onLanguage } = props;
  return (
    <>
      <div className={classes(form.field, form.wide, add.languages)}>
        <Segmented label={said.language} options={LANGUAGES} value={language} onChange={onLanguage} />
      </div>
      <Field key={language} label={copy.words} className={classes(form.field, form.wide)} box={`text_${language}`}>
        {(control) => (
          <WordsBox
            control={control}
            said={{ look: "read", details, longest: LONGEST_MESSAGE }}
            over={null}
            language={language}
            typed={typed.text[language]}
            type={(text) => {
              type({ text: { ...typed.text, [language]: text } });
            }}
          />
        )}
      </Field>
      <Field label={drawers.button} className={form.field} box={`labels_${language}`}>
        {(control) => (
          <TextInput
            {...control}
            width="area"
            lang={language}
            value={typed.label[language]}
            onChange={(event) => {
              type({ label: { ...typed.label, [language]: event.target.value }, hasButton: true });
            }}
          />
        )}
      </Field>
      <Field label={copy.buttonOpens} className={form.field}>
        {(control) => (
          <KeySelect
            control={control}
            value={typed.hasButton ? "page" : "none"}
            choices={[
              ["none", copy.opens.none],
              ["page", copy.opens.page],
            ]}
            onChange={(key) => {
              type(key === "page" ? { hasButton: true } : { hasButton: false, label: NEW_MESSAGE.label });
            }}
          />
        )}
      </Field>
      {typed.kind === "promotional" && (
        <Field label={drawers.stopButton} className={classes(form.field, form.wide)}>
          {({ id }) => (
            <output id={id} className={add.shown}>
              <span lang={language}>{copy.stop[language]}</span>
              <span className={styles.lock} role="img" aria-label={said.stopKept} title={said.stopKept}>
                <Icon d={ACTION_ICONS.lock} size="xs" />
              </span>
            </output>
          )}
        </Field>
      )}
    </>
  );
}

interface Props {
  readonly to: AddTo;
  readonly place: string;
  readonly onDone: () => void;
  readonly onCancel: () => void;
  readonly reread: () => Promise<void>;
}

export function AddMessage({ to, place: first, onDone, onCancel, reread }: Props) {
  const { flow, editing } = to;
  const [asked, setPlace] = useState(first);
  const [typed, setTyped] = useState<MessageTyped>(NEW_MESSAGE);
  const [language, setLanguage] = useState<Language>("en");
  const places = useMemo(() => placesFor(to, "message"), [to]);
  // Asked for again where someone else has taken it out of the flow since.
  const place = places.some(([each]) => each === asked) ? asked : "";
  // Until it is chosen again, when it goes stands as it would at the first place there is.
  const timed = place === "" ? (places[0]?.[0] ?? "") : place;
  const times = useTimes(to, timed);
  const step = useSendSaid(to, reread);
  const details = useMemo(() => detailsOf(flow.definition), [flow]);
  // The words kept by a press whose step was then refused: the next press, of the same words, does not keep them twice.
  const kept = useRef<{ readonly as: string; readonly message: string } | null>(null);
  // The boxes of a language are there only while it is read, so what is typed in either is told of here.
  useTyped("name", typed.name);
  useTyped("en", typed.text.en + typed.label.en);
  useTyped("hi", typed.text.hi + typed.label.hi);
  const type = (change: Partial<MessageTyped>) => {
    setTyped({ ...typed, ...change });
  };
  const keepWords = async () => {
    const sent = sentOf(flow.id, typed, details);
    if (sent === null) return { ok: false, code: "unknown" } as const;
    const as = JSON.stringify(sent);
    if (kept.current?.as === as) return { ok: true, message: kept.current.message } as const;
    const answer = await api.add(sent);
    if (!answer.ok) {
      const { refused, language: its } = inItsLanguage(answer);
      if (its !== null) setLanguage(its);
      return refused;
    }
    const { message } = answer.body.message;
    kept.current = { as, message };
    return { ok: true, message } as const;
  };
  const missing = place === "" ? "place" : missingOf(typed);
  const isOfWords = SAYS_BOXES.some((box) => box === missing);
  const send = async () => {
    const as = JSON.stringify([asked, typed, times.chosen]);
    const landed = step.landed(as);
    if (landed !== null) return landed;
    // The words are written in English first, so what is missing of them is asked for there.
    if (missing !== null) {
      setLanguage("en");
      return { ok: false, code: "invalid_request", fields: [missing] } as const;
    }
    const answer = await keepWords();
    if (!answer.ok) return answer;
    const id = freshId("message", editing.versions);
    const added = { id, template: answer.message, goes: times.at, late: times.late };
    const isIt = (each: FlowStep) => each.kind === "message" && each.template === answer.message;
    return step.send({ as, said: answer.message, place, isIt }, messageAdded(flow, place, added));
  };
  return (
    <AddForm
      asks={false}
      title={words.add.message}
      titledByPanel
      words={{ add: words.add.message }}
      errors={{
        ...said.errors,
        ...editing.errors,
        ...copy.missing,
        held: words.add.held,
        ...Object.fromEntries(SAYS_BOXES.map((box) => [box, said.errors.empty])),
      }}
      boxes={BOXES}
      missing={isOfWords ? null : missing}
      send={send}
      onAdded={onDone}
      onCancel={onCancel}
    >
      <div className={form.fields}>
        <AboutBoxes typed={typed} type={type} place={place} places={places} onPlace={setPlace} />
        <SaysBoxes typed={typed} type={type} details={details} language={language} onLanguage={setLanguage} />
        {timed !== "" && <Times to={to} place={timed} times={times} />}
      </div>
    </AddForm>
  );
}
