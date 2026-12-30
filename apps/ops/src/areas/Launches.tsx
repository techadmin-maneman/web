// Launches, readiness and pauses under Areas › Served (docs/decisions/0221-launches-scheduled-paused-and-checked.md):
// the launches ops have scheduled, each cancelled once asked; the chosen pincodes scheduled for a later day, with what
// their city still needs; and served ones paused, taking no new clients till a day, or resumed.

import { EmptyState } from "@maneman/ui/EmptyState";
import { VERBS } from "@maneman/brand/action-icons";
import { AreaSection } from "./AreaSection.tsx";
import { Badge } from "@maneman/ui/Badge";
import { BackButton } from "@maneman/ui/CancelButton";
import { Button } from "@maneman/ui/Button";
import { DatePicker } from "@maneman/ui/DatePicker";
import { Field, Fieldset } from "@maneman/ui/Field";
import { Toast } from "@maneman/ui/Toast";
import { useLoad } from "@maneman/ui/useLoad";
import { useMissing } from "@maneman/ui/useMissing";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { usePressed } from "@maneman/ui/usePressed";
import { addDays, todayInIndia } from "@maneman/web-kit/dates";
import { errorText } from "@maneman/web-kit/refusal";
import { useCallback, useContext, useState } from "react";
import type { LaunchReadiness, PincodeLaunch } from "../api.ts";
import { areas } from "../content/areas.ts";
import { typeLook } from "@maneman/ui/type";
import form from "@maneman/ui/forms.module.css";
import { CheckPanel, CheckWarning } from "@maneman/ui/CheckPanel";
import { ActionBar } from "@maneman/ui/ActionBar";
import { Refusal } from "@maneman/ui/Refusal";
import { OpsLink } from "../frame/Shell.tsx";
import { useAccess } from "../lib/access.ts";
import { PanelWaits } from "../lib/PanelWaits.tsx";
import { useSaid } from "../lib/said.ts";
import { stockPath } from "../route.ts";
import { OffCities } from "./off-cities.tsx";
import shared from "./areas.module.css";
import { areasApi } from "./areas-api.ts";
import { apiNow } from "@maneman/web-kit/clock";
import { plainDay } from "@maneman/web-kit/plain-date";
import { STATE_TONES } from "../lib/state-tones.ts";

const copy = areas.launches;

/** Where each check is put right; the map's centres place themselves within the hour. */
const FIX_AT: Readonly<Partial<Record<LaunchReadiness["check"], string>>> = {
  technicians: "/technicians",
  fitters: "/technicians",
  hours: "/technicians",
  homes: "/technicians",
  stockroom: stockPath("on-hand"),
  gst: "/settings/cities",
};

const { on, off, planned } = STATE_TONES.offer;
const STATE_TONE = { scheduled: planned, live: on, cancelled: off };

/** The checks that stop a launch (src/domain/clients/service-area.ts). */
const STOPS: ReadonlySet<LaunchReadiness["check"]> = new Set(["technicians", "fitters", "stockroom"]);

/** The cron's refusal, as "not_ready: 400050 400051", in ops' words. */
const heldWhy = (because: string) => (because.startsWith("not_ready") ? copy.held.not_ready : copy.held.no_technician);

function LaunchRow({ launch, onCancel }: { launch: PincodeLaunch; onCancel: (() => void) | null }) {
  const day = plainDay(launch.go_live_on);
  return (
    <li className={shared.launchItem}>
      <p className={shared.launchLine}>
        <Badge tone={STATE_TONE[launch.state]}>{copy.states[launch.state]}</Badge>{" "}
        {copy.line(launch.city, day, launch.pincodes.length)}
        {launch.alerted !== null && ` · ${copy.told(launch.alerted)}`}
      </p>
      <p className={typeLook("body", shared.note)}>
        {launch.pincodes.map((each) => `${each.pincode} ${each.area}`).join(", ")}
      </p>
      {launch.held_because !== null && <p className={shared.error}>{heldWhy(launch.held_because)}</p>}
      {onCancel !== null && (
        <Button
          words
          variant="secondary"
          size="small"
          aria-label={copy.cancelLabel(launch.city, day)}
          onClick={onCancel}
        >
          {copy.cancelLaunch}
        </Button>
      )}
    </li>
  );
}

