// Privacy and messages: the photographs, then WhatsApp, each purpose with a switch, its date once given, and what it
// covers or what being off means. Turning referral cards on first shows the lines its notice carries
//, so the consent recorded is one the client has read. A switch
// moves only once the API has recorded it; one that did not go through says so
// and stays as it was, since a switch that looks off while the consent stands
// would tell the client something untrue about their data. Where switching a
// purpose off leaves something as it was, a line says so.

import { InlineMessage } from "@maneman/ui/InlineMessage";
import { Switch } from "@maneman/ui/Switch";
import { ConsentLine } from "@maneman/ui/ConsentLine";
import { CLIENT_WORDS } from "@maneman/web-kit/client-words";
import { SectionHead } from "@maneman/ui/SectionHead";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { longDate } from "@maneman/web-kit/dates";
import { useState, type ReactNode } from "react";
import { api, type ConsentPurpose, type Profile } from "../api.ts";
import { booking, profile } from "../content.ts";
import { PhotoConsent } from "../frame/PhotoConsent.tsx";
import { became } from "../lib/became.ts";
import { noticeUrl } from "../lib/notices.ts";
import { usage } from "../lib/usage.ts";
import { say } from "@maneman/ui/say";
import { typeLook } from "@maneman/ui/type";
import { SAID } from "@maneman/ui/words";
import shared from "./profile.module.css";
import styles from "./consent-list.module.css";

export type Consent = Profile["consents"][number];

/** What switching each of these off means, said while it is off. */
const WHEN_OFF: Partial<Record<ConsentPurpose, string>> = {
  whatsapp_visits: profile.visitsOff,
};

/** Their photographs on the cards they send. */
const CARDS: ConsentPurpose = "photos_referral_cards";

/** Every visit is photographed for the client's record: a line in the list, never a switch. */
const NO_SWITCH: readonly ConsentPurpose[] = ["photos_own_record"];

/** A line on photographs, with its link to the notice's section on them. */
function PhotosLine({ says, className }: { says: string; className: string | undefined }) {
  return (
    <p className={className}>
      <ConsentLine line={{ says, link: null }} href={noticeUrl("photos")} more={CLIENT_WORDS.noticeMore} />
    </p>
  );
}

/** A purpose's group: the photographs, or WhatsApp. */
const groupOf = (purpose: ConsentPurpose): "photos" | "whatsapp" =>
  purpose.startsWith("photos") ? "photos" : "whatsapp";

/** Beneath a purpose's name: what it covers, the day it was given, or what being off means. */
function noteOf(consent: Consent): string | null {
  const covers = profile.purposeNotes[consent.purpose] ?? null;
  if (consent.granted && consent.since !== null) {
    const given = profile.given(longDate(consent.since));
    return covers === null ? given : `${covers} · ${given}`;
  }
  return covers ?? (consent.granted ? null : (profile.purposeOff[consent.purpose] ?? null));
}

/** What a switch that is off stops, where that needs saying. */
function WhenOff({ consent }: { readonly consent: Consent }) {
  const words = WHEN_OFF[consent.purpose];
  if (words === undefined) return null;
  return (
    // Always in the page, so a screen reader hears the line come and go with the switch.
    <div role="status">{!consent.granted && <p className={typeLook("body", shared.consequence)}>{words}</p>}</div>
  );
}

interface ConsentListProps {
  readonly consents: readonly Consent[];
  readonly onSwitched: (consent: Consent) => void;
  /** A group of its own beneath the consents' groups: measuring how the app is used (./UsageLine.tsx). */
  readonly after?: ReactNode;
}

