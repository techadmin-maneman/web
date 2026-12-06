// Discount codes' Every use (docs/decisions/0338-every-use.md): every use of every code, newest first, found by a client
// or a code, one code, or a month; each client opening their page; older uses a page at a time. The API keeps them to
// the reader's cities.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { EmptyState } from "@maneman/ui/EmptyState";
import { Field, Select } from "@maneman/ui/Field";
import form from "@maneman/ui/forms.module.css";
import { ViewRows } from "@maneman/ui/ListRow";
import { Panel } from "@maneman/ui/Panel";
import { SearchInput } from "@maneman/ui/SearchInput";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { classes } from "@maneman/ui/classes";
import { columnWidth, type ColumnWidth, Table } from "@maneman/ui/Table";
import { Toolbar } from "@maneman/ui/Toolbar";
import { useLoad } from "@maneman/ui/useLoad";
import { fullMonth, shortDate, todayInIndia } from "@maneman/web-kit/dates";
import { rupees } from "@maneman/web-kit/money";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { DiscountCodeUses } from "../api.ts";
import { clients } from "../content/clients.ts";
import { settings } from "../content/settings.ts";
import { OpsLink } from "../frame/Shell.tsx";
import { useMayCall } from "../lib/access.ts";
import { useIsPhone } from "../lib/media.ts";
import { whoWords } from "../lib/who.ts";
import { clientPath, mayFollow } from "../route.ts";
import { discountCodesApi } from "./discount-codes-api.ts";
import { FIND_AFTER_MS } from "./FindCode.tsx";
import styles from "./discount-codes.module.css";
import { NoValue } from "@maneman/ui/NoValue";

const copy = settings.discountCodes.uses;
const cols = copy.columns;
/** The first four columns by what each holds: the day with its weekday, the code, the client and the visit. */
const USE_WIDTHS: readonly (ColumnWidth | undefined)[] = ["amount", "short", undefined, "short"];

type Use = DiscountCodeUses["uses"][number];

/** The twelve months to this one, newest first, as "2026-11". */
function monthsTo(today: string): string[] {
  const [year = 0, month = 1] = today.split("-").map(Number);
  return Array.from({ length: 12 }, (_, back) => {
    const at = new Date(Date.UTC(year, month - 1 - back, 1));
    return at.toISOString().slice(0, 7);
  });
}

const dateOf = (use: Use) => shortDate(todayInIndia(Date.parse(use.at)));
const visitOf = (use: Use): string | null =>
  use.visit !== null && use.visit in clients.visits.types
    ? clients.visits.types[use.visit as keyof typeof clients.visits.types]
    : null;
const discountOf = (use: Use): string | null => (use.amount_off === null ? null : rupees(use.amount_off));

function appliedBy(use: Use): string {
  if (use.given_by === "client") return copy.byClient;
  if (use.given_by === "technician") return copy.byTechnician;
  return whoWords(use.given_by_id);
}

function UsesTable({ uses }: { uses: readonly Use[] }) {
  return (
    <Table>
      <thead>
        <tr>
          {[cols.date, cols.code, cols.client, cols.visit].map((head, at) => (
            <th key={head} scope="col" className={columnWidth(USE_WIDTHS[at])}>
              {head}
            </th>
          ))}
          <th scope="col" className={classes(styles.figure, columnWidth("amount"))}>
            {cols.discount}
          </th>
          <th scope="col" className={columnWidth("short")}>
            {cols.by}
          </th>
        </tr>
      </thead>
      <tbody>
        {uses.map((use) => (
          <tr key={use.id}>
            <td>{dateOf(use)}</td>
            <td>{use.code}</td>
            <th scope="row">
              <OpsLink to={clientPath(use.person_id, "visits")}>{use.client ?? <NoValue />}</OpsLink>
            </th>
            <td>{visitOf(use) ?? copy.notBooked}</td>
            <td className={styles.figure}>{discountOf(use) ?? copy.notPriced}</td>
            <td>{appliedBy(use)}</td>
          </tr>
        ))}
      </tbody>
    </Table>
  );
}

/** A phone's rows: each opens its client, the discount at its end. */
function UsesRows({ uses }: { uses: readonly Use[] }) {
  const mayCall = useMayCall();
  return (
    <ViewRows
      rows={uses}
      label={copy.title}
      row={(use) => {
        const to = clientPath(use.person_id, "visits");
        const visit = visitOf(use);
        // A booking not yet made says so in its line; its price is not yet to come.
        const unpriced = visit === null ? undefined : copy.notPriced;
        return {
          key: use.id,
          title: use.client ?? <NoValue />,
          meta: copy.line(use.code, dateOf(use), visit ?? copy.notBooked),
          end: discountOf(use) ?? unpriced,
          to: mayFollow(mayCall, to) ? to : undefined,
        };
      }}
    />
  );
}

/** What the uses are found by: a client or a code, one code, one month; empty for any. */
interface Asked {
  readonly search: string;
  readonly code: string;
  readonly month: string;
}

