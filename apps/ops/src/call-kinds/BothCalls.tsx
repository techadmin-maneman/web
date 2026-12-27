// Both calls with one caller, on the words calls go by and on the new ones: side by side, or on a phone one at a time.

import { Button } from "@maneman/ui/Button";
import { Drawer } from "@maneman/ui/Drawer";
import { Segmented } from "@maneman/ui/Segmented";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { classes } from "@maneman/ui/classes";
import { strong, typeLook } from "@maneman/ui/type";
import { useLoad } from "@maneman/ui/useLoad";
import { apiNow } from "@maneman/web-kit/clock";
import { todayInIndia } from "@maneman/web-kit/dates";
import { useCallback, useState } from "react";
import { callKinds } from "../content/call-kinds.ts";
import { calls } from "../content/calls.ts";
import { useIsPhone } from "../lib/media.ts";
import { staffFirstName } from "../lib/who.ts";
import red from "./kind-changes.module.css";
import { kindsApi, type Kind, type Tries } from "./kinds-api.ts";
import { TryTurns } from "./TryResult.tsx";
import styles from "./tries.module.css";

const copy = callKinds.tries;
type Caller = Tries["callers"][number];
type Side = "now" | "next";

function OneCall({ kind, id, title }: { readonly kind: Kind; readonly id: string; readonly title: string }) {
  const [loaded, retry] = useLoad(
    useCallback(() => kindsApi.tries(kind.id, id), [kind.id, id]),
    `try ${id}`,
  );
  const tried = loaded.state === "loaded" ? loaded.value.latest : null;
  return (
    <section className={styles.side}>
      <h3 className={typeLook("body")}>{title}</h3>
      {loaded.state === "loading" && <PanelLoading />}
      {loaded.state === "failed" && <PanelFailed onRetry={retry} requestId={loaded.requestId} />}
      {tried !== null && (
        <>
          <p className={typeLook("secondary", styles.quiet)}>
            {`${calls.when(tried.placed_at, todayInIndia(apiNow()))}, ${callKinds.test.phone(staffFirstName(tried.staff))}`}
          </p>
          <TryTurns tried={tried} />
        </>
      )}
    </section>
  );
}

export function BothCalls(props: {
  readonly kind: Kind;
  readonly caller: Caller;
  /** Null for whoever may only look. */
  readonly onRing: (() => void) | null;
  /** Null where nothing holds the draft up, or for whoever may only look. */
  readonly onBrief: (() => void) | null;
  readonly onClose: () => void;
}) {
  const { kind, caller, onRing, onBrief, onClose } = props;
  const { is, why, broken } = caller;
  const phone = useIsPhone();
  const sides = (["now", "next"] as const).flatMap((side) => {
    const one = caller[side];
    return one === null ? [] : [{ side, ...one }];
  });
  const [shown, setShown] = useState<Side>("next");
  const isOneAtATime = phone && sides.length > 1;
  const foot = onRing !== null && (
    <>
      <Button words variant="secondary" onClick={onRing}>
        {copy.again}
      </Button>
      {onBrief !== null && (
        <Button words variant="primary" onClick={onBrief}>
          {copy.brief}
        </Button>
      )}
    </>
  );
  const said = [...broken.map((rule) => `${calls.page.rule(rule)}.`), why ?? ""].join(" ").trim();
  const isCompared = is === "better" || is === "worse" || is === "same";
  return (
    <Drawer title={caller.name} sub={kind.name} wide={sides.length > 1} foot={foot} onClose={onClose}>
      {(isCompared || said !== "") && (
        <p className={typeLook("body", styles.lead)}>
          {isCompared && <span className={classes(strong, is === "worse" && red.worse)}>{`${copy.is[is]}. `}</span>}
          {said}
        </p>
      )}
      {isOneAtATime && (
        <div className={styles.which}>
          <Segmented
            label={callKinds.version}
            options={sides.map(({ side, score }) => [
              side,
              copy.side(side === "now" ? copy.shortNow : copy.columns.next, score),
            ])}
            value={shown}
            onChange={setShown}
          />
        </div>
      )}
      <div className={styles.sides}>
        {sides
          .filter(({ side }) => !isOneAtATime || side === shown)
          .map(({ side, id, score }) => (
            <OneCall key={id} kind={kind} id={id} title={copy.side(copy.columns[side], score)} />
          ))}
      </div>
    </Drawer>
  );
}
