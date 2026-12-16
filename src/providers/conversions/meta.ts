// Meta's Conversions API, the main one (docs/decisions/0288-attribution-and-conversions.md): one event a request to
// the dataset's /events, the token in the body so no URL a proxy logs holds it. A lead from the site is a website
// event under the ID the browser's Pixel used, so Meta counts the two once; a consultation done and a payment happen
// at the client's home, so they are a physical store's. In test mode each event carries the Test Events code, and
// shows only in Events Manager's Test Events.
//
// A client a click-to-WhatsApp ad brought is told of instead as its chat's, to the dataset linked to our WhatsApp
// account, under the ad's click ID, by Meta's names for a chat's events
// (docs/decisions/0345-click-to-whatsapp-conversions.md). Each conversion goes one way or the other, never both: Meta
// does not count a chat's event once. So a chat's send that got no answer is never tried again, and one Meta refuses
// our chats' credentials for, which it did not take, goes the main way at once.

import type { MetaSettings } from "../../config/conversions.ts";
import { vendorFetch, VendorUnreachable, type VendorFetchDependencies } from "../vendor-fetch.ts";
import type { ConversionPlatform, ConversionToSend, SendOutcome } from "./index.ts";
import type { SignalPlatform, SignalToSend } from "../retarget/index.ts";

/** The Graph API version the calls name: v26.0, current since July 2026. */
export const GRAPH_VERSION = "v26.0";

const TIMEOUT_MS = 10_000;

/** Each of ours as Meta names it: its standard events where one fits, our own name where none does. */
const EVENT_NAME: Readonly<Record<ConversionToSend["event"], string>> = {
  lead_submit: "Lead",
  consult_booked: "Schedule",
  consult_done: "ConsultationDone",
  first_fit_paid: "Purchase",
  service_paid: "ServicePaid",
};

/**
 * A chat's events, by Meta's own names for them: a booking a lead, a consultation done a qualified one, a first fit a
 * purchase. A service paid is not among them: Meta has no name of a chat's for it but Purchase, which the main way
 * keeps for a first fit, so it goes the main way as ServicePaid, as a lead on the site does as a Lead.
 */
const CHAT_EVENT_NAME = {
  consult_booked: "LeadSubmitted",
  consult_done: "QualifiedLead",
  first_fit_paid: "Purchase",
} as const satisfies Partial<Record<ConversionToSend["event"], string>>;

type ChatEvent = keyof typeof CHAT_EVENT_NAME;

const isChatEvent = (event: ConversionToSend["event"]): event is ChatEvent => event in CHAT_EVENT_NAME;

/** The event as a click-to-WhatsApp ad's: our WhatsApp account and the ad's click ID say who and which ad. */
function metaChatEvent(
  conversion: ConversionToSend & { readonly event: ChatEvent; readonly chatClick: string },
  wabaId: string,
): Record<string, unknown> {
  return {
    event_name: CHAT_EVENT_NAME[conversion.event],
    event_time: Math.floor(conversion.occurredAt.getTime() / 1000),
    event_id: conversion.eventId,
    action_source: "business_messaging",
    messaging_channel: "whatsapp",
    user_data: { whatsapp_business_account_id: wabaId, ctwa_clid: conversion.chatClick },
    ...(conversion.value === null ? {} : { custom_data: { currency: "INR", value: conversion.value } }),
  };
}

/** Where it happened, as Meta asks: a lead on the site with its browser, at the client's home, or by our own system. */
function actionSourceOf(
  conversion: ConversionToSend,
): "website" | "chat" | "phone_call" | "physical_store" | "system_generated" {
  // A website's event needs the page and the browser; without them it is told as our system's.
  const fromSite = conversion.browser.userAgent !== null && conversion.sourceUrl !== null;
  if (conversion.event === "lead_submit") {
    if (conversion.leadSource === "phone") return "phone_call";
    if (conversion.leadSource === "whatsapp" || conversion.leadSource === "instagram") return "chat";
    return fromSite ? "website" : "system_generated";
  }
  if (conversion.event !== "consult_booked") return "physical_store";
  if (conversion.bookedVia === "website") return fromSite ? "website" : "system_generated";
  if (conversion.bookedVia === "chat" || conversion.bookedVia === "phone_call") return conversion.bookedVia;
  return "system_generated";
}

