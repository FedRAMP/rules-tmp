// Offline boundary shared by the host's candidate CLI and workflow consumer.
// Service credentials and publication policy do not belong in the package.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "./core/json";
import { compile } from "./core/schema";
import { renderText } from "./core/render";
import { fields } from "./fedramp/records";
import { openOutputInputs } from "./suites/rules";
import { build } from "./outputs/build";
import { agreement, changelog, section, pilot } from "./outputs/changelog";
import { qualified, versionKey, type Entry } from "./outputs/history";
import { requests } from "./outputs/profiles";
import { differences } from "./outputs/compare";
import {
  readArchive,
  compactName,
  rulesFile,
  schemaFile,
  downloadName,
} from "./outputs/archive";

export { sha } from "./outputs/build";
export { generator } from "./outputs/profiles";
export { versionKey, compareVersions } from "./outputs/history";
export { base, rulesFile, schemaFile, maxArchive } from "./outputs/archive";
export { renderOutputs } from "./suites/outputs";

export function strictJSON(name: string, bytes: Uint8Array) {
  const { snapshot, duplicates, errors } = parse(name, bytes);
  if (!snapshot || errors.length || duplicates.length)
    throw new Error(name + ": " + JSON.stringify([...duplicates, ...errors]));
  return snapshot;
}

export function history(
  project: string,
  source: ReturnType<typeof strictJSON>,
) {
  const log = changelog(
    readFileSync(join(project, "CHANGELOG.yml")),
    () => {},
    true,
  );
  if (!log.snapshot || log.issues.length)
    throw new Error("Invalid CHANGELOG.yml " + JSON.stringify(log.issues));
  const data = fields(log.snapshot.value);
  const { issues } = agreement(log.snapshot, source);
  if (Object.hasOwn(data, pilot)) {
    const file = pilot + ".json";
    const overlay = strictJSON(file, readFileSync(join(project, file)));
    issues.push(...agreement(log.snapshot, overlay, pilot).issues);
  }
  if (issues.length) throw new Error("CHANGELOG.yml " + JSON.stringify(issues));
  return data[section] as Entry[];
}

export async function prepareDistribution(
  project: string,
  keep: string,
  commit: string,
) {
  if (!/^[a-f0-9]{40}$/.test(commit))
    throw new Error("Expected the full commit SHA.");
  const { result, session, files } = await openOutputInputs(
    join(project, "tools/validation.config.json"),
    true,
  );
  const source = session?.sources.get("consolidated");
  if (result.status || !source || !session?.schema)
    throw new Error(
      "Release prerequisites failed. " + renderText({ result, files }),
    );
  const consolidated = history(project, source);
  const local = build(
    {
      project,
      source,
      schema: session.schema,
      consolidated,
      release: true,
      commit,
      requests: requests(source.value, session.schema.value),
    },
    keep,
  );
  local.cleanup();
}

// Packaging policy lives at the production boundary, separate from 27C's
// comparison of available pairs in the ordinary output suite.
export function distributionFiles(
  bytes: Buffer,
  version: string,
  historical = false,
) {
  const members = readArchive(bytes);
  const legacy = historical && members.size === 4;
  const prefix = legacy && members.has(rulesFile) ? "" : "fcr-" + version + "/";
  function read(name: string) {
    const bytes = members.get(prefix + name);
    if (!bytes) throw new Error("Missing " + prefix + name);
    return strictJSON(name, bytes);
  }
  const source = read(rulesFile),
    schema = read(schemaFile);
  const info = fields(fields(source.value).info);
  const actual = qualified(
    String(fields(info.meta).baseline),
    String(info.version),
  );
  const { date } = versionKey(version);
  if (actual !== version || (date && date !== info.last_updated))
    throw new Error("Mismatched dataset metadata for " + version);
  if (historical && compile(schema.value, () => {})(source).length)
    throw new Error("Invalid archived source for " + version);
  const expected = [rulesFile, schemaFile];
  if (!legacy)
    expected.push(
      ...requests(source.value, schema.value)
        .filter((r) => r.supported)
        .map(downloadName),
    );
  if (members.size !== expected.length * 2)
    throw new Error("Unexpected ZIP inventory for " + version);
  for (const name of expected) {
    const readable =
      name === rulesFile ? source : name === schemaFile ? schema : read(name);
    const small = read(compactName(name));
    if (differences(readable.value, small, readable).length)
      throw new Error("Inconsistent JSON pair " + name);
  }
  return members;
}
