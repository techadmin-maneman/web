// The events calendar on the Supply plan (docs/decisions/0182-the-events-calendar.md): the events still to end, each
// taken off with a press, and one added with its city, its days and how much it lifts or drops demand.

import { VERBS } from "@maneman/brand/action-icons";
import { CancelButton } from "@maneman/ui/CancelButton";
import { classes } from "@maneman/ui/classes";
import { DrawerButton } from "@maneman/ui/DrawerButton";
import { Toast } from "@maneman/ui/Toast";
import type { Success } from "@maneman/web-kit/api";
import { Panel } from "@maneman/ui/Panel";
import { Button } from "@maneman/ui/Button";
import { DateRangeField } from "@maneman/ui/DateRange";
import { Field, Fieldset, Select, TextInput } from "@maneman/ui/Field";
import { EmptyState } from "@maneman/ui/EmptyState";
import { columnWidth, type ColumnWidth, FIGURE, RowHead, Table } from "@maneman/ui/Table";
import { sayKept } from "@maneman/ui/one-undo";
import { boxError, errorText, type Failure } from "@maneman/web-kit/refusal";
import { useRef, useState } from "react";
import type { paths } from "../api-schema.ts";
import form from "@maneman/ui/forms.module.css";
import { supplyPlan } from "../content/supply-plan.ts";
import { useAccess } from "../lib/access.ts";
import { undoOf } from "../lib/put-back.ts";
import { goOnFrom } from "../lib/go-on-from.ts";
import { useIsPhone } from "../lib/media.ts";
import { useSaid } from "../lib/said.ts";
import { dotted } from "@maneman/web-kit/kept-whole";
import { ViewRows } from "@maneman/ui/ListRow";
import { Refused, RefusedPress } from "@maneman/ui/Refusal";
import { ActionBar } from "@maneman/ui/ActionBar";
import { useMissing } from "@maneman/ui/useMissing";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { supplyPlanApi } from "./supply-plan-api.ts";

export type Calendar = Success<paths["/api/demand-events"]["get"]>;

const copy = supplyPlan.events;

type DemandEvent = Calendar["events"][number];

/** The events' columns by what each holds: the event, its city, its days, the change, and its buttons. */
const WIDTHS: readonly (ColumnWidth | undefined)[] = [undefined, "short", "amount", "count", "fit"];

const EMPTY = { name: "", city: "", startsOn: "", endsOn: "", percent: "" };

/** An event's boxes, by the names the API refuses them by. */
const EVENT_BOXES = ["name", "city", "starts_on", "ends_on", "uplift_percent"];

function DemandEntry(props: {
  label: string;
  value: string;
  type?: string;
  wide?: boolean;
  onChange: (text: string) => void;
  error: string | null;
}) {
  return (
    <Field label={props.label} className={classes(form.field, props.wide && form.wide)} error={props.error}>
      {(control) => (
        <TextInput
          {...control}
          type={props.type ?? "text"}
          maxLength={80}
          value={props.value}
          onChange={(event) => {
            props.onChange(event.target.value);
          }}
        />
      )}
    </Field>
  );
}

/** The city an event is for, or every one. */
function CityPick(props: {
  cities: readonly string[];
  city: string;
  onCity: (city: string) => void;
  error: string | null;
}) {
  return (
    <Field label={copy.city} className={form.field} error={props.error}>
      {(control) => (
        <Select
          {...control}
          width="choice"
          value={props.city}
          onChange={(event) => {
            props.onCity(event.target.value);
          }}
        >
          <option value="">{supplyPlan.everyCity}</option>
          {props.cities.map((each) => (
            <option key={each} value={each}>
              {each}
            </option>
          ))}
        </Select>
      )}
    </Field>
  );
}

/**
 * An event added: its name, its city or every city, its days, and how much it changes demand; a refusal said in the
 * drawer it is added in, beside the box it names.
 */
function AddEvent({ cities, onAdded }: { cities: readonly string[]; onAdded: (calendar: Calendar) => void }) {
  const [draft, setDraft] = useState(EMPTY);
  const [failure, setFailure] = useState<Failure | null>(null);
  const edit = (field: keyof typeof EMPTY) => (text: string) => {
    setDraft((was) => ({ ...was, [field]: text }));
  };
  const percent = Number(draft.percent);
  const missing = useMissing(
    {
      name: draft.name.trim() === "" ? "" : null,
      days: draft.startsOn === "" || draft.endsOn === "" ? "" : null,
      uplift_percent: draft.percent.trim() === "" || !Number.isInteger(percent) ? "" : null,
    },
    (box) => boxError(copy.errors, failure, box),
  );
  const [busy, once] = useOneAtATime();
  const add = async () => {
    setFailure(null);
    const answer = await supplyPlanApi.addDemandEvent({
      name: draft.name.trim(),
      city: draft.city === "" ? null : draft.city,
      starts_on: draft.startsOn,
      ends_on: draft.endsOn,
      uplift_percent: percent,
    });
    if (!answer.ok) {
      setFailure({ code: answer.code, fields: answer.fields });
      return;
    }
    onAdded(answer.body);
  };
  return (
    <div className={form.group}>
      <Fieldset className={form.fields} legend={copy.add} legendLook="hidden" disabled={busy}>
        <DemandEntry wide label={copy.name} value={draft.name} onChange={edit("name")} error={missing.at("name")} />
        <DateRangeField
          className={form.field}
          range={{ from: draft.startsOn, to: draft.endsOn }}
          error={missing.at("days") ?? missing.at("starts_on") ?? missing.at("ends_on")}
          onRange={({ from, to }) => {
            setDraft((was) => ({ ...was, startsOn: from, endsOn: to }));
          }}
        />
        <CityPick cities={cities} city={draft.city} onCity={edit("city")} error={missing.at("city")} />
        <DemandEntry
          label={copy.percent}
          type="number"
          value={draft.percent}
          onChange={edit("percent")}
          error={missing.at("uplift_percent")}
        />
      </Fieldset>
      <Refused errors={copy.errors} failed={failure} boxes={EVENT_BOXES} />
      <ActionBar cancel={<CancelButton />}>
        <Button variant="primary" busy={busy} onClick={missing.press(() => once(add))}>
          {copy.save}
        </Button>
      </ActionBar>
    </div>
  );
}

