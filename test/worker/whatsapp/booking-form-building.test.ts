// The booking form's building step (src/domain/whatsapp/building-step.ts; docs/decisions/0417-the-form-finds-the-building.md):
// Google's buildings for the address typed, one picked so the visit has Google's pin, the words kept as typed. NOW is
// Monday 21 September 2026, noon in India. Every name and number here is made up; the buildings are the stub's.

import { env } from "cloudflare:workers";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { FORM_EXPIRED } from "../../../src/config/whatsapp-forms.ts";
import { buildingChoices } from "../../../src/domain/whatsapp/building-step.ts";
import { createLogger } from "../../../src/log.ts";
import { createGeocodeProvider, type GeocodeProvider } from "../../../src/providers/geocode/index.ts";
import { createStubGeocodeFetch } from "../../../src/providers/geocode/stub.ts";
import { plainSpaces } from "@maneman/web-kit/kept-whole";
import { aGenericFirstFit, anAddress, aPerson, aTechnician } from "../fixtures/index.ts";
import { captureLogs, markDatabase } from "../helpers.ts";
import { pincode } from "../site/consultations-fixtures.ts";
import { MOBILE, newLock, press, says, tokenFor, type Lock } from "./form-fixtures.ts";

let lock: Lock;

beforeAll(async () => {
  lock = await newLock();
});

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  await aGenericFirstFit();
  await aTechnician({ id: "t1" });
  await pincode("122018", "Gurgaon South City II", "Gurgaon", true);
});

const ADDRESS = {
  pincode: "122018",
  name: "Karan Bhatia",
  plan: "consultation",
  date: "2026-09-23",
  time: "11:30",
  flat: "B-1204",
  building: "Palm Grove Heights",
  locality: "Sector 65",
  landmark: "",
};
const SESSION = "2b7f0c1e-4c1a-4b8e-9a51-0d6f3e2a9c11";
const SUNRISE = { place: "stub-place-sunrise", session: SESSION };

/** The stub's Google, each search and placing it is asked for written down. */
function recordingGoogle() {
  const asked: string[] = [];
  const stub = createGeocodeProvider("stub", null, { fetch: createStubGeocodeFetch(), log: createLogger() });
  const geocode: GeocodeProvider = {
    ...stub,
    suggest: (query, session) => {
      asked.push(`suggest ${query} in ${session}`);
      return stub.suggest(query, session);
    },
    resolve: (placeId, session) => {
      asked.push(`resolve ${placeId} in ${session}`);
      return stub.resolve(placeId, session);
    },
  };
  return { asked, geocode };
}

const pressed = (step: string, data: object, deps: object = {}, language: "en" | "hi" = "en") =>
  press(lock, { step, ...ADDRESS, ...data }, { deps, language });
const rows = async (sql: string) => (await env.DB.prepare(sql).all()).results;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe("Continue, on the address", () => {
  it("offers Google's buildings for it near the pincode's city, then that it is not listed, and writes nothing", async () => {
    const { asked, geocode } = recordingGoogle();
    const { screen, data } = await pressed("address", {}, { geocode });
    expect(screen).toBe("BUILDING");
    expect(data.buildings).toEqual([
      { id: "stub-place-sunrise", title: "Sunrise Greens", description: "Sector 65, Gurugram" },
      { id: "stub-place-mayfield", title: "Mayfield Towers", description: "Sector 65, Gurugram" },
      { id: "stub-place-orchid", title: "Orchid Residency", description: "Sector 66, Gurugram" },
      { id: "typed", title: "It’s not listed", description: "Use the address as I typed it" },
    ]);
    expect(data.session).toMatch(UUID);
    expect(asked).toEqual([`suggest Palm Grove Heights, Sector 65, Gurgaon in ${String(data.session)}`]);
    for (const table of ["people", "slot_holds", "addresses", "outbound_messages"]) {
      expect(await rows(`SELECT 1 FROM ${table}`)).toEqual([]);
    }
  });

  it("says the last choice in Hindi to someone who chose it", async () => {
    const { data } = await pressed("address", {}, {}, "hi");
    expect((data.buildings as object[]).at(-1)).toEqual({
      id: "typed",
      title: "लिस्ट में नहीं है",
      description: "जैसा मैंने लिखा, वही पता रखें",
    });
  });

  it("does not search for a number with an address on its account, which its visit goes to", async () => {
    await aPerson({ id: "p1", mobile_e164: MOBILE, name: "Karan Bhatia" });
    await anAddress("p1");
    const { asked, geocode } = recordingGoogle();
    const { screen, data } = await pressed("address", {}, { geocode });
    expect(screen).toBe("CHECK");
    expect(data).toMatchObject({ place: "", session: "" });
    expect(asked).toEqual([]);
  });

  it.each([["none"], ["down"], ["refused"]])(
    "goes straight on to check where Google finds nothing, or cannot be asked (%s)",
    async (google) => {
      const { screen, data } = await pressed("address", { building: `Palm Grove Heights mm-stub:${google}` });
      expect(screen).toBe("CHECK");
      expect(data).toMatchObject({ place: "", session: "" });
    },
  );
});

