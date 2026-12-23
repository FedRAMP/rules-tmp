# Validation and portable use

Run commands from `tools/` after [setup](../README.md#setup). The [command list](../README.md#checks) covers routine work. This guide explains how to investigate failures and extend the package.

## Reading results

```sh
work=$(mktemp -d)
bun run --silent check --format both > "$work/rules.json"
bun run --silent test:all --keep-build "$work/build" --format both > "$work/all.json"
bun run --silent test:outputs --build "$work/build" --format both > "$work/outputs.json"
```

A clean `bun check` run prints a summary on stderr with elapsed validation time, the checks completed per source and the areas covered. Use `--format json` for just the structured report on stdout or `--format both` to keep the human-readable output on stderr as well.

Inspect each exit status. Warnings can coexist with success and appear in place of the clean summary. Exit 1 indicates defects, and 2 means some work could not complete. Preserve both diagnostics and the JSON result on failures.

- **Sources** — Compare each input's SHA-256, selected and completed checks and unavailable work. Inspect direct `schema.validate` errors and nested `schemaErrors` even when validation completed. The report includes JSON Pointers and locations. Two dots (`··`) in a spacing excerpt mark two spaces.
- **Tools** — Inspect `baseline` separately, each compiler and test job, and the catalog's missed, unexpected, false-positive, gap and failure counts. A clean tools run alone does not establish source validity.
- **Outputs** — The full run generates once. Supplied builds replay with zero generation. Confirm all selected checks completed. A matching readable and minified pair can share an error. Run `test:outputs` to compare actual exports with the independent projection.
- **Releases** — Use [release:build](releases.md#local-checks) to obtain versioned downloads. The test build is for diagnosis and replay. The service client runs only in the manual workflow.

## How the code fits together

| Component | Contract |
| --- | --- |
| [Inputs](../validation/src/core/runner.ts) | Parse each configured input once per session. Detect duplicate keys and keep the original locations. Share compiled validators and preserve independent checks when a dependency is missing. |
| [Source checks](../validation/src/suites/rules.ts) | Check both datasets independently. Consolidated lookups stay within the consolidated dataset. Pilot lookups prefer local entries before inheriting base records. |
| [Production code](../rules/) | Reports and exports share traversal, class resolution and selection. Match type, class and audience within a single compatible declaration. A class override replaces the whole field, including lists. |
| [Output checks](../validation/src/suites/outputs.ts) | Run the actual exporter in a temporary project. Compare its outputs using independent [record indexes](../validation/src/fedramp/) and [profile expectations](../validation/src/outputs/profiles.ts). Scope exports and release history to the consolidated dataset. |
| [Tools suite](../validation/src/suites/tools.ts) | Combine the explicit test entry point, compiler results, controlled edits and seeded cases. Only `all` adds the output workload. |
| [Repairs](../validation/src/repairs/) | Keep mutations separate from checks. Test changes on disposable copies and inspect the [review prompts](../README.md#fixes). |

For Rev5, compare each B–D control against `FRC-CSF-BSL` and each annual flag against `IVV-CSF-AIA`. Keep the production [control checker](../rules/control-metadata.ts) and the [validator](../validation/src/checks/controls.ts) independent. Historical IDs do not establish current applicability or an update date.

## Adding a check

1. Implement the check in the package. Register one stable ID in its owning suite. Declare prerequisites and use the existing loader, indexes, class resolver and diagnostic renderer.
2. Exercise a valid example, a controlled defect and any missing prerequisite. Report source, ID, pointer, expected and observed values, and a correction. Preserve grouped schema evidence and independent findings.
3. Import new test modules explicitly in [suite.test.ts](../validation/tests/suite.test.ts). Add source mutations to [test-failures.json](../validation/data/test-failures.json). Keep expected results independent of the code under test.
4. Run the focused test, `bun run test:tools` and `bun run test:all`. Review the package installation proof for path changes. The workflow runs the same commands and needs no second check list.

## Catalog and schema review

`bun run test:catalog` includes a short seeded pass with seed 20261222 and budget 16. Save the package version, input hashes, seed, budget, edits and replay command. If a selector cannot find a clean target, investigate the gap.

```sh
bun run test:fuzz --seed 314159 --budget 256
bun run test:catalog --seed 17 --budget 16 --case fuzz-2
bun run schema:preview --format json
```

After an authorized schema change, review the diff, affected independent cases and gaps. Only after explicit approval run `bun run schema:accept <reviewed-sha256>` in a development copy with the exact `schema.current` from preview. Check [schema-golden.json](../validation/data/schema-golden.json), verify the manual catalog is unchanged, preview again and rerun the tools suite. Routine validation never updates expectations.

## Configuration and packaging

[configs/validation.json](../configs/validation.json) names the schema, sources, optional ordering policy and host compiler project. These paths resolve beside the config. `outputBase` sets the base for relative `--project`, `--build` and `--keep-build` values. This checkout sets it to `..` so builds resolve from `tools/`. Without it, installed consumers retain config-relative paths. The default project is the parent of that base. Pass an absolute project path for a different layout.

[configs/rules.json](../configs/rules.json) points the production commands at the consolidated file and schema. Release preparation verifies both configurations against those inputs. Only the selected consolidated history contributes to candidate identity. Keep the YAML file parseable.

```sh
work=$(mktemp -d)
bun run pack:validation "$work/package"
tar -tzf "$work/package/validator.tgz"
```

Pin the tarball in the consuming project and install its runtime dependencies. Use `rules-check rules --config ./settings.json` or the [Bun API](../validation/src/index.ts). Omit `ordering` to select the bundled policy. A consumer can verify an existing candidate with `rules-check outputs --config ./settings.json --project /path/to/checkout --build /path/to/candidate`. Generation additionally needs the host exporter and installed host dependencies.

For an isolated development install, unpack the tarball, copy the accompanying `bun.lock` into the extracted `package/` directory, then run `bun install --frozen-lockfile --ignore-scripts` there. Use the extracted `src/cli.ts` with explicit configuration. [Portability tests](../validation/tests/portability.test.ts) exercise installation from the lock, a different input layout and a working directory outside the checkout.

**Validator 0.9.0** adds the optional `outputBase` setting and groups the order policy, failure catalog and approved schema cases under `data/`. Public API and suite names are unchanged. See [verification](verification.md) for the introduction of the shared distribution API in 0.8.0.
