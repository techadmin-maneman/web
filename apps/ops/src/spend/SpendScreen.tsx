// Growth · Spend (docs/decisions/0150-spend.md, amended by 0288): a day's spend, for a city or national, by channel,
// Google's and Meta's included, typed or imported from an ad account's CSV; a society activation's costs come with it
// from Campaign links. The figures read only these rows. An entry is added whole, and taken off rather than changed.

import { Button } from "@maneman/ui/Button";
import { VERBS } from "@maneman/brand/action-icons";
import { useMissing } from "@maneman/ui/useMissing";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { CancelButton } from "@maneman/ui/CancelButton";
import { ActionBar } from "@maneman/ui/ActionBar";
import { DatePicker } from "@maneman/ui/DatePicker";
import { Field, SelectField, TextField } from "@maneman/ui/Field";
import { Panel } from "@maneman/ui/Panel";
import { Toast } from "@maneman/ui/Toast";
import { sayKept } from "@maneman/ui/one-undo";
import { say } from "@maneman/ui/say";
import { SAID } from "@maneman/ui/words";
import { useLoad, valueOfLoad } from "@maneman/ui/useLoad";
import { channelNamed } from "@rules/policy/channels.ts";
import { paiseFromRupees } from "@maneman/web-kit/money";
import { boxError, errorText, type Failure } from "@maneman/web-kit/refusal";
import { useRef, useState } from "react";
import { spend as copy } from "../content/spend.ts";
import { useAccess } from "../lib/access.ts";
import { undoOf } from "../lib/put-back.ts";
import { PanelWaits, WaitingAction } from "../lib/PanelWaits.tsx";
import { Refused, RefusedPress } from "@maneman/ui/Refusal";
import { spendApi, type SpendChannel, type SpendEntry, type SpendList } from "./spend-api.ts";
import { SpendImport } from "./SpendImport.tsx";
import { dayOf, entryName, SpendFilters, SpendTable } from "./SpendTable.tsx";
import form from "@maneman/ui/forms.module.css";
import { classes } from "@maneman/ui/classes";
import { DrawerButton } from "@maneman/ui/DrawerButton";
import { PageActions } from "../frame/PageHead.tsx";

/** The boxes of an entry, by the names the API refuses them by. */
const SPEND_BOXES = ["day", "city", "channel", "campaign", "amount", "note"];

/** Whole rupees, one or more, as typed. */
const isRupees = (typed: string): boolean => /^\d+$/.test(typed.trim()) && Number(typed) >= 1;

/** What a spend line holds as it is typed. */
interface Draft {
  readonly day: string;
  readonly city: string;
  readonly channel: SpendChannel;
  readonly campaign: string;
  readonly amount: string;
  readonly note: string;
}

/** The drawer's boxes, one under another. */
function SpendFields(props: {
  list: SpendList;
  draft: Draft;
  onDraft: (change: Partial<Draft>) => void;
  refused: (box: string) => string | null;
}) {
  const { list, draft, onDraft, refused } = props;
  return (
    <div className={form.fields}>
      <Field label={copy.day} className={form.field} error={refused("day")}>
        {(control) => (
          <DatePicker
            {...control}
            label={copy.day}
            min={list.first_day}
            max={list.today}
            value={draft.day}
            onDay={(day) => {
              onDraft({ day });
            }}
          />
        )}
      </Field>
      <SelectField
        className={form.field}
        label={copy.city}
        error={refused("city")}
        value={draft.city}
        choices={[["", copy.national], ...list.cities.map((each) => [each, each] as const)]}
        onChange={(city) => {
          onDraft({ city });
        }}
      />
      <SelectField
        className={form.field}
        label={copy.channel}
        error={refused("channel")}
        value={draft.channel}
        choices={list.channels.map((each) => [each, channelNamed(each)])}
        onChange={(value) => {
          onDraft({ channel: list.channels.find((each) => each === value) ?? draft.channel });
        }}
      />
      <TextField
        className={form.field}
        label={copy.campaign}
        hint={copy.campaignNote}
        error={refused("campaign")}
        value={draft.campaign}
        maxLength={120}
        onChange={(campaign) => {
          onDraft({ campaign });
        }}
      />
      <TextField
        className={form.field}
        label={copy.amount}
        width="amount"
        numeric
        error={refused("amount")}
        value={draft.amount}
        maxLength={12}
        onChange={(amount) => {
          onDraft({ amount });
        }}
      />
      <TextField
        className={classes(form.field, form.wide)}
        label={copy.note}
        error={refused("note")}
        value={draft.note}
        maxLength={200}
        onChange={(note) => {
          onDraft({ note });
        }}
      />
    </div>
  );
}

