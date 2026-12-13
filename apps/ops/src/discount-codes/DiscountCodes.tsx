// Finance · Discount codes (docs/decisions/0108-discount-codes.md): what every code has come to, then a table of codes
// with their uses and takings. A code is made, and found by how it begins; a row opens its record beside the list,
// where it is switched off or, while no booking has taken it, deleted. The live codes are listed first; those ended
// or switched off, or every one, a chip away.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { StatTile, StatTiles } from "@maneman/ui/StatTile";
import { PageActions } from "../frame/PageHead.tsx";
import { Toast } from "@maneman/ui/Toast";
import { Panel } from "@maneman/ui/Panel";
import { ToggleButton } from "@maneman/ui/ToggleButton";
import { useLoad } from "@maneman/ui/useLoad";
import { rupees } from "@maneman/web-kit/money";
import { useCallback, useState, type ReactNode } from "react";
import { type DiscountCode, type DiscountCodes as DiscountCodeList } from "../api.ts";
import { settings } from "../content/settings.ts";
import { useAccess } from "../lib/access.ts";
import { useSaid } from "../lib/said.ts";
import { PanelLoading, PanelFailed } from "@maneman/ui/States";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { CodeRecord } from "./CodeRecord.tsx";
import { CodesTable, coversOf, dayOf, discountOf, endsOf, stateOf, usesOf } from "./CodesTable.tsx";
import { DiscountCodeForm } from "./DiscountCodeForm.tsx";
import { FindForm } from "./FindCode.tsx";
import styles from "./discount-codes.module.css";
import { discountCodesApi } from "./discount-codes-api.ts";
import { DrawerButton } from "@maneman/ui/DrawerButton";
import { Segmented } from "@maneman/ui/Segmented";
import { Toolbar } from "@maneman/ui/Toolbar";
import { EveryUse } from "./EveryUse.tsx";

const copy = settings.discountCodes;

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
function CodesOrUses(props: { readonly children: ReactNode }) {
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
      {shown === "codes" ? props.children : <EveryUse />}
    </>
  );
}

export function DiscountCodes() {
  const [finding, setFinding] = useState<string | null>(null);
  const load = useCallback(() => discountCodesApi.discountCodes(finding), [finding]);
  const [loaded, retry] = useLoad(load);
  /** The list as it was read again after a change, for the search it answers: another may be in force by then. */
  const [again, setAgain] = useState<{ readonly finding: string | null; readonly list: DiscountCodeList } | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [said, say] = useSaid();
  const [view, setView] = useState<View>("live");

  const refresh = async () => {
    const answer = await discountCodesApi.discountCodes(finding);
    if (answer.ok) setAgain({ finding, list: answer.body });
  };
  const opening = (id: string) => {
    say(null);
    setOpen(id);
  };

  if (loaded.state === "loading") return <PanelLoading />;
  if (loaded.state === "failed") return <PanelFailed onRetry={retry} requestId={loaded.requestId} />;
  const codes = again?.finding === finding ? again.list : loaded.value;
  const none = codes.codes.length === 0;
  const why = finding === null ? copy.none : copy.noneFound;
  const opened = codes.codes.find((code) => code.id === open);

  return (
    <>
      <PageActions>
        <MakeCodes codes={codes} onMade={() => void refresh()} />
      </PageActions>
      <Figures totals={codes.totals} />
      <CodesOrUses>
        <Panel titleId="discount-codes" title={copy.title}>
          {said !== null && <Toast key={said.nth}>{said.words}</Toast>}
          <CodesTable
            codes={codes.codes.filter((code) => inView(code, codes.today, view))}
            none={none ? why : null}
            today={codes.today}
            whole={codes.codes.length < codes.listed_most}
            views={none ? null : <ViewChoice view={view} counts={viewCounts(codes)} onView={setView} />}
            finding={
              <FindForm
                finding={finding}
                onFind={(code) => {
                  setAgain(null);
                  setFinding(code);
                }}
              />
            }
            onOpen={opening}
            onChanged={refresh}
          />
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
