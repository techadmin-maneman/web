// The provider as its public documentation describes it, answering over HTTP, so that our real
// adapter is what is tried (https://www.bolna.ai/docs/api-reference/agent/v3/overview.md and the pages beside it). Each
// status is the one documented. Any call may be made to fail, before it did what was asked or after. Everything said is
// made up.

import { createLogger } from "../../../src/log.ts";
import { createBolnaAgents } from "../../../src/providers/calling/bolna-agents.ts";

type Json = Record<string, unknown>;
export interface Block {
  readonly type: string;
  text?: string;
  readonly name?: string;
}
/** An agent's words and settings, as far as the tests change them. */
interface Body {
  agent_config: Json & {
    agent_name: string;
    agent_welcome_message: string;
    tasks: { tools_config: Json & { multilingual_config: { languages: Record<string, Json> } } }[];
  };
  composition_by_language: Record<string, Block[]>;
}
interface Question extends Json {
  readonly id: string;
  readonly name: string;
  question: string;
}
interface Category {
  readonly id: string;
  readonly name: string;
  model: string;
  rules: Json;
  questions: Question[];
}
export interface HeldAgent {
  readonly id: string;
  name: string;
  /** Where its calls are sent as they end. */
  webhook: string | null;
  current: string;
  readonly versions: Map<string, Body>;
  categories: Category[];
}
/** `lost` does what was asked, and its answer never comes; `key` is a key it no longer takes. */
export type Fail = "refused" | "down" | "lost" | "busy" | "key";

const STATUS = { refused: 400, key: 401, busy: 429 } as const;
const json = (body: unknown, status = 200) => Response.json(body, { status });
const NOT_FOUND = () => json({ message: "Agent not found" }, 404);
/** "'403': Access denied - agent_id is unknown or does not belong to your account". */
const DENIED = () => json({ error: 1, message: "Access denied" }, 403);

