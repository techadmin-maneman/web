import { describe, expect, it } from "vitest";
import {
  APPROVED_TEMPLATES,
  approvedParams,
  approvedTemplate,
  AWAITING_APPROVAL,
} from "../../../src/config/approved-templates.ts";
import { COHORT_TEMPLATES, sendsToApp, TEMPLATES } from "../../../src/config/message-templates.ts";

const VARIABLES = /\{\{(\d+)\}\}/g;

describe("the templates submitted to WhatsApp", () => {
  it("number their variables from 1 in the order the text uses them, each once", () => {
    for (const template of APPROVED_TEMPLATES.filter((each) => each.category !== "authentication")) {
      const order = [...template.body.matchAll(VARIABLES)].map((match) => Number(match[1]));
      const firsts = order.filter((value, index) => order.indexOf(value) === index);
      expect(firsts, template.name).toEqual(firsts.map((_value, index) => index + 1));
      expect(template.takes, template.name).toHaveLength(firsts.length);
    }
  });

  it("neither start nor end on a variable, which WhatsApp refuses", () => {
    for (const template of APPROVED_TEMPLATES.filter((each) => each.category !== "authentication")) {
      expect(template.body, template.name).not.toMatch(/^\{\{\d+\}\}/);
      expect(template.body, template.name).not.toMatch(/\{\{\d+\}\}$/);
    }
  });

  it("carry no link in the text: a link is a button", () => {
    for (const template of APPROVED_TEMPLATES) expect(template.body, template.name).not.toMatch(/https?:\/\//);
  });

  it("put our params where the renumbered text takes them", () => {
    const arrived = approvedTemplate("technician_arrived_v1");
    if (arrived === null) throw new Error("technician_arrived_v1 is submitted");
    expect(arrived.body).toBe("Hi {{1}}, {{2}} is at your door for your visit.");
    expect(approvedParams(arrived, ["Arjun", "service visit", "Thu", "12–4 pm", "Imran"])).toEqual(["Arjun", "Imran"]);
    expect(approvedParams(arrived, ["Arjun"])).toBeNull();
  });

  it("send a login code as an authentication template, and leave out the stop line and the replies in an open chat", () => {
    expect(approvedTemplate("login_code_v1")).toMatchObject({
      category: "authentication",
      buttons: [{ kind: "copy_code" }],
    });
    expect(approvedTemplate("stop_link_v1")).toBeNull();
    expect(approvedTemplate("messages_stopped_v1")).toBeNull();
    expect(approvedTemplate("care_after_hours_v1")).toBeNull();
    expect(approvedTemplate("app_link_v1")).toBeNull();
    expect(APPROVED_TEMPLATES).toHaveLength(Object.keys(TEMPLATES).length - 4);
  });

  // A text that sends the client to the app names it with no address; WhatsApp takes no more than two address buttons a template.
  it("give every message that sends the client to the app a button to it, and none more than two address buttons", () => {
    for (const template of APPROVED_TEMPLATES) {
      const toApp = template.buttons.some((button) => button.kind === "app");
      expect(toApp, template.name).toBe(sendsToApp(template.name));
      expect(
        template.buttons.filter((button) => button.kind !== "copy_code").length,
        template.name,
      ).toBeLessThanOrEqual(2);
    }
  });

  it("give every reminder and nudge sent with a stop link a button to stop it", () => {
    const stopped = [
      "visit_reminder_v1",
      "next_visit_due_v1",
      "credits_expiring_v2",
      "launch_alert_v1",
      "consultation_soon_v1",
      "fit_nudge_v1",
      "fit_last_nudge_v1",
      "review_request_v1",
      "referral_nudge_v1",
    ] as const;
    for (const name of stopped) {
      expect(
        approvedTemplate(name)?.buttons.some((button) => button.kind === "stop"),
        name,
      ).toBe(true);
    }
  });

  it("submit the nudges as marketing, the review's link as its button, and send each once WhatsApp approved it", () => {
    for (const name of ["fit_nudge_v1", "fit_last_nudge_v1", "review_request_v1", "referral_nudge_v1"] as const) {
      expect(approvedTemplate(name)?.category, name).toBe("marketing");
      expect(AWAITING_APPROVAL.has(name), name).toBe(false);
    }
    expect(approvedTemplate("consultation_soon_v1")?.category).toBe("utility");
    expect(approvedTemplate("review_request_v1")).toMatchObject({
      takes: [1],
      buttons: [{ kind: "review", label: "Leave a review" }, { kind: "stop" }],
    });
    expect(approvedTemplate("fit_nudge_v1")?.buttons.map((button) => button.kind)).toEqual(["app", "stop"]);
    expect(approvedTemplate("consultation_soon_v1")?.buttons.map((button) => button.kind)).toEqual(["stop"]);
  });

  it("submit the cohort templates as marketing, each with a button to stop it, and send each once WhatsApp approved it", () => {
    expect(approvedTemplate("cohort_consultation_v1")).toMatchObject({
      category: "marketing",
      body: "Hi {{1}}, still thinking it over?\nA free consultation at home answers every question. Book a time that suits you below.",
      takes: [1],
      buttons: [{ kind: "link", label: "Book a consultation", param: 2 }, { kind: "stop" }],
    });
    expect(approvedTemplate("cohort_app_v1")).toMatchObject({ category: "marketing", takes: [1] });
    expect(approvedTemplate("cohort_app_v1")?.buttons.map((button) => button.kind)).toEqual(["app", "stop"]);
    for (const name of COHORT_TEMPLATES) expect(AWAITING_APPROVAL.has(name), name).toBe(false);
  });
});
