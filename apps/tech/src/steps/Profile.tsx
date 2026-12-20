// The client's hair profile, which no board draws (docs/decisions/0106-a-clients-hair-profile.md): a consultation's
// step, and a one visit's and a first fit's once the piece is chosen and fitted, just before the after photographs.
//
// Two pages under the one step: what the client is asked (at a demo their birth year, then the Norwood stage, the remedies they have tried and their
// skin, which need no consent of their own), then what the technician measures and matches (the base, the colour and
// style the hair patch is made to, and how it is fixed). Each page starts from the client's profile as it stands, or
// from what the API refused, and the step sends the profile whole: each version is the profile as it was then.
//
// Figures are typed, to one decimal, and checked against the API's ranges before Next takes them. Everything else is
// one tap, as a radio is; a remedy is one tap on or off. The Norwood stage is needed before Next.

import { Field, TextInput } from "@maneman/ui/Field";
import { capsLook } from "@maneman/ui/Caps";
import { useEffect, useId, useState } from "react";
import type { FitSpec, HairProfile, History, Job, ProfileRequest } from "../api.ts";
import { profile as copy, steps as stepsCopy, visit } from "../content.ts";
import { todayInIndia } from "../lib/when.ts";
import { JobFailed } from "../frame/JobFailed.tsx";
import { ScreenLoading } from "../frame/States.tsx";
import { put, remove } from "../store/db.ts";
import type { Queued } from "../store/outbox.ts";
import {
  bodyOf,
  COLOURS,
  DENSITIES,
  FIRST_TRANSPLANT_YEAR,
  fitFilledIn,
  greyBox,
  fitFormOf,
  fitOf,
  GREY_PERCENT,
  historyFilledIn,
  historyFormOf,
  historyOf,
  MEASUREMENTS,
  toggleRemedy,
  typedFigures,
  wholeOf,
  yearOf,
  type Choices,
  type FitForm,
  type HistoryForm,
  type Measurement,
} from "@maneman/web-kit/hair-profile";
import { FIRST_BIRTH_YEAR, lastBirthYear } from "@rules/policy/birth-year.ts";
import { asksBirthYear } from "@rules/policy/hair-profile.ts";
import { Chips, Figure, type Option } from "./ProfileFields.tsx";
import { useDraft, type Draft as DraftOf } from "./drafts.ts";
import { StepFrame } from "./StepFrame.tsx";
import { useStep } from "./useStep.ts";
import { stoppedOf } from "./stopped.ts";
import shared from "./steps.module.css";
import styles from "./profile.module.css";
import { SectionHead } from "@maneman/ui/SectionHead";
import { dayMonth } from "@maneman/web-kit/dates";

type Page = "ask" | "measure_and_match";

type Draft = DraftOf<"profile_draft">;

const BASE: readonly Measurement[] = ["base_length_in", "base_width_in"];

/** The name of the first of these figures typed outside its range; null if none is. */
function outOfRange(form: FitForm, keys: readonly (Measurement | "grey_percent")[]): string | null {
  const typed = typedFigures(form.figures);
  const key = keys.find((each) => typed[each] === "invalid");
  if (key === undefined) return null;
  return key === "grey_percent" ? copy.sections.grey : copy.measurements[key];
}

const yearNow = () => Number(todayInIndia().slice(0, 4));

/** The birth years taken this year, the first and the last. */
const birthYears = () => ({ min: FIRST_BIRTH_YEAR, max: lastBirthYear(yearNow()) });

/** The birth year's box as it reads: as typed, else as the card has it. */
const birthYearShown = (typed: string | null, job: Job): string => typed ?? String(job.birth_year ?? "");

/**
 * What holds Next back on the first page: the Norwood stage, which every profile needs, then a year out of its range.
 */
function askUnfinished(form: FitForm, history: HistoryForm, birthYear: string): string | null {
  if (form.choices.norwood_stage === null) return copy.chooseStage;
  if (wholeOf(birthYear, birthYears()) === "invalid") return copy.checkFigure(copy.birthYear);
  return yearOf(history, yearNow()) === "invalid" ? copy.checkFigure(copy.history.year) : null;
}

/** The page a draft was left on; one kept by a build that had other pages opens on the first. */
const pageOf = (kept: Draft | null): Page => (kept?.page === "measure_and_match" ? "measure_and_match" : "ask");

