// Growth · Funnel (docs/decisions/0288-attribution-and-conversions.md): for a week or a month, from our own rows alone,
// each channel's steps to fitted, why leads were lost, the cohorts' revenue after their first fit (to who sees money),
// and what clients told ops; by the client's channel or their last touch's, for every channel or one. What was spent
// and what it brought is on Marketing. The Zoho Analytics dashboards beyond it (src/domain/analytics/acquisition.ts).

import { plainDate } from "@maneman/web-kit/plain-date";
import { VERBS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { fullMonth, todayInIndia, weekStart } from "@maneman/web-kit/dates";
import { apiNow } from "@maneman/web-kit/clock";
import { classes } from "@maneman/ui/classes";
import { DatePicker } from "@maneman/ui/DatePicker";
import { Field, SelectField } from "@maneman/ui/Field";
import { Segmented } from "@maneman/ui/Segmented";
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
import { Cohorts, Heard, LostLeads } from "./FunnelTables.tsx";
import { funnelCsvRows } from "./funnel-csv.ts";
import { ToFitted } from "./ToFitted.tsx";
import { funnelApi, type Acquisition, type ChannelBy, type ChannelCode, type Period } from "./funnel-api.ts";

function Dashboards() {
  return (
    <Panel titleId="funnel-dashboards" title={copy.dashboards.title}>
      <Note>{copy.dashboards.note}</Note>
      <ul className={classes(form.rules, styles.links)}>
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
  useHeaderSub(copy.counted(figures.from, figures.to));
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
          <DatePicker
            {...control}
            label={copy.starting}
            pill
            value={asked.starting}
            shown={
              asked.period === "week"
                ? copy.weekOf(plainDate(weekStart(asked.starting)))
                : fullMonth(asked.starting.slice(0, 7))
            }
            onDay={(day) => {
              if (day !== "") onAsk({ ...asked, starting: day });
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
        icon={VERBS.download}
        variant="secondary"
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
