// Admin › Cities (docs/decisions/0198-cities-as-data.md): our cities, each with its state for GST and its zone; the
// zones that group them; the rules and prices a city sets apart from the national ones; and the GST registrations a
// state's visits are supplied from. Each value changes where it reads (docs/decisions/0212-editing-in-place.md), and
// the page reads itself again after it.

import { Split } from "@maneman/ui/Layout";
import { useLiveLoad } from "@maneman/ui/useLoad";
import { PanelLoading, PanelFailed } from "@maneman/ui/States";
import form from "@maneman/ui/forms.module.css";
import { CityList } from "./CityList.tsx";
import { CityPrices } from "./CityPrices.tsx";
import { Registrations } from "./Registrations.tsx";
import { Zones } from "./Zones.tsx";
import { citiesApi } from "./cities-api.ts";
import { withCity } from "./kept-city.ts";

const loadCities = () => citiesApi.cities();

/** Read again every ten minutes while open, and after every change. */
const EVERY_MS = 10 * 60_000;

export function CitiesScreen() {
  const { loaded, reread, retry, answered } = useLiveLoad(loadCities, EVERY_MS);
  return (
    <div className={form.screen}>
      {loaded.state === "loading" && <PanelLoading />}
      {loaded.state === "failed" && <PanelFailed onRetry={retry} requestId={loaded.requestId} />}
      {loaded.state === "loaded" && (
        <>
          <CityList
            cities={loaded.value}
            reread={reread}
            onKept={(was, city) => {
              answered((now) => withCity(now, was, city));
            }}
          />
          {/* Zones and city prices side by side, as the redesign draws them, where a price's row has the room. */}
          <Split look="desk">
            <Zones cities={loaded.value} reread={reread} />
            <CityPrices cities={loaded.value} reread={reread} shows={answered} />
          </Split>
          <Registrations cities={loaded.value} reread={reread} />
        </>
      )}
    </div>
  );
}
