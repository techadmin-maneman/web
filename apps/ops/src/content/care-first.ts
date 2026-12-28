// Care's few words that Today and a task's line read (./care.ts takes them from here), apart so the console's first load
// has them without the rest.

import { keptWhole } from "@maneman/web-kit/kept-whole";

export const careFirst = {
  waitingOnUs: "Waiting on us",
  none: "No chats here.",
  /** When our reply was due. */
  overdue: (when: string) => keptWhole(`Overdue · ${when}`),
  overdueNow: "Overdue now",
  /** A chat on Instagram whose account gives no name. */
  unnamed: "Instagram account",
} as const;
