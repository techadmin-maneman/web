// Settings · Consultation and fees (docs/decisions/0085-services-ops-can-edit.md): the consultation, the service of a
// patch we did not supply (docs/decisions/0406-service-your-own-patch.md), the add-ons (./AddOnPanels.tsx) and the two
// late fees. Every value changes where it reads (docs/decisions/0212-editing-in-place.md). A first fit, any other service
// visit and a replacement are a package's, set in Settings · Packages (docs/decisions/0211-packages.md).

import { SettingPairs } from "@maneman/ui/SettingsLayout";
import { EditableRow } from "@maneman/ui/EditableRow";
import { NumberInput, TextInput } from "@maneman/ui/Field";
import { Stack } from "@maneman/ui/Layout";
import { Note } from "@maneman/ui/Note";
import { Panel } from "@maneman/ui/Panel";
import { useLoad } from "@maneman/ui/useLoad";
import { errorText } from "@maneman/web-kit/refusal";
import type { OpsService, ServiceCatalogue } from "../api.ts";
import { AddOnPanels } from "./AddOnPanels.tsx";
import { PriceRow } from "./PriceRow.tsx";
import { OpsLink } from "../frame/Shell.tsx";
import { EDITING } from "../content/common.ts";
import { settings } from "../content/settings.ts";
import { useAccess } from "../lib/access.ts";
import { rulePath } from "../route.ts";
import { isOwnPatch } from "@rules/policy/own-patch.ts";
import { PanelWaits, WaitingAction } from "../lib/PanelWaits.tsx";
import { pricesApi } from "./prices-api.ts";

const copy = settings.services;

type Answer = Awaited<ReturnType<typeof pricesApi.renameService>>;

/** A change's answer: null once kept, with the page following it, else the words of why not. */
function keptBy(answer: Answer, onChanged: (catalogue: ServiceCatalogue) => void): string | null {
  if (!answer.ok) return errorText(copy.errors, answer);
  onChanged(answer.body);
  return null;
}

/** How long the visit runs, in minutes. */
function LengthRow(props: {
  readonly service: OpsService;
  readonly mayChange: boolean;
  readonly onChanged: (catalogue: ServiceCatalogue) => void;
}) {
  const { service } = props;
  return (
    <EditableRow<string>
      label={copy.rows.length}
      words={EDITING}
      mayChange={props.mayChange}
      value={copy.minutes(service.minutes)}
      unit={copy.unit}
      start={() => String(service.minutes)}
      save={async (typed) =>
        keptBy(await pricesApi.setServiceLength(service.kind, service.tier, Number(typed)), props.onChanged)
      }
    >
      {(control, typed, type) => (
        <NumberInput
          {...control}
          width="figure"
          inputMode="numeric"
          value={typed}
          onChange={(event) => {
            type(event.target.value);
          }}
        />
      )}
    </EditableRow>
  );
}

function ServiceRows(props: {
  readonly service: OpsService;
  readonly today: string;
  readonly onChanged: (catalogue: ServiceCatalogue) => void;
  readonly refresh: () => Promise<void>;
}) {
  const { service, today } = props;
  const access = useAccess();
  const mayChange = access.mayCall("POST /api/services/{kind}/{tier}/name");
  const mayPrice = access.mayCall("POST /api/prices");
  const text = (field: "name" | "description", maxLength: number) => (
    <EditableRow<string>
      label={copy.rows[field]}
      words={EDITING}
      mayChange={mayChange}
      value={field === "name" ? service.name : (service.description ?? copy.rows.noDescription)}
      start={() => (field === "name" ? service.name : (service.description ?? ""))}
      save={async (typed) =>
        keptBy(
          field === "name"
            ? await pricesApi.renameService(service.kind, service.tier, typed)
            : await pricesApi.describeService(service.kind, service.tier, typed),
          props.onChanged,
        )
      }
    >
      {(control, typed, type) => (
        <TextInput
          {...control}
          width="area"
          maxLength={maxLength}
          value={typed}
          onChange={(event) => {
            type(event.target.value);
          }}
        />
      )}
    </EditableRow>
  );
  return (
    <SettingPairs>
      {text("name", 60)}
      {text("description", 160)}
      <LengthRow service={service} mayChange={mayChange} onChanged={props.onChanged} />
      {/* A price and the prices to come after it, as one of the pairs. */}
      <div>
        <PriceRow
          label={copy.rows.price}
          item={service.kind}
          tier={service.tier}
          prices={service.prices}
          today={today}
          mayChange={mayPrice}
          onSaved={props.refresh}
          unpriced={copy.unpriced}
        />
      </div>
    </SettingPairs>
  );
}

export function Services() {
  const [loaded, retry, setShown, reread] = useLoad(pricesApi.services);
  const access = useAccess();
  const mayPrice = access.mayCall("POST /api/prices");
  const mayOpenRules = access.mayCall("GET /api/settings");

  if (loaded.state !== "loaded") {
    return (
      <Panel titleId="services" title={copy.consultation}>
        <WaitingAction loaded={loaded} label={copy.addOns.add} may={access.mayCall("POST /api/add-ons")} />
        <PanelWaits loaded={loaded} onRetry={retry} />
      </Panel>
    );
  }
  const current = loaded.value;
  const sold = current.services.filter(({ kind, tier }) => kind === "consultation" || isOwnPatch(kind, tier));

  return (
    <Stack>
      {sold.map((service) => (
        <Panel
          key={service.tier}
          titleId={`${service.kind}-${service.tier}`}
          title={service.kind === "consultation" ? copy.consultation : copy.ownPatch}
        >
          <ServiceRows service={service} today={current.today} onChanged={setShown} refresh={reread} />
        </Panel>
      ))}
      <AddOnPanels catalogue={current} onChanged={setShown} refresh={reread} />
      <Panel titleId="late-fees" title={copy.lateFees}>
        {mayOpenRules && (
          <Note>
            <OpsLink to={rulePath("late_change_charge")}>{copy.lateFeeRule}</OpsLink>
          </Note>
        )}
        <SettingPairs>
          {current.late_fees.map((fee) => (
            <div key={fee.item}>
              <PriceRow
                label={copy.lateFeeNames[fee.item]}
                item={fee.item}
                tier="standard"
                prices={fee.prices}
                today={current.today}
                mayChange={mayPrice}
                onSaved={reread}
                unpriced={copy.unpriced}
              />
            </div>
          ))}
        </SettingPairs>
      </Panel>
    </Stack>
  );
}
