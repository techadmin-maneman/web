// The client's hair profile, which no board draws (docs/decisions/0106-a-clients-hair-profile.md): a consultation's
// step, a one visit's and a first fit's once the piece is chosen and fitted, and a service's of a hair patch we did not
// supply, whose brand, type and month it asks too, just before the after photographs.
//
// Two pages under the one step: what the client is asked (at a demo their birth year, then the Norwood stage, the remedies they have tried and their
// skin, which need no consent of their own), then what the technician measures and matches (the base, the colour and
// style the hair patch is made to, and how it is fixed). Each page starts from the client's profile as it stands, or
// from what the API refused, and the step sends the profile whole: each version is the profile as it was then.
//
// Figures are typed, to one decimal, and checked against the API's ranges before Next takes them. Everything else is
// one tap, as a radio is; a remedy is one tap on or off. The Norwood stage is needed before Next.

import { Field, TextInput } from "@maneman/ui/Field";
import { useEffect, useState } from "react";
import type { FitSpec, HairProfile, History, Job, ProfileRequest } from "../api.ts";
import { profile as copy, steps as stepsCopy, visit } from "../content.ts";
import { todayInIndia } from "../lib/when.ts";
import { JobFailed } from "../frame/JobFailed.tsx";
import { ScreenLoading } from "../frame/States.tsx";
import { put } from "../store/db.ts";
import type { Queued } from "../store/outbox.ts";
import {
  bodyOf,
  FIRST_TRANSPLANT_YEAR,
  fitFilledIn,
  fitFormOf,
  fitOf,
  historyFilledIn,
  historyFormOf,
  historyOf,
  toggleRemedy,
  typedFigures,
  wholeOf,
  yearOf,
  type FitForm,
  type HistoryForm,
  type Measurement,
} from "@maneman/web-kit/hair-profile";
import { FIRST_BIRTH_YEAR, lastBirthYear } from "@rules/policy/birth-year.ts";
import { asksBirthYear } from "@rules/policy/hair-profile.ts";
import { BASE, MatchFields } from "./MatchFields.tsx";
import { Chips, choosing, Figure, optionsOf, type Option } from "./ProfileFields.tsx";
import { useDraft, type Draft as DraftOf } from "./drafts.ts";
import { ServicedPatch, servicedFormOf, servicedOf, type ServicedForm } from "./ServicedPatch.tsx";
import { StepFrame } from "./StepFrame.tsx";
import { usePages } from "./usePages.ts";
import { useStep } from "./useStep.ts";
import { stoppedOf } from "./stopped.ts";
import shared from "./steps.module.css";
import styles from "./profile.module.css";
import { SectionHead } from "@maneman/ui/SectionHead";
import { plainDate } from "@maneman/web-kit/plain-date";

const PAGES = ["ask", "measure_and_match"] as const;

type Page = (typeof PAGES)[number];

type Draft = DraftOf<"profile_draft">;

/** The name of the first of these figures typed outside its range; null if none is. */
function outOfRange(form: FitForm, keys: readonly (Measurement | "grey_percent")[]): string | null {
  const typed = typedFigures(form.figures);
  const key = keys.find((each) => typed[each] === "invalid");
  if (key === undefined) return null;
  return key === "grey_percent" ? copy.sections.grey : copy.measurements[key];
}

