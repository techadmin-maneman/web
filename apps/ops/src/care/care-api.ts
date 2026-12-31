// The Care inbox's calls (docs/decisions/0129-the-care-inbox.md, 0130-replies-from-the-care-inbox.md,
// 0131-care-people.md): its threads; replying, noting and closing in one; and each client's Care person. Each is made
// with the console's client (../api.ts).

import { urlOf, type Sent, type Success } from "@maneman/web-kit/api";
import { client, type Answer } from "../api.ts";
import type { paths } from "../api-schema.ts";
import type { Days } from "../lib/days-asked.ts";
import type { LeaveKind } from "../lib/LeaveKind.tsx";

export type ChatPage = Success<paths["/api/conversations"]["get"]>;
export type Conversation = ChatPage["conversations"][number];
export type ConversationCounts = ChatPage["counts"];
export type ConversationView = NonNullable<
  NonNullable<paths["/api/conversations"]["get"]["parameters"]["query"]>["view"]
>;
export type ThreadItem = Success<paths["/api/conversations/{id}"]["get"]>["items"][number];
export type ChatThread = Success<paths["/api/conversations/{id}"]["get"]>;
/** The same, once an Instagram chat is made somebody's. */
export type LinkedChat = Success<paths["/api/conversations/{id}/client"]["post"]>;
export type CloseReason = Sent<paths["/api/conversations/{id}/close"]["post"]>["reason"];
export type RemedyReason = Sent<paths["/api/clients/{id}/remedies"]["post"]>["reason"];
type RemedyNew = Sent<paths["/api/clients/{id}/remedies"]["post"]>;
export type CareNumbers = Success<paths["/api/care-numbers"]["get"]>;
export type CarePeriod = NonNullable<NonNullable<paths["/api/care-numbers"]["get"]["parameters"]["query"]>["days"]>;
export type CareMember = Success<paths["/api/care-team"]["get"]>["team"][number];
export type ReportPhoto = Success<paths["/api/conversations/{id}/report-photos"]["get"]>["photos"][number];

type LeaveGone = Sent<paths["/api/care-team/leave/{id}/restore"]["post"]>;

/** Where a chat's photograph is read. */
export const chatPhotoPath = (id: string, photoId: string): string =>
  `/api/conversations/${encodeURIComponent(id)}/photos/${encodeURIComponent(photoId)}`;

