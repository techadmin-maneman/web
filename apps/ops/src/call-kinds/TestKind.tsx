// "Test call": one of the team rung by a kind's newest words, playing a caller (docs/decisions/0467-a-change-is-tried-first.md).
// It is asked after every few seconds until it is scored. Closed as it rings, the call goes on, and its page has the score.

import { Button } from "@maneman/ui/Button";
import { CancelButton } from "@maneman/ui/CancelButton";
import { Drawer } from "@maneman/ui/Drawer";
import { EmptyState } from "@maneman/ui/EmptyState";
import { Field, Select } from "@maneman/ui/Field";
import { Notice } from "@maneman/ui/Notice";
import { NumberedSteps } from "@maneman/ui/NumberedSteps";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import form from "@maneman/ui/forms.module.css";
import { focusIfLost } from "@maneman/ui/arrival";
import { textLinkLook } from "@maneman/ui/TextLink";
import { typeLook } from "@maneman/ui/type";
import { useLoad, valueOfLoad } from "@maneman/ui/useLoad";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { apiNow } from "@maneman/web-kit/clock";
import { errorText } from "@maneman/web-kit/refusal";
import { missingFrom } from "@rules/policy/call-kinds.ts";
import { ringsFrom } from "@rules/policy/calls.ts";
import { useCallback, useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { callKinds } from "../content/call-kinds.ts";
import { calls } from "../content/calls.ts";
import { said } from "../content/said.ts";
import { OpsLink } from "../frame/Shell.tsx";
import { whoami } from "../lib/access.ts";
import { useInSight } from "../lib/in-sight.ts";
import { Told } from "../lib/Told.tsx";
import { staffFirstName, staffName } from "../lib/who.ts";
import { triesPath } from "../route.ts";
import { FilesBlock, isFilesHeld } from "./ApproveKind.tsx";
import { newestShape } from "./came-first.ts";
import { kindsApi, type Kind, type Tries } from "./kinds-api.ts";
import { readSince, triesOver, whyGone, type Tried } from "./sending.ts";
import { afterPress, afterRead, gaveUp, TO_RING, type Came, type Trying, type TryRead } from "./trying.ts";
import { TryResult } from "./TryResult.tsx";

const copy = callKinds.test;
const ASK_EVERY_MS = 3000;
const ASK_FOR_MS = 10 * 60_000;
const LANGUAGES = (["hi", "en"] as const).map((each) => [each, said.languages[each]] as const);
type Choices = readonly (readonly [key: string, words: string])[];

function Choose(props: {
  readonly label: string;
  readonly value: string;
  readonly choices: Choices;
  readonly error?: string | null;
  readonly disabled: boolean;
  readonly onChange: (key: string) => void;
}) {
  const { label, value, choices, error = null, disabled, onChange } = props;
  return (
    <Field label={label} className={form.field} error={error}>
      {(control) => (
        <Select
          {...control}
          width="area"
          value={value}
          disabled={disabled}
          onChange={(event) => {
            onChange(event.target.value);
          }}
        >
          {value === "" && <option value="">{copy.choose}</option>}
          {choices.map(([key, words]) => (
            <option key={key} value={key}>
              {words}
            </option>
          ))}
        </Select>
      )}
    </Field>
  );
}

interface Chosen {
  readonly to: string;
  readonly language: "en" | "hi";
  readonly caller: string;
}

/** Whom to ring, in which language and as whom, with the part they play. */
function Asked(props: {
  readonly phones: Choices;
  readonly callers: Tries["callers"];
  readonly chosen: Chosen;
  /** Who plays the caller; null for the reader, and while nobody is chosen. */
  readonly who: string | null;
  readonly isMissing: boolean;
  readonly isBusy: boolean;
  readonly onChange: (next: Partial<Chosen>) => void;
}) {
  const { phones, callers, chosen, who, isMissing, isBusy, onChange } = props;
  const part = callers.find(({ id }) => id === chosen.caller)?.part ?? null;
  return (
    <>
      <div className={form.fields}>
        <Choose
          label={copy.ring}
          value={chosen.to}
          choices={phones}
          error={isMissing ? copy.toChoose : null}
          disabled={isBusy}
          onChange={(to) => {
            onChange({ to });
          }}
        />
        <Choose
          label={copy.language}
          value={chosen.language}
          choices={LANGUAGES}
          disabled={isBusy}
          onChange={(next) => {
            onChange({ language: next === "en" ? "en" : "hi" });
          }}
        />
        <Choose
          label={copy.play(who)}
          value={chosen.caller}
          choices={callers.map(({ id, name }) => [id, name])}
          disabled={isBusy}
          onChange={(caller) => {
            onChange({ caller });
          }}
        />
      </div>
      {part !== null && (
        <section className={form.group}>
          <h3 className={typeLook("card", form.ruleTitle)}>{copy.part(who)}</h3>
          <NumberedSteps steps={part.split("\n")} />
        </section>
      )}
    </>
  );
}

/** Whose phone may ring, the reader's own first; two of one name each by their address. */
function phonesOf(phones: readonly string[], me: string | null): Choices {
  const names = phones.map(staffName);
  const isShared = (name: string) => names.filter((other) => other === name).length > 1;
  return phones
    .toSorted((one, other) => Number(other === me) - Number(one === me))
    .map((email) => {
      if (email === me) return [email, copy.you(staffFirstName(email))];
      return [email, isShared(staffName(email)) ? email : staffName(email)];
    });
}

const isReady = (kind: Kind): boolean => missingFrom(newestShape(kind)).length === 0 && !isFilesHeld(kind);

/** Why nobody can be rung by these words yet, told as it comes where it answers a press; null where somebody can. */
function Unready({ kind, isRefusal }: { readonly kind: Kind; readonly isRefusal: boolean }) {
  const line = useInSight(isRefusal ? kind : null);
  const shape = newestShape(kind);
  const missing = missingFrom(shape);
  const [first] = missing;
  if (first === undefined) return <FilesBlock kind={kind} shape={shape} {...{ line, isRefusal }} />;
  const { needed } = callKinds.approve;
  return (
    <Notice tone="warning">
      <span ref={line} role={isRefusal ? "alert" : undefined}>
        {missing.length === 1
          ? copy.missingOne(callKinds.toDo[first])
          : copy.missing(missing.map((part) => needed[part]))}
      </span>
    </Notice>
  );
}

interface Props {
  /** As it was when this opened. */
  readonly kind: Kind;
  /** The caller to play, until another is chosen; else the first not rung. */
  readonly caller?: string | undefined;
  readonly onKind: (kind: Kind) => void;
  /** One was scored, which every page of its tries reads again. */
  readonly onScored: () => void;
  /** Closed, as nobody here may ring it now, and why. */
  readonly onGone: (why: string) => void;
  readonly onClose: () => void;
}

/** Where the test call stands, with the way to ring one and to go back for another. */
function useTrying(
  { kind: given, onKind, onScored, onGone }: Props,
  opened: Tried | null,
  reread: () => Promise<void>,
) {
  /** As it stood once a ring was refused as it had changed: null before one was. */
  const [since, setSince] = useState<Kind | null>(null);
  const kind = since ?? opened?.kind ?? given;
  const onOpened = useEffectEvent(({ kind: now }: Tried) => {
    if (now === given) return;
    onKind(now);
    const why = whyGone(now);
    if (why !== null) onGone(why);
  });
  useEffect(() => {
    if (opened !== null) onOpened(opened);
  }, [opened]);
  const [stands, setStands] = useState<Trying>(TO_RING);
  const [read, setRead] = useState<Tries | null>(null);
  /** Whose phone the last press was for, whoever is chosen since. */
  const [rung, setRung] = useState<string | null>(null);
  const [, once] = useOneAtATime();
  const ringing = stands.at === "ringing" ? stands.id : null;
  useEffect(() => {
    if (ringing === null) return undefined;
    const until = apiNow() + ASK_FOR_MS;
    let next: ReturnType<typeof setTimeout>;
    let isOpen = true;
    const ask = async () => {
      const answer = await kindsApi.tries(kind.id, ringing);
      if (!isOpen) return;
      if (answer.ok) setRead(answer.body);
      setStands((now) => afterRead(now, ringing, answer.ok ? answer.body : null));
      if (answer.ok && answer.body.latest?.state === "scored") onScored();
      else if (apiNow() < until) next = setTimeout(() => void ask(), ASK_EVERY_MS);
      else setStands((now) => gaveUp(now, ringing));
    };
    next = setTimeout(() => void ask(), ASK_EVERY_MS);
    return () => {
      isOpen = false;
      clearTimeout(next);
    };
  }, [ringing, kind.id, onScored]);
  const ring = (given: Chosen) =>
    once(async () => {
      const sending = { at: "sending", id: crypto.randomUUID() } as const;
      setStands(sending);
      setRung(given.to);
      const answer = await kindsApi.ring(kind.id, { ...given, id: sending.id, revision: kind.revision });
      let after = afterPress(sending, answer);
      const came = after.at === "form" ? after.came : null;
      if (came?.why === "closed") await reread();
      if (came?.why === "changed" || (came?.why === "refused" && came.code === "not_permitted")) {
        const { now, why } = await readSince(kind.id, onKind);
        if (why !== null) onGone(why);
        if (now !== null) setSince(now);
        // Not read, it can't be rung as it is: the next press asks again.
        else if (came.why === "changed") after = { at: "form", came: { why: "refused", code: "unknown" } };
      }
      setStands(after);
    });
  const again = () => {
    setStands(TO_RING);
  };
  return { kind, stands, read, rung, ring, again };
}

const cameWords = (came: Came, who: string | null): string | null => {
  if (came.why === "closed") return null;
  return came.why === "refused" ? errorText(copy.errors(who), came) : copy.came[came.why];
};

/**
 * What takes the place of what was pressed is read from the top, by the keyboard too: the score, the form again, or why
 * there is no Ring now.
 */
function useFromTheTop(titleId: string, shows: "score" | "form" | "why not"): void {
  const last = useRef(shows);
  useEffect(() => {
    const was = last.current;
    last.current = shows;
    // The form as it opens has the keyboard where the drawer put it.
    if (was === shows || (was === "why not" && shows === "form")) return;
    const title = document.getElementById(titleId);
    const body = title?.closest("dialog")?.querySelector("[data-drawer-body]");
    if (body) body.scrollTop = 0;
    focusIfLost(title);
  }, [titleId, shows]);
}

interface Read {
  readonly kind: Kind;
  readonly tries: Tries;
  readonly me: string | null;
}
const whose = (email: string, me: string | null) => (email === me ? null : staffFirstName(email));

function Ended({ tries, me, tried }: Omit<Read, "kind"> & { readonly tried: TryRead }) {
  const who = whose(tried.staff, me);
  const name = tries.callers.find(({ id }) => id === tried.caller)?.name ?? "";
  const under = `${copy.phone(who)}, ${calls.length(tried.seconds ?? 0)}. ${copy.played(who, name)}`;
  return <TryResult {...{ tries, tried, under }} />;
}

/** The reader's own phone, in Hindi, as the first caller not rung, until they choose otherwise. */
function chosenFrom({ phones, callers }: Tries, me: string | null, given: Partial<Chosen>): Chosen {
  const first = callers.find(({ is }) => is === "not_rung") ?? callers[0];
  return { to: me !== null && phones.includes(me) ? me : "", language: "hi", caller: first?.id ?? "", ...given };
}

/** Whether the hours keep the phone from ringing, as they were read or as the last press was told. */
const isShut = (stands: Trying, { hours }: Tries): boolean =>
  stands.at === "form" && (hours.rings !== "now" || stands.came?.why === "closed");

/** What is asked before a ring, under what came of the last one or keeps the next from going out. */
function ToRing(
  props: Read & {
    readonly stands: Trying;
    readonly rung: string | null;
    readonly chosen: Chosen;
    readonly isMissing: boolean;
    readonly onChange: (next: Partial<Chosen>) => void;
  },
) {
  const { kind, tries, me, stands, rung, chosen, isMissing, onChange } = props;
  const { opens, closes, rings } = tries.hours;
  const isBusy = stands.at !== "form";
  const isClosed = isShut(stands, tries);
  // Shut since they were read, where they could not be read again.
  const day = rings === "now" ? ringsFrom({ opens, closes }, new Date(apiNow())) : rings;
  const came = stands.at === "form" ? stands.came : null;
  const who = whose(rung ?? chosen.to, me);
  // As it changed it may have lost what a ring needs, and then that alone is said.
  const isRefusal = came?.why === "changed" && !isReady(kind);
  const words = came === null || isRefusal ? null : cameWords(came, who);
  return (
    <>
      {isBusy && <Told tone="info" words={copy.calling(who)} />}
      {!isReady(kind) && <Unready {...{ kind, isRefusal }} />}
      {isReady(kind) && isClosed && (
        <Told tone="warning" words={copy.hours(opens, closes, day === "today" ? "today" : "tomorrow")} />
      )}
      {words !== null && !isClosed && <Told tone="bad" words={words} />}
      {tries.phones.length === 0 && <Notice tone="warning">{copy.noPhones}</Notice>}
      {tries.callers.length === 0 ? (
        <EmptyState
          look="panel"
          line={copy.noCallers}
          action={
            <OpsLink className={textLinkLook()} to={triesPath(kind.id)}>
              {callKinds.tries.add}
            </OpsLink>
          }
        />
      ) : (
        <Asked
          {...{ chosen, isMissing, isBusy, onChange }}
          phones={phonesOf(tries.phones, me)}
          callers={tries.callers}
          who={chosen.to === "" ? null : whose(chosen.to, me)}
        />
      )}
    </>
  );
}

/** One drawer from its opening to the score, so nothing slides in again. Its callers, the hours and the phones are read as it opens. */
export function TestKind(props: Props) {
  const { kind: over, caller, onClose } = props;
  const [loaded, retry, , reread] = useLoad(useCallback(() => triesOver(over), [over]));
  const [signedIn] = useLoad(whoami, "whoami");
  const me = valueOfLoad(signedIn)?.signed_in_as ?? null;
  const [given, setGiven] = useState<Partial<Chosen>>(caller === undefined ? {} : { caller });
  const [isMissing, setMissing] = useState(false);
  const { kind, stands, read, rung, ring, again } = useTrying(props, valueOfLoad(loaded), reread);
  const titleId = useId();
  const tries = signedIn.state === "loading" ? null : (valueOfLoad(loaded)?.tries ?? null);
  const chosen = tries === null ? null : chosenFrom(tries, me, given);
  const canRing =
    tries !== null && isReady(kind) && !isShut(stands, tries) && tries.callers.length > 0 && tries.phones.length > 0;
  const isForm = canRing ? "form" : "why not";
  useFromTheTop(titleId, stands.at === "ended" ? "score" : isForm);
  const press = () => {
    if (chosen === null) return;
    setGiven(chosen);
    setMissing(chosen.to === "");
    if (chosen.to !== "") void ring(chosen);
  };
  const foot =
    stands.at === "ended" ? (
      <Button key="again" words variant="secondary" onClick={again}>
        {copy.again}
      </Button>
    ) : (
      <>
        {/* Once it rings, Cancel would read as stopping the call. */}
        {stands.at === "form" && <CancelButton onClick={onClose} />}
        {canRing && (
          <Button variant="primary" words busy={stands.at !== "form"} onClick={press}>
            {copy.now}
          </Button>
        )}
      </>
    );
  return (
    <Drawer {...{ titleId, foot, onClose }} title={copy.button} sub={kind.name} busy={stands.at === "sending"}>
      {loaded.state === "failed" && <PanelFailed onRetry={retry} requestId={loaded.requestId} />}
      {loaded.state !== "failed" && tries === null && <PanelLoading />}
      {tries !== null && stands.at === "ended" && <Ended me={me} tries={read ?? tries} tried={stands.tried} />}
      {tries !== null && chosen !== null && stands.at !== "ended" && (
        <ToRing
          {...{ kind, tries, me, stands, rung, chosen, isMissing }}
          onChange={(next) => {
            setGiven({ ...given, ...next });
            setMissing(false);
          }}
        />
      )}
    </Drawer>
  );
}