interface Taken {
  readonly mayRemove: boolean;
  readonly onRemoved: (calendar: Calendar) => void;
}

/** Takes an event off with a press, for those who may. */
function RemoveEvent({ event, mayRemove, onRemoved }: Taken & { readonly event: DemandEvent }) {
  const [failure, setFailure] = useState<Failure | null>(null);
  const [busy, once] = useOneAtATime();
  if (!mayRemove) return null;
  const remove = () =>
    once(async () => {
      setFailure(null);
      const gone = sayKept(event.name, copy.removed);
      const answer = await supplyPlanApi.removeDemandEvent(event.id);
      if (answer.ok) {
        onRemoved(answer.body);
        const isIn = ({ events }: Calendar) => events.some(({ id }) => id === event.id);
        gone(undoOf(() => supplyPlanApi.restoreDemandEvent(event.id), supplyPlanApi.demandEvents, isIn));
      } else setFailure({ code: answer.code, fields: answer.fields });
    });
  return (
    <>
      <Button
        icon={VERBS.delete}
        variant="secondary"
        size="small"
        busy={busy}
        aria-label={copy.remove(event.name)}
        onClick={() => void remove()}
      >
        {copy.removeShort}
      </Button>
      {failure !== null && (
        <RefusedPress row={event.name} said={errorText(copy.errors, failure)} again={() => void remove()} />
      )}
    </>
  );
}

const daysOf = (event: DemandEvent) => copy.days(event.starts_on, event.ends_on);
const cityOf = (event: DemandEvent) => event.city ?? supplyPlan.everyCity;

function EventsTable({ events, ...taken }: Taken & { readonly events: readonly DemandEvent[] }) {
  return (
    <Table controls>
      <thead>
        <tr>
          {copy.columns.map((column, at) => (
            <th key={column} scope="col" className={columnWidth(WIDTHS[at])}>
              {column}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {events.map((event) => (
          <EventRow key={event.id} event={event} {...taken} />
        ))}
      </tbody>
    </Table>
  );
}

function PhoneEvents({ events, ...taken }: Taken & { readonly events: readonly DemandEvent[] }) {
  return (
    <ViewRows
      rows={events}
      label={copy.title}
      row={(event) => ({
        key: event.id,
        title: event.name,
        meta: dotted(cityOf(event), daysOf(event), copy.change(event.uplift_percent)),
        ...(taken.mayRemove ? { action: <RemoveEvent event={event} {...taken} /> } : {}),
      })}
    />
  );
}

function EventRow({ event, ...taken }: Taken & { readonly event: DemandEvent }) {
  return (
    <tr>
      <RowHead>{event.name}</RowHead>
      <td>{cityOf(event)}</td>
      <td>{daysOf(event)}</td>
      <td className={FIGURE}>{copy.change(event.uplift_percent)}</td>
      <td>
        <RemoveEvent event={event} {...taken} />
      </td>
    </tr>
  );
}

export function EventsPanel(props: {
  readonly calendar: Calendar;
  /** The calendar as a change here left it. */
  readonly onCalendar: (calendar: Calendar) => void;
}) {
  const { calendar: demand, onCalendar } = props;
  const access = useAccess();
  const Events = useIsPhone() ? PhoneEvents : EventsTable;
  const [said, say] = useSaid();
  const heading = useRef<HTMLHeadingElement>(null);
  // Its row goes, the button with it: the keyboard goes on to the title.
  const removed = (calendar: Calendar) => {
    onCalendar(calendar);
    say(null);
    goOnFrom(() => heading.current);
  };
  const mayRemove = access.mayCall("POST /api/demand-events/{id}/remove");
  // Added in a drawer from the panel's head, as the redesign draws it; it closes once the event is on the list.
  const adding = access.mayCall("POST /api/demand-events") && (
    <DrawerButton size="small" icon={VERBS.add} label={copy.add}>
      {(close) => (
        <AddEvent
          cities={demand.cities}
          onAdded={(calendar) => {
            onCalendar(calendar);
            say(copy.added);
            close();
          }}
        />
      )}
    </DrawerButton>
  );
  return (
    <Panel titleId="plan-events" title={copy.title} actions={adding} headingRef={heading}>
      {demand.events.length === 0 ? (
        <EmptyState look="panel" line={copy.none} />
      ) : (
        <Events events={demand.events} mayRemove={mayRemove} onRemoved={removed} />
      )}
      {said !== null && <Toast key={said.nth}>{said.words}</Toast>}
    </Panel>
  );
}
