// The service, for a client with more than one open to them (ADR 0085).

import { CARD_NOTE, ChoiceCard } from "@maneman/ui/ChoiceCard";
import { SectionHead } from "@maneman/ui/SectionHead";
import { classes } from "@maneman/ui/classes";
import { Button } from "@maneman/ui/Button";
import type { Me, OfferedService, Wanted } from "../../api.ts";
import { useMissing } from "@maneman/ui/useMissing";
import { Marked } from "../../frame/Marked.tsx";
import { rupees } from "@maneman/web-kit/money";
import { booking, home, missing, ONE_VISIT, pricesIncludeGst, VISIT_TYPES } from "../../content.ts";
import { strong, typeLook } from "@maneman/ui/type";
import bookingSheet from "../booking.module.css";
import styles from "./service-step.module.css";
import { Frame, type StepAt } from "./shared.tsx";
import { AddOnChoice, type AddOnsTicked } from "./AddOnChoice.tsx";

const NAME_LOOK = typeLook("body", classes(strong, bookingSheet.windowName));
const TIME_LOOK = classes(typeLook("secondary", bookingSheet.serviceTime), CARD_NOTE);
const LINE_LOOK = classes(typeLook("secondary", bookingSheet.serviceLine), CARD_NOTE);

/** A service the sheet offers: one ops offer, or the consultation and fit in one visit, offered beside the consultation. */
export type SheetService = OfferedService & { readonly oneVisit?: true };

/**
 * The consultation and fit in one visit as the sheet offers it: a first fit asked for as one, which names no hair
 * system until the client chooses theirs at the visit, and has no price before it
 * (docs/decisions/0105-a-consultation-and-fit-in-one-visit.md).
 */
export const oneVisitService = (offer: NonNullable<Me["booking"]["one_visit"]>): SheetService => ({
  type: "first_fit",
  tier: "one_visit",
  name: ONE_VISIT,
  description: booking.service.oneVisitLine,
  minutes: offer.minutes,
  price: { amount: 0, amount_ex_gst: 0, gst_percent: 0 },
  parts: null,
  // An add-on's price is paid with the fit, and told only after the consultation, as the fit's is.
  add_ons: offer.add_ons.map((addOn) => ({ ...addOn, price: { amount: 0, amount_ex_gst: 0, gst_percent: 0 } })),
  oneVisit: true,
});

/**
 * What the sheet asks the API for, for a service chosen: a one visit names no hair system, and the API holds it as the
 * first the console offers.
 */
export const wantedOf = (service: SheetService, ticked: readonly string[] = []): Wanted => {
  const offered = ticked.filter((code) => service.add_ons.some((addOn) => addOn.code === code));
  const addOns = offered.length === 0 ? {} : { addOns: offered };
  if (service.oneVisit === true) return { type: service.type, oneVisit: true, ...addOns };
  return { type: service.type, tier: service.tier, ...addOns };
};

/** The heading a service is listed under: its kind, the one visit's the consultation it begins as. */
const kindOf = (service: SheetService) => (service.oneVisit === true ? "consultation" : service.type);

/** A first fit's hair system as the consultation recommended it: its tier, and the technician's first name. */
export interface Recommended {
  readonly tier: string;
  readonly by: string | null;
}

/**
 * A service's price: free, or its figure, and a first fit's or a replacement's parts beneath it. GST is said once,
 * above the choices, not beside each (docs/decisions/0361-prices-after-the-consultation.md).
 */
function ServicePrice({ price, parts }: Pick<OfferedService, "price" | "parts">) {
  if (price.amount === 0) {
    return (
      <span className={styles.serviceMoney}>
        <span className={NAME_LOOK}>{booking.service.free}</span>
      </span>
    );
  }
  return (
    <span className={styles.serviceMoney}>
      <span className={NAME_LOOK}>{rupees(price.amount)}</span>
      {parts !== null && (
        <>
          <span className={TIME_LOOK}>{booking.service.hairSystemPart(rupees(parts.hair_system.amount))}</span>
          <span className={TIME_LOOK}>{booking.service.serviceVisitPart(rupees(parts.service_visit.amount))}</span>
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
  services: readonly SheetService[];
  chosen: SheetService | null;
  /** The hair system the consultation recommended, and who recommended it; marked beside its name. */
  recommended?: Recommended;
  onChoose: (service: SheetService) => void;
  /** Add-ons ticked onto the visit chosen, where it is offered with some. */
  addOns: AddOnsTicked;
  onNext: () => void;
}) {
  const copy = booking.service;
  const kinds = [...new Set(props.services.map(kindOf))];
  const hairSystems = kinds.length === 1 && kinds[0] === "first_fit";
  const title = hairSystems ? copy.titleFirstFit : copy.title;
  const toChoose = hairSystems ? missing.pickHairSystem : missing.pickVisit;
  const needs = useMissing({ service: props.chosen === null ? toChoose : null });
  return (
    <Frame
      title={title}
      step={props.step}
      onClose={props.onClose}
      footer={
        <Button variant="primary" size="action" className={bookingSheet.primary} onClick={needs.press(props.onNext)}>
          {copy.continue}
        </Button>
      }
    >
      {props.services.some((service) => service.price.amount > 0) && (
        <p className={typeLook("caption", styles.gst)}>{pricesIncludeGst}</p>
      )}
      <Services {...props} kinds={kinds} missed={needs.at("service")} />
      <AddOnChoice chosen={props.chosen} {...props.addOns} />
    </Frame>
  );
}

/** The services themselves, and that none is chosen once a press has found so. */
function Services(
  props: Pick<Parameters<typeof ServiceStep>[0], "services" | "chosen" | "recommended" | "onChoose"> & {
    kinds: readonly ReturnType<typeof kindOf>[];
    missed: string | null;
  },
) {
  return (
    <Marked words={props.missed}>
      {props.kinds.map((kind) => (
        <div key={kind} className={bookingSheet.kind}>
          <SectionHead size="group" stands="plain" level={3} id={`booking-kind-${kind}`} title={VISIT_TYPES[kind]} />
          <div className={bookingSheet.windows} role="radiogroup" aria-labelledby={`booking-kind-${kind}`}>
            {props.services
              .filter((service) => kindOf(service) === kind)
              .map((service) => (
                <ChoiceCard
                  key={service.tier}
                  className={styles.serviceCard}
                  name="booking-service"
                  checked={service.type === props.chosen?.type && service.tier === props.chosen.tier}
                  onChange={() => {
                    props.onChoose(service);
                  }}
                >
                  <span className={styles.serviceWords}>
                    <span className={NAME_LOOK}>{service.name}</span>
                    {service.type === "first_fit" && service.tier === props.recommended?.tier && (
                      <span className={typeLook("caption", classes(strong, styles.recommended))}>
                        {booking.recommended(props.recommended.by)}
                      </span>
                    )}
                    {service.description !== null && <span className={LINE_LOOK}>{service.description}</span>}
                    <span className={TIME_LOOK}>{booking.length(service.minutes)}</span>
                    {service.oneVisit === true && <span className={TIME_LOOK}>{home.oneVisit.unpriced}</span>}
                  </span>
                  {service.oneVisit !== true && <ServicePrice price={service.price} parts={service.parts} />}
                </ChoiceCard>
              ))}
          </div>
        </div>
      ))}
    </Marked>
  );
}