/** Every launch, those scheduled first; one scheduled cancelled once asked. */
export function LaunchList() {
  const [loaded, retry, , reread] = useLoad(areasApi.launches);
  const mayCancel = useAccess().mayCall("POST /api/pincode-launches/{id}/cancel");
  const [asking, setAsking] = useState<PincodeLaunch | null>(null);
  const [busy, once] = useOneAtATime();
  const [said, say] = useSaid();
  const [code, setCode] = useState<string | null>(null);
  const launches = loaded.state === "loaded" ? loaded.value.launches : [];

  const cancel = (launch: PincodeLaunch) =>
    once(async () => {
      setCode(null);
      const answer = await areasApi.cancelLaunch(launch.id);
      if (!answer.ok) {
        setCode(answer.code);
        return;
      }
      setAsking(null);
      say(copy.cancelled);
      await reread();
    });

  return (
    <AreaSection id="area-launches" title={copy.title}>
      {loaded.state !== "loaded" && <PanelWaits loaded={loaded} onRetry={retry} />}
      {loaded.state === "loaded" && launches.length === 0 && <EmptyState look="panel" line={copy.none} />}
      {asking !== null && (
        <CheckPanel
          act="launch.cancel"
          question={copy.cancelCheck(asking.city, plainDay(asking.go_live_on))}
          busy={busy}
          refused={code === null ? null : errorText(copy.errors, { code })}
          onSend={() => void cancel(asking)}
          onBack={() => {
            setAsking(null);
            setCode(null);
          }}
        />
      )}
      {launches.length > 0 && (
        <ul className={shared.launchList}>
          {launches.map((launch) => (
            <LaunchRow
              key={launch.id}
              launch={launch}
              onCancel={
                mayCancel && launch.state === "scheduled"
                  ? () => {
                      setAsking(launch);
                    }
                  : null
              }
            />
          ))}
        </ul>
      )}
      {said !== null && <Toast key={said.nth}>{said.words}</Toast>}
    </AreaSection>
  );
}

/** What the city still needs, each line linked to where it is put right. */
function Readiness({ city, pincodes }: { city: string; pincodes: readonly string[] }) {
  const key = pincodes.join(" ");
  const load = useCallback(() => areasApi.readiness(city, key.split(" ")), [city, key]);
  const [loaded] = useLoad(load);
  const words = areas.readiness;
  if (loaded.state !== "loaded") return <p className={typeLook("body", shared.note)}>{words.loading}</p>;
  return (
    <div className={shared.readiness}>
      <p className={typeLook("body", shared.readinessTitle)}>{words.title}</p>
      <ul className={shared.checks}>
        {loaded.value.checks.map(({ check, ready, count }) => {
          const fix = FIX_AT[check];
          return (
            <li key={check} className={ready ? shared.ready : shared.missing}>
              {words.checks[check](ready, count)}
              {!ready && fix !== undefined && (
                <>
                  {" · "}
                  <OpsLink to={fix}>{words.fix}</OpsLink>
                </>
              )}
            </li>
          );
        })}
      </ul>
      {loaded.value.checks.some((each) => STOPS.has(each.check) && !each.ready) && (
        <CheckWarning>{words.blocks}</CheckWarning>
      )}
    </div>
  );
}

/** A day after today, as the date box takes it. */
const tomorrow = () => addDays(todayInIndia(apiNow()), 1);

