// The request's screen (./RequestForm.tsx): the form once the kit is read, both of which need signal (./part.ts).

import { useLoad } from "@maneman/ui/useLoad";
import { useState } from "react";
import type { Kit } from "../api.ts";
import { kit as copy } from "../content.ts";
import { CardFrame } from "../frame/CardFrame.tsx";
import { Failed, Loading } from "../frame/States.tsx";
import { kitPart, readKit } from "./part.ts";

export function RequestScreen() {
  const [loaded, retry] = useLoad(readKit);
  // The kit as first read, so nothing read later changes what is under a thumb or takes the form away.
  const [kit, setKit] = useState<Kit | null>(null);
  if (kit === null && loaded.state === "loaded") setKit(loaded.value);
  const part = kitPart.here();
  if (kit !== null && part !== null) return <part.RequestForm kit={kit} />;
  return (
    <CardFrame title={copy.request.title} back="/kit">
      {loaded.state === "failed" ? (
        <Failed message={copy.failed} retry={copy.retry} onRetry={retry} requestId={loaded.requestId} />
      ) : (
        <Loading />
      )}
    </CardFrame>
  );
}
