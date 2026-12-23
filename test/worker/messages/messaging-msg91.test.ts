import { beforeEach, describe, expect, it } from "vitest";
import { createMsg91Messaging, REPLY_URL, SEND_URL } from "../../../src/providers/messaging/msg91.ts";
import type { MessagingProvider } from "../../../src/providers/messaging/index.ts";
import { captureLogs, fakeFetch, json, markDatabase } from "../basics.ts";
import { log } from "./messaging-fixtures.ts";

beforeEach(async () => {
  await markDatabase();
  captureLogs();
});

const settings = { authKey: "msg91-key", integratedNumber: "919800000000", webhookToken: null };

/** The one template send of `http`'s first call: its template, and the components of its one recipient. */
function sent(http: ReturnType<typeof fakeFetch>) {
  const body = JSON.parse(http.calls[0]?.body ?? "{}") as {
    integrated_number: string;
    content_type: string;
    payload: {
      template: {
        name: string;
        language: { code: string };
        to_and_components: { to: string[]; components: Record<string, unknown> }[];
      };
    };
  };
  const [recipient] = body.payload.template.to_and_components;
  return { body, template: body.payload.template, to: recipient?.to, components: recipient?.components };
}

describe("MSG91", () => {
  const accepted = () => json({ hasError: false, status: "success", request_id: "req-1" });

  it("sends an approved template from the business number, its variables renumbered in the order the text uses them", async () => {
    const http = fakeFetch({ [SEND_URL]: accepted });
    const msg91 = createMsg91Messaging(settings, { fetch: http.fetch, log });

    // "{{5}} waited {{9}} minutes for your {{2}} on {{3}}" is approved as "{{2}} waited {{3}} minutes for your {{4}} on {{5}}".
    const result = await msg91.send({
      to: "+919810000001",
      template: "no_show_missed_v2",
      params: ["Arjun", "service visit", "Thu 24 Sep", "12–4 pm", "Imran", "", "", "", "15"],
    });

    expect(result).toEqual({ ok: true, providerMessageId: "req-1" });
    expect(http.calls[0]?.headers.get("authkey")).toBe("msg91-key");
    const { body, template, to, components } = sent(http);
    expect(body).toMatchObject({ integrated_number: "919800000000", content_type: "template" });
    expect(template).toMatchObject({ name: "no_show_missed_v2", language: { code: "en" } });
    expect(to).toEqual(["919810000001"]);
    expect(components).toEqual({
      body_1: { type: "text", value: "Arjun" },
      body_2: { type: "text", value: "Imran" },
      body_3: { type: "text", value: "15" },
      body_4: { type: "text", value: "service visit" },
      body_5: { type: "text", value: "Thu 24 Sep" },
    });
  });

  it("sends a message in Hindi as the Hindi template, its variables in the order its own text uses them", async () => {
    const http = fakeFetch({ [SEND_URL]: accepted });
    const msg91 = createMsg91Messaging(settings, { fetch: http.fetch, log });
    const params = ["Arjun", "डेमो", "गुरु 24 सितंबर", "दोपहर 12 से 12:30"];
    await msg91.send({ to: "+919810000001", template: "consultation_exists_v2", language: "hi", params });
    const { template, components } = sent(http);
    expect(template).toMatchObject({ name: "consultation_exists_v2", language: { code: "hi" } });
    expect(components).toEqual({
      body_1: { type: "text", value: "Arjun" },
      body_2: { type: "text", value: "गुरु 24 सितंबर" },
      body_3: { type: "text", value: "दोपहर 12 से 12:30" },
      body_4: { type: "text", value: "डेमो" },
    });
  });

  it("sends a login code as an authentication template, the code also behind its copy button", async () => {
    const http = fakeFetch({ [SEND_URL]: accepted });
    const msg91 = createMsg91Messaging(settings, { fetch: http.fetch, log });
    await msg91.send({ to: "+919810000001", template: "login_code_v1", params: ["482913"] });
    expect(sent(http).components).toEqual({
      body_1: { type: "text", value: "482913" },
      button_1: { subtype: "url", type: "text", value: "482913" },
    });
  });

  it("puts the try-on's look above the text, and the stop link behind a reminder's button", async () => {
    const http = fakeFetch({ [SEND_URL]: accepted });
    const msg91 = createMsg91Messaging(settings, { fetch: http.fetch, log });
    await msg91.send({
      to: "+919810000001",
      template: "tryon_result_v1",
      params: ["Arjun", "https://maneman.in/book"],
      media: { url: "https://x.test/r.png", type: "image/png" },
    });
    await msg91.send({
      to: "+919810000001",
      template: "next_visit_due_v1",
      params: ["Arjun", "service visit", "Thu 24 Sep"],
      stopLink: "https://maneman.in/stop#a1b2c3",
    });
    expect(sent(http).components).toEqual({
      body_1: { type: "text", value: "Arjun" },
      header_1: { type: "image", value: "https://x.test/r.png" },
      button_1: { subtype: "url", type: "text", value: "book" },
    });
    const reminder = JSON.parse(http.calls[1]?.body ?? "{}") as {
      payload: { template: { to_and_components: { components: Record<string, unknown> }[] } };
    };
    expect(reminder.payload.template.to_and_components[0]?.components).toMatchObject({
      button_1: { subtype: "url", type: "text", value: "stop#a1b2c3" },
    });
  });

  it("sends nothing for a reply or the app's button, which the template holds whole", async () => {
    const http = fakeFetch({ [SEND_URL]: accepted });
    const msg91 = createMsg91Messaging(settings, { fetch: http.fetch, log });
    await msg91.send({ to: "+919810000001", template: "hair_questions_v1", params: ["Arjun", "consultation"] });
    expect(sent(http).components).toEqual({ body_1: { type: "text", value: "Arjun" } });
  });

  it("refuses without calling out a send missing what its template takes", async () => {
    const http = fakeFetch({ [SEND_URL]: accepted });
    const msg91: MessagingProvider = createMsg91Messaging(settings, { fetch: http.fetch, log });
    const missingParam = await msg91.send({ to: "+919810000001", template: "tryon_result_v1", params: ["Arjun"] });
    const missingImage = await msg91.send({
      to: "+919810000001",
      template: "tryon_result_v1",
      params: ["Arjun", "https://maneman.in/book"],
    });
    const missingStopLink = await msg91.send({
      to: "+919810000001",
      template: "visit_reminder_v1",
      params: ["Arjun", "service visit", "Thu 24 Sep", "12–4 pm", "Imran"],
    });
    for (const result of [missingParam, missingImage, missingStopLink]) {
      expect(result).toMatchObject({ ok: false, transient: false });
    }
    expect(http.calls).toHaveLength(0);
  });

  it("waits on a refused key, tries again after a 5xx, and gives up on a refused template", async () => {
    const send = async (answer: () => Response) => {
      const http = fakeFetch({ [SEND_URL]: answer });
      return createMsg91Messaging(settings, { fetch: http.fetch, log }).send({
        to: "+919810000001",
        template: "visit_moved_v1",
        params: ["Arjun", "service visit", "Thu 24 Sep", "12–4 pm", "Imran"],
      });
    };
    expect(await send(() => json({ message: "Unauthorized" }, 401))).toMatchObject({
      ok: false,
      bridgeDown: true,
    });
    expect(await send(() => json({ message: "Server error" }, 503))).toMatchObject({ ok: false, transient: true });
    expect(await send(() => json({ hasError: true, errors: "Template not approved for 919810000001" }))).toEqual({
      ok: false,
      transient: false,
      detail: "HTTP 200 Template not approved for ############",
    });
    // Its errors as an object: read for WhatsApp's code, and not put in the log.
    expect(await send(() => json({ hasError: true, errors: { code: 132015, title: "Template is paused" } }))).toEqual({
      ok: false,
      transient: false,
      detail: "HTTP 200",
      templateGone: "PAUSED",
    });
    const besideItsMessage = {
      hasError: true,
      message: "Request failed",
      errors: "132001: Template name does not exist",
    };
    expect(await send(() => json(besideItsMessage))).toMatchObject({ templateGone: "DELETED" });
  });

  it("sends a Care reply in the team's own words, as MSG91's session message from the business number", async () => {
    // MSG91's answer to a session message, as it gave one: the message's ID under data.
    const taken = () =>
      json({
        status: "success",
        hasError: false,
        data: { message_uuid: "f568ff04", message: "In process" },
        errors: null,
      });
    const http = fakeFetch({ [REPLY_URL]: taken });
    const msg91 = createMsg91Messaging(settings, { fetch: http.fetch, log });
    const result = await msg91.reply?.("+919810000001", "Your technician is on the way. Ten minutes & a bit.");
    expect(result).toEqual({ ok: true, providerMessageId: "f568ff04" });
    const call = http.calls[0];
    expect(call?.method).toBe("POST");
    expect(call?.headers.get("authkey")).toBe("msg91-key");
    // In the body, as JSON: the same fields in the address come back HTTP 400.
    expect(call?.url).toBe(REPLY_URL);
    expect(call?.headers.get("content-type")).toBe("application/json");
    expect(JSON.parse(call?.body ?? "")).toEqual({
      integrated_number: "919800000000",
      recipient_number: "919810000001",
      content_type: "text",
      text: "Your technician is on the way. Ten minutes & a bit.",
    });
  });

  it("sends a message with buttons, or a link, in the chat", async () => {
    const http = fakeFetch({ [REPLY_URL]: () => json({ status: "success", data: { message_uuid: "b1" } }) });
    const msg91 = createMsg91Messaging(settings, { fetch: http.fetch, log });
    const replies = [{ id: "menu_book", title: "Book demo" }];
    const buttons = { kind: "replies", replies } as const;
    expect(await msg91.buttons?.("+919810000001", { text: "Choose.", buttons })).toEqual({
      ok: true,
      providerMessageId: "b1",
    });
    await msg91.buttons?.("+919810000001", { text: "Choose.", picture: "https://maneman.in/a.jpg", buttons });
    const link = { kind: "link", title: "Book", url: "https://maneman.in/book" } as const;
    await msg91.buttons?.("+919810000001", { text: "Free.", buttons: link });
    const sentBodies = http.calls.map((call) => JSON.parse(call.body) as { interactive: unknown });
    expect(sentBodies[0]).toEqual({
      integrated_number: "919800000000",
      recipient_number: "919810000001",
      content_type: "interactive",
      interactive: {
        type: "button",
        body: { text: "Choose." },
        action: { buttons: [{ type: "reply", reply: { id: "menu_book", title: "Book demo" } }] },
      },
    });
    expect(sentBodies[1]?.interactive).toMatchObject({
      header: { type: "image", image: { link: "https://maneman.in/a.jpg" } },
    });
    expect(sentBodies[2]?.interactive).toEqual({
      type: "cta_url",
      body: { text: "Free." },
      action: { name: "cta_url", parameters: { display_text: "Book", url: "https://maneman.in/book" } },
    });
  });

  it("sends a form that opens inside the chat", async () => {
    const http = fakeFetch({ [REPLY_URL]: () => json({ status: "success", data: { message_uuid: "f1" } }) });
    const msg91 = createMsg91Messaging(settings, { fetch: http.fetch, log });
    const opens = { formId: "form-en", token: "a-token", screen: "AREA", data: { name: "Karan Bhatia" } };
    const buttons = { kind: "form", title: "Book demo", ...opens } as const;
    expect(await msg91.buttons?.("+919810000001", { text: "Free.", buttons })).toMatchObject({ ok: true });
    expect(JSON.parse(http.calls[0]?.body ?? "")).toMatchObject({
      content_type: "interactive",
      interactive: {
        type: "flow",
        body: { text: "Free." },
        action: {
          name: "flow",
          parameters: {
            flow_message_version: "3",
            flow_id: "form-en",
            flow_token: "a-token",
            flow_cta: "Book demo",
            flow_action: "navigate",
            flow_action_payload: { screen: "AREA", data: { name: "Karan Bhatia" } },
          },
        },
      },
    });
  });

  it("says why a reply did not go, as a send does", async () => {
    const reply = (answer: () => Response) =>
      createMsg91Messaging(settings, { fetch: fakeFetch({ [REPLY_URL]: answer }).fetch, log }).reply?.(
        "+919810000001",
        "On the way.",
      );
    expect(await reply(() => json({ message: "Unauthorized" }, 401))).toMatchObject({ ok: false, bridgeDown: true });
    expect(await reply(() => json({ hasError: true, errors: "Session expired" }))).toEqual({
      ok: false,
      transient: false,
      detail: "HTTP 200 Session expired",
    });
  });

  it("says a message may have gone where no answer comes in time", async () => {
    const fetch = () => Promise.reject(new DOMException("The operation was aborted due to timeout", "TimeoutError"));
    const msg91 = createMsg91Messaging(settings, { fetch, log });
    const buttons = { kind: "replies", replies: [{ id: "menu_book", title: "Book demo" }] } as const;
    expect(await msg91.buttons?.("+919810000001", { text: "Here’s your new look", buttons })).toMatchObject({
      ok: false,
      transient: false,
      unconfirmed: true,
    });
  });

  it("says a message may have gone where MSG91 takes it and its answer stops short", async () => {
    const cutShort = (status: number) => () =>
      Promise.resolve(new Response(new ReadableStream({ pull: () => Promise.reject(new Error("cut")) }), { status }));
    const reply = (status: number) =>
      createMsg91Messaging(settings, { fetch: cutShort(status), log }).reply?.("+919810000001", "On the way.");
    expect(await reply(200)).toMatchObject({ ok: false, transient: false, unconfirmed: true });
    expect(await reply(503)).toEqual({ ok: false, transient: true, detail: "HTTP 503" });
  });

  it("has nothing to keep open, so it is always reachable", async () => {
    const http = fakeFetch({});
    expect(await createMsg91Messaging(settings, { fetch: http.fetch, log }).connection()).toEqual({ open: true });
    expect(http.calls).toHaveLength(0);
  });
});

