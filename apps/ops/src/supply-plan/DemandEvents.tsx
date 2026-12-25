// The events calendar on the Supply plan (docs/decisions/0182-the-events-calendar.md): the events still to end, each
// taken off with a press, and one added with its city, its days and how much it lifts or drops demand.

import { plainRange } from "@maneman/web-kit/plain-date";
import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { classes } from "@maneman/ui/classes";
import { DrawerButton } from "@maneman/ui/DrawerButton";
import { Toast } from "@maneman/ui/Toast";
import type { Success } from "@maneman/web-kit/api";
import { Panel } from "@maneman/ui/Panel";
import { Button } from "@maneman/ui/Button";
import { DateRangeField } from "@maneman/ui/DateRange";
import { Field, Fieldset, Select, TextInput } from "@maneman/ui/Field";
import { EmptyState } from "@maneman/ui/EmptyState";
import { columnWidth, type ColumnWidth, FIGURE, Table } from "@maneman/ui/Table";
import { boxError, type Failure } from "@maneman/web-kit/refusal";
import { useRef, useState } from "react";
import type { paths } from "../api-schema.ts";
import form from "@maneman/ui/forms.module.css";
import { supplyPlan } from "../content/supply-plan.ts";
import { useAccess } from "../lib/access.ts";
import { goOnFrom } from "../lib/go-on-from.ts";
import { useIsPhone } from "../lib/media.ts";
import { useSaid } from "../lib/said.ts";
import { dotted } from "@maneman/web-kit/kept-whole";
import { ViewRows } from "@maneman/ui/ListRow";
import { FormRefusal } from "@maneman/ui/Refusal";
import { RowHead } from "@maneman/ui/RowHead";
import { FormActions } from "@maneman/ui/FormActions";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { supplyPlanApi } from "./supply-plan-api.ts";

export type Calendar = Success<paths["/api/demand-events"]["get"]>;

type Answer =
  | { readonly ok: true; readonly body: Calendar }
  | { readonly ok: false; readonly code: string; readonly fields: readonly string[] };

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
function AddEvent({ cities, onAnswer }: { cities: readonly string[]; onAnswer: (answer: Answer) => boolean }) {
  const [draft, setDraft] = useState(EMPTY);
  const [failure, setFailure] = useState<Failure | null>(null);
  const refused = (box: string) => boxError(copy.errors, failure, box);
  const edit = (field: keyof typeof EMPTY) => (text: string) => {
    setDraft((was) => ({ ...was, [field]: text }));
  };
  const percent = Number(draft.percent);
  const ready =
    draft.name.trim() !== "" &&
    draft.startsOn !== "" &&
    draft.endsOn !== "" &&
    draft.percent.trim() !== "" &&
    Number.isInteger(percent);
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
    if (onAnswer(answer)) setDraft(EMPTY);
  };
  return (
    <div className={form.group}>
      <Fieldset className={form.fields} legend={copy.add} legendLook="hidden" disabled={busy}>
        <DemandEntry wide label={copy.name} value={draft.name} onChange={edit("name")} error={refused("name")} />
        <DateRangeField
          className={form.field}
          range={{ from: draft.startsOn, to: draft.endsOn }}
          error={refused("starts_on") ?? refused("ends_on")}
          onRange={({ from, to }) => {
            setDraft((was) => ({ ...was, startsOn: from, endsOn: to }));
          }}
        />
        <CityPick cities={cities} city={draft.city} onCity={edit("city")} error={refused("city")} />
        <DemandEntry
          label={copy.percent}
          type="number"
          value={draft.percent}
          onChange={edit("percent")}
          error={refused("uplift_percent")}
        />
      </Fieldset>
      <FormActions>
        <Button
          icon={ACTION_ICONS.check}
          variant="primary"
          size="small"
          busy={busy}
          disabled={!ready}
          onClick={() => void once(add)}
        >
          {copy.save}
        </Button>
      </FormActions>
      <FormRefusal className={form.error} errors={copy.errors} failure={failure} boxes={EVENT_BOXES} />
    </div>
  );
}

interface Taken {
  readonly mayRemove: boolean;
  readonly onAnswer: (answer: Answer) => boolean;
}

/** Takes an event off with a press, for those who may. */
const RemoveEvent = ({ event, mayRemove, onAnswer }: Taken & { readonly event: DemandEvent }) =>
  mayRemove && (
    <Button
      icon={ACTION_ICONS.trash}
      variant="secondary"
      size="small"
      aria-label={copy.remove(event.name)}
      onClick={() => void supplyPlanApi.removeDemandEvent(event.id).then(onAnswer)}
    >
      {copy.removeShort}
    </Button>
  );

const daysOf = (event: DemandEvent) => copy.days(...plainRange(event.starts_on, event.ends_on));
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
  const [failure, setFailure] = useState<Failure | null>(null);
  const answered = (words: string) => (answer: Answer) => {
    if (!answer.ok) {
      setFailure({ code: answer.code, fields: answer.fields });
      say(null);
      return false;
    }
    onCalendar(answer.body);
    say(words);
    setFailure(null);
    return true;
  };
  const heading = useRef<HTMLHeadingElement>(null);
  // Its row goes, the button with it: the keyboard goes on to the title.
  const removed = (answer: Answer) => {
    const gone = answered(copy.removed)(answer);
    if (gone) goOnFrom(() => heading.current);
    return gone;
  };
  const mayRemove = access.mayCall("POST /api/demand-events/{id}/remove");
  // Added in a drawer from the panel's head, as the redesign draws it; it closes once the event is on the list.
  const adding = access.mayCall("POST /api/demand-events") && (
    <DrawerButton icon={ACTION_ICONS.plus} label={copy.add}>
      {(close) => (
        <AddEvent
          cities={demand.cities}
          onAnswer={(answer) => {
            const added = answered(copy.added)(answer);
            if (added) close();
            return added;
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
        <Events events={demand.events} mayRemove={mayRemove} onAnswer={removed} />
      )}
      {said !== null && <Toast key={said.nth}>{said.words}</Toast>}
      <FormRefusal className={form.error} errors={copy.errors} failure={failure} boxes={EVENT_BOXES} />
    </Panel>
  );
}
