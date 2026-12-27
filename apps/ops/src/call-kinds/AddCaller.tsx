// A caller written by hand, to try a kind of call with.

import { callKinds } from "../content/call-kinds.ts";
import { CallerDrawer } from "../lib/CallerDrawer.tsx";
import { heardOfAdd } from "../lib/may-be-in.ts";
import { kindsApi, type Kind } from "./kinds-api.ts";
import { readSince } from "./sending.ts";

const copy = callKinds.tries;

export function AddCaller(props: {
  readonly kind: Kind;
  readonly onKind: (kind: Kind) => void;
  readonly onAdded: () => void;
  /** Closed, as nobody here may add one now, and why. */
  readonly onGone: (why: string) => void;
  readonly onClose: () => void;
}) {
  const { kind, onKind, onAdded, onGone, onClose } = props;
  return (
    <CallerDrawer
      title={copy.add}
      sub={kind.name}
      add={copy.add}
      errors={copy.errors}
      send={async (caller) => {
        const answer = await kindsApi.addCaller(kind.id, caller);
        if (!answer.ok && (answer.code === "superseded" || answer.code === "not_permitted")) {
          const { why } = await readSince(kind.id, onKind);
          if (why !== null) onGone(why);
        }
        return heardOfAdd(answer);
      }}
      onAdded={onAdded}
      onClose={onClose}
    />
  );
}
