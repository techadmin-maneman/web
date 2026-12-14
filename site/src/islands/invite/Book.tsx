// The site's own /book (docs/decisions/0051-booking-from-the-site.md): an invite's page without the invite. It shows
// no card, asks where the hair loss is, and books with the invite this browser remembers, if any, whose confirmation
// then says what the landing's does (docs/decisions/0089-an-invite-is-not-lost.md). Its first step asks for the name
// and number, keeps them as a lead, proves the number with a WhatsApp code and then asks the pincode (AboutYou.tsx,
// docs/decisions/0363-the-number-proved-and-the-area-first.md); then the visit and the address, a step at a time, in
// the client app's frame on a phone, with a bar of the three steps (FlowFrame.tsx, ADR 0265). Outside production,
// ?state= opens each state directly (preview.ts).

import { hiddenOnPhoneLook } from "@maneman/ui/VisuallyHidden";
import { LegalLinks } from "../LegalLinks.tsx";
import { booking } from "../../content/site.ts";
import type { PincodeAnswer } from "../../lib/api.ts";
import { IslandBoundary } from "../IslandBoundary.tsx";
import { AboutYou } from "./AboutYou.tsx";
import { BookingFor } from "./fields.tsx";
import { BOOK_STEPS, bookStepAt, type Plan } from "./flow.ts";
import { FlowSteps, FlowTop } from "./FlowFrame.tsx";
import styles from "./Invite.module.css";
import { Arrival, confirmation, PincodeAndForm } from "./PageParts.tsx";
import { useLandingData } from "./useLandingData.ts";
import { usePageFlow } from "./usePageFlow.ts";

interface Props {
  turnstileSiteKey: string;
  /** Outside production only: ?state= opens a state directly. */
  allowStateSwitch: boolean;
}

/**
 * The page is headed with what it books: the plan chosen, or the waitlist where we do not come yet. The first step,
 * gone back to as well, is headed as it opens, its words being the free consultation's.
 */
function bookingTitle(first: boolean, answer: PincodeAnswer | null, plan: Plan): string {
  if (first) return booking.title;
  if (answer?.served === false) return booking.titleWaitlist;
  if (answer?.served === true && plan === "one_visit") return booking.titleOneVisit;
  if (answer?.served === true && plan === "own_patch") return booking.titleOwnPatch;
  return booking.title;
}

/** The way back a step: the browser's Back, to the step before. None on the first. */
function backOf(first: boolean): (() => void) | null {
  if (first) return null;
  return () => {
    history.back();
  };
}

function BookPage(props: Props) {
  const { reward } = useLandingData(false);
  const page = usePageFlow(false, props.allowStateSwitch);

  const done = confirmation(page, null, reward, {
    top: <FlowTop onBack={null} />,
    steps: <FlowSteps at={BOOK_STEPS} onBack={null} />,
    how: "laptop",
  });
  if (done !== null) return done;
  const { step, kept, plan } = page.state;
  const { answer } = page.pincode;
  const first = step === "start" || kept === null;
  const back = backOf(first);
  const form = { name: null, invited: false, credits: false, reward, turnstileSiteKey: props.turnstileSiteKey };
  // A phone heads the first step and the list with the page's title; the steps between say only what they ask, and
  // keep the title for a screen reader, which hears where it is from it.
  const titled = first || answer?.served === false;
  const ownPatch = !titled && plan === "own_patch";
  return (
    <Arrival
      top={<FlowTop onBack={back} {...(ownPatch ? { title: booking.shortOwnPatch } : {})} />}
      how="laptop"
      of={ownPatch ? "service" : undefined}
    >
      <FlowSteps at={bookStepAt(first, answer, step)} onBack={back} />
      <h1
        ref={page.heading}
        tabIndex={-1}
        class={titled ? styles.title : `${styles.title ?? ""} ${hiddenOnPhoneLook ?? ""}`}
      >
        {bookingTitle(first, answer, plan)}
      </h1>
      {/* The first step's intro, however it is reached; past it the page goes straight to the step. */}
      <div class={first ? styles.offer : `${styles.offer ?? ""} ${styles.offerPast ?? ""}`}>
        <p class={styles.introShort}>{booking.introShort}</p>
        {booking.intro.map((paragraph) => (
          <p key={paragraph} class={styles.introLong}>
            {paragraph}
          </p>
        ))}
      </div>
      {first ? (
        <AboutYou
          turnstileSiteKey={props.turnstileSiteKey}
          kept={kept}
          keptFor={page.state.keptFor}
          pincode={page.pincode}
          onKept={page.keepPerson}
        />
      ) : (
        <>
          <div
            class={
              answer?.served === true ? `${styles.bookingFor ?? ""} ${styles.bookingForPast ?? ""}` : styles.bookingFor
            }
          >
            <BookingFor person={kept} onChange={page.changePerson} />
          </div>
          <PincodeAndForm page={page} form={form} stage={step === "address" ? "address" : "visit"} />
          {/* The terms and the privacy notice, which the first step's agreement and the list's form link themselves. */}
          {answer?.served !== false && <LegalLinks alone={styles.flowLegal} />}
        </>
      )}
    </Arrival>
  );
}

/** The island as the page mounts it: a throw while it draws is reported, and the way to us shown in its place. */
export default function Book(props: Props) {
  return (
    <IslandBoundary top={<FlowTop onBack={null} />}>
      <BookPage {...props} />
    </IslandBoundary>
  );
}
