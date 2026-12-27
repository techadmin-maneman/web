// "Test call": one of the team rung by a kind's newest words, playing a caller (docs/decisions/0467-a-change-is-tried-first.md).
// It is asked after every few seconds until it is scored. Closed as it rings, the call goes on, and its page has the score.

import { Button } from "@maneman/ui/Button";
import { CancelButton } from "@maneman/ui/CancelButton";
import { Drawer } from "@maneman/ui/Drawer";
import { Field, Select } from "@maneman/ui/Field";
import { Notice } from "@maneman/ui/Notice";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import form from "@maneman/ui/forms.module.css";
import { typeLook } from "@maneman/ui/type";
import { useLoad, valueOfLoad } from "@maneman/ui/useLoad";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { apiNow } from "@maneman/web-kit/clock";
import { errorText } from "@maneman/web-kit/refusal";
import { missingFrom } from "@rules/policy/call-kinds.ts";
import { useCallback, useEffect, useRef, useState } from "react";
import { callKinds } from "../content/call-kinds.ts";
import { calls } from "../content/calls.ts";
import { said } from "../content/said.ts";
import { whoami } from "../lib/access.ts";
import { Told } from "../lib/Told.tsx";
import { staffFirstName, staffName } from "../lib/who.ts";
import { FilesBlock, isFilesHeld } from "./ApproveKind.tsx";
import { newestShape } from "./came-first.ts";
import { kindsApi, type Kind, type Tries } from "./kinds-api.ts";
import { whoDid } from "./sending.ts";
import { afterPress, afterRead, gaveUp, TO_RING, type Came, type Trying, type TryRead } from "./trying.ts";
import { TryResult } from "./TryResult.tsx";
import styles from "./tries.module.css";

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
  readonly isMissing: boolean;
  readonly isBusy: boolean;
  readonly onChange: (next: Partial<Chosen>) => void;
}) {
  const { phones, callers, chosen, isMissing, isBusy, onChange } = props;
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
          label={copy.play}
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
          <h3 className={typeLook("card", form.ruleTitle)}>{copy.part}</h3>
          <ol className={styles.steps}>
            {part.split("\n").map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ol>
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

/** Why nobody can be rung by these words yet; null where somebody can. */
function Unready({ kind }: { readonly kind: Kind }) {
  const line = useRef<HTMLSpanElement>(null);
  const shape = newestShape(kind);
  const missing = missingFrom(shape);
  const [first] = missing;
  if (first === undefined) return <FilesBlock kind={kind} shape={shape} line={line} isRefusal={false} />;
  const { needed } = callKinds.approve;
  return (
    <Notice tone="warning">
      {missing.length === 1
        ? copy.missingOne(callKinds.toDo[first])
        : copy.missing(missing.map((part) => needed[part]))}
    </Notice>
  );
}

interface Props {
  readonly kind: Kind;
  /** The caller to play; the first not rung where it is not named. */
  readonly caller?: string | undefined;
  readonly onKind: (kind: Kind) => void;
  /** One was scored, which every page of its tries reads again. */
  readonly onScored: () => void;
  /** Closed, as nobody here may ring it now, and why. */
  readonly onGone: (why: string) => void;
  readonly onClose: () => void;
}

/** Where the test call stands, with the way to ring one and to go back for another. */
function useTrying({ kind, onKind, onScored, onGone }: Props, reread: () => Promise<void>) {
  const [stands, setStands] = useState<Trying>(TO_RING);
  const [read, setRead] = useState<Tries | null>(null);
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
      const answer = await kindsApi.ring(kind.id, { ...given, id: sending.id, revision: kind.revision });
      const after = afterPress(sending, answer);
      if (after.at === "form" && after.came?.why === "closed") await reread();
      if (after.at === "form" && after.came?.why === "changed") {
        const now = await kindsApi.kind(kind.id);
        if (now.ok) {
          const { retired, mine, team } = now.body.kind;
          onKind(now.body.kind);
          if (retired !== null) onGone(callKinds.first.retired(whoDid(retired)));
          else if (!mine) onGone(callKinds.first.team(callKinds.teams[team]));
        }
      }
      setStands(after);
    });
  const again = () => {
    setStands(TO_RING);
  };
  return { stands, read, ring, again };
}

const cameWords = (came: Came, who: string | null): string | null => {
  if (came.why === "closed") return null;
  return came.why === "refused" ? errorText(copy.errors(who), came) : copy.came[came.why];
};

