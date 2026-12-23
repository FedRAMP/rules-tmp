// Transport checks only. The validation package owns suite membership and results.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { RunResult, runOutputs, runTools } from "fedramp-rules-validation";
import { strictJSON } from "fedramp-rules-validation/distribution";
import config from "../configs/validation.json";

type All = Awaited<ReturnType<typeof runTools>>["result"];
type Outputs = Awaited<ReturnType<typeof runOutputs>>["result"];

function requireValue(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message);
}
function empty(value: unknown) {
  return Array.isArray(value) && value.length === 0;
}
function ids(values: string[]) {
  requireValue(
    Array.isArray(values) &&
      values.length &&
      values.every((v) => typeof v === "string" && v.length),
    "Missing check IDs",
  );
  const names = new Set(values);
  requireValue(names.size === values.length, "Repeated check ID");
  return names;
}
function complete(selected: Set<string>, completed: string[]) {
  const done = ids(completed);
  return done.size === selected.size && [...selected].every((id) => done.has(id));
}

function inputs(result: RunResult, version: string) {
  requireValue(
    result.version === version && result.status === 0 && empty(result.failures),
    "Inconsistent version or failed suite",
  );
  requireValue(
    result.findings.every(
      (f) => f.severity === "warning" && (f.schemaErrors === undefined || empty(f.schemaErrors)),
    ),
    "Errors reported as success",
  );
  ids(result.inputs.map((i) => i.sourceId));
  for (const item of result.inputs) {
    requireValue(empty(item.unavailable), "Unavailable input checks");
    if (item.role !== "config")
      requireValue(
        typeof item.sha256 === "string" && /^[a-f0-9]{64}$/.test(item.sha256),
        "Invalid input fingerprint",
      );
  }
  return result.inputs;
}

function tools(report: All) {
  const jobs = ids(report.jobs.map((job) => job.id));
  requireValue(
    jobs.has("tools.typecheck") &&
      jobs.has("tools.tests") &&
      (!config.toolsProject || jobs.has("tools.project-typecheck")) &&
      report.jobs.every(
        (job) =>
          job.status === 0 &&
          job.exit === 0 &&
          typeof job.log === "string" &&
          (job.id !== "tools.tests" || job.log.trim()),
      ),
    "Incomplete tools jobs or logs",
  );
  requireValue(
    empty(report.problems) && empty(report.replay) && report.drift === false,
    "Unresolved tools problems",
  );
  const checks = report.checks;
  requireValue(
    checks &&
      Number.isSafeInteger(checks.seed) &&
      Number.isSafeInteger(checks.budget) &&
      checks.budget > 0 &&
      checks.budget < checks.cases.length,
    "Missing catalog or generation evidence",
  );
  const { cases, counts } = checks;
  ids(cases.map((c) => c.id));
  requireValue(
    cases.every(
      (c) =>
        Number.isSafeInteger(c.detected) &&
        c.detected >= 0 &&
        (c.missed === undefined || empty(c.missed)) &&
        (c.unexpected === undefined || empty(c.unexpected)) &&
        !c.failure &&
        !c.gap,
    ),
    "Failed validator case",
  );
  requireValue(
    [counts.missed, counts.unexpected, counts.falsePositives, counts.gaps, counts.failures].every(
      (n) => n === 0,
    ) &&
      counts.detected === cases.reduce((n, c) => n + c.detected, 0) &&
      counts.valid === cases.filter((c) => c.detected === 0).length,
    "Inconsistent validator case counts",
  );
}

export function check(bytes: Buffer, suite: string) {
  const report = strictJSON("report", bytes).value as
    | (All & { suite: "all" })
    | (Outputs & { suite: "outputs" });
  const full = suite === "all";
  const { version, baseline } = report;
  requireValue(
    (full || suite === "outputs") && report.suite === suite && report.status === 0,
    "Wrong suite or exit status",
  );
  requireValue(typeof version === "string" && version, "Missing package version");
  requireValue(baseline.suite === (full ? "rules" : "prerequisites"), "Wrong source suite");
  const sources = inputs(baseline, version);
  const selected = ids(baseline.selected);
  const actual = sources.filter((s) => s.role === "consolidated" || s.role === "overlay");
  const expected = config.sources.filter((s) => full || s.role === "consolidated");
  requireValue(
    actual.length === expected.length &&
      selected.has("schema.validate") &&
      actual.every(
        (s) =>
          expected.some((e) => s.sourceId === e.id && s.role === e.role) &&
          complete(selected, s.completed),
      ),
    "Incomplete source checks",
  );
  if (report.suite === "all") tools(report);
  const out = report.suite === "all" ? report.outputs : report;
  requireValue(
    out?.suite === "outputs" &&
      empty(out.unavailable) &&
      complete(ids(out.selected), out.completed),
    "Incomplete output checks",
  );
  const artifacts = inputs(out, version);
  const hashes = out.fingerprints;
  requireValue(
    sources.some((s) => s.role === "consolidated" && s.sha256 === hashes.source) &&
      sources.some((s) => s.role === "schema" && s.sha256 === hashes.schema) &&
      artifacts.some((a) => a.role === "changelog") &&
      artifacts.some((a) => a.role === "artifact") &&
      artifacts.every((a) => a.role !== "artifact" || hashes[a.sourceId] === a.sha256),
    "Missing or inconsistent output inputs",
  );
  requireValue(
    Array.isArray(out.pending) &&
      [out.pairs, out.requests].every((a) => Array.isArray(a) && a.length),
    "Missing release or export evidence",
  );
  requireValue(out.builds === (full ? 1 : 0), "Unexpected build count");
}

function summary() {
  const env = process.env;
  const file = (name: string) => join(env.RUNNER_TEMP!, "validation-report", name);
  const code = existsSync(file("status"))
    ? readFileSync(file("status"), "utf8").trim()
    : "incomplete";
  const url =
    env.GITHUB_SERVER_URL + "/" + env.GITHUB_REPOSITORY + "/actions/runs/" + env.GITHUB_RUN_ID;
  console.log("## `bun run " + env.COMMAND + "` in tools · exit " + code + "\n");
  console.log(
    "[Complete job log](" +
      url +
      ")" +
      (env.REPORT_URL ? " · [Download complete report](" + env.REPORT_URL + ")" : "") +
      "\n",
  );
  if (!existsSync(file("check.log")))
    return console.log("No report produced. Check the setup and command logs.");
  // Literal Markdown, including embedded fences. Keep room for the links.
  const data = Buffer.from(readFileSync(file("check.log"), "utf8").replace(/^/gm, "    "));
  const limit = 1024 * 1024 - 4096;
  console.log(new TextDecoder().decode(data.subarray(0, limit), { stream: true }));
  if (data.length > limit)
    console.log("\nReport truncated. Follow the links above for the remaining diagnostics.");
}

if (import.meta.main) {
  try {
    if (process.argv[2] === "summary") summary();
    else check(readFileSync(process.argv[3]!), process.argv[4]!);
  } catch (error) {
    console.error("Missing or invalid validation report", String(error));
    process.exitCode = 2;
  }
}
