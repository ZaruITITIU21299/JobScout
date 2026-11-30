import { describe, expect, it } from "vitest";
import { normalizeCvSkills, normalizeJdSkills, skillKey } from "@/lib/skills/normalize";

describe("skillKey", () => {
  it("ignores_case_spacing_and_edge_punctuation", () => {
    expect(skillKey("  PostgreSQL. ")).toBe("postgresql");
    expect(skillKey("Machine   Learning")).toBe("machine learning");
    expect(skillKey("(Docker)")).toBe("docker");
  });

  it("maps_common_aliases_to_one_key", () => {
    expect(skillKey("JS")).toBe(skillKey("JavaScript"));
    expect(skillKey("ReactJS")).toBe(skillKey("React"));
    expect(skillKey("NodeJS")).toBe(skillKey("Node.js"));
    expect(skillKey("Postgres")).toBe(skillKey("PostgreSQL"));
    expect(skillKey("Tiếng Anh")).toBe(skillKey("English"));
  });

  it("keeps_symbols_that_are_part_of_the_name", () => {
    expect(skillKey("C#")).toBe("c#");
    expect(skillKey("C++")).toBe("c++");
    expect(skillKey("C")).not.toBe(skillKey("C#"));
  });
});

describe("normalizeJdSkills", () => {
  it("dedupes_aliases_and_keeps_required_if_any_duplicate_is_required", () => {
    const result = normalizeJdSkills([
      { name: "JS", category: "technical", required: false },
      { name: "JavaScript", category: "technical", required: true },
      { name: "SQL", category: "technical", required: false },
    ]);
    expect(result).toEqual([
      { name: "JS", category: "technical", required: true },
      { name: "SQL", category: "technical", required: false },
    ]);
  });

  it("caps_the_list_at_40_skills", () => {
    const many = Array.from({ length: 45 }, (_, i) => ({ name: `Skill ${i}`, category: "technical" as const, required: true }));
    expect(normalizeJdSkills(many)).toHaveLength(40);
  });

  it("drops_names_that_are_only_punctuation", () => {
    expect(normalizeJdSkills([{ name: " - ", category: "soft", required: true }])).toEqual([]);
  });
});

describe("normalizeCvSkills", () => {
  it("keeps_the_first_spelling_of_a_duplicate", () => {
    expect(
      normalizeCvSkills([
        { name: "React.js", category: "technical" },
        { name: "react", category: "technical" },
      ]),
    ).toEqual([{ name: "React.js", category: "technical" }]);
  });
});
