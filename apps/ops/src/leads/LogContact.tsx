// A contact with a lead, logged (docs/decisions/0413-leads-for-growth.md): how, what came of it, a note and when to
// contact them next. Once they are spoken to, whether they wear a patch and the city they are in, until each is known;
// and why they are lost, for one not interested, a wrong number, or one who has not answered as often as ops set.

import { ChoiceGroup, DateInput, Checkbox, Field, Radio, TextArea } from "@maneman/ui/Field";
import { SelectField } from "@maneman/ui/FieldRows";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { Note } from "@maneman/ui/Note";
import { Refused } from "@maneman/ui/Refusal";
import { Segmented } from "@maneman/ui/Segmented";
import { SubmitButton } from "@maneman/ui/SubmitButton";
import { TimeInput } from "@maneman/ui/TimeInput";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import form from "@maneman/ui/forms.module.css";
import { apiNow } from "@maneman/web-kit/clock";
import { addDays, indiaInstant, todayInIndia } from "@maneman/web-kit/dates";
import { boxError, type Failure } from "@maneman/web-kit/refusal";
import { CONTACT_NOTE_MAX, CONTACT_OUTCOMES, CONTACT_WAYS, ELSEWHERE } from "@rules/policy/leads.ts";
import { useId, useState } from "react";
import { PATCH_BOXES, PatchFields, usePatchAsked, type PatchAsked } from "../clients/index.ts";
import { leads } from "../content/leads.ts";
import { calledOf } from "../lib/called.ts";
import { leadsApi, type Lead, type LeadChoices, type LeadContact } from "./leads-api.ts";
import { LostFields, useLostAsked, type LostAsked } from "./LostFields.tsx";

const copy = leads.log;

type Way = LeadContact["way"];
type Outcome = LeadContact["outcome"];

/** The hour the next day's call is set for until another is picked, in Care's hours every day. */
const NEXT_DAY_AT = "11:00";

/** The reasons a wrong number, and one who has not answered as often as ops set, open at. */
const WRONG_NUMBER = "wrong_number";
const NEVER_ANSWERED = "never_answered";
/** The form's boxes, each by the last of its name as a refusal has it: "lost.try_on" is the try_on box's. */
const BOXES = ["note", "follow_up_at", "day", "time", "city", ...PATCH_BOXES, "reason", "objection", "try_on"];

/** What is missing of the patch they say they wear: its type, or the rest of a month. */
const halfSaid = ({ said, parts }: PatchAsked): string[] => (said === null ? ["kind"] : parts);

/** The contact being logged: what the boxes hold, and what of it to send; null until it can go. */
function useContact(lead: Lead, choices: LeadChoices) {
  const [way, setWay] = useState<Way>("call");
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [note, setNote] = useState("");
  // Nobody is called tomorrow who asked us not to contact them, unless staff say so.
  const [day, setDay] = useState(() => (lead.no_contact ? "" : addDays(todayInIndia(apiNow()), 1)));
  const [time, setTime] = useState(lead.no_contact ? "" : NEXT_DAY_AT);
  const [wears, setWears] = useState<boolean | null>(null);
  const [city, setCity] = useState("");
  const [givenUp, setGivenUp] = useState(false);
  const patch = usePatchAsked(null, choices.months_worn);
  const lost = useLostAsked({ never: lead.no_contact });
  const wrong = useLostAsked({ reason: WRONG_NUMBER });
  const unanswered = useLostAsked({ reason: NEVER_ANSWERED, never: lead.no_contact });
  const spoke = outcome === "spoke";
  // This one not answered too, the tries are as many as ops set before a lead is given up.
  const mayGiveUp = outcome === "no_answer" && lead.tries + 1 >= choices.tries;
  const isLost = outcome === "not_interested" || outcome === "wrong" || (mayGiveUp && givenUp);
  const whys: Partial<Record<Outcome, LostAsked>> = { wrong, no_answer: unanswered };
  const why = (outcome === null ? undefined : whys[outcome]) ?? lost;
  const asksPatch = spoke && lead.patch === null;
  const asksCity = spoke && lead.city === null;
  const worn = asksPatch && wears === true ? patch.said : null;
  const noPatch =
    asksPatch && wears === false ? ({ kind: "none", fitted_month: null, ends_month: null } as const) : null;
  const body = (): LeadContact | null => {
    if (outcome === null || (isLost && why.said === null)) return null;
    const written = note.trim();
    const said = worn ?? noPatch;
    return {
      way,
      outcome,
      ...(written === "" ? {} : { note: written }),
      ...(isLost || day === "" || time === "" ? {} : { follow_up_at: indiaInstant(day, time).toISOString() }),
      ...(said === null ? {} : { patch: said }),
      ...(asksCity && city !== "" ? { city } : {}),
      ...(isLost && why.said !== null ? { lost: why.said } : {}),
    };
  };
  return {
    ...{ way, setWay, outcome, setOutcome, note, setNote, day, setDay, time, setTime, wears, setWears, city, setCity },
    ...{ givenUp, setGivenUp, patch, why, mayGiveUp, isLost, asksPatch, asksCity, body },
    /** The boxes left half said: a patch with no type, a month part typed, a day with no time or a time with no day. */
    parts: [
      ...(asksPatch && wears === true ? halfSaid(patch) : []),
      ...(outcome !== null && !isLost && day === "" && time !== "" ? ["day"] : []),
      ...(outcome !== null && !isLost && day !== "" && time === "" ? ["time"] : []),
    ],
  };
}
type Contact = ReturnType<typeof useContact>;

