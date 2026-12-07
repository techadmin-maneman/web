// The client's hair profile, which no board draws (docs/decisions/0106-a-clients-hair-profile.md): a consultation's
// step, and a one visit's and a first fit's once the piece is chosen and fitted, just before the after photographs.
//
// Three pages under the one step, by what the technician does: measure (the Norwood stage, the head and the base),
// match (the colour and style the hair system is made to), then the history, the remedies the client has tried and
// their skin conditions and allergies, which need no consent of their own. Each page starts from the client's
// profile as it stands, or from what the API refused, and the step sends the profile whole: each version is the
// profile as it was then.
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
  fitFormOf,
  fitOf,
  GREY_PERCENT,
  historyFormOf,
  historyOf,
  MEASUREMENTS,
  toggleRemedy,
  typedFigures,
  yearOf,
  type Choices,
  type FitForm,
  type HistoryForm,
  type Measurement,
} from "@maneman/web-kit/hair-profile";
import { Chips, Figure, type Option } from "./ProfileFields.tsx";
import { useDraft, type Draft as DraftOf } from "./drafts.ts";
import { StepFrame } from "./StepFrame.tsx";
import { useStep } from "./useStep.ts";
import shared from "./steps.module.css";
import styles from "./profile.module.css";
import { SectionHead } from "@maneman/ui/SectionHead";
import { dayMonth } from "@maneman/web-kit/dates";

type Page = "measure" | "match" | "history";

type Draft = DraftOf<"profile_draft">;

const HEAD: readonly Measurement[] = [
  "head_circumference_in",
  "front_to_nape_in",
  "ear_to_ear_in",
  "temple_to_temple_in",
];
const BASE: readonly Measurement[] = ["base_width_in", "base_length_in"];

/** The name of the first of these figures typed outside its range; null if none is. */
function outOfRange(form: FitForm, keys: readonly (Measurement | "grey_percent")[]): string | null {
  const typed = typedFigures(form.figures);
  const key = keys.find((each) => typed[each] === "invalid");
  if (key === undefined) return null;
  return key === "grey_percent" ? copy.sections.grey : copy.measurements[key];
}

/** What holds Next back on the measure page: a figure out of its range, then the Norwood stage, which every profile needs. */
function measureUnfinished(form: FitForm): string | null {
  const figure = outOfRange(form, [...HEAD, ...BASE]);
  if (figure !== null) return copy.checkFigure(figure);
  return form.choices.norwood_stage === null ? copy.chooseStage : null;
}