/** The switches' presses: which one is asked about, on its way or was not kept, and why. */
function useSwitches(onSwitched: (consent: Consent) => void) {
  const [confirming, setConfirming] = useState<ConsentPurpose | null>(null);
  const [failed, setFailed] = useState<{ readonly purpose: ConsentPurpose; readonly why: string } | null>(null);
  // One switch at a time: each is a row in an append-only ledger, and two taps would be two agreements.
  const [busy, once] = useOneAtATime();
  const [sent, setSent] = useState<ConsentPurpose | null>(null);

  /** A consent as it is stored now, drawn as it is read; null where it could not be. */
  const storedOf = async (purpose: ConsentPurpose): Promise<Consent | null> => {
    const read = await api.profile();
    const stored = read.ok ? read.body.consents.find((each) => each.purpose === purpose) : undefined;
    if (stored !== undefined) onSwitched(stored);
    return stored ?? null;
  };

  const switchTo = (purpose: ConsentPurpose, granted: boolean) =>
    once(async () => {
      setSent(purpose);
      const send = async () => {
        const answer = await api.switchConsent(purpose, granted, "app_profile");
        if (answer.ok) onSwitched({ purpose, granted: answer.body.granted, since: answer.body.since });
        return answer;
      };
      const stands = async () => {
        const stored = await storedOf(purpose);
        return stored === null ? null : stored.granted === granted;
      };
      // Cards switched off take the card down with them, which no answer leaves to be asked again.
      const came = await became(send, stands, purpose === CARDS && !granted);
      if (came !== "done") {
        setFailed({ purpose, why: came === "unknown" ? booking.notChecked : profile.switchFailed });
        return;
      }
      // Counted for a press alone, never for a choice only read again.
      usage({ name: "privacy_choice_changed", purpose, on: granted });
      setFailed((now) => (now?.purpose === purpose ? null : now));
      setConfirming((now) => (now === purpose ? null : now));
      say({ words: SAID.saved });
    });
  /** Read once more, in its turn, so it never lands over a yes given since. */
  const readAgain = (purpose: ConsentPurpose) =>
    once(async () => {
      setSent(purpose);
      await storedOf(purpose);
    });
  return { confirming, failed, busy, sent, setConfirming, setFailed, readAgain, switchTo };
}

/** The consents as the profile holds them, which a switch the API recorded changes there. */
export function ConsentList({ consents, onSwitched, after }: ConsentListProps) {
  const copy = profile;
  const { confirming, failed, busy, sent, setConfirming, setFailed, readAgain, switchTo } = useSwitches(onSwitched);

  const row = (consent: Consent) => {
    const note = noteOf(consent);
    return (
      <li key={consent.purpose} className={shared.consent}>
        <div className={shared.consentRow}>
          <div>
            <p className={typeLook("body")} id={`consent-${consent.purpose}`}>
              {copy.purposes[consent.purpose]}
            </p>
            {note !== null && <p className={typeLook("secondary", shared.consentWhen)}>{note}</p>}
          </div>
          <Switch
            checked={consent.granted}
            busy={busy && sent === consent.purpose}
            labelledBy={`consent-${consent.purpose}`}
            onToggle={() => {
              setFailed(null);
              if (!consent.granted && consent.purpose === CARDS) setConfirming(consent.purpose);
              else void switchTo(consent.purpose, !consent.granted);
            }}
          />
        </div>
        <WhenOff consent={consent} />
        {failed?.purpose === consent.purpose && confirming !== consent.purpose && (
          <InlineMessage tone="error" className={shared.error}>
            {failed.why}
          </InlineMessage>
        )}
        {confirming === consent.purpose && (
          <PhotoConsent
            title={copy.purposes[consent.purpose]}
            no={copy.referralCards.cancel}
            yes={copy.referralCards.confirm}
            busy={busy}
            refused={failed?.purpose === consent.purpose ? failed.why : null}
            onYes={() => void switchTo(consent.purpose, true)}
            onNo={() => {
              setConfirming(null);
              // Left not knowing whether the yes was kept: asked once more.
              if (failed?.why === booking.notChecked) void readAgain(consent.purpose);
              setFailed(null);
            }}
          />
        )}
      </li>
    );
  };

  const switches = consents.filter((consent) => !NO_SWITCH.includes(consent.purpose));
  const group = (which: "photos" | "whatsapp") => switches.filter((consent) => groupOf(consent.purpose) === which);
  return (
    <div className={styles.groups} aria-busy={busy}>
      <section aria-labelledby="photos">
        <SectionHead size="group" stands="plain" id="photos" title={copy.groups.photos} className={styles.group} />
        <PhotosLine says={copy.visitPhotos} className={typeLook("secondary", styles.intro)} />
        <ul className={shared.consents}>{group("photos").map(row)}</ul>
      </section>
      <section aria-labelledby="whatsapp">
        <SectionHead size="group" stands="plain" id="whatsapp" title={copy.groups.whatsapp} className={styles.group} />
        <ul className={shared.consents}>{group("whatsapp").map(row)}</ul>
      </section>
      <p className={typeLook("caption", styles.footnote)}>{copy.switchingOff}</p>
      {after}
    </div>
  );
}
