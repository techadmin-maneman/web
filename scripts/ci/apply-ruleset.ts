// Sets the rules of a repository's default branch, as one ruleset: a pull request to change it (no approvals, so
// auto-merge still works), the named checks passing on a head that holds all of the branch, no force-push or deletion,
// linear history, and nobody bypassing, admins included. It replaces the ruleset it made before and leaves any other
// alone. Run by hand, by an admin of the repository signed in to gh.
//
//   node scripts/ci/apply-ruleset.ts techadmin-maneman/web claude-review "full suite"

import { execFileSync } from "node:child_process";

const RULESET = "ci-standard";

const [repository, ...checks] = process.argv.slice(2);
if (repository === undefined || checks.length === 0) {
  console.error("usage: node scripts/ci/apply-ruleset.ts <owner/repo> <check> [<check> ...]");
  process.exit(2);
}

const gh = (args: string[], input = "") =>
  execFileSync("gh", args, { input, encoding: "utf8", stdio: ["pipe", "pipe", "inherit"] });

const rules = JSON.stringify({
  name: RULESET,
  target: "branch",
  enforcement: "active",
  bypass_actors: [],
  conditions: { ref_name: { include: ["~DEFAULT_BRANCH"], exclude: [] } },
  rules: [
    { type: "deletion" },
    { type: "non_fast_forward" },
    { type: "required_linear_history" },
    {
      type: "pull_request",
      parameters: {
        required_approving_review_count: 0,
        dismiss_stale_reviews_on_push: true,
        require_code_owner_review: false,
        require_last_push_approval: false,
        required_review_thread_resolution: false,
      },
    },
    {
      type: "required_status_checks",
      parameters: {
        strict_required_status_checks_policy: true,
        required_status_checks: checks.map((context) => ({ context })),
      },
    },
  ],
});

const rulesets = JSON.parse(gh(["api", `repos/${repository}/rulesets`])) as { id: number; name: string }[];
const made = rulesets.find((ruleset) => ruleset.name === RULESET);
const [method, where] = made === undefined ? ["POST", "rulesets"] : ["PUT", `rulesets/${String(made.id)}`];
gh(["api", "-X", method, `repos/${repository}/${where}`, "--input", "-"], rules);
console.log(
  `${repository}: ruleset ${RULESET} ${made === undefined ? "created" : "updated"}; required: ${checks.join(", ")}`,
);
