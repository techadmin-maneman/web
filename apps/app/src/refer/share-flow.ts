// What the share sheet (./ShareSheet.tsx) does, apart from how it draws it: the card chosen, the consent its own
// photographs need, the card made, and the share itself (docs/decisions/0048-referrals.md).
//
// The consent is recorded first where it is still to give, then the API makes the card from the client's first fit's
// photographs, and the phone reads it back to send as a file: the phone never makes or sends a card itself. Every
// step that changes what the invite shows waits for the API's answer, and a refusal says so and changes nothing: an
// invite must never carry photographs the client thinks are gone.

import { say } from "@maneman/ui/say";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { useEffect, useRef, useState } from "react";
import { api, cardUrl, makeCard, storedCard, type Refer } from "../api.ts";
import { booking, refer } from "../content.ts";
import { became, type Became } from "../lib/became.ts";
import { usage } from "../lib/usage.ts";
import { useSession } from "../session.ts";
import { firstFitPhotos, type FirstFitPair } from "./card.ts";
import { houseCard, type Shown } from "./CardPreview.tsx";
import { rewardOf } from "./reward.ts";
import { forOtherApps, inviteFile } from "./share.ts";

type Step = "choice" | "consent" | "composing" | "share";
export type Which = "mine" | "house";

/**
 * A card composed in this sheet: kept as it was made, to share as a file, and shown through a link to it. The link
 * is for the image alone: the app's policy lets no request fetch it (packages/web-kit/headers.ts).
 */
interface Made {
  readonly card: Blob;
  readonly url: string;
}

export const HOUSE: Shown = { kind: "house" };

/** The card the friend will see: one just made, the client's stored one, or the house example. */
export function sentCard(state: Refer, made: Made | null): Shown {
  if (made !== null) return { kind: "made", url: made.url };
  if (state.card.state === "personal") return { kind: "made", url: cardUrl(state.code, state.card.version) };
  return HOUSE;
}

/** The house example, read from the app's own files. */
async function houseExample(): Promise<Blob | null> {
  const response = await fetch(houseCard).catch(() => null);
  return response?.ok === true ? response.blob() : null;
}

/** The card the friend is sent, to share as a file; null where it could not be read, and the words go alone. */
async function cardToSend(which: Which, state: Refer, made: Blob | null): Promise<Blob | null> {
  if (which === "house") return houseExample();
  if (made !== null) return made;
  if (state.card.state !== "personal") return null;
  const stored = await storedCard(state.code, state.card.version);
  return stored.ok ? stored.body : null;
}

/** The client's first fit's photographs, once the photos answer; known missing, so their own card is not offered. */
function useFirstFitPair() {
  const [pair, setPair] = useState<FirstFitPair | null>(null);
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    let current = true;
    void api.photos().then((answer) => {
      if (!current || !answer.ok) return;
      const found = firstFitPhotos(answer.body);
      setPair(found);
      setMissing(found === null);
    });
    return () => {
      current = false;
    };
  }, []);
  return { pair, missing };
}

/** Sending the invite: a way that failed, not one backed out of, says so. Nothing is sent while `file` is on its way. */
function useSending(link: string, file: File | null | undefined, message: string) {
  const [shareFailed, setShareFailed] = useState<keyof typeof ways | null>(null);

  async function sharing(way: keyof typeof ways) {
    if (file === undefined) return;
    setShareFailed(null);
    await ways[way]().then(
      () => {
        usage({ name: "invite_shared" });
      },
      (error: unknown) => {
        // Backed out of, or pressed again under the phone's own sheet, which is still to be answered.
        if (error instanceof DOMException && ["AbortError", "InvalidStateError"].includes(error.name)) return;
        setShareFailed(way);
      },
    );
  }
  const copyLink = async () => {
    await navigator.clipboard.writeText(link);
    say({ words: refer.preview.copied });
  };
  const otherApps = async () => {
    const shared = forOtherApps(navigator, file ?? null, message);
    if (shared === null) await copyLink();
    else await navigator.share(shared);
  };
  const ways = { copyLink, otherApps };
  return { shareFailed, setShareFailed, sharing };
}

/** The invite as it stands, read again once the sheet has changed it: the preview names and shows what the invite will. */
function useInvite(opened: Refer) {
  const [state, setState] = useState(opened);
  const changed = useRef(false);
  /** The sheet changed the invite, or may have: read again here, and by Refer as the sheet closes; null, not read. */
  async function changedInvite() {
    changed.current = true;
    const fresh = await api.refer();
    if (!fresh.ok) return null;
    setState(fresh.body);
    return fresh.body;
  }
  const keepInvite = (now: Refer) => {
    changed.current = true;
    setState(now);
  };
  /** Whether no card of theirs stands; null where that could not be read. */
  const isDown = async () => {
    const now = await changedInvite();
    return now === null ? null : now.card.state !== "personal";
  };
  const isAgreed = async () => (await changedInvite())?.card.consented ?? null;
  return { state, changed, changedInvite, keepInvite, isDown, isAgreed };
}

/** Whether the invite still sends this card of theirs: it stands, and is the one the sheet has. */
const isStill = (now: Refer["card"], was: Refer["card"]) =>
  now.state === "personal" && was.state === "personal" && now.version === was.version;

/** Does `look` once the app is come back to: at once while `isOn`, else as soon as it is, once for all the returns before. */
function useOnReturn(isOn: boolean, look: () => void) {
  const [returns, setReturns] = useState(0);
  const looked = useRef(0);
  useEffect(() => {
    const back = () => {
      if (document.visibilityState === "visible") setReturns((before) => before + 1);
    };
    document.addEventListener("visibilitychange", back);
    return () => {
      document.removeEventListener("visibilitychange", back);
    };
  }, []);
  useEffect(() => {
    if (!isOn || looked.current === returns) return;
    looked.current = returns;
    look();
  });
}

