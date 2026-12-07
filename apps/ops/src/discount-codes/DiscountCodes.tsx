// Finance · Discount codes (docs/decisions/0108-discount-codes.md): what every code has come to, then a table of codes
// with their uses and takings. A code is made, and found by how it begins; a row opens its record beside the list,
// where it is switched off or, while no booking has taken it, deleted. The live codes are listed first; those ended
// or switched off, or every one, a chip away.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { StatTile, StatTiles } from "@maneman/ui/StatTile";
import { PageActions } from "../frame/PageHead.tsx";
import { Badge } from "@maneman/ui/Badge";
import { EmptyState } from "@maneman/ui/EmptyState";
import { Toast } from "@maneman/ui/Toast";
import { Panel } from "@maneman/ui/Panel";
import { Note } from "@maneman/ui/Note";
import { Table, TableScroll } from "@maneman/ui/Table";
import { TextButton } from "@maneman/ui/TextLink";
import { ToggleButton } from "@maneman/ui/ToggleButton";
import { useLoad } from "@maneman/ui/useLoad";
import { indiaDate, shortDate } from "@maneman/web-kit/dates";
import { rupees } from "@maneman/web-kit/money";
import { useCallback, useState, type ReactNode } from "react";
import { type DiscountCode, type DiscountCodes as DiscountCodeList } from "../api.ts";
import { settings } from "../content/settings.ts";
import { useAccess } from "../lib/access.ts";
import { useSaid } from "../lib/said.ts";
import { PanelLoading, PanelFailed } from "@maneman/ui/States";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { Narrowing, SortHeads, TableEnd } from "@maneman/ui/TableTools";
import { useTableView, type Column } from "@maneman/ui/useTableView";
import { CodeRecord } from "./CodeRecord.tsx";
import { DiscountCodeForm } from "./DiscountCodeForm.tsx";
import { FindForm } from "./FindCode.tsx";
import styles from "./discount-codes.module.css";
import { discountCodesApi } from "./discount-codes-api.ts";
import { DrawerButton } from "@maneman/ui/DrawerButton";
import { Segmented } from "@maneman/ui/Segmented";
import { Toolbar } from "@maneman/ui/Toolbar";
import { EveryUse } from "./EveryUse.tsx";
import { NoValue } from "@maneman/ui/NoValue";

const copy = settings.discountCodes;
const columns = copy.columns;

const discountOf = (code: DiscountCode): string =>
  code.kind === "amount"
    ? rupees(code.value)
    : copy.percentOff(code.value, code.cap === null ? null : rupees(code.cap));
const coversOf = (code: DiscountCode): string => code.covers.map((kind) => copy.coverShort[kind]).join(", ");
const dayOf = (instant: string | null): ReactNode => (instant === null ? <NoValue /> : shortDate(indiaDate(instant)));
const usesOf = (code: DiscountCode): string =>
  code.max_uses === null ? String(code.uses) : copy.usesOf(code.uses, code.max_uses);

/** What every code has come to together, standing uses only. */
function Figures({ totals }: { totals: DiscountCodeList["totals"] }) {
  const figures: readonly (readonly [string, string])[] = [
    [copy.figures.live, String(totals.live)],
    [copy.figures.uses, String(totals.uses)],
    [copy.figures.clients, String(totals.clients)],
    [copy.figures.given, rupees(totals.given)],
    [copy.figures.paid, rupees(totals.paid)],
  ];
  return (
    <StatTiles>
      {figures.map(([label, value]) => (
        <StatTile key={label} label={label} value={value} />
      ))}
    </StatTiles>
  );
}

const endsOf = (code: DiscountCode, today: string): string =>
  code.expires_on === null
    ? copy.noEnd
    : (code.expires_on < today ? copy.ended : copy.ends)(shortDate(code.expires_on));

/** Where a code stands: live, past its end, or switched off; its chip, and a pill in its row. */
const stateOf = (code: DiscountCode, today: string): "live" | "ended" | "off" => {
  if (code.switched_off !== null) return "off";
  return code.expires_on !== null && code.expires_on < today ? "ended" : "live";
};

const STATE_TONES = { live: "done", ended: "neutral", off: "neutral" } as const;

const VIEWS = ["live", "done", "all"] as const;
type View = (typeof VIEWS)[number];
type ViewCounts = Readonly<Record<View, number>>;

