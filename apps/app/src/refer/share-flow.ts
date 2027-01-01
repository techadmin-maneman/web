// What the share sheet (./ShareSheet.tsx) does, apart from how it draws it (docs/decisions/0048-referrals.md).
//
// An invite sends what the screen shows: the picture, the file sent and the words are all made from what stands
// (./stands.ts). Nothing can be sent but from the preview, which only an act reaches: `theirs`, or `example`, each on a
// read made after its last write. An act that stops says why where it was asked for, and the same button does all of it
// again. A share starts on the tap itself, so there is no asking once a way is pressed.

import { say } from "@maneman/ui/say";
import { isRefused } from "@maneman/ui/useLoad";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { useEffect, useRef, useState } from "react";
import { api, makeCard, pressedBy } from "../api.ts";
import { booking, refer } from "../content.ts";
import { usage } from "../lib/usage.ts";
import { useSession } from "../session.ts";
import { firstFitPhotos, type FirstFitPair } from "./card.ts";
import { houseCard, type Shown } from "./CardPreview.tsx";
import { rewardOf } from "./reward.ts";
import { forOtherApps, inviteFile } from "./share.ts";
import { readStands, useStands, type Stands } from "./stands.ts";

type Step = "choice" | "consent" | "share";
export type Which = "mine" | "house";

export const HOUSE: Shown = { kind: "house" };

/** How an act ends: on the preview of what stands `now`; or where it was asked for, or at the permission, with a line. */
interface End {
  readonly now?: Stands;
  readonly step?: Step;
  readonly said: string | null;
}

const NOT_KNOWN: End = { said: booking.notChecked };
/** The page is no longer theirs who pressed: `act` draws and says nothing of it. */
const LEFT = NOT_KNOWN;
/** A write that was not taken: refused, or nobody can say. */
const notTaken = (status: number): End => (isRefused(status) ? { said: refer.notChanged } : NOT_KNOWN);

// Each act writes more than once, so it asks after every wait whether the page is still theirs who pressed: the next
// person's card is never taken down, nor their photographs put on their link, by a press that was not theirs.

/** The example, whatever stood before: the take-down also ends a card still being made. */
async function example(isTheirs: () => boolean, said: string | null): Promise<End> {
  if (!isTheirs()) return LEFT;
  const down = await api.revokeCard();
  if (!isTheirs()) return LEFT;
  if (!down.ok) return notTaken(down.status);
  const now = await readStands(null);
  return now?.own !== null ? NOT_KNOWN : { now, step: "share", said };
}