export const careApi = {
  conversations: (view: ConversationView, search: string, ours: boolean, cursor?: string) =>
    client.get("/api/conversations", {
      query: { view, ...(search === "" ? {} : { search }), ...(ours ? { ours: "include" as const } : {}), cursor },
    }),
  /** One client's chats, one for each number they write from or wrote from, those of our own messages alone too. */
  chatsOf: (person: string) => client.get("/api/conversations", { query: { view: "all", person, ours: "include" } }),
  conversation: (id: string) => client.get("/api/conversations/{id}", { path: { id } }),
  /** The photographs the client sent with their reports, listed; each is read on its own, its viewing logged. */
  reportPhotos: (id: string) => client.get("/api/conversations/{id}/report-photos", { path: { id } }),
  reportPhoto: (id: string, reportId: string, n: number) =>
    client.request<Blob>(
      "GET",
      `/api/conversations/${encodeURIComponent(id)}/report-photos/${encodeURIComponent(reportId)}/${String(n)}`,
      { file: true },
    ),
  /** A photograph in the chat, its viewing logged as a client photograph's is. */
  chatPhoto: (id: string, photoId: string) => client.request<Blob>("GET", chatPhotoPath(id, photoId), { file: true }),
  /** A JPEG to go with a reply, by the ID it answers. */
  addChatPhoto: (id: string, photo: Blob) =>
    client.request<{ id: string }>("POST", `/api/conversations/${encodeURIComponent(id)}/photos`, {
      body: photo,
      headers: { "Content-Type": "image/jpeg" },
    }),
  replyChat: (id: string, text: string, photoId?: string) =>
    client.post("/api/conversations/{id}/replies", {
      path: { id },
      body: photoId === undefined ? { text } : { text, photo_id: photoId },
    }),
  /** Lets go the key of a reply written in the box, once the chat shows it. */
  letGoReply: (id: string, text: string, photoId: string | null) => {
    client.letGo(urlOf("/api/conversations/{id}/replies", { id }, undefined), { text, photo_id: photoId });
  },
  /** Our own reply of `at` sent again, by a key of its own: whoever asks, in any window, it goes once. */
  replyAgain: (id: string, { text, at }: { readonly text: string; readonly at: string }) =>
    client.request<ChatThread>("POST", urlOf("/api/conversations/{id}/replies", { id }, undefined), {
      json: { text },
      headers: { "Idempotency-Key": `again-${id}-${at}` },
    }),
  noteChat: (id: string, text: string) =>
    client.post("/api/conversations/{id}/notes", { path: { id }, body: { text } }),
  /** Closed with what it was about, and, where the client's hair system was at fault, why it failed (ADR 0273). */
  closeChat: (id: string, reason: CloseReason, failure: string | null = null) =>
    client.post("/api/conversations/{id}/close", {
      path: { id },
      body: failure === null ? { reason } : { reason, failure_reason: failure },
    }),
  careTeam: () => client.get("/api/care-team"),
  moveCarePerson: (personId: string, email: string) =>
    client.post("/api/clients/{id}/care-person", { path: { id: personId }, body: { email } }),
  setDaysOff: (email: string, weekdays: readonly number[]) =>
    client.post("/api/care-team/days-off", { body: { email, weekdays: [...weekdays] } }),
  addLeave: (email: string, from: string, to: string, leaveType: LeaveKind) =>
    client.post("/api/care-team/leave", { body: { email, from, to, leave_type: leaveType } }),
  /** Answers with the leave as it was, to put back; an API a release behind the console gives none. */
  deleteLeave: (id: string): Promise<Answer<{ readonly leave?: LeaveGone }>> =>
    client.post("/api/care-team/leave/{id}/delete", { path: { id } }),
  restoreLeave: (id: string, leave: LeaveGone) =>
    client.post("/api/care-team/leave/{id}/restore", { path: { id }, body: leave }),
  setCareName: (email: string, name: string) => client.post("/api/care-team/name", { body: { email, name } }),
  setOnShift: (on: boolean) => client.post("/api/care-team/shift", { body: { on } }),
  moveAllClients: (from: string, to: string) => client.post("/api/care-team/move-all", { body: { from, to } }),
  quickReplies: () => client.get("/api/quick-replies"),
  giveRemedy: (personId: string, remedy: RemedyNew) =>
    client.post("/api/clients/{id}/remedies", { path: { id: personId }, body: remedy }),
  /** Those awaiting a manager with the last 30 days' given and declined, or the ones given on the days asked. */
  remedies: (days: Days) => client.get("/api/remedies", { query: days }),
  careNumbers: (days: CarePeriod) => client.get("/api/care-numbers", { query: { days } }),
  addQuickReply: (title: string, text: string) => client.post("/api/quick-replies", { body: { title, text } }),
  retireQuickReply: (id: string) => client.post("/api/quick-replies/{id}/retire", { path: { id } }),
  changeQuickReply: (id: string, title: string, text: string) =>
    client.patch("/api/quick-replies/{id}", { path: { id }, body: { title, text } }),
  /** Whoever wrote marked not a client, which closes the chat, or the mark taken back (ADR 0396). */
  notAClient: (id: string, marked: boolean) =>
    client.post("/api/conversations/{id}/not-a-client", { path: { id }, body: { not_a_client: marked } }),
  /** An Instagram chat linked to a client we have, or its writer saved as someone new. */
  linkChat: (id: string, person: Sent<paths["/api/conversations/{id}/client"]["post"]>) =>
    client.post("/api/conversations/{id}/client", { path: { id }, body: person }),
  /** It taken off a client it was linked to by mistake. */
  unlinkChat: (id: string, personId: string) =>
    client.post("/api/conversations/{id}/client/unlink", { path: { id }, body: { person_id: personId } }),
  raiseCityMatter: (id: string, note: string) =>
    client.post("/api/conversations/{id}/city-matter", { path: { id }, body: { note } }),
};