/** A draft kept by a build that drew the fit spec as one page opens on its first. */
const pageOf = (kept: Draft | null): Page => (kept === null || kept.page === "fit" ? "measure" : kept.page);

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
): { fit: FitSpec | null; history: History | null; basedOn: string | null } {
  const sent = (refused?.body ?? null) as ProfileRequest | null;
  if (sent !== null) return { fit: sent.fit, history: sent.history, basedOn: sent.based_on };
  const latest = job.profile;
  return { fit: latest?.fit ?? null, history: latest?.history ?? null, basedOn: latest?.id ?? null };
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

/** A page's head, as the prototype draws it: "Measure", "Match", with what the page starts from at its end. */
function PageHead({ title, end }: { title: string; end?: string }) {
  return <SectionHead className={styles.pageHead} ruled={false} title={title} end={end} />;
}

/** Where the measure starts: a new client's empty, or the profile the consultation took, by its day. */
const startedFrom = (job: Job): string =>
  job.profile === null ? copy.newClient : copy.fromConsultation(dayMonth(job.profile.recorded_at.slice(0, 10)));

/** The first page: the Norwood stage, then the head's and the base's figures, typed off the tape. */
function MeasureFields({
  form,
  from,
  onChange,
}: {
  form: FitForm;
  /** Where the measure starts, at its head's end. */
  from: string;
  onChange: (form: FitForm) => void;
}) {
  const typed = typedFigures(form.figures);
  const headId = useId();
  const baseId = useId();
  const howId = useId();
  const { choose, chosen } = choosing(form, onChange);
  const figure = (key: Measurement) => (
    <Figure
      key={key}
      describedBy={BASE.includes(key) ? howId : undefined}
      label={copy.measurements[key]}
      value={form.figures[key]}
      invalid={typed[key] === "invalid"}
      hint={copy.range(MEASUREMENTS[key].min, MEASUREMENTS[key].max)}
      onChange={(text) => {
        onChange({ ...form, figures: { ...form.figures, [key]: text } });
      }}
    />
  );

  return (
    <>
      <PageHead title={copy.measureHead} end={from} />
      <Chips
        title={copy.sections.stage}
        options={optionsOf(copy.stages)}
        isChosen={chosen("norwood_stage")}
        onChoose={choose("norwood_stage")}
      />
      <section className={shared.field} aria-labelledby={headId}>
        <h2 className={capsLook(shared.fieldTitle)} id={headId}>
          {copy.sections.head}
        </h2>
        <div className={styles.figures}>{HEAD.map(figure)}</div>
      </section>
      <section className={shared.field} aria-labelledby={baseId}>
        <h2 className={capsLook(shared.fieldTitle)} id={baseId}>
          {copy.sections.base}
        </h2>
        <p className={styles.how} id={howId}>
          {copy.sections.baseHow}
        </p>
        <div className={styles.figures}>{BASE.map(figure)}</div>
      </section>
    </>
  );
}

/** The second page: the colour and style the hair system is matched to, and how it is fixed. */
function MatchFields({
  form,
  products,
  onChange,
}: {
  form: FitForm;
  products: readonly Option<string>[];
  onChange: (form: FitForm) => void;
}) {
  const typed = typedFigures(form.figures);
  const { choose, chosen } = choosing(form, onChange);
  return (
    <>
      <PageHead title={copy.matchHead} />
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
          invalid={typed.grey_percent === "invalid"}
          hint={copy.greyRange(GREY_PERCENT.min, GREY_PERCENT.max)}
          onChange={(text) => {
            onChange({ ...form, figures: { ...form.figures, grey_percent: text } });
          }}
        />
      </div>
      <Chips
        title={copy.sections.density}
        options={densityOptions()}
        isChosen={chosen("density_percent")}
        onChoose={choose("density_percent")}
      />
      <Chips
        title={copy.sections.wave}
        options={optionsOf(copy.waves)}
        isChosen={chosen("wave")}
        onChoose={choose("wave")}
      />
      <Chips
        title={copy.sections.hairline}
        options={optionsOf(copy.hairlines)}
        isChosen={chosen("hairline")}
        onChoose={choose("hairline")}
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

function HistoryFields({
  form,
  thisYear,
  onChange,
}: {
  form: HistoryForm;
  thisYear: number;
  onChange: (form: HistoryForm) => void;
}) {
  return (
    <>
      <Chips
        title={copy.history.remedies}
        options={optionsOf(copy.remedies)}
        isChosen={(id) => form.remedies.includes(id)}
        onChoose={(id) => {
          onChange({ ...form, remedies: toggleRemedy(form.remedies, id) });
        }}
        many
      />
      {form.remedies.includes("transplant") && (
        <div className={shared.field}>
          <Figure
            label={copy.history.year}
            value={form.year}
            invalid={yearOf(form, thisYear) === "invalid"}
            hint={copy.yearRange(FIRST_TRANSPLANT_YEAR, thisYear)}
            onChange={(year) => {
              onChange({ ...form, year });
            }}
          />
        </div>
      )}
      <Field className={shared.field} label={copy.history.skin} look={{ label: shared.fieldLabel }}>
        {(control) => (
          <TextInput
            {...control}
            className={shared.box64}
            value={form.skin}
            maxLength={200}
            autoComplete="off"
            onChange={(event) => {
              onChange({ ...form, skin: event.target.value });
            }}
          />
        )}
      </Field>
    </>
  );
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
  onFinish: (body: ProfileRequest) => void;
  onBack: () => void;
}) {
  const start = startingPoint(job, refused);
  const kept = refused === null ? draft : null;
  const thisYear = Number(todayInIndia().slice(0, 4));
  const [page, setPage] = useState<Page>(() => pageOf(kept));
  const [fit, setFit] = useState<FitForm>(() => kept?.fit ?? fitFormOf(start.fit));
  const [history, setHistory] = useState<HistoryForm>(() => kept?.history ?? historyFormOf(start.history));

  // Kept as typed: a full phone loses the draft, never the step.
  useEffect(() => {
    put("device", { key: "profile_draft", job_id: job.id, page, fit, history }).catch(() => undefined);
  }, [job.id, page, fit, history]);

  const spec = fitOf(fit);
  const said = historyOf(history, thisYear);
  const staged = fit.choices.norwood_stage !== null;
  const notice = refused === null ? null : stepsCopy.corrected.other;

  if (page === "measure") {
    const holding = measureUnfinished(fit);
    return (
      <StepFrame
        key="measure"
        title={stepsCopy.titles.profile}
        action={visit.next(copy.match.title)}
        ready={holding === null}
        unfinished={holding ?? copy.checkFigures}
        notice={notice}
        onBack={onBack}
        onAction={() => {
          setPage("match");
        }}
      >
        <MeasureFields form={fit} from={startedFrom(job)} onChange={setFit} />
      </StepFrame>
    );
  }

  if (page === "match") {
    const grey = outOfRange(fit, ["grey_percent"]);
    return (
      <StepFrame
        key="match"
        title={copy.match.title}
        action={visit.next(copy.history.title)}
        ready={spec !== null && staged}
        unfinished={grey === null ? copy.checkFigures : copy.checkFigure(grey)}
        notice={notice}
        onBack={() => {
          setPage("measure");
        }}
        onAction={() => {
          setPage("history");
        }}
      >
        <MatchFields form={fit} products={productOptions(job, job.profile)} onChange={setFit} />
      </StepFrame>
    );
  }

  return (
    <StepFrame
      key="history"
      title={copy.history.title}
      ready={spec !== null && said !== null}
      unfinished={copy.checkFigures}
      onBack={() => {
        setPage("match");
      }}
      onAction={() => {
        if (spec === null || said === null) return;
        remove("device", "profile_draft").catch(() => undefined);
        onFinish(bodyOf(spec, said, start.basedOn));
      }}
    >
      <HistoryFields form={history} thisYear={thisYear} onChange={setHistory} />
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
      onFinish={(body) => void finish(body)}
      onBack={back}
    />
  );
}
