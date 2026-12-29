// How far along a client is, in words: a lead, consulted, fitted, active. Its colour is in ./state-tones.ts.

import type { ClientRecord } from "../api.ts";
import { clients } from "../content.ts";

type Stage = ClientRecord["stage"];

export const STAGES = ["lead", "consulted", "fitted", "active"] as const satisfies readonly Stage[];

/** Whether they are a client: a first fit, a service of any hair patch, or a replacement is done. */
export const isFittedStage = (stage: Stage): boolean => stage === "fitted" || stage === "active";

/** Whether they are a client for their own hair patch's service, none of ours fitted. */
const servicedOnly = (record: ClientRecord): boolean => isFittedStage(record.stage) && record.our_patch === null;

/** A client's stage, and each step of the line beneath their name, in words: a client never fitted was serviced. */
export const stageWords = (record: ClientRecord): string =>
  servicedOnly(record) && record.stage === "fitted" ? clients.serviced : clients.stages[record.stage];
export const stepWords = (record: ClientRecord, step: Stage): string =>
  servicedOnly(record) && step === "fitted" ? clients.journey.serviced : clients.journey.steps[step];
