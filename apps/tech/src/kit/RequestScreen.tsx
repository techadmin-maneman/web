// The technician's request of ops for items, from Kit (docs/decisions/0378-tools-and-kits.md): how many of each, why,
// and, after extra use or a spill, what is left, which puts their kit's count right. It opens at what the next seven
// days are short of, or at the request already open, which it takes the place of. Asking needs signal.

import { Button } from "@maneman/ui/Button";
import { Field, TextInput } from "@maneman/ui/Field";
import { SectionHead } from "@maneman/ui/SectionHead";
import { Stepper } from "@maneman/ui/Stepper";
import { useLoad } from "@maneman/ui/useLoad";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { inSkus, pluralOf, skusFor } from "@maneman/web-kit/figures";
import {
  asksWhatIsLeft,
  MAX_REQUEST_NOTE,
  MAX_SKUS_SENT,
  REQUEST_REASONS,
  type RequestReason,
} from "@rules/config/kit-requests.ts";
import { useEffect, useId, useRef, useState } from "react";
import { api, type ItemRequest, type Kit } from "../api.ts";
import { CardFrame } from "../frame/CardFrame.tsx";
import { Failed, Loading } from "../frame/States.tsx";
import { kit as kitCopy, steps } from "../content.ts";
import { sayKnown, theirs } from "../lang/index.ts";
import { redirect } from "../route.ts";
import { useSession } from "../session.ts";
import { Chips } from "../steps/index.ts";
import { ItemName } from "./ItemName.tsx";
import { NotDone, type Problem } from "./NotDone.tsx";
import { shortOf } from "./short.ts";
import { strong, typeLook } from "@maneman/ui/type";
import { classes } from "@maneman/ui/classes";
import styles from "./kit.module.css";

const copy = kitCopy.request;

type Item = Kit["items"][number];

/** What the request asks for so far, by item: how many, and what the technician typed is left. */
interface Draft {
  readonly counts: Readonly<Record<string, number>>;
  readonly left: Readonly<Record<string, string>>;
  readonly reason: RequestReason;
  readonly note: string;
}

/** How many SKUs to ask for an amount, up to the most one request takes. */
const askedFor = (amount: number, item: Parameters<typeof skusFor>[1]): number =>
  Math.min(skusFor(amount, item), MAX_SKUS_SENT);

/** The request as the screen opens: the one open already; or what the next seven days are short of. */
function draftOf(kit: Kit): Draft {
  const { asked } = kit;
  if (asked !== null) {
    const counts = asked.items.map((item) => [item.code, askedFor(item.quantity, item)] as const);
    return { counts: Object.fromEntries(counts), left: {}, reason: asked.reason ?? "other", note: asked.note ?? "" };
  }
  const short = kit.forecast.filter((item) => shortOf(item) > 0);
  return {
    counts: Object.fromEntries(short.map((item) => [item.code, askedFor(shortOf(item), item)])),
    left: {},
    reason: short.length > 0 ? "running_low" : "used_extra",
    note: "",
  };
}

/** Whether the draft asks what is left of an item: one it asks for that a visit uses up, after extra use or a spill. */
const asksLeft = (draft: Draft, item: Item): boolean =>
  !item.tool && (draft.counts[item.code] ?? 0) > 0 && asksWhatIsLeft(draft.reason);

/** What is typed as left: a figure, none, or not one. */
function leftOf(typed: string | undefined): number | null | "wrong" {
  const text = typed?.trim() ?? "";
  if (text === "") return null;
  return /^\d{1,6}$/.test(text) ? Number(text) : "wrong";
}

/** What the draft asks of ops. */
const itemsOf = (draft: Draft, items: readonly Item[]): ItemRequest["items"] =>
  items.flatMap((item) => {
    const quantity = draft.counts[item.code] ?? 0;
    if (quantity === 0) return [];
    const left = asksLeft(draft, item) ? leftOf(draft.left[item.code]) : null;
    return [{ code: item.code, quantity, ...(typeof left === "number" ? { left } : {}) }];
  });

/** What the request still waits on before it can be sent; null once it can. */
function waitingOn(draft: Draft, items: readonly Item[]): string | null {
  if (itemsOf(draft, items).length === 0) return copy.pickItem;
  const wrong = items.some((item) => asksLeft(draft, item) && leftOf(draft.left[item.code]) === "wrong");
  return wrong ? copy.checkLeft : null;
}

/** An item to ask for: what the kit holds of it, how many to send, and what is left of it where that is asked. */
function ItemRow(props: {
  readonly item: Item;
  readonly holds: string;
  readonly draft: Draft;
  readonly onDraft: (draft: Draft) => void;
}) {
  const { item, draft } = props;
  const nameId = useId();
  const name = sayKnown(item.name);
  const count = draft.counts[item.code] ?? 0;
  const left = draft.left[item.code] ?? "";
  return (
    <li className={styles.item}>
      <div className={styles.line}>
        <div className={styles.what}>
          <p className={typeLook("secondary", classes(strong, styles.name))} id={nameId}>
            <ItemName name={item.name} />
          </p>
          <p className={typeLook("secondary", styles.note)}>{props.holds}</p>
        </div>
        <Stepper
          value={count}
          max={item.tool ? 1 : MAX_SKUS_SENT}
          onChange={(value) => {
            props.onDraft({ ...draft, counts: { ...draft.counts, [item.code]: value } });
          }}
          lessLabel={steps.consumables.less(theirs(name), 1, item.sku)}
          moreLabel={steps.consumables.more(theirs(name), 1, item.sku)}
          said={steps.consumables.count(theirs(name), count)}
        />
      </div>
      {asksLeft(draft, item) && (
        <Field
          className={styles.left}
          label={copy.left(pluralOf(item.unit))}
          error={leftOf(left) === "wrong" ? copy.leftWrong : null}
          look={{ label: styles.leftLabel, error: styles.leftError }}
        >
          {(control) => (
            <TextInput
              {...control}
              aria-describedby={[nameId, control["aria-describedby"]].filter(Boolean).join(" ")}
              className={styles.leftBox}
              inputMode="numeric"
              autoComplete="off"
              maxLength={6}
              value={left}
              onChange={(event) => {
                props.onDraft({ ...draft, left: { ...draft.left, [item.code]: event.target.value } });
              }}
            />
          )}
        </Field>
      )}
    </li>
  );
}