const inView = (code: DiscountCode, today: string, view: View): boolean =>
  view === "all" || (stateOf(code, today) === "live") === (view === "live");

/** How many each view holds of the codes listed, the latest made or those found, so a chip counts what it shows. */
function viewCounts(codes: DiscountCodeList): ViewCounts {
  const live = codes.codes.filter((code) => inView(code, codes.today, "live")).length;
  return { live, done: codes.codes.length - live, all: codes.codes.length };
}

/** The views, a chip each with how many it holds, every one in sight. */
function ViewChoice(props: { view: View; counts: ViewCounts; onView: (view: View) => void }) {
  return (
    <div className={styles.views} role="radiogroup" aria-label={copy.views.label}>
      {VIEWS.map((each) => (
        <ToggleButton
          key={each}
          asRadio
          filled
          pressed={props.view === each}
          count={props.counts[each]}
          onClick={() => {
            props.onView(each);
          }}
        >
          {copy.views[each]}
        </ToggleButton>
      ))}
    </div>
  );
}

/** A code by its name, the way its record opens. */
function CodeHead({ code, onOpen }: { code: DiscountCode; onOpen: (id: string) => void }) {
  return (
    <th scope="row" className={styles.code}>
      <TextButton
        compact
        aria-label={copy.open(code.code)}
        onClick={() => {
          onOpen(code.id);
        }}
      >
        {code.code}
      </TextButton>
    </th>
  );
}

/** A code: its terms, where it stands, and its figures. */
function CodeRow({ code, today, onOpen }: { code: DiscountCode; today: string; onOpen: (id: string) => void }) {
  return (
    <tr>
      <CodeHead code={code} onOpen={onOpen} />
      <td className={styles.figure}>{discountOf(code)}</td>
      <td>{coversOf(code)}</td>
      <td>{endsOf(code, today)}</td>
      <td>
        <Badge tone={STATE_TONES[stateOf(code, today)]}>
          {code.switched_off === null
            ? copy.states[stateOf(code, today)]
            : copy.offSince(shortDate(indiaDate(code.switched_off.at)))}
        </Badge>
      </td>
      <td className={styles.figure}>{usesOf(code)}</td>
      <td className={styles.figure}>{code.clients}</td>
      <td className={styles.figure}>{rupees(code.given)}</td>
      <td className={styles.figure}>{rupees(code.paid)}</td>
      <td>{dayOf(code.last_used)}</td>
    </tr>
  );
}

/** The codes in a view: sorted by any column, narrowed by what they apply to; a view with none says so. */
function CodesTable({
  codes,
  today,
  tools,
  onOpen,
}: {
  codes: readonly DiscountCode[];
  today: string;
  tools: ReactNode;
  onOpen: (id: string) => void;
}) {
  const tableColumns: readonly Column<DiscountCode>[] = [
    { label: columns.code, sort: (code) => code.code },
    { label: columns.discount, figure: true, width: "amount" },
    { label: columns.covers, choice: coversOf, width: "state" },
    { label: columns.ends, sort: (code) => code.expires_on ?? "9999-12-31", width: "short" },
    { label: columns.state, width: "state" },
    { label: columns.uses, sort: (code) => code.uses, figure: true, width: "count" },
    { label: columns.clients, sort: (code) => code.clients, figure: true, width: "count" },
    { label: columns.given, sort: (code) => code.given, figure: true, width: "amount" },
    { label: columns.paid, sort: (code) => code.paid, figure: true, width: "amount" },
    { label: columns.lastUsed, sort: (code) => code.last_used ?? "", width: "short" },
  ];
  const view = useTableView(codes, tableColumns);
  return (
    <>
      <div className={styles.tools}>
        {tools}
        <Narrowing view={view} label={copy.narrow} className={styles.narrow} />
      </div>
      {codes.length === 0 ? (
        <EmptyState look="panel" line={copy.noneShown} />
      ) : (
        <>
          <TableScroll labelledBy="discount-codes">
            <Table className={styles.table}>
              <thead>
                <tr>
                  <SortHeads view={view} />
                </tr>
              </thead>
              <tbody>
                {view.shown.map((code) => (
                  <CodeRow key={code.id} code={code} today={today} onOpen={onOpen} />
                ))}
              </tbody>
            </Table>
          </TableScroll>
          <TableEnd view={view} />
        </>
      )}
    </>
  );
}

