// The Care inbox's calls (docs/decisions/0129-the-care-inbox.md, 0130-replies-from-the-care-inbox.md,
// 0131-care-people.md): its threads; replying, noting and closing in one; and each client's Care person. Each is made
// with the console's client (../api.ts).

import type { Sent, Success } from "@maneman/web-kit/api";
import { client } from "../api.ts";
import type { paths } from "../api-schema.ts";
import type { Days } from "../lib/days-asked.ts";
import type { LeaveKind } from "../lib/LeaveKind.tsx";

export type Conversation = Success<paths["/api/conversations"]["get"]>["conversations"][number];
export type ConversationCounts = Success<paths["/api/conversations"]["get"]>["counts"];
export type ConversationView = NonNullable<
  NonNullable<paths["/api/conversations"]["get"]["parameters"]["query"]>["view"]
>;
export type ThreadItem = Success<paths["/api/conversations/{id}"]["get"]>["items"][number];
export type ChatThread = Success<paths["/api/conversations/{id}"]["get"]>;
export type CloseReason = Sent<paths["/api/conversations/{id}/close"]["post"]>["reason"];
export type RemedyReason = Sent<paths["/api/clients/{id}/remedies"]["post"]>["reason"];
type RemedyNew = Sent<paths["/api/clients/{id}/remedies"]["post"]>;
export type CareNumbers = Success<paths["/api/care-numbers"]["get"]>;
export type CarePeriod = NonNullable<NonNullable<paths["/api/care-numbers"]["get"]["parameters"]["query"]>["days"]>;
export type CareMember = Success<paths["/api/care-team"]["get"]>["team"][number];
export type ReportPhoto = Success<paths["/api/conversations/{id}/report-photos"]["get"]>["photos"][number];

export const careApi = {
  conversations: (view: ConversationView, search: string, cursor?: string) =>
    client.get("/api/conversations", { query: { view, ...(search === "" ? {} : { search }), cursor } }),
  /** One client's chats, one for each number they write from or wrote from. */
  chatsOf: (person: string) => client.get("/api/conversations", { query: { view: "all", person } }),
  conversation: (id: string) => client.get("/api/conversations/{id}", { path: { id } }),
  /** The photographs the client sent with their reports, listed; each is read on its own, its viewing logged. */
  reportPhotos: (id: string) => client.get("/api/conversations/{id}/report-photos", { path: { id } }),
  reportPhoto: (id: string, reportId: string, n: number) =>
    client.request<Blob>(
      "GET",
      `/api/conversations/${encodeURIComponent(id)}/report-photos/${encodeURIComponent(reportId)}/${String(n)}`,
      { file: true },
    ),
  replyChat: (id: string, text: string) =>
    client.post("/api/conversations/{id}/replies", { path: { id }, body: { text } }),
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
  deleteLeave: (id: string) => client.post("/api/care-team/leave/{id}/delete", { path: { id } }),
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
  raiseCityMatter: (id: string, note: string) =>
    client.post("/api/conversations/{id}/city-matter", { path: { id }, body: { note } }),
};