/** What the kit holds of an item: "1 bottle + 45 ml in kit"; a tool's labels, or that it is not there. */
function holdsOf(item: Item, kit: Kit): string {
  if (!item.tool) return copy.inKit(inSkus(Math.max(item.held, 0), item));
  const labels = kit.tools.filter((tool) => tool.code === item.code).map((tool) => tool.label);
  return labels.length === 0 ? copy.notInKit : labels.join(", ");
}

/** Sends the draft, in place of the request open: what became of it, where it did not go. */
function useAsking(kit: Kit) {
  const [replaces, setReplaces] = useState(kit.asked?.id ?? null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [busy, once] = useOneAtATime();
  // The same request tried again keeps its ID, so it is asked once; one changed since is another.
  const tried = useRef<{ readonly said: string; readonly id: string } | null>(null);
  const ask = (asking: Omit<ItemRequest, "id" | "replaces">) =>
    once(async () => {
      const said = JSON.stringify([replaces, asking]);
      const id = tried.current?.said === said ? tried.current.id : crypto.randomUUID();
      tried.current = { said, id };
      setProblem(null);
      const answer = await api.requestItems({ id, replaces, ...asking });
      if (answer.ok) {
        redirect("/kit");
        return;
      }
      if (answer.status !== 409) {
        setProblem({ words: kitCopy.notDone, requestId: answer.requestId });
        return;
      }
      const fresh = await api.kit();
      if (fresh.ok) setReplaces(fresh.body.asked?.id ?? null);
      setProblem({ words: copy.changed, requestId: null });
    });
  return { ask, busy, problem };
}

function RequestForm({ kit }: { readonly kit: Kit }) {
  const { offline } = useSession();
  const [draft, setDraft] = useState(() => draftOf(kit));
  const { ask, busy, problem } = useAsking(kit);
  // What went wrong is said at the screen's end, which may be out of sight.
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (problem !== null) end.current?.scrollIntoView({ block: "nearest" });
  }, [problem]);
  const items = itemsOf(draft, kit.items);
  const waiting = waitingOn(draft, kit.items);
  const note = draft.note.trim();
  const groups = [
    { id: "request-consumables", title: copy.consumables, items: kit.items.filter((item) => !item.tool) },
    { id: "request-tools", title: copy.tools, items: kit.items.filter((item) => item.tool) },
  ].filter((group) => group.items.length > 0);
  return (
    <CardFrame
      title={copy.title}
      back="/kit"
      helper={offline ? undefined : waiting}
      foot={
        <Button
          variant="primary"
          size="action"
          busy={busy}
          disabled={offline || waiting !== null}
          onClick={() => void ask({ reason: draft.reason, items, ...(note === "" ? {} : { note }) })}
        >
          {offline ? kitCopy.needsSignal : copy.send(items.reduce((sum, item) => sum + item.quantity, 0))}
        </Button>
      }
    >
      <div>
        {groups.map((group, at) => (
          <section key={group.id} className={styles.section} aria-labelledby={group.id}>
            <SectionHead id={group.id} title={group.title} size="list" ruled={at > 0} />
            <ul className={styles.list}>
              {group.items.map((item) => (
                <ItemRow key={item.code} item={item} holds={holdsOf(item, kit)} draft={draft} onDraft={setDraft} />
              ))}
            </ul>
          </section>
        ))}
        <Chips
          title={copy.why}
          options={REQUEST_REASONS.map((id) => ({ id, label: copy.reasons[id] }))}
          isChosen={(id) => id === draft.reason}
          onChoose={(reason) => {
            setDraft({ ...draft, reason });
          }}
        />
        <div className={styles.words}>
          <Field label={copy.note}>
            {(control) => (
              <TextInput
                {...control}
                maxLength={MAX_REQUEST_NOTE}
                value={draft.note}
                onChange={(event) => {
                  setDraft({ ...draft, note: event.target.value });
                }}
              />
            )}
          </Field>
          <div ref={end}>
            <NotDone problem={problem} />
          </div>
        </div>
      </div>
    </CardFrame>
  );
}

export function RequestScreen() {
  const [loaded, retry] = useLoad(api.kit);
  // The kit as first read, so nothing read later changes what is under a thumb or takes the form away.
  const [kit, setKit] = useState<Kit | null>(null);
  if (kit === null && loaded.state === "loaded") setKit(loaded.value);
  if (kit !== null) return <RequestForm kit={kit} />;
  return (
    <CardFrame title={copy.title} back="/kit" foot={null}>
      {loaded.state === "failed" ? (
        <Failed message={kitCopy.failed} retry={kitCopy.retry} onRetry={retry} requestId={loaded.requestId} />
      ) : (
        <Loading onPaper />
      )}
    </CardFrame>
  );
}
