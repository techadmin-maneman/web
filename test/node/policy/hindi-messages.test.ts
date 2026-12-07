// What a WhatsApp message's params say in Hindi (src/policy/hindi-messages.ts).

import { describe, expect, it } from "vitest";
import {
  hindiHours,
  hindiParams,
  hindiPlace,
  hindiVisitParams,
  unnamedTechnician,
} from "../../../src/policy/hindi-messages.ts";

describe("a message's params in Hindi", () => {
  it("are the English ones, but for those Hindi says differently", () => {
    const params = ["Rohit", "consultation", "Thu 24 Sep"];
    expect(hindiParams({ params, hindi: { 2: "कंसल्टेशन" } })).toEqual(["Rohit", "कंसल्टेशन", "Thu 24 Sep"]);
    expect(hindiParams({ params, hindi: {} })).toEqual(params);
  });

  it("are a visit's name, day and hours, and its technician until they have one", () => {
    const visit = { date: "2026-09-24", hours: { start: "11:30", end: "12:00" } };
    const when = { 3: "गुरु 24 सितंबर", 4: "सुबह 11:30 से दोपहर 12" };
    expect(hindiVisitParams({ ...visit, oneVisit: false, technician: "Imran Qureshi" })).toEqual({
      2: "कंसल्टेशन",
      ...when,
    });
    expect(hindiVisitParams({ ...visit, oneVisit: true, technician: null })).toEqual({
      2: "कंसल्टेशन और फ़िट",
      ...when,
      5: "हमारे टेक्नीशियन",
    });
  });

  it("name a technician at the param a message has them", () => {
    expect(unnamedTechnician(6, null)).toEqual({ 6: "हमारे टेक्नीशियन" });
    expect(unnamedTechnician(6, "Imran Qureshi")).toEqual({});
  });

  it("say the hours between two times", () => {
    expect(hindiHours({ start: "09:00", end: "09:30" })).toBe("सुबह 9 से 9:30");
  });

  it("name a place in Hindi where we have its Hindi name, else as ops wrote it, or by its pincode", () => {
    expect(hindiPlace("Faridabad", "121001")).toBe("फ़रीदाबाद");
    expect(hindiPlace("Manesar", "122051")).toBe("Manesar");
    expect(hindiPlace(null, "121001")).toBe("पिनकोड 121001");
  });
});
