// The share sheet's three steps, drawn from its flow (./share-flow.ts): which card, the lines its own
// photographs need agreeing to, and the invite's preview with the ways to send it.

import { BRAND_MARKS, GLYPHS } from "@maneman/brand/icons";
import { Button, ButtonLink } from "@maneman/ui/Button";
import { ChoiceCard } from "@maneman/ui/ChoiceCard";
import { classes } from "@maneman/ui/classes";
import { Icon } from "@maneman/ui/Icon";
import { MessagePreview } from "@maneman/ui/MessagePreview";
import { Notice } from "@maneman/ui/Notice";
import { Refusal } from "@maneman/ui/Refusal";
import { strong, typeLook } from "@maneman/ui/type";
import { whatsappShare } from "@maneman/web-kit/whatsapp";
import { refer } from "../content.ts";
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
function Choice(props: { which: Which; chosen: boolean; shown: Shown; onChoose: () => void }) {
  return (
    <ChoiceCard
      name="refer-card"
      look="picture"
      picture={<CardPreview shown={props.shown} />}
      checked={props.chosen}
      onChange={props.onChoose}
    >
      <span>{refer.card[props.which]}</span>
    </ChoiceCard>
  );
}

/** The card choice: which card the friend sees. */
export function ChoiceStep({ flow }: StepProps) {
  const { which, made, pair } = flow;
  return (
    <div className={styles.step}>
      <div className={styles.step} role="radiogroup" aria-label={refer.card.title}>
        {flow.offerTheirOwn && (
          <Choice
            which="mine"
            chosen={which === "mine"}
            shown={made === null ? { kind: "mine", pair } : { kind: "made", url: made.url }}
            onChoose={() => {
              // "Without consent, the first option opens the consent instead of selecting."
              if (flow.agreed) flow.choose("mine");
              else flow.askConsent();
            }}
          />
        )}
        <Choice
          which="house"
          chosen={which === "house"}
          shown={HOUSE}
          onChoose={() => {
            flow.choose("house");
          }}
        />
      </div>
      {flow.step === "choice" && flow.problem !== null && <Refusal said={flow.problem} />}
    </div>
  );
}

/** The choice's one button, busy while a card is made or taken down. */
export function ContinueButton({ flow }: StepProps) {
  return (
    <Button variant="primary" size="action" busy={flow.busy} onClick={flow.continueToShare}>
      {refer.card.next}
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
      refused={flow.problem}
      onNo={() => void flow.takeTheExample()}
      onYes={() => void flow.makeTheirOwn(true)}
      onLeave={onClose}
    >
      {flow.step === "composing" && (
        <p className={typeLook("secondary", styles.composing)} role="status">
          {refer.composing}
        </p>
      )}
    </PhotoConsent>
  );
}

/** The preview: the invite as the friend will see it in the chat, and a line and another try where a way failed. */
export function ShareStep({ flow }: StepProps) {
  const { me } = useSession();
  const { shareFailed, state } = flow;
  const { heading, body, domain, failed } = refer.preview;
  return (
    <div className={styles.step}>
      <MessagePreview
        over={{
          picture: <CardPreview shown={flow.card} />,
          title: heading(state.named ? me.first_name : null),
          line: body(rewardOf(me)),
          from: domain,
        }}
      >
        {flow.message}
      </MessagePreview>
      {flow.problem !== null && <Refusal said={flow.problem} />}
      {shareFailed !== null && (
        <Notice tone="bad" live action={{ label: failed.retry, onPress: () => void flow.sharing(shareFailed) }}>
          {failed.line}
        </Notice>
      )}
    </div>
  );
}

/** The ways to send it: WhatsApp, then any other app and the link side by side. */
export function Ways({ flow }: StepProps) {
  const { file, message } = flow;
  return (
    <section className={styles.ways} aria-labelledby="share-via">
      <h3 className={typeLook("secondary", classes(strong, styles.via))} id="share-via">
        {refer.preview.via}
      </h3>
      <ButtonLink
        variant="gold"
        size="action"
        className={styles.share}
        href={whatsappShare(message)}
        rel="noopener"
        target="_blank"
        onClick={(event) => {
          // The card itself, captioned with the words, where the phone can send it; else the link.
          const shared = withCard(navigator, file, message);
          if (shared === null) {
            // WhatsApp opens on the words and the link: as far as the app can tell, sent.
            usage({ name: "invite_shared" });
            return;
          }
          event.preventDefault();
          void flow.sharing(() => navigator.share(shared));
        }}
      >
        <Icon d={BRAND_MARKS.whatsapp} size="md" />
        <span>{refer.preview.whatsapp}</span>
      </ButtonLink>
      <div className={styles.waysRow}>
        <Button
          variant="secondary"
          size="control"
          className={styles.way}
          onClick={() => void flow.sharing(flow.otherApps)}
        >
          <Icon d={GLYPHS.share} size="sm" />
          <span>{refer.preview.other}</span>
        </Button>
        <Button
          variant="secondary"
          size="control"
          className={styles.way}
          onClick={() => void flow.sharing(flow.copyLink)}
        >
          <Icon d={GLYPHS.copy} size="sm" />
          <span>{refer.preview.copy}</span>
        </Button>
      </div>
    </section>
  );
}
