import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { enrich } from "../../rules/enrichment";
import { resolveClassContent } from "../../rules/class-content";
import type { Requirement, RulesDocument } from "../../rules/types";

function fixture() {
  const info = { name: "Example", web_name: "example", purpose: "Test", effective: {} };
  const definition = { definition: "Meaning.", updated: [], alts: [] };
  const rule: Requirement = {
    name: "Ignore A+B",
    statement: "See KSI-ABC-A01, ABC-DEF-TWO and ABC-DEF-ONE. Accepted VULNERABILITIES.",
    notes: ["a+b (A+B) and KSI-ABC-A01.", "Providers MUST act."],
    varies_by_class: {
      a: { statement: "For ABC-DEF-TWO.", notes: ["Machine-readable."] },
      b: { notes: ["See ABC-DEF-TWO."] },
    },
    affects: ["Providers"],
    updated: [],
  };
  const source = {
    info: {
      title: "Example",
      description: "Example.",
      version: "01",
      last_updated: "2026-01-01",
      meta: { generated: false, baseline: "Example", source: "local", profiles: {} },
    },
    FRD: {
      info,
      data: {
        all: {
          "FRD-VUL": { ...definition, term: "Vulnerability", alts: ["vulnerabilities"] },
          "FRD-ACV": {
            ...definition,
            term: "Accepted Vulnerability",
            alts: ["accepted vulnerabilities"],
          },
          "FRD-PRV": { ...definition, term: "Provider", alts: ["providers"], common: true },
          "FRD-MST": { ...definition, term: "MUST", common: true },
        },
        "20x": { "FRD-ABC": { ...definition, term: "A+B", common: false } },
        rev5: {
          "FRD-MRD": { ...definition, term: "Machine-Readable", alts: ["machine readable"] },
        },
      },
    },
    FRR: {
      ABC: {
        info,
        data: {
          all: {
            DEF: {
              "ABC-DEF-ONE": rule,
              "ABC-DEF-TWO": {
                name: "A+B",
                statement: "Unknown ABC-DEF-XXX, xABC-DEF-ONE, ABC-DEF-ONE-EXT or ksi-abc-a01.",
                notes: [
                  "AAB, X_A+B, A+B2, évulnerability, vulnerability名.",
                  "Machine",
                  "Readable",
                ],
                following_information: ["Vulnerability."],
                notification: [
                  {
                    party: "FedRAMP",
                    name: "Test",
                    method: "update",
                    target: "Portal",
                    notes: ["ABC-DEF-ONE, A+B"],
                  },
                ],
                affects: ["FedRAMP"],
                updated: [{ version: "01", comment: "ABC-DEF-ONE. A+B." }],
              },
            },
          },
        },
      },
    },
    KSI: {
      ABC: {
        name: "Test",
        web_name: "test",
        indicators: {
          "KSI-ABC-A01": {
            name: "Example",
            controls: [],
            updated: [],
            statement: "KSI-ABC-A01 and ABC-DEF-ONE.",
            varies_by_class: { b: { notes: ["(vulnerability)."] } },
          },
        },
      },
    },
  } satisfies RulesDocument;
  return source;
}

test("enrichment combines common and class text only on the consolidated parent", () => {
  const source = fixture();
  const original = structuredClone(source);
  const result = enrich(source, source);
  const rules = result.FRR.ABC.data.all.DEF;
  expect(rules["ABC-DEF-ONE"]).toEqual({
    ...original.FRR.ABC.data.all.DEF["ABC-DEF-ONE"],
    enriched: {
      related: ["ABC-DEF-TWO", "KSI-ABC-A01"],
      terms: ["FRD-ABC", "FRD-ACV", "FRD-MRD", "FRD-VUL"],
    },
  });
  expect(rules["ABC-DEF-TWO"]).toEqual(original.FRR.ABC.data.all.DEF["ABC-DEF-TWO"]);
  expect(result.KSI.ABC.indicators["KSI-ABC-A01"]).toEqual({
    ...original.KSI.ABC.indicators["KSI-ABC-A01"],
    enriched: { related: ["ABC-DEF-ONE"], terms: ["FRD-VUL"] },
  });
  expect(source).toEqual(original);
});

test("a resolved provider rule can cite an omitted rule without carrying other class matches", () => {
  const source = fixture();
  const { info, data } = source.FRR.ABC;
  const project = (key: "a" | "b") => {
    const resolved = resolveClassContent(data.all.DEF["ABC-DEF-ONE"], key);
    const DEF = { "ABC-DEF-ONE": resolved };
    const result = enrich(source, { FRR: { ABC: { info, data: { all: { DEF } } } } });
    return result.FRR.ABC.data.all.DEF["ABC-DEF-ONE"];
  };
  expect(project("a").enriched).toEqual({ related: ["ABC-DEF-TWO"], terms: ["FRD-MRD"] });
  expect(project("b").enriched).toEqual({
    related: ["ABC-DEF-TWO", "KSI-ABC-A01"],
    terms: ["FRD-ACV", "FRD-VUL"],
  });
});

test("the CLI rejects invalid enrichment requests without writing JSON", () => {
  const script = resolve(import.meta.dir, "../../export-profile.ts");
  for (const args of [
    ["definitions", "--enriched"],
    ["consolidated"],
    ["20x", "A", "--enriched", "--enriched"],
    ["rev5", "A", "--enriched"],
    ["--enriched"],
  ]) {
    const result = Bun.spawnSync([
      process.execPath,
      "--no-install",
      "--no-env-file",
      script,
      ...args,
    ]);
    expect(result.exitCode).toBe(1);
    expect(result.stdout.length).toBe(0);
    expect(result.stderr.toString()).toContain("Usage");
  }
});
