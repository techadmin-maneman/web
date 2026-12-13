import type { D1Migration } from "cloudflare:test";

declare global {
  namespace Cloudflare {
    interface Env {
      /** Injected by vitest.config.ts; tests only. */
      TEST_MIGRATIONS: D1Migration[];
      /** The migrated database as statements (test/node/database/worker-schema.ts); tests only. */
      TEST_SCHEMA: { sql: string; params: (string | number | null)[] }[];
    }
  }
}
