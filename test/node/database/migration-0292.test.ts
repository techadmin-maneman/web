// Migration 0292: a place on the waitlist by city (docs/decisions/0424-a-city-with-no-pincode.md), applied to a database
// that already holds some by pincode. Every name and number is made up.

import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { launchConsentAtSql } from "../../../src/domain/booking/city-waitlist.ts";
import { cityOfDistrict } from "../../../src/policy/india-cities.ts";
import { apply, databaseBefore, migrationNamed } from "./migrations.ts";

const THIS = migrationNamed("_waitlist_by_city.sql");
const AT = "2026-12-01T06:30:00.000Z";

it("keeps each entry, with its city, and takes one place by city a person", () => {
  const db = databaseBefore(THIS);
  db.exec(`INSERT INTO people (id, created_at, mobile_e164, name) VALUES ('p1', '${AT}', '+919810000001', 'A Client');
    INSERT INTO serviceable_pincodes (pincode, area, city, served) VALUES ('400050', 'Bandra', 'Mumbai', 0);
    INSERT INTO pincode_directory (pincode, district, state, office_names, refreshed_on) VALUES
      ('201310', 'GAUTAM BUDDHA NAGAR', 'UTTAR PRADESH', '', '2026-12-01'),
      ('411001', 'PUNE', 'MAHARASHTRA', '', '2026-12-01');
    INSERT INTO waitlist_entries (id, pincode, person_id, contact_consent_at, launch_alert, alerted_at, created_at) VALUES
      ('w1', '400050', 'p1', '${AT}', 1, '${AT}', '${AT}'), ('w2', '201310', 'p1', '${AT}', 0, NULL, '${AT}'),
      ('w3', '411001', 'p1', '${AT}', 0, NULL, '${AT}');`);
  apply(db, THIS);

  expect(
    db.prepare("SELECT id, pincode, city, launch_alert, alerted_at FROM waitlist_entries ORDER BY id").all(),
  ).toEqual([
    { id: "w1", pincode: "400050", city: "Mumbai", launch_alert: 1, alerted_at: AT },
    { id: "w2", pincode: "201310", city: "Noida", launch_alert: 0, alerted_at: null },
    { id: "w3", pincode: "411001", city: "Pune", launch_alert: 0, alerted_at: null },
  ]);
  const add = (id: string, pincode: string | null, city: string | null, agreed: string | null) =>
    db
      .prepare(
        `INSERT INTO waitlist_entries (id, pincode, city, person_id, contact_consent_at, created_at)
         VALUES (?, ?, ?, 'p1', ?, ?)`,
      )
      .run(id, pincode, city, agreed, AT);
  add("w4", null, "Mumbai", null);
  expect(() => add("w5", null, "Mumbai", null)).toThrow(/UNIQUE/);
  expect(() => add("w6", null, null, AT)).toThrow(/CHECK/);
  expect(() => add("w7", "400051", "Mumbai", null)).toThrow(/CHECK/);
  // The Worker of the release before names no city, and joins once a pincode.
  const joins = () =>
    db
      .prepare(
        `INSERT INTO waitlist_entries (id, pincode, person_id, contact_consent_at, launch_alert, created_at)
         VALUES (?, '400052', 'p1', ?, 1, ?)
         ON CONFLICT (pincode, person_id) DO UPDATE SET launch_alert = MAX(launch_alert, excluded.launch_alert)`,
      )
      .run(crypto.randomUUID(), AT, AT);
  joins();
  joins();
  expect(db.prepare("SELECT COUNT(*) AS n FROM waitlist_entries WHERE pincode = '400052'").get()).toEqual({ n: 1 });

  // An address says where they are: their place by city goes, and those by pincode stay.
  db.exec(`INSERT INTO addresses (id, person_id, created_at, line1, locality, city, pincode)
    VALUES ('a1', 'p1', '${AT}', '1', 'Saket', 'Delhi', '110017')`);
  expect(db.prepare("SELECT COUNT(*) AS n FROM waitlist_entries WHERE pincode IS NULL").get()).toEqual({ n: 0 });
  expect(db.prepare("SELECT COUNT(*) AS n FROM waitlist_entries").get()).toEqual({ n: 4 });
});