/** A list's choices in the order its words are written, each code with its words. */
function optionsOf<K extends string>(labels: Readonly<Record<K, string>>): Option<K>[] {
  return (Object.keys(labels) as K[]).map((id) => ({ id, label: labels[id] }));
}

// Read as the step is drawn, so each label is in the language now.
const colourOptions = () => COLOURS.map((id) => ({ id, label: copy.colours[id] }));
const densityOptions = () => DENSITIES.map((id) => ({ id, label: copy.densities[id] }));

/** The products the card offers, and the one the profile names if it is no longer offered, so it can be seen. */
function productOptions(job: Job, latest: HairProfile | null): Option<string>[] {
  const offered = job.products.map((product) => ({ id: product.tier, label: product.name }));
  const kept = latest?.fit.product ?? null;
  if (kept === null || offered.some((option) => option.id === kept)) return offered;
  return [...offered, { id: kept, label: latest?.fit.product_name ?? kept }];
}

/**
 * Where the form starts: what the API refused, being put right, else the client's profile as the card holds it. The
 * version it started from goes with the write.
 */
function startingPoint(
  job: Job,
  refused: Queued | null,
): { fit: FitSpec | null; history: History | null; basedOn: string | null; birthYear: string | null } {
  const sent = (refused?.body ?? null) as ProfileRequest | null;
  if (sent !== null) {
    const birthYear = sent.birth_year === undefined ? null : String(sent.birth_year ?? "");
    return { fit: sent.fit, history: sent.history, basedOn: sent.based_on, birthYear };
  }
  const latest = job.profile;
  return { fit: latest?.fit ?? null, history: latest?.history ?? null, basedOn: latest?.id ?? null, birthYear: null };
}

/** A list's choice on the fit spec: what choosing one does, and whether one is the one chosen. */
function choosing(form: FitForm, onChange: (form: FitForm) => void) {
  return {
    choose:
      <K extends keyof Choices>(key: K) =>
      (id: NonNullable<Choices[K]>) => {
        onChange({ ...form, choices: { ...form.choices, [key]: id } });
      },
    chosen:
      <K extends keyof Choices>(key: K) =>
      (id: NonNullable<Choices[K]>) =>
        form.choices[key] === id,
  };
}

/** Where the profile starts: a new client's empty, the client's own answers, or the consultation's, by its day. */
function startedFrom({ profile }: Job): string {
  if (profile === null) return copy.newClient;
  if (profile.measured_at === null) return copy.fromClient;
  return copy.fromConsultation(dayMonth(profile.measured_at.slice(0, 10)));
}

/** The year they were born: what is wrong with it is said once it is four figures long, or left. */
function BirthYear({ value, onChange }: { value: string; onChange: (year: string) => void }) {
  const [left, setLeft] = useState(false);
  const years = birthYears();
  const said = left || value.trim().length >= 4;
  return (
    <div className={shared.field}>
      <Figure
        label={copy.birthYear}
        value={value}
        invalid={said && wholeOf(value, years) === "invalid"}
        hint={copy.birthYearRange(years.min, years.max)}
        onChange={(year) => {
          setLeft(false);
          onChange(year);
        }}
        onLeave={() => {
          setLeft(true);
        }}
      />
    </div>
  );
}

