// The share sheet's three steps, drawn from its flow (./share-flow.ts): which card, the lines its own
// photographs need agreeing to, and the invite's preview with the ways to send it.

import { BRAND_MARKS, GLYPHS } from "@maneman/brand/icons";
import { Button, ButtonLink } from "@maneman/ui/Button";
import { ChoiceCard } from "@maneman/ui/ChoiceCard";
import { classes } from "@maneman/ui/classes";
import { MessagePreview } from "@maneman/ui/MessagePreview";
import { Notice } from "@maneman/ui/Notice";
import { Refusal } from "@maneman/ui/Refusal";
import { strong, typeLook } from "@maneman/ui/type";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { whatsappShare } from "@maneman/web-kit/whatsapp";
import { booking, refer } from "../content.ts";
import { PhotoConsent } from "../frame/PhotoConsent.tsx";
import { usage } from "../lib/usage.ts";
import { useSession } from "../session.ts";
import { CardPreview, type Shown } from "./CardPreview.tsx";
import { rewardOf } from "./reward.ts";
import { HOUSE, type ShareFlow, type Which } from "./share-flow.ts";
import { withCard } from "./share.ts";
import styles from "./refer.module.css";

interface StepProps {
  readonly flow: ShareFlow;
}

/** The card choice: one of the two cards, drawn over its name. */
function Choice({ flow, which, shown }: StepProps & { readonly which: Which; readonly shown: Shown }) {
  return (
    <ChoiceCard
      name="refer-card"
      look="picture"
      picture={<CardPreview shown={shown} />}
      checked={flow.which === which}
      onChange={() => {
        flow.choose(which);
      }}
    >
      <span>{refer.card[which]}</span>
    </ChoiceCard>
  );
}

/** The card choice: which card the friend sees. */
export function ChoiceStep({ flow }: StepProps) {
  const said = flow.isUnread ? booking.notChecked : flow.said;
  return (
    <div className={styles.step} data-step-body="">
      <div className={styles.step} role="radiogroup" aria-label={refer.card.title}>
        {flow.offerTheirOwn && (
          <Choice
            flow={flow}
            which="mine"
            shown={flow.card === HOUSE ? { kind: "mine", pair: flow.pair } : flow.card}
          />
        )}
        <Choice flow={flow} which="house" shown={HOUSE} />
      </div>
      {flow.step === "choice" && said !== null && <Refusal said={said} />}
      {flow.step === "choice" && flow.isMaking && (
        <VisuallyHidden>
          <span role="status">{refer.composing}</span>
        </VisuallyHidden>
      )}
    </div>
  );
}

/** On to the preview; or, where the invite could not be read, the read again. */
export function ContinueButton({ flow }: StepProps) {
  return (
    <Button
      variant="primary"
      size="action"
      busy={flow.busy && flow.step === "choice"}
      onClick={() => void (flow.isUnread ? flow.look() : flow.continueToShare())}
    >
      {flow.isUnread ? refer.preview.failed.retry : refer.card.next}
    </Button>
  );
}

/** What their own photographs on a card need agreeing to, over the choice, and the card being composed once they do. */
export function ConsentStep({ flow, onClose }: StepProps & { readonly onClose: () => void }) {
  return (
    <PhotoConsent
      title={refer.consent.title}
      no={refer.consent.instead}
      yes={refer.consent.allow}
      busy={flow.busy}
      refused={flow.said}
      onNo={() => void flow.takeTheExample()}
      onYes={() => void flow.makeTheirOwn(true)}
      onLeave={onClose}
    >
      {flow.isMaking && (
        <p className={typeLook("secondary", styles.composing)} role="status">
          {refer.composing}
        </p>
      )}
    </PhotoConsent>
  );
}

/** The preview: the invite as the friend will see it in the chat, and a line and another try where one is needed. */
export function ShareStep({ flow }: StepProps) {
  const { me } = useSession();
  const { shareFailed, isKnown, busy } = flow;
  const { heading, body, domain, failed } = refer.preview;
  // A notice stays while its own Try again runs, and the keyboard on it.
  const [again, once] = useOneAtATime();
  const retry = (doing: () => Promise<void>) => ({
    label: failed.retry,
    busy: again,
    onPress: () => void once(doing),
  });
  return (
    <div className={styles.step} data-step-body="">
      <MessagePreview
        over={{
          picture: <CardPreview shown={flow.card} />,
          title: heading(flow.invite?.named === true ? me.first_name : null),
          line: body(rewardOf(me)),
          from: domain,
        }}
      >
        {flow.message}
      </MessagePreview>
      {flow.said !== null && <Refusal said={flow.said} />}
      {!isKnown && (!busy || again) && (
        <Notice tone="bad" live action={retry(flow.look)}>
          {booking.notChecked}
        </Notice>
      )}
      {isKnown && shareFailed !== null && (
        <Notice tone="bad" live action={retry(() => flow.send(shareFailed))}>
          {failed.line}
        </Notice>
      )}
    </div>
  );
}

/** The ways to send it: WhatsApp, then the link and any other app side by side. */
export function Ways({ flow }: StepProps) {
  const { file, message, canSend, busy } = flow;
  // Waiting while the invite is read; where that failed nothing is on its way, so they are drawn as not to be used.
  const isOff = !canSend && !busy ? true : undefined;
  return (
    <section className={styles.ways} aria-labelledby="share-via">
      <h3 className={typeLook("secondary", classes(strong, styles.via))} id="share-via">
        {refer.preview.via}
      </h3>
      <ButtonLink
        variant="gold"
        size="action"
        className={styles.share}
        icon={BRAND_MARKS.whatsapp}
        iconSize="md"
        href={whatsappShare(message)}
        rel="noopener"
        target="_blank"
        busy={busy}
        aria-disabled={isOff}
        onClick={(event) => {
          // The card itself, captioned with the words, where the phone can send it; else the link.
          if (withCard(navigator, file, message) === null) {
            // WhatsApp opens on the words and the link: as far as the app can tell, sent.
            usage({ name: "invite_shared" });
            return;
          }
          event.preventDefault();
          void flow.send("otherApps");
        }}
      >
        {refer.preview.whatsapp}
      </ButtonLink>
      <div className={styles.waysRow}>
        <Button
          variant="secondary"
          size="control"
          inPair
          className={styles.way}
          icon={GLYPHS.copy}
          settling={busy}
          aria-disabled={isOff}
          onClick={() => void flow.send("copyLink")}
        >
          {refer.preview.copy}
        </Button>
        <Button
          variant="secondary"
          size="control"
          inPair
          className={styles.way}
          icon={GLYPHS.share}
          settling={busy}
          aria-disabled={isOff}
          onClick={() => void flow.send("otherApps")}
        >
          {refer.preview.other}
        </Button>
      </div>
    </section>
  );
}
