// A caller kept from a call, in words that tell nothing of the person, as the card outlives the call.

import { calls } from "../content/calls.ts";
import { CallerDrawer } from "../lib/CallerDrawer.tsx";
import { heardOfAdd } from "../lib/may-be-in.ts";
import { callsApi } from "./calls-api.ts";
import type { DrawerProps } from "./ReviewDrawers.tsx";

const { keep: copy, errors } = calls.page;

export function KeepCaller({ call, onClose, onKept }: DrawerProps & { readonly onKept: () => void }) {
  return (
    <CallerDrawer
      title={copy.title}
      sub={call.kind}
      add={copy.add}
      errors={errors}
      send={async (caller) => heardOfAdd(await callsApi.keepCaller(call.id, caller))}
      onAdded={() => {
        onKept();
        onClose();
      }}
      onClose={onClose}
    />
  );
}