/** Their own card: the yes where it was just pressed, then the card that stands, or one made now. */
async function theirs(isTheirs: () => boolean, saysYes: boolean, making: (isMaking: boolean) => void): Promise<End> {
  if (saysYes) {
    const yes = await api.switchConsent("photos_referral_cards", true, "app_share_sheet");
    if (!isTheirs()) return LEFT;
    if (!yes.ok) return notTaken(yes.status);
  }
  const found = await readStands(null);
  if (!isTheirs()) return LEFT;
  if (found === null) return NOT_KNOWN;
  if (found.own !== null) return { now: found, step: "share", said: null };
  if (!found.invite.card.consented) return { step: "consent", said: saysYes ? refer.notChanged : null };
  making(true);
  const made = await makeCard();
  making(false);
  if (!made.ok) return made.status === 0 ? NOT_KNOWN : example(isTheirs, refer.cardFailed);
  if (!isTheirs()) return LEFT;
  const now = await readStands(null);
  if (now === null) return NOT_KNOWN;
  return now.own === null ? example(isTheirs, refer.cardFailed) : { now, step: "share", said: null };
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

/** The example as a file, from the app's own; null until it is read, or where it is not, and the words go alone. */
function useExample(): File | null {
  const [file, setFile] = useState<File | null>(null);
  useEffect(() => {
    void fetch(houseCard)
      .then(async (answer) => {
        if (answer.ok) setFile(inviteFile(await answer.blob()));
      })
      .catch(() => undefined);
  }, []);
  return file;
}

/** Sending the invite: a way that failed, not one backed out of, says so. Nothing is sent but where it `can` be. */
function useSending(can: boolean, link: string, file: File | null, message: string) {
  const [failed, setFailed] = useState<keyof typeof ways | null>(null);
  const copyLink = async () => {
    await navigator.clipboard.writeText(link);
    say({ words: refer.preview.copied });
  };
  const otherApps = async () => {
    const shared = forOtherApps(navigator, file, message);
    if (shared === null) await copyLink();
    else await navigator.share(shared);
  };
  const ways = { copyLink, otherApps };

  async function send(way: keyof typeof ways) {
    if (!can) return;
    await ways[way]().then(
      () => {
        setFailed(null);
        usage({ name: "invite_shared" });
      },
      (error: unknown) => {
        // Backed out of, or pressed again under the phone's own sheet, which is still to be answered.
        const isLeft = error instanceof DOMException && ["AbortError", "InvalidStateError"].includes(error.name);
        setFailed(isLeft ? null : way);
      },
    );
  }
  return { failed, setFailed, send };
}

export function useShareFlow() {
  const [step, setStep] = useState<Step>("choice");
  const [picked, setPicked] = useState<Which | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const [isMaking, setIsMaking] = useState(false);
  const [busy, once] = useOneAtATime();
  const { pair, missing } = useFirstFitPair();
  const exampleFile = useExample();
  const asked = useRef(false);
  const { stands, isKnown, look, settle } = useStands(step === "share", busy, once, () => {
    setStep("choice");
    setSaid(null);
  });

  const own = stands?.own ?? null;
  const invite = stands?.invite ?? null;
  const canSend = step === "share" && isKnown && !busy;
  const file = own === null ? exampleFile : own.file;
  const message = refer.preview.message(invite?.link ?? "", rewardOf(useSession().me));
  const sending = useSending(canSend, invite?.link ?? "", file, message);

  const act = (doing: (isTheirs: () => boolean) => Promise<End>) =>
    once(async () => {
      const isTheirs = pressedBy();
      if (!isTheirs()) return;
      asked.current = true;
      setSaid(null);
      sending.setFailed(null);
      const end = await doing(isTheirs);
      if (!isTheirs()) return;
      setSaid(end.said);
      if (end.step !== undefined) setStep(end.step);
      if (end.now === undefined) return;
      setPicked(end.now.own === null ? "house" : "mine");
      settle(end.now);
    });
  const takeTheExample = () => act((isTheirs) => example(isTheirs, null));
  const makeTheirOwn = (saysYes: boolean) => act((isTheirs) => theirs(isTheirs, saysYes, setIsMaking));

  /** The picture ticked: theirs where it stands, until one is picked; none before the invite is read. */
  const standing: Which = own === null ? "house" : "mine";
  const which = stands === null ? null : (picked ?? standing);

  return {
    step,
    which,
    pair,
    said,
    busy,
    isMaking,
    invite,
    file,
    message,
    canSend,
    /** Whether the last read was answered. */
    isKnown,
    /** The invite could not be read as the sheet opened: there is nothing to pick from until it is. */
    isUnread: invite === null && !isKnown && !busy,
    /** The card the invite's link shows, drawn from the file that would be sent. */
    card: own === null ? HOUSE : ({ kind: "made", url: own.url } satisfies Shown),
    /** What is drawn now, by name: a press begun on another counts for nothing. */
    drawn: [step, own === null ? "house" : invite?.card.version, isKnown].join(),
    /** Their own card is offered where one stands, or the photographs to make one. */
    offerTheirOwn: own !== null || !missing,
    /** Whether the sheet asked the API for anything, so the page behind it reads the invite again. */
    asked: () => asked.current,
    choose: (card: Which) => {
      if (busy || invite === null) return;
      // "Without consent, the first option opens the consent instead of selecting."
      const isAgreed = own !== null || invite.card.consented;
      if (card === "house" || isAgreed) setPicked(card);
      else setStep("consent");
      setSaid(null);
    },
    look,
    makeTheirOwn,
    takeTheExample,
    continueToShare: () => (which === "house" ? takeTheExample() : makeTheirOwn(false)),
    shareFailed: sending.failed,
    send: sending.send,
  };
}

export type ShareFlow = ReturnType<typeof useShareFlow>;
