// The consultation form's own fieldsets (./Consultation.tsx): what to book, the discount code on the site's own page,
// the day strip, and the start times on the day picked. Each day and start the API says is taken is drawn, and disabled.

import { messageLook } from "@maneman/ui/InlineMessage";
import { ChoiceCard } from "@maneman/ui/ChoiceCard";
import { DateStrip } from "@maneman/ui/DateStrip";
import { Checkbox, Fieldset, Label, TextInput } from "@maneman/ui/Field";
import { TextLink } from "@maneman/ui/TextLink";
import { whatsappChat } from "@maneman/web-kit/whatsapp";
import { referral } from "../../content/referral.ts";
import { call, whatsapp } from "../../content/site.ts";
import type { OpenWindows } from "../../lib/api.ts";
import { stripMonths, type StripDay } from "../../lib/dates.ts";
import { dayOpen, startsIn, type OpenDays, type Slot } from "../../lib/open-windows.ts";
import { TimeChoice } from "@maneman/ui/TimeChoice";
import { hiddenOnPhoneLook } from "@maneman/ui/VisuallyHidden";
import { dayClock } from "@maneman/web-kit/dates";
import { formLine, keptWhole } from "@maneman/web-kit/kept-whole";
import { rupees } from "@maneman/web-kit/money";
import { keptLink } from "./history.ts";
import { NONE_OPEN } from "./useOpenWindows.ts";
import { typeLook } from "@maneman/ui/type";
import shared from "./Invite.module.css";
import styles from "./consultation-fields.module.css";

const { consultation } = referral;

type Plan = OpenWindows["plan"];
type WindowOption = (typeof consultation.windows)[number];

/** Holds the line's room while there is no price: as wide as the prices ops set, and neither seen nor read. */
const PRICE_TO_COME = 120_000;

/**
 * The add-ons on offer with a service of their own patch (docs/decisions/0431-add-ons.md), those ticked onto it by
 * code, and ticking one.
 */
export interface AddOnTicks {
  readonly offered: OpenWindows["add_ons"];
  readonly ticked: readonly string[];
  readonly onChange: (ticked: readonly string[]) => void;
}

/**
 * A service of their own patch: how long it takes, with the add-ons ticked, what it costs on the day chosen, and
 * when that is paid. Back from Razorpay unpaid, their own time is held and reads as taken, so it says where their link
 * is while that takes payment; before the days load, its room is held.
 */
function OwnPatchNote({
  price,
  linkWaits,
  addedMinutes,
}: {
  price: number | null;
  linkWaits: boolean | null;
  /** How much longer the add-ons ticked make it; 0 for none. */
  addedMinutes: number;
}) {
  const { ownPatchNote, ownPatchNoteWithAddOns, ownPatchPrice, ownPatchLink } = consultation.plan;
  const asking = linkWaits === null && keptLink() !== null;
  return (
    <>
      <p class={typeLook("secondary", shared.planNote)}>
        {addedMinutes === 0 ? ownPatchNote : ownPatchNoteWithAddOns(addedMinutes)}{" "}
        <span class={price === null ? styles.toCome : undefined}>
          {keptWhole(ownPatchPrice(rupees(price ?? PRICE_TO_COME)))}
        </span>
      </p>
      {(linkWaits === true || asking) && (
        <p
          class={`${typeLook("secondary", shared.planNote)} ${styles.linkNote ?? ""} ${asking ? (styles.toCome ?? "") : ""}`}
        >
          {ownPatchLink}
        </p>
      )}
    </>
  );
}

/** Each add-on, ticked onto a service of their own patch: how much longer it makes the visit, and its price beside. */
function AddOnChoice({ offered, ticked, onChange }: AddOnTicks) {
  return (
    <>
      {offered.map((addOn) => {
        const checked = ticked.includes(addOn.code);
        return (
          <div key={addOn.code} class={`${styles.addOn ?? ""} ${checked ? (styles.addOnOn ?? "") : ""}`}>
            <Checkbox
              className={styles.addOnLine}
              checked={checked}
              onChange={(event) => {
                const others = ticked.filter((code) => code !== addOn.code);
                onChange(event.currentTarget.checked ? [...others, addOn.code] : others);
              }}
              label={
                <span class={styles.addOnWords}>
                  <span class={typeLook("body")}>{formLine(consultation.plan.addOn(addOn.name, addOn.minutes))}</span>
                  <span class={`${typeLook("body")} ${styles.addOnPrice ?? ""}`}>
                    {keptWhole(rupees(addOn.price.amount))}
                  </span>
                </span>
              }
            />
          </div>
        );
      })}
    </>
  );
}

/** How much longer the add-ons ticked make the visit. */
const addedMinutesOf = ({ offered, ticked }: AddOnTicks) =>
  offered.filter((addOn) => ticked.includes(addOn.code)).reduce((sum, addOn) => sum + addOn.minutes, 0);

/**
 * What to book: the consultation alone, the consultation and fit in one visit, which the API refuses while ops offer
 * no hair system, or, where `offersOwnPatch`, a service of their own patch
 * (docs/decisions/0406-service-your-own-patch.md). One paid for says how, and on a laptop the one visit says when it
 * starts. `price`: what the day chosen costs to book; null for nothing, or before the days load. `linkWaits`: the link
 * they were sent on to still takes payment; null before the days load. `addOns`: the add-ons on offer with a service
 * of their own patch, ticked beneath it; null where none is.
 */
