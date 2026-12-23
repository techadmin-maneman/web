// What the messages of a flow say, to show to staff: the words that go now, filled with made-up samples.

import { approvedParams, type TemplateForm } from "../../config/approved-templates.ts";
import { isKnownTemplate } from "../../config/message-templates.ts";
import { consentOfMessage, type MessageConsent } from "../../policy/consents.ts";
import type { FlowDefinition } from "../../policy/flows.ts";
import { timesNamed, type TimeSaid } from "../../policy/time-words.ts";
import { templatesToShow } from "../messages/template-rows.ts";
import { samplesOf, wordedSamplesOf } from "../messages/template-samples.ts";

interface Words {
  readonly body: string;
  /** What each of its buttons says, in order, but the one that stops messages. */
  readonly buttons: string[];
  /** What its button that stops messages says; null for one without it. */
  readonly stop: string | null;
}
export interface StepMessage {
  readonly template: string;
  /** Whether WhatsApp has approved it; one it has not is not sent. */
  readonly approved: boolean;
  /** Null for one that needs no consent. */
  readonly consent: MessageConsent | null;
  /** Null for a sign-in code, whose words are WhatsApp's own. */
  readonly en: Words | null;
  /** Null where no Hindi is written. */
  readonly hi: Words | null;
  /** Whether WhatsApp has approved the Hindi; until it has, everyone gets the English. */
  readonly hi_approved: boolean;
}

function wordsOf(form: TemplateForm | null, samples: readonly string[]): Words | null {
  if (form === null || form.body === "") return null;
  const params = approvedParams(form, samples) ?? [];
  const labels = form.buttons.flatMap((button) => ("label" in button ? [button] : []));
  return {
    body: form.body.replace(/\{\{(\d+)\}\}/g, (variable, position: string) => params[Number(position) - 1] ?? variable),
    buttons: labels.filter(({ kind }) => kind !== "stop").map(({ label }) => label),
    stop: labels.find(({ kind }) => kind === "stop")?.label ?? null,
  };
}

export interface StepMessages {
  readonly messages: StepMessage[];
  /** The times the words going out name, in either language, by template. */
  readonly times: ReadonlyMap<string, TimeSaid[]>;
}

/** The messages these versions send, each once. */
export async function stepMessages(db: D1Database, versions: readonly FlowDefinition[]): Promise<StepMessages> {
  const named = versions.flatMap(({ steps }) =>
    steps.flatMap((step) => (step.kind === "message" ? step.template : [])),
  );
  const templates = await templatesToShow(db, [...new Set(named)].filter(isKnownTemplate));
  const messages = [...templates].map(([template, { name, approved, forms, worded, awaitingHindi }]) => ({
    template,
    approved: approved || worded !== null,
    consent: consentOfMessage(template),
    en:
      worded === null ? wordsOf(forms.en, samplesOf(name, "en")) : wordsOf(worded.en, wordedSamplesOf(template, "en")),
    hi:
      worded === null
        ? wordsOf(forms.hi ?? awaitingHindi, samplesOf(name, "hi"))
        : wordsOf(worded.hi, wordedSamplesOf(template, "hi")),
    hi_approved: forms.hi !== null || worded !== null,
  }));
  const times = new Map(
    [...templates].map(([template, { forms, worded }]) => {
      const { en, hi } = worded ?? forms;
      return [template, [en, hi].flatMap((form) => timesNamed(form?.body ?? ""))] as const;
    }),
  );
  return { messages, times };
}