type Query = { search?: string; code?: string; month?: string };

function Filters(props: {
  readonly asked: Asked;
  readonly codes: readonly string[];
  readonly today: string;
  readonly onAsk: (asked: Asked) => void;
}) {
  const { asked, onAsk } = props;
  return (
    <Toolbar label={copy.narrow}>
      <SearchInput
        label={copy.find}
        value={asked.search}
        maxLength={80}
        onChange={(search) => {
          onAsk({ ...asked, search });
        }}
      />
      <Field label={copy.code} labelHidden>
        {(control) => (
          <Select
            {...control}
            pill
            width="choice"
            value={asked.code}
            onChange={(event) => {
              onAsk({ ...asked, code: event.target.value });
            }}
          >
            <option value="">{copy.allCodes}</option>
            {props.codes.map((each) => (
              <option key={each} value={each}>
                {each}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Field label={copy.month} labelHidden>
        {(control) => (
          <Select
            {...control}
            pill
            width="choice"
            value={asked.month}
            onChange={(event) => {
              onAsk({ ...asked, month: event.target.value });
            }}
          >
            <option value="">{copy.allMonths}</option>
            {monthsTo(props.today).map((each) => (
              <option key={each} value={each}>
                {fullMonth(each)}
              </option>
            ))}
          </Select>
        )}
      </Field>
    </Toolbar>
  );
}

/**
 * The uses asked for, a page at a time, older pages added beneath. It is drawn afresh for each thing asked, so an
 * older page, or its failure, belongs to what was asked when it came.
 */
function Uses({ query }: { query: Query }) {
  const [loaded, retry] = useLoad(useCallback(() => discountCodesApi.uses(query), [query]));
  const [older, setOlder] = useState<{ uses: Use[]; next: string | null } | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [olderFailed, setOlderFailed] = useState<{ requestId: string | null } | null>(null);
  const phone = useIsPhone();
  if (loaded.state === "loading") return <PanelLoading />;
  if (loaded.state === "failed") return <PanelFailed onRetry={retry} requestId={loaded.requestId} />;
  const uses = [...loaded.value.uses, ...(older?.uses ?? [])];
  const next = older === null ? loaded.value.next_cursor : older.next;
  const showOlder = async (cursor: string) => {
    setLoadingOlder(true);
    const answer = await discountCodesApi.uses({ ...query, cursor });
    setLoadingOlder(false);
    setOlderFailed(answer.ok ? null : { requestId: answer.requestId });
    if (answer.ok) setOlder({ uses: [...(older?.uses ?? []), ...answer.body.uses], next: answer.body.next_cursor });
  };
  const filtered = Object.keys(query).length > 0;
  return (
    <Panel titleId="discount-uses" title={copy.title} titleHidden>
      {uses.length === 0 && <EmptyState look="panel" line={filtered ? copy.noneFound : copy.none} />}
      {uses.length > 0 && (phone ? <UsesRows uses={uses} /> : <UsesTable uses={uses} />)}
      {olderFailed !== null && next !== null && (
        <PanelFailed onRetry={() => void showOlder(next)} requestId={olderFailed.requestId} />
      )}
      {next !== null && (
        <div className={form.recordFoot}>
          <Button
            icon={ACTION_ICONS.chevronDown}
            variant="outline"
            size="small"
            busy={loadingOlder}
            onClick={() => void showOlder(next)}
          >
            {copy.older}
          </Button>
        </div>
      )}
    </Panel>
  );
}

/** The code choice offers the codes the Codes view lists before anything is typed there: the latest made. */
function useCodeNames(): readonly string[] {
  const [loaded] = useLoad(useCallback(() => discountCodesApi.discountCodes(), []));
  return loaded.state === "loaded" ? loaded.value.codes.map((code) => code.code) : [];
}

/** What was typed, once typing pauses, so the uses are asked once a few letters are down, as the Codes view's find. */
function useSettled(text: string): string {
  const [settled, setSettled] = useState(text);
  useEffect(() => {
    const wait = setTimeout(() => {
      setSettled(text);
    }, FIND_AFTER_MS);
    return () => {
      clearTimeout(wait);
    };
  }, [text]);
  return settled;
}

export function EveryUse({ today }: { today: string }) {
  const [asked, setAsked] = useState<Asked>({ search: "", code: "", month: "" });
  const codes = useCodeNames();
  const search = useSettled(asked.search.trim());
  const query = useMemo<Query>(
    () => ({
      ...(search === "" ? {} : { search }),
      ...(asked.code === "" ? {} : { code: asked.code }),
      ...(asked.month === "" ? {} : { month: asked.month }),
    }),
    [search, asked.code, asked.month],
  );
  return (
    <>
      <Filters asked={asked} codes={codes} today={today} onAsk={setAsked} />
      <Uses key={JSON.stringify(query)} query={query} />
    </>
  );
}