/** A code's record, beside the list, its values read as its row reads them. */
function OpenCode(props: {
  code: DiscountCode;
  today: string;
  onClose: () => void;
  onDone: (said: string) => Promise<void>;
}) {
  const { code } = props;
  return (
    <FormDrawer title={code.code} onClose={props.onClose}>
      <CodeRecord
        code={code}
        today={props.today}
        reads={{
          discount: discountOf(code),
          covers: coversOf(code),
          ends: endsOf(code, props.today),
          uses: usesOf(code),
          lastUsed: dayOf(code.last_used),
          offOn: dayOf(code.switched_off?.at ?? null),
        }}
        onDone={props.onDone}
      />
    </FormDrawer>
  );
}

/** Making codes, from the list's head, for a person who may. */
function MakeCodes({ codes, onMade }: { codes: DiscountCodeList; onMade: () => void }) {
  if (!useAccess().mayCall("POST /api/discount-codes")) return null;
  return (
    <DrawerButton icon={ACTION_ICONS.plus} primary label={copy.make}>
      {(close) => <DiscountCodeForm today={codes.today} most={codes.batch_most} onMade={onMade} onClose={close} />}
    </DrawerButton>
  );
}

/** The page's two views, under its figures: the codes, or every use of them (./EveryUse.tsx). */
function CodesOrUses(props: { readonly today: string; readonly children: ReactNode }) {
  const [shown, setShown] = useState<"codes" | "uses">("codes");
  const words = copy.shown;
  return (
    <>
      <Toolbar label={words.label}>
        <Segmented
          label={words.label}
          options={[
            ["codes", words.codes],
            ["uses", words.uses],
          ]}
          value={shown}
          onChange={setShown}
        />
      </Toolbar>
      {shown === "codes" ? props.children : <EveryUse today={props.today} />}
    </>
  );
}

export function DiscountCodes() {
  const [finding, setFinding] = useState<string | null>(null);
  const load = useCallback(() => discountCodesApi.discountCodes(finding), [finding]);
  const [loaded, retry] = useLoad(load);
  /** The list as it was read again after a change, so what was typed above it stays. */
  const [refreshed, setRefreshed] = useState<DiscountCodeList | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [said, say] = useSaid();
  const [view, setView] = useState<View>("live");

  const refresh = async () => {
    const answer = await discountCodesApi.discountCodes(finding);
    if (answer.ok) setRefreshed(answer.body);
  };
  const opening = (id: string) => {
    say(null);
    setOpen(id);
  };

  if (loaded.state === "loading") return <PanelLoading />;
  if (loaded.state === "failed") return <PanelFailed onRetry={retry} requestId={loaded.requestId} />;
  const codes = refreshed ?? loaded.value;
  const findForm = (
    <FindForm
      finding={finding}
      onFind={(code) => {
        setRefreshed(null);
        setFinding(code);
      }}
    />
  );
  const opened = codes.codes.find((code) => code.id === open);

  return (
    <>
      <PageActions>
        <MakeCodes codes={codes} onMade={() => void refresh()} />
      </PageActions>
      <Figures totals={codes.totals} />
      <CodesOrUses today={codes.today}>
        <Panel titleId="discount-codes" title={copy.title}>
          {said !== null && <Toast key={said.nth}>{said.words}</Toast>}
          {codes.codes.length === 0 ? (
            <>
              <div className={styles.tools}>{findForm}</div>
              <Note>{finding === null ? copy.none : copy.noneFound}</Note>
            </>
          ) : (
            <CodesTable
              codes={codes.codes.filter((code) => inView(code, codes.today, view))}
              today={codes.today}
              tools={
                <>
                  <ViewChoice view={view} counts={viewCounts(codes)} onView={setView} />
                  {findForm}
                </>
              }
              onOpen={opening}
            />
          )}
          {opened !== undefined && (
            <OpenCode
              code={opened}
              today={codes.today}
              onClose={() => {
                setOpen(null);
              }}
              onDone={async (words) => {
                setOpen(null);
                say(words);
                await refresh();
              }}
            />
          )}
        </Panel>
      </CodesOrUses>
    </>
  );
}
