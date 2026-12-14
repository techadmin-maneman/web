// Growth · Funnel (docs/decisions/0288-attribution-and-conversions.md): for a week or a month, from our own rows alone,
// the try-ons and how far the new clients went, then by channel what was spent and what it brought, the cohorts'
// revenue after their first fit, and what clients told ops; by the client's channel or their last touch's, for every
// channel or one. The Zoho Analytics dashboards beyond it (src/domain/analytics/acquisition.ts).

import { plainRange, plainDate } from "@maneman/web-kit/plain-date";
import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { BarChart } from "@maneman/ui/BarChart";
import { Button } from "@maneman/ui/Button";
import { Split } from "@maneman/ui/Layout";
import { StatTile, StatTiles } from "@maneman/ui/StatTile";
import { roundRupees, rupees } from "@maneman/web-kit/money";
import { quantity } from "@maneman/web-kit/figures";
import { fullMonth, todayInIndia, weekStart } from "@maneman/web-kit/dates";
import { apiNow } from "@maneman/web-kit/clock";
import { DayInput, Field } from "@maneman/ui/Field";
import { Segmented } from "@maneman/ui/Segmented";
import { SelectField } from "@maneman/ui/FieldRows";
import { Note } from "@maneman/ui/Note";
import { Panel } from "@maneman/ui/Panel";
import { TextLink } from "@maneman/ui/TextLink";
import { Toolbar } from "@maneman/ui/Toolbar";
import { useLoad } from "@maneman/ui/useLoad";
import { CHANNEL_CODES, CHANNELS } from "@rules/policy/channels.ts";
import { useCallback, useState } from "react";
import { PageActions, useHeaderSub } from "../frame/PageHead.tsx";
import { csvText } from "../lib/csv.ts";
import { saveFile } from "../lib/save-file.ts";
import form from "@maneman/ui/forms.module.css";
import styles from "./funnel.module.css";
import { funnel as copy } from "../content/funnel.ts";
import { PanelLoading, PanelFailed } from "@maneman/ui/States";
import { ChannelFigures, Cohorts, Heard, LostLeads } from "./FunnelTables.tsx";
import { funnelCsvRows } from "./funnel-csv.ts";
import { ToFitted } from "./ToFitted.tsx";
import { funnelApi, type Acquisition, type ChannelBy, type ChannelCode, type Period } from "./funnel-api.ts";
import { NoValue } from "@maneman/ui/NoValue";

function Steps({ figures }: { figures: Acquisition }) {
  const { totals } = figures;
  const bars = [
    { key: "tryons", label: copy.steps.tryons, value: figures.tryons, shown: quantity(figures.tryons) },
    { key: "leads", label: copy.steps.leads, value: totals.leads, shown: quantity(totals.leads) },
    {
      key: "booked",
      label: copy.steps.booked,
      value: totals.consults_booked,
      shown: quantity(totals.consults_booked),
    },
    {
      key: "consulted",
      label: copy.steps.consulted,
      value: totals.consults_done,
      shown: quantity(totals.consults_done),
    },
    {
      key: "fitted",
      label: copy.steps.fitted,
      value: totals.first_fits,
      shown: quantity(totals.first_fits),
    },
  ];
  return (
    <Panel titleId="funnel-steps" title={copy.steps.title}>
      <BarChart label={copy.steps.title} bars={bars} />
    </Panel>
  );
}

/** Rs. 10,00,000 in paise: the least amount written in seven figures. */
const TEN_LAKH_PAISE = 100_000_000;

/**
 * The period's spend with what each first fit cost, the return on it, and the two revenues the return must not mix:
 * the first fits', and every payment's; all channels together.
 */
function Returns({ figures }: { figures: Acquisition }) {
  const { spend, first_fits: fits, first_fit_revenue: fitRevenue, revenue } = figures.totals;
  const words = copy.figures;
  return (
    <StatTiles layout="pairs">
      <StatTile
        label={words.spend}
        value={rupees(spend)}
        note={fits === 0 ? "" : words.perFit(roundRupees(spend / fits))}
      />
      <StatTile
        label={words.roas}
        value={spend === 0 ? <NoValue /> : copy.roas(fitRevenue, spend)}
        note={words.roasOf}
      />
      <StatTile label={words.fitRevenue} value={rupees(fitRevenue)} note={words.fitRevenueOf} />
      <StatTile label={words.revenue} value={rupees(revenue)} note={words.revenueOf} />
    </StatTiles>
  );
}

