import { describe, expect, it } from "vitest";
import { topMissingSkills } from "@/lib/dashboard/stats";

const analysis = (jobCardId: string, createdAt: string, missing: string[]) => ({
  jobCardId,
  createdAt,
  missing: missing.map((name) => ({ name })),
});

describe("topMissingSkills", () => {
  it("counts_each_skill_once_per_job", () => {
    const result = topMissingSkills(
      [analysis("a", "2026-10-01T00:00:00Z", ["Docker", "docker", "SQL"]), analysis("b", "2026-10-01T00:00:00Z", ["Docker"])],
      5,
    );
    expect(result).toEqual([
      { name: "Docker", count: 2 },
      { name: "SQL", count: 1 },
    ]);
  });

  it("uses_only_the_newest_analysis_of_each_job", () => {
    const result = topMissingSkills(
      [analysis("a", "2026-10-01T00:00:00Z", ["Docker"]), analysis("a", "2026-10-05T00:00:00Z", ["Kubernetes"])],
      5,
    );
    expect(result).toEqual([{ name: "Kubernetes", count: 1 }]);
  });

  it("merges_aliases_across_jobs", () => {
    const result = topMissingSkills(
      [analysis("a", "2026-10-01T00:00:00Z", ["JavaScript"]), analysis("b", "2026-10-01T00:00:00Z", ["JS"])],
      5,
    );
    expect(result).toEqual([{ name: "JavaScript", count: 2 }]);
  });

  it("sorts_ties_by_name_and_applies_the_limit", () => {
    const result = topMissingSkills([analysis("a", "2026-10-01T00:00:00Z", ["Go", "Rust", "C"])], 2);
    expect(result.map((r) => r.name)).toEqual(["C", "Go"]);
  });

  it("returns_an_empty_list_without_analyses", () => {
    expect(topMissingSkills([], 5)).toEqual([]);
  });
});