function Ended(props: {
  readonly kind: Kind;
  readonly tries: Tries;
  readonly tried: TryRead;
  readonly whose: (email: string) => string | null;
  readonly again: () => void;
  readonly onClose: () => void;
}) {
  const { kind, tries, tried, whose, again, onClose } = props;
  const who = whose(tried.staff);
  const name = tries.callers.find(({ id }) => id === tried.caller)?.name ?? "";
  const under = `${copy.phone(who)}, ${calls.length(tried.seconds ?? 0)}. ${copy.played(who, name)}`;
  const foot = (
    <>
      <CancelButton onClick={onClose} />
      <Button words variant="secondary" onClick={again}>
        {copy.again}
      </Button>
    </>
  );
  return (
    <Drawer title={copy.button} sub={kind.name} foot={foot} onClose={onClose}>
      <TryResult {...{ kind, tries, tried, under }} />
    </Drawer>
  );
}

function Ringing(
  props: Props & { readonly tries: Tries; readonly me: string | null; readonly reread: () => Promise<void> },
) {
  const { kind, tries, me, reread, onClose } = props;
  const phones = phonesOf(tries.phones, me);
  const first = tries.callers.find(({ is }) => is === "not_rung") ?? tries.callers[0];
  const [chosen, setChosen] = useState<Chosen>({
    to: me !== null && tries.phones.includes(me) ? me : "",
    language: "hi",
    caller: props.caller ?? first?.id ?? "",
  });
  const { to, caller } = chosen;
  const [isMissing, setMissing] = useState(false);
  const { stands, read, ring, again } = useTrying(props, reread);
  const whose = (email: string) => (email === me ? null : staffFirstName(email));
  const played = tries.callers.find(({ id }) => id === caller);

  if (stands.at === "ended") {
    return <Ended {...{ kind, onClose, again }} tries={read ?? tries} tried={stands.tried} whose={whose} />;
  }
  const isBusy = stands.at !== "form";
  const came = stands.at === "form" ? stands.came : null;
  const { opens, closes, rings } = tries.hours;
  const isClosed = !isBusy && (rings !== "now" || came?.why === "closed");
  const isReady = missingFrom(newestShape(kind)).length === 0 && !isFilesHeld(kind);
  const canRing = isReady && !isClosed && played !== undefined && phones.length > 0;
  const words = came === null ? null : cameWords(came, whose(to));
  const press = () => {
    setMissing(to === "");
    if (to !== "") void ring(chosen);
  };
  return (
    <Drawer
      title={copy.button}
      sub={kind.name}
      busy={stands.at === "sending"}
      foot={
        <>
          <CancelButton disabled={stands.at === "sending"} onClick={onClose} />
          {canRing && (
            <Button variant="primary" words busy={isBusy} onClick={press}>
              {copy.now}
            </Button>
          )}
        </>
      }
      onClose={onClose}
    >
      {isBusy && <Told tone="info" words={copy.calling(whose(to))} />}
      {!isReady && <Unready kind={kind} />}
      {isReady && isClosed && (
        <Told tone="warning" words={copy.hours(opens, closes, rings === "today" ? "today" : "tomorrow")} />
      )}
      {words !== null && !isClosed && <Told tone="bad" words={words} />}
      {phones.length === 0 && <Notice tone="warning">{copy.noPhones}</Notice>}
      {tries.callers.length === 0 && <p className={typeLook("body")}>{callKinds.tries.none}</p>}
      {tries.callers.length > 0 && (
        <Asked
          {...{ phones, chosen, isMissing, isBusy }}
          callers={tries.callers}
          onChange={(next) => {
            setChosen({ ...chosen, ...next });
            setMissing(false);
          }}
        />
      )}
    </Drawer>
  );
}

/** Its callers, the hours and the phones are read as it opens. */
export function TestKind(props: Props) {
  const { id, name } = props.kind;
  const [loaded, retry, , reread] = useLoad(useCallback(() => kindsApi.tries(id), [id]));
  const [me] = useLoad(whoami, "whoami");
  if (loaded.state === "loaded" && me.state !== "loading") {
    return <Ringing {...props} tries={loaded.value} me={valueOfLoad(me)?.signed_in_as ?? null} reread={reread} />;
  }
  return (
    <Drawer title={copy.button} sub={name} onClose={props.onClose}>
      {loaded.state === "failed" ? <PanelFailed onRetry={retry} requestId={loaded.requestId} /> : <PanelLoading />}
    </Drawer>
  );
}
