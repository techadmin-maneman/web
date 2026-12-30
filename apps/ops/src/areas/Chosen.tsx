// Settings › Areas' chosen pincodes (./Served.tsx): the bar that serves them, stops serving them, schedules them for a
// later day, pauses them or deletes those nothing names, shown once one is chosen, and the question a change waits on,
// the launch check where it would message people waiting (docs/decisions/0221-launches-scheduled-paused-and-checked.md,
// docs/decisions/0392-rows-deleted-together-totals-and-periods.md).

import { VERBS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import {
  ChosenButton,
  ChosenPlace,
  ChosenSaid,
  deletingChosen,
  useChosenRun,
  type ChosenAction,
} from "@maneman/ui/ChosenActions";
import { Toast } from "@maneman/ui/Toast";
import { Toolbar } from "@maneman/ui/Toolbar";
import { IconButton } from "@maneman/ui/IconButton";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { errorText } from "@maneman/web-kit/refusal";
import { useState, type ReactNode } from "react";
import type { ServedPincode } from "../api.ts";
import { areas } from "../content/areas.ts";
import { CheckPanel } from "@maneman/ui/CheckPanel";
import { useAccess } from "../lib/access.ts";
import { useSaid } from "../lib/said.ts";
import { LaunchCheck } from "./ServedParts.tsx";
import { ChosenForms, type ChosenForm } from "./Launches.tsx";
import type { AreaSaves } from "./useAreaSaves.ts";
import { areasApi } from "./areas-api.ts";
import { typeLook } from "@maneman/ui/type";
import styles from "./served.module.css";

const copy = areas.served.chosen;

/** The chosen bar's count and Clear, which a choice from beneath the list takes the focus to. */
export const CHOSEN_LINE = "area-chosen";

/** The bar's buttons: Schedule for pincodes not served yet, Pause for those served, each where the person may. */
function ChosenButtons(props: {
  readonly chosen: readonly ServedPincode[];
  readonly busy: boolean;
  readonly onServe: () => void;
  readonly onStop: () => void;
  readonly onOpen: (form: ChosenForm) => void;
  readonly children: ReactNode;
}) {
  const access = useAccess();
  const offers = [
    {
      form: "schedule",
      words: areas.launches.schedule,
      icon: undefined,
      shown: props.chosen.some((each) => !each.served),
    },
    {
      form: "pause",
      words: areas.pause.pause,
      icon: VERBS.pause,
      shown: props.chosen.some((each) => each.served),
    },
  ] as const;
  const may = { schedule: "POST /api/pincode-launches", pause: "POST /api/service-area/pause" } as const;
  return (
    <span className={styles.chosenButtons}>
      <Button icon={VERBS.serve} variant="secondary" size="small" onClick={props.onServe}>
        {copy.serve}
      </Button>
      <Button icon={VERBS.stopServing} variant="secondary" size="small" busy={props.busy} onClick={props.onStop}>
        {copy.stop}
      </Button>
      {offers
        .filter((each) => each.shown && access.mayCall(may[each.form]))
        .map((each) => (
          <Button
            key={each.form}
            icon={each.icon}
            words={each.icon === undefined}
            variant="secondary"
            size="small"
            onClick={() => {
              props.onOpen(each.form);
            }}
          >
            {each.words}
          </Button>
        ))}
      {props.children}
    </span>
  );
}

interface ChosenBarProps {
  readonly city: string;
  readonly chosen: readonly ServedPincode[];
  /** `note`, beneath the question: what stopping leaves in place. */
  readonly onServe: (served: boolean, note?: string) => void;
  readonly onPaused: (pincodes: readonly string[], until: string | null) => void;
  readonly onClear: () => void;
}

const pinOf = (each: ServedPincode) => each.pincode;

/** Those that we do not go to and nothing names are deleted one by one, as from each one's drawer. */
const DELETING: ChosenAction<ServedPincode> = {
  ...deletingChosen(pinOf),
  reaches: (each) => each.deletable && !each.served,
  send: (each) => areasApi.deletePincode(each.pincode),
  refusal: (code) => errorText(areas.served.deleteErrors, { code }),
};

/**
 * The bar while pincodes are chosen, unless a change waits on its question (`asking`); and what deleting several came
 * to, which is said here once the bar has gone with them. A choice outlasts a search here, so Delete, which nothing
 * undoes, reaches only those on screen.
 */
export function ChosenPincodes(
  props: ChosenBarProps & {
    readonly asking: boolean;
    /** The pincodes on screen, of the city's. */
    readonly shown: readonly ServedPincode[];
    /** Those deleted, to take off the list and out of what is chosen. */
    readonly onDeleted: (pincodes: readonly string[]) => void;
  },
) {
  const { asking, shown, onDeleted, ...bar } = props;
  const mayDelete = useAccess().mayCall("DELETE /api/pincodes/{pin}");
  const { busy, said, run } = useChosenRun(pinOf, onDeleted);
  const rows = mayDelete ? props.chosen.filter((each) => DELETING.reaches(each) && shown.includes(each)) : [];
  return (
    <ChosenPlace count={props.chosen.length}>
      {props.chosen.length > 0 && !asking && (
        <ChosenBar {...bar}>
          <ChosenButton action={DELETING} rows={rows} busy={busy} onSend={() => void run(DELETING, rows)} />
        </ChosenBar>
      )}
      <ChosenSaid said={said} count={props.chosen.length} />
    </ChosenPlace>
  );
}

function ChosenBar(props: ChosenBarProps & { readonly children: ReactNode }) {
  const [open, setOpen] = useState<ChosenForm>(null);
  const [said, say] = useSaid();
  const [busy, once] = useOneAtATime();
  const count = props.chosen.length;

  const stop = () =>
    once(async () => {
      const answer = await areasApi.stopImpact(props.chosen.map((each) => each.pincode));
      props.onServe(false, answer.ok ? copy.stopLeaves(answer.body.visits, answer.body.clients) : "");
    });

  if (open !== null) {
    return (
      <ChosenForms
        open={open}
        city={props.city}
        chosen={props.chosen}
        onPaused={props.onPaused}
        onClose={(done) => {
          // Left for another while it was sent, it closes nothing.
          setOpen((now) => (now === open ? null : now));
          say(done);
        }}
      />
    );
  }
  return (
    <Toolbar label={copy.count(count)} className={styles.chosen}>
      <span className={styles.countLine} id={CHOSEN_LINE}>
        <span className={typeLook("body", styles.count)}>{copy.count(count)}</span>
        <IconButton size="small" d={VERBS.close} label={copy.clear} onClick={props.onClear} />
      </span>
      <ChosenButtons
        chosen={props.chosen}
        busy={busy}
        onServe={() => {
          props.onServe(true);
        }}
        onStop={() => void stop()}
        onOpen={setOpen}
      >
        {props.children}
      </ChosenButtons>
      {said !== null && <Toast key={said.nth}>{said.words}</Toast>}
    </Toolbar>
  );
}

/** What a change waits on: who serving would message, or the bar's question; either says a city it switches on. */
export function AskingCheck({ saves }: { readonly saves: AreaSaves }) {
  const { asking, busy, refused } = saves;
  if (asking === null) return null;
  const sent = {
    busy,
    refused,
    onSend: () => void saves.send(asking.changes, asking),
  };
  if (asking.launching.length > 0) {
    return (
      <LaunchCheck
        launching={asking.launching}
        inCities={asking.inCities}
        switching={asking.switching}
        onCancel={saves.cancel}
        {...sent}
      />
    );
  }
  const question = asking.question === null ? {} : { question: asking.question };
  if (asking.changes.every((each) => !each.served)) {
    return <CheckPanel act="area.stop" {...question} onBack={saves.cancel} {...sent} />;
  }
  return (
    <CheckPanel
      act="area.serve"
      {...question}
      warnings={asking.switching.map(areas.launch.switchesOn)}
      onBack={saves.cancel}
      {...sent}
    />
  );
}
