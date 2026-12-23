# Phase 7B verification on FedRAMP/rules-tmp

Record each result in [TEST-INTEGRATION.md](TEST-INTEGRATION.md#actions-verification). Historical counts from Stage 3 predate the changes merged at `280fae7`. Use a fresh local comparison for each tested commit.

## 1. Prepare the fork

Use only `https://github.com/FedRAMP/rules-tmp.git` for writes. Verify the full name, numeric repository ID 1508746336, fork relationship, Git remote, main SHA and dispatch inputs before each operation. Always specify the repository explicitly. Stop on a mismatch. Never write to the parent, use an upstream PR, push tags with Git, force-push, or change protections. Use only the fork's job token for service calls.

```sh
gh api repos/FedRAMP/rules-tmp --jq '[.id,.full_name,.fork,.parent.full_name,.default_branch]'
git remote -v
git status --short --branch
git ls-remote https://github.com/FedRAMP/rules-tmp.git refs/heads/main
git rev-parse HEAD
shasum -a 256 fedramp-consolidated-rules.json 20x-phase4-pilot-rules.json schemas/*.json
```

Use the [locked setup](tools/README.md#setup), keep canonical sources and schema read-only, and record local reports outside the checkout. Keep the independent consumer proof. Store the event, SHA, run URL, attempt, artifact IDs, hashes, runtime and outcomes before the 14-day retention expires.

## 2. Verify every push

Run the shared workload on main including a documentation-only commit. Use a separate disposable branch from the reviewed commit for the single-line type fault in `tools/report.ts`. Never merge the fault. Expect exit 2 with TS2322 and the other compiler, tests, catalog, source and output evidence intact. On ordinary pushes expect the same exit as local validation. Preserve genuine defects as failures.

Inspect the single **Shared rules, tools and outputs** job and the beginning of its summary, log and artifact links. Download the corresponding attempt. Compare inputs, selected/completed checks, unavailable work, seed, cases, findings and statuses. Review child logs separately for paths and timing.

```sh
gh run view "$run" --repo FedRAMP/rules-tmp --attempt "$attempt" \
  --json url,event,headBranch,headSha,attempt,conclusion,jobs
gh run download "$run" --repo FedRAMP/rules-tmp --name "checks-shared-$attempt" --dir "$proof/shared"
cat "$proof/shared/status"
diff -u <(jq -S 'del(.jobs[].log)' "$local_json") <(jq -S 'del(.jobs[].log)' "$proof/shared/result.json")
```

## 3. Verify release preparation and handoff separately

On the verified fork main SHA use the manual workflow with dry run enabled and replacement disabled. The initial failure and the inherited tag conflict are preserved in the [original runs](TEST-INTEGRATION.md#fork-verification-on-main). Verify the current handoff using only the consolidated dataset.

* Check that preparation ran once and passed a single same-run artifact ID and SHA-256 to verification. Record the ZIP hash separately.
* Download `Rules Release Candidate <attempt>` and `checks-verify-<attempt>`. Recheck the identity using the independent digest from the preparation log and the exact checkout. Follow the [offline commands](tools/release/README.md#local-checks). Require the same report, all eight output checks and zero rebuilds on replay.
* Check that no preview can follow failed verification and no writer runs for any preview. Record service conflicts independently from handoff results. Use fresh full runs for retries.

## 4. Record the decision

Check the verified candidate and forced preview before any test publication. Use the same commit while main remains unchanged. The fork trial includes a forced preview to repair the inherited alias, publication, an ordinary retry, then a second reviewed main commit, conflict check, forced preview and replacement. Confirm the published asset hash, both tag targets, preserved release ID on replacement and unchanged historical tags. Leave evidence for a separate future review before transferring changes to the parent working branch.
