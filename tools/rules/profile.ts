import { getApplicableClasses, resolveClassContent } from "./class-content";
import { visitRequirements } from "./traversal";
import type {
  CertificationType,
  ClassKey,
  ClassName,
  Force,
  FrrSubsetDefinition,
  RulesDocument,
} from "./types";

export interface ProfileRule {
  id: string;
  name: string;
  force: Force | "unspecified";
}

export function collectProfile(
  document: RulesDocument,
  type: CertificationType,
  className: ClassName,
  used?: Set<FrrSubsetDefinition>,
): ProfileRule[] {
  const framework = type === "Rev5" ? "rev5" : "20x";
  const classKey = className.toLowerCase() as ClassKey;
  const seen = new Set<string>();
  const results: ProfileRule[] = [];
  visitRequirements(document, ({ id, location, requirement }) => {
    if (seen.has(id))
      throw new Error(`Duplicate rule ID ${id} at ${location}.`);
    seen.add(id);
    if (!requirement.affects.includes("Providers")) return;
    const [, sectionKey, , scopeKey, subsetKey] = location.split(".");
    if (scopeKey !== "all" && scopeKey !== framework) return;
    const info = document.FRR[sectionKey!]!.info;
    const declarations = [
      info.subsets?.[subsetKey!],
      scopeKey === framework
        ? info[framework]?.subsets?.[subsetKey!]
        : undefined,
    ].filter((entry) => entry !== undefined);
    if (!declarations.length)
      throw new Error(`Unresolved subset declaration for ${location}.`);
    // A class override changes class membership within a declaration.
    // It cannot supply a type or audience from a different declaration.
    const matching = declarations.filter(
      (entry) =>
        entry.applicability.types.includes(type) &&
        entry.applicability.affects.includes("Providers") &&
        getApplicableClasses(requirement, [entry]).has(className),
    );
    if (!matching.length) return;
    for (const declaration of matching) used?.add(declaration);
    const force =
      resolveClassContent(requirement, classKey).force ?? "unspecified";
    results.push({
      id,
      name: requirement.name,
      force,
    });
  });
  return results;
}
