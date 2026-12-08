// Growth · Spend (docs/decisions/0150-spend.md, amended by 0288): a day's spend, for a city or national, by channel,
// Google's and Meta's included, typed or imported from an ad account's CSV; a society activation's costs come with it
// from Campaign links. The figures read only these rows. An entry is added whole, and taken off rather than changed.

import { SubmitButton } from "@maneman/ui/SubmitButton";
import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { SelectField, TextField } from "@maneman/ui/FieldRows";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { Address } from "../lib/Address.tsx";
import { whoWords } from "../lib/who.ts";
import { RowButton } from "@maneman/ui/Button";
import { CancelButton } from "@maneman/ui/CancelButton";
import { FormActions } from "@maneman/ui/FormActions";
import { DateInput, Field } from "@maneman/ui/Field";
import { EmptyState } from "@maneman/ui/EmptyState";
import { Panel } from "@maneman/ui/Panel";
import { ACTIONS, CellDetail, columnWidth, FIGURE, givesWay, Table, TableScroll } from "@maneman/ui/Table";
import { Narrowing, SortHeads, TableEnd } from "@maneman/ui/TableTools";
import { useTableView, type Column } from "@maneman/ui/useTableView";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { NoValue } from "@maneman/ui/NoValue";
import { RowHead } from "@maneman/ui/RowHead";
import { Toast } from "@maneman/ui/Toast";
import { useLoad } from "@maneman/ui/useLoad";
import { fullDate, fullMonth } from "@maneman/web-kit/dates";
import { dotsKept } from "@maneman/web-kit/kept-whole";
import { channelNamed } from "@rules/policy/channels.ts";
import { paiseFromRupees, rupees } from "@maneman/web-kit/money";
import { boxError, type Failure } from "@maneman/web-kit/refusal";
import { useState } from "react";
import { spend as copy } from "../content/spend.ts";
import { useAccess } from "../lib/access.ts";
import { Refused } from "@maneman/ui/Refusal";
import { PanelLoading, PanelFailed } from "@maneman/ui/States";
import { spendApi, type SpendChannel, type SpendEntry, type SpendList } from "./spend-api.ts";
import { SpendImport } from "./SpendImport.tsx";
import form from "@maneman/ui/forms.module.css";
import styles from "./spend.module.css";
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
          <DateInput
            {...control}
            min={list.first_day}
            max={list.today}
            value={draft.day}
            onChange={(event) => {
              onDraft({ day: event.target.value });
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
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void add();
      }}
    >
      <SpendFields
        list={list}
        draft={draft}
        onDraft={(change) => {
          setDraft({ ...draft, ...change });
        }}
        refused={(box) => boxError(copy.errors, failure, box)}
      />
      <FormActions>
        <SubmitButton icon={ACTION_ICONS.plus} busy={busy} disabled={!isRupees(draft.amount)}>
          {busy ? copy.adding : copy.add}
        </SubmitButton>
        <CancelButton disabled={busy} onClick={onCancel} />
      </FormActions>
      <Refused failed={failure} errors={copy.errors} boxes={SPEND_BOXES} />
    </form>
  );
}

const channelWords = (entry: SpendEntry) =>
  entry.campaign === null ? channelNamed(entry.channel) : `${channelNamed(entry.channel)} · ${entry.campaign}`;

/** The entry's day, for sorting: the first of its month for one made for a whole month. */
const dayOf = (entry: SpendEntry) => entry.spent_date ?? `${entry.month}-01`;

/** The entry's day, or its month for one made for a whole month before entries had a day. */
const dayWords = (entry: SpendEntry) =>
  entry.spent_date === null ? fullMonth(entry.month) : fullDate(entry.spent_date);

/** As the table narrows: the campaign beneath its channel and who added it beneath its note, then the city beneath the
 * day, then where it came from beneath the note. */
const CAMPAIGN = "first";
const ADDED_BY = "first";
const CITY = "second";
const FROM = "third";

const COLUMNS: readonly Column<SpendEntry>[] = [
  {
    label: copy.columns.day,
    sort: dayOf,
    choice: (entry) => fullMonth(entry.month),
    all: copy.allMonths,
    width: "amount",
  },
  {
    label: copy.columns.city,
    sort: (entry) => entry.city ?? "",
    choice: (entry) => entry.city ?? copy.national,
    width: "short",
    givesWay: CITY,
  },
  {
    label: copy.columns.channel,
    sort: channelWords,
    choice: (entry) => channelNamed(entry.channel),
    width: "amount",
  },
  { label: copy.columns.amount, sort: (entry) => entry.amount, figure: true, width: "amount" },
  {
    label: copy.columns.from,
    sort: (entry) => copy.from[entry.source],
    choice: (entry) => copy.from[entry.source],
    width: "short",
    givesWay: FROM,
  },
  { label: copy.columns.note, sort: (entry) => entry.note ?? "" },
  { label: copy.columns.by, sort: (entry) => whoWords(entry.entered_by), givesWay: ADDED_BY },
];