function SpendForm({
  list,
  onAdded,
  onCancel,
}: {
  list: SpendList;
  onAdded: (entry: SpendEntry) => void;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState<Draft>({
    day: list.today,
    city: "",
    channel: list.channels[0] ?? "google_ads",
    campaign: "",
    amount: "",
    note: "",
  });
  const [busy, once] = useOneAtATime();
  const [failure, setFailure] = useState<Failure | null>(null);
  const missing = useMissing({ amount: isRupees(draft.amount) ? null : "" }, (box) =>
    boxError(copy.errors, failure, box),
  );
  const add = () =>
    once(async () => {
      setFailure(null);
      const { day, city, channel, campaign, amount, note } = draft;
      const answer = await spendApi.add({
        day,
        city: city === "" ? null : city,
        channel,
        amount: paiseFromRupees(amount),
        ...(campaign.trim() === "" ? {} : { campaign: campaign.trim() }),
        ...(note.trim() === "" ? {} : { note: note.trim() }),
      });
      if (!answer.ok) {
        setFailure({ code: answer.code, fields: answer.fields });
        return;
      }
      setDraft({ ...draft, amount: "", campaign: "", note: "" });
      onAdded(answer.body);
    });
  return (
    <form onSubmit={missing.press(add)}>
      <SpendFields
        list={list}
        draft={draft}
        onDraft={(change) => {
          setDraft({ ...draft, ...change });
        }}
        refused={missing.at}
      />
      <Refused failed={failure} errors={copy.errors} boxes={SPEND_BOXES} />
      <ActionBar cancel={<CancelButton disabled={busy} onClick={onCancel} />}>
        <Button type="submit" variant="primary" busy={busy} busyLabel={copy.adding}>
          {copy.add}
        </Button>
      </ActionBar>
    </form>
  );
}

const latestFirst = (one: SpendEntry, other: SpendEntry) => dayOf(other).localeCompare(dayOf(one));

/** One entry taken off by its own row, and the last that was refused. */
function useRemoving(takeOff: (ids: ReadonlySet<string>) => void) {
  const [kept, setKept] = useState<{ readonly entry: SpendEntry; readonly failure: Failure } | null>(null);
  // Those on their way, each pressed once: another's Remove goes beside it.
  const going = useRef(new Set<string>());
  const remove = async (entry: SpendEntry) => {
    if (going.current.has(entry.id)) return;
    going.current.add(entry.id);
    setKept(null);
    const gone = sayKept(entryName(entry), SAID.removed);
    const answer = await spendApi.remove(entry.id);
    going.current.delete(entry.id);
    if (answer.ok) {
      takeOff(new Set([entry.id]));
      const isIn = (list: SpendList) => list.entries.some(({ id }) => id === entry.id);
      gone(undoOf(() => spendApi.restore(entry.id), spendApi.list, isIn));
    } else setKept({ entry, failure: { code: answer.code, fields: answer.fields } });
  };
  return { kept, remove };
}

function Spend(props: { onImported: (rows: number, already: number) => void }) {
  const [loaded, retry, setList] = useLoad(spendApi.list);
  const list = valueOfLoad(loaded);
  const takeOff = (ids: ReadonlySet<string>) => {
    setList((now) => ({ ...now, entries: now.entries.filter((entry) => !ids.has(entry.id)) }));
  };
  const { kept, remove } = useRemoving(takeOff);
  const access = useAccess();
  if (loaded.state !== "loaded" || list === null) {
    return (
      <>
        <WaitingAction loaded={loaded} label={copy.addOne} may={access.mayCall("POST /api/spend")} />
        <WaitingAction
          loaded={loaded}
          label={copy.importOne}
          icon={VERBS.upload}
          may={access.mayCall("POST /api/spend") && access.mayCall("POST /api/spend/import")}
        />
        <SpendFilters />
        {loaded.state !== "loaded" && <PanelWaits loaded={loaded} onRetry={retry} />}
      </>
    );
  }
  return (
    <>
      {access.mayCall("POST /api/spend") && (
        <PageActions>
          <DrawerButton variant="primary" label={copy.addOne}>
            {(close) => (
              <SpendForm
                list={list}
                onAdded={(entry) => {
                  setList((now) => ({ ...now, entries: [entry, ...now.entries].sort(latestFirst) }));
                  close();
                  say({ words: SAID.added });
                }}
                onCancel={close}
              />
            )}
          </DrawerButton>
          {access.mayCall("POST /api/spend/import") && (
            <DrawerButton icon={VERBS.upload} label={copy.importOne}>
              {(close) => (
                <SpendImport
                  onImported={(rows, already) => {
                    close();
                    props.onImported(rows, already);
                  }}
                  onCancel={close}
                />
              )}
            </DrawerButton>
          )}
        </PageActions>
      )}
      {kept !== null && (
        <RefusedPress
          row={entryName(kept.entry)}
          said={errorText(copy.errors, kept.failure)}
          again={() => void remove(kept.entry)}
        />
      )}
      <SpendTable
        entries={list.entries}
        mayRemove={access.mayCall("POST /api/spend/{id}/remove")}
        onRemove={(entry) => void remove(entry)}
        onRemoved={takeOff}
      />
    </>
  );
}

export function SpendScreen() {
  // Held over the list, whatever its next read comes to: each import says how many rows it took.
  const [imported, setImported] = useState<{ readonly count: number; readonly said: string } | null>(null);
  return (
    <div className={form.screen}>
      <Panel titleId="spend" title={copy.title}>
        <Spend
          onImported={(rows, already) => {
            setImported((last) => ({ count: (last?.count ?? 0) + 1, said: copy.import.done(rows, already) }));
          }}
        />
      </Panel>
      {imported !== null && <Toast key={imported.count}>{imported.said}</Toast>}
    </div>
  );
}
