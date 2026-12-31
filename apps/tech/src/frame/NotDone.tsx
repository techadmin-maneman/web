// Why a write asked straight of the API did not go through, with the API's reference to quote to ops where it gave one.

import { ErrorRef } from "@maneman/ui/ErrorRef";
import { Refusal } from "@maneman/ui/Refusal";
import { reference } from "../content.ts";
import styles from "./frame.module.css";

/** Why a write did not go through; `requestId` is the API's, to quote to ops, and null when the phone said it. */
export interface Problem {
  readonly words: string;
  readonly requestId: string | null;
}

const Reference = ({ requestId }: { readonly requestId: string | null }) =>
  requestId !== null && <ErrorRef requestId={requestId} words={reference} />;

/** The same said in the question that asked (packages/ui/ConfirmSheet.tsx). */
export const inQuestion = (problem: Problem | null) => ({
  refused: problem?.words,
  settle: <Reference requestId={problem?.requestId ?? null} />,
});

export const NotDone = ({ problem }: { readonly problem: Problem | null }) =>
  problem !== null && (
    <Refusal said={problem.words} className={styles.problem}>
      <Reference requestId={problem.requestId} />
    </Refusal>
  );
