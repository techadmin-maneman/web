// The options PostHog starts with (packages/web-kit/usage-library.ts): each surface masks what it must not show, and
// every call stays on our own host, in this browser's storage, for named people alone.

import { describe, expect, it } from "vitest";
import { libraryOptions, type LibraryStart } from "../../packages/web-kit/usage-library.ts";
import { USAGE_PROJECTS } from "../../packages/web-kit/usage-ids.ts";

const PROJECT = { token: "phc_not_sent", recordingRate: 1, keepBots: true };

describe("libraryOptions", () => {
  const start = (maskAllText: boolean): LibraryStart => ({
    project: PROJECT,
    maskAllText,
    ownOrigin: "https://maneman.in",
    record: true,
    optedOut: false,
    viewed: null,
  });

  it("masks every word and blanks every picture in the app", () => {
    const options = libraryOptions(start(true));
    expect(options.session_recording).toMatchObject({
      maskAllInputs: true,
      maskTextSelector: "*",
      maskAllElementAttributes: true,
    });
    for (const blocked of ["img", "video", "canvas", "picture", ".ph-no-capture"]) {
      expect(options.session_recording?.blockSelector?.split(", ")).toContain(blocked);
    }
  });

  it("masks what is typed and what the visitor gave on the site, and leaves our own copy", () => {
    const options = libraryOptions(start(false));
    expect(options.session_recording).toMatchObject({
      maskAllInputs: true,
      maskTextSelector: ".ph-no-capture",
      maskAllElementAttributes: false,
    });
    expect(options.session_recording?.blockSelector?.split(", ")).toEqual([".ph-no-capture", "canvas"]);
  });

  it.each([true, false])("keeps to this origin, local storage and named people (app: %s)", (maskAllText) => {
    const options = libraryOptions(start(maskAllText));
    expect(options).toMatchObject({
      api_host: "https://maneman.in/api/usage",
      persistence: "localStorage",
      person_profiles: "identified_only",
      disable_external_dependency_loading: true,
      enable_recording_console_log: false,
      capture_performance: false,
      capture_exceptions: false,
      disable_surveys: true,
      advanced_disable_feature_flags: true,
      mask_all_text: true,
      mask_all_element_attributes: true,
      disable_session_recording: false,
      opt_out_capturing_by_default: false,
    });
    expect(options.session_recording).toMatchObject({ recordHeaders: false, recordBody: false });
    expect(typeof options.before_send).toBe("function");
  });

  it("cleans an event's addresses before it leaves", () => {
    const send = libraryOptions(start(false)).before_send as (event: unknown) => unknown;
    const sent = send({ event: "$pageview", uuid: "u", properties: { $current_url: "https://maneman.in/r/AB12CD" } });
    expect(JSON.stringify(sent)).not.toContain("AB12CD");
  });

  it("leaves out its own first view of the page told of already, once, and of no other page", () => {
    const sends = (viewed: string | null) => {
      const send = libraryOptions({ ...start(false), viewed }).before_send as (event: unknown) => unknown;
      return (event: string, $pathname: string) => send({ event, uuid: "u", properties: { $pathname } }) !== null;
    };
    const told = sends("/areas/gurgaon");
    expect(told("$autocapture", "/areas/gurgaon")).toBe(true);
    expect(told("$pageview", "/areas/gurgaon")).toBe(false);
    expect(told("$pageview", "/areas/gurgaon")).toBe(true);
    // The visitor went on to another page before PostHog arrived: nobody told of that one.
    expect(sends("/areas/gurgaon")("$pageview", "/book")).toBe(true);
    expect(sends(null)("$pageview", "/areas/gurgaon")).toBe(true);
  });

  it("keeps PostHog's filter of automated browsers in production alone", () => {
    expect(USAGE_PROJECTS.production.keepBots).toBe(false);
    expect(USAGE_PROJECTS.local).toMatchObject({ token: "phc_not_sent", keepBots: true });
    expect(USAGE_PROJECTS.staging).toMatchObject({ token: "phc_not_sent", keepBots: true });
  });
});
