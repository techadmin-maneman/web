// The referral landing at /r/:code (docs/decisions/0027-referral-landing.md): a friend arrives with someone's invite,
// and the pincode decides what the page is, a consultation form where we come and a waitlist where we do not, each
// asking for everything at once, as the design draws it.
//
// The invite arrives in the page itself: the mm-site Worker writes it onto #invite, which the island reads as it wakes,
// and writes in who it is from, its card and what it earns, so the first paint is already the invite's; the preview
// WhatsApp fetches is the referrer's own card (site/src/worker.ts). Where
// it is missing, in local dev, a page served straight from the assets, or mm-api not answering the Worker, the island
// fetches it, and any code books. What a referral earns, as ops set it
// (docs/decisions/0107-referral-rewards-in-the-console.md), arrives the same way, onto <body>, and is fetched where it
// did not; every sentence that gives a count is built from it (useLandingData.ts).
//
// A valid invite is remembered in this browser for 30 days, so /book carries it if the friend leaves and books there
// later (site/src/lib/remembered-invite.ts). Outside production, ?state= opens each state directly (preview.ts).

import { CARD_HEIGHT, CARD_WIDTH } from "@rules/config/referral-cards.ts";
import { inviteReward, referral } from "../../content/referral.ts";
import { HOUSE_CARD_PAGE } from "../../lib/invite.ts";
import { arrivalWords, type ArrivalWords } from "../../lib/invite-words.ts";
import { IslandBoundary } from "../IslandBoundary.tsx";
import { typeLook } from "@maneman/ui/type";
import styles from "./Invite.module.css";
import { codeInPath } from "./page.ts";
import { FlowTop } from "./FlowFrame.tsx";
import { LegalLinks } from "../LegalLinks.tsx";
import { Arrival, confirmation, PincodeAndForm } from "./PageParts.tsx";
import { useLandingData } from "./useLandingData.ts";
import { usePageFlow } from "./usePageFlow.ts";
import { useEffect, useRef } from "preact/hooks";

interface Props {
  turnstileSiteKey: string;
  /** Outside production only: ?state= opens a state directly. */
  allowStateSwitch: boolean;
}

/** The house card in place of the referrer's, which would not load. */
function houseCardFor(image: HTMLImageElement): void {
  image.src = HOUSE_CARD_PAGE;
  image.alt = referral.arrival.card.house;
}

/**
 * The invite's card; the house card where the referrer's will not load. The Worker writes the referrer's in before the
 * island wakes, so one that failed by then is replaced as it does.
 */
function InviteCard(props: { card: ArrivalWords["card"] }) {
  const image = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const drawn = image.current;
    if (drawn !== null && drawn.complete && drawn.naturalWidth === 0) houseCardFor(drawn);
  }, []);
  return (
    <img
      ref={image}
      class={styles.inviteCard}
      data-invite-card=""
      src={props.card.src}
      width={CARD_WIDTH}
      height={CARD_HEIGHT}
      // The page's largest first paint on a wide screen.
      fetchpriority="high"
      alt={props.card.alt}
      onError={(event) => {
        houseCardFor(event.currentTarget);
      }}
    />
  );
}

function LandingPage(props: Props) {
  const landing = useLandingData(true);
  const { invite } = landing;
  const reward = inviteReward(invite, landing.reward);
  const page = usePageFlow(true, props.allowStateSwitch);
  const name = invite?.referrer_first_name ?? null;
  // Only a valid invite carries its visits; the API books any other without them.
  const credits = invite?.state === "valid";
  const unknown = invite?.state === "unknown";
  // The Worker wrote these into the page already (site/src/lib/invite-words.ts).
  const words = arrivalWords(invite, landing.reward, codeInPath());

  const done = confirmation(page, name, reward, { top: <FlowTop onBack={null} />, how: "both" });
  if (done !== null) return done;
  const form = { name, invited: true, credits, reward, turnstileSiteKey: props.turnstileSiteKey };
  return (
    <Arrival top={<FlowTop onBack={null} />} aside={<InviteCard card={words.card} />}>
      {words.from !== null && (
        <div class={typeLook("secondary", styles.from)} data-invite-from="">
          {words.from}
        </div>
      )}
      <h1 ref={page.heading} tabIndex={-1} class={`${styles.title ?? ""} ${styles.arrivalTitle ?? ""}`}>
        {words.heading}
      </h1>
      <div class={styles.offer} data-invite-offer="">
        {words.offer !== null && <p>{words.offer}</p>}
        {words.discount !== null && <p>{words.discount}</p>}
        {unknown && (
          <p>
            <span class={styles.unknownTitle}>{referral.arrival.unknown.notice}</span>
            <span class={typeLook("body", styles.unknownBody)}>{referral.arrival.unknown.body(reward)}</span>
          </p>
        )}
      </div>
      <PincodeAndForm page={page} form={form} stage="all" />
      {/* The terms and the privacy notice, linked from the first screen as from every page; the form brings its own. */}
      {page.pincode.answer === null && <LegalLinks alone={styles.arrivalLegal} />}
    </Arrival>
  );
}

/** The island as the page mounts it: a throw while it draws is reported, and the way to us shown in its place. */
export default function Landing(props: Props) {
  return (
    <IslandBoundary top={<FlowTop onBack={null} />}>
      <LandingPage {...props} />
    </IslandBoundary>
  );
}