/** Whether they wear a patch now, and which; asked until it is answered. */
function PatchAsk(props: {
  contact: Contact;
  patch: PatchAsked;
  busy: boolean;
  refused: (box: string) => string | null;
}) {
  const { contact, busy, refused } = props;
  return (
    <>
      <ChoiceGroup legend={copy.wears} inline className={form.wide}>
        {([true, false] as const).map((wears) => (
          <Radio
            key={String(wears)}
            name="wears"
            label={wears ? copy.yes : copy.no}
            checked={contact.wears === wears}
            disabled={busy}
            onChange={() => {
              contact.setWears(wears);
            }}
          />
        ))}
      </ChoiceGroup>
      {contact.wears === true && <PatchFields asked={props.patch} busy={busy} onlyWorn refused={refused} />}
    </>
  );
}

/** When they are contacted next: a day and a time, either left empty for no follow-up. */
function FollowUp(props: { contact: Contact; busy: boolean; refused: (box: string) => string | null }) {
  const { contact, busy, refused } = props;
  return (
    <>
      <Field label={copy.followUp} error={refused("follow_up_at") ?? refused("day")}>
        {(control) => (
          <DateInput
            {...control}
            min={todayInIndia(apiNow())}
            value={contact.day}
            disabled={busy}
            onChange={(event) => {
              contact.setDay(event.target.value);
            }}
          />
        )}
      </Field>
      <Field label={copy.time} error={refused("time")}>
        {(control) => (
          <TimeInput
            {...control}
            value={contact.time}
            disabled={busy}
            onChange={(event) => {
              contact.setTime(event.target.value);
            }}
          />
        )}
      </Field>
    </>
  );
}

/** What a call unanswered adds: how many have been, and, after as many as ops set, that they are given up. */
function Unanswered({ lead, contact, busy }: { lead: Lead; contact: Contact; busy: boolean }) {
  return (
    <>
      {lead.tries > 0 && (
        <div className={form.wide}>
          <Note>{copy.tried(lead.tries)}</Note>
        </div>
      )}
      {contact.mayGiveUp && (
        <Checkbox
          className={form.wide}
          label={leads.lost.open}
          checked={contact.givenUp}
          disabled={busy}
          onChange={(event) => {
            contact.setGivenUp(event.target.checked);
          }}
        />
      )}
    </>
  );
}

/** What is asked beside why they are lost, by what happened. */
const BESIDE = { wrong: "nothing", no_answer: "again", not_interested: "all", spoke: "all", later: "all" } as const;

