// A lead as the tests beside this one make and read them: someone who left their details, their chat, a contact logged
// and the board's tasks, all as Neha of Growth does. NOW is noon on a Monday in India. Every name and number is made up.

import { env } from "cloudflare:workers";
import { DAY_MS } from "../../../src/lib/durations.ts";
import { aChat, aChatMessage, aLead, aPerson } from "../fixtures/index.ts";
import { captureLogs, fakeQueue, markDatabase, NOW, request } from "../helpers.ts";
import { enforce, holdRole, listStaff, opsAs, person, post } from "../ops/staff-fixtures.ts";
import { post as formPost, site } from "../site/consultations-fixtures.ts";

export const NEHA = "neha@maneman.test";
export const POOJA = "pooja@maneman.test";

export const neha = () => opsAs(person(NEHA));
export const ago = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000).toISOString();
export const inDays = (days: number) => new Date(NOW.getTime() + days * DAY_MS).toISOString();

export interface Lead {
  readonly step: string;
  readonly tries: number;
  readonly next: { readonly at: string; readonly why: string; readonly late: boolean } | null;
  readonly brought_by: string | null;
  readonly patch: { readonly kind: string } | null;
  readonly no_contact: boolean;
  readonly lost: { readonly label: string; readonly try_on: string | null } | null;
  readonly was_lost: { readonly label: string; readonly objection: string | null } | null;
}
interface Record {
  readonly lead: Lead;
  readonly log: readonly { readonly kind: string; readonly text: string | null }[];
}

export const recordOf = async (id: string): Promise<Record> =>
  (await request(neha(), `/api/leads/${id}`)).json<Record>();
export const leadOf = async (id: string): Promise<Lead> => (await recordOf(id)).lead;
export const contact = (id: string, body: object) =>
  post(neha(), `/api/leads/${id}/contacts`, { way: "call", outcome: "spoke", ...body });
export const ownerOf = (id: string) =>
  env.DB.prepare("SELECT email FROM lead_owners WHERE person_id = ?1").bind(id).first<string | null>("email");
export const tasks = async (group: string): Promise<string[]> => {
  const board = await (
    await request(neha(), "/api/tasks")
  ).json<{ groups: { group: string; tasks: { id: string }[] }[] }>();
  return board.groups.find((each) => each.group === group)?.tasks.map(({ id }) => id) ?? [];
};

/** Someone who left their details on the site this many minutes ago. */
export async function aFormLead(minutes = 5, row: object = {}): Promise<string> {
  const id = (await aPerson({ contactable: 1, created_at: ago(minutes), ...row })).id ?? "";
  await aLead(id, { source: "form", created_at: ago(minutes) });
  return id;
}

/** Their chat, with each message this many minutes ago. */
export async function aChatWith(
  id: string,
  ...messages: readonly (readonly [minutes: number, row: object])[]
): Promise<string> {
  const mobile = await env.DB.prepare("SELECT mobile_e164 FROM people WHERE id = ?1")
    .bind(id)
    .first<string>("mobile_e164");
  await env.DB.batch([
    env.DB.prepare(
      "DELETE FROM chat_messages WHERE conversation_id IN (SELECT id FROM conversations WHERE person_id = ?1)",
    ).bind(id),
    env.DB.prepare("DELETE FROM conversations WHERE person_id = ?1").bind(id),
  ]);
  const chat = (await aChat({ person_id: id, mobile_e164: mobile ?? "" })).id ?? "";
  for (const [minutes, row] of messages) await aChatMessage({ conversation_id: chat, sent_at: ago(minutes), ...row });
  return chat;
}

export const THEIRS = { direction: "in", author: "client" };
export const OURS = { direction: "out", author: NEHA, delivery: "sent" };

/** Neha and Pooja, the Growth team. */
export async function growthTeamOfTwo(): Promise<void> {
  captureLogs();
  await markDatabase();
  for (const email of [NEHA, POOJA]) {
    await listStaff(email, []);
    await holdRole(email, "growth");
  }
  await enforce();
}

export const PRICE = { reason: "price", objection: "After my bonus" };

/** Someone on record, by their ID. */
export const aPersonsId = async (row: object = {}): Promise<string> =>
  (await aPerson({ created_at: ago(5), ...row })).id ?? "";
/** They told us no, with why, as a contact is logged. */
export const lose = (id: string, over: object = {}) =>
  contact(id, { outcome: "not_interested", lost: { ...PRICE, ...over } });
export const personRow = (id: string) =>
  env.DB.prepare("SELECT contactable, said_city FROM people WHERE id = ?1")
    .bind(id)
    .first<{ contactable: number; said_city: string | null }>();
/** As staff note it, when they mark them lost. */
export const asksNoContact = (id: string) =>
  post(neha(), `/api/clients/${id}/lost`, { lost_reason: "price", no_contact: true });
export const mobileOf = (id: string) =>
  env.DB.prepare("SELECT mobile_e164 FROM people WHERE id = ?1").bind(id).first<string>("mobile_e164");

/** Their name and number left on the site again. */
export const leaves = async (id: string) => {
  const left = { name: "Karan Bhatia", mobile: (await mobileOf(id))?.slice(3), consent: true, terms: true };
  const queues = { CRM_QUEUE: fakeQueue(), MESSAGE_QUEUE: fakeQueue() };
  return request(site(), "/api/lead", formPost({ ...left, turnstile_token: "token" }), queues);
};