export function documentedBolna() {
  const agents = new Map<string, HeldAgent>();
  const asked: string[] = [];
  let made = 0;
  const idOf = (what: string) => `${what}-${String((made += 1))}`;
  const world = {
    agents,
    asked,
    /** Asked before each call is done. */
    fails: (_method: string, _path: string): Fail | null => null,
    /** No reading of an agent is documented to give its webhook back. */
    givesWebhook: false,
  };
  /** What new calls go by: its words and settings. */
  const liveOf = (agent: HeldAgent): Body => {
    const live = agent.versions.get(agent.current);
    if (live === undefined) throw new Error("no version is live");
    return live;
  };
  const addAgent = (name: string, body: Body): HeldAgent => {
    const version = idOf("version");
    const versions = new Map([[version, body]]);
    const agent: HeldAgent = { id: idOf("agent"), name, webhook: null, current: version, versions, categories: [] };
    agents.set(agent.id, agent);
    return agent;
  };
  const allCategories = () =>
    [...agents.values()].flatMap((agent) => agent.categories.map((each) => ({ agent, each })));

  function addQuestion(body: Json): Response {
    const agent = agents.get(String(body.agent_id));
    if (agent === undefined) return DENIED();
    const { agent_id: _agent, category: named, model, ...question } = body;
    let category = agent.categories.find(({ name }) => name === named);
    if (category === undefined) {
      // "By default a new category runs after every call."
      const rules = { min_duration_s: null, skip_voicemail: false, parent_disposition_id: null };
      category = { id: idOf("category"), name: String(named), model: String(model), rules, questions: [] };
      agent.categories.push(category);
    }
    const id = idOf("disposition");
    category.questions.push({ ...(question as Omit<Question, "id">), id } as Question);
    return json({ message: "Disposition created successfully", id }, 201);
  }

  function dropQuestion(agent: HeldAgent, category: Category, id: string): Response {
    category.questions = category.questions.filter((each) => each.id !== id);
    // "Deleting a category's last disposition also deletes the category itself."
    if (category.questions.length === 0) agent.categories = agent.categories.filter((each) => each !== category);
    return json({ message: "Disposition deleted" });
  }

  type Act = (ids: readonly string[], body: Json) => Response;
  const acts: readonly (readonly [string, RegExp, Act])[] = [
    ["GET", /^\/v2\/agent\/all$/, () => json([...agents.values()].map(({ id, name }) => ({ id, agent_name: name })))],
    [
      "POST",
      /^\/v3\/agent$/,
      (_ids, body) => {
        const { agent_name: name } = (body as unknown as Body).agent_config;
        return json({ agent_id: addAgent(name, body as unknown as Body).id, state: "created" }, 201);
      },
    ],
    [
      "GET",
      /^\/v3\/agent\/([^/]+)$/,
      ([id = ""]) => {
        const agent = agents.get(id);
        if (agent === undefined) return NOT_FOUND();
        const { agent_config, composition_by_language } = structuredClone(liveOf(agent));
        // "api_tools ... default: null", "s2s ... default: null".
        const [task] = agent_config.tasks;
        if (task !== undefined) task.tools_config = { api_tools: null, s2s: null, ...task.tools_config };
        const told = world.givesWebhook ? { webhook_url: agent.webhook } : {};
        const settings = { ...agent_config, ...told, agent_name: agent.name };
        return json({ ...settings, id, api_version: "v3", agent_status: "processed", composition_by_language });
      },
    ],
    [
      // "PATCH only touches the attributes you include in the request body", and of the webhook "Pass `null` to remove
      // it": https://www.bolna.ai/docs/api-reference/agent/v3/patch_update.md
      "PATCH",
      /^\/v3\/agent\/([^/]+)$/,
      ([id = ""], body) => {
        const agent = agents.get(id);
        if (agent === undefined) return NOT_FOUND();
        const { webhook_url: webhook, ...others } = body.agent_config as Json;
        if (Object.keys(others).length > 0) throw new Error("only the webhook is changed so");
        agent.webhook = webhook as string | null;
        return json({ message: "success", state: "updated" });
      },
    ],
    [
      "POST",
      /^\/v2\/agent\/([^/]+)\/versions$/,
      ([id = ""], body) => {
        const agent = agents.get(id);
        if (agent === undefined) return NOT_FOUND();
        const version = idOf("version");
        agent.versions.set(version, body as unknown as Body);
        return json({ agent_id: id, version_id: version, version_name: "v", state: "saved" });
      },
    ],
    [
      "POST",
      /^\/v2\/agent\/([^/]+)\/versions\/([^/]+)\/set_current$/,
      ([id = "", version = ""]) => {
        const agent = agents.get(id);
        if (agent?.versions.has(version) !== true) return NOT_FOUND();
        agent.current = version;
        return json({ message: "Agent version set as current successfully", current_version_id: version });
      },
    ],
    [
      "DELETE",
      /^\/v2\/agent\/([^/]+)$/,
      ([id = ""]) => (agents.delete(id) ? json({ message: "success", state: "deleted" }) : NOT_FOUND()),
    ],
    [
      "GET",
      /^\/agent\/([^/]+)\/extraction-categories$/,
      ([id = ""]) => {
        const agent = agents.get(id);
        if (agent === undefined) return DENIED();
        const categories = agent.categories.map(({ rules, questions, ...each }) => ({
          ...each,
          ...rules,
          dispositions: questions,
        }));
        return json({ categories });
      },
    ],
    [
      "PATCH",
      /^\/extraction-categories\/([^/]+)$/,
      ([id = ""], { model, ...rules }) => {
        const found = allCategories().find(({ each }) => each.id === id)?.each;
        if (found === undefined) return NOT_FOUND();
        if (typeof model === "string") found.model = model;
        found.rules = { ...found.rules, ...rules };
        return json({ id });
      },
    ],
    ["POST", /^\/dispositions\/$/, (_ids, body) => addQuestion(body)],
    ...(["PUT", "DELETE"] as const).map(
      (method) =>
        [
          method,
          /^\/dispositions\/([^/]+)$/,
          ([id = ""]: readonly string[], body: Json) => {
            const found = allCategories().find(({ each }) => each.questions.some((question) => question.id === id));
            if (found === undefined) return NOT_FOUND();
            if (method === "DELETE") return dropQuestion(found.agent, found.each, id);
            Object.assign(found.each.questions.find((question) => question.id === id) ?? {}, body);
            return json({ id });
          },
        ] as const,
    ),
  ];

  const http: typeof fetch = async (input, init) => {
    const request = new Request(input, init);
    const { pathname } = new URL(request.url);
    const text = await request.text();
    asked.push(`${request.method} ${pathname}`);
    const fail = world.fails(request.method, pathname);
    if (fail === "down") throw new TypeError("no route");
    if (fail !== null && fail !== "lost") return json({ message: "no" }, STATUS[fail]);
    const act = acts.find(([method, path]) => method === request.method && path.test(pathname));
    if (act === undefined) throw new Error(`nothing answers ${request.method} ${pathname}`);
    const [, path, does] = act;
    const answer = does((path.exec(pathname) ?? []).slice(1), text === "" ? {} : (JSON.parse(text) as Json));
    if (fail === "lost") throw new DOMException("late", "TimeoutError");
    return answer;
  };
  const keeper = createBolnaAgents({ apiKey: "a-key", environment: "staging" }, { fetch: http, log: createLogger() });
  return Object.assign(world, { http, keeper, addAgent, liveOf });
}
export type DocumentedBolna = ReturnType<typeof documentedBolna>;

/** A word of an agent's on the account that is none of ours. */
export const strangers = (world: DocumentedBolna, names: readonly string[]) =>
  names.map((name) =>
    world.addAgent(name, {
      agent_config: { agent_name: name, agent_welcome_message: "Theirs", tasks: [] },
      composition_by_language: { en: [{ type: "text", text: "Theirs" }] },
    }),
  );