function SpendTable(props: { entries: readonly SpendEntry[]; mayRemove: boolean; onRemove: (id: string) => void }) {
  const view = useTableView(props.entries, COLUMNS, {
    search: (entry) => `${channelWords(entry)} ${entry.note ?? ""} ${entry.city ?? ""}`,
  });
  if (props.entries.length === 0) return <EmptyState look="panel" line={copy.none} />;
  return (
    <>
      <Narrowing view={view} label={copy.find} />
      <TableScroll labelledBy="spend">
        <Table>
          <thead>
            <tr>
              <SortHeads view={view} />
              {props.mayRemove && (
                <th scope="col" className={columnWidth("fit")}>
                  <VisuallyHidden>{copy.remove}</VisuallyHidden>
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {view.shown.map((entry) => (
              <tr key={entry.id}>
                <RowHead>
                  {dayWords(entry)}
                  <CellDetail once={CITY}>{entry.city ?? copy.national}</CellDetail>
                </RowHead>
                <td className={givesWay(CITY)}>{entry.city ?? copy.national}</td>
                <td className={styles.channel}>
                  {/* One element, so a phone's card keeps the two on one line. */}
                  <span>
                    {channelNamed(entry.channel)}
                    {entry.campaign !== null && (
                      <span className={givesWay(CAMPAIGN)}>{dotsKept(` · ${entry.campaign}`)}</span>
                    )}
                  </span>
                  {entry.campaign !== null && <CellDetail once={CAMPAIGN}>{entry.campaign}</CellDetail>}
                </td>
                <td className={FIGURE}>{rupees(entry.amount)}</td>
                <td className={givesWay(FROM)}>{copy.from[entry.source]}</td>
                <td>
                  {entry.note ?? (
                    // Not over who added it, which stands here once its own column has given way.
                    <span className={givesWay(ADDED_BY)}>
                      <NoValue />
                    </span>
                  )}
                  <CellDetail once={FROM} name={copy.columns.from}>
                    {copy.from[entry.source]}
                  </CellDetail>
                  <CellDetail once={ADDED_BY}>
                    <Address of={whoWords(entry.entered_by)} />
                  </CellDetail>
                </td>
                <td className={givesWay(ADDED_BY)}>
                  <Address of={whoWords(entry.entered_by)} />
                </td>
                {props.mayRemove && (
                  <td className={ACTIONS}>
                    <RowButton
                      icon={ACTION_ICONS.trash}
                      aria-label={copy.removeLabel(dayWords(entry), entry.city ?? copy.national, rupees(entry.amount))}
                      onClick={() => {
                        props.onRemove(entry.id);
                      }}
                    >
                      {copy.remove}
                    </RowButton>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </Table>
      </TableScroll>
      <TableEnd view={view} />
    </>
  );
}

function Spend(props: { onImported: (rows: number) => void }) {
  const [loaded, retry] = useLoad(spendApi.list);
  const [entries, setEntries] = useState<SpendEntry[] | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const access = useAccess();
  if (loaded.state === "loading") return <PanelLoading />;
  if (loaded.state === "failed") return <PanelFailed onRetry={retry} requestId={loaded.requestId} />;
  const shown = entries ?? loaded.value.entries;
  const remove = async (id: string) => {
    setFailure(null);
    const answer = await spendApi.remove(id);
    if (answer.ok) setEntries(shown.filter((entry) => entry.id !== id));
    else setFailure({ code: answer.code, fields: answer.fields });
  };
  return (
    <>
      {access.mayCall("POST /api/spend") && (
        <PageActions>
          <DrawerButton icon={ACTION_ICONS.plus} primary label={copy.addOne}>
            {(close) => (
              <SpendForm
                list={loaded.value}
                onAdded={(entry) => {
                  setEntries([entry, ...shown].sort((one, other) => dayOf(other).localeCompare(dayOf(one))));
                  close();
                }}
                onCancel={close}
              />
            )}
          </DrawerButton>
          {access.mayCall("POST /api/spend/import") && (
            <DrawerButton icon={ACTION_ICONS.upload} label={copy.importOne}>
              {(close) => (
                <SpendImport
                  onImported={(rows) => {
                    close();
                    props.onImported(rows);
                    setEntries(null);
                    retry();
                  }}
                  onCancel={close}
                />
              )}
            </DrawerButton>
          )}
        </PageActions>
      )}
      <Refused failed={failure} errors={copy.errors} />
      <SpendTable
        entries={shown}
        mayRemove={access.mayCall("POST /api/spend/{id}/remove")}
        onRemove={(id) => void remove(id)}
      />
    </>
  );
}

export function SpendScreen() {
  // Held here, since the list reloads after an import: each import says how many rows it took.
  const [imported, setImported] = useState<{ readonly count: number; readonly rows: number } | null>(null);
  return (
    <div className={form.screen}>
      <Panel titleId="spend" title={copy.title}>
        <Spend
          onImported={(rows) => {
            setImported((last) => ({ count: (last?.count ?? 0) + 1, rows }));
          }}
        />
      </Panel>
      {imported !== null && <Toast key={imported.count}>{copy.import.done(imported.rows)}</Toast>}
    </div>
  );
}