/**
 * The steps beside what the period spent and what its first fits brought back, as the redesign draws them, until an
 * amount runs to seven figures: then the figures have the page's width, beneath the steps.
 */
function Summary({ figures }: { figures: Acquisition }) {
  const { spend, first_fit_revenue: fitRevenue, revenue } = figures.totals;
  const parts = (
    <>
      <Steps figures={figures} />
      <Returns figures={figures} />
    </>
  );
  return Math.max(spend, fitRevenue, revenue) >= TEN_LAKH_PAISE ? parts : <Split look="wide">{parts}</Split>;
}

function Dashboards() {
  return (
    <Panel titleId="funnel-dashboards" title={copy.dashboards.title}>
      <Note>{copy.dashboards.note}</Note>
      <ul className={styles.links}>
        {copy.dashboards.links.map((link) => (
          <li key={link.href}>
            <TextLink href={link.href} newTab>
              {link.name}
            </TextLink>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function Counted({ figures }: { figures: Acquisition }) {
  useHeaderSub(copy.counted(...plainRange(figures.from, figures.to)));
  return null;
}

interface Asked {
  readonly period: Period;
  readonly starting: string;
  readonly by: ChannelBy;
  readonly channel: ChannelCode | null;
}

/** The value chosen, where it is one of `values`. */
const oneOf = <T extends string>(values: readonly T[], chosen: string): T | undefined =>
  values.find((value) => value === chosen);

function Asking({ asked, onAsk }: { asked: Asked; onAsk: (asked: Asked) => void }) {
  return (
    <Toolbar label={copy.period}>
      <Segmented
        label={copy.period}
        options={[
          ["week", copy.periods.week],
          ["month", copy.periods.month],
        ]}
        value={asked.period}
        onChange={(period) => {
          onAsk({ ...asked, period });
        }}
      />
      <Field label={copy.starting} labelHidden>
        {(control) => (
          <DayInput
            {...control}
            pill
            value={asked.starting}
            shown={
              asked.period === "week"
                ? copy.weekOf(plainDate(weekStart(asked.starting)))
                : fullMonth(asked.starting.slice(0, 7))
            }
            onChange={(event) => {
              if (event.target.value !== "") onAsk({ ...asked, starting: event.target.value });
            }}
          />
        )}
      </Field>
      <SelectField
        pill
        label={copy.by}
        value={asked.by}
        choices={[
          ["first", copy.bys.first],
          ["last", copy.bys.last],
        ]}
        onChange={(chosen) => {
          const by = oneOf(["first", "last"] as const, chosen);
          if (by !== undefined) onAsk({ ...asked, by });
        }}
      />
      <SelectField
        pill
        label={copy.channel}
        value={asked.channel ?? "all"}
        choices={[["all", copy.allChannels], ...CHANNELS.map((each) => [each.code, each.channel] as const)]}
        onChange={(chosen) => {
          onAsk({ ...asked, channel: oneOf(CHANNEL_CODES, chosen) ?? null });
        }}
      />
    </Toolbar>
  );
}

/** The period's two tables as a CSV, from what the page read. */
function DownloadCsv({ figures }: { figures: Acquisition }) {
  return (
    <PageActions>
      <Button
        icon={ACTION_ICONS.download}
        variant="outline"
        size="small"
        onClick={() => {
          saveFile(copy.csv.fileName(figures.period, figures.from), csvText(funnelCsvRows(figures)), "text/csv");
        }}
      >
        {copy.csv.download}
      </Button>
    </PageActions>
  );
}

export function FunnelScreen() {
  const [asked, setAsked] = useState<Asked>({
    period: "week",
    starting: todayInIndia(apiNow()),
    by: "first",
    channel: null,
  });
  const read = useCallback(() => funnelApi.acquisition(asked), [asked]);
  const [loaded, retry] = useLoad(read, `acquisition ${JSON.stringify(asked)}`);
  return (
    <div className={form.screen}>
      <Asking asked={asked} onAsk={setAsked} />
      {loaded.state === "loading" && <PanelLoading />}
      {loaded.state === "failed" && <PanelFailed onRetry={retry} requestId={loaded.requestId} />}
      {loaded.state === "loaded" && (
        <>
          <DownloadCsv figures={loaded.value} />
          <Counted figures={loaded.value} />
          <Summary figures={loaded.value} />
          <ChannelFigures figures={loaded.value} />
          <ToFitted figures={loaded.value} />
          <LostLeads figures={loaded.value} />
          <Cohorts figures={loaded.value} />
          <Heard figures={loaded.value} />
        </>
      )}
      <Dashboards />
    </div>
  );
}