describe("a photograph by MSG91", () => {
  const PHOTO = "https://files.example.test/one.jpg";
  const of = (handler: () => Response) => {
    const http = fakeFetch({ [REPLY_URL]: handler, [PHOTO]: handler });
    return { http, msg91: createMsg91Messaging(settings, { fetch: http.fetch, log }) };
  };

  it.each([
    ["Like this", { caption: "Like this" }],
    ["", {}],
  ])("goes by its link with the words beneath it: %j", async (caption, words) => {
    const { http, msg91 } = of(() => json({ hasError: false, status: "success", request_id: "req-7" }));
    const url = "https://maneman.in/api/result/chat/a.token";
    expect(await msg91.sendPhoto?.("+919810000001", { url, caption })).toEqual({
      ok: true,
      providerMessageId: "req-7",
    });
    expect(JSON.parse(http.calls[0]?.body ?? "{}")).toEqual({
      integrated_number: "919800000000",
      recipient_number: "919810000001",
      content_type: "image",
      attachment_url: url,
      ...words,
    });
  });

  it("is read from where MSG91 holds it, our key left out", async () => {
    const { http, msg91 } = of(() => new Response(Uint8Array.from([1, 2, 3])));
    expect(await msg91.readPhoto?.(PHOTO)).toEqual({ ok: true, bytes: Uint8Array.from([1, 2, 3]) });
    expect(http.calls[0]?.headers.get("authkey")).toBeNull();
  });

  it.each([
    [404, true],
    [410, true],
    [403, false],
    [500, false],
  ])("that MSG91 answers with a %i is gone for good: %j", async (status, gone) => {
    const { msg91 } = of(() => new Response("no", { status }));
    expect(await msg91.readPhoto?.(PHOTO)).toEqual({ ok: false, gone });
  });

  it("is followed where it sends us on, over https alone and not for ever", async () => {
    const onTo = (address: string) => new Response(null, { status: 302, headers: { Location: address } });
    const there = "https://store.example.test/one.jpg";
    const routes = { [PHOTO]: () => onTo(there), [there]: () => new Response(Uint8Array.from([1])) };
    const read = (answers: Parameters<typeof fakeFetch>[0]) =>
      createMsg91Messaging(settings, { fetch: fakeFetch(answers).fetch, log }).readPhoto?.(PHOTO);
    expect(await read(routes)).toEqual({ ok: true, bytes: Uint8Array.from([1]) });
    expect(await read({ [PHOTO]: () => onTo("http://store.example.test/one.jpg") })).toEqual({ ok: false, gone: true });
    expect(await read({ [PHOTO]: () => onTo(PHOTO) })).toEqual({ ok: false, gone: true });
  });

  it("larger than WhatsApp sends is not kept", async () => {
    const { msg91 } = of(() => new Response(new Uint8Array(5 * 1024 * 1024 + 1)));
    expect(await msg91.readPhoto?.(PHOTO)).toEqual({ ok: false, gone: true });
  });
});