/** What holds Next back on the second page: a figure out of its range, then their own hair patch's answers. */
function matchUnfinished(form: FitForm, patchWaits: boolean): string {
  const figure = outOfRange(form, [...BASE, "grey_percent"]);
  if (figure !== null) return copy.checkFigure(figure);
  return patchWaits ? copy.sayPatch : copy.checkFigures;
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
): {
  fit: FitSpec | null;
  history: History | null;
  basedOn: string | null;
  birthYear: string | null;
  /** Their own hair patch, at a service of it; null at any other visit. */
  patch: ServicedForm | null;
} {
  const sent = (refused?.body ?? null) as ProfileRequest | null;
  const patch = job.own_patch === null ? null : servicedFormOf(sent?.hair_patch, job.current_patch);
  if (sent !== null) {
    const birthYear = sent.birth_year === undefined ? null : String(sent.birth_year ?? "");
    return { fit: sent.fit, history: sent.history, basedOn: sent.based_on, birthYear, patch };
  }
  const latest = job.profile;
  const held = { fit: latest?.fit ?? null, history: latest?.history ?? null, basedOn: latest?.id ?? null };
  return { ...held, birthYear: null, patch };
}

/** Where the profile starts: a new client's empty, the client's own answers, or the consultation's, by its day. */
function startedFrom({ profile }: Job): string {
  if (profile === null) return copy.newClient;
  if (profile.measured_at === null) return copy.fromClient;
  return copy.fromConsultation(plainDate(profile.measured_at.slice(0, 10)));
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
        size="section"
        stands="first"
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
      <Field className={shared.field} label={copy.history.skin}>
        {(control) => (
          <TextInput
            {...control}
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

/**
 * What the step's pages hold: what was typed before the app closed, else the client's profile. A version read since it
 * was begun, as the client's own answers are when the phone had no signal, fills in what is still blank.
 */
function useTyped(job: Job, kept: Draft | null, start: ReturnType<typeof startingPoint>) {
  const latest = job.profile?.id ?? null;
  const [fit, setFit] = useState<FitForm>(() => kept?.fit ?? fitFormOf(start.fit));
  const [history, setHistory] = useState<HistoryForm>(() => kept?.history ?? historyFormOf(start.history));
  const [birthYear, setBirthYear] = useState<string | null>(() => kept?.birth_year ?? start.birthYear);
  // The record's until it is changed here, so one read since the step opened shows.
  const [patchTyped, setPatch] = useState<ServicedForm | null>(() => kept?.patch ?? null);
  // Never the second page of a first left unfinished, as one read again may be.
  const most = askUnfinished(fit, history, birthYearShown(birthYear, job)) === null ? 1 : 0;
  const turned = usePages(PAGES.indexOf(pageOf(kept)), most);
  const page: Page = PAGES[turned.page] ?? "ask";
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
      starts_at: job.starts_at,
      page,
      fit,
      history,
      based_on: begunFrom,
      birth_year: birthYear ?? undefined,
      patch: patchTyped ?? undefined,
    }).catch(() => undefined);
  }, [job.id, job.starts_at, page, fit, history, begunFrom, birthYear, patchTyped]);

  return {
    page,
    turned,
    fit,
    setFit,
    history,
    setHistory,
    birthYear,
    setBirthYear,
    patch: patchTyped ?? start.patch,
    setPatch,
  };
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
  const { page, turned, fit, setFit, history, setHistory, birthYear, setBirthYear, patch, setPatch } = typed;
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
        onAction={turned.next}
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

  const serviced = patch === null ? null : servicedOf(patch);
  const patchWaits = patch !== null && serviced === null;
  return (
    <StepFrame
      key="measure_and_match"
      job={job}
      title={copy.match.title}
      ready={spec !== null && said !== null && year !== "invalid" && !patchWaits}
      unfinished={matchUnfinished(fit, patchWaits)}
      notice={notice}
      onBack={turned.before}
      onAction={async () => {
        if (spec === null || said === null || year === "invalid") return;
        const whole = bodyOf(spec, said, start.basedOn);
        const body = serviced === null ? whole : { ...whole, hair_patch: serviced };
        await onFinish(year === (job.birth_year ?? null) ? body : { ...body, birth_year: year });
      }}
    >
      <MatchFields
        form={fit}
        products={productOptions(job, job.profile)}
        patch={patch === null ? null : <ServicedPatch form={patch} onChange={setPatch} />}
        onChange={setFit}
      />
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
