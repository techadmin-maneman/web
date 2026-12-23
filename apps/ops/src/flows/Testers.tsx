// Who on the team may be sent a test, read as its drawer opens (./TestMessage.tsx, ./TestCall.tsx).

import { FormDrawer } from "@maneman/ui/FormDrawer";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { useLoad, valueOfLoad } from "@maneman/ui/useLoad";
import type { ReactNode } from "react";
import { said as copy } from "../content/said.ts";
import { staffName } from "../lib/who.ts";
import { messageWordsApi as api } from "./message-words-api.ts";

export type People = readonly (readonly [email: string, name: string])[];

interface Props {
  /** The step the test is of. */
  readonly name: string;
  readonly children: (people: People) => ReactNode;
  readonly onClose: () => void;
}

export function Testers({ name, children, onClose }: Props) {
  const [loaded, retry] = useLoad(api.testers, "step testers");
  const emails = valueOfLoad(loaded)?.people ?? null;
  if (emails === null) {
    return (
      <FormDrawer title={copy.test.title} sub={name} onClose={onClose}>
        {loaded.state === "failed" ? <PanelFailed onRetry={retry} requestId={loaded.requestId} /> : <PanelLoading />}
      </FormDrawer>
    );
  }
  const names = emails.map(staffName);
  const isShared = (each: string) => names.filter((other) => other === each).length > 1;
  return children(emails.map((email) => [email, isShared(staffName(email)) ? email : staffName(email)]));
}