/** The first page: what the client is asked, or asked to check where the profile holds it already. */
function AskFields({
  job,
  fit,
  history,
  birthYear,
  onFit,
  onHistory,
  onBirthYear,
}: {
  job: Job;
  fit: FitForm;
  history: HistoryForm;
  birthYear: string;
  onFit: (form: FitForm) => void;
  onHistory: (form: HistoryForm) => void;
  onBirthYear: (year: string) => void;
}) {
  const { choose, chosen } = choosing(fit, onFit);
  const thisYear = yearNow();
  return (
    <>
      <SectionHead
        className={styles.pageHead}
        ruled={false}
        title={job.profile === null ? copy.askHead : copy.checkHead}
        end={startedFrom(job)}
      />
      {asksBirthYear(job.type, job.one_visit) && <BirthYear value={birthYear} onChange={onBirthYear} />}
      <Chips
        title={copy.sections.stage}
        options={optionsOf(copy.stages)}
        isChosen={chosen("norwood_stage")}
        onChoose={choose("norwood_stage")}
      />
      <Chips
        title={copy.history.remedies}
        options={optionsOf(copy.remedies)}
        isChosen={(id) => history.remedies.includes(id)}
        onChoose={(id) => {
          onHistory({ ...history, remedies: toggleRemedy(history.remedies, id) });
        }}
        many
      />
      {history.remedies.includes("transplant") && (
        <div className={shared.field}>
          <Figure
            label={copy.history.year}
            value={history.year}
            invalid={yearOf(history, thisYear) === "invalid"}
            hint={copy.yearRange(FIRST_TRANSPLANT_YEAR, thisYear)}
            onChange={(year) => {
              onHistory({ ...history, year });
            }}
          />
        </div>
      )}
      <Field className={shared.field} label={copy.history.skin} look={{ label: shared.fieldLabel }}>
        {(control) => (
          <TextInput
            {...control}
            className={shared.box64}
            value={history.skin}
            maxLength={200}
            autoComplete="off"
            onChange={(event) => {
              onHistory({ ...history, skin: event.target.value });
            }}
          />
        )}
      </Field>
    </>
  );
}

/** The base's figures, typed off the tape. */
function BaseFields({ form, onChange }: { form: FitForm; onChange: (form: FitForm) => void }) {
  const typed = typedFigures(form.figures);
  const baseId = useId();
  const howId = useId();
  return (
    <section className={shared.field} aria-labelledby={baseId}>
      <h2 className={capsLook(shared.fieldTitle)} id={baseId}>
        {copy.sections.base}
      </h2>
      <p className={styles.how} id={howId}>
        {copy.sections.baseHow}
      </p>
      <div className={styles.figures}>
        {BASE.map((key) => (
          <Figure
            key={key}
            describedBy={howId}
            label={copy.measurements[key]}
            value={form.figures[key]}
            invalid={typed[key] === "invalid"}
            hint={copy.range(MEASUREMENTS[key].min, MEASUREMENTS[key].max)}
            onChange={(text) => {
              onChange({ ...form, figures: { ...form.figures, [key]: text } });
            }}
          />
        ))}
      </div>
    </section>
  );
}

/** The second page: the base, the colour and style the hair patch is matched to, and how it is fixed. */
function MatchFields({
  form,
  products,
  onChange,
}: {
  form: FitForm;
  products: readonly Option<string>[];
  onChange: (form: FitForm) => void;
}) {
  const { choose, chosen } = choosing(form, onChange);
  const onGrey = (text: string) => {
    onChange({ ...form, figures: { ...form.figures, grey_percent: text } });
  };
  return (
    <>
      <BaseFields form={form} onChange={onChange} />
      <Chips
        title={copy.sections.colour}
        options={colourOptions()}
        isChosen={chosen("colour")}
        onChoose={choose("colour")}
      />
      <div className={shared.field}>
        <Figure
          label={copy.sections.grey}
          value={form.figures.grey_percent}
          invalid={typedFigures(form.figures).grey_percent === "invalid"}
          hint={copy.greyRange(GREY_PERCENT.min, GREY_PERCENT.max)}
          own={greyBox(form.figures.grey_percent, onGrey)}
          onChange={onGrey}
        />
      </div>
      <Chips
        title={copy.sections.density}
        options={densityOptions()}
        isChosen={chosen("density_percent")}
        onChoose={choose("density_percent")}
      />
      {products.length > 0 && (
        <Chips
          title={copy.sections.product}
          options={products}
          isChosen={chosen("product")}
          onChoose={choose("product")}
        />
      )}
      <Chips
        title={copy.sections.attachment}
        options={optionsOf(copy.attachments)}
        isChosen={chosen("attachment")}
        onChoose={choose("attachment")}
      />
    </>
  );
}

/**
 * What the step's pages hold: what was typed before the app closed, else the client's profile. A version read since it
 * was begun, as the client's own answers are when the phone had no signal, fills in what is still blank.
 */
