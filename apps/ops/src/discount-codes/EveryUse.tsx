// Discount codes' Every use (docs/decisions/0338-every-use.md): every use of every code, newest first, found by a client
// or a code, one code, or a month; each client opening their page; older uses a page at a time. The API keeps them to
// the reader's cities.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { EmptyState } from "@maneman/ui/EmptyState";
import { Field, Select, TextInput } from "@maneman/ui/Field";
import form from "@maneman/ui/forms.module.css";
import { ViewRows } from "@maneman/ui/ListRow";
import { Panel } from "@maneman/ui/Panel";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { Table } from "@maneman/ui/Table";
import { useLoad } from "@maneman/ui/useLoad";
import { fullMonth, shortDate, todayInIndia } from "@maneman/web-kit/dates";
import { rupees } from "@maneman/web-kit/money";
import { useCallback, useDeferredValue, useState } from "react";
import type { DiscountCodeUses } from "../api.ts";
import { clients } from "../content/clients.ts";
import { settings } from "../content/settings.ts";
import { OpsLink } from "../frame/Shell.tsx";
import { useIsPhone } from "../lib/media.ts";
import { whoWords } from "../lib/who.ts";
import { clientPath } from "../route.ts";
import { discountCodesApi } from "./discount-codes-api.ts";
import styles from "./discount-codes.module.css";

const copy = settings.discountCodes.uses;
const cols = copy.columns;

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
const visitOf = (use: Use) =>
  use.visit !== null && use.visit in clients.visits.types
    ? clients.visits.types[use.visit as keyof typeof clients.visits.types]
    : copy.notYet;
const discountOf = (use: Use) => (use.amount_off === null ? copy.notYet : rupees(use.amount_off));

function appliedBy(use: Use): string {
  if (use.given_by === "client") return copy.byClient;
  if (use.given_by === "technician") return copy.byTechnician;
  return whoWords(use.given_by_id);
}

function Client({ use }: { use: Use }) {
  return <OpsLink to={clientPath(use.person_id, "visits")}>{use.client ?? clients.unknown}</OpsLink>;
}

function UsesList({ uses }: { uses: readonly Use[] }) {
  const phone = useIsPhone();
  if (phone) {
    return (
      <ViewRows
        rows={uses}
        label={copy.title}
        row={(use) => ({
          key: use.id,
          title: <Client use={use} />,
          meta: copy.line(use.code, dateOf(use), discountOf(use)),
        })}
      />
    );
  }
  return (
    <Table>
      <thead>
        <tr>
          {[cols.date, cols.code, cols.client, cols.visit].map((head) => (
            <th key={head} scope="col">
              {head}
            </th>
          ))}
          <th scope="col" className={styles.figure}>
            {cols.discount}
          </th>
          <th scope="col">{cols.by}</th>
        </tr>
      </thead>
      <tbody>
        {uses.map((use) => (
          <tr key={use.id}>
            <td>{dateOf(use)}</td>
            <td>{use.code}</td>
            <th scope="row">
              <Client use={use} />
            </th>
            <td>{visitOf(use)}</td>
            <td className={styles.figure}>{discountOf(use)}</td>
            <td>{appliedBy(use)}</td>
          </tr>
        ))}
      </tbody>
    </Table>
  );
}

/** What the uses are found by: a client or a code, one code, one month; empty for any. */
interface Asked {
  readonly search: string;
  readonly code: string;
  readonly month: string;
}

function Filters(props: {
  readonly asked: Asked;
  readonly codes: readonly string[];
  readonly today: string;
  readonly onAsk: (asked: Asked) => void;
}) {
  const { asked, onAsk } = props;
  return (
    <div className={form.fields}>
      <Field label={copy.find} className={form.field}>
        {(control) => (
          <TextInput
            {...control}
            type="search"
            value={asked.search}
            onChange={(event) => {
              onAsk({ ...asked, search: event.target.value });
            }}
          />
        )}
      </Field>
      <Field label={copy.code} className={form.field}>
        {(control) => (
          <Select
            {...control}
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
      <Field label={copy.month} className={form.field}>
        {(control) => (
          <Select
            {...control}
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
    </div>
  );
}

export function EveryUse({ codes, today }: { codes: readonly string[]; today: string }) {
  const [asked, setAsked] = useState<Asked>({ search: "", code: "", month: "" });
  const [older, setOlder] = useState<{ uses: Use[]; next: string | null } | null>(null);
  const [olderState, setOlderState] = useState<{ loading: boolean; failed: string | null | undefined }>({
    loading: false,
    failed: undefined,
  });
  const search = useDeferredValue(asked.search.trim());
  const load = useCallback(
    () =>
      discountCodesApi.uses({
        ...(search === "" ? {} : { search }),
        ...(asked.code === "" ? {} : { code: asked.code }),
        ...(asked.month === "" ? {} : { month: asked.month }),
      }),
    [search, asked.code, asked.month],
  );
  const [loaded, retry] = useLoad(load);
  const onAsk = (next: Asked) => {
    setOlder(null);
    setAsked(next);
  };
  if (loaded.state === "failed") return <PanelFailed onRetry={retry} requestId={loaded.requestId} />;
  const page = loaded.state === "loaded" ? loaded.value : null;
  const uses = [...(page?.uses ?? []), ...(older?.uses ?? [])];
  const next = older === null ? (page?.next_cursor ?? null) : older.next;
  const showOlder = async (cursor: string) => {
    setOlderState({ loading: true, failed: undefined });
    const answer = await discountCodesApi.uses({ cursor });
    setOlderState({ loading: false, failed: answer.ok ? undefined : answer.requestId });
    if (answer.ok) setOlder({ uses: [...(older?.uses ?? []), ...answer.body.uses], next: answer.body.next_cursor });
  };
  const filtered = search !== "" || asked.code !== "" || asked.month !== "";
  return (
    <Panel titleId="discount-uses" title={copy.title}>
      <Filters asked={asked} codes={codes} today={today} onAsk={onAsk} />
      {page === null && <PanelLoading />}
      {page !== null && uses.length === 0 && <EmptyState look="panel" line={filtered ? copy.noneFound : copy.none} />}
      {uses.length > 0 && <UsesList uses={uses} />}
      {olderState.failed !== undefined && next !== null && (
        <PanelFailed onRetry={() => void showOlder(next)} requestId={olderState.failed} />
      )}
      {next !== null && (
        <div className={form.recordFoot}>
          <Button
            icon={ACTION_ICONS.chevronDown}
            variant="outline"
            size="small"
            busy={olderState.loading}
            onClick={() => void showOlder(next)}
          >
            {copy.older}
          </Button>
        </div>
      )}
    </Panel>
  );
}