export function PlanChoice(props: {
  plan: Plan;
  offersOwnPatch: boolean;
  paysInApp: boolean;
  price: number | null;
  linkWaits: boolean | null;
  addOns: AddOnTicks | null;
  onPlanChange: (plan: Plan) => void;
}) {
  const { plan, onPlanChange } = props;
  const choices = consultation.plan;
  const options = choices.options.filter((option) => props.offersOwnPatch || option.id !== "own_patch");
  return (
    <Fieldset legend={<span class={hiddenOnPhoneLook}>{choices.legend}</span>}>
      <div class={`${styles.windows ?? ""} ${options.length === 3 ? (styles.three ?? "") : ""}`}>
        {options.map((option) => (
          <ChoiceCard
            key={option.id}
            name="plan"
            look="round"
            className={styles.window}
            checked={plan === option.id}
            onChange={() => {
              onPlanChange(option.id);
            }}
          >
            <span class={typeLook("body")}>{formLine(option.label)}</span>
          </ChoiceCard>
        ))}
      </div>
      {plan === "one_visit" && (
        <p class={typeLook("secondary", shared.planNote)}>
          <span class={shared.planWhen}>{choices.note} </span>
          {props.paysInApp ? choices.oneVisitInAppNote : choices.oneVisitNote}
        </p>
      )}
      {plan === "own_patch" && (
        <OwnPatchNote
          price={props.price}
          linkWaits={props.linkWaits}
          addedMinutes={props.addOns === null ? 0 : addedMinutesOf(props.addOns)}
        />
      )}
      {plan === "own_patch" && props.addOns !== null && <AddOnChoice {...props.addOns} />}
    </Fieldset>
  );
}

/** A discount code for the one visit, on the site's own page (ADR 0108); a refused one is told only that. */
export function DiscountCode({
  code,
  refused,
  onCode,
}: {
  code: string;
  refused: boolean;
  onCode: (code: string) => void;
}) {
  return (
    <div>
      <Label htmlFor="invite-consultation-code">{consultation.code.label}</Label>
      <TextInput
        id="invite-consultation-code"
        value={code}
        autocomplete="off"
        autocapitalize="characters"
        spellcheck={false}
        aria-invalid={refused}
        aria-describedby={
          refused ? "invite-consultation-code-error invite-consultation-code-hint" : "invite-consultation-code-hint"
        }
        onInput={(event) => {
          onCode(event.currentTarget.value);
        }}
      />
      {refused && (
        <div id="invite-consultation-code-error" class={messageLook({ tone: "error", className: shared.error })}>
          {referral.errors.codeNotApplicable}
        </div>
      )}
      <p id="invite-consultation-code-hint" class={`${typeLook("caption", shared.hint)} ${hiddenOnPhoneLook ?? ""}`}>
        {consultation.code.hint}
      </p>
    </div>
  );
}

/** The days to pick from, a day with no start open disabled; and, with none open at all, WhatsApp for the next. */
export function DayStrip({
  days,
  slot,
  open,
  windowIds,
  nothingOpen,
  onDay,
}: {
  days: readonly StripDay[];
  slot: Slot;
  open: OpenDays | null;
  windowIds: readonly Slot["window"][];
  nothingOpen: boolean;
  onDay: (date: string) => void;
}) {
  return (
    <Fieldset legend={consultation.date}>
      {nothingOpen && (
        <p id={NONE_OPEN} tabIndex={-1} data-says-where class={typeLook("secondary", shared.noneOpen)}>
          {consultation.noneOpen}{" "}
          <TextLink href={whatsappChat(whatsapp.number)} newTab inline>
            {consultation.noneOpenAction}
          </TextLink>
          {consultation.noneOpenOr}
          <TextLink href={call.href} inline>
            {consultation.noneOpenCall}
          </TextLink>
          {consultation.noneOpenEnd}
        </p>
      )}
      <p class={typeLook("secondary", shared.months)}>{stripMonths(days)}</p>
      <DateStrip
        name="date"
        days={days.map((day) => ({ ...day, open: dayOpen(open, day.date, windowIds) }))}
        chosen={slot.date}
        onChoose={onDay}
      />
    </Fieldset>
  );
}

/**
 * The starts on the day picked, under the windows the plan may start in, open or taken
 * (docs/decisions/0210-booking-by-start-time.md). Until they load, Time has only their room beneath it; a day with none
 * has no Time.
 */
export function DayStarts({
  windows,
  slot,
  open,
  onStart,
}: {
  windows: readonly WindowOption[];
  slot: Slot;
  open: OpenDays | null;
  onStart: (window: Slot["window"], start: string) => void;
}) {
  const periods = windows.map(({ id, label }) => ({
    name: label,
    times: startsIn(open, slot.date, id).map((start) => ({
      id: start.starts_at,
      label: dayClock(start.time),
      open: start.open,
    })),
  }));
  const any = periods.some((period) => period.times.length > 0);
  if (open !== null && !any) return null;
  const roomToCome = windows.length < consultation.windows.length ? styles.oneVisitToCome : styles.timesToCome;
  return (
    <Fieldset legend={consultation.window} className={any ? undefined : roomToCome}>
      {any && (
        <TimeChoice
          name="start"
          periods={periods}
          chosen={slot.start}
          fullWord={consultation.fullyBooked}
          takenWord={consultation.taken}
          onChoose={(start) => {
            const window = windows.find((option) =>
              startsIn(open, slot.date, option.id).some((each) => each.starts_at === start),
            );
            if (window !== undefined) onStart(window.id, start);
          }}
        />
      )}
    </Fieldset>
  );
}