function useTyped(job: Job, kept: Draft | null, start: ReturnType<typeof startingPoint>) {
  const latest = job.profile?.id ?? null;
  const [fit, setFit] = useState<FitForm>(() => kept?.fit ?? fitFormOf(start.fit));
  const [history, setHistory] = useState<HistoryForm>(() => kept?.history ?? historyFormOf(start.history));
  const [birthYear, setBirthYear] = useState<string | null>(() => kept?.birth_year ?? start.birthYear);
  const [page, setPage] = useState<Page>(() =>
    askUnfinished(fit, history, birthYearShown(birthYear, job)) === null ? pageOf(kept) : "ask",
  );
  const [begunFrom, setBegunFrom] = useState(kept?.based_on === undefined ? latest : kept.based_on);
  if (begunFrom !== latest) {
    setBegunFrom(latest);
    setFit(fitFilledIn(fit, job.profile?.fit ?? null));
    setHistory(historyFilledIn(history, job.profile?.history ?? null));
  }

  // Kept as typed: a full phone loses the draft, never the step.
  useEffect(() => {
    put("device", {
      key: "profile_draft",
      job_id: job.id,
      page,
      fit,
      history,
      based_on: begunFrom,
      birth_year: birthYear ?? undefined,
    }).catch(() => undefined);
  }, [job.id, page, fit, history, begunFrom, birthYear]);

  return { page, setPage, fit, setFit, history, setHistory, birthYear, setBirthYear };
}

/** The step once the job is in hand: each page starts from the client's profile, so they are made with it. */
function ProfileForm({
  job,
  refused,
  draft,
  onFinish,
  onBack,
}: {
  job: Job;
  refused: Queued | null;
  /** What was typed before the app closed; a refusal being put right starts from what was sent instead. */
  draft: Draft | null;
  onFinish: (body: ProfileRequest) => Promise<void>;
  onBack: () => void;
}) {
  const start = startingPoint(job, refused);
  const typed = useTyped(job, refused === null ? draft : null, start);
  const { page, setPage, fit, setFit, history, setHistory, birthYear, setBirthYear } = typed;
  const yearShown = birthYearShown(birthYear, job);
  const year = wholeOf(yearShown, birthYears());
  const spec = fitOf(fit);
  const said = historyOf(history, yearNow());
  const notice = stoppedOf(refused, stepsCopy.corrected.other);

  if (page === "ask") {
    const holding = askUnfinished(fit, history, yearShown);
    return (
      <StepFrame
        key="ask"
        job={job}
        title={stepsCopy.titles.profile}
        action={visit.next(copy.match.title)}
        ready={holding === null}
        unfinished={holding ?? undefined}
        notice={notice}
        onBack={onBack}
        onAction={() => {
          setPage("measure_and_match");
        }}
      >
        <AskFields
          job={job}
          fit={fit}
          history={history}
          birthYear={yearShown}
          onFit={setFit}
          onHistory={setHistory}
          onBirthYear={setBirthYear}
        />
      </StepFrame>
    );
  }

  const figure = outOfRange(fit, [...BASE, "grey_percent"]);
  return (
    <StepFrame
      key="measure_and_match"
      job={job}
      title={copy.match.title}
      ready={spec !== null && said !== null && year !== "invalid"}
      unfinished={figure === null ? copy.checkFigures : copy.checkFigure(figure)}
      notice={notice}
      onBack={() => {
        setPage("ask");
      }}
      onAction={async () => {
        if (spec === null || said === null || year === "invalid") return;
        remove("device", "profile_draft").catch(() => undefined);
        const body = bodyOf(spec, said, start.basedOn);
        await onFinish(year === (job.birth_year ?? null) ? body : { ...body, birth_year: year });
      }}
    >
      <MatchFields form={fit} products={productOptions(job, job.profile)} onChange={setFit} />
    </StepFrame>
  );
}

export function Profile({ id }: { id: string }) {
  const { loaded, retry, refused, finish, back } = useStep(id, "profile");
  const kept = useDraft("profile_draft", id);

  if (loaded.state === "loading" || !kept.read) return <ScreenLoading />;
  if (loaded.state === "failed") {
    return <JobFailed failed={loaded} onRetry={retry} />;
  }
  return (
    <ProfileForm
      key={loaded.value.id}
      job={loaded.value}
      refused={refused}
      draft={kept.draft}
      onFinish={finish}
      onBack={back}
    />
  );
}
