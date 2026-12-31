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
async function cardToSend(which: Which, state: Refer, made: Made | null): Promise<Blob | null> {
  if (which === "house") return houseExample();
  if (made !== null) return made.card;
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

/** Sending the invite: a way that failed, not one the client backed out of, says the link could not be created. */
function useSending(link: string, file: File | null, message: string) {
  const [shareFailed, setShareFailed] = useState<(() => Promise<void>) | null>(null);

  async function sharing(attempt: () => Promise<void>) {
    setShareFailed(null);
    await attempt().then(
      () => {
        usage({ name: "invite_shared" });
      },
      (error: unknown) => {
        // Backed out of, or pressed again under the phone's own sheet, which is still to be answered.
        if (error instanceof DOMException && ["AbortError", "InvalidStateError"].includes(error.name)) return;
        setShareFailed(() => attempt);
      },
    );
  }
  const copyLink = async () => {
    await navigator.clipboard.writeText(link);
    say({ words: refer.preview.copied });
  };
  const otherApps = async () => {
    const shared = forOtherApps(navigator, file, message);
    if (shared === null) await copyLink();
    else await navigator.share(shared);
  };
  return { shareFailed, sharing, copyLink, otherApps };
}

/**
 * The invite as it stands, read again once the sheet has changed it: the preview must name the client, and show the
 * card, exactly as the invite now will.
 */
function useInvite(opened: Refer) {
  const [state, setState] = useState(opened);
  const changed = useRef(false);
  /**
   * The sheet changed the invite, or may have: it is read again, and the Refer page will be when the sheet closes. As it
   * stands now, or null where it could not be read.
   */
  async function changedInvite() {
    changed.current = true;
    const fresh = await api.refer();
    if (!fresh.ok) return null;
    setState(fresh.body);
    return fresh.body.card;
  }
  const keepInvite = (now: Refer) => {
    changed.current = true;
    setState(now);
  };
  /** Whether no card of theirs stands; null where that could not be read. */
  const isDown = async () => {
    const card = await changedInvite();
    return card === null ? null : card.state !== "personal";
  };
  return { state, changed, changedInvite, keepInvite, isDown };
}

/** Whether the invite still sends this card of theirs: it stands, agreed to, and is the one the sheet has. */
const isStill = (now: Refer["card"], was: Refer["card"]) =>
  now.state === "personal" && now.consented && was.state === "personal" && now.version === was.version;

/** Does `look` as the app comes back into view, while `isOn`. */
function useOnReturn(isOn: boolean, look: () => void) {
  const latest = useRef(look);
  useEffect(() => {
    latest.current = look;
  });
  useEffect(() => {
    if (!isOn) return undefined;
    const back = () => {
      if (document.visibilityState === "visible") latest.current();
    };
    document.addEventListener("visibilitychange", back);
    return () => {
      document.removeEventListener("visibilitychange", back);
    };
  }, [isOn]);
}

/** Their own card made by the API, then read back to send: null where either failed, and whether it was made all the same. */
async function composed(code: string): Promise<{ readonly isMade: boolean; readonly justMade: Made | null }> {
  const made = await makeCard();
  const stored = made.ok ? await storedCard(code, made.body.version) : null;
  const card = stored?.ok === true ? stored.body : null;
  return { isMade: made.ok, justMade: card === null ? null : { card, url: URL.createObjectURL(card) } };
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
  const { state, changed, changedInvite, keepInvite, isDown } = useInvite(opened);
  const [step, setStep] = useState<Step>("choice");
  const [which, setWhich] = useState<Which>(state.card.state === "personal" ? "mine" : "house");
  const { pair, missing } = useFirstFitPair();
  const [made, setMade] = useMade();
  // The card the share step sends, made ready before it shows.
  const [file, setFile] = useState<File | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  // One card per intent: a second Allow would record the consent again and build the whole card again.
  const [busy, once] = useOneAtATime();

  const message = refer.preview.message(state.link, rewardOf(useSession().me));

  /** The share step, once the card it sends is a file. */
  async function toShare(card: "house" | "theirs", line: string | null, justMade: Made | null = made, now = state) {
    const chosen = card === "house" ? "house" : "mine";
    const sent = await cardToSend(chosen, now, justMade);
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
      // Agreed to before, the card is made with nothing asked again.
      if (consentToo) setStep("composing");
      setProblem(null);
      if (consentToo) {
        const agrees = () => api.switchConsent("photos_referral_cards", true, "app_share_sheet");
        const agreed = async () => (await changedInvite())?.consented ?? null;
        if (!(await stands(became(agrees, agreed)))) {
          setStep("consent");
          return;
        }
        changed.current = true;
      }
      const { isMade, justMade } = await composed(state.code);
      if (justMade === null) {
        if (consentToo || isMade) await changedInvite();
        await toShare("house", refer.cardFailed);
        return;
      }
      setMade(justMade);
      await changedInvite();
      await toShare("theirs", null, justMade);
    });

  /** The example: any card of theirs comes down first, and until it has, nothing is shared. */
  const takeTheExample = () =>
    once(async () => {
      setProblem(null);
      if (state.card.state === "personal") {
        if (!(await stands(became(api.revokeCard, isDown, true)))) return;
        await changedInvite();
      }
      await toShare("house", null);
    });

  /**
   * Their own card, read again before it is sent: one taken down, or no longer agreed to, gives way to the example, and
   * one made again since to the newer. Not read, or as it was, it is drawn as the sheet has it, `reached` or already up.
   */
  async function theirsNow(reached: boolean) {
    const fresh = await api.refer();
    if (!fresh.ok || isStill(fresh.body.card, state.card)) {
      if (reached) await toShare("theirs", null);
      return;
    }
    const { card } = fresh.body;
    keepInvite(fresh.body);
    setMade(null);
    await toShare(card.state === "personal" && card.consented ? "theirs" : "house", null, null, fresh.body);
  }
  useOnReturn(step === "share" && which === "mine", () => void once(() => theirsNow(false)));

  function continueToShare() {
    if (which === "house") void takeTheExample();
    else if (state.card.state === "personal") void once(() => theirsNow(true));
    else void makeTheirOwn(false);
  }

  const sending = useSending(state.link, file, message);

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