it("says the city of every district as the rest of the code does, and none for what India Post puts in no state", () => {
  const db = databaseBefore(THIS);
  db.exec(`INSERT INTO people (id, created_at, mobile_e164, name) VALUES ('p1', '${AT}', '+919810000001', 'A Client')`);
  const listed = db.prepare(
    "INSERT INTO pincode_directory (pincode, district, state, office_names, refreshed_on) VALUES (?, ?, ?, '', '2026-12-01')",
  );
  const joined = db.prepare(
    "INSERT INTO waitlist_entries (id, pincode, person_id, contact_consent_at, created_at) VALUES (?1, ?1, 'p1', ?2, ?2)",
  );
  const said = new Map<string, string | null>();
  const seen = new Set<string>();
  for (const line of readFileSync("data/pincodes/india-pincodes.csv", "utf8").trim().split(/\r?\n/).slice(1)) {
    const [pincode = "", district = "", state = ""] = line.split(",");
    if (seen.has(`${state}|${district}`)) continue;
    seen.add(`${state}|${district}`);
    listed.run(pincode, district, state);
    joined.run(pincode, AT);
    said.set(pincode, state === "NA" ? null : cityOfDistrict({ district, state }));
  }
  apply(db, THIS);

  expect(said.size).toBeGreaterThan(700);
  const kept = db.prepare("SELECT pincode, city FROM waitlist_entries").all() as { pincode: string; city: string }[];
  expect(new Map(kept.map((row) => [row.pincode, row.city]))).toEqual(said);
});

it("gives a place to each person staff have said is in a city we do not serve, under the rule a new one is held to", () => {
  const db = databaseBefore(THIS);
  const [BEFORE, LATER] = ["2026-11-01T06:30:00.000Z", "2026-11-09T06:30:00.000Z"];
  const PEOPLE: readonly [id: string, city: string | null, consents: readonly [purpose: string, granted: number][]][] =
    [
      ["contact", "Mumbai", [["contact", 1]]],
      ["visits", "Mumbai", [["whatsapp_visits", 1]]],
      ["launches", "Mumbai", [["whatsapp_launches", 1]]],
      ["never", "Mumbai", []],
      [
        "no-launches",
        "Mumbai",
        [
          ["contact", 1],
          ["whatsapp_launches", 0],
        ],
      ],
      [
        "stopped",
        "Mumbai",
        [
          ["contact", 1],
          ["whatsapp_visits", 0],
        ],
      ],
      ["asked-not", "Mumbai", [["contact", 1]]],
      ["unticked", "Mumbai", [["contact", 1]]],
      ["served", "Delhi", [["contact", 1]]],
      ["elsewhere", "elsewhere", [["contact", 1]]],
      ["no-city", null, [["contact", 1]]],
      ["address", "Mumbai", [["contact", 1]]],
      ["by-pincode", "Mumbai", [["contact", 1]]],
      ["erased", "Mumbai", []],
    ];
  const person = db.prepare(
    "INSERT INTO people (id, created_at, mobile_e164, name, said_city, contactable, erased_at) VALUES (?, ?, ?, 'A Lead', ?, ?, ?)",
  );
  const consent = db.prepare(
    "INSERT INTO consents (id, person_id, purpose, notice_version, granted, created_at) VALUES (?, ?, ?, 'v1', ?, ?)",
  );
  for (const [nth, [id, city, consents]] of PEOPLE.entries()) {
    const number = `+9198100000${String(nth).padStart(2, "0")}`;
    person.run(id, BEFORE, number, city, id === "asked-not" ? 0 : 1, id === "erased" ? AT : null);
    for (const [purpose, granted] of consents) consent.run(`${id}-${purpose}`, id, purpose, granted, BEFORE);
  }
  db.exec(`INSERT INTO serviceable_pincodes (pincode, area, city, served) VALUES ('400050', 'Bandra', 'Mumbai', 0);
    INSERT OR REPLACE INTO person_attribution (person_id, lost_no_contact, updated_at) VALUES ('asked-not', 1, '${AT}');
    INSERT INTO waitlist_entries (id, pincode, person_id, contact_consent_at, launch_alert, created_at) VALUES
      ('w1', '411001', 'unticked', '${AT}', 0, '${AT}'), ('w2', '400050', 'by-pincode', '${AT}', 1, '${AT}');
    INSERT INTO addresses (id, person_id, created_at, line1, locality, city, pincode)
      VALUES ('a1', 'address', '${AT}', '1', 'Saket', 'Delhi', '110017');
    INSERT INTO audit_log (at, surface, actor_kind, actor, action, subject_kind, subject_id)
      VALUES ('${LATER}', 'ops', 'staff', 'neha@maneman.test', 'client.city', 'person', 'contact');`);
  apply(db, THIS);

  const places = db
    .prepare(
      `SELECT w.person_id, w.city, w.contact_consent_at AS at, ${launchConsentAtSql("w.person_id")} AS rule, w.created_at
       FROM waitlist_entries w WHERE w.pincode IS NULL ORDER BY w.rowid`,
    )
    .all();
  const placed = (id: string, at: string | null) => ({ person_id: id, city: "Mumbai", at, rule: at });
  expect(places.map(({ created_at: _, ...place }) => place)).toEqual([
    placed("contact", BEFORE),
    placed("visits", BEFORE),
    placed("launches", BEFORE),
    placed("never", null),
    placed("no-launches", null),
    placed("stopped", null),
    placed("asked-not", null),
    placed("unticked", null),
  ]);
  // Each waits from the day staff said so.
  expect(places[0]?.created_at).toBe(LATER);
});
