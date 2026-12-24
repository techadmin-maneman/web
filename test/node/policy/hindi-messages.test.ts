// What a WhatsApp message's params say in Hindi (src/policy/hindi-messages.ts).

import { describe, expect, it } from "vitest";
import { hindiFullDate } from "../../../src/policy/hindi-dates.ts";
import {
  hindiHours,
  hindiPaidFor,
  hindiParams,
  hindiPlace,
  hindiRefundTo,
  hindiVisitParams,
  unnamedTechnician,
} from "../../../src/policy/hindi-messages.ts";

describe("a message's params in Hindi", () => {
  it("are the English ones, but for those Hindi says differently", () => {
    const params = ["Rohit", "consultation", "Thu 24 Sep"];
    expect(hindiParams({ params, hindi: { 2: "डेमो" } })).toEqual(["Rohit", "डेमो", "Thu 24 Sep"]);
    expect(hindiParams({ params, hindi: {} })).toEqual(params);
  });

  it("are a visit's name, day and hours, and its technician until they have one", () => {
    const visit = { date: "2026-09-24", hours: { start: "11:30", end: "12:00" } };
    const when = { 3: "गुरु 24 सितंबर", 4: "सुबह 11:30 से दोपहर 12" };
    expect(hindiVisitParams({ ...visit, type: "consultation", oneVisit: false })).toEqual({
      2: "डेमो",
      ...when,
      5: "आपके टेक्नीशियन",
    });
    expect(hindiVisitParams({ ...visit, type: "first_fit", oneVisit: true })).toEqual({
      2: "डेमो और फ़िट",
      ...when,
      5: "आपके टेक्नीशियन",
    });
  });

  it("say where a refund goes back to, and nothing where a message has none", () => {
    expect(hindiRefundTo(8, "card")).toEqual({ 8: "कार्ड" });
    expect(hindiRefundTo(8, "payment method")).toEqual({ 8: "पेमेंट के तरीके" });
    expect(hindiRefundTo(8, "UPI")).toEqual({});
    expect(hindiRefundTo(8, "")).toEqual({});
  });

  it("say what was paid for, a hair patch by its own name", () => {
    expect(hindiPaidFor("Mane Man Essential hair patch")).toBe("Mane Man Essential हेयर पैच");
    expect(hindiPaidFor("service visit")).toBe("सर्विस अपॉइंटमेंट");
  });

  it("say a day with its year", () => {
    expect(hindiFullDate("2026-12-31")).toBe("31 दिसंबर 2026");
  });

  it("say your technician at the param a message has them", () => {
    expect(unnamedTechnician(6)).toEqual({ 6: "आपके टेक्नीशियन" });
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