/** The chosen pincodes, unserved, scheduled for a day after today. */
function ScheduleForm(props: {
  city: string;
  pincodes: readonly string[];
  onDone: (said: string) => void;
  onBack: () => void;
}) {
  const [day, setDay] = useState(tomorrow);
  const [busy, once] = useOneAtATime();
  const [code, setCode] = useState<string | null>(null);
  const missing = useMissing({ day: day === "" ? "" : null });
  const schedule = () =>
    once(async () => {
      setCode(null);
      const answer = await areasApi.schedule(props.city, props.pincodes, day);
      if (answer.ok) props.onDone(copy.scheduled(props.pincodes.length, plainDay(day)));
      else setCode(answer.code);
    });
  const off = useContext(OffCities).off.has(props.city);
  return (
    <Fieldset className={form.group} legend={copy.scheduleTitle(props.pincodes.length, props.city)} legendLook="title">
      <Readiness city={props.city} pincodes={props.pincodes} />
      {off && <CheckWarning>{copy.switchesOn(props.city)}</CheckWarning>}
      <div className={form.fields}>
        <Field label={copy.day} error={missing.at("day")}>
          {(control) => <DatePicker {...control} label={copy.day} min={tomorrow()} value={day} onDay={setDay} />}
        </Field>
      </div>
      {code !== null && <Refusal className={shared.error} said={errorText(copy.errors, { code })} />}
      <ActionBar cancel={<BackButton onClick={props.onBack} />}>
        <Button variant="primary" busy={busy} busyLabel={copy.scheduling} onClick={missing.press(schedule)}>
          {copy.schedule}
        </Button>
      </ActionBar>
    </Fieldset>
  );
}

/** Served pincodes paused till a day, or resumed. */
function PauseForm(props: {
  pincodes: readonly string[];
  anyPaused: boolean;
  onDone: (until: string | null, said: string) => void;
  onBack: () => void;
}) {
  const words = areas.pause;
  const [day, setDay] = useState(tomorrow);
  const [busy, once] = useOneAtATime();
  const [code, setCode] = useState<string | null>(null);
  const send = (until: string | null) =>
    once(async () => {
      setCode(null);
      const answer = await areasApi.pause(props.pincodes, until);
      if (!answer.ok) {
        setCode(answer.code);
        return;
      }
      const count = props.pincodes.length;
      props.onDone(until, until === null ? words.resumed(count) : words.paused(count, plainDay(until)));
    });
  const pressed = usePressed(busy);
  const missing = useMissing({ day: day === "" ? "" : null });
  const pause = pressed("pause", () => send(day));
  return (
    <Fieldset className={form.group} legend={words.title(props.pincodes.length)} legendLook="title">
      <div className={form.fields}>
        <Field label={words.until} error={missing.at("day")}>
          {(control) => <DatePicker {...control} label={words.until} min={tomorrow()} value={day} onDay={setDay} />}
        </Field>
      </div>
      {code !== null && <Refusal className={shared.error} said={errorText(words.errors, { code })} />}
      <ActionBar
        cancel={<BackButton onClick={props.onBack} />}
        second={
          props.anyPaused && (
            <Button icon={VERBS.resume} variant="secondary" {...pressed("resume", () => send(null))}>
              {words.resume}
            </Button>
          )
        }
      >
        <Button variant="primary" busyLabel={words.pausing} {...pause} onClick={missing.press(pause.onClick)}>
          {words.pause}
        </Button>
      </ActionBar>
    </Fieldset>
  );
}

export type ChosenForm = "schedule" | "pause" | null;

/** The form the chosen bar opened, for the chosen pincodes of one city. */
export function ChosenForms(props: {
  open: ChosenForm;
  city: string;
  chosen: readonly { pincode: string; served: boolean; paused_until: string | null }[];
  onPaused: (pincodes: readonly string[], until: string | null) => void;
  onClose: (said: string | null) => void;
}) {
  const pincodes = props.chosen.map((each) => each.pincode);
  if (props.open === "schedule") {
    return (
      <ScheduleForm
        city={props.city}
        pincodes={pincodes}
        onDone={props.onClose}
        onBack={() => {
          props.onClose(null);
        }}
      />
    );
  }
  if (props.open === "pause") {
    return (
      <PauseForm
        pincodes={pincodes}
        anyPaused={props.chosen.some((each) => each.paused_until !== null)}
        onDone={(until, said) => {
          props.onPaused(pincodes, until);
          props.onClose(said);
        }}
        onBack={() => {
          props.onClose(null);
        }}
      />
    );
  }
  return null;
}
