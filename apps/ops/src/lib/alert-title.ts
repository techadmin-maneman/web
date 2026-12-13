// The few words that name what went wrong in an alert, on Tasks' Alerts and where Activity says one was dealt with.

import { needsAHand as copy } from "../content/tasks.ts";

export function alertTitle(kind: string): string {
  const named = copy.kinds[kind];
  if (named !== undefined) return named;
  return kind.startsWith("books_") ? copy.books : copy.other;
}
