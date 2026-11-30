import { z } from "zod";
import { skillKey } from "@/lib/skills/normalize";
import rawTaxonomy from "@/lib/skills/taxonomy.v1.json";

/**
 * Broad skills ("website", "database") and the specific skills that cover them (HTML, React / SQL, Supabase).
 * Configuration, not matcher code, so the list can grow without touching the algorithm.
 */
const groupSchema = z.object({
  key: z.string().min(1),
  /** Ways a JD or CV names the broad skill itself. */
  names: z.array(z.string().min(1)).min(1),
  /** Specific skills that count as having the broad skill. */
  coveredBy: z.array(z.string().min(1)),
});

export const taxonomySchema = z
  .object({ version: z.string().min(1), groups: z.array(groupSchema) })
  .refine(
    (t) => {
      const names = t.groups.flatMap((g) => g.names.map(skillKey));
      return new Set(names).size === names.length;
    },
    { message: "A skill name may belong to only one broad skill." },
  );

export type SkillGroup = { key: string; names: Set<string>; coveredBy: Set<string> };
export type Taxonomy = { version: string; byName: Map<string, SkillGroup> };

/** Normalizes every entry with skillKey (so aliases apply) and indexes groups by name. */
export function buildTaxonomy(raw: unknown): Taxonomy {
  const parsed = taxonomySchema.parse(raw);
  const byName = new Map<string, SkillGroup>();
  for (const g of parsed.groups) {
    const group = {
      key: skillKey(g.key),
      names: new Set(g.names.map(skillKey)),
      coveredBy: new Set(g.coveredBy.map(skillKey)),
    };
    for (const name of group.names) byName.set(name, group);
  }
  return { version: parsed.version, byName };
}

export const TAXONOMY = buildTaxonomy(rawTaxonomy);