/** The invite once a card was asked for, as it is stored; null where the card was not said to be made, nor the invite read. */
async function madeOrNot(was: Refer, answer: Awaited<ReturnType<typeof makeCard>>, read: () => Promise<Refer | null>) {
  const now = await read();
  if (now !== null) return now;
  if (answer.ok) return { ...was, card: { state: "personal" as const, version: answer.body.version, consented: true } };
  return null;
}

/** Why a consent, or a card taken down, is not done; null once it is. Not known is never said to be undone. */
function whyNot(came: Became): string | null {
  if (came === "done") return null;
  return came === "unknown" ? booking.notChecked : refer.notChanged;
}

/** A card made in the sheet, which lives in the page until another takes its place or the sheet closes. */
function useMade() {
  const [made, setMade] = useState<Made | null>(null);
  useEffect(
    () => () => {
      if (made !== null) URL.revokeObjectURL(made.url);
    },
    [made],
  );
  return [made, setMade] as const;
}

export function useShareFlow(opened: Refer) {
  const { state, changed, changedInvite, keepInvite, isDown, isAgreed } = useInvite(opened);
  const [step, setStep] = useState<Step>("choice");
  const [which, setWhich] = useState<Which>(state.card.state === "personal" ? "mine" : "house");
  const { pair, missing } = useFirstFitPair();
  const [made, setMade] = useMade();
  // The card the share step sends, made ready before it shows: null, the words go alone; undefined, on its way.
  const [file, setFile] = useState<File | null>();
  const [problem, setProblem] = useState<string | null>(null);
  // One card per intent: a second Allow would record the consent again and build the whole card again.
  const [busy, once] = useOneAtATime();

  const message = refer.preview.message(state.link, rewardOf(useSession().me));
  const sending = useSending(state.link, file, message);

  /** The share step, once the card it sends is a file. */
  async function toShare(chosen: Which, line: string | null, now = state, own = made?.card ?? null) {
    const sent = await cardToSend(chosen, now, own).catch(() => null);
    setFile(sent === null ? null : inviteFile(sent));
    setWhich(chosen);
    setProblem(line);
    setStep("share");
  }

  const stands = async (did: Promise<Became>) => {
    const why = whyNot(await did);
    if (why !== null) setProblem(why);
    return why === null;
  };

  /** Their own card: the consent recorded if it is still to give, then the card made, then read back to send. */
  const makeTheirOwn = (consentToo: boolean) =>
    once(async () => {
      setProblem(null);
      if (consentToo) {
        setStep("composing");
        const agrees = () => api.switchConsent("photos_referral_cards", true, "app_share_sheet");
        if (!(await stands(became(agrees, isAgreed)))) {
          setStep("consent");
          return;
        }
      }
      const now = await madeOrNot(state, await makeCard(), changedInvite);
      if (now === null) {
        setProblem(booking.notChecked);
        setStep(consentToo ? "consent" : "choice");
        return;
      }
      const isTheirs = now.card.state === "personal";
      keepInvite(now);
      const own = isTheirs ? await cardToSend("mine", now, null) : null;
      setMade(own && { card: own, url: URL.createObjectURL(own) });
      await toShare(isTheirs ? "mine" : "house", isTheirs ? null : refer.cardFailed, now, own);
    });

  /** The example: any card of theirs, or that may have been made here, comes down first; until it has, nothing is shared. */
  const takeTheExample = () =>
    once(async () => {
      setProblem(null);
      if (state.card.state === "personal" || changed.current) {
        if (!(await stands(became(api.revokeCard, isDown, true)))) return;
        await changedInvite();
      }
      await toShare("house", null);
    });

  /** Their own card, read again before it is sent. Not read, or as it was, it stays; else what now stands, once ready. */
  async function theirsNow(reached: boolean) {
    const fresh = await api.refer();
    if (!fresh.ok || isStill(fresh.body.card, state.card)) {
      if (reached) await toShare("mine", null);
      return;
    }
    keepInvite(fresh.body);
    setMade(null);
    setFile(undefined);
    sending.setShareFailed(null);
    await toShare(fresh.body.card.state === "personal" ? "mine" : "house", null, fresh.body, null);
  }
  useOnReturn(step === "share" && which === "mine" && !busy, () => void once(() => theirsNow(false)));

  function continueToShare() {
    if (which === "house") void takeTheExample();
    else if (state.card.state === "personal") void once(() => theirsNow(true));
    else void makeTheirOwn(false);
  }

  return {
    state,
    step,
    which,
    pair,
    made,
    file,
    problem,
    busy,
    message,
    /** Whether the client has agreed to their photographs on cards: a card of theirs stands, or the consent does. */
    agreed: state.card.state === "personal" || state.card.consented,
    /** Their own card is offered where there is one, or the photographs to make one. */
    offerTheirOwn: state.card.state === "personal" || made !== null || !missing,
    /** The card the share step shows the friend. */
    card: which === "house" ? HOUSE : sentCard(state, made),
    /** Whether the sheet changed the invite, so the Refer page reads it again. */
    changed: () => changed.current,
    choose: setWhich,
    askConsent: () => {
      setProblem(null);
      setStep("consent");
    },
    makeTheirOwn,
    takeTheExample,
    continueToShare,
    ...sending,
  };
}

export type ShareFlow = ReturnType<typeof useShareFlow>;
