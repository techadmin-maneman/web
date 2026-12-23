// What the messages of a flow say, to show to staff: the words that go now, filled with made-up samples.

import { approvedParams, type ApprovedTemplate } from "../../config/approved-templates.ts";
import { isKnownTemplate } from "../../config/message-templates.ts";
import { consentOfMessage, type MessageConsent } from "../../policy/consents.ts";
import type { FlowDefinition } from "../../policy/flows.ts";
import { templatesToShow } from "../messages/template-rows.ts";
import { samplesOf } from "../messages/template-samples.ts";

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

function wordsOf(form: ApprovedTemplate | null): Words | null {
  if (form === null || form.body === "") return null;
  const params = approvedParams(form, samplesOf(form.name, form.language)) ?? [];
  const labels = form.buttons.flatMap((button) => ("label" in button ? [button] : []));
  return {
    body: form.body.replace(/\{\{(\d+)\}\}/g, (variable, position: string) => params[Number(position) - 1] ?? variable),
    buttons: labels.filter(({ kind }) => kind !== "stop").map(({ label }) => label),
    stop: labels.find(({ kind }) => kind === "stop")?.label ?? null,
  };
}

/** The messages these versions send, each once. */
export async function stepMessages(db: D1Database, versions: readonly FlowDefinition[]): Promise<StepMessage[]> {
  const named = versions.flatMap(({ steps }) =>
    steps.flatMap((step) => (step.kind === "message" ? step.template : [])),
  );
  const templates = await templatesToShow(db, [...new Set(named)].filter(isKnownTemplate));
  return [...templates].map(([template, { approved, forms, awaitingHindi }]) => ({
    template,
    approved,
    consent: consentOfMessage(template),
    en: wordsOf(forms.en),
    hi: wordsOf(forms.hi ?? awaitingHindi),
    hi_approved: forms.hi !== null,
  }));
}