describe("Continue, on the building", () => {
  it("names the visit by the building picked, found again in its session, and places it there", async () => {
    const { asked, geocode } = recordingGoogle();
    const { screen, data } = await pressed("building", SUNRISE, { geocode });
    expect(screen).toBe("CHECK");
    expect(data).toMatchObject({
      where: "B-1204, Sunrise Greens, Sector 65, Gurgaon 122018",
      building: "Sunrise Greens",
      locality: "Sector 65",
      place: "stub-place-sunrise",
      session: SESSION,
    });
    expect(asked).toEqual([`suggest Palm Grove Heights, Sector 65, Gurgaon in ${SESSION}`]);
  });

  it("keeps the address as typed where it is not listed, and searches nothing", async () => {
    const { asked, geocode } = recordingGoogle();
    const { data } = await pressed("building", { place: "typed", session: SESSION }, { geocode });
    expect(data).toMatchObject({ building: "Palm Grove Heights", locality: "Sector 65", place: "", session: "" });
    expect(asked).toEqual([]);
  });

  it("keeps the address as typed for a building the search did not offer", async () => {
    const { data } = await pressed("building", { place: "ChIJ-not-offered", session: SESSION });
    expect(data).toMatchObject({ building: "Palm Grove Heights", place: "", session: "" });
  });

  it("still places the visit by the pick, named as typed, where Google cannot be asked again", async () => {
    const down = { ...SUNRISE, building: "Palm Grove Heights mm-stub:down" };
    const { screen, data } = await pressed("building", down);
    expect(screen).toBe("CHECK");
    expect(data).toMatchObject({ building: down.building, place: "stub-place-sunrise", session: SESSION });
  });

  it.each([
    ["a session we did not make", { ...SUNRISE, session: "not-a-session" }],
    ["no session", { ...SUNRISE, session: "" }],
    ["a place no search gives", { ...SUNRISE, place: "../../v1/other" }],
  ])("is over where a press has %s", async (_case, picked) => {
    const data = { step: "building", ...ADDRESS, ...picked };
    const { status, said } = await says(lock, { action: "data_exchange", flow_token: await tokenFor(), data });
    expect(status).toBe(427);
    expect(said).toEqual({ error_msg: FORM_EXPIRED });
  });
});

describe("Book, after a building is picked", () => {
  it("keeps the building and area the last screen named, and Google's pin, closing the search's session", async () => {
    const { asked, geocode } = recordingGoogle();
    const named = { ...SUNRISE, building: "Sunrise Greens", locality: "Sector 65" };
    expect((await pressed("book", named, { geocode })).screen).toBe("SUCCESS");
    expect(
      await rows("SELECT flat, line1, locality, place_id, lat, lng, geocode_source, pin_approximate FROM addresses"),
    ).toEqual([
      {
        flat: "B-1204",
        line1: "Sunrise Greens",
        locality: "Sector 65",
        place_id: "stub-place-sunrise",
        lat: 28.3951,
        lng: 77.0619,
        geocode_source: "google_geocoding",
        pin_approximate: 0,
      },
    ]);
    expect(asked).toEqual([`resolve stub-place-sunrise in ${SESSION}`]);
  });

  it("places an address not listed by its words, as before, its pin marked rough", async () => {
    const { asked, geocode } = recordingGoogle();
    expect((await pressed("book", { place: "", session: "" }, { geocode })).screen).toBe("SUCCESS");
    expect(await rows("SELECT line1, place_id, geocode_source, pin_approximate FROM addresses")).toEqual([
      { line1: "Palm Grove Heights", place_id: null, geocode_source: "google_geocoding", pin_approximate: 1 },
    ]);
    expect(asked).toEqual([]);
  });
});

it("cuts a name too long for WhatsApp, and gives it whole beneath", () => {
  const long = {
    place_id: "p",
    primary: "The Palm Grove Heights Residency Phase II",
    secondary: "Sector 52, Gurugram",
  };
  const [first] = buildingChoices([long], "en").map((choice) => ({
    ...choice,
    description: plainSpaces(choice.description),
  }));
  expect(first).toEqual({
    id: "p",
    title: "The Palm Grove Heights Reside…",
    description: "The Palm Grove Heights Residency Phase II, Sector 52, Gurugram",
  });
  expect(first?.title).toHaveLength(30);
  // Cut where a word ends, the space before the cut goes with it.
  const cutAtSpace = { place_id: "q", primary: "Lakeview Golf Estate Fairway Residences", secondary: "Sector 65" };
  expect(buildingChoices([cutAtSpace], "en")[0]?.title).toBe("Lakeview Golf Estate Fairway…");
  // The country every one of ours is in is left out.
  const inIndia = { place_id: "r", primary: "Sunrise Greens", secondary: "Sector 65, Gurugram, Haryana, India" };
  expect(plainSpaces(buildingChoices([inIndia], "en")[0]?.description ?? "")).toBe("Sector 65, Gurugram, Haryana");
  expect(
    buildingChoices(
      Array.from({ length: 6 }, () => long),
      "en",
    ),
  ).toHaveLength(5);
});
