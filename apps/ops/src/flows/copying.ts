// A flow copied under a name of its own: each message of the app's own in it is given the name the page calls it by, as
// the copy's words are its own from the start.

import { flowsApi } from "./flows-api.ts";
import { viewOf, type FlowView } from "./flow-view.ts";
import { nameWords } from "./step-words.ts";

/** What the page calls each message of a flow, by its step. */
export const messageNames = (flow: FlowView): Record<string, string> =>
  Object.fromEntries(
    flow.definition.steps.flatMap((step) => (step.kind === "message" ? [[step.id, nameWords(flow, step)]] : [])),
  );

/** Copies the version in force, or the draft of a flow never published, read now, as someone may have changed it. */
export async function copyFlow(from: string, name: string) {
  const read = await flowsApi.flow(from);
  if (!read.ok) return read;
  const view = viewOf(read.body.flow, read.body.flow.version === null ? "draft" : "live");
  return flowsApi.copy(from, { name, names: view === null ? {} : messageNames(view) });
}
