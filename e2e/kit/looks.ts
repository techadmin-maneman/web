// The six looks the library's page is pictured in, and where each build is served for it (./serve.ts).

/** Clear of the ports the browser tests' servers hold, and moved with them where a worktree has its own. */
const FIRST_PORT = Number(process.env.MM_SITE_PORT ?? 4321) + 20;

const BUILDS = ["site", "apps/app", "apps/tech", "apps/ops"] as const;

export const KIT_SERVERS = BUILDS.map((root, at) => ({
  root: `${root}/dist/local`,
  port: FIRST_PORT + at,
  spa: root !== "site",
}));

const originOf = (root: (typeof BUILDS)[number]) => `http://127.0.0.1:${String(FIRST_PORT + BUILDS.indexOf(root))}`;

export const KIT_LOOKS = [
  { name: "site-390", width: 390, height: 844, origin: originOf("site"), theme: "", larger: true },
  { name: "site-1440", width: 1440, height: 900, origin: originOf("site"), theme: "", larger: false },
  { name: "app", width: 390, height: 844, origin: originOf("apps/app"), theme: "", larger: true },
  { name: "tech", width: 390, height: 844, origin: originOf("apps/tech"), theme: "", larger: true },
  { name: "ops-light", width: 1440, height: 900, origin: originOf("apps/ops"), theme: "", larger: false },
  { name: "ops-dark", width: 1440, height: 900, origin: originOf("apps/ops"), theme: "dark", larger: false },
] as const;
