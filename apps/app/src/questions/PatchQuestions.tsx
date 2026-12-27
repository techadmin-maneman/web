// What the questions before a visit ask of another brand's hair patch, before our first service of it
// (docs/decisions/0425-clients-who-wear-their-own-hair-patch.md): whose it is, the month it was fitted and its last
// service, each only where nobody has said, and any of them may be left empty.

import { DatePicker } from "@maneman/ui/DatePicker";
import { Field, TextInput } from "@maneman/ui/Field";
import { monthInIndia, todayInIndia } from "@maneman/web-kit/dates";
import { NOT_RECORDED } from "@maneman/web-kit/usage";
import { BRAND_MAX_CHARS, MONTH } from "@rules/policy/current-patch.ts";
import { useId } from "react";
import type { Me } from "../api.ts";
import { questions } from "../content.ts";
import { typeLook } from "@maneman/ui/type";
import styles from "./questions.module.css";

const copy = questions.hairPatch;

type Asked = NonNullable<NonNullable<Me["questions"]>["hair_patch"]>;

/** The answers as typed. */
export interface PatchAnswers {
  readonly brand: string;
  readonly month: string;
  readonly lastService: string;
}

export const NO_PATCH_ANSWERS: PatchAnswers = { brand: "", month: "", lastService: "" };

/** As the API takes them: one left empty, part typed where the phone has no picker, or still to come is not known. */
export function patchAnswersSent({ brand, month, lastService }: PatchAnswers) {
  const now = Date.now();
  return {
    brand: brand.trim() === "" ? null : brand.trim(),
    fitted_month: MONTH.test(month) && month <= monthInIndia(now) ? month : null,
    last_service_date: lastService !== "" && lastService <= todayInIndia(now) ? lastService : null,
  };
}

export function PatchQuestions(props: {
  asked: Asked;
  answers: PatchAnswers;
  onAnswers: (answers: PatchAnswers) => void;
}) {
  const { asked, answers, onAnswers } = props;
  const titleId = useId();
  const now = Date.now();
  return (
    <section className={`${styles.hairPatch ?? ""} ${NOT_RECORDED}`} aria-labelledby={titleId}>
      <h2 className={typeLook("section", styles.hairPatchTitle)} id={titleId}>
        {copy.title}
      </h2>
      {asked.brand && (
        <Field label={copy.brand}>
          {(control) => (
            <TextInput
              {...control}
              value={answers.brand}
              maxLength={BRAND_MAX_CHARS}
              autoComplete="off"
              onChange={({ target }) => {
                onAnswers({ ...answers, brand: target.value });
              }}
            />
          )}
        </Field>
      )}
      {asked.fitted_month && (
        <Field label={copy.fitted}>
          {(control) => (
            <DatePicker
              sheet
              month
              {...control}
              label={copy.fitted}
              value={answers.month}
              max={monthInIndia(now)}
              onDay={(day) => {
                onAnswers({ ...answers, month: day });
              }}
            />
          )}
        </Field>
      )}
      {asked.last_service_date && (
        <Field label={copy.lastService}>
          {(control) => (
            <DatePicker
              sheet
              {...control}
              label={copy.lastService}
              value={answers.lastService}
              max={todayInIndia(now)}
              onDay={(day) => {
                onAnswers({ ...answers, lastService: day });
              }}
            />
          )}
        </Field>
      )}
      <p className={typeLook("secondary", styles.hairPatchHint)}>{copy.hint}</p>
    </section>
  );
}