/** What each outcome asks beside the note: the calls unanswered, why they are lost, or what they said of themselves. */
function AskedOf(props: {
  lead: Lead;
  choices: LeadChoices;
  contact: Contact;
  why: LostAsked;
  busy: boolean;
  refused: (box: string) => string | null;
}) {
  const { lead, choices, contact, busy, refused } = props;
  return (
    <>
      {contact.outcome === "no_answer" && <Unanswered lead={lead} contact={contact} busy={busy} />}
      {contact.isLost && contact.outcome !== null && (
        <LostFields
          asked={props.why}
          reasons={choices.lost_reasons}
          busy={busy}
          beside={BESIDE[contact.outcome]}
          refused={refused}
        />
      )}
      {contact.asksPatch && <PatchAsk contact={contact} patch={contact.patch} busy={busy} refused={refused} />}
      {contact.asksCity && (
        <SelectField
          label={copy.city}
          error={refused("city")}
          value={contact.city}
          choices={[
            ["", copy.choose],
            ...choices.cities.map((name) => [name, name] as const),
            [ELSEWHERE, copy.elsewhere],
          ]}
          onChange={contact.setCity}
        />
      )}
    </>
  );
}

function ContactBoxes(props: {
  lead: Lead;
  choices: LeadChoices;
  contact: Contact;
  busy: boolean;
  refused: (box: string) => string | null;
}) {
  const { lead, choices, contact, busy, refused } = props;
  return (
    <div className={form.fields}>
      {lead.no_contact && (
        <div className={form.wide}>
          <Note>{leads.neverContact}</Note>
        </div>
      )}
      <div className={form.wide}>
        <Segmented
          label={copy.how}
          options={CONTACT_WAYS.map((each) => [each, copy.ways[each]] as const)}
          value={contact.way}
          onChange={contact.setWay}
        />
      </div>
      <ChoiceGroup legend={copy.what} className={form.wide}>
        {CONTACT_OUTCOMES.map((each) => (
          <Radio
            key={each}
            name="outcome"
            label={copy.outcomes[each]}
            checked={contact.outcome === each}
            disabled={busy}
            onChange={() => {
              contact.setOutcome(each);
            }}
          />
        ))}
      </ChoiceGroup>
      <AskedOf lead={lead} choices={choices} contact={contact} why={contact.why} busy={busy} refused={refused} />
      <Field label={copy.note} className={form.wide} error={refused("note")}>
        {(control) => (
          <TextArea
            {...control}
            rows={3}
            maxLength={CONTACT_NOTE_MAX}
            value={contact.note}
            disabled={busy}
            onChange={(event) => {
              contact.setNote(event.target.value);
            }}
          />
        )}
      </Field>
      {!contact.isLost && contact.outcome !== null && <FollowUp contact={contact} busy={busy} refused={refused} />}
    </div>
  );
}

export function LogContact(props: {
  readonly lead: Lead;
  readonly choices: LeadChoices;
  readonly onSaved: (lead: Lead) => void;
  readonly onClose: () => void;
}) {
  const { lead, choices } = props;
  const id = useId();
  const contact = useContact(lead, choices);
  const [failed, setFailed] = useState<Failure | null>(null);
  const [busy, once] = useOneAtATime();
  const refused = (box: string) => boxError(copy.errors, failed, box);
  const save = () =>
    once(async () => {
      const body = contact.body();
      if (body === null) return;
      if (contact.parts.length > 0) {
        setFailed({ code: "invalid_request", fields: contact.parts });
        return;
      }
      setFailed(null);
      const answer = await leadsApi.logContact(lead.id, body);
      if (answer.ok) props.onSaved(answer.body);
      else setFailed(answer);
    });
  return (
    <FormDrawer
      title={copy.title(calledOf(lead.name, lead.mobile))}
      busy={busy}
      onClose={props.onClose}
      foot={
        <SubmitButton form={id} busy={busy} disabled={contact.body() === null}>
          {busy ? copy.saving : copy.save}
        </SubmitButton>
      }
    >
      <form
        id={id}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <ContactBoxes lead={lead} choices={choices} contact={contact} busy={busy} refused={refused} />
        <Refused failed={failed} errors={copy.errors} boxes={BOXES} />
      </form>
    </FormDrawer>
  );
}
