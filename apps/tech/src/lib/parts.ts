// The parts of the app that show and do nothing without signal, the sign-in and the kit, which the phone does not keep
// (../../vite.config.ts, docs/decisions/0284-the-first-screen-and-the-precache.md): each is fetched ahead or as it is first
// drawn, and asked for again whenever it is wanted until it has come.

import type { Answered } from "@maneman/ui/useLoad";
import { loadOrReload } from "@maneman/web-kit/load-or-reload";
import { tookNewBuild } from "@maneman/web-kit/sw-update";
import { useCallback, useEffect, useState } from "react";

/** As long as a write waits for its answer: nothing on the phone stands in for the part either. */
const PATIENCE_MS = 15_000;

interface OnlinePart<Part> {
  /** The part, or null until it has come. */
  readonly here: () => Part | null;
  /** Fetches it: whether it is here, once it is, cannot be fetched or has taken too long. */
  readonly bring: () => Promise<boolean>;
  /** Fetches it before it is wanted. One that cannot be fetched now is fetched as it is drawn. */
  readonly ahead: () => void;
}

/** `load` imports the part's file, which vite.config.ts names among those not kept. */
export function onlinePart<Part>(load: () => Promise<Part>): OnlinePart<Part> {
  let part: Part | null = null;
  let coming: Promise<void> | null = null;
  const here = () => part;
  const keep = (came: Part) => {
    part = came;
  };
  // A release takes the last build's files off the network, so a phone still on that build goes on to the new one.
  const orNewBuild = async (): Promise<Part> => {
    try {
      return await load();
    } catch {
      return (await tookNewBuild()) ? new Promise<never>(() => undefined) : loadOrReload(load);
    }
  };
  return {
    here,
    bring: async () => {
      if (here() !== null) return true;
      coming ??= orNewBuild()
        .then(keep, () => undefined)
        .finally(() => {
          coming = null;
        });
      await Promise.race([coming, new Promise((late) => setTimeout(late, PATIENCE_MS))]);
      return here() !== null;
    },
    ahead: () => void load().then(keep, () => undefined),
  };
}

/** A screen's read, and the part that draws it: without the part, the read is as one nobody answered. */
export function withPart<T>(read: () => Promise<Answered<T>>, part: OnlinePart<unknown>): () => Promise<Answered<T>> {
  return async () => {
    const came = part.bring();
    const answer = await read();
    if (!answer.ok || (await came)) return answer;
    return { ok: false, status: 0, requestId: null };
  };
}

/** A part drawn as soon as it is here: fetched as the screen opens, by itself once there is a network, and at a press. */
export function useOnlinePart<Part>(part: OnlinePart<Part>, noNetwork: boolean) {
  const [state, setState] = useState<"coming" | "here" | "failed">("coming");
  const bring = useCallback(async () => {
    setState((await part.bring()) ? "here" : "failed");
  }, [part]);
  useEffect(() => void bring(), [bring, noNetwork]);
  return {
    here: part.here(),
    hasFailed: state === "failed",
    again: () => {
      setState("coming");
      void bring();
    },
  };
}
