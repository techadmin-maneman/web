#!/usr/bin/env node
// Branch rules for a repository's default branch, as one ruleset: a pull request to change it (no approvals, so
// auto-merge still works), the required checks passing on the exact head, no force-push or deletion, linear history,
// and nobody bypassing, admins included.
//   node scripts/apply-ruleset.mjs <owner/repo> <check> [<check> ...]      e.g. adwate-ui/poker-settle "review / reviewed" "checks / ci"
// Replaces the ruleset it made before (named "ci-standard"); leaves any other alone.
import { spawnSync } from "node:child_process";
const [repo, ...checks] = process.argv.slice(2);
if (!repo || !checks.length) { console.error("usage: apply-ruleset.mjs <owner/repo> <check> [<check> ...]"); process.exit(2); }
const gh = (args, input) => { const r = spawnSync("gh", args, { input, encoding: "utf8" }); if (r.status !== 0) { console.error(r.stderr); process.exit(r.status || 1); } return r.stdout; };
const body = JSON.stringify({
  name: "ci-standard", target: "branch", enforcement: "active", bypass_actors: [],
  conditions: { ref_name: { include: ["~DEFAULT_BRANCH"], exclude: [] } },
  rules: [
    { type: "deletion" }, { type: "non_fast_forward" }, { type: "required_linear_history" },
    { type: "pull_request", parameters: { required_approving_review_count: 0, dismiss_stale_reviews_on_push: true, require_code_owner_review: false, require_last_push_approval: false, required_review_thread_resolution: false } },
    { type: "required_status_checks", parameters: { strict_required_status_checks_policy: false, required_status_checks: checks.map((context) => ({ context })) } },
  ],
});
const existing = JSON.parse(gh(["api", `repos/${repo}/rulesets`])).find((r) => r.name === "ci-standard");
gh(existing ? ["api", "-X", "PUT", `repos/${repo}/rulesets/${existing.id}`, "--input", "-"] : ["api", "-X", "POST", `repos/${repo}/rulesets`, "--input", "-"], body);
console.log(`${repo}: ruleset ci-standard ${existing ? "updated" : "created"}; required: ${checks.join(", ")}`);
