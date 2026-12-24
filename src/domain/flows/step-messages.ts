// What the messages of a flow say, to show to staff: the words that go now, filled with made-up samples.

import { approvedParams, type TemplateForm } from "../../config/approved-templates.ts";
import { isKnownTemplate } from "../../config/message-templates.ts";
import { consentOfMessage, type MessageConsent } from "../../policy/consents.ts";
import type { FlowDefinition } from "../../policy/flows.ts";
import { consentOfOwn, isOwnMessage, type OwnMessageId } from "../../policy/own-messages.ts";
import type { TimeSaid } from "../../policy/time-words.ts";
import { ownMessage } from "../messages/own-messages.ts";
import { templatesToShow } from "../messages/template-rows.ts";
import { samplesOf, wordedSamplesOf } from "../messages/template-samples.ts";
import { messageWords } from "../messages/wordings.ts";
import { timesIn } from "../messages/words-in-time.ts";
import { isPromotion } from "./promotions.ts";

interface Words {
  readonly body: string;
  /** What each of its buttons says, in order, but the one that stops messages. */
  readonly buttons: string[];
  /** What its button that stops messages says; null for one without it. */
  readonly stop: string | null;
}
export interface StepMessage {
  readonly template: string;
  /** What ops call one they wrote; null for one of the code's. */
  readonly name: string | null;
  /** Whether WhatsApp has approved it; one it has not is not sent. */
  readonly approved: boolean;
  /** Null for one that needs no consent. */
  readonly consent: MessageConsent | null;
  /** Whether it goes only in the hours of promotional messages. */
  readonly promotional: boolean;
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

type Said = StepMessage & { readonly times: TimeSaid[] };

/** A message ops wrote: the words going out or, before there are any, those that are to. */
async function ownStepMessage(db: D1Database, id: OwnMessageId): Promise<Said[]> {
  const [message, { going, next }] = await Promise.all([ownMessage(db, id), messageWords(db, id)]);
  if (message === null) return [];
  const isGoing = going.en !== null;
  const { en, hi } = isGoing ? going : { en: next?.texts.en?.form ?? null, hi: next?.texts.hi?.form ?? null };
  return [
    {
      template: id,
      name: message.name,
      approved: isGoing,
      consent: consentOfOwn(message.kind),
      promotional: message.kind === "promotional",
      en: wordsOf(en, wordedSamplesOf(id, "en")),
      hi: wordsOf(hi, wordedSamplesOf(id, "hi")),
      hi_approved: isGoing,
      times: timesIn({ en, hi }),
    },
  ];
}

/** The messages these versions send, each once, those ops wrote last. */
export async function stepMessages(db: D1Database, versions: readonly FlowDefinition[]): Promise<StepMessages> {
  const named = new Set(
    versions.flatMap(({ steps }) => steps.flatMap((step) => (step.kind === "message" ? step.template : []))),
  );
  const [templates, own] = await Promise.all([
    templatesToShow(db, [...named].filter(isKnownTemplate)),
    Promise.all([...named].filter(isOwnMessage).map((id) => ownStepMessage(db, id))),
  ]);
  const ours = [...templates].map(([template, { name, approved, forms, worded, awaitingHindi }]) => ({
    template,
    name: null,
    approved: approved || worded !== null,
    consent: consentOfMessage(template),
    promotional: isPromotion(template),
    en:
      worded === null ? wordsOf(forms.en, samplesOf(name, "en")) : wordsOf(worded.en, wordedSamplesOf(template, "en")),
    hi:
      worded === null
        ? wordsOf(forms.hi ?? awaitingHindi, samplesOf(name, "hi"))
        : wordsOf(worded.hi, wordedSamplesOf(template, "hi")),
    hi_approved: forms.hi !== null || worded !== null,
    times: timesIn(worded ?? forms),
  }));
  const said: Said[] = [...ours, ...own.flat()];
  return {
    messages: said.map(({ times: _, ...message }) => message),
    times: new Map(said.map(({ template, times }) => [template, times])),
  };
}