/** The client's place as Meta's user data takes it: each field known, hashed, in a list of one. */
function placeData(place: ConversionToSend["place"]["meta"]): Record<string, string[]> {
  const fields = { ct: place.ct, st: place.st, zp: place.zp, country: place.country };
  return Object.fromEntries(Object.entries(fields).flatMap(([key, value]) => (value === null ? [] : [[key, [value]]])));
}

/** The event, as Meta's /events takes it. */
export function metaEvent(conversion: ConversionToSend): Record<string, unknown> {
  const source = actionSourceOf(conversion);
  const { browser } = conversion;
  const isLead = conversion.event === "lead_submit";
  const userData: Record<string, unknown> = {
    ph: [conversion.phone.meta],
    ...(isLead && conversion.email !== null ? { em: [conversion.email] } : {}),
    external_id: [conversion.externalId],
    ...(conversion.firstName === null ? {} : { fn: [conversion.firstName] }),
    ...(isLead && conversion.lastName !== null ? { ln: [conversion.lastName] } : {}),
    ...placeData(conversion.place.meta),
    ...(browser.fbc === null ? {} : { fbc: browser.fbc }),
    ...(browser.fbp === null ? {} : { fbp: browser.fbp }),
    ...(browser.ip === null ? {} : { client_ip_address: browser.ip }),
    ...(browser.userAgent === null ? {} : { client_user_agent: browser.userAgent }),
  };
  return {
    event_name: EVENT_NAME[conversion.event],
    event_time: Math.floor(conversion.occurredAt.getTime() / 1000),
    event_id: conversion.eventId,
    action_source: source,
    ...(source === "website" && conversion.sourceUrl !== null ? { event_source_url: conversion.sourceUrl } : {}),
    user_data: userData,
    ...(conversion.value === null ? {} : { custom_data: { currency: "INR", value: conversion.value } }),
  };
}

/**
 * Meta's own words for a refusal, short, holding nothing of the person. Meta may quote a token it could not read back:
 * none is kept, logged or raised as an alert, and each goes before the words are cut short, which could leave part of it.
 */
export function refusalOf(body: unknown, status: number, token: string): string {
  const error = (body as { error?: { message?: unknown; code?: unknown } } | null)?.error;
  const words = (typeof error?.message === "string" ? error.message : "no message")
    .replaceAll(token, "[token]")
    .replace(/EAA[A-Za-z0-9]{8,}/g, "[token]");
  return `${String(status)} ${typeof error?.code === "number" ? String(error.code) : ""} ${words}`.slice(0, 300);
}

/**
 * Whether Meta refused our account rather than the event: no access (401, 403), the token lapsed or revoked (190), a
 * permission missing (10, 200), or a dataset it cannot find (100, sub-code 33).
 */
export function accountRefused(body: unknown, status: number): boolean {
  const error = (body as { error?: { code?: unknown; error_subcode?: unknown } } | null)?.error;
  return (
    status === 401 ||
    status === 403 ||
    error?.code === 190 ||
    error?.code === 10 ||
    error?.code === 200 ||
    (error?.code === 100 && error.error_subcode === 33)
  );
}

/** Meta's codes for its own passing trouble and for too many calls at once: tried again, never given up at once. */
const PASSING_CODES: ReadonlySet<unknown> = new Set([1, 2, 4, 17, 32, 341, 613]);

/** Whether what Meta refused will pass by itself: its trouble, too many at once, or an error it calls transient. */
export function passing(body: unknown, status: number): boolean {
  const error = (body as { error?: { code?: unknown; is_transient?: unknown } } | null)?.error;
  return status >= 500 || status === 429 || error?.is_transient === true || PASSING_CODES.has(error?.code);
}

/** A send to one dataset: as Meta answered it, or no answer within the wait, which may have reached it all the same. */
type Posted = SendOutcome | { readonly kind: "timed_out"; readonly error: string };

