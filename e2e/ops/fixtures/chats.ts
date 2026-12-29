// The chats and what is said in them, as the Messages specs answer them (../messages.e2e.ts, ../chats.e2e.ts). Every
// name and number is made up.

import type { OpsReply } from "../answer.ts";

type Conversation = OpsReply<"/api/conversations">["conversations"][number];
export type ThreadItem = OpsReply<"/api/conversations/{id}">["items"][number];
export type { Conversation };

export const ARJUN: Conversation = {
  id: "8c1d9f4b-5e6a-4b7c-9d8e-3f4a5b6c7d8e",
  person: { id: "11111111-1111-4111-8111-111111111111", name: "Arjun Mehta" },
  mobile: "+919810000001",
  state: "open",
  care_person: "asha@maneman.test",
  care_name: null,
  instagram: null,
  lead: false,
  covered_by: null,
  technician: null,
  last_message_at: "2026-09-21T05:12:00.000Z",
  priority: null,
  never_wrote: false,
  no_contact: false,
  second_number: false,
  not_a_client: null,
  last_line: "Can I move tomorrow’s visit to the evening?",
  last_message: null,
  waiting_since: "2026-09-21T05:12:00.000Z",
  reply_by: "2026-09-21T06:12:00.000Z",
};

/** Someone new who wrote to us, a lead from then on, with no name WhatsApp gave. */
export const LEAD: Conversation = {
  ...ARJUN,
  id: "8c1d9f4b-5e6a-4b7c-9d8e-3f4a5b6c7d8f",
  person: { id: "11111111-1111-4111-8111-111111111112", name: "" },
  mobile: "+919810000002",
  last_message_at: "2026-12-14T05:32:00.000Z",
  not_a_client: false,
  last_line: "Where are you?",
  waiting_since: "2026-12-14T05:32:00.000Z",
  reply_by: "2026-12-14T06:32:00.000Z",
};

/** Whoever writes on Instagram, whom nobody knows yet: an account and no number. */
export const ON_INSTAGRAM: Conversation = {
  ...ARJUN,
  id: "8c1d9f4b-5e6a-4b7c-9d8e-3f4a5b6c7d90",
  person: null,
  mobile: "instagram:901000000000001",
  instagram: "rahul.verma",
  care_person: null,
  last_message_at: "2026-12-14T05:38:00.000Z",
  last_line: "Can I swim with it?",
  waiting_since: "2026-12-14T05:38:00.000Z",
  reply_by: "2026-12-14T06:38:00.000Z",
};

/** A view's chats, all of them, with what its chips count. */
export const chats = (conversations: readonly Conversation[], counts = { open: 0, mine: 0, waiting: 0 }) => ({
  conversations: [...conversations],
  next_cursor: null,
  counts,
});

export const threadOf = (conversation: Conversation, items: readonly ThreadItem[] = []) =>
  ({
    conversation,
    items: [...items],
    close_reason: null,
    piece_report: null,
  }) satisfies OpsReply<"/api/conversations/{id}">;

/** One of our automatic messages, delivered and read as it went. */
export const automatic = (at: string, message: string, text: string | null, buttons: readonly string[] = []) =>
  ({
    kind: "auto",
    at,
    message,
    text,
    buttons: [...buttons],
    state: "sent",
    delivered_at: at,
    read_at: at,
  }) satisfies ThreadItem;

/** What the client wrote. */
export const wrote = (at: string, text: string) =>
  ({
    kind: "in",
    at,
    author: "client",
    text,
    delivery: null,
    delivered_at: null,
    read_at: null,
    refusal: null,
    photo: null,
  }) satisfies ThreadItem;

/** A button they pressed, its words as they read on it. */
export const pressed = (at: string, button: Extract<ThreadItem, { kind: "press" }>["button"], text: string) =>
  ({ kind: "press", at, button, text }) satisfies ThreadItem;

/** A call they made to us, which told of a problem with their patch. */
export const calledUs = (at: string, over: Partial<Extract<ThreadItem, { kind: "call_to_us" }>> = {}) =>
  ({
    ...{ kind: "call_to_us", id: "55555555-5555-4555-8555-555555555501", at, result: "done", passed: null },
    ...{ told_problem: true, new_lead: false, seconds: 130, led_to: [], visit: null },
    text: "The front edge lifts at the left since the gym. Wants it seen to this week.",
    ...over,
  }) satisfies ThreadItem;
