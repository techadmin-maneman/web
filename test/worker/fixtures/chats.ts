// A WhatsApp chat on a number, open, its last message now; and one message in it, the client's "Hello" unless the test
// says otherwise.

import { AT, writeRow, type RowOf } from "./rows.ts";

export const aChat = (row: RowOf<"conversations"> & { readonly mobile_e164: string }) =>
  writeRow(
    "conversations",
    {
      id: crypto.randomUUID(),
      state: "open",
      opened_at: AT,
      last_message_at: AT,
      last_inbound_at: AT,
      created_at: AT,
      updated_at: AT,
    },
    row,
  );

export const aChatMessage = (row: RowOf<"chat_messages"> & { readonly conversation_id: string }) =>
  writeRow(
    "chat_messages",
    {
      id: crypto.randomUUID(),
      direction: "in",
      author: row.direction === undefined || row.direction === "in" ? "client" : "asha@maneman.test",
      text: "Hello",
      sent_at: AT,
      created_at: AT,
    },
    row,
  );
