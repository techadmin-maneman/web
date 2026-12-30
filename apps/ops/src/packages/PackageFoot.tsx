// The foot of a package's record (./PackageRecord.tsx): its place in the order, retiring it or selling it again, and
// deleting one never sold, which alone asks first: retiring has Undo.

import { VERBS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { usePressed } from "@maneman/ui/usePressed";
import { addDays } from "@maneman/web-kit/dates";
import { plainDay } from "@maneman/web-kit/plain-date";
import { errorText } from "@maneman/web-kit/refusal";
import { useState } from "react";
import { DeleteAction } from "@maneman/ui/DeleteAction";
import { RefusedPress } from "@maneman/ui/Refusal";
import { say } from "@maneman/ui/say";
import { SAID } from "@maneman/ui/words";
import { packagesCopy as copy } from "../content/packages.ts";
import { useAccess } from "../lib/access.ts";
import { TakeOff } from "../lib/take-off.tsx";
import { packagesApi, type Package, type Packages } from "./packages-api.ts";
import styles from "./packages.module.css";

type Sent = Awaited<ReturnType<typeof packagesApi.restore>>;

/** What a press asks: sent once at a time, its refusal said with the way to send it again, the page following its answer. */
function useSend(chosen: Package, onChanged: (body: Packages) => void) {
  const [busy, once] = useOneAtATime();
  const [refused, setRefused] = useState<{ readonly said: string; readonly call: () => Promise<Sent> } | null>(null);
  const send = (call: () => Promise<Sent>) =>
    once(async () => {
      setRefused(null);
      const answer = await call();
      if (!answer.ok) {
        setRefused({ said: errorText(copy.errors, answer), call });
        return;
      }
      onChanged(answer.body);
      say({ words: SAID.saved });
    });
  const refusal = refused !== null && (
    <RefusedPress row={chosen.name} said={refused.said} again={() => void send(refused.call)} />
  );
  return { busy, refusal, send };
}

/** Up and down the order, as the console, the app and the site list the packages. */
function Order(props: {
  readonly chosen: Package;
  readonly packages: Packages;
  readonly onChanged: (body: Packages) => void;
}) {
  const { busy, refusal, send } = useSend(props.chosen, props.onChanged);
  const pressed = usePressed(busy);
  const codes = props.packages.packages.map((each) => each.code);
  const at = codes.indexOf(props.chosen.code);
  const moved = (by: number) => {
    const order = [...codes];
    const [taken] = order.splice(at, 1);
    if (taken !== undefined) order.splice(at + by, 0, taken);
    return order;
  };
  return (
    <div className={styles.order}>
      <Button
        icon={VERBS.moveUp}
        variant="secondary"
        size="small"
        {...pressed("up", () => send(() => packagesApi.order(moved(-1))), at <= 0)}
      >
        {copy.foot.up}
      </Button>
      <Button
        icon={VERBS.moveDown}
        variant="secondary"
        size="small"
        {...pressed("down", () => send(() => packagesApi.order(moved(1))), at >= codes.length - 1)}
      >
        {copy.foot.down}
      </Button>
      {refusal}
    </div>
  );
}

/** Selling a retired package again, in one press: retiring it again is as easy. */
function SellAgain(props: { readonly chosen: Package; readonly onChanged: (body: Packages) => void }) {
  const { busy, refusal, send } = useSend(props.chosen, props.onChanged);
  return (
    <>
      <Button
        icon={VERBS.restore}
        variant="secondary"
        size="small"
        busy={busy}
        onClick={() => void send(() => packagesApi.restore(props.chosen.code))}
      >
        {copy.foot.restore}
      </Button>
      {refusal}
    </>
  );
}

/** Retiring it from tomorrow; what is said names the day it goes, as its badge does, which may be a colleague's. */
function Retire({ chosen, packages, onChanged }: Omit<Parameters<typeof PackageFoot>[0], "refresh" | "onGone">) {
  const from = addDays(packages.today, 1);
  const lastDay = (now: Packages) => now.packages.find(({ code }) => code === chosen.code)?.retired_date;
  const saysFrom = (day: string) => copy.status.retiring(plainDay(day));
  return (
    <TakeOff
      {...{ icon: VERBS.retire, label: `${copy.foot.retire} ${chosen.name}`, errors: copy.errors }}
      removal={{
        ...{ name: chosen.name, says: saysFrom(from) },
        saysBy: (now) => {
          const day = lastDay(now);
          return typeof day === "string" ? saysFrom(day) : undefined;
        },
        send: () => packagesApi.retire(chosen.code, from),
        took: ({ undo }) => undo,
        putBack: (undo) => packagesApi.restore(chosen.code, undo),
        ...{ read: packagesApi.packages, isOn: (now: Packages) => lastDay(now) === null, shows: onChanged },
      }}
    >
      {copy.foot.retire}
    </TakeOff>
  );
}

const asked = (open: string, name: string, warning: (name: string) => string) => ({
  open,
  label: () => `${open} ${name}`,
  warning,
  confirm: open,
  sending: open,
});

export function PackageFoot(props: {
  readonly chosen: Package;
  readonly packages: Packages;
  readonly onChanged: (body: Packages) => void;
  readonly refresh: () => Promise<void>;
  readonly onGone: () => void;
}) {
  const { chosen } = props;
  const access = useAccess();
  const retired = chosen.retired_date !== null;
  return (
    <div className={styles.foot}>
      {access.mayCall("POST /api/packages/order") && (
        <Order chosen={chosen} packages={props.packages} onChanged={props.onChanged} />
      )}
      {retired && access.mayCall("POST /api/packages/{code}/restore") && (
        <SellAgain chosen={chosen} onChanged={props.onChanged} />
      )}
      {!retired && access.mayCall("POST /api/packages/{code}/retire") && (
        <Retire chosen={chosen} packages={props.packages} onChanged={props.onChanged} />
      )}
      {chosen.deletable && access.mayCall("DELETE /api/packages/{code}") && (
        <DeleteAction
          act="package.delete"
          beside
          name={chosen.name}
          words={asked(copy.foot.delete, chosen.name, copy.foot.deleteAsk)}
          send={() => packagesApi.remove(chosen.code)}
          refusal={(code) => errorText(copy.errors, { code })}
          onDeleted={async () => {
            await props.refresh();
            props.onGone();
            say({ words: SAID.removed });
          }}
        />
      )}
    </div>
  );
}
