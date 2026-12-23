import { lstatSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  base,
  distributionFiles,
  generator,
  history,
  maxArchive,
  prepareDistribution,
  rulesFile,
  schemaFile,
  sha,
  strictJSON,
} from "fedramp-rules-validation/distribution";
import { releaseName } from "../src/version";
import type { RulesDocument } from "../src/types";

export const project = resolve(import.meta.dir, "../..");
export const config = join(project, "tools/validation.config.json");

function directory(path: string) {
  if (!lstatSync(path).isDirectory())
    throw new Error("Expected a directory, not a link: " + path);
}

function read(root: string, name: string) {
  const path = join(root, name);
  const stat = lstatSync(path);
  if (!stat.isFile() || stat.size > maxArchive) throw new Error("Invalid file " + name);
  return readFileSync(path);
}

// A stable, sorted project-relative inventory, independent of the install path.
function inputs() {
  const paths = [
    rulesFile,
    "schemas/" + schemaFile,
    "20x-phase4-pilot-rules.json",
    "CHANGELOG.yml",
    "mise.toml",
    generator,
    "tools/fedramp-rules.config.json",
    "tools/validation.config.json",
    "tools/tsconfig.json",
    "tools/validation/tsconfig.json",
    "tools/package.json",
    "tools/validation/package.json",
    "tools/bun.lock",
    "tools/validation/bun.lock",
    ".github/workflows/release.yml",
  ];
  for (const dir of ["tools/src", "tools/validation/src", "tools/release", ".github/actions"]) {
    const folder = join(project, dir);
    directory(folder);
    for (const path of readdirSync(folder, { recursive: true, encoding: "utf8" }))
      if (/\.(?:ts|yml|sh)$/.test(path)) paths.push(dir + "/" + path);
  }
  return Object.fromEntries(paths.sort().map((name) => [name, sha(read(project, name))]));
}

function identity(dir: string, commit: string, original?: ReturnType<typeof inputs>) {
  if (!/^[a-f0-9]{40}$/.test(commit)) throw new Error("Invalid commit SHA.");
  directory(dir);
  directory(join(dir, "tools"));
  const source = strictJSON(rulesFile, read(project, rulesFile));
  const version = releaseName((source.value as RulesDocument).info);
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]*\.v[0-9]{2}$/.test(version))
    throw new Error("Invalid release version.");
  const asset = base + "-" + version + ".zip";
  const payload = [asset, "manifest.json", "release-notes.md", "evidence.json", generator];
  if (
    readdirSync(dir).length !== payload.length ||
    readdirSync(join(dir, "tools")).length !== 1
  )
    throw new Error("Unexpected candidate files.");
  const files = new Map(payload.map((name) => [name, read(dir, name)]));
  const json = (name: string) =>
    strictJSON(name, files.get(name)!).value as Record<string, unknown>;
  const manifest = json("manifest.json"),
    evidence = json("evidence.json");
  const current = inputs();
  if (original && JSON.stringify(current) !== JSON.stringify(original))
    throw new Error("Inputs changed during preparation.");
  if (
    manifest.version !== version ||
    manifest.commit !== commit ||
    manifest.asset !== asset ||
    evidence.asset !== asset ||
    evidence.release !== true ||
    evidence.source !== current[rulesFile] ||
    evidence.schema !== current["schemas/" + schemaFile] ||
    evidence.generator !== current[generator] ||
    evidence.generator !== sha(files.get(generator)!)
  )
    throw new Error("Candidate input, generator or manifest mismatch.");
  const hashes = Object.fromEntries(payload.map((name) => [name, sha(files.get(name)!)]));
  const digest = sha(JSON.stringify([commit, current, hashes]));
  return {
    version,
    asset,
    commit,
    digest,
    source,
    dir,
    zip: files.get(asset)!,
    notes: files.get("release-notes.md")!.toString(),
    zipHash: hashes[asset]!,
  };
}

export async function prepare(dir: string, commit: string) {
  const before = inputs();
  const exporter = strictJSON(
    "exporter config",
    read(project, "tools/fedramp-rules.config.json"),
  ).value as Record<string, string>;
  if (
    resolve(project, "tools", exporter.rulesFile!) !== join(project, rulesFile) ||
    resolve(project, "tools", exporter.schemaFile!) !== join(project, "schemas", schemaFile)
  )
    throw new Error("Exporter configuration does not match the release inputs.");
  await prepareDistribution(project, dir, commit);
  return identity(dir, commit, before);
}

export function check(dir: string, commit: string, digest: string) {
  const value = identity(dir, commit);
  if (value.digest !== digest) throw new Error("Candidate SHA-256 mismatch.");
  return value;
}

export type Candidate = ReturnType<typeof check>;

export function inspect(candidate: Candidate, publish = false) {
  const current = history(project, candidate.source)[0]!;
  if (publish && !current.release) throw new Error("Publication requires release: true.");
  const members = distributionFiles(candidate.zip, candidate.version);
  for (const file of [rulesFile, schemaFile]) {
    const path = file === schemaFile ? "schemas/" + file : file;
    if (!members.get("fcr-" + candidate.version + "/" + file)?.equals(read(project, path)))
      throw new Error("Mismatched release input " + file);
  }
  return members;
}