/** Posts one event to a dataset under its token, and reads Meta's answer. */
async function post(
  deps: VendorFetchDependencies,
  to: { readonly datasetId: string; readonly token: string; readonly step: string },
  event: Record<string, unknown>,
  testEventCode: string | null,
): Promise<Posted> {
  const body = {
    data: [event],
    access_token: to.token,
    ...(testEventCode === null ? {} : { test_event_code: testEventCode }),
  };
  const answer = await vendorFetch(
    deps,
    { vendor: "meta", step: to.step, timeoutMs: TIMEOUT_MS },
    `https://graph.facebook.com/${GRAPH_VERSION}/${to.datasetId}/events`,
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) },
  );
  if (answer instanceof VendorUnreachable) {
    return answer.timedOut ? { kind: "timed_out", error: answer.message } : { kind: "retry", error: answer.message };
  }
  if (answer.ok) return { kind: "sent" };
  const refusal: unknown = await answer.json().catch(() => null);
  const said = refusalOf(refusal, answer.status, to.token);
  // Meta's own trouble, or too many at once, passes, whatever the status it came with; a refusal of our account
  // holds everything; anything else it said of the event will not pass.
  if (passing(refusal, answer.status)) return { kind: "retry", error: said };
  return accountRefused(refusal, answer.status) ? { kind: "held", error: said } : { kind: "refused", error: said };
}

export function createMetaConversions(
  settings: MetaSettings,
  testMode: boolean,
  deps: VendorFetchDependencies,
): ConversionPlatform {
  const testEventCode = testMode ? settings.testEventCode : null;
  const main = async (conversion: ConversionToSend): Promise<SendOutcome> => {
    const posted = await post(deps, { ...settings, step: "events" }, metaEvent(conversion), testEventCode);
    // A main send is counted once by its event_id, so one that got no answer is tried again.
    return posted.kind === "timed_out" ? { kind: "retry", error: posted.error } : posted;
  };
  return {
    async send(conversion): Promise<SendOutcome> {
      const { chats } = settings;
      const { event, chatClick } = conversion;
      if (chats === null || chatClick === null || !isChatEvent(event)) return main(conversion);
      const chatEvent = metaChatEvent({ ...conversion, event, chatClick }, chats.wabaId);
      const posted = await post(deps, { ...chats, step: "chat_events" }, chatEvent, testEventCode);
      if (posted.kind === "timed_out") {
        return { kind: "refused", error: `${posted.error}; not sent again, as Meta would count it twice` };
      }
      if (posted.kind === "sent") return { kind: "sent", chats: "sent" };
      if (posted.kind !== "held") return posted;
      // Meta refuses our chats' credentials, so it took nothing: the conversion goes the main way now.
      const fallback = await main(conversion);
      return fallback.kind === "sent" ? { kind: "sent", chats: { held: posted.error } } : fallback;
    },
  };
}

/** Each retargeting signal as Meta names it: our own custom event, never a standard one Meta would optimise for. */
const SIGNAL_NAME: Readonly<Record<SignalToSend["signal"], string>> = { tryon_look_shared: "TryOnLookShared" };

/**
 * A retargeting signal as Meta's /events takes it (docs/decisions/0362-tryon-look-shared.md): a custom event, so a
 * website custom audience can be built on it and no ad set optimises for it. A website's event where the visitor's
 * browser is known, else our system's; the visitor's cookies, address and browser only where they did not decline.
 */
export function metaSignalEvent(signal: SignalToSend): Record<string, unknown> {
  const { browser } = signal;
  const website = browser.userAgent !== null;
  return {
    event_name: SIGNAL_NAME[signal.signal],
    event_time: Math.floor(signal.occurredAt.getTime() / 1000),
    event_id: signal.eventId,
    action_source: website ? "website" : "system_generated",
    ...(website ? { event_source_url: signal.sourceUrl } : {}),
    user_data: {
      ph: [signal.phone],
      external_id: [signal.externalId],
      ...(browser.fbc === null ? {} : { fbc: browser.fbc }),
      ...(browser.fbp === null ? {} : { fbp: browser.fbp }),
      ...(browser.ip === null ? {} : { client_ip_address: browser.ip }),
      ...(browser.userAgent === null ? {} : { client_user_agent: browser.userAgent }),
    },
  };
}

/** Retargeting signals to the main dataset, the Pixel's, so an audience built on the dataset holds them. */
export function createMetaSignals(
  settings: MetaSettings,
  testMode: boolean,
  deps: VendorFetchDependencies,
): SignalPlatform {
  const testEventCode = testMode ? settings.testEventCode : null;
  return {
    async send(signal): Promise<SendOutcome> {
      const posted = await post(deps, { ...settings, step: "signals" }, metaSignalEvent(signal), testEventCode);
      // Counted once by its event_id, so one that got no answer is tried again.
      return posted.kind === "timed_out" ? { kind: "retry", error: posted.error } : posted;
    },
  };
}
