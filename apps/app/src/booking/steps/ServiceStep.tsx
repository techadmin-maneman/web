// The service, for a client with more than one open to them (ADR 0085).

import { CARD_NOTE, ChoiceCard } from "@maneman/ui/ChoiceCard";
import { classes } from "@maneman/ui/classes";
import { capsLook } from "@maneman/ui/Caps";
import { Button } from "@maneman/ui/Button";
import type { OfferedService } from "../../api.ts";
import { describedBy, Missing } from "@maneman/ui/Missing";
import { rupees } from "@maneman/web-kit/money";
import { booking, missing, pricesIncludeGst, VISIT_TYPES } from "../../content.ts";
import bookingSheet from "../booking.module.css";
import styles from "./service-step.module.css";
import { Frame, type StepAt } from "./shared.tsx";

/** A first fit's hair system as the consultation recommended it: its tier, and the technician's first name. */
export interface Recommended {
  readonly tier: string;
  readonly by: string | null;
}

/**
 * A service's price: free, or its figure, and a first fit's or a replacement's parts beneath it. GST is said once,
 * under the choices, not beside each (docs/decisions/0361-prices-after-the-consultation.md).
 */
function ServicePrice({ price, parts }: Pick<OfferedService, "price" | "parts">) {
  if (price.amount === 0) {
    return (
      <span className={styles.serviceMoney}>
        <span className={bookingSheet.windowName}>{booking.service.free}</span>
      </span>
    );
  }
  return (
    <span className={styles.serviceMoney}>
      <span className={bookingSheet.windowName}>{rupees(price.amount)}</span>
      {parts !== null && (
        <>
          <span className={classes(bookingSheet.serviceTime, CARD_NOTE)}>
            {booking.service.hairSystemPart(rupees(parts.hair_system.amount))}
          </span>
          <span className={classes(bookingSheet.serviceTime, CARD_NOTE)}>
            {booking.service.serviceVisitPart(rupees(parts.service_visit.amount))}
          </span>
        </>
      )}
    </span>
  );
}

/**
 * Every service open to the client, when there is more than one, a kind at a time in the order
 * ops keep them, each with the line ops wrote for it, how long it takes and what it costs from the first day it can
 * be booked. The services are native radio buttons of one name, drawn as the window step's rows: one
 * choice among them all, one tab stop, and the arrow keys move between them.
 */
export function ServiceStep(props: {
  step: StepAt;
  onClose: () => void;
  services: readonly OfferedService[];
  chosen: OfferedService | null;
  /** The hair system the consultation recommended, and who recommended it; marked beside its name. */
  recommended?: Recommended;
  onChoose: (service: OfferedService) => void;
  onNext: () => void;
}) {
  const copy = booking.service;
  const kinds = [...new Set(props.services.map((service) => service.type))];
  const title = kinds.length === 1 && kinds[0] === "first_fit" ? copy.titleFirstFit : copy.title;
  return (
    <Frame
      title={title}
      step={props.step}
      onClose={props.onClose}
      footer={
        <>
          <Button
            variant="primary"
            size="action"
            className={bookingSheet.primary}
            disabled={props.chosen === null}
            aria-describedby={describedBy("pick-service", props.chosen === null)}
            onClick={props.onNext}
          >
            {copy.continue}
          </Button>
          <Missing id="pick-service" what={props.chosen === null ? missing.pickService : null} />
        </>
      }
    >
      {props.services.some((service) => service.price.amount > 0) && <p className={styles.gst}>{pricesIncludeGst}</p>}
      {kinds.map((kind) => (
        <div key={kind} className={bookingSheet.kind}>
          <h3 className={capsLook(bookingSheet.label)} id={`booking-kind-${kind}`}>
            {VISIT_TYPES[kind]}
          </h3>
          <div className={bookingSheet.windows} role="radiogroup" aria-labelledby={`booking-kind-${kind}`}>
            {props.services
              .filter((service) => service.type === kind)
              .map((service) => {
                return (
                  <ChoiceCard
                    key={service.tier}
                    className={styles.serviceCard}
                    name="booking-service"
                    checked={service.type === props.chosen?.type && service.tier === props.chosen.tier}
                    onChange={() => {
                      props.onChoose(service);
                    }}
                  >
                    <span>
                      <span className={bookingSheet.windowName}>{service.name}</span>
                      {service.type === "first_fit" && service.tier === props.recommended?.tier && (
                        <span className={capsLook(styles.recommended)}>
                          {booking.recommended(props.recommended.by)}
                        </span>
                      )}
                      {service.description !== null && (
                        <span className={classes(bookingSheet.serviceLine, CARD_NOTE)}>{service.description}</span>
                      )}
                      <span className={classes(bookingSheet.serviceTime, CARD_NOTE)}>
                        {booking.length(service.minutes)}
                      </span>
                    </span>
                    <ServicePrice price={service.price} parts={service.parts} />
                  </ChoiceCard>
                );
              })}
          </div>
        </div>
      ))}
    </Frame>
  );
}
