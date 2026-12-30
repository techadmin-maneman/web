// Blackout days: the days no visit is offered (docs/decisions/0088-every-policy-in-the-console.md). The API keeps a row
// a day; the list runs together the days one press added, each run naming who added it. Closing a day moves nothing
// booked on it, so the visits it would strand are counted beneath the boxes as the days are typed, before anything is
// sent, and each run links to the board to move them. A run is reopened from its line, with Undo; several, asked once.

import { plainDay } from "@maneman/web-kit/plain-date";
import { VERBS } from "@maneman/brand/action-icons";
import { ChosenActions, ChooseLine, useChoosing, type ChosenAction, type Choosing } from "@maneman/ui/ChosenActions";
import { EmptyState } from "@maneman/ui/EmptyState";
import { isBlackoutReason } from "@rules/policy/blackouts.ts";
import { CheckWarning } from "@maneman/ui/CheckPanel";
import { DateRangeField } from "@maneman/ui/DateRange";
import { Field, Select, TextInput } from "@maneman/ui/Field";
import { Panel } from "@maneman/ui/Panel";
import { say } from "@maneman/ui/say";
import { SAID } from "@maneman/ui/words";
import { useLoad, valueOfLoad } from "@maneman/ui/useLoad";
import { addDays, longDate } from "@maneman/web-kit/dates";
import { errorText } from "@maneman/web-kit/refusal";
import { useEffect, useState } from "react";
import { type Blackout } from "../api.ts";
import { OpsButtonLink } from "../frame/Shell.tsx";
import { settings } from "../content/settings.ts";
import { useAccess } from "../lib/access.ts";
import { useIsPhone } from "../lib/media.ts";
import { useTakeOff } from "../lib/take-off.tsx";
import { whoWords } from "../lib/who.ts";
import { dispatchPath } from "../route.ts";
import { PanelWaits, WaitingAction } from "../lib/PanelWaits.tsx";
import { typeLook } from "@maneman/ui/type";
import form from "@maneman/ui/forms.module.css";
import { AddForm } from "@maneman/ui/AddForm";
import { Button } from "@maneman/ui/Button";
import { usePressed, type Pressed } from "@maneman/ui/usePressed";
import { settingsApi } from "./settings-api.ts";
import { DrawerButton } from "@maneman/ui/DrawerButton";
import { PageActions } from "../frame/PageHead.tsx";

const copy = settings.blackouts;

/** Days that follow one another for the same reason, added by the same person at the same moment. */
interface Period {
  readonly from: string;
  readonly to: string;
  /** The one city it is closed in; null for every city. */
  readonly city: string | null;
  readonly reason: string;
  readonly setBy: string | null;
  readonly setAt: string | null;
  readonly booked: number;
}

/** Whether a day carries on a run: the next day, for the same reason, added by the same press. */
const carriesOn = (period: Period, day: Blackout): boolean =>
  addDays(period.to, 1) === day.date &&
  period.city === day.city &&
  period.reason === day.reason &&
  period.setBy === day.set_by &&
  period.setAt === day.set_at;

/** The days, run together where one carries on another. */
function periodsOf(days: readonly Blackout[]): Period[] {
  const periods: Period[] = [];
  for (const day of days) {
    const last = periods.at(-1);
    if (last !== undefined && carriesOn(last, day)) {
      periods[periods.length - 1] = { ...last, to: day.date, booked: last.booked + day.booked };
    } else {
      periods.push({
        from: day.date,
        to: day.date,
        city: day.city,
        reason: day.reason,
        setBy: day.set_by,
        setAt: day.set_at,
        booked: day.booked,
      });
    }
  }
  return periods;
}

const periodWords = (period: { from: string; to: string }) =>
  period.from === period.to ? plainDay(period.from) : copy.period(period.from, period.to);

/** Who added a run of days and when, where it was recorded. */
function setLine(period: Period): string | null {
  if (period.setBy === null || period.setAt === null) return null;
  return copy.setBy(whoWords(period.setBy), longDate(period.setAt));
}

/** A city of "" is every city. */
type Draft = { readonly from: string; readonly to: string; readonly city: string; readonly reason: string };

const EMPTY: Draft = { from: "", to: "", city: "", reason: "" };

/** The days a draft or a run names, as the API takes them: no city for every city. */
const periodOf = (period: { from: string; to: string; city: string | null }) => ({
  from: period.from,
  to: period.to,
  ...(period.city === null || period.city === "" ? {} : { city: period.city }),
});

