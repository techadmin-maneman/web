// What became of a write from the kit: that it went through, where nothing else says so; or why it did not, with the
// API's reference to quote to ops where it gave one.

import { focusIfLost } from "@maneman/ui/arrival";
import { ErrorRef } from "@maneman/ui/ErrorRef";
import { useCallback } from "react";
import { reference } from "../content.ts";
import { typeLook } from "@maneman/ui/type";
import styles from "./kit.module.css";

/** Why a write did not go through; `requestId` is the API's, to quote to ops, and null when the phone said it. */
export interface Problem {
  readonly words: string;
  readonly requestId: string | null;
}

export function NotDone({ problem }: { readonly problem: Problem | null }) {
  if (problem === null) return null;
  return (
    <div role="alert">
      <p className={typeLook("secondary", styles.problem)}>{problem.words}</p>
      {problem.requestId !== null && <ErrorRef requestId={problem.requestId} words={reference} />}
    </div>
  );
}

/** That it went through. It takes the keyboard, where what was tapped went with it. */
export function Done({ words }: { readonly words: string }) {
  const line = useCallback((here: HTMLParagraphElement | null) => {
    focusIfLost(here, { preventScroll: true });
  }, []);
  return (
    <p className={typeLook("secondary", styles.done)} role="status" ref={line}>
      {words}
    </p>
  );
}
