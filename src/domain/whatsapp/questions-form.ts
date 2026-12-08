// The questions before a visit, in a form inside WhatsApp (docs/decisions/0384-the-questions-before-a-visit.md): what a
// press in it is answered with. The answers are health information: they come to us locked, go to the client's hair profile
// alone, and nothing here logs or keeps a word of them.

import { z } from "zod";
import { QUESTIONS_WORDS, type QuestionsScreen } from "../../config/questions-form.ts";
import { FORM_WORDS } from "../../config/whatsapp-forms.ts";
import {
  CLIENT_STAGES,
  historyProblems,
  REMEDIES,
  SKIN_AND_ALLERGIES_MAX,
  type ClientStage,
  type HairQuestions,
  type Remedy,
} from "../../policy/hair-profile.ts";
import { withError, type FormAnswer } from "./form-answer.ts";
import type { FormHolder } from "./form-token.ts";

type QuestionsAnswer = FormAnswer<QuestionsScreen>;

export interface QuestionsFormContext {
  readonly holder: FormHolder;
  readonly now: Date;
  /** What is left to ask the client on the number; null for nothing, or no client. */
  readonly left: () => Promise<HairQuestions | null>;
  readonly record: (answers: {
    readonly stage: ClientStage | null;
    readonly remedies: readonly Remedy[];
    readonly skinAndAllergies: string | null;
  }) => Promise<void>;
}

/** A question not shown sends nothing, or nothing in it. */
const unasked = (value: unknown): unknown => (value === "" || value === null ? undefined : value);

/** A press, as the form sends it (scripts/lib/questions-form.ts). */
export const Asked = z.object({
  step: z.literal("answers"),
  stage: z.preprocess(unasked, z.enum([...CLIENT_STAGES, "not_sure"]).optional()),
  remedies: z.preprocess(unasked, z.array(z.enum(REMEDIES)).max(REMEDIES.length).default([])),
  skin: z.preprocess(unasked, z.string().trim().max(SKIN_AND_ALLERGIES_MAX).default("")),
});

const SENT: QuestionsAnswer = { screen: "SENT", data: {} };

/** The form as it opens: each question shown only where it is left to ask. */
export const questionsFormOpens = (left: HairQuestions | null): QuestionsAnswer =>
  left === null
    ? SENT
    : { screen: "QUESTIONS", data: { ask_stage: left.stage, ask_remedies: left.remedies, ask_skin: left.skin } };

/** Answers a press in the form; null for one that cannot be read. */
export async function answerQuestionsForm(
  { holder, now, left, record }: QuestionsFormContext,
  pressed: unknown,
): Promise<QuestionsAnswer | null> {
  const { data: said } = Asked.safeParse(pressed);
  if (said === undefined) return null;
  const asked = await left();
  // Answered meanwhile, in the app or by an earlier press.
  if (asked === null) return SENT;
  const stays = (error: string): QuestionsAnswer => withError(questionsFormOpens(asked), error);
  const { stage, remedies, skin } = said;
  if ((asked.stage && stage === undefined) || (asked.remedies && remedies.length === 0)) {
    return stays(FORM_WORDS[holder.language].failed);
  }
  const skinAndAllergies = skin === "" ? null : skin;
  const problems = historyProblems({ remedies, transplant_year: null, skin_and_allergies: skinAndAllergies }, now);
  if (problems.length > 0) return stays(QUESTIONS_WORDS[holder.language].noneAlone);
  await record({ stage: stage === undefined || stage === "not_sure" ? null : stage, remedies, skinAndAllergies });
  return SENT;
}