/** The days, the city and the reason, as ops type them. */
function DraftBoxes(props: {
  draft: Draft;
  today: string;
  cities: readonly string[];
  onEdit: (change: Partial<Draft>) => void;
}) {
  const { draft, today, cities, onEdit } = props;
  return (
    <div className={form.fields}>
      <DateRangeField
        className={form.field}
        boxes={["days", "from", "to"]}
        presets={false}
        min={today}
        range={{ from: draft.from, to: draft.to }}
        onRange={onEdit}
      />
      <Field label={copy.city} className={form.field} box="city">
        {(control) => (
          <Select
            {...control}
            width="date"
            value={draft.city}
            onChange={(event) => {
              onEdit({ city: event.target.value });
            }}
          >
            <option value="">{copy.everyCity}</option>
            {cities.map((city) => (
              <option key={city} value={city}>
                {city}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Field
        label={copy.reason}
        className={form.field}
        box="reason"
        error={draft.reason.trim() === "" || isBlackoutReason(draft.reason.trim()) ? undefined : copy.errors.reason}
      >
        {(control) => (
          <TextInput
            {...control}
            width="area"
            maxLength={60}
            value={draft.reason}
            onChange={(event) => {
              onEdit({ reason: event.target.value });
            }}
          />
        )}
      </Field>
    </div>
  );
}

/** The visits the days would leave booked, counted once both days are typed; null where they could not be. */
function useStranded({ from, to, city }: Draft): number | null {
  const [booked, setBooked] = useState<number | null>(0);
  const named = from !== "" && to !== "" && from <= to;
  useEffect(() => {
    if (!named) return;
    let current = true;
    void settingsApi.blackoutsBooked(periodOf({ from, to, city })).then((answer) => {
      if (current) setBooked(answer.ok ? answer.body.booked : null);
    });
    return () => {
      current = false;
    };
  }, [named, from, to, city]);
  return named ? booked : 0;
}

function CloseDays(props: {
  today: string;
  cities: readonly string[];
  onAdded: (days: readonly Blackout[]) => void;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const booked = useStranded(draft);
  const edit = (change: Partial<Draft>) => {
    setDraft({ ...draft, ...change });
  };
  return (
    <AddForm
      asks="changing"
      title={copy.formTitle}
      words={copy}
      errors={copy.errors}
      boxes={["days", "from", "to", "city", "reason"]}
      missing={draft.from === "" || draft.to === "" ? "days" : null}
      send={() => settingsApi.addBlackouts({ ...periodOf(draft), reason: draft.reason.trim() })}
      onAdded={(body) => {
        props.onAdded(body.blackouts);
      }}
      onCancel={props.onCancel}
    >
      <DraftBoxes draft={draft} today={props.today} cities={props.cities} onEdit={edit} />
      {booked !== 0 && <CheckWarning>{booked === null ? copy.uncounted : copy.stranded(booked)}</CheckWarning>}
    </AddForm>
  );
}

const keyOf = (period: Period) => `${period.city ?? ""}/${period.from}`;

const within = (day: Blackout, period: Period) =>
  day.city === period.city && day.date >= period.from && day.date <= period.to;

/** The runs chosen are reopened one by one, each the same change as its own button's; at a desk. */
function useReopening(onReopened: (periods: readonly Period[]) => void): readonly ChosenAction<Period>[] {
  const access = useAccess();
  if (useIsPhone() || !access.mayCall("POST /api/blackouts/remove")) return [];
  return [
    {
      icon: VERBS.restore,
      tone: "danger",
      ...copy.reopeningSeveral,
      ask: (periods) => copy.reopeningSeveral.ask(periods.map(periodWords)),
      reaches: () => true,
      send: (period) => settingsApi.removeBlackouts(periodOf(period)),
      refusal: (code) => errorText(copy.errors, { code }),
      onDone: onReopened,
    },
  ];
}

interface PeriodRowProps {
  readonly period: Period;
  readonly choosing: Choosing<Period>;
  /** The press that offers the days again; null where the person's access does not let them. */
  readonly reopening: Pressed | null;
  /** Whether it lets them open the dispatch board, where the visits still booked on the days are moved. */
  readonly mayShow: boolean;
}

function PeriodRow({ period, choosing, reopening, mayShow }: PeriodRowProps) {
  const words = periodWords(period);
  const shows = period.booked > 0 && mayShow;
  const closedBy = setLine(period);
  return (
    <li className={form.rule}>
      <ChooseLine choosing={choosing} row={period} name={copy.named(words, period.city ?? copy.everyCity)}>
        <p className={typeLook("section", form.period)}>
          {words} · {period.city ?? copy.everyCity} · {period.reason}
        </p>
        {closedBy !== null && <p className={typeLook("secondary", form.set)}>{closedBy}</p>}
        {period.booked > 0 && <CheckWarning>{copy.booked(period.booked)}</CheckWarning>}
        {(shows || reopening !== null) && (
          <div className={form.actions}>
            {shows && (
              <OpsButtonLink
                variant="secondary"
                size="small"
                icon={VERBS.goTo}
                to={dispatchPath({ from: period.from })}
                aria-label={copy.showLabel(words)}
              >
                {copy.show}
              </OpsButtonLink>
            )}
            {reopening !== null && (
              <Button
                variant="secondary"
                tone="danger"
                size="small"
                icon={VERBS.restore}
                aria-label={copy.reopening.label(words)}
                {...reopening}
              >
                {copy.reopening.open}
              </Button>
            )}
          </div>
        )}
      </ChooseLine>
    </li>
  );
}

/** The runs of closed days, several reopened together where they are chosen. */
function Periods(props: {
  days: readonly Blackout[];
  mayRemove: boolean;
  mayShow: boolean;
  /** One run reopened from its own button: the days as they now stand. */
  onChanged: (days: readonly Blackout[]) => void;
  /** Several reopened together. */
  onReopened: (periods: readonly Period[]) => void;
}) {
  const periods = periodsOf(props.days);
  const choosing = useChoosing(periods, keyOf, useReopening(props.onReopened));
  const { busy, take, refusal } = useTakeOff(copy.errors);
  const pressed = usePressed(busy);
  const reopen = (period: Period) => {
    take({
      name: copy.named(periodWords(period), period.city ?? copy.everyCity),
      send: () => settingsApi.removeBlackouts(periodOf(period)),
      took: ({ undo }) => undo,
      putBack: settingsApi.restoreBlackouts,
      read: settingsApi.blackouts,
      isOn: ({ blackouts }) => blackouts.some((day) => within(day, period) && day.reason === period.reason),
      shows: ({ blackouts }) => {
        props.onChanged(blackouts);
      },
    });
  };
  return (
    <>
      {refusal}
      <ChosenActions choosing={choosing} />
      {periods.length === 0 ? (
        <EmptyState look="panel" line={copy.none} />
      ) : (
        <ul className={form.rules} data-table="">
          {periods.map((period) => (
            <PeriodRow
              key={keyOf(period)}
              period={period}
              choosing={choosing}
              reopening={
                props.mayRemove
                  ? pressed(keyOf(period), () => {
                      reopen(period);
                    })
                  : null
              }
              mayShow={props.mayShow}
            />
          ))}
        </ul>
      )}
    </>
  );
}

export function Blackouts() {
  const [loaded, retry, setClosed] = useLoad(settingsApi.blackouts);
  const closed = valueOfLoad(loaded);
  const access = useAccess();
  const mayAdd = access.mayCall("POST /api/blackouts");
  const mayRemove = access.mayCall("POST /api/blackouts/remove");
  const mayShow = access.mayCall("GET /api/dispatch");

  if (closed === null) {
    return (
      <Panel titleId="blackouts" title={copy.title}>
        <WaitingAction loaded={loaded} label={copy.formTitle} may={mayAdd} />
        {loaded.state !== "loaded" && <PanelWaits loaded={loaded} onRetry={retry} />}
      </Panel>
    );
  }
  const changed = (blackouts: readonly Blackout[]) => {
    setClosed((now) => ({ ...now, blackouts: [...blackouts] }));
  };

  return (
    <Panel titleId="blackouts" title={copy.title}>
      {mayAdd && (
        <PageActions>
          <DrawerButton variant="primary" label={copy.formTitle}>
            {(close) => (
              <CloseDays
                today={closed.today}
                cities={closed.cities}
                onAdded={(next) => {
                  changed(next);
                  close();
                  say({ words: SAID.added });
                }}
                onCancel={close}
              />
            )}
          </DrawerButton>
        </PageActions>
      )}
      <Periods
        days={closed.blackouts}
        mayRemove={mayRemove}
        mayShow={mayShow}
        onChanged={changed}
        onReopened={(reopened) => {
          setClosed((now) => ({
            ...now,
            blackouts: now.blackouts.filter((day) => !reopened.some((period) => within(day, period))),
          }));
        }}
      />
    </Panel>
  );
}
