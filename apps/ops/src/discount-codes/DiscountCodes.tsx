// Finance · Discount codes (docs/decisions/0108-discount-codes.md): what every code has come to, then a table of codes
// with their uses and takings. A code is made, and found by how it begins; a row opens its record beside the list,
// where it is switched off or, while no booking has taken it, deleted. The live codes are listed first; those ended
// or switched off, or every one, a chip away.

import { roundRupees } from "@maneman/web-kit/money";
import { StatTile, StatTiles } from "@maneman/ui/StatTile";
import { PageActions } from "../frame/PageHead.tsx";
import { Toast } from "@maneman/ui/Toast";
import { Panel } from "@maneman/ui/Panel";
import { ToggleButton } from "@maneman/ui/ToggleButton";
import { ToggleGroup } from "@maneman/ui/ToggleGroup";
import { useLoad } from "@maneman/ui/useLoad";
import { useCallback, useState, type ReactNode } from "react";
import { type DiscountCode, type DiscountCodes as DiscountCodeList } from "../api.ts";
import { settings } from "../content/settings.ts";
import { useAccess } from "../lib/access.ts";
import { useSaid } from "../lib/said.ts";
import { PanelWaits, WaitingAction } from "../lib/PanelWaits.tsx";
import { Drawer } from "@maneman/ui/Drawer";
import { CodeRecord } from "./CodeRecord.tsx";
import { CodesFilters, CodesTable, coversOf, dayOf, discountOf, endsOf, stateOf, usesOf } from "./CodesTable.tsx";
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
function Figures({ totals }: { totals: DiscountCodeList["totals"] | null }) {
  const figures: readonly (readonly [string, string | null])[] = [
    [copy.figures.live, totals && String(totals.live)],
    [copy.figures.uses, totals && String(totals.uses)],
    [copy.figures.clients, totals && String(totals.clients)],
    [copy.figures.given, totals && roundRupees(totals.given)],
    [copy.figures.paid, totals && roundRupees(totals.paid)],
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
function ViewChoice(props: { view: View; counts: ViewCounts | null; onView: (view: View) => void }) {
  return (
    <ToggleGroup className={styles.views} label={copy.views.label} inert={props.counts === null}>
      {VIEWS.map((each) => (
        <ToggleButton
          key={each}
          pressed={props.view === each}
          count={props.counts?.[each] ?? null}
          onClick={() => {
            props.onView(each);
          }}
        >
          {copy.views[each]}
        </ToggleButton>
      ))}
    </ToggleGroup>
  );
}

/** A code's record, beside the list, its values read as its row reads them. */
function OpenCode(props: {
  code: DiscountCode;
  today: string;
  onClose: () => void;
  onDone: (said: string | null) => Promise<void>;
}) {
  const { code } = props;
  return (
    <Drawer title={code.code} onClose={props.onClose}>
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
    </Drawer>
  );
}

/** Making codes, from the list's head, for a person who may. */
function MakeCodes({ codes, onMade }: { codes: DiscountCodeList; onMade: () => void }) {
  return (
    <DrawerButton variant="primary" label={copy.make}>
      {(close) => <DiscountCodeForm today={codes.today} most={codes.batch_most} onMade={onMade} onClose={close} />}
    </DrawerButton>
  );
}

/** The page's two views, under its figures: the codes, or every use of them (./EveryUse.tsx). */
function CodesOrUses(props: { readonly waiting?: boolean; readonly children: ReactNode }) {
  const [shown, setShown] = useState<"codes" | "uses">("codes");
  const words = copy.shown;
  return (
    <>
      <Toolbar label={words.label} waiting={props.waiting ?? false}>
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
  const [loaded, retry, , reread] = useLoad(load);
  const [open, setOpen] = useState<string | null>(null);
  const [said, say] = useSaid();
  const [view, setView] = useState<View>("live");
  const mayMake = useAccess().mayCall("POST /api/discount-codes");

  const opening = (id: string) => {
    say(null);
    setOpen(id);
  };

  if (loaded.state !== "loaded") {
    return (
      <>
        <WaitingAction loaded={loaded} label={copy.make} may={mayMake} />
        {loaded.state === "loading" && <Figures totals={null} />}
        <CodesOrUses waiting>
          <Panel titleId="discount-codes" title={copy.title}>
            <ViewChoice view={view} counts={null} onView={setView} />
            <CodesFilters finding={<FindForm finding={finding} onFind={setFinding} />} />
            <PanelWaits loaded={loaded} onRetry={retry} />
          </Panel>
        </CodesOrUses>
      </>
    );
  }
  const codes = loaded.value;
  const none = codes.codes.length === 0;
  const why = finding === null ? copy.none : copy.noneFound;
  const opened = codes.codes.find((code) => code.id === open);

  return (
    <>
      <PageActions>{mayMake && <MakeCodes codes={codes} onMade={() => void reread()} />}</PageActions>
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
            finding={<FindForm finding={finding} onFind={setFinding} />}
            onOpen={opening}
            onChanged={reread}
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
                await reread();
              }}
            />
          )}
        </Panel>
      </CodesOrUses>
    </>
  );
}
