// The city India Post's districts are in, as people say it (src/policy/india-cities.ts), over the directory we load.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  citiesOf,
  cityOfDistrict,
  districtsCalled,
  ONE_CITY,
  type District,
} from "../../../src/policy/india-cities.ts";

const DISTRICTS: District[] = [
  ...new Map(
    readFileSync("data/pincodes/india-pincodes.csv", "utf8")
      .trim()
      .split(/\r?\n/)
      .slice(1)
      .map((line) => {
        const [, district = "", state = ""] = line.split(",");
        return [`${state}|${district}`, { district, state }] as const;
      }),
  ).values(),
].filter(({ state }) => state !== "NA");

describe("the city of a district", () => {
  it("is the one people say, for each of ours", () => {
    const says = (district: string, state: string) => cityOfDistrict({ district, state });
    expect(says("GURUGRAM", "HARYANA")).toBe("Gurgaon");
    expect(says("GAUTAM BUDDHA NAGAR", "UTTAR PRADESH")).toBe("Noida");
    expect(says("SOUTH WEST", "DELHI")).toBe("Delhi");
    expect(says("MUMBAI SUBURBAN", "MAHARASHTRA")).toBe("Mumbai");
    expect(says("BENGALURU URBAN", "KARNATAKA")).toBe("Bengaluru");
    expect(says("FARIDABAD", "HARYANA")).toBe("Faridabad");
    expect(says("GHAZIABAD", "UTTAR PRADESH")).toBe("Ghaziabad");
    expect(says("PUNE", "MAHARASHTRA")).toBe("Pune");
  });

  it("names one place each, whatever two districts share a name", () => {
    expect(DISTRICTS.length).toBeGreaterThan(700);
    const statesOf = new Map<string, Set<string>>();
    for (const each of DISTRICTS) {
      const name = cityOfDistrict(each);
      statesOf.set(name, (statesOf.get(name) ?? new Set()).add(each.state));
    }
    expect([...statesOf].filter(([, states]) => states.size > 1).map(([name]) => name)).toEqual([]);
  });

  it("is found again from its name, for every district", () => {
    const oneCity = new Set(ONE_CITY.map((city) => city.name));
    const lost = DISTRICTS.filter(
      (each) => !oneCity.has(cityOfDistrict(each)) && !districtsCalled(cityOfDistrict(each)).includes(each.district),
    );
    expect(lost).toEqual([]);
    expect(ONE_CITY.filter((city) => !citiesOf(DISTRICTS).some((each) => each.name === city.name))).toEqual([]);
  });

  it("is listed once, by name, with its state as a title", () => {
    const cities = citiesOf(DISTRICTS);
    expect(new Set(cities.map((city) => city.name)).size).toBe(cities.length);
    expect(cities.filter((city) => city.name === "Mumbai")).toEqual([{ name: "Mumbai", state: "Maharashtra" }]);
    expect(cities).toContainEqual({ name: "Jammu", state: "Jammu and Kashmir" });
    expect(Math.max(...cities.map((city) => city.name.length))).toBeLessThanOrEqual(60);
  });
});
