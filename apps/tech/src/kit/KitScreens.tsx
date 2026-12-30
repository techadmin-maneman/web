// The kit's two screens: each its head, and what it draws once the kit is read (./KitBody.tsx, ./RequestForm.tsx), which
// the phone does not keep (./part.ts).

import { useLoad } from "@maneman/ui/useLoad";
import { typeLook } from "@maneman/ui/type";
import { useEffect, useState } from "react";
import type { Kit } from "../api.ts";
import { kit as copy } from "../content.ts";
import { CardFrame } from "../frame/CardFrame.tsx";
import { ReachOps } from "../frame/ReachOps.tsx";
import { Failed, Loading } from "../frame/States.tsx";
import { SyncLabel } from "../frame/SyncLabel.tsx";
import { useScreen } from "../lib/useScreen.ts";
import { apiDate, clock } from "../lib/when.ts";
import { kitPart, readKit } from "./part.ts";
import styles from "./kit.module.css";

export function KitScreen() {
  const heading = useScreen(copy.title);
  const [loaded, retry, setAfter] = useLoad(readKit);
  const kit = loaded.state === "loaded" ? loaded.value : null;
  const part = kitPart.here();
  // Ops are the way on only where the kit shows nothing: empty, with nothing coming or to hand back, or not read.
  const askOps =
    kit === null
      ? loaded.state === "failed"
      : [kit.held, kit.tools, kit.coming, kit.deliveries, kit.returned].every((list) => list.length === 0);
  // When the kit was last read, so a phone without signal shows how old its figures are.
  const [readAt, setReadAt] = useState<string | null>(null);
  useEffect(() => {
    if (kit !== null) setReadAt(apiDate().toISOString());
  }, [kit]);
  return (
    <main className={styles.screen} data-ground="card">
      <header className={styles.head}>
        <div>
          <h1 className={typeLook("page", styles.title)} ref={heading} tabIndex={-1}>
            {copy.title}
          </h1>
          {readAt !== null && <p className={typeLook("secondary", styles.updated)}>{copy.updated(clock(readAt))}</p>}
        </div>
        <SyncLabel wraps />
      </header>
      {kit === null && loaded.state === "loading" && <Loading shape="rows" />}
      {kit === null && loaded.state === "failed" && (
        <Failed message={copy.failed} retry={copy.retry} onRetry={retry} requestId={loaded.requestId} />
      )}
      {kit !== null && part !== null && <part.KitBody kit={kit} onKit={setAfter} />}
      {askOps && <ReachOps className={styles.reach} />}
    </main>
  );
}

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
